// 設定のフォーム。最初に今の設定を入力欄に設定し、欄が変わるたびに、新しい設定を onChange に渡す
import { normalizeSettings, type Settings } from './settings.ts';
import { byId } from './util.ts';

export function initSettingsForm(initial: Settings, onChange: (settings: Settings) => void): void {
  const form = byId('settings-form', HTMLFormElement);
  writeForm(form, initial);

  // input は文字を入力するたび・選択するたびに発生する（プレビューをすぐ変えるため）
  form.addEventListener('input', () => onChange(readForm(form)));
  // change は入力が確定したとき（フォーカスが外れたときなど）に発生する。正規化した値（範囲外の数値を直したものなど）を欄に書き戻す
  form.addEventListener('change', () => {
    const settings = readForm(form);
    writeForm(form, settings);
    onChange(settings);
  });
  // 数値の欄で Enter を押したときに、フォームが送信されてページが再読み込みされないようにする
  form.addEventListener('submit', (event) => event.preventDefault());
}

// フォームの欄の値を、設定として読み取る。FormData は、欄の name をキーにして値をまとめてくれる
function readForm(form: HTMLFormElement): Settings {
  const values = Object.fromEntries(new FormData(form));
  return normalizeSettings(values);
}

function writeForm(form: HTMLFormElement, settings: Settings): void {
  setField(form, 'arrangement', settings.arrangement);
  setField(form, 'direction', settings.direction);
  setField(form, 'sizeMode', settings.sizeMode);
  setField(form, 'outputSizeMode', settings.outputSizeMode);
  setField(form, 'outputSize', String(settings.outputSize));
  setField(form, 'gap', String(settings.gap));
  setField(form, 'background', settings.background);
  setField(form, 'format', settings.format);
}

// name の欄に値を設定する。ラジオボタンのグループ（RadioNodeList）は、value を設定すると、その値のボタンが選択される
function setField(form: HTMLFormElement, name: string, value: string): void {
  const field = form.elements.namedItem(name);
  if (!(field instanceof RadioNodeList || field instanceof HTMLInputElement)) {
    throw new Error(`入力欄 ${name} が見つからないか、種類が違います`);
  }
  field.value = value;
}
