// プレビューの画像を押して選び、四隅のハンドルをドラッグして、その画像の大きさを変える（パワーポイントのような操作）。
// 配置で「自由に置く」を選んでいるときは、画像をドラッグするか、枠にフォーカスして矢印キーを押すと、画像を動かせる。
// また、上下左右の辺の真ん中のハンドルで、高さや幅だけを変えられる（画像はゆがむ。辺のハンドルは CSS で自由に置くときだけ出す）。
// 選んでいる画像をもう一度押すか、画像の外の何もないところを押すと、選ぶのをやめて枠を消す（枠があると全体が見えにくいため）。
// このファイルは、押した位置とドラッグの量（と、押しただけかドラッグしたか）を app.ts に伝え、選んでいる画像に枠を出すだけ。
// どの画像を選ぶか、倍率や位置をいくつにするかは app.ts が決める
import type { Placement } from './layout.ts';
import { byId } from './util.ts';

type PreviewEditorActions = {
  // プレビューを押した。x, y は、結合後の画像の上での位置（px）。その位置の画像を選ぶ（画像のないところなら、選ぶのをやめる）。
  // 押した画像を、もう選んでいたら true を返す（もう一度押しただけなら、このファイルが deselect を呼んで、選ぶのをやめる）
  select: (x: number, y: number) => boolean;
  // 選ぶのをやめる（枠とハンドルを消す）
  deselect: () => void;
  // ハンドルのドラッグを始めた。signX・signY は、どのハンドルか（右・下なら 1、左・上なら -1。
  // 辺の真ん中のハンドルでは、動かない向きが 0。上下の辺は signX が 0、左右の辺は signY が 0）
  resizeStart: (signX: number, signY: number) => void;
  // ドラッグを始めたときの大きさを 1 として、どれだけの大きさにしたいか（0.5 なら半分、2 なら 2 倍）。
  // 角なら画像全体の、上下の辺なら高さの、左右の辺なら幅の割合
  resize: (ratio: number) => void;
  // 選んでいる画像を動かし始める（自由に置くとき）。動かせる画像を選んでいれば true
  moveStart: () => boolean;
  // 動かし始めたところから、どれだけ動かしたか（結合後の画像の上の px）
  move: (dx: number, dy: number) => void;
  // 矢印キーで、選んでいる画像を動かす（結合後の画像の上の px）
  nudge: (dx: number, dy: number) => void;
};

export type PreviewEditor = {
  // 選んでいる画像に枠とハンドルを出す。placement が null なら消す。label は枠の左上に出す文（倍率）、name は画像のファイル名
  show: (placement: Placement | null, label: string, name: string) => void;
  // 画像を動かせるようにするか（配置が「自由に置く」なら true）
  setMovable: (movable: boolean) => void;
};

// 矢印キーと、動かす向き
const ARROW_KEYS = new Map([
  ['ArrowLeft', { x: -1, y: 0 }],
  ['ArrowRight', { x: 1, y: 0 }],
  ['ArrowUp', { x: 0, y: -1 }],
  ['ArrowDown', { x: 0, y: 1 }],
]);
// 矢印キー1回で動かす量（px）。Shift キーを押しながらなら、大きく動かす
const NUDGE_STEP = 1;
const NUDGE_STEP_LARGE = 10;
// 画像を押してから、これより大きく動かしたらドラッグとみなして、画像を動かし始める（画面の上の px）。
// ここまで動かさずに離したら「押しただけ」とみなす（押すときに少しぶれても画像が動かず、もう一度押せば選ぶのをやめられるように）。
// 指はマウスよりぶれやすいので、指とペンは広くする
const DRAG_START_MOUSE = 3;
const DRAG_START_TOUCH = 10;
// ボタン・入力欄・選択肢（label）・リンクなど、押すと何かが起きるもの。ここを押しても、選ぶのはやめない。
// a は、保存するときに render.ts が作って押すダウンロードのリンクのためにも要る（その click もページ全体に届くので、
// a を入れないと、保存するたびに選ぶのをやめてしまう）
const CONTROLS = 'a, button, input, select, textarea, label';

export function initPreviewEditor(actions: PreviewEditorActions): PreviewEditor {
  const stage = byId('preview-stage', HTMLDivElement);
  const canvas = byId('preview', HTMLCanvasElement);
  const selection = byId('selection', HTMLDivElement);
  const label = byId('selection-label', HTMLSpanElement);
  // 今、枠を出している画像の置き方（結合後の画像の上での位置と大きさ。px）
  let current: Placement | null = null;
  // 画像を動かせるか（配置が「自由に置く」か）
  let movable = false;

  // 自動で並べるときは、押して離したとき（click）に選ぶ（スマホで、プレビューの上から画面をスクロールしたときに選ばないように）。
  // もう選んでいた画像なら、選ぶのをやめる
  canvas.addEventListener('click', (event) => {
    const point = toImagePoint(event);
    if (movable || !point) {
      return;
    }
    const wasSelected = actions.select(point.x, point.y);
    if (wasSelected) {
      actions.deselect();
    }
  });
  // 自由に置くときは、押した瞬間に選び、そのままドラッグで動かせるようにする
  canvas.addEventListener('pointerdown', (event) => {
    if (movable && isMainPointer(event)) {
      startMove(event);
    }
  });

  for (const handle of selection.querySelectorAll<HTMLElement>('.handle')) {
    handle.addEventListener('pointerdown', (event) => {
      if (isMainPointer(event)) {
        startResize(event, handle);
      }
    });
  }

  // 枠にフォーカスがあるとき、矢印キーで画像を動かす（ドラッグはマウスと指でしか使えないので、キーボードでも動かせるようにする）
  selection.addEventListener('keydown', (event) => {
    const direction = ARROW_KEYS.get(event.key);
    if (!movable || !direction) {
      return;
    }
    // 矢印キーで画面がスクロールしないようにする
    event.preventDefault();
    const step = event.shiftKey ? NUDGE_STEP_LARGE : NUDGE_STEP;
    actions.nudge(direction.x * step, direction.y * step);
  });

  // 最後に押し始めたのが、プレビューの画像かハンドルの上だったか。
  // 画像やハンドルをドラッグして、プレビューの外で離したときにも click が起きる。Chrome は、ドラッグ中に知らせを集めていた
  // Canvas やハンドルで click を起こすが、ブラウザによっては、押したところと離したところを両方含む要素（ページ全体など）で起こす。
  // それを「何もないところを押した」と取り違えないように、click の場所ではなく、押し始めた場所で決める
  let pressedOnPreview = false;
  document.addEventListener('pointerdown', (event) => {
    pressedOnPreview = isOnPreview(event.target);
  });
  // 画像の外の、何もないところを押したら、選ぶのをやめる。ボタンや入力欄など、押すと何かが起きるものは除く
  // （一覧の欄で大きさを変えたり、↑↓で重なりを入れ替えたりしているときに、押すたびに枠が消えないように）。
  // 押して離したとき（click）に見るので、スマホで画面をスクロールしただけでは、やめない
  document.addEventListener('click', (event) => {
    if (!pressedOnPreview && !isControl(event.target)) {
      actions.deselect();
    }
  });

  // 画面の幅が変わって、プレビューの表示の大きさや位置が変わったら、枠の位置を合わせ直す
  const observer = new ResizeObserver(() => placeSelection());
  observer.observe(stage);
  observer.observe(canvas);

  // 画面の上の位置を、結合後の画像の上の位置（px）に直す。ratio は「結合後の画像の px ÷ 画面の上の px」
  // （Canvas は CSS で縮めて表示しているため）。プレビューが表示されていなければ null
  function toImagePoint(event: MouseEvent): { x: number; y: number; ratio: number } | null {
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0) {
      return null;
    }
    const ratio = canvas.width / rect.width;
    return { x: (event.clientX - rect.left) * ratio, y: (event.clientY - rect.top) * ratio, ratio };
  }

  // 押したものが、プレビューの画像（Canvas）か、枠のハンドルか（枠そのものは押せないので、枠の中で押せるのはハンドルだけ）
  function isOnPreview(target: EventTarget | null): boolean {
    return target === canvas || (target instanceof Node && selection.contains(target));
  }

  // 枠を、選んでいる画像の上に置く
  function placeSelection(): void {
    const rect = canvas.getBoundingClientRect();
    if (!current || rect.width === 0) {
      selection.hidden = true;
      return;
    }
    const stageRect = stage.getBoundingClientRect();
    // 結合後の画像の px を、画面の上の px に直す割合（Canvas の幅は、結合後の画像の幅と同じ）
    const ratio = rect.width / canvas.width;
    const { x, y, width, height } = current;
    // 位置と大きさは画像ごとに変わるので、クラスでは決められない。style に直接入れる
    selection.style.left = `${rect.left - stageRect.left + x * ratio}px`;
    selection.style.top = `${rect.top - stageRect.top + y * ratio}px`;
    selection.style.width = `${width * ratio}px`;
    selection.style.height = `${height * ratio}px`;
    selection.hidden = false;
  }

  // 画像のドラッグ（自由に置くとき）。押した位置の画像を選び、離すまで動かす。
  // ドラッグせずに離したとき（押しただけ）は動かさず、もう選んでいた画像なら、選ぶのをやめる
  function startMove(event: PointerEvent): void {
    const point = toImagePoint(event);
    if (!point) {
      return;
    }
    const wasSelected = actions.select(point.x, point.y);
    if (!actions.moveStart()) {
      return;
    }
    // ドラッグ中に文字が選ばれたりしないようにする
    event.preventDefault();
    const startX = event.clientX;
    const startY = event.clientY;
    const dragStart = event.pointerType === 'mouse' ? DRAG_START_MOUSE : DRAG_START_TOUCH;
    // ドラッグになったか。一度 dragStart より遠くへ動かしたら、離すまでドラッグのまま（押した位置の近くに戻しても動かせる）
    let dragging = false;
    trackPointer(
      canvas,
      event.pointerId,
      (moveEvent) => {
        const dx = moveEvent.clientX - startX;
        const dy = moveEvent.clientY - startY;
        if (Math.hypot(dx, dy) > dragStart) {
          dragging = true;
        }
        if (!dragging) {
          return;
        }
        // 動かした量は、ドラッグを始めたときの割合で、結合後の画像の上の px に直す
        // （画像を外へ動かすと台紙が広がり、プレビューの表示の割合が途中で変わるため）
        actions.move(dx * point.ratio, dy * point.ratio);
      },
      () => {
        if (!dragging && wasSelected) {
          actions.deselect();
        }
      },
    );
  }

  // ハンドルのドラッグ。大きさを変える
  function startResize(event: PointerEvent, handle: HTMLElement): void {
    if (!current) {
      return;
    }
    // ドラッグ中に文字が選ばれたりしないようにする。
    // 指でドラッグしても画面がスクロールしないのは、CSS で .handle に付けた touch-action: none のため（preventDefault ではスクロールは止まらない）
    event.preventDefault();
    // どのハンドルか。右・下は 1、左・上は -1（外へ引くと大きくなる向き）。辺の真ん中のハンドルは、動かない向きが 0
    const signX = Number(handle.dataset.x);
    const signY = Number(handle.dataset.y);
    const startX = event.clientX;
    const startY = event.clientY;
    // ドラッグを始めたときの、画面の上での枠の幅と高さ
    const { width, height } = selection.getBoundingClientRect();
    actions.resizeStart(signX, signY);

    trackPointer(handle, event.pointerId, (moveEvent) => {
      // 外へ向かって動かした量（内へ押すとマイナス）
      const dx = (moveEvent.clientX - startX) * signX;
      const dy = (moveEvent.clientY - startY) * signY;
      actions.resize(resizeRatio(signX, signY, dx, dy, width, height));
    });
  }

  return {
    show(placement, text, name) {
      current = placement;
      label.textContent = text;
      selection.setAttribute('aria-label', `${name}（矢印キーで動かせます）`);
      placeSelection();
    },
    setMovable(value) {
      movable = value;
      // 自由に置くときは、画像の上でドラッグしても画面がスクロールしないようにする（CSS の .is-free）
      stage.classList.toggle('is-free', value);
      // 自由に置くときだけ、枠に Tab キーで移れるようにし、読み上げにも出す（矢印キーで動かすため）
      if (value) {
        selection.tabIndex = 0;
        selection.removeAttribute('aria-hidden');
      } else {
        selection.removeAttribute('tabindex');
        selection.setAttribute('aria-hidden', 'true');
      }
    },
  };
}

// ハンドルを外へ dx, dy（画面の上の px）動かしたときの、大きさの割合。width, height はドラッグを始めたときの枠の大きさ
function resizeRatio(signX: number, signY: number, dx: number, dy: number, width: number, height: number): number {
  // 左右の辺: 横に動かした分だけ、幅を変える（辺が指やマウスにぴったりついてくる）
  if (signY === 0) {
    return 1 + dx / width;
  }
  // 上下の辺: 縦に動かした分だけ、高さを変える
  if (signX === 0) {
    return 1 + dy / height;
  }
  // 角: 動かした量を、枠の対角線の向きに投影して、大きさの割合にする（角を外へ引けば大きく、内へ押せば小さく）
  return 1 + (dx * width + dy * height) / (width * width + height * height);
}

// マウスの左ボタンか、1本目の指・ペンで押したか。右クリック（ブラウザのメニューを出す）や2本目の指では、ドラッグを始めない
function isMainPointer(event: PointerEvent): boolean {
  return event.button === 0 && event.isPrimary;
}

// 押したものが、押すと何かが起きるもの（CONTROLS）か。label の中の文字を押したときのように、
// 押した要素を囲む要素がそれなら、それを押したとみなす
function isControl(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(CONTROLS) !== null;
}

// 指やマウスを離すまで、動くたびに onMove を呼び、離したら onUp を呼ぶ。マウスでも指でも同じように動くよう、Pointer Events を使う
function trackPointer(
  target: HTMLElement,
  pointerId: number,
  onMove: (event: PointerEvent) => void,
  onUp: () => void = () => {},
): void {
  // 指やマウスが target の外に出ても、離すまで target に知らせが来るようにする
  target.setPointerCapture(pointerId);
  // 押した指（やマウス）の知らせだけを使う（2本目の指が target の上で動いたり離れたりしても、ドラッグが飛んだり終わったりしないように）
  const move = (event: PointerEvent) => {
    if (event.pointerId === pointerId) {
      onMove(event);
    }
  };
  const end = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) {
      return;
    }
    target.removeEventListener('pointermove', move);
    target.removeEventListener('pointerup', end);
    target.removeEventListener('pointercancel', end);
    // ブラウザがドラッグを止めたとき（pointercancel）は、離したのではないので onUp を呼ばない
    if (event.type === 'pointerup') {
      onUp();
    }
  };
  target.addEventListener('pointermove', move);
  target.addEventListener('pointerup', end);
  target.addEventListener('pointercancel', end);
}
