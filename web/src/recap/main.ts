import './recap.css';
import { runImport } from '../import-client';
import { ImportError } from '../import-types';
import type { TimelineScan } from '../import-types';
import type { Mp4ExportResult } from '../mp4-sink';
import { sweepOrphanOpfsExports } from '../opfs-storage';
import type { GeoPoint } from '../types';
import type { VideoAspectRatio } from '../video-format';
import { createBrowserExportWakeLock } from '../wake-lock';
import { Basemap, MapUnavailableError, onPhone } from './basemap';
import { exportRecap, UnsupportedVideoError } from './export';
import { buildCamera, buildJourney, VIDEO_LENGTHS } from './journey';
import type { CameraPose, Journey, VideoLength } from './journey';
import { resolvePeriod } from './period';
import type { Period, PeriodMode } from './period';
import { PlaceIndex } from './places';
import type { Place } from './places';
import { renderFrame } from './render';
import { THEMES, themeById } from './themes';
import type { TrackId } from './themes';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const ui = {
  drop: $('drop'), file: $<HTMLInputElement>('file'), fileName: $('file-name'), fileInfo: $('file-info'), demo: $<HTMLButtonElement>('demo'),
  settings: $<HTMLFieldSetElement>('settings'), year: $<HTMLSelectElement>('year'), month: $<HTMLSelectElement>('month'),
  start: $<HTMLInputElement>('start'), end: $<HTMLInputElement>('end'), themes: $('themes'), title: $<HTMLInputElement>('title'),
  length: $<HTMLSelectElement>('length'), music: $<HTMLSelectElement>('music'), aspect: $<HTMLSelectElement>('aspect'), quality: $<HTMLSelectElement>('quality'),
  screen: $('screen'), canvas: $<HTMLCanvasElement>('canvas'), empty: $('empty'), transport: $('transport'), play: $<HTMLButtonElement>('play'),
  seek: $<HTMLInputElement>('seek'), clock: $('clock'), export: $<HTMLButtonElement>('export'), cancel: $<HTMLButtonElement>('cancel'),
  progress: $<HTMLProgressElement>('progress'), status: $('status'), result: $('result'), video: $<HTMLVideoElement>('video'),
  download: $<HTMLAnchorElement>('download'), share: $<HTMLButtonElement>('share'), audio: $<HTMLAudioElement>('audio'),
};
const asset = (name: string): string => `${import.meta.env.BASE_URL}recap/${name}`;

const TRACKS: Record<TrackId, string> = {
  morning: '晨光（吉他、鋼琴）', postcard: '明信片（鋼琴、弦樂）', nightdrive: '夜行（電鋼琴、貝斯）', arcade: '小步舞（木管、撥弦）', horizon: '地平線（弦樂、法國號）',
};
const RATIOS: Record<VideoAspectRatio, [number, number]> = { portrait: [540, 960], square: [540, 540], landscape: [960, 540] };

let file: Blob | null = null;
let scan: TimelineScan | null = null;
let places: Promise<PlaceIndex> | null = null;
let period: Period | null = null;
let points: GeoPoint[] = [];
let finder: ((latitude: number, longitude: number) => Place | null) | null = null;
let journey: Journey | null = null;
let camera: ((time: number) => CameraPose) | null = null;
let map: Basemap | null = null;
let themeId = THEMES[0].id;
let titleEdited = false;
let time = 0;
let playing = false;
let anchor = 0;
let importing: AbortController | null = null;
let exporting: AbortController | null = null;
let finished: { result: Mp4ExportResult; url: string } | null = null;
let settleTimer = 0;

const loadPlaces = (): Promise<PlaceIndex> => places ??= fetch(asset('places.json')).then(async (response) => {
  if (!response.ok) throw new Error('places');
  return new PlaceIndex(await response.json());
}).catch((error) => { places = null; throw error; });

function say(message: string, bad = false): void { ui.status.textContent = message; ui.status.classList.toggle('bad', bad); }

function describe(error: unknown): string {
  if (error instanceof MapUnavailableError) return '底圖載入失敗。請確認網路連線後再試一次。';
  if (error instanceof UnsupportedVideoError) return '這個瀏覽器無法編碼這種影片。請改用 720p，或換成最新版 Chrome、Edge 或 Safari。';
  if (error instanceof ImportError) {
    switch (error.code) {
      case 'legacy-format': return '這是舊版 Google Takeout 格式。請改從手機匯出時間軸資料。';
      case 'unsupported-format': return '這個檔案不是 Google 時間軸匯出檔。';
      case 'no-usable-locations': return '這段時間沒有位置紀錄。請換一段時間。';
      case 'rangeTooLarge': return '這段時間的位置點太多。請縮短範圍。';
      default: return '無法讀取這個檔案。請重新匯出後再試一次。';
    }
  }
  if (error instanceof SoundtrackError) return '配樂載入失敗。請確認網路連線後再試一次，或把配樂改成「不要配樂」。';
  const { name = '', message = '' } = (error ?? {}) as { name?: string; message?: string };
  return `發生錯誤，請再試一次。（${[name, message].filter(Boolean).join('：').slice(0, 160) || '原因不明'}）`;
}
class SoundtrackError extends Error {}
async function fetchSoundtrack(url: string, signal: AbortSignal): Promise<ArrayBuffer> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(url, { signal });
      if (response.ok) return await response.arrayBuffer();
    } catch (error) { if (signal.aborted) throw error; }
    if (attempt === 3) throw new SoundtrackError();
    await new Promise((done) => { setTimeout(done, attempt * 800); });
  }
}
/** Phones stop the video encoder while another app is in front, so a second try waits for the page to return. */
const pageVisible = (signal: AbortSignal): Promise<void> => new Promise((done, fail) => {
  if (signal.aborted) { fail(signal.reason); return; }
  if (!document.hidden) { done(); return; }
  const check = (): void => {
    if (!signal.aborted && document.hidden) return;
    document.removeEventListener('visibilitychange', check);
    signal.removeEventListener('abort', check);
    if (signal.aborted) fail(signal.reason); else done();
  };
  document.addEventListener('visibilitychange', check);
  signal.addEventListener('abort', check);
});
const aborted = (error: unknown): boolean => (error as { name?: string })?.name === 'AbortError';
const mode = (): PeriodMode => document.querySelector<HTMLInputElement>('input[name=mode]:checked')!.value as PeriodMode;
const texts = () => ({ title: ui.title.value.trim() || period?.title || '', period: period?.label ?? '' });
const trackId = (): TrackId | null => (ui.music.value === 'auto' ? themeById(themeId).track : ui.music.value === 'none' ? null : ui.music.value as TrackId);

/* ---------------------------------------------------------------- file and period */

async function openFile(next: Blob, name: string): Promise<void> {
  stop();
  importing?.abort();
  const job = importing = new AbortController();
  ui.fileName.textContent = name;
  ui.fileInfo.textContent = '讀取中…';
  say('');
  void loadPlaces().catch(() => undefined);
  try {
    const response = await runImport({ file: next }, job.signal, (f) => { ui.fileInfo.textContent = `讀取中 ${Math.round(f * 100)}%`; });
    if (response.kind !== 'scan') return;
    file = next;
    scan = response.scan;
    const months = scan.hasSemantic ? scan.months : scan.rawMonths;
    const first = scan.hasSemantic ? scan.firstDate : scan.rawFirstDate;
    const last = scan.hasSemantic ? scan.lastDate : scan.rawLastDate;
    ui.fileInfo.textContent = `${first.replaceAll('-', '.')} – ${last.replaceAll('-', '.')}`;
    const years = [...new Set(months.map((month) => month.slice(0, 4)))].reverse();
    ui.year.replaceChildren(...years.map((year) => new Option(`${year} 年`, year)));
    ui.month.replaceChildren(...[...months].reverse().map((month) => new Option(`${month.slice(0, 4)} 年 ${Number(month.slice(5))} 月`, month)));
    for (const input of [ui.start, ui.end]) { input.min = first; input.max = last; }
    ui.end.value = last;
    ui.start.value = months.at(-1) === last.slice(0, 7) && first < `${last.slice(0, 7)}-01` ? `${last.slice(0, 7)}-01` : first;
    ui.settings.disabled = false;
    await loadPeriod();
  } catch (error) {
    if (aborted(error)) return;
    ui.fileInfo.textContent = '檔案只在這個瀏覽器裡讀取，不會上傳。';
    say(describe(error), true);
  }
}

/** Lays the chosen period out over the chosen number of seconds. */
function planFilm(): void {
  if (!finder || points.length === 0) return;
  journey = buildJourney(points, finder, ui.length.value === 'auto' ? undefined : Number(ui.length.value) as VideoLength);
  ui.length.options[0].text = ui.length.value === 'auto' ? `自動（${journey.seconds} 秒）` : '自動（依地點數量）';
  ui.seek.max = String(journey.seconds);
  time = 0;
}

async function loadPeriod(): Promise<void> {
  if (!file || !scan) return;
  const kind = mode();
  const next = resolvePeriod(kind, kind === 'year' ? ui.year.value : kind === 'month' ? ui.month.value : ui.start.value, ui.end.value);
  stop();
  importing?.abort();
  ui.export.disabled = true;
  journey = null;
  if (!next) { say('結束日期要在開始日期之後。', true); return; }
  period = next;
  if (!titleEdited) ui.title.value = next.title;
  const job = importing = new AbortController();
  say('整理路線中…');
  try {
    const [response, index] = await Promise.all([
      runImport({ file, index: scan.index, range: { start: next.start, end: next.end, raw: !scan.hasSemantic, accuracy: 100, filter: 'conservative' } }, job.signal, () => undefined),
      loadPlaces(),
    ]);
    if (job.signal.aborted || response.kind !== 'range') return;
    if (response.result.points.length === 0) {
      ui.canvas.getContext('2d')?.clearRect(0, 0, ui.canvas.width, ui.canvas.height);
      ui.empty.hidden = false;
      ui.transport.hidden = true;
      say('這段時間沒有位置紀錄。請換一段時間。', true);
      return;
    }
    points = response.result.points;
    finder = (latitude, longitude) => index.find(latitude, longitude);
    planFilm();
    say('');
    ui.export.disabled = false;
    ui.empty.hidden = true;
    ui.transport.hidden = false;
    rebuildPreview();
  } catch (error) {
    if (!aborted(error)) say(describe(error), true);
  }
}

/* ---------------------------------------------------------------- preview */

function rebuildPreview(): void {
  const [width, height] = RATIOS[ui.aspect.value as VideoAspectRatio];
  ui.canvas.width = width;
  ui.canvas.height = height;
  ui.screen.style.aspectRatio = `${width} / ${height}`;
  map?.dispose();
  map = null;
  if (!journey || exporting) return;
  camera = buildCamera(journey, width / height);
  map = new Basemap(themeById(themeId).map, width, height, camera(time));
  draw();
}

function draw(): void {
  if (!journey || !camera || !map) return;
  const pose = camera(time);
  renderFrame(ui.canvas, map.paint(pose), themeById(themeId), journey, pose, time, texts());
  ui.seek.value = String(time);
  ui.clock.textContent = `${Math.floor(time / 60)}:${String(Math.floor(time % 60)).padStart(2, '0')}`;
  // A paused picture still has to pick up tiles that arrive late.
  clearTimeout(settleTimer);
  if (!playing) settle(0);
}
function settle(round: number): void {
  if (round > 24) return;
  settleTimer = window.setTimeout(() => {
    if (playing || !journey || !camera || !map) return;
    const pose = camera(time);
    renderFrame(ui.canvas, map.paint(pose), themeById(themeId), journey, pose, time, texts());
    settle(round + 1);
  }, 60 + round * 15);
}

function loadTrack(): void {
  const id = trackId();
  if (!id) { ui.audio.removeAttribute('src'); ui.audio.load(); return; }
  const url = asset(`audio/${id}-${journey?.seconds ?? 30}.m4a`);
  if (!ui.audio.src.endsWith(url)) ui.audio.src = url;
}

function play(): void {
  if (!journey) return;
  if (time >= journey.seconds - 0.05) time = 0;
  playing = true;
  ui.play.textContent = '暫停';
  loadTrack();
  if (trackId()) { ui.audio.currentTime = time; void ui.audio.play().catch(() => undefined); }
  anchor = performance.now() - time * 1000;
  requestAnimationFrame(tick);
}
function stop(): void {
  playing = false;
  ui.play.textContent = '播放';
  ui.audio.pause();
}
function tick(now: number): void {
  if (!playing || !journey) return;
  time = Math.max(0, (now - anchor) / 1000);
  // The picture follows the music, but only large gaps are corrected, so motion stays even.
  if (!ui.audio.paused && Math.abs(ui.audio.currentTime - time) > 0.15) {
    time = ui.audio.currentTime;
    anchor = now - time * 1000;
  }
  if (time >= journey.seconds) { time = journey.seconds - 0.01; stop(); draw(); return; }
  draw();
  requestAnimationFrame(tick);
}

/* ---------------------------------------------------------------- export */

async function discardResult(): Promise<void> {
  if (!finished) return;
  const { result, url } = finished;
  finished = null;
  ui.video.removeAttribute('src');
  ui.video.load();
  ui.result.hidden = true;
  URL.revokeObjectURL(url);
  await result.release().catch(() => undefined);
}

/** Remembers an export in progress. If the phone ends the page for lack of memory, nothing else can tell. */
const EXPORT_MARK = 'recap-export';
function markExport(quality: string | null): void {
  try { if (quality) sessionStorage.setItem(EXPORT_MARK, quality); else sessionStorage.removeItem(EXPORT_MARK); } catch { /* Storage may be off. */ }
}
function recoverExport(): void {
  let quality: string | null = null;
  try { quality = sessionStorage.getItem(EXPORT_MARK); } catch { /* Storage may be off. */ }
  markExport(null);
  if (onPhone || quality) ui.quality.value = '720-30';
  if (quality) say(`上次製作到一半，網頁被瀏覽器中止了，通常是記憶體不足。請重新選擇檔案再試；${quality === '720-30' ? '可以關掉其他分頁，或縮短影片長度' : '畫質已改成 720p'}。`, true);
}

async function makeVideo(): Promise<void> {
  if (!journey || !period || exporting) return;
  stop();
  await discardResult();
  const job = exporting = new AbortController();
  const lock = createBrowserExportWakeLock();
  ui.settings.disabled = ui.file.disabled = ui.demo.disabled = ui.export.disabled = ui.seek.disabled = ui.play.disabled = true;
  ui.cancel.hidden = ui.progress.hidden = false;
  ui.progress.value = 0;
  map?.dispose();
  map = null;
  let began = performance.now();
  markExport(ui.quality.value);
  try {
    await lock.acquire();
    const [shortEdge, frameRate] = ui.quality.value.split('-').map(Number);
    const track = trackId();
    const soundtrack = track ? await fetchSoundtrack(asset(`audio/${track}-${journey.seconds}.m4a`), job.signal) : null;
    const film = journey;
    let note = '';
    const render = (edge: number, rate: number, inMemory: boolean): Promise<Mp4ExportResult> => exportRecap({
      journey: film, theme: themeById(themeId), texts: texts(), aspect: ui.aspect.value as VideoAspectRatio, shortEdge: edge, frameRate: rate, inMemory, soundtrack, signal: job.signal,
      onProgress: (fraction) => {
        ui.progress.value = fraction;
        const left = ((performance.now() - began) / fraction) * (1 - fraction) / 1000;
        say(`${note}製作中 ${Math.floor(fraction * 100)}%${fraction > 0.05 ? `，約剩 ${Math.ceil(left)} 秒` : ''}。請讓這個分頁保持開啟。`);
      },
    });
    let result: Mp4ExportResult;
    try {
      result = await render(shortEdge, frameRate, false);
    } catch (error) {
      if (aborted(error) || job.signal.aborted || error instanceof MapUnavailableError) throw error;
      // Mostly the encoder or the browser's storage giving out. A lighter film kept in memory avoids both.
      console.warn('recap export failed, trying again at 720p', error);
      say('製作中斷了，回到這個分頁後會改用 720p 重新製作。');
      await pageVisible(job.signal);
      note = '改用 720p 重新';
      began = performance.now();
      result = await render(720, 30, true);
    }
    const name = `${texts().title.replace(/[\\/:*?"<>|]/g, '')}-${themeById(themeId).name}.mp4`;
    const url = URL.createObjectURL(result.file);
    finished = { result, url };
    ui.video.src = url;
    ui.download.href = url;
    ui.download.download = name;
    const shared = new File([result.file], name, { type: 'video/mp4' });
    ui.share.hidden = !navigator.canShare?.({ files: [shared] });
    ui.share.onclick = () => { void navigator.share({ files: [shared] }).catch(() => undefined); };
    ui.result.hidden = false;
    say(`影片完成，${(result.size / 1024 / 1024).toFixed(1)} MB。${note ? '原本的畫質做不出來，這支是 720p。' : ''}`);
    ui.result.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch (error) {
    if (aborted(error)) say('已取消。'); else { console.error(error); say(describe(error), true); }
  } finally {
    markExport(null);
    await lock.release().catch(() => undefined);
    exporting = null;
    ui.settings.disabled = ui.file.disabled = ui.demo.disabled = ui.export.disabled = ui.seek.disabled = ui.play.disabled = false;
    ui.cancel.hidden = ui.progress.hidden = true;
    rebuildPreview();
  }
}

/* ---------------------------------------------------------------- wiring */

for (const theme of THEMES) {
  const label = document.createElement('label');
  const input = Object.assign(document.createElement('input'), { type: 'radio', name: 'theme', value: theme.id, checked: theme.id === themeId });
  const image = Object.assign(document.createElement('img'), { src: asset(`thumbs/${theme.id}.webp`), alt: '', width: 180, height: 320 });
  image.style.background = theme.swatch[0];
  const name = Object.assign(document.createElement('strong'), { textContent: theme.name });
  const blurb = Object.assign(document.createElement('span'), { textContent: theme.blurb });
  label.append(input, image, name, blurb);
  ui.themes.append(label);
  input.addEventListener('change', () => {
    themeId = theme.id;
    const resume = playing;
    stop();
    rebuildPreview();
    if (resume) play();
  });
}
ui.music.replaceChildren(new Option('依風格搭配', 'auto'), ...Object.entries(TRACKS).map(([id, name]) => new Option(name, id)), new Option('不要配樂', 'none'));

ui.file.addEventListener('change', () => { const next = ui.file.files?.[0]; if (next) void openFile(next, next.name); });
for (const type of ['dragover', 'dragleave', 'drop'] as const) {
  ui.drop.addEventListener(type, (event) => {
    event.preventDefault();
    ui.drop.classList.toggle('over', type === 'dragover');
    const next = type === 'drop' ? event.dataTransfer?.files[0] : undefined;
    if (next && !exporting) void openFile(next, next.name);
  });
}
ui.demo.addEventListener('click', () => {
  void fetch(asset('demo.json')).then((response) => response.blob()).then((blob) => openFile(blob, '示範資料（虛構行程）')).catch((error) => say(describe(error), true));
});
for (const input of document.querySelectorAll<HTMLInputElement>('input[name=mode]')) {
  input.addEventListener('change', () => {
    for (const element of document.querySelectorAll<HTMLElement>('[data-mode]')) element.hidden = element.dataset.mode !== mode();
    void loadPeriod();
  });
}
for (const input of [ui.year, ui.month, ui.start, ui.end]) input.addEventListener('change', () => { void loadPeriod(); });
ui.title.addEventListener('input', () => { titleEdited = ui.title.value.trim() !== ''; if (!playing) draw(); });
ui.length.append(...VIDEO_LENGTHS.map((seconds) => new Option(`${seconds} 秒`, String(seconds))));
ui.length.addEventListener('change', () => { stop(); planFilm(); rebuildPreview(); });
ui.aspect.addEventListener('change', () => { stop(); rebuildPreview(); });
ui.music.addEventListener('change', () => { if (playing) { stop(); play(); } });
ui.play.addEventListener('click', () => { if (playing) stop(); else play(); if (!playing) draw(); });
ui.seek.addEventListener('input', () => {
  time = Math.min((journey?.seconds ?? 30) - 0.01, Number(ui.seek.value));
  anchor = performance.now() - time * 1000;
  if (playing) ui.audio.currentTime = time; else draw();
});
ui.export.addEventListener('click', () => { void makeVideo(); });
ui.cancel.addEventListener('click', () => exporting?.abort());
recoverExport();
window.addEventListener('pagehide', () => { markExport(null); exporting?.abort(); void discardResult(); });
void sweepOrphanOpfsExports().catch(() => undefined);
