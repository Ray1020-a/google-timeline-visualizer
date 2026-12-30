import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseTimelineJson, selectDateRange } from '../timeline';
import type { GeoPoint } from '../types';
import { buildCamera, buildJourney, chronological, distanceAt, INTRO_SECONDS, pointAt, steady, VIDEO_LENGTHS } from './journey';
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

type Stop = readonly [name: string, latitude: number, longitude: number, hours: number];
const ROAD: Stop[] = [['基隆', 25.1283, 121.7419, 3], ['新竹', 24.8039, 120.9647, 1], ['台中', 24.1477, 120.6736, 3], ['嘉義', 23.4801, 120.4491, 0.5], ['台南', 22.9908, 120.2133, 4], ['高雄', 22.6273, 120.3014, 5]];
/** Drives through the stops with a fix every few minutes, strolling about at each instead of standing still. */
function drive(points: GeoPoint[], start: number, stops: Stop[]): void {
  let clock = start;
  const add = (latitude: number, longitude: number) => points.push({ instant: new Date(clock), latitude, longitude });
  stops.forEach(([, latitude, longitude, hours], i) => {
    if (i > 0) {
      const [, a, b] = stops[i - 1];
      for (let s = 1; s < 12; s += 1) { clock += 6 * 60_000; add(a + ((latitude - a) * s) / 12, b + ((longitude - b) * s) / 12); }
      clock += 6 * 60_000;
    }
    for (let m = 0; m <= hours * 60; m += 10) { add(latitude + 0.006 * Math.sin(m), longitude + 0.006 * Math.cos(m)); clock += 10 * 60_000; }
  });
}
const named = (journey: typeof year) => journey.captions.filter((caption) => !caption.moving).map((caption) => caption.text);
/** The places where the marker really comes to rest, in order. */
const rests = (journey: typeof year) => journey.knots.flatMap((knot, i) => {
  if (i === 0 || knot.at !== journey.knots[i - 1].at || knot.time - journey.knots[i - 1].time < 0.2) return [];
  const p = pointAt(journey, knot.at);
  const latitude = (Math.atan(Math.sinh(Math.PI * (1 - 2 * p.y))) * 180) / Math.PI;
  return [index.find(latitude, (((p.x * 360) % 360) + 360) % 360 - 180)?.name ?? '?'];
});

describe('stops along a trip', () => {
  const order = ROAD.map(([name]) => name);
  it('stops at every place of a one-day road trip', () => {
    const points: GeoPoint[] = [];
    drive(points, Date.UTC(2026, 6, 1), ROAD);
    const journey = buildJourney(points, find);
    expect(rests(journey)).toEqual(order.slice(1));
    expect(named(journey)).toEqual(expect.arrayContaining(order));
  });
  it('still does when the trip hides in a year of commuting', () => {
    const points = commuter().filter((p) => p.instant < new Date(Date.UTC(2026, 5, 30)));
    drive(points, Date.UTC(2026, 6, 1), ROAD);
    points.push(...commuter().filter((p) => p.instant > new Date(Date.UTC(2026, 6, 4))));
    expect(rests(buildJourney(points, find)).join(' ')).toContain(order.join(' '));
  });
  it('does not skip the middle when those places were already visited', () => {
    const points: GeoPoint[] = [];
    // Each middle stop has been seen on an earlier outing, so none of them is new on the way south.
    ROAD.slice(1, 5).forEach((stop, i) => drive(points, Date.UTC(2026, 0, 5 + i * 7), [ROAD[0], stop, ROAD[0]]));
    points.push(...commuter().filter((p) => p.instant > new Date(Date.UTC(2026, 1, 10)) && p.instant < new Date(Date.UTC(2026, 5, 1))));
    drive(points, Date.UTC(2026, 6, 1), ROAD);
    expect(rests(buildJourney(points, find)).join(' ')).toContain(order.join(' '));
  });
  it('stops in every city abroad that left only a single fix', () => {
    const cities: [string, number, number][] = [['曼谷', 13.7563, 100.5018], ['新加坡', 1.3521, 103.8198], ['巴黎', 48.8566, 2.3522], ['阿姆斯特丹', 52.3676, 4.9041], ['漢堡', 53.5511, 9.9937], ['布拉格', 50.0755, 14.4378], ['維也納', 48.2082, 16.3738]];
    const points = commuter();
    const kept = points.filter((p) => p.instant < new Date(Date.UTC(2026, 8, 1)) || p.instant > new Date(Date.UTC(2026, 8, 12)));
    cities.forEach(([, latitude, longitude], i) => kept.push({ instant: new Date(Date.UTC(2026, 8, 2 + i, 6)), latitude, longitude }));
    kept.sort((a, b) => a.instant.getTime() - b.instant.getTime());
    const journey = buildJourney(kept, find);
    const names = cities.map(([name]) => name);
    expect(rests(journey).join(' ')).toContain(names.join(' '));
    expect(named(journey)).toEqual(expect.arrayContaining(names));
    expect(journey.countries.flatMap((country) => country.places)).toEqual(expect.arrayContaining(names));
  });
  it.each([20, 40, 46, 60])('keeps naming places when a period holds %i cities abroad', (count) => {
    const cities = (read('places.json').cities as [string, number, number, number, string][]).filter((city) => city[4] !== 'TW').sort((x, y) => y[3] - x[3]);
    const points = Array.from({ length: count }, (_, i) => ({ instant: new Date(Date.UTC(2026, 0, 1 + i * 5)), latitude: cities[i * 3][1], longitude: cities[i * 3][2] }));
    const journey = buildJourney(points, find);
    const listed = journey.countries.flatMap((country) => country.places);
    const shown = new Set(named(journey));
    // Thirty seconds hold about 45 stops. Past that the least important are passed, never all of them.
    expect(listed.filter((name) => shown.has(name)).length).toBeGreaterThanOrEqual(Math.min(listed.length, 40));
  });
  it('does not call a city crossed at speed a stop', () => {
    const points: GeoPoint[] = [];
    drive(points, Date.UTC(2026, 6, 1), [ROAD[0], ROAD[5]]);
    expect(rests(buildJourney(points, find))).toEqual(['高雄']);
  });
  it('stops at everything the closing list names', () => {
    for (const journey of [year, month, commute]) {
      const shown = new Set(named(journey));
      expect(journey.countries.flatMap((country) => country.places).filter((name) => !shown.has(name))).toEqual([]);
    }
  });
});

describe('recorded visits', () => {
  type Call = [name: string, latitude: number, longitude: number, hours: number];
  const HOME: Call = ['台北', 25.0143, 121.55, 10];
  const TAOYUAN: Call = ['桃園', 24.9937, 121.301, 4];
  const EDGE = [24.67, 121.38] as const;
  const iso = (time: number) => new Date(time).toISOString();
  const spot = (latitude: number, longitude: number) => `${latitude.toFixed(6)}°, ${longitude.toFixed(6)}°`;
  /** What a phone exports: visits, moves, and path fixes laid over both. `stray` adds fixes in the hills. */
  function exported(calls: Call[], stray: boolean, start = Date.UTC(2026, 2, 1)): GeoPoint[] {
    const segments: unknown[] = [];
    let clock = start;
    calls.forEach(([, latitude, longitude, hours], i) => {
      const end = clock + hours * 3_600_000;
      segments.push({ startTime: iso(clock), endTime: iso(end), visit: { topCandidate: { placeLocation: { latLng: spot(latitude, longitude) } } } });
      const path = [];
      if (stray) path.push({ time: iso(clock + 30 * 60_000), point: spot(...EDGE) }, { time: iso(clock + 65 * 60_000), point: spot(EDGE[0] + 0.001, EDGE[1]) });
      clock = end;
      const next = calls[i + 1];
      if (next) {
        const [, a, b] = next;
        for (let s = 1; s < 10; s += 1) path.push({ time: iso(clock + s * 6 * 60_000), point: spot(latitude + ((a - latitude) * s) / 10, longitude + ((b - longitude) * s) / 10) });
        // A tower in the hills answers for a minute on the way.
        if (stray) path.push({ time: iso(clock + 33 * 60_000), point: spot(...EDGE) });
        path.sort((x, y) => x.time.localeCompare(y.time));
        clock += 3_600_000;
      }
      if (path.length) segments.push({ startTime: path[0].time, endTime: path.at(-1)!.time, timelinePath: path });
    });
    return parseTimelineJson({ semanticSegments: segments });
  }
  const resting = (journey: typeof year) => journey.knots.flatMap((knot, i) => {
    if (i === 0 || knot.at !== journey.knots[i - 1].at) return [];
    const p = pointAt(journey, knot.at);
    return [{ latitude: (Math.atan(Math.sinh(Math.PI * (1 - 2 * p.y))) * 180) / Math.PI, longitude: p.x * 360 - 180 }];
  });
  const near = (p: { latitude: number; longitude: number }, latitude: number, longitude: number) => Math.hypot(p.latitude - latitude, p.longitude - longitude) < 0.02;

  it.each([false, true])('rests in the town itself, never in the hills at its edge (stray fixes: %s)', (stray) => {
    const journey = buildJourney(exported([HOME, TAOYUAN, HOME, TAOYUAN, HOME], stray), find);
    const at = resting(journey);
    expect(at).toHaveLength(4);
    for (const p of at) expect(near(p, HOME[1], HOME[2]) || near(p, TAOYUAN[1], TAOYUAN[2])).toBe(true);
    // The line does not even pass there.
    for (const p of journey.path) expect((Math.atan(Math.sinh(Math.PI * (1 - 2 * p.y))) * 180) / Math.PI).toBeGreaterThan(24.95);
  });
  it('still rests at the long visit when a county was first touched by a short halt', () => {
    const days: Call[] = [HOME, ['桃園', EDGE[0], EDGE[1], 0.2], HOME];
    for (let i = 0; i < 30; i += 1) days.push(['台北', 25.05 + (i % 3) * 0.02, 121.52, 8], HOME);
    days.push(TAOYUAN, HOME);
    const at = resting(buildJourney(exported(days, false), find));
    expect(at.some((p) => near(p, TAOYUAN[1], TAOYUAN[2]))).toBe(true);
  });
  it('drops a stray fix in the middle of a drive but keeps a fast train', () => {
    const clean = buildJourney(exported([HOME, ROAD[2] as Call, HOME], false), find);
    const drifting = buildJourney(exported([HOME, ROAD[2] as Call, HOME], true), find);
    expect(drifting.distanceKm).toBeCloseTo(clean.distanceKm, 0);
    const train = [0, 1, 2, 3, 4, 5].map((i) => ({ instant: new Date(Date.UTC(2026, 0, 1, 0, i * 10)), latitude: 25 - i * 0.42, longitude: 121.3 - i * 0.2 }));
    expect(steady(train)).toEqual(train);
  });
  it('stops on every outing to the town next door, but not on every commute', () => {
    const work: Call = ['新北', 25.0143, 121.4637, 8];
    const days: Call[] = [];
    for (let i = 0; i < 80; i += 1) days.push(HOME, i % 20 === 10 ? ['桃園', 24.99, 121.36, 2] : work);
    const names = rests(buildJourney(exported(days, false), find));
    expect(names.filter((name) => name === '桃園')).toHaveLength(4);
    expect(names.length).toBeLessThan(40);
  });
  it('does not name a county the line only crosses', () => {
    const journey = buildJourney(exported([HOME, ['新竹', 24.8039, 120.9647, 5]], false), find);
    expect(named(journey)).toEqual(['台北', '新竹']);
  });
  it('ends at the last record, however ordinary that trip was', () => {
    const days: Call[] = [];
    for (let i = 0; i < 60; i += 1) days.push(HOME, ['台北', 25.05 + (i % 3) * 0.02, 121.52, 8]);
    days.splice(40, 0, ...ROAD.map((stop) => [...stop] as Call));
    for (const seconds of [undefined, ...VIDEO_LENGTHS]) {
      const points = exported(days, true);
      const last = resting(buildJourney(points, find, seconds)).at(-1)!;
      expect(near(last, days.at(-1)![1], days.at(-1)![2])).toBe(true);
    }
    const points = commuter();
    points.push({ instant: new Date(Date.UTC(2027, 0, 1, 2)), latitude: 25.06, longitude: 121.6 });
    expect(near(resting(buildJourney(points, find)).at(-1)!, 25.06, 121.6)).toBe(true);
  });
  it('still stops abroad where Google recorded no visit', () => {
    const points = [...exported([HOME, TAOYUAN], true), ...[['曼谷', 13.7563, 100.5018], ['巴黎', 48.8566, 2.3522]].map(([, latitude, longitude], i) => ({ instant: new Date(Date.UTC(2026, 2, 4 + i * 2)), latitude: Number(latitude), longitude: Number(longitude) })), ...exported([HOME], false, Date.UTC(2026, 2, 9))];
    expect(rests(buildJourney(points, find))).toEqual(['桃園', '曼谷', '巴黎', '台北']);
  });
  it('puts a file without time zones in order when its last block is not its last day', () => {
    const points = exported([HOME, TAOYUAN, HOME, ROAD[2] as Call, HOME, ROAD[5] as Call], false).map((point) => ({ ...point, timeZoneMissing: true }));
    const half = Math.floor(points.length / 2);
    expect(rests(buildJourney([...points.slice(half), ...points.slice(0, half)], find)).at(-1)).toBe('高雄');
  });
});

describe('summary', () => {
  const summary = (names: string[]) => {
    const spots: Record<string, [number, number]> = { 台北: [25.0143, 121.55], 桃園: [24.9937, 121.301], 綠島: [22.662, 121.49], 台東: [22.7554, 121.15], 漢堡: [53.5511, 9.9937], 柏林: [52.52, 13.405] };
    return buildJourney(names.flatMap((name, i) => [0, 5].map((hour) => ({ instant: new Date(Date.UTC(2026, 0, 1 + i, hour)), latitude: spots[name][0], longitude: spots[name][1] }))), find).summary;
  };
  it('counts a visit on each arrival, not for each day spent there', () => {
    expect(summary(['台北', '台北', '桃園', '台北', '桃園', '台北'])).toEqual({ counties: 2, abroad: 0, top: [{ name: '台北', country: 'TW', times: 3 }, { name: '桃園', country: 'TW', times: 2 }] });
  });
  it('puts islands in their county and keeps cities abroad apart', () => {
    expect(summary(['台北', '台東', '綠島', '台北', '漢堡', '柏林', '台北'])).toMatchObject({ counties: 2, abroad: 2, top: [{ name: '台北', times: 3 }, { name: '台東', times: 1 }, { times: 1 }] });
    expect(summary(['漢堡', '柏林', '漢堡'])).toMatchObject({ counties: 0, abroad: 2, top: [{ name: '漢堡', times: 2 }, { name: '柏林', times: 1 }] });
  });
});

describe('order', () => {
  const visits = (journey: typeof year) => journey.countries.flatMap((country) => country.places);
  it('closes with places in the order they were reached, not by length of stay', () => {
    const points: GeoPoint[] = [];
    drive(points, Date.UTC(2026, 6, 1), ROAD);
    expect(visits(buildJourney(points, find))).toEqual(ROAD.map(([name]) => name));
  });
  it('follows the clock when the file stores its blocks out of order', () => {
    const points: GeoPoint[] = [];
    drive(points, Date.UTC(2026, 6, 1), ROAD);
    for (const point of points) point.timeZoneMissing = true;
    // Paths first, visits after, as in exports without time zones.
    const shuffled = [...points.filter((_, i) => i % 3 === 0), ...points.filter((_, i) => i % 3 !== 0)];
    expect(rests(buildJourney(shuffled, find))).toEqual(ROAD.slice(1).map(([name]) => name));
  });
  it('keeps the recorded order when local clocks run backwards over a flight', () => {
    const at = (hour: number, latitude: number, longitude: number): GeoPoint => ({ instant: new Date(Date.UTC(2026, 6, 1, hour)), latitude, longitude, timeZoneMissing: true });
    const flight = [at(8, 25.03, 121.56), at(12, 25.08, 121.23), at(9, 34.05, -118.24), at(15, 34.01, -118.49)];
    expect(chronological(flight)).toEqual(flight);
  });
  it('returns to towns already visited, in order', () => {
    const points: GeoPoint[] = [];
    const taichung = ROAD[2]; const tainan = ROAD[4]; const keelung = ROAD[0];
    [taichung, tainan, taichung, tainan, taichung].forEach((stop, i) => drive(points, Date.UTC(2026, 0, 5 + i * 9), [keelung, stop, keelung]));
    expect(rests(buildJourney(points, find)).filter((name) => name !== '基隆')).toEqual(['台中', '台南', '台中', '台南', '台中']);
  });
});

describe('length', () => {
  it('grows with the number of places and never past ninety seconds', () => {
    const points: GeoPoint[] = [];
    drive(points, Date.UTC(2026, 6, 1), ROAD);
    expect(buildJourney(points, find).seconds).toBe(30);
    expect(year.seconds).toBeGreaterThan(30);
    expect(year.seconds).toBeLessThanOrEqual(90);
    expect(commute.seconds).toBe(30);
  });
  it.each(VIDEO_LENGTHS)('fills a film of %i seconds', (seconds) => {
    const journey = buildJourney(demo, find, seconds);
    expect(journey.seconds).toBe(seconds);
    expect(distanceAt(journey, journey.finaleStart)).toBeCloseTo(journey.length.at(-1)!, 12);
    expect(journey.knots.at(-1)!.time).toBeCloseTo(journey.finaleStart, 6);
  });
});

describe('a long film', () => {
  it('gives its extra time to destinations instead of repeated commuting', () => {
    const count = (journey: typeof year) => rests(journey).filter((name) => name === '台北').length;
    expect(count(buildJourney(demo, find, 90))).toBeLessThanOrEqual(count(buildJourney(demo, find, 60)) + 1);
    expect(rests(buildJourney(demo, find, 90)).filter((name) => name !== '台北').length).toBeGreaterThan(count(buildJourney(demo, find, 90)) * 2);
  });
});

describe('buildJourney', () => {
  it('lists every country and place of the demo year, transit excluded', () => {
    const places = Object.fromEntries(year.countries.map((country) => [country.name, country.places]));
    expect(Object.keys(places)).toEqual(['台灣', '香港', '中共國', '德國', '日本']);
    expect(places.台灣).toEqual(expect.arrayContaining(['台北', '新北', '綠島', '小琉球', '台南', '花蓮']));
    expect(places.德國).toEqual(['漢堡', '柏林']);
    expect(places.中共國).toEqual(['深圳']);
  });
  it('shows the headline places while the marker is there', () => {
    const shown = year.captions.filter((caption) => !caption.moving).map((caption) => caption.text);
    expect(shown).toEqual(expect.arrayContaining(['台北', '香港', '深圳', '綠島', '小琉球', '漢堡', '柏林', '東京', '京都']));
  });
  it('only limits the recap to the chosen month', () => {
    expect(month.countries.map((country) => country.name)).toEqual(['台灣', '香港', '中共國']);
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
    expect(journey.captions.at(-1)!.to).toBe(journey.finaleStart);
    journey.captions.slice(1).forEach((caption, i) => {
      expect(caption.from).toBeCloseTo(journey.captions[i].to, 5);
      expect(caption.to - caption.from).toBeGreaterThan(0.25);
    });
  });
});

describe('motion', () => {
  const road: GeoPoint[] = [];
  drive(road, Date.UTC(2026, 6, 1), ROAD);
  const tour = [[25.033, 121.5654], [13.7563, 100.5018], [48.8566, 2.3522], [53.5511, 9.9937], [40.7128, -74.006], [35.6762, 139.6503], [25.033, 121.5654]]
    .map(([latitude, longitude], i) => ({ instant: new Date(Date.UTC(2026, 8, 1 + i * 2)), latitude, longitude }));
  const cases = [year, month, commute, buildJourney(demo, find, 30), buildJourney(road, find), buildJourney(tour, find), buildJourney(tour, find, 90)].flatMap((journey) => [9 / 16, 1, 16 / 9].map((aspect) => ({ journey, aspect })));
  it('only ever moves forward, and finishes the route before the recap', () => {
    for (const journey of [year, month, commute]) {
      let previous = -1;
      for (let t = 0; t <= journey.seconds; t += 1 / 60) {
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
      for (let t = INTRO_SECONDS; t <= journey.finaleStart; t += 1 / 30) {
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
      for (let t = 1 / 30; t < journey.seconds - 1 / 30; t += 1 / 30) {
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


