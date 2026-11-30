// 選んだ画像の一覧（小さな画像・ファイル名・大きさと、並べ替え・外すボタン、サイズ（%）の欄、
// 前の画像の隣に並べるチェックボックス（自動で並べるときだけ））を作る
// 一覧は、画像を足したり並べ替えたりするたびに、全部作り直す
import type { JoinImage } from './images.ts';
import { DEFAULT_SCALE, MAX_SCALE, MIN_SCALE, normalizeScale, type Direction } from './layout.ts';
import type { Arrangement } from './settings.ts';
import { el, formatNumber } from './util.ts';

// サイズ（%）の欄が、どの倍率を変えるか。
// both: 自動で並べるときの「サイズ」（幅と高さを同じ割合で） / x: 自由に置くときの「幅」 / y: 自由に置くときの「高さ」
export type ScaleAxis = 'both' | 'x' | 'y';

// ボタンなどが操作されたときに呼ぶ関数。何をするか（画像の並びを変えるなど）は app.ts が決める
type ImageListActions = {
  move: (id: number, step: -1 | 1) => void; // step: -1 で1つ前へ、1 で1つ後ろへ
  remove: (id: number) => void;
  setBesidePrevious: (id: number, beside: boolean) => void; // 前の画像の隣に並べるかを変える
  setScale: (id: number, axis: ScaleAxis, value: string) => void; // サイズの欄に入れた値（文字のまま渡す。整えるのは app.ts）
  select: (id: number) => void; // サイズの欄にフォーカスが来たら、その画像をプレビューでも選ぶ
};

// サイズの欄の、見える名前と、読み上げで画像の名前のあとに続ける言葉
const SCALE_LABELS: Record<ScaleAxis, { text: string; spoken: string }> = {
  both: { text: 'サイズ', spoken: 'のサイズ（%）' },
  x: { text: '幅', spoken: 'の幅（%）' },
  y: { text: '高さ', spoken: 'の高さ（%）' },
};

type ButtonAction = 'up' | 'down' | 'remove';

// 一覧の作り方を決める設定。direction は、チェックボックスの文（前の画像の「右に」か「下に」か）を決めるために使う。
// arrangement が「自由に置く」のときは、チェックボックスを出さず（段を作らないため）、サイズの欄を「幅」「高さ」の2つにする
type ListOptions = { direction: Direction; arrangement: Arrangement };

export function renderImageList(
  list: HTMLOListElement,
  images: JoinImage[],
  options: ListOptions,
  actions: ImageListActions,
): void {
  const items = images.map((image, index) => imageItem(image, index, images.length, options, actions));
  list.replaceChildren(...items);
}

// 一覧の1行
function imageItem(
  image: JoinImage,
  index: number,
  count: number,
  options: ListOptions,
  actions: ImageListActions,
): HTMLLIElement {
  // 先頭の画像には、隣に並べる「前の画像」がないので出さない
  const showBesideToggle = index > 0 && options.arrangement === 'auto';
  const size = `${formatNumber(image.width)} × ${formatNumber(image.height)}`;
  return el('li', { class: 'image-item', 'data-id': image.id }, [
    // ファイル名を横に書くので、画像の説明（alt）は空にする（読み上げで同じ名前を2回読ませないため）
    el('img', { class: 'thumb', src: image.url, alt: '', decoding: 'async' }),
    el('div', { class: 'image-body' }, [
      el('span', { class: 'image-name', text: image.name, title: image.name }),
      el('div', { class: 'image-controls' }, [
        el('span', { class: 'image-size', text: size }),
        el('div', { class: 'image-buttons' }, [
          el('button', {
            type: 'button',
            class: 'small-button',
            text: '↑',
            'aria-label': `${image.name} を1つ前へ`,
            'data-action': 'up',
            disabled: index === 0,
            onclick: () => actions.move(image.id, -1),
          }),
          el('button', {
            type: 'button',
            class: 'small-button',
            text: '↓',
            'aria-label': `${image.name} を1つ後ろへ`,
            'data-action': 'down',
            disabled: index === count - 1,
            onclick: () => actions.move(image.id, 1),
          }),
          el('button', {
            type: 'button',
            class: 'small-button',
            text: '外す',
            'aria-label': `${image.name} を外す`,
            'data-action': 'remove',
            onclick: () => actions.remove(image.id),
          }),
        ]),
      ]),
      el('div', { class: 'image-options' }, [
        ...scaleFields(image, options, actions),
        showBesideToggle ? besideToggle(image, options.direction, actions) : null,
      ]),
    ]),
  ]);
}

// サイズ（%）の欄。自動で並べるときは「サイズ」の1つ、自由に置くときは「幅」「高さ」の2つ
function scaleFields(image: JoinImage, options: ListOptions, actions: ImageListActions): HTMLLabelElement[] {
  if (options.arrangement === 'auto') {
    return [scaleField(image, 'both', image.scale, actions)];
  }
  // 位置のない画像（自由に置いているときに足したばかりの画像）は、プレビューを描くときに 100% で置くので、100 を出す
  const box = image.freeBox;
  return [
    scaleField(image, 'x', box?.scaleX ?? DEFAULT_SCALE, actions),
    scaleField(image, 'y', box?.scaleY ?? DEFAULT_SCALE, actions),
  ];
}

// 「サイズ [100] %」などの欄。プレビューのハンドルはマウスと指で使うので、キーボードでも大きさを変えられるように付ける
function scaleField(image: JoinImage, axis: ScaleAxis, value: number, actions: ImageListActions): HTMLLabelElement {
  const label = SCALE_LABELS[axis];
  const input = el('input', {
    type: 'number',
    min: MIN_SCALE,
    max: MAX_SCALE,
    step: 1,
    inputmode: 'numeric',
    value: String(value),
    // 見える文はどの行も同じなので、読み上げではファイル名も読む
    'aria-label': `${image.name} ${label.spoken}`,
    'data-scale-id': image.id,
    'data-axis': axis,
  });
  // 打つたびにプレビューを変える（一覧は作り直さないので、フォーカスは欄に残る）
  input.addEventListener('input', () => actions.setScale(image.id, axis, input.value));
  // 入力が確定したら、整えた値（範囲外の数を直したものなど）を欄に書き戻す
  input.addEventListener('change', () => {
    input.value = String(normalizeScale(input.value));
    actions.setScale(image.id, axis, input.value);
  });
  input.addEventListener('focus', () => actions.select(image.id));
  return el('label', { class: 'scale-field' }, [label.text, input, '%']);
}

// 「前の画像の右に並べる」（横に結合のときは「下に」）のチェックボックス
function besideToggle(image: JoinImage, direction: Direction, actions: ImageListActions): HTMLLabelElement {
  const text = direction === 'vertical' ? '前の画像の右に並べる' : '前の画像の下に並べる';
  const checkbox = el('input', {
    type: 'checkbox',
    checked: image.besidePrevious,
    // 見える文はどの行も同じなので、読み上げではファイル名も読む（「外す」ボタンと同じ）
    'aria-label': `${image.name} を${text}`,
  });
  checkbox.addEventListener('change', () => actions.setBesidePrevious(image.id, checkbox.checked));
  return el('label', { class: 'beside-toggle' }, [checkbox, text]);
}

// 一覧を作り直さずに、サイズの欄の数だけを変える（プレビューのハンドルで大きさを変えたとき）
export function updateScaleField(list: HTMLOListElement, id: number, axis: ScaleAxis, scale: number): void {
  const input = list.querySelector<HTMLInputElement>(`input[data-scale-id="${id}"][data-axis="${axis}"]`);
  if (input) {
    input.value = String(scale);
  }
}

// プレビューで選んでいる画像の行に印を付ける（一覧を作り直さずに、行のクラスだけを変える）
export function markSelected(list: HTMLOListElement, id: number | null): void {
  for (const item of list.querySelectorAll('.image-item')) {
    item.classList.toggle('is-selected', item.getAttribute('data-id') === String(id));
  }
}

// 並べ替えたあと、動かした画像のボタンにフォーカスを戻す（一覧を作り直すとフォーカスが消えるため。
// キーボードで操作している人が、続けて動かせるようにする）。先頭や最後に着いて押せなくなったら、反対向きのボタンにする
export function focusMoveButton(list: HTMLOListElement, id: number, preferred: 'up' | 'down'): void {
  const item = list.querySelector(`[data-id="${id}"]`);
  if (!item) {
    return;
  }
  const opposite = preferred === 'up' ? 'down' : 'up';
  const button =
    findEnabledButton(item, preferred) ?? findEnabledButton(item, opposite) ?? findEnabledButton(item, 'remove');
  button?.focus();
}

// index 番目の行（なければ1つ前の行）の「外す」ボタンにフォーカスを移す。移せたら true
export function focusRemoveButton(list: HTMLOListElement, index: number): boolean {
  const item = list.children.item(index) ?? list.children.item(index - 1);
  if (!item) {
    return false;
  }
  const button = findEnabledButton(item, 'remove');
  button?.focus();
  return button !== null;
}

function findEnabledButton(item: Element, action: ButtonAction): HTMLButtonElement | null {
  const button = item.querySelector<HTMLButtonElement>(`button[data-action="${action}"]`);
  if (button && !button.disabled) {
    return button;
  }
  return null;
}
