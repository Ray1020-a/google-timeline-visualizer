import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseTimelineJson, selectDateRange } from '../timeline';
import type { GeoPoint } from '../types';
import { buildCamera, buildJourney, distanceAt, FINALE_START, INTRO_SECONDS, pointAt, VIDEO_SECONDS } from './journey';
import { resolvePeriod } from './period';
import { PlaceIndex } from './places';

const read = (name: string) => JSON.parse(readFileSync(resolve(import.meta.dirname, '../../public/recap', name), 'utf8'));
const index = new PlaceIndex(read('places.json'));
const find = (a: number, b: number) => index.find(a, b);
const demo = parseTimelineJson(read('demo.json'));
const year = buildJourney(demo, find);
const month = buildJourney(selectDateRange(demo, '2026-03-01', '2026-03-31'), find);

/** A year of commuting with one trip, the shape most real exports have. */
function commuter(): GeoPoint[] {
  const points: GeoPoint[] = [];
  const add = (day: number, hour: number, latitude: number, longitude: number) => points.push({ instant: new Date(Date.UTC(2026, 0, 1 + day, hour)), latitude, longitude });
  for (let day = 0; day < 365; day += 1) {
    if (day >= 200 && day < 204) { add(day, 0, 22.662, 121.49); add(day, 10, 22.6622, 121.4901); continue; }
    add(day, 0, 25.033, 121.5654); add(day, 1, 25.04, 121.54); add(day, 2, 25.0143, 121.4637); add(day, 10, 25.0143, 121.4637); add(day, 11, 25.033, 121.5654);
  }
  return points;
}
const commute = buildJourney(commuter(), find);

describe('buildJourney', () => {
  it('lists every country and place of the demo year, transit excluded', () => {
    const places = Object.fromEntries(year.countries.map((country) => [country.name, country.places]));
    expect(Object.keys(places)).toEqual(['台灣', '香港', '中國', '德國', '日本']);
    expect(places.台灣).toEqual(expect.arrayContaining(['台北', '新北', '綠島', '小琉球', '台南', '花蓮']));
    expect(places.德國).toEqual(['漢堡', '柏林']);
    expect(places.中國).toEqual(['深圳']);
  });
  it('shows the headline places while the marker is there', () => {
    const shown = year.captions.filter((caption) => !caption.moving).map((caption) => caption.text);
    expect(shown).toEqual(expect.arrayContaining(['台北', '香港', '深圳', '綠島', '小琉球', '漢堡', '柏林', '東京', '京都']));
  });
  it('only limits the recap to the chosen month', () => {
    expect(month.countries.map((country) => country.name)).toEqual(['台灣', '香港', '中國']);
    // The month ends on arriving home, which the film shows, so the list must have it too.
    expect(month.countries[0].places).toContain('台北');
  });
  it('does not let commuting crowd out the trip', () => {
    expect(commute.countries[0].places).toEqual(['台北', '新北', '綠島']);
    expect(commute.captions.some((caption) => caption.text === '綠島')).toBe(true);
  });
  it('accepts a single stationary point', () => {
    const still = buildJourney([demo[0]], find);
    expect(still.countries[0].places).toEqual(['台北']);
    expect(Number.isFinite(buildCamera(still, 1)(15).span)).toBe(true);
  });
  it.each([['year', year], ['month', month], ['commuter', commute]])('covers the film with captions without gaps (%s)', (_name, journey) => {
    expect(journey.captions[0].from).toBe(0);
    expect(journey.captions.at(-1)!.to).toBe(FINALE_START);
    journey.captions.slice(1).forEach((caption, i) => {
      expect(caption.from).toBeCloseTo(journey.captions[i].to, 5);
      expect(caption.to - caption.from).toBeGreaterThan(0.25);
    });
  });
});

describe('motion', () => {
  const cases = [year, month, commute].flatMap((journey) => [9 / 16, 1, 16 / 9].map((aspect) => ({ journey, aspect })));
  it('only ever moves forward, and finishes the route before the recap', () => {
    for (const journey of [year, month, commute]) {
      let previous = -1;
      for (let t = 0; t <= VIDEO_SECONDS; t += 1 / 60) {
        const at = distanceAt(journey, t);
        expect(at).toBeGreaterThanOrEqual(previous - 1e-15);
        previous = at;
      }
      expect(previous).toBeCloseTo(journey.length.at(-1)!, 12);
    }
  });
  it('keeps the marker in frame at every moment', () => {
    for (const { journey, aspect } of cases) {
      const camera = buildCamera(journey, aspect);
      for (let t = INTRO_SECONDS; t <= FINALE_START; t += 1 / 30) {
        const pose = camera(t);
        const p = pointAt(journey, distanceAt(journey, t));
        expect(Math.abs(p.x - pose.x) / (pose.span * Math.max(1, aspect))).toBeLessThan(0.4);
        const y = (p.y - pose.y) / (pose.span * Math.max(1, 1 / aspect));
        expect(y).toBeGreaterThan(-0.38);
        expect(y).toBeLessThan(0.23);
      }
    }
  });
  it('never jolts the camera between frames', () => {
    for (const { journey, aspect } of cases) {
      const camera = buildCamera(journey, aspect);
      for (let t = 1 / 30; t < VIDEO_SECONDS - 1 / 30; t += 1 / 30) {
        const [a, b, c] = [camera(t - 1 / 30), camera(t), camera(t + 1 / 30)];
        // Speed as the viewer sees it, in shares of the frame, so a steady zoom counts as steady.
        const speed = (from: typeof a, to: typeof a, axis: 'x' | 'y') => (to[axis] - from[axis]) / Math.sqrt(from.span * to.span);
        expect(Math.abs(speed(b, c, 'x') - speed(a, b, 'x'))).toBeLessThan(0.0035);
        expect(Math.abs(speed(b, c, 'y') - speed(a, b, 'y'))).toBeLessThan(0.0035);
        expect(Math.abs(Math.log(a.span) - 2 * Math.log(b.span) + Math.log(c.span))).toBeLessThan(0.012);
      }
    }
  });
  it('is close enough to recognise an island while its name is up', () => {
    const camera = buildCamera(year, 9 / 16);
    for (const name of ['綠島', '小琉球']) {
      const caption = year.captions.find((entry) => entry.text === name && !entry.moving)!;
      const widths = [0.2, 0.5, 0.8].map((f) => camera(caption.from + (caption.to - caption.from) * f).span * 40075);
      expect(Math.min(...widths)).toBeLessThan(800);
    }
  });
});

describe('resolvePeriod', () => {
  it('turns each kind of recap into exact dates', () => {
    expect(resolvePeriod('year', '2026')).toMatchObject({ start: '2026-01-01', end: '2026-12-31', title: '2026 年度回顧' });
    expect(resolvePeriod('month', '2024-02')).toMatchObject({ start: '2024-02-01', end: '2024-02-29' });
    expect(resolvePeriod('range', '2026-05-01', '2026-05-06')).toMatchObject({ start: '2026-05-01', end: '2026-05-06' });
    expect(resolvePeriod('range', '2026-05-06', '2026-05-01')).toBeNull();
  });
});
