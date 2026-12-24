// プレビューの画像をクリックして選択し、四隅のハンドルをドラッグして、その画像のサイズを変える（PowerPoint のような操作）。
// 配置で「自由に置く」を選んでいるときは、画像をドラッグするか、選択枠にフォーカスして矢印キーを押すと、画像を動かせる。
// また、上下左右の辺の真ん中のハンドルで、高さや幅だけを変えられる（画像はゆがむ。辺のハンドルは CSS で自由に置くときだけ出す）。
// 選択中の画像をもう一度クリックするか、画像の外の何もないところをクリックすると、選択を解除して枠を消す（枠があると全体が見えにくいため）。
// このファイルは、クリックした位置とドラッグ量（と、クリックだけかドラッグしたか）を app.ts に伝え、選択中の画像に枠を出すだけ。
// どの画像を選ぶか、倍率や位置をいくつにするかは app.ts が決める
import type { Placement } from './layout.ts';
import { byId } from './util.ts';

type PreviewEditorActions = {
  // プレビューがクリックされた。x, y は結合後の画像上の位置（px）。その位置の画像を選択する（画像のないところなら、選択を解除する）。
  // クリックした画像がすでに選択中なら true を返す（もう一度クリックしただけなら、このファイルが deselect を呼んで選択を解除する）
  select: (x: number, y: number) => boolean;
  // 選択を解除する（枠とハンドルを消す）
  deselect: () => void;
  // ハンドルのドラッグを始めた。signX・signY は、どのハンドルか（右・下なら 1、左・上なら -1。
  // 辺の真ん中のハンドルでは、動かない向きが 0。上下の辺は signX が 0、左右の辺は signY が 0）
  resizeStart: (signX: number, signY: number) => void;
  // ドラッグを始めたときの大きさを 1 として、どれだけの大きさにしたいか（0.5 なら半分、2 なら 2 倍）。
  // 角なら画像全体の、上下の辺なら高さの、左右の辺なら幅の割合
  resize: (ratio: number) => void;
  // 選択中の画像を動かし始める（自由に置くとき）。動かせる画像を選んでいれば true
  moveStart: () => boolean;
  // 動かし始めた位置からの移動量（結合後の画像上の px）
  move: (dx: number, dy: number) => void;
  // 矢印キーで、選択中の画像を動かす（結合後の画像上の px）
  nudge: (dx: number, dy: number) => void;
};

export type PreviewEditor = {
  // 選択中の画像に枠とハンドルを出す。placement が null なら消す。label は枠の左上に出すテキスト（倍率）、name は画像のファイル名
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
// 矢印キー1回の移動量（px）。Shift キーを押しながらなら、大きく動かす
const NUDGE_STEP = 1;
const NUDGE_STEP_LARGE = 10;
// 画像を押してから、これより大きく動かしたらドラッグとみなして、画像を動かし始める（表示上の px）。
// ここまで動かさずに離したらクリックとみなす（押すときに少しぶれても画像が動かず、もう一度クリックすれば選択を解除できるように）。
// 指はマウスよりぶれやすいので、指とペンは広くする
const DRAG_START_MOUSE = 3;
const DRAG_START_TOUCH = 10;
// ボタン・入力欄・選択肢（label）・リンクなど、クリックすると何かが起きるもの。ここをクリックしても、選択は解除しない。
// a は、保存するときに render.ts が作ってクリックするダウンロードリンクのためにも必要（その click も document まで伝わるので、
// a を入れないと、保存するたびに選択が解除されてしまう）
const CONTROLS = 'a, button, input, select, textarea, label';

export function initPreviewEditor(actions: PreviewEditorActions): PreviewEditor {
  const stage = byId('preview-stage', HTMLDivElement);
  const canvas = byId('preview', HTMLCanvasElement);
  const selection = byId('selection', HTMLDivElement);
  const label = byId('selection-label', HTMLSpanElement);
  // 今、枠を出している画像の配置（結合後の画像上の位置とサイズ。px）
  let current: Placement | null = null;
  // 画像を動かせるか（配置が「自由に置く」か）
  let movable = false;

  // 自動で並べるときは、click で選択する（スマホで、プレビューの上から画面をスクロールしたときに選択しないように）。
  // すでに選択中の画像なら、選択を解除する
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
  // 自由に置くときは、pointerdown の時点で選択し、そのままドラッグで動かせるようにする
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

  // 最後の pointerdown が、プレビューの画像かハンドルの上だったか。
  // 画像やハンドルをドラッグして、プレビューの外で離したときにも click が発生する。Chrome は、ドラッグ中にポインターをキャプチャしていた
  // Canvas やハンドルで click を発生させるが、ブラウザによっては、pointerdown と pointerup の要素の共通の祖先（ページ全体など）で発生させる。
  // それを「何もないところをクリックした」と誤認しないように、click の発生場所ではなく、pointerdown の場所で判定する
  let pressedOnPreview = false;
  document.addEventListener('pointerdown', (event) => {
    pressedOnPreview = isOnPreview(event.target);
  });
  // 画像の外の、何もないところをクリックしたら、選択を解除する。ボタンや入力欄など、クリックすると何かが起きるものは除く
  // （一覧の欄でサイズを変えたり、↑↓で重なり順を入れ替えたりしているときに、クリックするたびに枠が消えないように）。
  // click で判定するので、スマホで画面をスクロールしただけでは解除しない
  document.addEventListener('click', (event) => {
    if (!pressedOnPreview && !isControl(event.target)) {
      actions.deselect();
    }
  });

  // 画面の幅が変わって、プレビューの表示の大きさや位置が変わったら、枠の位置を合わせ直す
  const observer = new ResizeObserver(() => placeSelection());
  observer.observe(stage);
  observer.observe(canvas);

  // 表示上の位置を、結合後の画像上の位置（px）に変換する。ratio は「結合後の画像の px ÷ 表示上の px」
  // （Canvas は CSS で縮めて表示しているため）。プレビューが表示されていなければ null
  function toImagePoint(event: MouseEvent): { x: number; y: number; ratio: number } | null {
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0) {
      return null;
    }
    const ratio = canvas.width / rect.width;
    return { x: (event.clientX - rect.left) * ratio, y: (event.clientY - rect.top) * ratio, ratio };
  }

  // 押した要素が、プレビューの画像（Canvas）か、枠のハンドルか（枠そのものは pointer-events: none なので、枠の中で押せるのはハンドルだけ）
  function isOnPreview(target: EventTarget | null): boolean {
    return target === canvas || (target instanceof Node && selection.contains(target));
  }

  // 枠を、選択中の画像の上に置く
  function placeSelection(): void {
    const rect = canvas.getBoundingClientRect();
    if (!current || rect.width === 0) {
      selection.hidden = true;
      return;
    }
    const stageRect = stage.getBoundingClientRect();
    // 結合後の画像の px を、表示上の px に変換する割合（Canvas の幅は、結合後の画像の幅と同じ）
    const ratio = rect.width / canvas.width;
    const { x, y, width, height } = current;
    // 位置と大きさは画像ごとに変わるので、クラスでは決められない。style に直接設定する
    selection.style.left = `${rect.left - stageRect.left + x * ratio}px`;
    selection.style.top = `${rect.top - stageRect.top + y * ratio}px`;
    selection.style.width = `${width * ratio}px`;
    selection.style.height = `${height * ratio}px`;
    selection.hidden = false;
  }

  // 画像のドラッグ（自由に置くとき）。押した位置の画像を選択し、離すまで動かす。
  // ドラッグせずに離したとき（クリックだけ）は動かさず、すでに選択中の画像なら、選択を解除する
  function startMove(event: PointerEvent): void {
    const point = toImagePoint(event);
    if (!point) {
      return;
    }
    const wasSelected = actions.select(point.x, point.y);
    if (!actions.moveStart()) {
      return;
    }
    // ドラッグ中にテキストが選択されないようにする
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
        // 移動量は、ドラッグを始めたときの割合で、結合後の画像上の px に変換する
        // （画像を外へ動かすと結合後の画像が広がり、プレビューの表示倍率が途中で変わるため）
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
    // ドラッグ中にテキストが選択されないようにする。
    // 指でドラッグしても画面がスクロールしないのは、CSS で .handle に付けた touch-action: none のため（preventDefault ではスクロールは止まらない）
    event.preventDefault();
    // どのハンドルか。右・下は 1、左・上は -1（外へ引くと大きくなる向き）。辺の真ん中のハンドルは、動かない向きが 0
    const signX = Number(handle.dataset.x);
    const signY = Number(handle.dataset.y);
    const startX = event.clientX;
    const startY = event.clientY;
    // ドラッグを始めたときの、表示上の枠の幅と高さ
    const { width, height } = selection.getBoundingClientRect();
    actions.resizeStart(signX, signY);

    trackPointer(handle, event.pointerId, (moveEvent) => {
      // 外向きの移動量（内側へ動かすとマイナス）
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
      // 自由に置くときだけ、枠に Tab キーでフォーカスできるようにし、スクリーンリーダーにも伝える（矢印キーで動かすため）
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

// ハンドルを外へ dx, dy（表示上の px）動かしたときの、サイズの割合。width, height はドラッグを始めたときの枠の大きさ
function resizeRatio(signX: number, signY: number, dx: number, dy: number, width: number, height: number): number {
  // 左右の辺: 横に動かした分だけ、幅を変える（辺がポインターに追従する）
  if (signY === 0) {
    return 1 + dx / width;
  }
  // 上下の辺: 縦に動かした分だけ、高さを変える
  if (signX === 0) {
    return 1 + dy / height;
  }
  // 角: 動かした量を、枠の対角線の向きに投影して、大きさの割合にする（角を外へ動かせば大きく、内側へ動かせば小さく）
  return 1 + (dx * width + dy * height) / (width * width + height * height);
}

// マウスの左ボタンか、1本目の指・ペンで押したか。右クリック（ブラウザのメニューを出す）や2本目の指では、ドラッグを始めない
function isMainPointer(event: PointerEvent): boolean {
  return event.button === 0 && event.isPrimary;
}

// 押した要素が CONTROLS に当たるか。label の中のテキストを押したときのように、
// 祖先の要素が当たる場合も、それを押したとみなす（closest で探す）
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
  // 指やマウスが target の外に出ても、離すまで target にイベントが届くようにする（ポインターキャプチャ）
  target.setPointerCapture(pointerId);
  // 押した指（やマウス）のイベントだけを使う（2本目の指が target の上で動いたり離れたりしても、ドラッグが飛んだり終わったりしないように）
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
