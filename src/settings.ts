// 結合方法の設定（配置・向き・画像のサイズ・結合後のサイズ・余白・背景色・保存形式）の型と初期値、localStorage への保存
// 画像そのものは保存しない（localStorage は容量が小さく、画像を入れるのに向いていないため）
import { MAX_SIDE, type Direction, type OutputSizeMode, type SizeMode } from './layout.ts';

export type OutputFormat = 'png' | 'jpeg';
// 配置。auto: 自動で並べる（向き・画像のサイズ・余白・段で決める） / free: 自由に置く（プレビューでドラッグして動かす。freeLayout.ts）
export type Arrangement = 'auto' | 'free';

export type Settings = {
  arrangement: Arrangement;
  direction: Direction;
  sizeMode: SizeMode;
  outputSizeMode: OutputSizeMode; // 結合後のサイズを、幅・高さ・長辺のどれで指定するか（auto は指定しない）
  outputSize: number; // 結合後のサイズを指定するときの大きさ（px）
  gap: number; // 画像と画像の間の余白（px）
  background: string; // 背景の色（#rrggbb）。画像の間の余白など、画像のないところがこの色になる
  format: OutputFormat;
};

// 画像の間の余白の上限（px）
export const MAX_GAP = 500;

// キー名は、ほかのツールと重ならないようにアプリ名で始め、保存形式を変えたときのためにバージョン（v1）を付ける
const STORAGE_KEY = 'image-joiner-settings-v1';

export const DEFAULT_SETTINGS: Settings = {
  arrangement: 'auto',
  direction: 'vertical',
  sizeMode: 'fit',
  outputSizeMode: 'auto',
  outputSize: 1080,
  gap: 0,
  background: '#ffffff',
  format: 'png',
};

const ARRANGEMENTS: readonly Arrangement[] = ['auto', 'free'];
const DIRECTIONS: readonly Direction[] = ['vertical', 'horizontal'];
const SIZE_MODES: readonly SizeMode[] = ['fit', 'original'];
const OUTPUT_SIZE_MODES: readonly OutputSizeMode[] = ['auto', 'width', 'height', 'long'];
const FORMATS: readonly OutputFormat[] = ['png', 'jpeg'];

// 外部から来た値（保存データや、フォームの入力）を、正しい設定に正規化する
// 不明な値や壊れた値は、項目ごとに初期値にする
export function normalizeSettings(raw: unknown): Settings {
  const value = isRecord(raw) ? raw : {};
  return {
    // 保存データにない（配置を追加する前に保存した）ときは、初期値の「自動で並べる」になる
    arrangement: pickOne(value.arrangement, ARRANGEMENTS, DEFAULT_SETTINGS.arrangement),
    direction: pickOne(value.direction, DIRECTIONS, DEFAULT_SETTINGS.direction),
    sizeMode: pickOne(value.sizeMode, SIZE_MODES, DEFAULT_SETTINGS.sizeMode),
    outputSizeMode: pickOne(value.outputSizeMode, OUTPUT_SIZE_MODES, DEFAULT_SETTINGS.outputSizeMode),
    outputSize: toOutputSize(value.outputSize),
    gap: toGap(value.gap),
    background: toColor(value.background),
    format: pickOne(value.format, FORMATS, DEFAULT_SETTINGS.format),
  };
}

export function isSameSettings(a: Settings, b: Settings): boolean {
  return (
    a.arrangement === b.arrangement &&
    a.direction === b.direction &&
    a.sizeMode === b.sizeMode &&
    a.outputSizeMode === b.outputSizeMode &&
    a.outputSize === b.outputSize &&
    a.gap === b.gap &&
    a.background === b.background &&
    a.format === b.format
  );
}

export function loadSettings(): Settings {
  try {
    const text = localStorage.getItem(STORAGE_KEY);
    if (text === null) {
      return { ...DEFAULT_SETTINGS };
    }
    return normalizeSettings(JSON.parse(text));
  } catch {
    // 保存したデータが JSON として壊れていたり、localStorage が使えなかったりしたときは、初期値で始める
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // 保存できなくても（localStorage が使えない設定のブラウザなど）、今開いている画面ではそのまま使えるので、何もしない
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

// value が choices のどれかならそれを、違えば fallback を返す
function pickOne<T extends string>(value: unknown, choices: readonly T[], fallback: T): T {
  const found = choices.find((choice) => choice === value);
  return found ?? fallback;
}

// 余白を 0〜MAX_GAP の整数にする。フォームからは文字列（"12"）で、保存データからは数値で来る
function toGap(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) {
    return DEFAULT_SETTINGS.gap;
  }
  return Math.min(MAX_GAP, Math.max(0, Math.round(n)));
}

// 結合後のサイズ（px）を 1〜MAX_SIDE の整数にする
function toOutputSize(value: unknown): number {
  // 空欄（入力し直している途中など）や、保存データにない（この設定を追加する前に保存した）ときは初期値にする
  if (value === '' || value === undefined || value === null) {
    return DEFAULT_SETTINGS.outputSize;
  }
  const n = Number(value);
  if (!Number.isFinite(n)) {
    return DEFAULT_SETTINGS.outputSize;
  }
  return Math.min(MAX_SIDE, Math.max(1, Math.round(n)));
}

// 色を #rrggbb の小文字にする。その形でなければ初期値にする
function toColor(value: unknown): string {
  if (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)) {
    return value.toLowerCase();
  }
  return DEFAULT_SETTINGS.background;
}
