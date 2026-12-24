// 設定を正規化する処理（src/settings.ts の normalizeSettings）のテスト。npm test で実行する
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_SIDE } from '../src/layout.ts';
import { DEFAULT_SETTINGS, isSameSettings, MAX_GAP, normalizeSettings } from '../src/settings.ts';

test('正しい値は、そのまま使う', () => {
  const settings = {
    arrangement: 'free',
    direction: 'horizontal',
    sizeMode: 'original',
    outputSizeMode: 'width',
    outputSize: 800,
    gap: 12,
    background: '#123abc',
    format: 'jpeg',
  };
  assert.deepEqual(normalizeSettings(settings), settings);
});

test('結合後のサイズを追加する前に保存したデータは、結合後のサイズだけ初期値にする', () => {
  const old = { direction: 'horizontal', sizeMode: 'original', gap: 12, background: '#123abc', format: 'jpeg' };
  assert.deepEqual(normalizeSettings(old), { ...old, arrangement: 'auto', outputSizeMode: 'auto', outputSize: 1080 });
});

test('配置を追加する前に保存したデータは、配置だけ「自動で並べる」にし、ほかの設定は残す', () => {
  const old = {
    direction: 'horizontal',
    sizeMode: 'original',
    outputSizeMode: 'width',
    outputSize: 800,
    gap: 12,
    background: '#123abc',
    format: 'jpeg',
  };
  assert.deepEqual(normalizeSettings(old), { ...old, arrangement: 'auto' });
});

test('配置は、不明な値なら「自動で並べる」にする', () => {
  assert.equal(normalizeSettings({ arrangement: 'free' }).arrangement, 'free');
  assert.equal(normalizeSettings({ arrangement: 'grid' }).arrangement, 'auto');
});

test('設定が同じかどうかは、配置の違いも見る（違えばプレビューを再描画する）', () => {
  const base = { ...DEFAULT_SETTINGS };
  assert.equal(isSameSettings(base, { ...base, arrangement: 'free' }), false);
});

test('結合後のサイズの指定のしかたは、不明な値なら「指定しない」にする', () => {
  assert.equal(normalizeSettings({ outputSizeMode: 'long' }).outputSizeMode, 'long');
  assert.equal(normalizeSettings({ outputSizeMode: 'diagonal' }).outputSizeMode, 'auto');
});

test('結合後のサイズは 1 から上限までの整数にし、空欄や数値でないものは初期値にする', () => {
  const sizeOf = (outputSize: unknown) => normalizeSettings({ outputSize }).outputSize;
  assert.equal(sizeOf('800'), 800);
  assert.equal(sizeOf(12.6), 13);
  assert.equal(sizeOf(0), 1);
  assert.equal(sizeOf(-5), 1);
  assert.equal(sizeOf(99999), MAX_SIDE);
  assert.equal(sizeOf(''), DEFAULT_SETTINGS.outputSize);
  assert.equal(sizeOf('abc'), DEFAULT_SETTINGS.outputSize);
});

test('設定が同じかどうかは、結合後のサイズの違いも見る（違えばプレビューを再描画する）', () => {
  const base = { ...DEFAULT_SETTINGS };
  assert.equal(isSameSettings(base, { ...base }), true);
  assert.equal(isSameSettings(base, { ...base, outputSizeMode: 'width' }), false);
  assert.equal(isSameSettings(base, { ...base, outputSize: 800 }), false);
});

test('オブジェクトでないもの（壊れた保存データなど）は、すべて初期値にする', () => {
  for (const raw of [null, undefined, 'abc', 123, []]) {
    assert.deepEqual(normalizeSettings(raw), DEFAULT_SETTINGS);
  }
});

test('不明な値は、その項目だけ初期値にする', () => {
  const settings = normalizeSettings({ direction: 'diagonal', sizeMode: 'fit', gap: 'abc', background: 'red', format: 'gif' });
  assert.deepEqual(settings, { ...DEFAULT_SETTINGS, sizeMode: 'fit' });
});

test('余白は 0 から上限までの整数にする（フォームからは文字列で来る）', () => {
  const gapOf = (gap: unknown) => normalizeSettings({ gap }).gap;
  assert.equal(gapOf('12'), 12);
  assert.equal(gapOf(12.6), 13);
  assert.equal(gapOf(-5), 0);
  assert.equal(gapOf(99999), MAX_GAP);
  assert.equal(gapOf(''), 0);
  assert.equal(gapOf(Infinity), DEFAULT_SETTINGS.gap);
});

test('背景の色は #rrggbb の小文字にそろえる', () => {
  assert.equal(normalizeSettings({ background: '#FFAA00' }).background, '#ffaa00');
  assert.equal(normalizeSettings({ background: '#fff' }).background, DEFAULT_SETTINGS.background);
});
