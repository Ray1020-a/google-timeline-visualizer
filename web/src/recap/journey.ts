import { cumulativeDistances, haversineKm, project, unwrapWorldPoints } from '../geo';
import type { GeoPoint, WorldPoint } from '../types';
import { countryName, countyOf } from './places';
import type { Place } from './places';

/** Title card, statistics, travelling, then the places recap. The soundtracks move off as the title gives way. */
export const VIDEO_LENGTHS = [30, 45, 60, 75, 90] as const;
export type VideoLength = (typeof VIDEO_LENGTHS)[number];
export const TITLE_SECONDS = 2.5;
/** The title card and the statistics after it. The marker sets off here. */
export const INTRO_SECONDS = 6;
const FINALE_SECONDS = 7;
const RECAP_SECONDS = 5.4;
const travelSeconds = (seconds: number): number => seconds - FINALE_SECONDS - INTRO_SECONDS;

const MINUTE = 60_000;
const FEWEST_LEGS = 12;
/** Without a recorded visit, a stop must be this far from every visit, or this long. */
const UNRECORDED_KM = 60;
const UNRECORDED_MINUTES = 40;
/** A neighbouring town reached in fewer of the moves than this is an outing, not a commute. */
const RARE_SHARE = 0.08;
/** At most this many stray fixes in a row, reached faster than any road or a slow train allows. */
const STRAY_FIXES = 3;
const ROAD_KMH = 160;
/** Up to this many moves everything is shown. Beyond it, only real destinations may add more. */
const EASY_LEGS = 18;
const FASTEST_LEG_SECONDS = 0.45;
/** What an automatic length aims for: time to arrive, read the name and look around. */
const GOOD_LEG_SECONDS = 1.3;
const MIN_LEG_SECONDS = 1.05;
/** Being somewhere: at least this long without leaving a circle this big, walking about included. */
const STAY_MINUTES = 20;
const STAY_KM = 1.5;
/** Two identical fixes this far apart are a recorded visit, even a short one. */
const VISIT_MINUTES = 5;
/** With few fixes, time that travelling cannot account for was spent at the stop. */
const UNEXPLAINED_HOURS = 0.75;
const LONG_HOP_KM = 300;
/** A second spot this far from every earlier one is worth a stop even under the same name. */
const NEW_SPOT_KM = 10;

export interface PlaceVisit extends Place { stayMinutes: number; firstDate: string }
export interface CountryRecap { code: string; name: string; places: string[] }
/** Taiwan counts by county, islands included in theirs. Elsewhere a city counts as one. */
export interface Summary { counties: number; abroad: number; /** Most visited first, three at most. */ top: { name: string; country: string; times: number }[] }
export interface Caption { from: number; to: number; text: string; country: string; moving: boolean }
export interface CameraPose { x: number; y: number; /** World width covered by the frame's short edge. */ span: number }

export interface Journey {
  seconds: VideoLength;
  /** When the camera starts to pull back, and when the places list opens. */
  finaleStart: number;
  recapAt: number;
  /** The travelled line in unwrapped world coordinates, with matching cumulative length. */
  path: WorldPoint[];
  length: number[];
  /** Every recorded move, including those too small to animate. */
  background: { points: WorldPoint[]; time: number }[];
  knots: { time: number; at: number; stop: boolean }[];
  slopes: number[];
  captions: Caption[];
  dates: { time: number; date: string }[];
  countries: CountryRecap[];
  summary: Summary;
  stops: { x: number; y: number; name: string; time: number }[];
  distanceKm: number;
  dayCount: number;
  bounds: { x: number; y: number; width: number; height: number };
}

interface Leg { from: number; to: number; km: number; weight: number; stayAfter: number }
type Finder = (latitude: number, longitude: number) => Place | null;

const dateKey = (point: GeoPoint): string => {
  if (point.recordedDate) return point.recordedDate;
  const d = point.instant;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

interface Stay { /** The point where the most time was spent. */ at: number; minutes: number; /** Fixes that agree on it. */ fixes: number }

/** Hours between two neighbouring fixes that the trip itself does not explain. */
function unexplainedHours(a: GeoPoint, b: GeoPoint): number {
  const km = haversineKm(a, b);
  const travel = km > LONG_HOP_KM ? 1.5 + km / 750 : km / 70;
  return (b.instant.getTime() - a.instant.getTime()) / (60 * MINUTE) - travel;
}

/** Abroad a phone may leave a single fix per city. Returns the minutes spent there, or 0 when just passing. */
function sparseStay(points: GeoPoint[], from: number, to: number): number {
  for (let k = from; k < to; k += 1) {
    const [a, b] = [points[k], points[k + 1]];
    const minutes = (b.instant.getTime() - a.instant.getTime()) / MINUTE;
    if (minutes >= VISIT_MINUTES && a.latitude === b.latitude && a.longitude === b.longitude) return minutes;
  }
  if (to + 1 >= points.length) return 0;
  const after = unexplainedHours(points[to], points[to + 1]);
  if (after >= UNEXPLAINED_HOURS) return after * 60;
  if (from === 0 || haversineKm(points[from - 1], points[from]) < LONG_HOP_KM) return 0;
  // Landed after a flight. A fix taken in mid-air is still moving at the next one.
  const before = unexplainedHours(points[from - 1], points[from]);
  const hours = (points[to + 1].instant.getTime() - points[to].instant.getTime()) / (60 * MINUTE);
  return before >= UNEXPLAINED_HOURS && haversineKm(points[to], points[to + 1]) < 200 * hours ? before * 60 : 0;
}

function stayRadius(points: GeoPoint[]): number {
  let south = 90; let north = -90; let west = 180; let east = -180;
  for (const p of points) {
    south = Math.min(south, p.latitude); north = Math.max(north, p.latitude);
    west = Math.min(west, p.longitude); east = Math.max(east, p.longitude);
  }
  // Someone who never left the neighbourhood still deserves a film, so the circle shrinks with it.
  return Math.max(0.1, Math.min(STAY_KM, Math.max((north - south) * 111, (east - west) * 100) / 20));
}

/** Places the fixes alone suggest, for exports or stretches of time without recorded visits. */
function restingStays(points: GeoPoint[]): Stay[] {
  const radius = stayRadius(points);
  const stays: Stay[] = [];
  let i = 0;
  while (i < points.length) {
    let end = i;
    while (end + 1 < points.length && haversineKm(points[i], points[end + 1]) < radius) end += 1;
    let minutes = (points[end].instant.getTime() - points[i].instant.getTime()) / MINUTE;
    if (minutes < STAY_MINUTES) minutes = sparseStay(points, i, end);
    if (minutes === 0) { i += 1; continue; }
    let at = i;
    let longest = -1;
    for (let k = i; k < end; k += 1) {
      const rest = points[k + 1].instant.getTime() - points[k].instant.getTime();
      if (rest > longest) { longest = rest; at = k; }
    }
    const previous = stays.at(-1);
    // One stray fix must not turn a night at home into two visits.
    let strayed = 0;
    if (previous && haversineKm(points[previous.at], points[at]) < radius) {
      for (let k = previous.at; k <= at; k += 1) strayed = Math.max(strayed, haversineKm(points[previous.at], points[k]));
      if (strayed < radius * 2) { previous.minutes += minutes; i = end + 1; continue; }
    }
    stays.push({ at, minutes, fixes: end - i + 1 });
    i = end + 1;
  }
  return stays;
}

/** Every place the traveller spent time in, in order. The film stops at these and the closing list names them. */
export function findStays(points: GeoPoint[]): Stay[] {
  const guessed = restingStays(points);
  const recorded = points.flatMap((point, at) => (point.visitMinutes === undefined ? [] : [{ at, minutes: Math.max(VISIT_MINUTES, point.visitMinutes), fixes: 1 }]));
  if (recorded.length === 0) return guessed;
  // The export says where its owner was. Fixes only add places far from any visit, such as a city abroad
  // that Google never recognised, or a long rest that several fixes agree on.
  const radius = stayRadius(points);
  const added = guessed.filter((stay) => {
    const nearest = recorded.reduce((least, visit) => Math.min(least, haversineKm(points[visit.at], points[stay.at])), Infinity);
    return nearest > UNRECORDED_KM || (nearest > radius && stay.fixes >= 3 && stay.minutes >= UNRECORDED_MINUTES);
  });
  const stays: Stay[] = [];
  for (const stay of [...recorded, ...added].sort((a, b) => a.at - b.at)) {
    const previous = stays.at(-1);
    let strayed = 0;
    if (previous) for (let k = previous.at; k <= stay.at; k += 1) strayed = Math.max(strayed, haversineKm(points[previous.at], points[k]));
    // The shop next door is the same stop.
    if (previous && strayed < radius) {
      if (stay.minutes > previous.minutes) previous.at = stay.at;
      previous.minutes += stay.minutes;
    } else stays.push({ ...stay });
  }
  return stays;
}

/**
 * Takes out fixes that cannot be true: those that wander off while the export says its owner was at a
 * visit, and short detours at a speed no road allows. Fast trains are safe: they do not double back.
 */
export function steady(points: GeoPoint[]): GeoPoint[] {
  let until = -Infinity;
  const still = points.filter((point) => {
    const time = point.instant.getTime();
    if (point.visitMinutes === undefined) return time >= until;
    until = Math.max(until, time + point.visitMinutes * MINUTE);
    return true;
  });
  const kept: GeoPoint[] = [];
  const speed = (a: GeoPoint, b: GeoPoint): number => haversineKm(a, b) / Math.max(1 / 3600, (b.instant.getTime() - a.instant.getTime()) / (60 * MINUTE));
  /** The detour saved per fix by leaving out from..to, or 0 when the detour could be real. */
  const saving = (before: GeoPoint, from: number, to: number): number => {
    const [first, last, after] = [still[from], still[to], still[to + 1]];
    const out = haversineKm(before, first);
    const back = haversineKm(last, after);
    const direct = haversineKm(before, after);
    if (Math.min(out, back) <= 2 || Math.max(out, back) >= LONG_HOP_KM || out + back <= direct * 1.8) return 0;
    return Math.max(speed(before, first), speed(last, after)) > ROAD_KMH ? (out + back - direct) / (to - from + 1) : 0;
  };
  const bestRun = (before: GeoPoint, from: number): { end: number; saved: number } => {
    let best = { end: -1, saved: 0 };
    for (let k = from; k < Math.min(from + STRAY_FIXES, still.length - 1) && still[k].visitMinutes === undefined; k += 1) {
      const saved = saving(before, from, k);
      if (saved > best.saved) best = { end: k, saved };
    }
    return best;
  };
  for (let i = 0; i < still.length; i += 1) {
    const before = kept.at(-1);
    const run = before ? bestRun(before, i) : { end: -1, saved: 0 };
    // The fixes just before a stray one also look like a detour. Leave out the ones that explain it best.
    let later = 0;
    for (let k = i + 1; run.end >= 0 && k <= i + STRAY_FIXES && k < still.length; k += 1) later = Math.max(later, bestRun(still[k - 1], k).saved);
    if (run.end >= 0 && run.saved >= later) i = run.end; else kept.push(still[i]);
  }
  return kept;
}

/** Places where the traveller stayed, or where the period began or ended, in the order first reached. */
export function visitedPlaces(points: GeoPoint[], stays: Stay[], find: Finder): PlaceVisit[] {
  const visits = new Map<string, PlaceVisit>();
  const credit = (place: Place, minutes: number, point: GeoPoint): void => {
    const key = `${place.country}/${place.name}`;
    const visit = visits.get(key);
    if (visit) visit.stayMinutes += minutes;
    else visits.set(key, { ...place, stayMinutes: minutes, firstDate: dateKey(point) });
  };
  // A period often closes on the way in the door, before any time at home has been recorded.
  const ends = new Set<string>();
  const creditEnd = (point: GeoPoint): void => {
    const place = find(point.latitude, point.longitude);
    if (place) { credit(place, 0, point); ends.add(`${place.country}/${place.name}`); }
  };
  creditEnd(points[0]);
  const stayedIn = new Map<string, number>();
  const stayAt = new Map(stays.map((stay) => [stay.at, stay.minutes]));
  /** A single fix has no neighbour to measure time against, so the stay itself puts it on the list. */
  const creditStay = (i: number): void => {
    const minutes = stayAt.get(i);
    const place = minutes === undefined ? null : find(points[i].latitude, points[i].longitude);
    if (!place) return;
    const key = `${place.country}/${place.name}`;
    credit(place, 0, points[i]);
    stayedIn.set(key, (stayedIn.get(key) ?? 0) + minutes!);
  };
  creditStay(0);
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    creditStay(i);
    const minutes = (b.instant.getTime() - a.instant.getTime()) / 60_000;
    if (minutes <= 0) continue;
    const from = find(a.latitude, a.longitude);
    const to = find(b.latitude, b.longitude);
    if (!from || !to || from.name !== to.name || from.country !== to.country) continue;
    // Slow movement counts as being there. Riding a train through does not.
    if (haversineKm(a, b) / (minutes / 60) < 12) credit(from, Math.min(minutes, 24 * 60), a);
  }
  creditEnd(points.at(-1)!);
  for (const [key, minutes] of stayedIn) visits.get(key)!.stayMinutes = Math.max(visits.get(key)!.stayMinutes, minutes);
  const all = [...visits.values()];
  // Passing through earlier does not count as the first visit. The stay does.
  const reached = [...stayedIn.keys()];
  const first = `${find(points[0].latitude, points[0].longitude)?.country}/${find(points[0].latitude, points[0].longitude)?.name}`;
  const order = (visit: PlaceVisit): number => {
    const key = `${visit.country}/${visit.name}`;
    const at = reached.indexOf(key);
    return key === first ? -1 : at < 0 ? reached.length : at;
  };
  all.sort((a, b) => order(a) - order(b));
  const stayed = all.filter((visit) => {
    const key = `${visit.country}/${visit.name}`;
    return stayedIn.has(key) || ends.has(key);
  });
  if (stayed.length > 0) return stayed;
  if (all.length > 0) return all;
  const fallback = points.map((p) => find(p.latitude, p.longitude)).find((place) => place !== null);
  return fallback ? [{ ...fallback, stayMinutes: 0, firstDate: dateKey(points[0]) }] : [];
}

function groupCountries(visits: PlaceVisit[]): CountryRecap[] {
  const groups = new Map<string, PlaceVisit[]>();
  for (const visit of visits) groups.set(visit.country, [...(groups.get(visit.country) ?? []), visit]);
  return [...groups].map(([code, list]) => ({
    code,
    name: countryName(code),
    places: list.map((visit) => visit.name),
  }));
}

/** How many places the period holds, and how often each was gone to. Staying on, or moving about inside one, is a single visit. */
function summarise(points: GeoPoint[], stays: Stay[], visits: PlaceVisit[], find: Finder): Summary {
  const seen = new Map<string, { name: string; country: string; times: number; minutes: number }>();
  for (const visit of visits) {
    const name = countyOf(visit);
    const key = `${visit.country}/${name}`;
    const entry = seen.get(key);
    if (entry) entry.minutes += visit.stayMinutes; else seen.set(key, { name, country: visit.country, times: 0, minutes: visit.stayMinutes });
  }
  let previous = '';
  for (const at of [0, ...stays.map((stay) => stay.at), points.length - 1]) {
    const place = find(points[at].latitude, points[at].longitude);
    if (!place) continue;
    const key = `${place.country}/${countyOf(place)}`;
    if (key !== previous && seen.has(key)) seen.get(key)!.times += 1;
    previous = key;
  }
  const all = [...seen.values()];
  const counties = all.filter((entry) => entry.country === 'TW').length;
  const top = all.sort((a, b) => b.times - a.times || b.minutes - a.minutes).slice(0, 3)
    .map(({ name, country, times }) => ({ name, country, times: Math.max(1, times) }));
  return { counties, abroad: all.length - counties, top };
}

/** One move from each stay to the next, plus whatever came before the first and after the last. */
function splitLegs(points: GeoPoint[], distances: number[], stays: Stay[]): Leg[] {
  const marks = [{ at: 0, minutes: 0 }, ...stays.filter((stay) => stay.at > 0).map(({ at, minutes }) => ({ at, minutes }))];
  // A last stroll around the final stop is not another trip, but the line still ends at the last record.
  const lastStay = marks.length > 1 ? marks.at(-1)! : null;
  if (!lastStay || haversineKm(points[lastStay.at], points.at(-1)!) >= stayRadius(points)) marks.push({ at: points.length - 1, minutes: 0 });
  else lastStay.at = points.length - 1;
  return marks.slice(1)
    .map((mark, i) => ({ from: marks[i].at, to: mark.at, km: distances[mark.at] - distances[marks[i].at], weight: 0, stayAfter: mark.minutes }))
    .filter((leg) => leg.km > 0.05);
}

/** New ground earns screen time. The hundredth identical commute earns almost none. */
function weighLegs(legs: Leg[], points: GeoPoint[]): void {
  const seen = new Set<string>();
  for (const leg of legs) {
    const reach = haversineKm(points[leg.from], points[leg.to]);
    const cellKm = Math.max(1.5, reach / 25);
    let fresh = 0;
    let total = 0;
    for (let i = leg.from + 1; i <= leg.to; i += 1) {
      const km = haversineKm(points[i - 1], points[i]);
      if (km === 0) continue;
      const steps = Math.min(40, Math.max(1, Math.ceil(km / cellKm)));
      for (let s = 1; s <= steps; s += 1) {
        const f = s / steps;
        const latitude = points[i - 1].latitude + (points[i].latitude - points[i - 1].latitude) * f;
        const longitude = points[i - 1].longitude + (points[i].longitude - points[i - 1].longitude) * f;
        const key = `${Math.round((latitude * 111) / 2)},${Math.round((longitude * 100) / 2)}`;
        total += 1;
        if (!seen.has(key)) { seen.add(key); fresh += 1; }
      }
    }
    leg.weight = Math.log2(1 + leg.km) * (0.06 + 0.94 * (total ? fresh / total : 0));
  }
}

function chooseLegs(points: GeoPoint[], distances: number[], stays: Stay[], find: Finder, seconds: VideoLength | null): Leg[] {
  // An automatic length may grow to the longest film, but only for destinations, not for commuting.
  const mostLegs = Math.floor(travelSeconds(seconds ?? 90) / (seconds ? FASTEST_LEG_SECONDS : 0.715));
  const legs = splitLegs(points, distances, stays);
  weighLegs(legs, points);
  const apart = (a: number, b: number): number => haversineKm(points[a], points[b]);
  // The first arrival somewhere new is what people want to see again.
  const names = new Set<string>();
  const nameOf = (at: number): string => { const place = find(points[at].latitude, points[at].longitude); return place ? place.country + place.name : ''; };
  names.add(nameOf(0));
  const timeIn = new Map<string, number>();
  let base = 0;
  let longest = -1;
  for (const stay of stays) {
    const key = nameOf(stay.at);
    for (const name of [key, key.slice(0, 2)]) timeIn.set(name, (timeIn.get(name) ?? 0) + stay.minutes);
    if (timeIn.get(key)! > longest) { longest = timeIn.get(key)!; base = stay.at; }
  }
  const home = [...timeIn].filter(([name]) => name.length === 2).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  // Every city reached abroad is kept, on a second visit too.
  const abroad = new Set<Leg>();
  /** Another visit to a town well away from home, or to a nearby one seldom visited. Leaving these out makes the order look wrong. */
  const outing = new Set<Leg>();
  const spots = [0];
  const newPlace = new Set<Leg>();
  const newSpot = new Set<Leg>();
  // A short halt at the edge of a county is not the arrival people remember.
  const longestIn = new Map<string, number>();
  const arrivals = new Map<string, number>();
  for (const leg of legs) if (nameOf(leg.to) !== nameOf(leg.from)) arrivals.set(nameOf(leg.to), (arrivals.get(nameOf(leg.to)) ?? 0) + 1);
  for (const leg of legs) longestIn.set(nameOf(leg.to), Math.max(longestIn.get(nameOf(leg.to)) ?? 0, leg.stayAfter));
  for (const leg of legs) {
    const key = nameOf(leg.to);
    if (key && key.slice(0, 2) !== home && key !== nameOf(leg.from)) { abroad.add(leg); leg.weight += 2; }
    else if (key && key !== nameOf(leg.from) && key !== nameOf(base) && (apart(base, leg.to) > 25 || (apart(base, leg.to) > 3 && arrivals.get(key)! <= legs.length * RARE_SHARE))) { outing.add(leg); leg.weight += 1; }
    if (key && !names.has(key) && leg.stayAfter >= Math.min(60, longestIn.get(key)! / 4)) { names.add(key); newPlace.add(leg); leg.weight += 4; }
    if (spots.every((spot) => apart(spot, leg.to) > NEW_SPOT_KM)) {
      spots.push(leg.to);
      if (!newPlace.has(leg)) { newSpot.add(leg); leg.weight += 2; }
    }
  }
  if (legs.length <= EASY_LEGS) return legs;
  const wanted = new Set([...newPlace, ...abroad, ...outing, ...newSpot]).size + 2;
  const most = Math.min(mostLegs, Math.max(FEWEST_LEGS, wanted));
  // New places come first and, if even those do not fit, the ones stayed in longest.
  const rank = (leg: Leg): number => (newPlace.has(leg) ? (abroad.has(leg) ? 2e9 : 1e9) + leg.stayAfter : abroad.has(leg) ? 5e8 + leg.stayAfter : outing.has(leg) ? 1e8 + leg.stayAfter : newSpot.has(leg) ? 1e6 + leg.weight : leg.weight);
  const chosen = new Set([...legs].sort((a, b) => rank(b) - rank(a)).slice(0, most));
  // The film ends where the record ends.
  chosen.add(legs.at(-1)!);

  // Never cut straight from one city to another. Put back the trip that joins them, stops included.
  const result: Leg[] = [];
  let cursor = 0;
  legs.forEach((leg, position) => {
    if (!chosen.has(leg)) return;
    const from = result.at(-1)?.to ?? 0;
    const jump = apart(from, leg.from);
    if (jump > 15) {
      const near = Math.max(3, jump * 0.08);
      const between = legs.slice(cursor, position);
      let first = between.length - 1;
      while (first >= 0 && apart(from, between[first].from) >= near) first -= 1;
      if (first < 0) first = between.reduce((best, other, i) => (apart(from, other.from) < apart(from, between[best].from) ? i : best), 0);
      let last = between.findIndex((other, i) => i >= first && apart(other.to, leg.from) < near);
      if (last < 0) last = between.length - 1;
      const bridge = between.slice(first, last + 1);
      const room = mostLegs - chosen.size - result.filter((other) => !chosen.has(other)).length;
      if (bridge.length > 0 && bridge.length <= room) result.push(...bridge);
      else if (bridge.length > 0) {
        // No time to pause at each one, but the line still runs through them.
        const end = bridge.at(-1)!;
        result.push({ from: bridge[0].from, to: end.to, km: distances[end.to] - distances[bridge[0].from], weight: Math.max(...bridge.map((other) => other.weight)), stayAfter: end.stayAfter });
      }
    }
    result.push(leg);
    cursor = position + 1;
  });
  return result;
}

/** Ramer-Douglas-Peucker without recursion, so a year of points cannot overflow the stack. */
export function simplify(points: WorldPoint[], tolerance: number): number[] {
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [a, b] = stack.pop()!;
    const dx = points[b].x - points[a].x;
    const dy = points[b].y - points[a].y;
    const size = Math.hypot(dx, dy);
    let worst = 0;
    let at = -1;
    for (let i = a + 1; i < b; i += 1) {
      const px = points[i].x - points[a].x;
      const py = points[i].y - points[a].y;
      const off = size > 0 ? Math.abs(px * dy - py * dx) / size : Math.hypot(px, py);
      if (off > worst) { worst = off; at = i; }
    }
    if (worst > tolerance && at > 0) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return [...keep.keys()].filter((i) => keep[i] === 1);
}

/** Rounds the corners of a polyline while keeping both ends fixed. */
function roundCorners(points: WorldPoint[], passes: number): WorldPoint[] {
  let line = points;
  for (let pass = 0; pass < passes && line.length > 2; pass += 1) {
    const next = [line[0]];
    for (let i = 0; i < line.length - 1; i += 1) {
      const a = line[i];
      const b = line[i + 1];
      if (i > 0) next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
      if (i < line.length - 2) next.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    next.push(line.at(-1)!);
    line = next;
  }
  return line;
}

/** Bows a long straight hop like a flight on a map. */
function flightArc(a: WorldPoint, b: WorldPoint): WorldPoint[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lift = Math.hypot(dx, dy) * 0.13;
  const side = dx >= 0 ? 1 : -1;
  const size = Math.hypot(dx, dy) || 1;
  const steps = 48;
  return Array.from({ length: steps - 1 }, (_, i) => {
    const f = (i + 1) / steps;
    const h = 4 * f * (1 - f) * lift * side;
    return { x: a.x + dx * f + (dy / size) * h, y: a.y + dy * f - (dx / size) * h };
  });
}

const WORLD_KM = 40_075;
const FLIGHT_KM = 120;

/** Fritsch-Carlson slopes: a smooth curve through the knots that never runs backwards. */
function monotoneSlopes(knots: { time: number; at: number; stop: boolean }[]): number[] {
  const n = knots.length;
  const h: number[] = [];
  const d: number[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    h.push(knots[i + 1].time - knots[i].time);
    d.push((knots[i + 1].at - knots[i].at) / h[i]);
  }
  return knots.map((knot, i) => {
    if (knot.stop || i === 0 || i === n - 1 || d[i - 1] <= 0 || d[i] <= 0) return 0;
    const w1 = 2 * h[i] + h[i - 1];
    const w2 = h[i] + 2 * h[i - 1];
    return (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
  });
}

function segmentAt<T>(items: T[], value: number, read: (item: T) => number): number {
  let low = 0;
  let high = items.length - 2;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (read(items[middle]) <= value) low = middle; else high = middle - 1;
  }
  return Math.max(0, low);
}

export function distanceAt(journey: Pick<Journey, 'knots' | 'slopes'>, time: number): number {
  const { knots, slopes } = journey;
  if (time <= knots[0].time) return knots[0].at;
  if (time >= knots.at(-1)!.time) return knots.at(-1)!.at;
  const i = segmentAt(knots, time, (knot) => knot.time);
  const h = knots[i + 1].time - knots[i].time;
  const t = (time - knots[i].time) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * knots[i].at + (t3 - 2 * t2 + t) * h * slopes[i]
    + (-2 * t3 + 3 * t2) * knots[i + 1].at + (t3 - t2) * h * slopes[i + 1];
}

export function pointAt(journey: Pick<Journey, 'path' | 'length'>, at: number): WorldPoint & { index: number } {
  const { path, length } = journey;
  if (path.length === 1) return { ...path[0], index: 0 };
  const i = segmentAt(length, at, (value) => value);
  const size = length[i + 1] - length[i];
  const f = size > 0 ? Math.max(0, Math.min(1, (at - length[i]) / size)) : 0;
  return { x: path[i].x + (path[i + 1].x - path[i].x) * f, y: path[i].y + (path[i + 1].y - path[i].y) * f, index: i };
}

/**
 * Exports store paths and visits as overlapping blocks, and the importer keeps the file's order when a
 * time zone is missing. Local clocks also run backwards on some flights, so without zones the order that
 * wanders less is the true one.
 */
export function chronological(input: GeoPoint[]): GeoPoint[] {
  const sorted = [...input].sort((a, b) => a.instant.getTime() - b.instant.getTime());
  if (!input.some((point) => point.timeZoneMissing)) return sorted;
  const length = (points: GeoPoint[]): number => points.reduce((sum, point, i) => (i > 0 ? sum + haversineKm(points[i - 1], point) : 0), 0);
  // Crossing time zones turns a clock back by a day at most. Anything more is a file out of order.
  const latest = sorted.at(-1)!.instant.getTime();
  let high = -Infinity;
  for (const point of input) {
    if (high - point.instant.getTime() > 26 * 60 * MINUTE) return sorted;
    high = Math.max(high, point.instant.getTime());
  }
  if (latest - input.at(-1)!.instant.getTime() > 26 * 60 * MINUTE) return sorted;
  return length(input) < length(sorted) ? input : sorted;
}

/** `fixedSeconds` sets the film's length. Left out, the film is as long as the places need. */
export function buildJourney(input: GeoPoint[], find: Finder, fixedSeconds?: VideoLength): Journey {
  const ordered = steady(chronological(input));
  const points = ordered.filter((p, i) => i === 0 || p.latitude !== ordered[i - 1].latitude
    || p.longitude !== ordered[i - 1].longitude || p.instant.getTime() !== ordered[i - 1].instant.getTime());
  if (points.length === 0) throw new Error('empty-journey');
  const stays = findStays(points);
  const visits = visitedPlaces(points, stays, find);
  const world = unwrapWorldPoints(points.map((p) => project(p.latitude, p.longitude)));
  const distances = cumulativeDistances(points);
  const legs = chooseLegs(points, distances, stays, find, fixedSeconds ?? null);
  const seconds = fixedSeconds ?? VIDEO_LENGTHS.find((option) => legs.length * GOOD_LEG_SECONDS <= travelSeconds(option)) ?? 90;
  const travel = travelSeconds(seconds);
  const finaleStart = seconds - FINALE_SECONDS;

  // Lay the chosen legs end to end. Each knot says "be this far along the line at this moment".
  const path: WorldPoint[] = [];
  const knots: Journey['knots'] = [];
  const totalWeight = legs.reduce((sum, leg) => sum + leg.weight, 0) || 1;
  const floor = Math.min(MIN_LEG_SECONDS, travel / Math.max(1, legs.length));
  const spare = travel - floor * legs.length;
  const shares: { leg: Leg; seconds: number }[] = legs.map((leg) => ({ leg, seconds: floor + (spare * leg.weight) / totalWeight }));
  let clock = INTRO_SECONDS;
  const length: number[] = [];
  const push = (point: WorldPoint): void => {
    const previous = path.at(-1);
    length.push(previous ? length.at(-1)! + Math.hypot(point.x - previous.x, point.y - previous.y) : 0);
    path.push(point);
  };
  const windows: { leg: Leg; start: number; end: number }[] = [];
  for (const { leg, seconds } of shares) {
    const raw = world.slice(leg.from, leg.to + 1);
    let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
    for (const p of raw) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
    const extent = Math.max(maxX - minX, maxY - minY, 1e-7);
    const line = simplify(raw, extent * 0.006).map((i) => ({ ...raw[i], source: leg.from + i }));
    if (path.length > 0) line.unshift({ ...path.at(-1)!, source: leg.from });
    // Runs of ground travel are rounded together. Long hops become arcs of their own.
    const pieces: { points: WorldPoint[]; km: number }[] = [];
    let run: WorldPoint[] = [line[0]];
    for (let i = 1; i < line.length; i += 1) {
      const latitudeScale = Math.cos((points[line[i].source].latitude * Math.PI) / 180);
      const km = Math.hypot(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y) * WORLD_KM * latitudeScale;
      if (km > FLIGHT_KM) {
        if (run.length > 1) pieces.push({ points: run, km: 0 });
        pieces.push({ points: [line[i - 1], ...flightArc(line[i - 1], line[i]), line[i]], km });
        run = [line[i]];
      } else run.push(line[i]);
    }
    if (run.length > 1) pieces.push({ points: run, km: 0 });
    const smooth = pieces.map((piece) => (piece.km ? piece.points : roundCorners(piece.points, 2)));
    const sizes = smooth.map((piece) => {
      let size = 0;
      for (let i = 1; i < piece.length; i += 1) size += Math.hypot(piece[i].x - piece[i - 1].x, piece[i].y - piece[i - 1].y);
      return size;
    });
    const costs = sizes.map((size) => Math.max(size, 1e-9) ** 0.3);
    const costTotal = costs.reduce((a, b) => a + b, 0) || 1;
    const start = clock;
    // Arrive, breathe, move on. The pause is also when the place name can be read.
    const pause = Math.min(0.9, Math.max(0.45, seconds * 0.36), seconds * 0.5);
    const moving = seconds - pause;
    if (path.length === 0) push(line[0]);
    if (knots.length === 0) knots.push({ time: clock, at: 0, stop: true });
    pieces.forEach((_, p) => {
      for (const point of smooth[p].slice(1)) push(point);
      clock += (moving * costs[p]) / costTotal;
      const at = length.at(-1)!;
      if (at > knots.at(-1)!.at && clock > knots.at(-1)!.time) knots.push({ time: clock, at, stop: false });
      else knots.at(-1)!.time = clock;
    });
    clock = start + moving;
    knots.at(-1)!.time = clock;
    knots.at(-1)!.stop = true;
    windows.push({ leg, start, end: clock });
    clock = start + seconds;
    knots.push({ time: clock, at: length.at(-1)!, stop: true });
  }
  if (path.length === 0) push(world[0]);
  if (knots.length === 0) knots.push({ time: INTRO_SECONDS, at: 0, stop: true });
  if (knots.length === 1) knots.push({ time: finaleStart, at: length.at(-1)!, stop: true });
  knots.at(-1)!.stop = true;

  // The clock of real dates follows the same windows.
  const dates: Journey['dates'] = [];
  const sourceTime = (index: number): number => {
    const window = windows.find((w) => index <= w.leg.to) ?? windows.at(-1);
    if (!window) return INTRO_SECONDS;
    const f = (distances[index] - distances[window.leg.from]) / (window.leg.km || 1);
    return window.start + (window.end - window.start) * Math.max(0, Math.min(1, f));
  };
  let lastDate = '';
  points.forEach((point, i) => {
    const date = dateKey(point);
    if (date !== lastDate) { dates.push({ time: sourceTime(i), date }); lastDate = date; }
  });

  const journey = { path, length, knots, slopes: monotoneSlopes(knots) };
  const xs = world.map((p) => p.x);
  const ys = world.map((p) => p.y);
  const minX = xs.reduce((a, b) => Math.min(a, b)); const maxX = xs.reduce((a, b) => Math.max(a, b));
  const minY = ys.reduce((a, b) => Math.min(a, b)); const maxY = ys.reduce((a, b) => Math.max(a, b));

  const background: Journey['background'] = [];
  let block: number[] = [0];
  const tolerance = Math.max(maxX - minX, maxY - minY) / 4000;
  const flush = (): void => {
    if (block.length > 1) {
      const raw = block.map((i) => world[i]);
      background.push({ points: simplify(raw, tolerance).map((i) => raw[i]), time: sourceTime(block.at(-1)!) });
    }
  };
  for (let i = 1; i < world.length; i += 1) {
    const gap = haversineKm(points[i - 1], points[i]) > FLIGHT_KM;
    if (gap || block.length > 400) { flush(); block = gap ? [i] : [block.at(-1)!, i]; } else block.push(i);
  }
  flush();

  const captions = buildCaptions(journey, find, finaleStart);
  const stops: Journey['stops'] = [];
  const addStop = (at: number, time: number): void => {
    const p = pointAt(journey, at);
    const name = find(latitudeOf(p.y), longitudeOf(p.x))?.name;
    if (name && !stops.some((stop) => stop.name === name)) stops.push({ x: p.x, y: p.y, name, time });
  };
  addStop(0, INTRO_SECONDS);
  knots.forEach((knot, i) => { if (i > 0 && knot.at === knots[i - 1].at) addStop(knot.at, knots[i - 1].time - 0.2); });
  return {
    seconds, finaleStart, recapAt: seconds - RECAP_SECONDS,
    ...journey, background, captions, dates, stops,
    countries: groupCountries(visits),
    summary: summarise(points, stays, visits, find),
    distanceKm: distances.at(-1)!,
    dayCount: new Set(points.map(dateKey)).size,
    bounds: { x: (minX + maxX) / 2, y: (minY + maxY) / 2, width: maxX - minX, height: maxY - minY },
  };
}

const CAPTION_STEP = 1 / 30;
const MIN_CAPTION_SECONDS = 0.42;
/** A name comes up just before the marker arrives and lingers a moment as it leaves. */
const ARRIVING_SECONDS = 0.35;
const LEAVING_SECONDS = 0.2;

function latitudeOf(y: number): number {
  return (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
}

function longitudeOf(x: number): number {
  return (((x * 360) % 360) + 360) % 360 - 180;
}

/** Names where the marker rests, and where it is heading in between. Land merely crossed is not named. */
function buildCaptions(journey: Pick<Journey, 'path' | 'length' | 'knots' | 'slopes'>, find: Finder, finaleStart: number): Caption[] {
  const rests = [{ from: 0, to: journey.knots[0].time, at: 0 }];
  journey.knots.forEach((knot, i) => { if (i > 0 && knot.at === journey.knots[i - 1].at) rests.push({ from: journey.knots[i - 1].time, to: knot.time, at: knot.at }); });
  const places = rests.map((rest) => { const p = pointAt(journey, rest.at); return find(latitudeOf(p.y), longitudeOf(p.x)); });
  const samples: { time: number; place: Place | null }[] = [];
  let current = 0;
  for (let time = 0; time <= finaleStart + 1e-6; time += CAPTION_STEP) {
    while (current + 1 < rests.length && rests[current + 1].from <= time) current += 1;
    const next = rests[current + 1];
    const left = time - rests[current].to;
    const ahead = next ? next.from - time : Infinity;
    const same = next && places[current]?.name === places[current + 1]?.name && places[current]?.country === places[current + 1]?.country;
    const arriving = ahead < ARRIVING_SECONDS && ahead < left;
    samples.push({ time, place: same || left <= LEAVING_SECONDS && !arriving ? places[current] : arriving ? places[current + 1] : null });
  }
  const runs: { from: number; to: number; place: Place | null }[] = [];
  for (const { time, place } of samples) {
    const last = runs.at(-1);
    if (last && last.place?.name === place?.name && last.place?.country === place?.country) last.to = time + CAPTION_STEP;
    else runs.push({ from: time, to: time + CAPTION_STEP, place });
  }
  // A name that flashes past cannot be read, so it folds into whatever surrounds it.
  // Somewhere the film actually stops is always named, however short the pause.
  const pauses = journey.knots.flatMap((knot, i) => (i > 0 && knot.at === journey.knots[i - 1].at ? [(knot.time + journey.knots[i - 1].time) / 2] : []));
  const readable = runs.filter((run) => run.place && (run.to - run.from >= MIN_CAPTION_SECONDS
    || (run.to - run.from > 0.1 && pauses.some((time) => time >= run.from && time <= run.to))));
  if (readable.length === 0) {
    const longest = runs.filter((run) => run.place).sort((a, b) => (b.to - b.from) - (a.to - a.from))[0];
    if (!longest) return [];
    readable.push(longest);
  }
  const captions: Caption[] = [];
  readable.forEach((run, i) => {
    const previous = captions.at(-1);
    const place = run.place!;
    if (previous && previous.text === place.name) { previous.to = run.to; return; }
    if (previous) {
      const gap = run.from - previous.to;
      if (gap > 0.5) captions.push({ from: previous.to, to: run.from, text: `${previous.text} → ${place.name}`, country: place.country, moving: true });
      else previous.to = run.from - gap / 2;
    }
    captions.push({ from: i === 0 ? 0 : captions.at(-1)!.to, to: run.to, text: place.name, country: place.country, moving: false });
  });
  captions.at(-1)!.to = finaleStart;
  return captions;
}

/* ---------------------------------------------------------------- camera */

const CAMERA_RATE = 30;
const MIN_SPAN = 9 / WORLD_KM;

function blur(values: number[], sigmaSeconds: number): number[] {
  const radius = Math.ceil(sigmaSeconds * CAMERA_RATE * 2.5);
  const kernel = Array.from({ length: radius * 2 + 1 }, (_, i) => Math.exp(-0.5 * ((i - radius) / (sigmaSeconds * CAMERA_RATE)) ** 2));
  const total = kernel.reduce((a, b) => a + b, 0);
  return values.map((_, i) => {
    let sum = 0;
    for (let k = 0; k < kernel.length; k += 1) {
      sum += kernel[k] * values[Math.max(0, Math.min(values.length - 1, i + k - radius))];
    }
    return sum / total;
  });
}

function dilate(values: number[], seconds: number): number[] {
  const radius = Math.ceil(seconds * CAMERA_RATE);
  return values.map((_, i) => {
    let top = -Infinity;
    for (let k = Math.max(0, i - radius); k <= Math.min(values.length - 1, i + radius); k += 1) top = Math.max(top, values[k]);
    return top;
  });
}

const smoother = (t: number): number => { const x = Math.max(0, Math.min(1, t)); return x * x * x * (x * (x * 6 - 15) + 10); };

/**
 * Precomputes the whole camera move. It looks ahead along the route, so it is already gliding when
 * the marker sets off, and the zoom envelope is wide enough that the marker cannot leave the frame.
 */
export function buildCamera(journey: Journey, aspect: number): (time: number) => CameraPose {
  // Runs to the end of the film, so the last glide settles instead of stopping dead at the finale.
  const count = Math.round(journey.seconds * CAMERA_RATE) + 1;
  const marker = Array.from({ length: count }, (_, i) => pointAt(journey, distanceAt(journey, i / CAMERA_RATE)));
  const wide = Math.max(1, aspect);
  const tall = Math.max(1, 1 / aspect);
  const windowSpan = marker.map((_, i) => {
    let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
    for (let k = Math.max(0, i - 9); k <= Math.min(count - 1, i + 9); k += 3) {
      minX = Math.min(minX, marker[k].x); maxX = Math.max(maxX, marker[k].x);
      minY = Math.min(minY, marker[k].y); maxY = Math.max(maxY, marker[k].y);
    }
    return Math.max(MIN_SPAN, ((maxX - minX) / wide) * 1.5, ((maxY - minY) / tall) * 1.9);
  });
  const x = blur(marker.map((p) => p.x), 0.7);
  const y = blur(marker.map((p) => p.y), 0.7);
  const needed = marker.map((p, i) => Math.max(windowSpan[i], (Math.abs(p.x - x[i]) * 2) / (wide * 0.62), (Math.abs(p.y - y[i]) * 2) / (tall * 0.5)));
  const span = blur(dilate(needed.map(Math.log), 0.6), 0.35).map(Math.exp);

  const overview: CameraPose = {
    x: journey.bounds.x,
    y: journey.bounds.y,
    span: Math.max(MIN_SPAN * 1.6, (journey.bounds.width / wide) * 1.35, (journey.bounds.height / tall) * 1.9),
  };
  return (time) => {
    const f = Math.max(0, Math.min(count - 1.001, time * CAMERA_RATE));
    const i = Math.floor(f);
    const r = f - i;
    const mix = (list: number[]): number => list[i] + ((list[i + 1] ?? list[i]) - list[i]) * r;
    const pose = { x: mix(x), y: mix(y), span: mix(span) };
    // Sit the action slightly high: the place name owns the bottom of the frame.
    pose.y += pose.span * tall * 0.06;
    if (time <= journey.finaleStart) return pose;
    const t = smoother((time - journey.finaleStart) / 4.4);
    const logSpan = Math.log(pose.span) + (Math.log(overview.span) - Math.log(pose.span)) * t;
    const zoomed = Math.exp(logSpan);
    // Pan in step with the zoom so the pull-back reads as one move.
    const travelled = Math.abs(overview.span - pose.span) > pose.span * 0.01 ? (zoomed - pose.span) / (overview.span - pose.span) : t;
    const drift = 1 + 0.03 * smoother((time - journey.finaleStart) / 7);
    return { x: pose.x + (overview.x - pose.x) * travelled, y: pose.y + (overview.y - pose.y) * travelled, span: zoomed * drift };
  };
}
