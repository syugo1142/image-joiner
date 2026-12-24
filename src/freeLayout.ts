// 配置で「自由に置く」を選んだときの計算。画像ごとに保持している位置と倍率（FreeBox）から、結合後のサイズと、
// それぞれの画像を置く位置・大きさを出す。layout.ts と同じく、画面（DOM）や Canvas を使わない計算だけのファイル
//
// 結合後の画像は、すべての画像がちょうど入るサイズにする（はみ出して切れる部分も、余計な余白も作らない）。
// そのため、位置は「結合後の画像の左上から」ではなく画像どうしの相対位置として持ち、いちばん左・いちばん上の画像が結合後の画像の端に来るようにずらす。
// 重なったところは、あとの画像（一覧の下にある画像）が上になる（render.ts が一覧の順に描くため）
import { DEFAULT_SCALE, MAX_SCALE, MIN_SCALE, normalizeScale, type Layout, type Placement } from './layout.ts';

// 自由に置いた画像の位置と大きさ。
// x, y は位置（ドラッグで動かすので小数のこともある）。width, height は倍率 100% のときの大きさ。
// scaleX, scaleY は幅と高さの倍率（%）。辺のハンドルで片方だけ変えられる（違う値にすると、画像はゆがむ）
export type FreeBox = { x: number; y: number; width: number; height: number; scaleX: number; scaleY: number };

type Size = { width: number; height: number };

export function calculateFreeLayout(boxes: FreeBox[]): Layout {
  if (boxes.length === 0) {
    return { width: 0, height: 0, placements: [] };
  }
  const rects = boxes.map(placeBox);
  const { left, top, right, bottom } = bounds(rects);
  return {
    width: right - left,
    height: bottom - top,
    placements: rects.map((rect) => ({ ...rect, x: rect.x - left, y: rect.y - top })),
  };
}

// 「自由に置く」に切り替えたときの位置。自動で並べた配置を、そのまま動かし始める位置にする。
// 位置は倍率を掛けた配置（scaled）から、大きさは倍率をすべて 100% にした配置（unscaled）から取り、
// 自動で並べるときの倍率（scales）を、幅と高さの倍率にする（切り替えても見た目は変わらない）。どれも画像と同じ順番に並んでいる
export function boxesFromLayout(scaled: Layout, unscaled: Layout, scales: number[]): FreeBox[] {
  return scaled.placements.map((placement, index) => ({
    x: placement.x,
    y: placement.y,
    width: unscaled.placements[index].width,
    height: unscaled.placements[index].height,
    scaleX: scales[index],
    scaleY: scales[index],
  }));
}

// 自由に置いているときに追加した画像の位置。今ある画像のいちばん下に、左端をそろえて置く。
// 結合後の画像より幅の広い画像は、その幅まで縮める（拡大はしない。「そろえる」と同じ考え）。倍率は 100%
export function appendBox(boxes: FreeBox[], image: Size): FreeBox {
  if (boxes.length === 0) {
    return { x: 0, y: 0, width: image.width, height: image.height, scaleX: DEFAULT_SCALE, scaleY: DEFAULT_SCALE };
  }
  const { left, right, bottom } = bounds(boxes.map(placeBox));
  const width = Math.min(image.width, right - left);
  const height = Math.max(1, Math.round((image.height * width) / image.width));
  return { x: left, y: bottom, width, height, scaleX: DEFAULT_SCALE, scaleY: DEFAULT_SCALE };
}

// ハンドルで大きさを変えたときの位置と倍率。start はドラッグを始めたときの位置と倍率、
// ratio はドラッグを始めたときの大きさを 1 とした大きさの割合（0.5 なら半分）。
// signX・signY はどのハンドルか。右・下なら 1、左・上なら -1、辺の真ん中のハンドルでは動かない向きが 0
// （上下の辺は signX が 0、左右の辺は signY が 0）。ドラッグしている角や辺の反対側は動かさない（PowerPoint と同じ）
export function resizeFreeBox(start: FreeBox, ratio: number, signX: number, signY: number): FreeBox {
  const scales = resizedScales(start, ratio, signX, signY);
  const before = scaledSize(start);
  const after = scaledSize({ ...start, ...scales });
  return {
    ...start,
    ...scales,
    x: signX < 0 ? start.x + before.width - after.width : start.x,
    y: signY < 0 ? start.y + before.height - after.height : start.y,
  };
}

// ハンドルで変えたあとの倍率。角なら幅と高さを同じ割合で（形を保つ）、上下の辺なら高さだけ、左右の辺なら幅だけ変える
function resizedScales(start: FreeBox, ratio: number, signX: number, signY: number): { scaleX: number; scaleY: number } {
  if (signX !== 0 && signY !== 0) {
    // 角: 幅か高さのどちらかが範囲（10〜200%）の端に達したら、そこで止める（片方だけ止まると、形が変わってしまうため）
    const min = Math.max(MIN_SCALE / start.scaleX, MIN_SCALE / start.scaleY);
    const max = Math.min(MAX_SCALE / start.scaleX, MAX_SCALE / start.scaleY);
    const clamped = Math.min(max, Math.max(min, ratio));
    return { scaleX: normalizeScale(start.scaleX * clamped), scaleY: normalizeScale(start.scaleY * clamped) };
  }
  return {
    scaleX: signX === 0 ? start.scaleX : normalizeScale(start.scaleX * ratio),
    scaleY: signY === 0 ? start.scaleY : normalizeScale(start.scaleY * ratio),
  };
}

// 倍率を掛けた大きさ。1px より小さくしない
function scaledSize(box: FreeBox): Size {
  return {
    width: Math.max(1, Math.round((box.width * box.scaleX) / 100)),
    height: Math.max(1, Math.round((box.height * box.scaleY) / 100)),
  };
}

// 画像を置く位置と大きさ。位置は四捨五入して px にそろえ、大きさには倍率を掛ける
function placeBox(box: FreeBox): Placement {
  return { x: Math.round(box.x), y: Math.round(box.y), ...scaledSize(box) };
}

// すべての画像が入る範囲（いちばん左・上・右・下の端）
function bounds(rects: Placement[]): { left: number; top: number; right: number; bottom: number } {
  return {
    left: Math.min(...rects.map((rect) => rect.x)),
    top: Math.min(...rects.map((rect) => rect.y)),
    right: Math.max(...rects.map((rect) => rect.x + rect.width)),
    bottom: Math.max(...rects.map((rect) => rect.y + rect.height)),
  };
}
