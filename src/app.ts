// アプリ全体をまとめる。状態（選んだ画像と設定）を持ち、操作があったら状態を更新して、一覧とプレビューを再描画する
import { initFilePicker } from './filePicker.ts';
import { appendBox, boxesFromLayout, calculateFreeLayout, resizeFreeBox, type FreeBox } from './freeLayout.ts';
import {
  focusMoveButton,
  focusRemoveButton,
  markSelected,
  renderImageList,
  showPlacedSizes,
  updateScaleField,
  type ScaleAxis,
} from './imageList.ts';
import { loadImageFile, releaseImage, type JoinImage } from './images.ts';
import {
  calculateLayout,
  DEFAULT_SCALE,
  isShrunk,
  isTooLarge,
  normalizeScale,
  resizeLayout,
  type Layout,
} from './layout.ts';
import { initPreviewEditor, type PreviewEditor } from './previewEditor.ts';
import { putBack, type Removed } from './removal.ts';
import { canvasToBlob, downloadBlob, drawJoinedImage, outputFileName } from './render.ts';
import { isSameSettings, loadSettings, saveSettings, type OutputFormat, type Settings } from './settings.ts';
import { initSettingsForm } from './settingsForm.ts';
import { byId, formatNumber } from './util.ts';

type App = {
  images: JoinImage[]; // 選んだ画像（並べた順）
  settings: Settings; // 結合方法の設定
  layout: Layout | null; // 最後にプレビューに描いた配置（クリックした位置から、どの画像かを探すため）。描けていなければ null で、保存もできない
  selectedId: number | null; // プレビューで選択中の画像（枠とハンドルを出す）。選んでいなければ null
  // 直前に外した画像（「元に戻す」で戻せるように、URL を解放せずに保持する）。戻せるものがなければ null。
  // メッセージ・「元に戻す」ボタンと食い違わないように、showMessage でまとめて変える
  removal: Removal | null;
  resizeFrom: number; // ハンドルのドラッグを始めたときの倍率（%。自動で並べるとき）
  // 自由に置くとき、ドラッグ（動かす・大きさを変える）を始めたときの、選択中の画像の位置と倍率（box）と、
  // そのときの outputRatio。自動で並べるときは null
  dragFrom: { box: FreeBox; outputRatio: number } | null;
  // ドラッグしているハンドル。右・下なら 1、左・上なら -1、辺の真ん中のハンドルでは動かない向きが 0
  // （自由に置くとき、どちらの向きの倍率を変えるかと、反対側をその場に残すために使う）
  resizeHandle: { signX: number; signY: number };
  // 最後に描いたプレビューで、結合後のサイズに合わせて縮小・拡大した割合（結合後の画像の px ÷ 縮小・拡大する前の px）。
  // プレビューの上で動かした量を、画像の位置（縮小・拡大する前の px）に直すために使う
  outputRatio: number;
  renderFrame: number; // 予約中の再描画（requestAnimationFrame の ID）。予約がなければ 0
  dom: AppElements;
  editor: PreviewEditor;
};

// 外した画像を、「元に戻す」で戻せるように保持しているもの（直前に外した1回分だけ）
type Removal = {
  removed: Removed<JoinImage>[]; // 外した画像と、外す前の位置（位置の小さい順）
  selectedId: number | null; // 外した画像のうち、外す前にプレビューで選んでいた画像。選んでいなければ null
  label: string; // 「元に戻す」ボタンの aria-label。どの画像を戻すのか分かるようにする（「a.png を元に戻す」など）
};

// index.html の要素（findElements が返すものの型）
type AppElements = ReturnType<typeof findElements>;

// 大きすぎて作れないときに、どうすればよいかを添える説明
const TOO_LARGE_HINT = '「結合後のサイズ」で小さいサイズを指定するか、画像の数を減らしてみてください。';

// 保存ボタンのラベル。ボタンを見るだけで、どの形式で保存されるか分かるように、選択中の保存形式を書く
const SAVE_LABELS: Record<OutputFormat, string> = {
  png: 'PNG で保存',
  jpeg: 'JPEG で保存',
};

export function initApp(): void {
  const app: App = {
    images: [],
    settings: loadSettings(),
    layout: null,
    selectedId: null,
    removal: null,
    resizeFrom: DEFAULT_SCALE,
    dragFrom: null,
    resizeHandle: { signX: 1, signY: 1 },
    outputRatio: 1,
    renderFrame: 0,
    dom: findElements(),
    // ここで渡す関数は、プレビューがクリックされたときに呼ばれる（そのときには app はできている）
    editor: initPreviewEditor({
      select: (x, y) => selectAt(app, x, y),
      deselect: () => selectImage(app, null),
      resizeStart: (signX, signY) => startResize(app, signX, signY),
      resize: (ratio) => resizeSelected(app, ratio),
      moveStart: () => startMove(app),
      move: (dx, dy) => moveSelected(app, dx, dy),
      nudge: (dx, dy) => nudgeSelected(app, dx, dy),
    }),
  };

  app.editor.setMovable(app.settings.arrangement === 'free');
  initFilePicker((files) => addFiles(app, files));
  initSettingsForm(app.settings, (settings) => changeSettings(app, settings));
  app.dom.clearButton.addEventListener('click', () => clearImages(app));
  app.dom.undoButton.addEventListener('click', () => undoRemoval(app));
  app.dom.downloadButton.addEventListener('click', () => download(app));
  update(app);
}

function findElements() {
  return {
    fileInput: byId('file-input', HTMLInputElement),
    message: byId('message', HTMLParagraphElement),
    undoButton: byId('undo-button', HTMLButtonElement),
    imageCount: byId('image-count', HTMLParagraphElement),
    list: byId('image-list', HTMLOListElement),
    clearButton: byId('clear-button', HTMLButtonElement),
    previewNote: byId('preview-note', HTMLParagraphElement),
    previewFrame: byId('preview-frame', HTMLDivElement),
    canvas: byId('preview', HTMLCanvasElement),
    outputSize: byId('output-size', HTMLParagraphElement),
    downloadButton: byId('download-button', HTMLButtonElement),
    saveMessage: byId('save-message', HTMLParagraphElement),
  };
}

// ---------- 画像の追加・並べ替え・外す・元に戻す ----------

async function addFiles(app: App, files: File[]): Promise<void> {
  // 追加を始めたら、外した画像はもう戻せない（メッセージを書き換えるので、「元に戻す」ボタンも消える）
  showMessage(app, `${files.length}件のファイルを読み込んでいます…`);
  // すべて同時に読み込む。allSettled は成功も失敗も全部待つので、1つが失敗しても、ほかは追加できる
  const results = await Promise.allSettled(files.map(loadImageFile));
  const failedNames: string[] = [];
  results.forEach((result, index) => {
    if (result.status === 'fulfilled') {
      app.images.push(result.value);
    } else {
      failedNames.push(files[index].name);
    }
  });
  update(app);
  showMessage(app, addResultMessage(results.length - failedNames.length, failedNames));
}

function addResultMessage(addedCount: number, failedNames: string[]): string {
  const added = addedCount > 0 ? `${addedCount}枚を追加しました。` : '';
  if (failedNames.length === 0) {
    return added;
  }
  return `${added}読み込めなかったファイルがあります（画像でないか、このブラウザが対応していない形式です）: ${failedNames.join('、')}`;
}

function moveImage(app: App, id: number, step: -1 | 1): void {
  const from = app.images.findIndex((image) => image.id === id);
  const to = from + step;
  if (from === -1 || to < 0 || to >= app.images.length) {
    return;
  }
  // 隣の画像と入れ替える
  const moving = app.images[from];
  app.images[from] = app.images[to];
  app.images[to] = moving;
  update(app);
  focusMoveButton(app.dom.list, id, step === -1 ? 'up' : 'down');
}

function removeImage(app: App, id: number): void {
  const index = app.images.findIndex((image) => image.id === id);
  if (index === -1) {
    return;
  }
  const [image] = app.images.splice(index, 1);
  const wasSelected = app.selectedId === id;
  if (wasSelected) {
    app.selectedId = null;
  }
  update(app);
  // 外した画像は、すぐには解放せずに保持し、「元に戻す」ボタンを出す
  // （再描画するとメッセージが消えるので、再描画したあとに表示する。追加したときのメッセージと同じ）
  showMessage(app, `${image.name} を外しました。`, {
    removed: [{ item: image, index }],
    selectedId: wasSelected ? id : null,
    label: `${image.name} を元に戻す`,
  });
  // 外した行の次（なければ前）の「外す」ボタンへフォーカスを移す。画像がなくなったら、画像を選ぶ欄へ。
  // 「元に戻す」ボタンには移さない（続けて外したい人の操作を妨げないように）
  if (!focusRemoveButton(app.dom.list, index)) {
    app.dom.fileInput.focus();
  }
}

function clearImages(app: App): void {
  const removal: Removal = {
    removed: app.images.map((item, index) => ({ item, index })),
    selectedId: app.selectedId,
    label: 'すべての画像を元に戻す',
  };
  app.images = [];
  app.selectedId = null;
  update(app);
  showMessage(app, 'すべての画像を外しました。', removal);
  app.dom.fileInput.focus();
}

// 「元に戻す」: 直前に外した画像を、外す前の位置に戻す。倍率・「前の画像の右に並べる」のチェック・自由に置くときの位置とサイズは、
// 画像のデータ（JoinImage）が持っているので、一緒に戻る（設定は外しても変わらないので、戻さない）。
// 外す前に選んでいた画像なら選び直し、選んでいなかったなら、今の選択のままにする
function undoRemoval(app: App): void {
  const removal = app.removal;
  if (!removal) {
    return;
  }
  // 再描画する前に、保持をやめる（再描画すると showMessage が、保持している画像の URL を解放するため。
  // 戻した画像の URL を解放すると、一覧のサムネイルが表示されなくなる）
  app.removal = null;
  app.images = putBack(app.images, removal.removed);
  if (removal.selectedId !== null) {
    app.selectedId = removal.selectedId;
  }
  update(app);
  // 押した「元に戻す」ボタンは消えるので、フォーカスが失われないように、戻した画像の「外す」ボタンへ移す
  // （すべて外したのを戻したときは、先頭の画像。removed は位置の小さい順）
  focusRemoveButton(app.dom.list, removal.removed[0].index);
}

// 「1 画像を選ぶ」のメッセージを表示する。removal を渡すと、「元に戻す」ボタンも出して、外した画像を保持する。
// 前に保持していた画像は、ここで URL を解放して戻せなくする（メッセージが変わったら、前の「元に戻す」は出さないため。
// 外した画像を戻したときは、undoRemoval が先に保持をやめているので、戻した画像の URL は解放しない）。
// メッセージ・ボタン・保持している画像は、いつもこの関数でまとめて変えるので、食い違わない
function showMessage(app: App, text: string, removal: Removal | null = null): void {
  app.removal?.removed.forEach(({ item }) => releaseImage(item));
  app.removal = removal;
  app.dom.message.textContent = text;
  app.dom.undoButton.hidden = removal === null;
  if (removal) {
    app.dom.undoButton.setAttribute('aria-label', removal.label);
  }
}

// ---------- 設定 ----------

function changeSettings(app: App, settings: Settings): void {
  // フォームの input と change の両方から呼ばれるので、変わっていなければ再描画しない
  if (isSameSettings(app.settings, settings)) {
    return;
  }
  // 向きが変わると、一覧のチェックボックスのラベル（前の画像の「右に」か「下に」か）と、並べ替えのボタンの矢印（↑↓ か ←→ か）も変わる。
  // 配置が変わると、チェックボックスを出すかどうかと、サイズの欄（「サイズ」か、「幅」「高さ」か）と、矢印が変わる
  const directionChanged = settings.direction !== app.settings.direction;
  const arrangementChanged = settings.arrangement !== app.settings.arrangement;
  app.settings = settings;
  saveSettings(settings);
  if (arrangementChanged) {
    changeArrangement(app);
  }
  if (directionChanged || arrangementChanged) {
    update(app);
    return;
  }
  renderPreview(app);
}

// 配置を切り替えた。「自由に置く」にしたら、今の自動の並びを、そのまま動かし始める位置にする。
// 「自動で並べる」に戻したら、自由に置くあいだに変えた位置と大きさを捨てる
// （幅と高さを別々に変えたゆがんだ形は、自動の並びでは使えないため。自動で並べるときの倍率 scale は、切り替える前のまま）
function changeArrangement(app: App): void {
  const free = app.settings.arrangement === 'free';
  app.editor.setMovable(free);
  if (!free) {
    for (const image of app.images) {
      image.freeBox = null;
    }
    return;
  }
  const scaled = calculateLayout(app.images, app.settings);
  const unscaled = calculateLayout(
    app.images.map((image) => ({ ...image, scale: DEFAULT_SCALE })),
    app.settings,
  );
  const scales = app.images.map((image) => image.scale);
  boxesFromLayout(scaled, unscaled, scales).forEach((box, index) => {
    app.images[index].freeBox = box;
  });
}

function setBesidePrevious(app: App, id: number, beside: boolean): void {
  const image = app.images.find((item) => item.id === id);
  if (!image) {
    return;
  }
  image.besidePrevious = beside;
  // 一覧は作り直さない（チェックボックスは、もう新しい状態になっている。作り直すと、フォーカスが消える）
  renderPreview(app);
}

// ---------- 画像ごとの大きさ（プレビューのハンドルと、一覧のサイズの欄） ----------

// 一覧のサイズの欄で、倍率を変えた。axis は、どの欄か（自動で並べるときの「サイズ」か、自由に置くときの「幅」「高さ」か）。
// 自由に置くときは、画像の左上の角をその場に残す
function setScale(app: App, id: number, axis: ScaleAxis, value: string): void {
  const image = app.images.find((item) => item.id === id);
  if (!image) {
    return;
  }
  const scale = normalizeScale(value);
  if (axis === 'both') {
    image.scale = scale;
  } else if (image.freeBox && axis === 'x') {
    image.freeBox = { ...image.freeBox, scaleX: scale };
  } else if (image.freeBox) {
    image.freeBox = { ...image.freeBox, scaleY: scale };
  }
  // 一覧は作り直さない（作り直すと、入力中の欄からフォーカスが消える）
  renderPreview(app);
}

// プレビューの (x, y) にある画像を選ぶ。画像のないところ（余白など）なら、選択を解除する。
// 自由に置いて画像が重なっているときは、上に見えている画像（あとに描く、一覧の下のほうの画像）を選ぶので、後ろから探す。
// その画像をもう選んでいたら true を返す（もう一度クリックしただけなら、previewEditor.ts が選択を解除する）
function selectAt(app: App, x: number, y: number): boolean {
  const placements = app.layout?.placements ?? [];
  const index = placements.findLastIndex((p) => x >= p.x && x < p.x + p.width && y >= p.y && y < p.y + p.height);
  const id = index === -1 ? null : app.images[index].id;
  const wasSelected = id !== null && id === app.selectedId;
  selectImage(app, id);
  return wasSelected;
}

function selectImage(app: App, id: number | null): void {
  app.selectedId = id;
  markSelected(app.dom.list, id);
  showSelection(app);
}

function selectedImage(app: App): JoinImage | undefined {
  return app.images.find((image) => image.id === app.selectedId);
}

function startResize(app: App, signX: number, signY: number): void {
  const image = selectedImage(app);
  app.resizeFrom = image?.scale ?? DEFAULT_SCALE;
  app.resizeHandle = { signX, signY };
  app.dragFrom = image?.freeBox ? { box: image.freeBox, outputRatio: app.outputRatio } : null;
}

// ハンドルのドラッグに合わせて、選択中の画像の倍率を変える。
// 自由に置くときは、角なら幅と高さを、上下の辺なら高さだけを、左右の辺なら幅だけを変え、
// ドラッグしている角や辺の反対側がその場に残るように、位置も変える
function resizeSelected(app: App, ratio: number): void {
  const image = selectedImage(app);
  if (!image) {
    return;
  }
  if (app.dragFrom) {
    const { signX, signY } = app.resizeHandle;
    const box = resizeFreeBox(app.dragFrom.box, ratio, signX, signY);
    image.freeBox = box;
    updateScaleField(app.dom.list, image.id, 'x', box.scaleX);
    updateScaleField(app.dom.list, image.id, 'y', box.scaleY);
  } else {
    image.scale = normalizeScale(app.resizeFrom * ratio);
    updateScaleField(app.dom.list, image.id, 'both', image.scale);
  }
  scheduleRenderPreview(app);
}

// ---------- 自由に置くときの、画像の位置（プレビューのドラッグと、矢印キー） ----------

// 選択中の画像を動かし始める。自由に置いていて、画像を選んでいれば true
function startMove(app: App): boolean {
  const box = selectedImage(app)?.freeBox;
  if (!box) {
    return false;
  }
  app.dragFrom = { box, outputRatio: app.outputRatio };
  return true;
}

// ドラッグに合わせて、選択中の画像を動かす。dx, dy は、動かし始めた位置からの移動量（結合後の画像上の px）
function moveSelected(app: App, dx: number, dy: number): void {
  const image = selectedImage(app);
  if (!image || !app.dragFrom) {
    return;
  }
  const { box, outputRatio } = app.dragFrom;
  // 結合後のサイズで縮小・拡大しているときは、その割合で割って、縮小・拡大する前の px に直す
  image.freeBox = { ...box, x: box.x + dx / outputRatio, y: box.y + dy / outputRatio };
  scheduleRenderPreview(app);
}

// 矢印キーで、選択中の画像を少し動かす。dx, dy は結合後の画像上の px
function nudgeSelected(app: App, dx: number, dy: number): void {
  const image = selectedImage(app);
  if (!image?.freeBox) {
    return;
  }
  const box = image.freeBox;
  image.freeBox = { ...box, x: box.x + dx / app.outputRatio, y: box.y + dy / app.outputRatio };
  renderPreview(app);
}

// ドラッグ中は、指やマウスが動くたびにとても多く呼ばれるので、再描画は1フレームにつき1回にまとめる
function scheduleRenderPreview(app: App): void {
  if (app.renderFrame !== 0) {
    return;
  }
  app.renderFrame = requestAnimationFrame(() => {
    app.renderFrame = 0;
    renderPreview(app);
  });
}

// 選択中の画像に、枠とハンドルを出す（選んでいないときや、プレビューを描いていないときは消す）
function showSelection(app: App): void {
  const index = app.images.findIndex((image) => image.id === app.selectedId);
  if (!app.layout || index === -1) {
    app.editor.show(null, '', '');
    return;
  }
  // 配置（placements）は、画像（images）と同じ順番に並んでいる
  const image = app.images[index];
  app.editor.show(app.layout.placements[index], scaleLabel(image), image.name);
}

// 枠の左上に出す倍率。自由に置いて、幅と高さの倍率を別々に変えたときは「50% × 80%」（幅 × 高さ）
function scaleLabel(image: JoinImage): string {
  const box = image.freeBox;
  if (!box) {
    return `${image.scale}%`;
  }
  if (box.scaleX === box.scaleY) {
    return `${box.scaleX}%`;
  }
  return `${box.scaleX}% × ${box.scaleY}%`;
}

// ---------- 再描画 ----------

// 状態が変わったら、一覧とプレビューを再描画する
function update(app: App): void {
  const { direction, arrangement } = app.settings;
  renderImageList(app.dom.list, app.images, { direction, arrangement }, {
    move: (id, step) => moveImage(app, id, step),
    remove: (id) => removeImage(app, id),
    setBesidePrevious: (id, beside) => setBesidePrevious(app, id, beside),
    setScale: (id, axis, value) => setScale(app, id, axis, value),
    select: (id) => selectImage(app, id),
  });
  markSelected(app.dom.list, app.selectedId);
  app.dom.clearButton.hidden = app.images.length === 0;
  app.dom.imageCount.textContent = app.images.length > 0 ? `選んだ画像: ${app.images.length}枚` : '';
  renderPreview(app);
}

function renderPreview(app: App): void {
  // 画像や設定が変わって、結合する画像が変わった。前の操作のメッセージ（「3枚を追加しました。」「a.png を外しました。」
  // 「〇〇 を作りました。」など）は、今の状態と合わなくなるので消す（メッセージを出す操作は、再描画したあとにメッセージを表示する）。
  // 外した画像の「元に戻す」も、ここで使えなくして URL を解放する（並べ替えなどのあとに戻すと、外す前の位置の意味が変わるため）
  showMessage(app, '');
  app.dom.saveMessage.textContent = '';
  // 保存ボタンのラベルを、選択中の保存形式に合わせる（保存形式を変えたときも、ここを通る）
  app.dom.downloadButton.textContent = SAVE_LABELS[app.settings.format];
  if (app.images.length === 0) {
    showPreviewNote(app, '画像を選ぶと、ここにプレビューが表示されます。');
    return;
  }

  // 配置を計算し、結合後のサイズが指定されていれば、全体をその大きさに縮小・拡大する
  const { outputSizeMode, outputSize } = app.settings;
  const base = baseLayout(app);
  const layout = resizeLayout(base, outputSizeMode, outputSize);
  const sizeText = `${formatNumber(layout.width)} × ${formatNumber(layout.height)} px`;
  if (isTooLarge(layout.width, layout.height)) {
    showPreviewNote(app, `結合後のサイズが ${sizeText} になり、大きすぎて作れません。${TOO_LARGE_HINT}`);
    return;
  }
  if (!drawJoinedImage(app.dom.canvas, app.images, layout, app.settings.background)) {
    showPreviewNote(app, `結合後のサイズが ${sizeText} になり、この端末では大きすぎて作れません。${TOO_LARGE_HINT}`);
    return;
  }

  app.dom.previewNote.hidden = true;
  app.dom.previewFrame.hidden = false;
  app.dom.outputSize.textContent = `結合後のサイズ: ${sizeText}${shrinkNote(app.images, layout)}`;
  app.dom.downloadButton.disabled = false;
  app.layout = layout;
  app.outputRatio = layout.width / base.width;
  // 一覧のサイズ表示も、いま描いた配置に合わせる（表示と、実際に描いたサイズが食い違わないように、同じ配置を使う）
  showPlacedSizes(app.dom.list, app.images, layout.placements);
  showSelection(app);
}

// 結合後のサイズの表示に添える注意。縮小される画像があれば、その枚数を書く（「そろえる」などで画像が縮んだことに気づけるように）。
// 縮小される画像がなければ空
function shrinkNote(images: JoinImage[], layout: Layout): string {
  const count = layout.placements.filter((placement, index) => isShrunk(images[index], placement)).length;
  return count > 0 ? `（${count}枚の画像が縮小されます）` : '';
}

// 結合後のサイズで縮小・拡大する前の配置
function baseLayout(app: App): Layout {
  if (app.settings.arrangement === 'auto') {
    return calculateLayout(app.images, app.settings);
  }
  return calculateFreeLayout(freeBoxes(app));
}

// 自由に置くときの、画像ごとの位置と倍率（一覧の順）。
// まだ位置のない画像（自由に置いているときに追加した画像）は、ここで、それより前の画像のいちばん下に置く
function freeBoxes(app: App): FreeBox[] {
  const boxes: FreeBox[] = [];
  for (const image of app.images) {
    image.freeBox ??= appendBox(boxes, image);
    boxes.push(image.freeBox);
  }
  return boxes;
}

// プレビューの代わりに、説明文を出す（画像がないときや、大きすぎて作れないとき）
function showPreviewNote(app: App, text: string): void {
  const { previewNote, previewFrame, canvas, outputSize, downloadButton } = app.dom;
  previewNote.textContent = text;
  previewNote.hidden = false;
  previewFrame.hidden = true;
  // Canvas のサイズを 0 にして、描画に使っていたメモリを解放する
  canvas.width = 0;
  canvas.height = 0;
  outputSize.textContent = '';
  downloadButton.disabled = true;
  app.layout = null;
  // 描いていないので、一覧には元の大きさだけを書く
  showPlacedSizes(app.dom.list, app.images, null);
  showSelection(app);
}

// ---------- 保存 ----------

async function download(app: App): Promise<void> {
  const { canvas, downloadButton, saveMessage } = app.dom;
  // 大きな画像はファイルにするのに時間がかかるので、その間はボタンを無効にする
  downloadButton.disabled = true;
  downloadButton.textContent = '画像を作っています…';
  try {
    const blob = await canvasToBlob(canvas, app.settings.format);
    const fileName = outputFileName(app.settings.format, new Date());
    downloadBlob(blob, fileName);
    saveMessage.textContent = `${fileName} を作りました。`;
  } catch {
    saveMessage.textContent = '画像ファイルを作れませんでした。画像の数を減らして、もう一度試してください。';
  } finally {
    downloadButton.textContent = SAVE_LABELS[app.settings.format];
    // 保存している間にプレビューを描けなくなっていたら（画像をすべて外したときなど）、無効のままにする
    downloadButton.disabled = app.layout === null;
  }
}
