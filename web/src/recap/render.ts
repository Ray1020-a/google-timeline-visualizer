import { MAP_CREDIT } from './basemap';
import type { CameraPose, Journey } from './journey';
import { Stage } from './stage';
import type { Texts } from './stage';
import type { Theme } from './themes';

const scratch = typeof document === 'undefined' ? null : document.createElement('canvas');

function snapToPalette(c: CanvasRenderingContext2D, w: number, h: number, palette: [number, number, number][], cache: Uint8Array): void {
  const image = c.getImageData(0, 0, w, h);
  const { data } = image;
  for (let i = 0; i < data.length; i += 4) {
    const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
    let best = cache[key];
    if (best === 255) {
      let nearest = Infinity;
      palette.forEach(([r, g, b], p) => {
        const d = (((key >> 8) & 15) * 17 - r) ** 2 + (((key >> 4) & 15) * 17 - g) ** 2 + ((key & 15) * 17 - b) ** 2;
        if (d < nearest) { nearest = d; best = p; }
      });
      cache[key] = best;
    }
    [data[i], data[i + 1], data[i + 2]] = palette[best];
  }
  c.putImageData(image, 0, 0);
}
const paletteCaches = new WeakMap<object, Uint8Array>();

/** Draws one moment of the film. The preview and the export both go through here. */
export function renderFrame(canvas: HTMLCanvasElement, map: CanvasImageSource, theme: Theme, journey: Journey, pose: CameraPose, time: number, texts: Texts): void {
  const output = canvas.getContext('2d')!;
  let target = output;
  let { width: w, height: h } = canvas;
  if (theme.pixel && scratch) {
    // Pixels keep the same size in the film whatever the output resolution is.
    const factor = (theme.pixel * Math.min(w, h)) / 1080;
    w = Math.round(w / factor);
    h = Math.round(h / factor);
    if (scratch.width !== w || scratch.height !== h) { scratch.width = w; scratch.height = h; }
    target = scratch.getContext('2d', { willReadFrequently: true })!;
  }
  target.save();
  // Past the top and bottom of a Mercator map there is nothing to draw.
  target.fillStyle = theme.map.water;
  target.fillRect(0, 0, w, h);
  target.drawImage(map, 0, 0, w, h);
  const stage = new Stage(target, w, h, time, journey, pose, texts);
  theme.grade?.(stage);
  target.save();
  theme.route(stage);
  target.restore();
  target.save();
  theme.overlay(stage);
  target.restore();
  target.restore();
  if (theme.pixel && scratch && theme.quantize) {
    let cache = paletteCaches.get(theme);
    if (!cache) { cache = new Uint8Array(4096).fill(255); paletteCaches.set(theme, cache); }
    snapToPalette(target, w, h, theme.quantize, cache);
    output.imageSmoothingEnabled = false;
    output.drawImage(scratch, 0, 0, canvas.width, canvas.height);
    output.imageSmoothingEnabled = true;
  }
  drawCredit(output, canvas.width, canvas.height);
}

/** Map data licences require this in the finished file, so no theme can leave it out. */
function drawCredit(c: CanvasRenderingContext2D, w: number, h: number): void {
  const u = Math.min(w, h) / 1080;
  c.save();
  c.font = `500 ${17 * u}px system-ui,sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const width = c.measureText(MAP_CREDIT).width + 22 * u;
  c.fillStyle = 'rgba(0,0,0,.42)';
  c.beginPath();
  c.roundRect((w - width) / 2, h - 33 * u, width, 26 * u, 13 * u);
  c.fill();
  c.fillStyle = 'rgba(255,255,255,.92)';
  c.fillText(MAP_CREDIT, w / 2, h - 19.5 * u);
  c.restore();
}
