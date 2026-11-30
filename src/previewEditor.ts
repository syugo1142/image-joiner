// プレビューの画像を押して選び、四隅のハンドルをドラッグして、その画像の大きさを変える（パワーポイントのような操作）
// このファイルは、押した位置とドラッグの量を app.ts に伝え、選んでいる画像に枠を出すだけ。
// どの画像を選ぶか、倍率をいくつにするかは app.ts が決める
import type { Placement } from './layout.ts';
import { byId } from './util.ts';

export type PreviewEditorActions = {
  // プレビューを押した。x, y は、結合後の画像の上での位置（px）
  select: (x: number, y: number) => void;
  // ハンドルのドラッグを始めた
  resizeStart: () => void;
  // ドラッグを始めたときの大きさを 1 として、どれだけの大きさにしたいか（0.5 なら半分、2 なら 2 倍）
  resize: (ratio: number) => void;
};

export type PreviewEditor = {
  // 選んでいる画像に枠とハンドルを出す。placement が null なら消す。
  // canvasWidth は結合後の画像の幅（px）、label は枠の左上に出す文（倍率）
  show: (placement: Placement | null, canvasWidth: number, label: string) => void;
};

export function initPreviewEditor(actions: PreviewEditorActions): PreviewEditor {
  const stage = byId('preview-stage', HTMLDivElement);
  const canvas = byId('preview', HTMLCanvasElement);
  const selection = byId('selection', HTMLDivElement);
  const label = byId('selection-label', HTMLSpanElement);
  // 今、枠を出している画像の置き方と、結合後の画像の幅
  let current: { placement: Placement; canvasWidth: number } | null = null;

  canvas.addEventListener('click', (event) => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0) {
      return;
    }
    // Canvas は CSS で縮めて表示しているので、画面の上の位置を、結合後の画像の上の位置（px）に直す
    const ratio = canvas.width / rect.width;
    actions.select((event.clientX - rect.left) * ratio, (event.clientY - rect.top) * ratio);
  });

  for (const handle of selection.querySelectorAll<HTMLElement>('.handle')) {
    handle.addEventListener('pointerdown', (event) => startDrag(event, handle));
  }

  // 画面の幅が変わって、プレビューの表示の大きさや位置が変わったら、枠の位置を合わせ直す
  const observer = new ResizeObserver(() => placeSelection());
  observer.observe(stage);
  observer.observe(canvas);

  // 枠を、選んでいる画像の上に置く
  function placeSelection(): void {
    const rect = canvas.getBoundingClientRect();
    if (!current || rect.width === 0) {
      selection.hidden = true;
      return;
    }
    const stageRect = stage.getBoundingClientRect();
    // 結合後の画像の px を、画面の上の px に直す割合
    const ratio = rect.width / current.canvasWidth;
    const { x, y, width, height } = current.placement;
    // 位置と大きさは画像ごとに変わるので、クラスでは決められない。style に直接入れる
    selection.style.left = `${rect.left - stageRect.left + x * ratio}px`;
    selection.style.top = `${rect.top - stageRect.top + y * ratio}px`;
    selection.style.width = `${width * ratio}px`;
    selection.style.height = `${height * ratio}px`;
    selection.hidden = false;
  }

  // ハンドルのドラッグ。マウスでも指でも同じように動くよう、Pointer Events を使う
  function startDrag(event: PointerEvent, handle: HTMLElement): void {
    if (!current) {
      return;
    }
    // ドラッグ中に文字が選ばれたり、画面がスクロールしたりしないようにする
    event.preventDefault();
    // どの角か。右・下の角は 1、左・上の角は -1（外へ引くと大きくなる向き）
    const signX = Number(handle.dataset.x);
    const signY = Number(handle.dataset.y);
    const startX = event.clientX;
    const startY = event.clientY;
    // ドラッグを始めたときの、画面の上での枠の幅と高さ
    const { width, height } = selection.getBoundingClientRect();
    // 指やマウスがハンドルの外に出ても、離すまでこのハンドルに知らせが来るようにする
    handle.setPointerCapture(event.pointerId);
    actions.resizeStart();

    const move = (moveEvent: PointerEvent) => {
      const dx = (moveEvent.clientX - startX) * signX;
      const dy = (moveEvent.clientY - startY) * signY;
      // 動かした量を、枠の対角線の向きに投影して、大きさの割合にする（角を外へ引けば大きく、内へ押せば小さく）
      actions.resize(1 + (dx * width + dy * height) / (width * width + height * height));
    };
    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  }

  return {
    show(placement, canvasWidth, text) {
      current = placement ? { placement, canvasWidth } : null;
      label.textContent = text;
      placeSelection();
    },
  };
}
