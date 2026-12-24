// 配置で「自由に置く」を選んだときの計算（src/freeLayout.ts）のテスト。npm test で実行する
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appendBox, boxesFromLayout, calculateFreeLayout, resizeFreeBox, type FreeBox } from '../src/freeLayout.ts';
import { calculateLayout, type LayoutOptions } from '../src/layout.ts';

// 自由に置いた画像。倍率を省いたら、幅も高さも 100%
function box(x: number, y: number, width: number, height: number, scaleX = 100, scaleY = 100): FreeBox {
  return { x, y, width, height, scaleX, scaleY };
}

test('画像がないときは、大きさ 0 で何も置かない', () => {
  assert.deepEqual(calculateFreeLayout([]), { width: 0, height: 0, placements: [] });
});

test('結合後の画像は、すべての画像がちょうど入るサイズにし、いちばん左・上の画像を端に置く', () => {
  const layout = calculateFreeLayout([box(50, 30, 100, 100), box(200, 80, 60, 40)]);
  assert.deepEqual(layout, {
    width: 210, // 50 から 260 まで
    height: 100, // 30 から 130 まで
    placements: [
      { x: 0, y: 0, width: 100, height: 100 },
      { x: 150, y: 50, width: 60, height: 40 },
    ],
  });
});

test('左や上へ動かして位置がマイナスになっても、結合後の画像が広がり、画像は切れない', () => {
  const layout = calculateFreeLayout([box(0, 0, 100, 100), box(-40, -20, 50, 50)]);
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
  const layout = calculateFreeLayout([box(0, 0, 100, 100), box(50, 50, 100, 100)]);
  assert.deepEqual(layout.placements, [
    { x: 0, y: 0, width: 100, height: 100 },
    { x: 50, y: 50, width: 100, height: 100 },
  ]);
  assert.equal(layout.width, 150);
});

test('幅と高さに別々の倍率を掛けて置き（画像はゆがむ）、位置は四捨五入して px にそろえる', () => {
  const layout = calculateFreeLayout([box(10.4, 20.6, 200, 100, 50, 150), box(0, 0, 10, 10)]);
  assert.deepEqual(layout.placements[0], { x: 10, y: 21, width: 100, height: 150 });
});

test('切り替え: 自動の並びから作った位置は、自動の並びと同じ配置になる（切り替えても見た目が変わらない）', () => {
  const images = [
    { width: 400, height: 300 },
    { width: 200, height: 200, scale: 50 },
    { width: 300, height: 100, besidePrevious: true },
  ];
  const scales = images.map((image) => image.scale ?? 100);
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
    const boxes = boxesFromLayout(scaled, unscaled, scales);
    // 大きさは倍率 100% のときの大きさで持ち、自動で並べるときの倍率を、幅と高さの倍率にする
    const { x, y } = scaled.placements[1];
    const { width, height } = unscaled.placements[1];
    assert.deepEqual(boxes[1], { x, y, width, height, scaleX: 50, scaleY: 50 });
    assert.deepEqual(calculateFreeLayout(boxes), scaled, `${options.direction}・${options.sizeMode}`);
  }
});

test('追加した画像: 今ある画像のいちばん下に、左端をそろえて、倍率 100% で置く', () => {
  const boxes = [box(20, 0, 300, 100), box(100, 150, 50, 50)];
  assert.deepEqual(appendBox(boxes, { width: 200, height: 80 }), box(20, 200, 200, 80));
});

test('追加した画像: 結合後の画像より幅が広ければその幅まで縮め、狭ければ拡大しない', () => {
  const boxes = [box(0, 0, 300, 100)];
  assert.deepEqual(appendBox(boxes, { width: 600, height: 401 }), box(0, 100, 300, 201));
  assert.deepEqual(appendBox(boxes, { width: 100, height: 100 }), box(0, 100, 100, 100));
});

test('追加した画像: 結合後の画像の幅や下端は、倍率を掛けた大きさで決める', () => {
  // 400 × 200 を、幅 50%・高さ 100% にして 200 × 200
  const boxes = [box(0, 0, 400, 200, 50, 100)];
  assert.deepEqual(appendBox(boxes, { width: 400, height: 400 }), box(0, 200, 200, 200));
});

test('追加した画像: 1枚目は、元の大きさで左上に置く', () => {
  assert.deepEqual(appendBox([], { width: 640, height: 480 }), box(0, 0, 640, 480));
});

test('角: 右下の角をドラッグすると、幅と高さを同じ割合で変え、左上の角はその場に残る', () => {
  const start = box(100, 50, 200, 100);
  assert.deepEqual(resizeFreeBox(start, 0.5, 1, 1), box(100, 50, 200, 100, 50, 50));
});

test('角: 左上の角をドラッグすると、右下の角はその場に残る', () => {
  const resized = resizeFreeBox(box(100, 50, 200, 100), 0.5, -1, -1);
  assert.deepEqual(resized, box(200, 100, 200, 100, 50, 50));
  // 右下の角は、もとの (300, 150) のまま
  const [placed] = calculateFreeLayout([resized, box(0, 0, 1, 1)]).placements;
  assert.equal(placed.x + placed.width, 300);
  assert.equal(placed.y + placed.height, 150);
});

test('角: 右上・左下の角では、横と縦で残す端が変わる', () => {
  const start = box(0, 0, 200, 100);
  // 右上: 左の端と下の端を残す
  assert.deepEqual(resizeFreeBox(start, 1.5, 1, -1), box(0, -50, 200, 100, 150, 150));
  // 左下: 右の端と上の端を残す
  assert.deepEqual(resizeFreeBox(start, 1.5, -1, 1), box(-100, 0, 200, 100, 150, 150));
});

test('角: 幅と高さの倍率が違う（ゆがめた）画像は、ゆがみを保ったまま大きさを変える', () => {
  assert.deepEqual(resizeFreeBox(box(0, 0, 200, 100, 50, 100), 1.5, 1, 1), box(0, 0, 200, 100, 75, 150));
});

test('角: 幅か高さが範囲（10〜200%）の端に達したら、形を変えずにそこで止める', () => {
  // 幅が 150% から 200% までしか広げられないので、高さも同じ割合（4/3 倍）で止まる
  assert.deepEqual(resizeFreeBox(box(0, 0, 100, 100, 150, 50), 2, 1, 1), box(0, 0, 100, 100, 200, 67));
  // 幅が 20% から 10% までしか縮められないので、高さも半分で止まる
  assert.deepEqual(resizeFreeBox(box(0, 0, 100, 100, 20, 100), 0.1, 1, 1), box(0, 0, 100, 100, 10, 50));
});

test('上下の辺: 高さだけを変え（幅と左右の位置は変えない）、ドラッグしている辺の反対の辺は動かさない', () => {
  const start = box(10, 20, 200, 100);
  // 下の辺: 上の辺（y = 20）を残す
  assert.deepEqual(resizeFreeBox(start, 1.5, 0, 1), box(10, 20, 200, 100, 100, 150));
  // 上の辺: 下の辺（y = 120）を残す
  assert.deepEqual(resizeFreeBox(start, 1.5, 0, -1), box(10, -30, 200, 100, 100, 150));
});

test('左右の辺: 幅だけを変え（高さと上下の位置は変えない）、ドラッグしている辺の反対の辺は動かさない', () => {
  const start = box(10, 20, 200, 100);
  // 右の辺: 左の辺（x = 10）を残す
  assert.deepEqual(resizeFreeBox(start, 0.5, 1, 0), box(10, 20, 200, 100, 50, 100));
  // 左の辺: 右の辺（x = 210）を残す
  assert.deepEqual(resizeFreeBox(start, 0.5, -1, 0), box(110, 20, 200, 100, 50, 100));
});

test('辺: 倍率は 10〜200% の範囲で止める', () => {
  assert.deepEqual(resizeFreeBox(box(0, 0, 100, 100, 100, 150), 2, 0, 1), box(0, 0, 100, 100, 100, 200));
  // 反対の辺より向こうまでドラッグしても、10% で止まる
  assert.deepEqual(resizeFreeBox(box(0, 0, 100, 100), -1, 1, 0), box(0, 0, 100, 100, 10, 100));
});
