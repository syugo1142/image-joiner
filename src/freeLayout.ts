// 配置で「自由に置く」を選んだときの計算。画像ごとに覚えている位置（FreeBox）から、結合後のサイズと、
// それぞれの画像を置く位置・大きさを出す。layout.ts と同じく、画面（DOM）や Canvas を使わない計算だけのファイル
//
// 結合後の画像（台紙）は、すべての画像がちょうど入る大きさにする（はみ出して切れる部分も、余計な余白も作らない）。
// そのため、位置は「台紙の左上から」ではなく画像どうしの位置関係として持ち、いちばん左・いちばん上の画像が台紙の端に来るようにずらす。
// 重なったところは、あとの画像（一覧の下にある画像）が上になる（render.ts が一覧の順に描くため）
import { applyScale, type Layout, type Placement } from './layout.ts';

// 自由に置いた画像の位置（x, y。ドラッグで動かすので小数のこともある）と、倍率 100% のときの大きさ（width, height）
export type FreeBox = { x: number; y: number; width: number; height: number };
// 配置を計算する画像。scale は画像ごとの倍率（%）で、box の大きさに掛ける
export type FreeItem = { box: FreeBox; scale: number };

type Size = { width: number; height: number };

export function calculateFreeLayout(items: FreeItem[]): Layout {
  if (items.length === 0) {
    return { width: 0, height: 0, placements: [] };
  }
  const rects = items.map(placeItem);
  const { left, top, right, bottom } = bounds(rects);
  return {
    width: right - left,
    height: bottom - top,
    placements: rects.map((rect) => ({ ...rect, x: rect.x - left, y: rect.y - top })),
  };
}

// 「自由に置く」に切り替えたときの位置。自動で並べた配置を、そのまま動かし始める位置にする。
// 位置は倍率を掛けた配置（scaled）から、大きさは倍率をすべて 100% にした配置（unscaled）から取る
// （倍率はそのまま残すので、切り替えても見た目は変わらない）。どちらも画像と同じ順番に並んでいる
export function boxesFromLayout(scaled: Layout, unscaled: Layout): FreeBox[] {
  return scaled.placements.map((placement, index) => ({
    x: placement.x,
    y: placement.y,
    width: unscaled.placements[index].width,
    height: unscaled.placements[index].height,
  }));
}

// 自由に置いているときに足した画像の位置。今ある画像のいちばん下に、左端をそろえて置く。
// 台紙より幅の広い画像は、台紙の幅まで縮める（拡大はしない。「そろえる」と同じ考え）
export function appendBox(items: FreeItem[], image: Size): FreeBox {
  if (items.length === 0) {
    return { x: 0, y: 0, width: image.width, height: image.height };
  }
  const { left, right, bottom } = bounds(items.map(placeItem));
  const width = Math.min(image.width, right - left);
  const height = Math.max(1, Math.round((image.height * width) / image.width));
  return { x: left, y: bottom, width, height };
}

// 四隅のハンドルで大きさを変えたときの位置と大きさ。ドラッグしている角の反対の角は動かさない
// （右下の角を引けば左上が、左上の角を引けば右下が、その場に残る。パワーポイントと同じ）。
// start と startScale はドラッグを始めたときの位置と倍率。signX・signY はドラッグしている角で、右・下なら 1、左・上なら -1
export function resizeFromCorner(
  start: FreeBox,
  startScale: number,
  scale: number,
  signX: number,
  signY: number,
): FreeBox {
  const before = applyScale(start, startScale);
  const after = applyScale(start, scale);
  return {
    ...start,
    x: signX < 0 ? start.x + before.width - after.width : start.x,
    y: signY < 0 ? start.y + before.height - after.height : start.y,
  };
}

// 画像を置く位置と大きさ。位置は四捨五入して px にそろえ、大きさには倍率を掛ける
function placeItem(item: FreeItem): Placement {
  const size = applyScale(item.box, item.scale);
  return { x: Math.round(item.box.x), y: Math.round(item.box.y), width: size.width, height: size.height };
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
