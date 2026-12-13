// 外した画像を、「元に戻す」で外す前の位置に戻すための計算。DOM を使わないので Node でテストできる
// （画像のデータの型に縛られないように、どんな並びにも使える形にしている）

// 外したもの1つと、外す前に並びの何番目（0 から数える）にあったか
export type Removed<T> = { item: T; index: number };

// 外したものを、外す前の位置に戻した新しい並びを返す（items は変えない）。
// removed は、外す前の位置の小さい順に並べて渡す。小さい順に差し込むので、1つを戻しても、全部を戻しても、外す前の順になる
// （外したあとに並びが変わると、外す前の位置に意味がなくなるので、並べ替えたときなどは app.ts が戻せないようにしている）
export function putBack<T>(items: T[], removed: Removed<T>[]): T[] {
  const result = [...items];
  for (const { item, index } of removed) {
    result.splice(index, 0, item);
  }
  return result;
}
