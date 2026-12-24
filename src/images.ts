// 選ばれたファイルを、画像として読み込む
import type { FreeBox } from './freeLayout.ts';
import { DEFAULT_SCALE } from './layout.ts';

export type JoinImage = {
  id: number; // 並べ替えや外すときに、どの画像かを見分ける ID
  name: string; // ファイル名（一覧に表示する）
  url: string; // ファイルを指す一時的な URL（一覧のサムネイルと、Canvas に描く画像の読み込みに使う）
  element: HTMLImageElement; // 読み込んだ画像。Canvas に描くときに使う
  width: number; // 画像の幅（px）
  height: number; // 画像の高さ（px）
  // true なら、前の画像の隣（縦に結合なら右、横に結合なら下）に並べる。一覧のチェックボックスで変える。
  // 先頭の画像では使わない（並べ替えで先頭に来ても値は残し、また2枚目以降に戻ったら効く）
  besidePrevious: boolean;
  // 画像ごとの倍率（%）。自動で決まった大きさを 100 として、この画像だけ大きさを変える。
  // 自動で並べるときに、プレビューの四隅のハンドルか、一覧の「サイズ」の欄で変える（自由に置くときは freeBox の倍率を使う）
  scale: number;
  // 配置で「自由に置く」を選んでいるときの、この画像の位置と大きさ、幅と高さの倍率。プレビューでドラッグして変える。
  // 「自動で並べる」のときは null（「自由に置く」に切り替えたときに、自動の並びから作る。戻したら捨てるので、
  // 自由に置くあいだに変えた位置と大きさは元に戻り、自動で並べるときの倍率 scale は変わらない）
  freeBox: FreeBox | null;
};

// 次に読み込む画像に付ける ID
let nextId = 1;

// ファイルを画像として読み込む。画像でないファイルや、ブラウザが対応していない形式なら失敗する
export async function loadImageFile(file: File): Promise<JoinImage> {
  // ファイルの中身をコピーせずに、そのファイルを指す URL（blob:...）を作る。画像はサーバーに送らない
  const url = URL.createObjectURL(file);
  try {
    const element = await loadImage(url);
    // スマホの写真に入っている向きの情報（EXIF）は、ブラウザが反映してから幅と高さを返す
    const width = element.naturalWidth;
    const height = element.naturalHeight;
    if (width === 0 || height === 0) {
      throw new Error('大きさが分からない画像です');
    }
    return {
      id: nextId++,
      name: file.name,
      url,
      element,
      width,
      height,
      besidePrevious: false,
      scale: DEFAULT_SCALE,
      freeBox: null,
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

// 外した画像の URL を解放する。外してすぐではなく、「元に戻す」で戻せなくなったときに app.ts が呼ぶ
// （解放しないと、ページを閉じるまでファイルの中身がメモリに残る。解放した URL は、もう一覧のサムネイルに使えない）
export function releaseImage(image: JoinImage): void {
  URL.revokeObjectURL(image.url);
}

// <img> の src に URL を設定し、読み込みが終わるのを待つ
function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('画像を読み込めませんでした'));
    img.src = url;
  });
}
