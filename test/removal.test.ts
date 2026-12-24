// 外した画像を、外す前の位置に戻す計算（src/removal.ts の putBack）のテスト。npm test で実行する
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { putBack } from '../src/removal.ts';

const items = ['a', 'b', 'c', 'd'];

test('1枚を外して戻すと、外す前の位置に戻る（先頭・真ん中・最後のどれでも）', () => {
  items.forEach((item, index) => {
    const rest = items.filter((_, i) => i !== index);
    assert.deepEqual(putBack(rest, [{ item, index }]), items);
  });
});

test('すべて外して戻すと、外す前の順に戻る', () => {
  const removed = items.map((item, index) => ({ item, index }));
  assert.deepEqual(putBack([], removed), items);
});

test('飛び飛びに外したものも、外す前の位置に戻る', () => {
  // 2番目と4番目（b と d）を外したあとの並びに戻す
  assert.deepEqual(
    putBack(['a', 'c'], [
      { item: 'b', index: 1 },
      { item: 'd', index: 3 },
    ]),
    items,
  );
});

test('戻すのは外したもの自身で、渡した並びは変えない', () => {
  // 画像のデータは、倍率や位置を持ったまま戻したいので、作り直さずに同じものを戻す
  const first = { name: 'a.png', scale: 50 };
  const second = { name: 'b.png', scale: 100 };
  const rest = [second];
  const result = putBack(rest, [{ item: first, index: 0 }]);
  assert.equal(result[0], first);
  assert.equal(result[1], second);
  assert.deepEqual(rest, [second]);
});
