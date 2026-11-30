// 画面全体をまとめる。状態（選んだ画像と設定）を持ち、操作があったら状態を変えて、一覧とプレビューを描き直す
import { initFilePicker } from './filePicker.ts';
import {
  appendBox,
  boxesFromLayout,
  calculateFreeLayout,
  resizeFromCorner,
  type FreeBox,
  type FreeItem,
} from './freeLayout.ts';
import { focusMoveButton, focusRemoveButton, markSelected, renderImageList, updateScaleField } from './imageList.ts';
import { loadImageFile, releaseImage, type JoinImage } from './images.ts';
import {
  calculateLayout,
  DEFAULT_SCALE,
  isTooLarge,
  normalizeScale,
  resizeLayout,
  type Layout,
} from './layout.ts';
import { initPreviewEditor, type PreviewEditor } from './previewEditor.ts';
import { canvasToBlob, downloadBlob, drawJoinedImage, outputFileName } from './render.ts';
import { isSameSettings, loadSettings, saveSettings, type Settings } from './settings.ts';
import { initSettingsForm } from './settingsForm.ts';
import { byId, formatNumber } from './util.ts';

type App = {
  images: JoinImage[]; // 選んだ画像（並べた順）
  settings: Settings; // 結合方法の設定
  layout: Layout | null; // 最後にプレビューに描いた配置（押した位置から、どの画像かを探すため）。描けていなければ null で、保存もできない
  selectedId: number | null; // プレビューで選んでいる画像（枠とハンドルを出す）。選んでいなければ null
  resizeFrom: number; // ハンドルのドラッグを始めたときの倍率（%）
  // 自由に置くとき、ドラッグ（動かす・大きさを変える）を始めたときの、選んでいる画像の位置と大きさ（box）と、
  // そのときの outputRatio。自動で並べるときは null
  dragFrom: { box: FreeBox; outputRatio: number } | null;
  // ドラッグしているハンドルの角。右・下なら 1、左・上なら -1（自由に置くとき、反対の角をその場に残すため）
  resizeCorner: { signX: number; signY: number };
  // 最後に描いたプレビューで、結合後のサイズに合わせて縮小・拡大した割合（結合後の画像の px ÷ 縮小・拡大する前の px）。
  // プレビューの上で動かした量を、画像の位置（縮小・拡大する前の px）に直すために使う
  outputRatio: number;
  renderFrame: number; // 予約している描き直し（requestAnimationFrame の番号）。予約がなければ 0
  dom: AppElements;
  editor: PreviewEditor;
};

// index.html の要素（findElements が返すものの型）
type AppElements = ReturnType<typeof findElements>;

// 大きすぎて作れないときに、どうすればよいかを添える文
const TOO_LARGE_HINT = '「結合後のサイズ」で小さいサイズを指定するか、画像の数を減らしてみてください。';

export function initApp(): void {
  const app: App = {
    images: [],
    settings: loadSettings(),
    layout: null,
    selectedId: null,
    resizeFrom: DEFAULT_SCALE,
    dragFrom: null,
    resizeCorner: { signX: 1, signY: 1 },
    outputRatio: 1,
    renderFrame: 0,
    dom: findElements(),
    // ここで渡す関数は、プレビューが押されたときに呼ばれる（そのときには app はできている）
    editor: initPreviewEditor({
      select: (x, y) => selectAt(app, x, y),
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
  app.dom.downloadButton.addEventListener('click', () => download(app));
  update(app);
}

function findElements() {
  return {
    fileInput: byId('file-input', HTMLInputElement),
    message: byId('message', HTMLParagraphElement),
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

// ---------- 画像の追加・並べ替え・外す ----------

async function addFiles(app: App, files: File[]): Promise<void> {
  app.dom.message.textContent = `${files.length}件のファイルを読み込んでいます…`;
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
  app.dom.message.textContent = addResultMessage(results.length - failedNames.length, failedNames);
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
  releaseImage(app.images[index]);
  app.images.splice(index, 1);
  if (app.selectedId === id) {
    app.selectedId = null;
  }
  update(app);
  // 外した行の次（なければ前）の「外す」ボタンへフォーカスを移す。画像がなくなったら、画像を選ぶ欄へ
  if (!focusRemoveButton(app.dom.list, index)) {
    app.dom.fileInput.focus();
  }
}

function clearImages(app: App): void {
  app.images.forEach(releaseImage);
  app.images = [];
  app.selectedId = null;
  update(app);
  app.dom.message.textContent = 'すべての画像を外しました。';
  app.dom.fileInput.focus();
}

// ---------- 設定 ----------

function changeSettings(app: App, settings: Settings): void {
  // フォームの input と change の両方から呼ばれるので、変わっていなければ描き直さない
  if (isSameSettings(app.settings, settings)) {
    return;
  }
  // 向きが変わると、一覧のチェックボックスの文（前の画像の「右に」か「下に」か）も変わる。
  // 配置が変わると、チェックボックスを出すかどうかが変わる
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
// 「自動で並べる」に戻したら、動かした位置を捨てる（画像ごとの倍率は残す）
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
  boxesFromLayout(scaled, unscaled).forEach((box, index) => {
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

// 一覧のサイズの欄で、倍率を変えた
function setScale(app: App, id: number, value: string): void {
  const image = app.images.find((item) => item.id === id);
  if (!image) {
    return;
  }
  image.scale = normalizeScale(value);
  // 一覧は作り直さない（作り直すと、打っている欄からフォーカスが消える）
  renderPreview(app);
}

// プレビューの (x, y) にある画像を選ぶ。画像のないところ（余白など）なら、選ぶのをやめる。
// 自由に置いて画像が重なっているときは、上に見えている画像（あとに描く、一覧の下のほうの画像）を選ぶので、後ろから探す
function selectAt(app: App, x: number, y: number): void {
  const placements = app.layout?.placements ?? [];
  const index = placements.findLastIndex((p) => x >= p.x && x < p.x + p.width && y >= p.y && y < p.y + p.height);
  selectImage(app, index === -1 ? null : app.images[index].id);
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
  app.resizeCorner = { signX, signY };
  app.dragFrom = image?.freeBox ? { box: image.freeBox, outputRatio: app.outputRatio } : null;
}

// ハンドルのドラッグに合わせて、選んでいる画像の倍率を変える。
// 自由に置くときは、ドラッグしている角の反対の角がその場に残るように、位置も変える
function resizeSelected(app: App, ratio: number): void {
  const image = selectedImage(app);
  if (!image) {
    return;
  }
  image.scale = normalizeScale(app.resizeFrom * ratio);
  if (app.dragFrom) {
    const { signX, signY } = app.resizeCorner;
    image.freeBox = resizeFromCorner(app.dragFrom.box, app.resizeFrom, image.scale, signX, signY);
  }
  updateScaleField(app.dom.list, image.id, image.scale);
  scheduleRenderPreview(app);
}

// ---------- 自由に置くときの、画像の位置（プレビューのドラッグと、矢印キー） ----------

// 選んでいる画像を動かし始める。自由に置いていて、画像を選んでいれば true
function startMove(app: App): boolean {
  const box = selectedImage(app)?.freeBox;
  if (!box) {
    return false;
  }
  app.dragFrom = { box, outputRatio: app.outputRatio };
  return true;
}

// ドラッグに合わせて、選んでいる画像を動かす。dx, dy は、動かし始めたところからの量（結合後の画像の上の px）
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

// 矢印キーで、選んでいる画像を少し動かす。dx, dy は結合後の画像の上の px
function nudgeSelected(app: App, dx: number, dy: number): void {
  const image = selectedImage(app);
  if (!image?.freeBox) {
    return;
  }
  const box = image.freeBox;
  image.freeBox = { ...box, x: box.x + dx / app.outputRatio, y: box.y + dy / app.outputRatio };
  renderPreview(app);
}

// ドラッグ中は、指やマウスが動くたびにとても多く呼ばれるので、描き直しは画面の更新1回につき1回にまとめる
function scheduleRenderPreview(app: App): void {
  if (app.renderFrame !== 0) {
    return;
  }
  app.renderFrame = requestAnimationFrame(() => {
    app.renderFrame = 0;
    renderPreview(app);
  });
}

// 選んでいる画像に、枠とハンドルを出す（選んでいないときや、プレビューを描いていないときは消す）
function showSelection(app: App): void {
  const index = app.images.findIndex((image) => image.id === app.selectedId);
  if (!app.layout || index === -1) {
    app.editor.show(null, '', '');
    return;
  }
  // 配置（placements）は、画像（images）と同じ順番に並んでいる
  const image = app.images[index];
  app.editor.show(app.layout.placements[index], `${image.scale}%`, image.name);
}

// ---------- 描き直す ----------

// 状態が変わったら、一覧とプレビューを描き直す
function update(app: App): void {
  const { direction, arrangement } = app.settings;
  renderImageList(app.dom.list, app.images, { direction, arrangement }, {
    move: (id, step) => moveImage(app, id, step),
    remove: (id) => removeImage(app, id),
    setBesidePrevious: (id, beside) => setBesidePrevious(app, id, beside),
    setScale: (id, value) => setScale(app, id, value),
    select: (id) => selectImage(app, id),
  });
  markSelected(app.dom.list, app.selectedId);
  app.dom.clearButton.hidden = app.images.length === 0;
  renderPreview(app);
}

function renderPreview(app: App): void {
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
  app.dom.outputSize.textContent = `結合後のサイズ: ${sizeText}`;
  app.dom.downloadButton.disabled = false;
  app.layout = layout;
  app.outputRatio = layout.width / base.width;
  showSelection(app);
}

// 結合後のサイズで縮小・拡大する前の配置
function baseLayout(app: App): Layout {
  if (app.settings.arrangement === 'auto') {
    return calculateLayout(app.images, app.settings);
  }
  return calculateFreeLayout(freeItems(app));
}

// 自由に置くときの、画像ごとの位置と倍率（一覧の順）。
// まだ位置のない画像（自由に置いているときに足した画像）は、ここで、それより前の画像のいちばん下に置く
function freeItems(app: App): FreeItem[] {
  const items: FreeItem[] = [];
  for (const image of app.images) {
    image.freeBox ??= appendBox(items, image);
    items.push({ box: image.freeBox, scale: image.scale });
  }
  return items;
}

// プレビューの代わりに、説明の文を出す（画像がないときや、大きすぎて作れないとき）
function showPreviewNote(app: App, text: string): void {
  const { previewNote, previewFrame, canvas, outputSize, downloadButton } = app.dom;
  previewNote.textContent = text;
  previewNote.hidden = false;
  previewFrame.hidden = true;
  // Canvas の大きさを 0 にして、絵に使っていたメモリを手放す
  canvas.width = 0;
  canvas.height = 0;
  outputSize.textContent = '';
  downloadButton.disabled = true;
  app.layout = null;
  showSelection(app);
}

// ---------- 保存 ----------

async function download(app: App): Promise<void> {
  const { canvas, downloadButton, saveMessage } = app.dom;
  const label = downloadButton.textContent;
  // 大きな画像はファイルにするのに時間がかかるので、その間はボタンを押せなくする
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
    downloadButton.textContent = label;
    // 保存している間にプレビューを描けなくなっていたら（画像をすべて外したときなど）、押せないままにする
    downloadButton.disabled = app.layout === null;
  }
}
