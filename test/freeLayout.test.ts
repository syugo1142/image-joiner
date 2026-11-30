// 「自由に置く」ときの配置の計算（src/freeLayout.ts）のテスト。npm test で動かす
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  appendBox,
  boxesFromLayout,
  calculateFreeLayout,
  resizeFromCorner,
  type FreeBox,
} from '../src/freeLayout.ts';
import { calculateLayout, type LayoutOptions } from '../src/layout.ts';

// 倍率 100% の画像
const at = (box: FreeBox) => ({ box, scale: 100 });

test('画像がないときは、大きさ 0 で何も置かない', () => {
  assert.deepEqual(calculateFreeLayout([]), { width: 0, height: 0, placements: [] });
});

test('台紙は、すべての画像がちょうど入る大きさにし、いちばん左・上の画像を台紙の端に置く', () => {
  const layout = calculateFreeLayout([
    at({ x: 50, y: 30, width: 100, height: 100 }),
    at({ x: 200, y: 80, width: 60, height: 40 }),
  ]);
  assert.deepEqual(layout, {
    width: 210, // 50 から 260 まで
    height: 100, // 30 から 130 まで
    placements: [
      { x: 0, y: 0, width: 100, height: 100 },
      { x: 150, y: 50, width: 60, height: 40 },
    ],
  });
});

test('左や上へ動かして位置がマイナスになっても、台紙が広がり、画像は切れない', () => {
  const layout = calculateFreeLayout([
    at({ x: 0, y: 0, width: 100, height: 100 }),
    at({ x: -40, y: -20, width: 50, height: 50 }),
  ]);
  assert.deepEqual(layout, {
    width: 140,
    height: 120,
    placements: [
      { x: 40, y: 20, width: 100, height: 100 },
      { x: 0, y: 0, width: 50, height: 50 },
    ],
  });
});

test('重ねて置ける（重なりは一覧の順のまま。あとの画像が上に描かれる）', () => {
  const layout = calculateFreeLayout([
    at({ x: 0, y: 0, width: 100, height: 100 }),
    at({ x: 50, y: 50, width: 100, height: 100 }),
  ]);
  assert.deepEqual(layout.placements, [
    { x: 0, y: 0, width: 100, height: 100 },
    { x: 50, y: 50, width: 100, height: 100 },
  ]);
  assert.equal(layout.width, 150);
});

test('倍率を掛けた大きさで置き、位置は四捨五入して px にそろえる', () => {
  const layout = calculateFreeLayout([
    { box: { x: 10.4, y: 20.6, width: 200, height: 100 }, scale: 50 },
    at({ x: 0, y: 0, width: 10, height: 10 }),
  ]);
  assert.deepEqual(layout.placements[0], { x: 10, y: 21, width: 100, height: 50 });
});

test('切り替え: 自動の並びから作った位置は、自動の並びと同じ配置になる（切り替えても見た目が変わらない）', () => {
  const images = [
    { width: 400, height: 300 },
    { width: 200, height: 200, scale: 50 },
    { width: 300, height: 100, besidePrevious: true },
  ];
  const cases: LayoutOptions[] = [
    { direction: 'vertical', sizeMode: 'fit', gap: 10 },
    { direction: 'vertical', sizeMode: 'original', gap: 0 },
    { direction: 'horizontal', sizeMode: 'fit', gap: 24 },
    { direction: 'horizontal', sizeMode: 'original', gap: 5 },
  ];
  for (const options of cases) {
    const scaled = calculateLayout(images, options);
    const unscaled = calculateLayout(
      images.map((image) => ({ ...image, scale: 100 })),
      options,
    );
    const boxes = boxesFromLayout(scaled, unscaled);
    // 大きさは倍率 100% のときの大きさで持ち、倍率はそのまま残す
    const { x, y } = scaled.placements[1];
    const { width, height } = unscaled.placements[1];
    assert.deepEqual(boxes[1], { x, y, width, height });
    const items = boxes.map((box, index) => ({ box, scale: images[index].scale ?? 100 }));
    assert.deepEqual(calculateFreeLayout(items), scaled, `${options.direction}・${options.sizeMode}`);
  }
});

test('足した画像: 今ある画像のいちばん下に、左端をそろえて置く', () => {
  const items = [at({ x: 20, y: 0, width: 300, height: 100 }), at({ x: 100, y: 150, width: 50, height: 50 })];
  assert.deepEqual(appendBox(items, { width: 200, height: 80 }), { x: 20, y: 200, width: 200, height: 80 });
});

test('足した画像: 台紙より幅が広ければ台紙の幅まで縮め、狭ければ拡大しない', () => {
  const items = [at({ x: 0, y: 0, width: 300, height: 100 })];
  assert.deepEqual(appendBox(items, { width: 600, height: 401 }), { x: 0, y: 100, width: 300, height: 201 });
  assert.deepEqual(appendBox(items, { width: 100, height: 100 }), { x: 0, y: 100, width: 100, height: 100 });
});

test('足した画像: 台紙の幅や下の端は、倍率を掛けた大きさで決める', () => {
  const items = [{ box: { x: 0, y: 0, width: 400, height: 200 }, scale: 50 }];
  assert.deepEqual(appendBox(items, { width: 400, height: 400 }), { x: 0, y: 100, width: 200, height: 200 });
});

test('足した画像: 1枚目は、元の大きさで左上に置く', () => {
  assert.deepEqual(appendBox([], { width: 640, height: 480 }), { x: 0, y: 0, width: 640, height: 480 });
});

test('大きさを変える: 右下の角をドラッグすると、左上の角はその場に残る', () => {
  const start = { x: 100, y: 50, width: 200, height: 100 };
  assert.deepEqual(resizeFromCorner(start, 100, 50, 1, 1), start);
});

test('大きさを変える: 左上の角をドラッグすると、右下の角はその場に残る', () => {
  const start = { x: 100, y: 50, width: 200, height: 100 };
  const box = resizeFromCorner(start, 100, 50, -1, -1);
  assert.deepEqual(box, { x: 200, y: 100, width: 200, height: 100 });
  // 右下の角は、もとの (300, 150) のまま
  const [placed] = calculateFreeLayout([{ box, scale: 50 }, at({ x: 0, y: 0, width: 1, height: 1 })]).placements;
  assert.equal(placed.x + placed.width, 300);
  assert.equal(placed.y + placed.height, 150);
});

test('大きさを変える: 右上・左下の角では、横と縦で残す端が変わる', () => {
  const start = { x: 0, y: 0, width: 200, height: 100 };
  // 右上: 左の端と下の端を残す
  assert.deepEqual(resizeFromCorner(start, 100, 150, 1, -1), { ...start, x: 0, y: -50 });
  // 左下: 右の端と上の端を残す
  assert.deepEqual(resizeFromCorner(start, 100, 150, -1, 1), { ...start, x: -100, y: 0 });
});

test('大きさを変える: ドラッグを始めたときの倍率からの差で動かす', () => {
  // 始めたときは 50%（100 × 50）、今は 25%（50 × 25）。右下の角は (100, 50) のまま
  const start = { x: 0, y: 0, width: 200, height: 100 };
  assert.deepEqual(resizeFromCorner(start, 50, 25, -1, -1), { ...start, x: 50, y: 25 });
});
