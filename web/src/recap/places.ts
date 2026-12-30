import { haversineKm } from '../geo';

/** [name, latitude, longitude, population, ISO country code] */
export type CityRow = [string, number, number, number, string];
export interface PlaceData {
  /** Rings are flat lon/lat arrays; the first ring of a polygon is its outline. */
  taiwan: { name: string; polygons: number[][][] }[];
  cities: CityRow[];
}
export interface Place { name: string; country: string }

const COUNTRY_OVERRIDES: Record<string, string> = { TW: '台灣', CN: '中共國', HK: '香港', MO: '澳門' };
const countryNames = new Intl.DisplayNames(['zh-TW'], { type: 'region' });
export function countryName(code: string): string {
  return COUNTRY_OVERRIDES[code] ?? countryNames.of(code) ?? code;
}

/** Places known by their own name that belong to a county. */
const COUNTY_OF: Record<string, string> = { 綠島: '台東', 蘭嶼: '台東', 小琉球: '屏東', 墾丁: '屏東', 龜山島: '宜蘭' };
export const countyOf = (place: Place): string => (place.country === 'TW' ? COUNTY_OF[place.name] ?? place.name : place.name);

const MAX_CITY_KM = 90;
const MAX_COUNTRY_KM = 400;
const TAIWAN_COAST_KM = 6;
const TURTLE_ISLAND = { latitude: 24.842, longitude: 121.951 };

/** Hong Kong's land border and Deep Bay, west to east. Dense cities on both sides defeat nearest-city. */
const HONG_KONG_BORDER = [
  [113.82, 22.42], [113.90, 22.45], [114.00, 22.50], [114.05, 22.506], [114.083, 22.525], [114.091, 22.535],
  [114.109, 22.535], [114.116, 22.529], [114.13, 22.538], [114.148, 22.538], [114.155, 22.552],
  [114.173, 22.563], [114.231, 22.557], [114.30, 22.565], [114.50, 22.56],
];
function hongKongSide(latitude: number, longitude: number): 'HK' | 'CN' | null {
  if (latitude < 22.14 || latitude > 22.75) return null;
  for (let i = 1; i < HONG_KONG_BORDER.length; i += 1) {
    const [x0, y0] = HONG_KONG_BORDER[i - 1];
    const [x1, y1] = HONG_KONG_BORDER[i];
    if (longitude >= x0 && longitude <= x1) {
      return latitude > y0 + ((y1 - y0) * (longitude - x0)) / (x1 - x0) ? 'CN' : 'HK';
    }
  }
  return null;
}

function ringContains(ring: number[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    if ((ring[i + 1] > y) !== (ring[j + 1] > y)
      && x < ((ring[j] - ring[i]) * (y - ring[i + 1])) / (ring[j + 1] - ring[i + 1]) + ring[i]) inside = !inside;
  }
  return inside;
}

/** Offline reverse geocoder that answers with the name people use for a place, never an address. */
export class PlaceIndex {
  private readonly grid = new Map<number, CityRow[]>();
  private readonly cache = new Map<string, Place | null>();
  private readonly areas: { name: string; box: number[]; polygons: number[][][] }[];

  constructor(data: PlaceData) {
    for (const city of data.cities) {
      const key = PlaceIndex.cell(Math.floor(city[1]), Math.floor(city[2]));
      const bucket = this.grid.get(key);
      if (bucket) bucket.push(city); else this.grid.set(key, [city]);
    }
    this.areas = data.taiwan.map(({ name, polygons }) => {
      const box = [180, 90, -180, -90];
      for (const [outline] of polygons) {
        for (let i = 0; i < outline.length; i += 2) {
          box[0] = Math.min(box[0], outline[i]); box[2] = Math.max(box[2], outline[i]);
          box[1] = Math.min(box[1], outline[i + 1]); box[3] = Math.max(box[3], outline[i + 1]);
        }
      }
      return { name, box, polygons };
    });
  }

  private static cell(latitude: number, longitude: number): number {
    return (latitude + 90) * 360 + ((longitude + 540) % 360);
  }

  find(latitude: number, longitude: number): Place | null {
    // About 100 m, so a stationary phone never re-runs the lookup.
    const key = `${latitude.toFixed(3)},${longitude.toFixed(3)}`;
    let place = this.cache.get(key);
    if (place === undefined) {
      place = this.findTaiwan(latitude, longitude) ?? this.findCity(latitude, longitude);
      this.cache.set(key, place);
    }
    return place;
  }

  private findTaiwan(latitude: number, longitude: number): Place | null {
    if (latitude < 21.5 || latitude > 26.6 || longitude < 117.9 || longitude > 122.4) return null;
    if (haversineKm({ latitude, longitude, instant: new Date(0) }, { ...TURTLE_ISLAND, instant: new Date(0) }) < 2.5) {
      return { name: '龜山島', country: 'TW' };
    }
    for (const { name, box, polygons } of this.areas) {
      if (longitude < box[0] || longitude > box[2] || latitude < box[1] || latitude > box[3]) continue;
      if (polygons.some(([outline, ...holes]) => ringContains(outline, longitude, latitude)
        && !holes.some((hole) => ringContains(hole, longitude, latitude)))) return { name, country: 'TW' };
    }
    // Harbours and beaches fall just outside a simplified coastline.
    const scaleX = 111.2 * Math.cos((latitude * Math.PI) / 180);
    let best: string | null = null;
    let bestKm = TAIWAN_COAST_KM;
    for (const { name, polygons } of this.areas) {
      for (const [outline] of polygons) {
        for (let i = 0; i < outline.length; i += 2) {
          const km = Math.hypot((outline[i] - longitude) * scaleX, (outline[i + 1] - latitude) * 111.2);
          if (km < bestKm) { bestKm = km; best = name; }
        }
      }
    }
    return best ? { name: best, country: 'TW' } : null;
  }

  private findCity(latitude: number, longitude: number): Place | null {
    const scaleX = Math.cos((latitude * Math.PI) / 180);
    const reachX = Math.min(6, Math.ceil(1 / Math.max(0.17, scaleX)));
    const near: { city: CityRow; km: number }[] = [];
    for (let y = -1; y <= 1; y += 1) {
      for (let x = -reachX; x <= reachX; x += 1) {
        for (const city of this.grid.get(PlaceIndex.cell(Math.floor(latitude) + y, Math.floor(longitude) + x)) ?? []) {
          const deltaX = ((city[2] - longitude + 540) % 360) - 180;
          const km = Math.hypot(deltaX * scaleX, city[1] - latitude) * 111.2;
          if (km <= MAX_CITY_KM) near.push({ city, km });
        }
      }
    }
    if (near.length === 0) return this.findCountry(latitude, longitude);
    // Plain distance settles the country, except along the Shenzhen River. Within it, a big city
    // reaches further than its suburbs: Altona is Hamburg, but Yokohama is not Tokyo.
    const country = hongKongSide(latitude, longitude) ?? near.reduce((a, b) => (b.km < a.km ? b : a)).city[4];
    let best: CityRow | null = null;
    let bestScore = Infinity;
    for (const { city, km } of near) {
      if (city[4] !== country) continue;
      const score = (km + 1.5) / city[3] ** 0.5;
      if (score < bestScore) { bestScore = score; best = city; }
    }
    return best ? { name: best[0], country } : null;
  }

  /** Far from any listed city, the country is still worth naming. */
  private findCountry(latitude: number, longitude: number): Place | null {
    const scaleX = Math.cos((latitude * Math.PI) / 180);
    const reachX = Math.min(20, Math.ceil(4 / Math.max(0.17, scaleX)));
    let country = '';
    let nearest = MAX_COUNTRY_KM;
    for (let y = -4; y <= 4; y += 1) {
      for (let x = -reachX; x <= reachX; x += 1) {
        for (const city of this.grid.get(PlaceIndex.cell(Math.floor(latitude) + y, Math.floor(longitude) + x)) ?? []) {
          const deltaX = ((city[2] - longitude + 540) % 360) - 180;
          const km = Math.hypot(deltaX * scaleX, city[1] - latitude) * 111.2;
          if (km < nearest) { nearest = km; country = city[4]; }
        }
      }
    }
    return country ? { name: countryName(country), country } : null;
  }
}
