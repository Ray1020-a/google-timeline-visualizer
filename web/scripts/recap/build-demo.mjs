// Writes public/recap/demo.json: an invented year of travel in the current Timeline export format.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const P = {
  home: [25.0330, 121.5654], work: [25.0478, 121.5170], banqiao: [25.0143, 121.4637], jiufen: [25.1092, 121.8443], tpe: [25.0797, 121.2342],
  hualien: [23.9910, 121.6110], taroko: [24.1580, 121.6220], taitung: [22.7550, 121.1500], ludao: [22.6620, 121.4900], ludao2: [22.6390, 121.5050],
  zuoying: [22.6870, 120.3080], donggang: [22.4655, 120.4400], liuqiu: [22.3520, 120.3810], liuqiu2: [22.3280, 120.3650], tainan: [22.9930, 120.2030],
  hkg: [22.3080, 113.9185], central: [22.2820, 114.1580], mongkok: [22.3190, 114.1690], futian: [22.5410, 114.0580], nanshan: [22.5330, 113.9300],
  ham: [53.6304, 9.9882], hamburg: [53.5503, 9.9920], speicher: [53.5433, 9.9880], berlin: [52.5200, 13.4050], nrt: [35.7720, 140.3929], tokyo: [35.6595, 139.7005], asakusa: [35.7148, 139.7967], kyoto: [35.0116, 135.7681], osaka: [34.6687, 135.5013], kix: [34.4320, 135.2304],
};
const segments = [];
let clock = 0;
let seed = 7;
const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const iso = (ms) => new Date(ms + 8 * 3600e3).toISOString().replace('Z', '+08:00');
const geo = ([lat, lon]) => `${lat.toFixed(6)}°, ${lon.toFixed(6)}°`;
let here = P.home;
const at = (date, hour = 8) => { clock = Date.parse(`${date}T${String(hour).padStart(2, '0')}:00:00+08:00`); };
const stay = (hours) => {
  segments.push({ startTime: iso(clock), endTime: iso(clock + hours * 3600e3), visit: { topCandidate: { placeLocation: { latLng: geo(here) } } } });
  clock += hours * 3600e3;
};
const go = (to, hours, wander = 0.06, type = 'IN_PASSENGER_VEHICLE') => {
  const from = here;
  const flying = type === 'FLYING';
  const count = flying ? 0 : 26;
  const dLat = to[0] - from[0];
  const dLon = to[1] - from[1];
  const a = (random() - 0.5) * wander * 2;
  const b = (random() - 0.5) * wander * 2;
  const path = Array.from({ length: count }, (_, i) => {
    const f = (i + 1) / (count + 1);
    const off = Math.sin(f * Math.PI) * a + Math.sin(f * Math.PI * 3) * b * 0.5 + (random() - 0.5) * wander * 0.12;
    return { point: geo([from[0] + dLat * f - dLon * off, from[1] + dLon * f + dLat * off]), time: iso(clock + hours * 3600e3 * f) };
  });
  segments.push({ startTime: iso(clock), endTime: iso(clock + hours * 3600e3), activity: { start: { latLng: geo(from) }, end: { latLng: geo(to) }, topCandidate: { type } }, ...(count ? { timelinePath: path } : {}) });
  clock += hours * 3600e3;
  here = to;
};
const commute = (date) => { at(date); here = P.home; stay(0.5); go(P.work, 0.6); stay(8); go(P.home, 0.7); stay(3); };
const flight = (to, hours) => go(to, hours, 0, 'FLYING');

for (const d of ['2026-01-05', '2026-01-06', '2026-01-07', '2026-01-08']) commute(d);
at('2026-01-17'); go(P.banqiao, 0.6); stay(3); go(P.jiufen, 1.4); stay(5); go(P.home, 1.3); stay(8);
for (const d of ['2026-02-03', '2026-02-04', '2026-02-05']) commute(d);
at('2026-03-13', 7); go(P.tpe, 1); stay(2); flight(P.hkg, 2); stay(0.7); go(P.central, 0.8); stay(20); go(P.mongkok, 0.5); stay(16); go(P.futian, 1.2); stay(12); go(P.nanshan, 0.6); stay(9); go(P.hkg, 1.6); stay(2.5); flight(P.tpe, 2); go(P.home, 1); stay(10);
for (const d of ['2026-04-07', '2026-04-08']) commute(d);
at('2026-05-01', 6); go(P.hualien, 2.4, 0.25); stay(4); go(P.taroko, 0.8); stay(5); go(P.hualien, 0.8); stay(12); go(P.taitung, 2.6, 0.1); stay(3); go(P.ludao, 0.9, 0.03, 'IN_FERRY'); stay(18); go(P.ludao2, 0.5, 0.3); stay(20); go(P.taitung, 0.9, 0.03, 'IN_FERRY'); stay(2); go(P.home, 5, 0.08); stay(9);
at('2026-07-10', 7); go(P.tainan, 1.9, 0.05); stay(20); go(P.zuoying, 0.7); stay(3); go(P.donggang, 0.8); stay(1); go(P.liuqiu, 0.5, 0.03, 'IN_FERRY'); stay(18); go(P.liuqiu2, 0.4, 0.4); stay(14); go(P.donggang, 0.6, 0.03, 'IN_FERRY'); go(P.zuoying, 0.8); stay(1); go(P.home, 2, 0.05); stay(10);
at('2026-09-18', 18); go(P.tpe, 1); stay(3); flight(P.ham, 16); stay(1); go(P.hamburg, 0.6); stay(22); go(P.speicher, 0.3, 0.3); stay(26); go(P.berlin, 2, 0.12); stay(48); go(P.hamburg, 2, 0.12); stay(14); go(P.ham, 0.6); stay(3); flight(P.tpe, 15); go(P.home, 1); stay(12);
at('2026-11-20', 6); go(P.tpe, 1); stay(2); flight(P.nrt, 3.2); stay(1); go(P.tokyo, 1.4); stay(20); go(P.asakusa, 0.6, 0.2); stay(22); go(P.kyoto, 2.4, 0.14); stay(30); go(P.osaka, 0.8); stay(18); go(P.kix, 1); stay(2.5); flight(P.tpe, 3); go(P.home, 1); stay(10);
for (const d of ['2026-12-01', '2026-12-02', '2026-12-03']) commute(d);
writeFileSync(resolve(import.meta.dirname, '../../public/recap/demo.json'), JSON.stringify({ semanticSegments: segments }));
console.log(`${segments.length} segments`);
