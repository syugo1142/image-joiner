// DOM 要素を作成・取得する関数と、数値を表示用に整形する関数

// el() の props に渡せるもの。class・text・on〇〇（イベント）と、要素のプロパティや属性
type Props = Record<string, unknown>;
// el() の children に渡せるもの。null や undefined はスキップする
type Child = Node | string | number | null | undefined;

// 要素を作る。例: el('button', { type: 'button', text: '外す', onclick: () => remove() })
// テキストは textContent で設定するので、HTML として解釈されない（ファイル名に <script> などが入っていても安全）
// tag に 'button' を渡すと HTMLButtonElement が返る、のように、タグ名から戻り値の型が決まる
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  children: Child | Child[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    setProp(node, key, value);
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child == null) {
      continue;
    }
    // 文字列や数値は、テキストノードとして追加する
    node.append(child instanceof Node ? child : String(child));
  }
  return node;
}

// props の1つを要素に設定する
function setProp(node: HTMLElement, key: string, value: unknown): void {
  if (key === 'class') {
    node.className = String(value);
  } else if (key === 'text') {
    node.textContent = value == null ? '' : String(value);
  } else if (key.startsWith('on')) {
    // onclick なら click のイベントリスナーとして登録する
    node.addEventListener(key.slice(2), value as EventListener);
  } else if (!setProperty(node, key, value)) {
    // aria-label や data-id のようにプロパティにないものは、属性として設定する
    node.setAttribute(key, String(value));
  }
}

// 要素のプロパティ（src・disabled など）として設定する。設定できたら true
// プロパティがないときや、読み取り専用で設定できないときは false
// （node[key] = value と書くと、読み取り専用のときにエラーになる。Reflect.set は、エラーにせず false を返す）
function setProperty(node: HTMLElement, key: string, value: unknown): boolean {
  if (!(key in node)) {
    return false;
  }
  return Reflect.set(node, key, value);
}

// index.html にある要素を id で取得する。type には期待する要素の型（HTMLButtonElement など）を渡す
// 見つからないときや型が違うときは例外を投げる（index.html の id を変えたときに、すぐ気づけるように）
export function byId<T extends HTMLElement>(id: string, type: new () => T): T {
  const node = document.getElementById(id);
  if (!(node instanceof type)) {
    throw new Error(`#${id} が見つからないか、種類が違います`);
  }
  return node;
}

// 数値を 3 桁ごとのカンマ区切りにする（12345 → 12,345）
export function formatNumber(n: number): string {
  return n.toLocaleString('ja-JP');
}
