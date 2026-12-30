// Development helper: renders real frames of the demo journey for review and for the style thumbnails.
import { Basemap } from './basemap';
import { runImport } from '../import-client';
import { buildCamera, buildJourney } from './journey';
import type { Journey } from './journey';
import { PlaceIndex } from './places';
import { renderFrame } from './render';
import { themeById } from './themes';

export async function demoJourney(start = '2026-01-01', end = '2026-12-31'): Promise<Journey> {
  const base = `${import.meta.env.BASE_URL}recap/`;
  const [file, places] = await Promise.all([fetch(`${base}demo.json`).then((r) => r.blob()), fetch(`${base}places.json`).then((r) => r.json())]);
  const response = await runImport({ file, range: { start, end, raw: false, accuracy: 100, filter: 'conservative' } }, new AbortController().signal, () => undefined);
  if (response.kind !== 'range') throw new Error('demo');
  const index = new PlaceIndex(places);
  return buildJourney(response.result.points, (a, b) => index.find(a, b));
}

export async function sheet(journey: Journey, ids: string[], times: number[], width: number, height: number): Promise<HTMLCanvasElement> {
  const out = document.createElement('canvas');
  out.width = width * times.length;
  out.height = height * ids.length;
  const frame = document.createElement('canvas');
  frame.width = width;
  frame.height = height;
  const camera = buildCamera(journey, width / height);
  await Promise.all(ids.map(async (id, row) => {
    const theme = themeById(id);
    const map = new Basemap(theme.map, width, height, camera(times[0]));
    for (const [column, time] of times.entries()) {
      const image = await map.paintComplete(camera(time));
      renderFrame(frame, image, theme, journey, camera(time), time, { title: '2026 年度回顧', period: '2026.01.01 – 2026.12.31' });
      out.getContext('2d')!.drawImage(frame, column * width, row * height);
    }
    map.dispose();
  }));
  return out;
}
