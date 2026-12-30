// Builds public/recap/places.json, the offline place index used by the recap video.
// Usage: node build-geo.mjs <names.json from fetch-city-names.mjs>
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import * as OpenCC from 'opencc-js';
import { merge } from 'topojson-client';

const require = createRequire(import.meta.url);
const here = import.meta.dirname;
const names = JSON.parse(readFileSync(resolve(process.argv[2]), 'utf8'));
const toTraditional = OpenCC.Converter({ from: 'cn', to: 'twp' });

// Taiwan: one shape per name people actually use, so outlying islands stand on their own.
const TOWN_NAMES = { 綠島鄉: '綠島', 蘭嶼鄉: '蘭嶼', 琉球鄉: '小琉球', 恆春鎮: '墾丁' };
const COUNTY_NAMES = { 連江縣: '馬祖' };
const topology = JSON.parse(readFileSync(require.resolve('taiwan-atlas/towns-10t.json'), 'utf8'));
const groups = new Map();
for (const geometry of topology.objects.towns.geometries) {
  const { TOWNNAME, COUNTYNAME } = geometry.properties;
  const county = COUNTYNAME.replaceAll('臺', '台');
  const name = TOWN_NAMES[TOWNNAME] ?? COUNTY_NAMES[county] ?? county.replace(/[縣市]$/, '');
  if (!groups.has(name)) groups.set(name, []);
  groups.get(name).push(geometry);
}
const round = (value) => Math.round(value * 1e4) / 1e4;
const taiwan = [...groups].map(([name, geometries]) => ({
  name,
  polygons: merge(topology, geometries).coordinates
    .map((polygon) => polygon.map((ring) => ring.flatMap(([x, y]) => [round(x), round(y)]))),
}));

// Everywhere else: GeoNames cities, named through Wikidata.
const CITY_STATES = { HK: '香港', MO: '澳門', SG: '新加坡', MC: '摩納哥', VA: '梵蒂岡' };
const ISLANDS = { 'ID.02': '峇里島', 'KR.01': '濟州島', 'TH.62': '普吉島' };
const KEEP_SUFFIX = new Set(['胡志明市', '四日市', '廿日市', '八日市']);
const OVERRIDES = { 1863967: '福岡', 2657896: '蘇黎世', 6455259: '巴黎' };
/** GeoNames lists Chinese spellings without a language tag; the most repeated one wins, then the last. */
function untaggedChinese(alternates) {
  const counts = new Map();
  for (const alternate of alternates.split(',')) {
    if (!/^[\u4e00-\u9fff]{2,}$/.test(alternate)) continue;
    const name = toTraditional(alternate).replace(/(?<=..)市$/, '');
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts].reduce((best, entry) => (entry[1] >= (best?.[1] ?? 0) ? entry : best), null)?.[0];
}
function popularName(id, fallback, alternates) {
  if (OVERRIDES[id]) return OVERRIDES[id];
  const labels = names[id] ?? {};
  const native = labels['zh-tw'] ?? labels['zh-hant'];
  const other = labels['zh-hk'] ?? labels.zh ?? labels['zh-hans'] ?? labels['zh-cn'];
  let name = native ?? (other ? toTraditional(other) : untaggedChinese(alternates) ?? fallback);
  name = name.replace(/\s*[（(].*$/, '').replaceAll('臺', '台');
  if (name === '東京都') return '東京';
  if (name.length > 2 && !KEEP_SUFFIX.has(name)) name = name.replace(/市$/, '');
  return name;
}
const rows = readFileSync(resolve(here, '../../../app/src/main/assets/geonames/cities15000.txt'), 'utf8')
  .split('\n').filter(Boolean).map((line) => line.split('\t'))
  // GeoNames files some Macau parishes under China with an alternate country of MO.
  .map((f) => (f[9] === 'MO' ? f.with(8, 'MO') : f))
  .filter((f) => f[8] !== 'TW' && (f[7] !== 'PPLX' || CITY_STATES[f[8]]));

// Chinese districts and counties answer with their prefecture-level city: Bao'an is Shenzhen.
const seats = rows.filter((f) => f[8] === 'CN' && (f[7] === 'PPLA2' || f[7] === 'PPLA' || f[7] === 'PPLC'));
const seatByPrefecture = new Map(seats.filter((f) => f[11]).map((f) => [f[11], f]));
function chineseSeat(f) {
  if (f[11]) return seatByPrefecture.get(f[11]) ?? f;
  let best = f;
  let bestDegrees = 0.5;
  for (const seat of seats) {
    const degrees = Math.hypot(seat[4] - f[4], (seat[5] - f[5]) * Math.cos((f[4] * Math.PI) / 180));
    if (degrees < bestDegrees) { bestDegrees = degrees; best = seat; }
  }
  return best;
}
// Boroughs and districts answer with the city a traveller would say they visited.
const RENAMES = {
  布魯克林: '紐約', 皇后區: '紐約', 曼哈頓: '紐約', 布朗克斯: '紐約', 史泰登島: '紐約', 內城區: '維也納', 馬加智: '馬尼拉',
  翡冷翠: '佛羅倫斯', 巴薩隆拿: '巴塞隆納', 美茵河畔法蘭克福: '法蘭克福', 華盛頓哥倫比亞特區: '華盛頓', 辦合納: '伯恩',
  'Cebu City': '宿霧', Saitama: '埼玉', 浜松: '濱松', 蔚山広域: '蔚山', 堺市: '堺', 泰恩河畔紐卡斯爾: '紐卡斯爾', 土魯斯: '土魯斯',
  'Kuala Lumpur': '吉隆坡', 'Vũng Tàu': '頭頓', 奎松: '奎松市', Makassar: '望加錫', Livorno: '利佛諾', Catania: '卡塔尼亞',
};
const REGION_CITIES = { 'TH.40': '曼谷', 'KR.11': '首爾', 'FR.11.75': '巴黎', 'GB.ENG.GLA': '倫敦' };
const tidy = (name) => RENAMES[name] ?? name.replace(/廣域$/, '');
const cities = rows.map((f) => {
  const named = f[8] === 'CN' ? chineseSeat(f) : f;
  return [
    CITY_STATES[f[8]] ?? ISLANDS[`${f[8]}.${f[10]}`] ?? REGION_CITIES[`${f[8]}.${f[10]}`]
      ?? REGION_CITIES[`${f[8]}.${f[10]}.${f[11]}`] ?? tidy(popularName(named[0], named[1], named[3])),
    round(+f[4]), round(+f[5]), Math.max(+f[14], 5000), f[8],
  ];
}).filter(([name]) => !/^[\u4e00-\u9fff]{2,}區$/.test(name));
const file = resolve(here, '../../public/recap/places.json');
writeFileSync(file, JSON.stringify({ taiwan, cities }));
console.log(`${taiwan.length} Taiwan areas (${taiwan.map((t) => t.name).join(' ')}), ${cities.length} cities, ${Math.round(readFileSync(file).length / 1024)} KB`);
