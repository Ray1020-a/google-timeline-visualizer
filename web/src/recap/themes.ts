import { countryName } from './places';
import { FONT, Stage, clamp, ease, inOut, noise } from './stage';
import type { MapPalette } from './basemap';
import type { RecapItem, RecapLayoutOptions } from './stage';

export type TrackId = 'morning' | 'nightdrive' | 'postcard' | 'arcade' | 'horizon';

export interface Theme {
  id: string;
  name: string;
  blurb: string;
  track: TrackId;
  swatch: [string, string, string];
  map: MapPalette;
  /** Draws at this many output pixels per art pixel, then snaps to `quantize`. */
  pixel?: number;
  quantize?: [number, number, number][];
  /** Colour treatment of the bare map, before the route goes on. */
  grade?: (s: Stage) => void;
  route: (s: Stage) => void;
  overlay: (s: Stage) => void;
}

const TAU = Math.PI * 2;

function dot(s: Stage, x: number, y: number, r: number, fill: string): void {
  s.c.beginPath(); s.c.arc(x, y, r, 0, TAU); s.c.fillStyle = fill; s.c.fill();
}
function box(s: Stage, x: number, y: number, w: number, h: number, r = 0): void {
  s.c.beginPath(); s.c.roundRect(x, y, w, h, r);
}
function veil(s: Stage, color: string, alpha: number): void {
  if (alpha <= 0) return;
  s.c.save(); s.c.globalAlpha = alpha; s.c.fillStyle = color; s.c.fillRect(0, 0, s.w, s.h); s.c.restore();
}
function vignette(s: Stage, color: string, strength: number): void {
  const g = s.c.createRadialGradient(s.w / 2, s.h / 2, Math.min(s.w, s.h) * 0.35, s.w / 2, s.h / 2, Math.hypot(s.w, s.h) * 0.56);
  g.addColorStop(0, `rgba(${color},0)`); g.addColorStop(1, `rgba(${color},${strength})`);
  s.c.fillStyle = g; s.c.fillRect(0, 0, s.w, s.h);
}
function layer(s: Stage, alpha: number, draw: () => void): void {
  if (alpha <= 0.003) return;
  s.c.save(); s.c.globalAlpha = alpha; draw(); s.c.restore();
}
/** The box the places list lives in, with room above for its heading. */
function recapBox(s: Stage, overrides: Partial<RecapLayoutOptions> & { top?: number; bottom?: number; side?: number }): RecapLayoutOptions {
  const wide = s.w > s.h;
  const side = (overrides.side ?? 100) * s.u + (wide ? (s.w - s.h) * 0.08 : 0);
  const top = s.h * (overrides.top ?? (wide ? 0.27 : 0.25));
  const bottom = s.h * (overrides.bottom ?? (wide ? 0.13 : 0.15));
  return {
    x: side, y: top, w: s.w - side * 2, h: s.h - top - bottom, size: 58, family: FONT.sans, weight: 500,
    headScale: 0.62, rowHeight: 1.45, gap: 0.6, pad: 0, ...overrides,
  };
}
function drawRecap(s: Stage, options: RecapLayoutOptions, draw: (item: RecapItem, shown: number, count: number) => void): void {
  const layout = s.layoutRecap(options);
  for (const item of layout.items) {
    const shown = s.reveal(item.order, layout.count);
    if (shown <= 0) continue;
    s.c.save(); s.c.globalAlpha *= shown; draw(item, shown, layout.count); s.c.restore();
  }
}
interface StatsStyle {
  family: string; weight: number; ink: string; accent: string; soft: string;
  /** Paints what the numbers sit on. The box is already sized to them. */
  back: (x: number, y: number, w: number, h: number) => void;
  write?: (text: string, x: number, y: number, size: number, align: CanvasTextAlign, max: number, color: string) => void;
  /** Replaces how a place name is set, for lettering that is not plain text. */
  name?: (text: string, x: number, y: number, max: number, age: number) => void;
  /** Appears at once instead of fading, for the pixel style. */
  hard?: boolean;
}
/** The opening card: title, how many places, and the three gone to most often. */
function drawStats(s: Stage, style: StatsStyle): void {
  const { c, u } = s; const { counties, abroad, top } = s.journey.summary;
  const write = style.write ?? ((text, x, y, size, align, max, color) => { s.fit(text, max, size, style.family, style.weight); c.fillStyle = color; s.write(text, x, y, align); });
  layer(s, style.hard ? Number(s.stats > 0.5) : s.stats, () => {
    const both = counties > 0 && abroad > 0;
    const middle = both ? 500 : 440;
    const w = 860 * u; const h = (middle + 210 + (top.length - 1) * 96) * u; const x = (s.w - w) / 2; const y = s.h * 0.48 - h / 2;
    style.back(x, y, w, h);
    write(s.texts.title, s.w / 2, y + 98 * u, 84 * u, 'center', w * 0.84, style.ink);
    write(s.texts.period, s.w / 2, y + 172 * u, 36 * u, 'center', w * 0.8, style.soft);
    // One line made of up to three pieces, centred as a whole.
    const lead = counties ? '去了' : ''; const number = String(counties || abroad); const unit = counties ? '個縣市' : '個國外城市';
    const measure = (text: string, size: number): number => { c.letterSpacing = '0px'; s.font(size * u, style.family, style.weight); return c.measureText(text).width; };
    const gap = 26 * u; const lw = lead ? measure(lead, 70) + gap : 0; const nw = measure(number, 190); const left = s.w / 2 - (lw + nw + gap + measure(unit, 70)) / 2;
    if (lead) write(lead, left, y + 348 * u, 70 * u, 'left', w, style.ink);
    write(number, left + lw + nw, y + 315 * u, 190 * u, 'right', w, style.accent);
    write(unit, left + lw + nw + gap, y + 348 * u, 70 * u, 'left', w, style.ink);
    if (both) write(`和 ${abroad} 個國外城市`, s.w / 2, y + 445 * u, 46 * u, 'center', w * 0.8, style.ink);
    const heading = top.every((place) => place.country === 'TW') ? '最常去的縣市' : counties ? '最常去的地方' : '最常去的城市';
    write(heading, s.w / 2, y + (middle + 40) * u, 44 * u, 'center', w * 0.8, style.soft);
    const nameWidth = Math.min(480 * u, Math.max(...top.map((place) => measure(place.name, 76)))); const start = s.w / 2 - (nameWidth + 90 * u) / 2;
    top.forEach((place, i) => {
      const row = y + (middle + 132 + i * 96) * u;
      write(String(i + 1), start + 20 * u, row, 56 * u, 'center', 90 * u, style.accent);
      if (style.name) style.name(place.name, start + 90 * u, row, nameWidth, s.time - i * 0.12); else write(place.name, start + 90 * u, row, 76 * u, 'left', nameWidth, style.ink);
    });
  });
}
const captionY = (s: Stage): number => s.h * (s.h > s.w * 1.3 ? 0.80 : 0.79);

/* 1 ------------------------------------------------------------ 古地圖 */
const INK = '#4a2f1b';
const atlas: Theme = {
  id: 'atlas', name: '古地圖', blurb: '羊皮紙、紅墨虛線與羅盤', track: 'postcard', swatch: ['#ead9b5', '#a63a24', '#4a2f1b'],
  map: { land: '#ecdcb8', water: '#cfc4a0', green: '#dccb9b', urban: '#e2cba0', road: '#c9ad7c', border: '#8a6a45', region: '#b89a6c', coast: '#8a6a45' },
  grade: (s) => vignette(s, '92,58,24', 0.5),
  route: (s) => {
    const { c, u } = s;
    s.footprints(INK, 2.2, 0.3);
    s.route(() => { c.lineWidth = 8 * u; c.strokeStyle = '#a63a24'; c.setLineDash([22 * u, 17 * u]); c.stroke(); });
    s.stops((p, name, _i, a) => {
      c.save(); c.globalAlpha = a; c.strokeStyle = '#a63a24'; c.lineWidth = 6 * u; c.lineCap = 'round';
      const r = 13 * u; c.beginPath(); c.moveTo(p.x - r, p.y - r); c.lineTo(p.x + r, p.y + r); c.moveTo(p.x + r, p.y - r); c.lineTo(p.x - r, p.y + r); c.stroke();
      if (!name) { c.restore(); return; }
      s.font(30 * u, FONT.hand); c.lineWidth = 6 * u; c.strokeStyle = 'rgba(236,220,184,.85)'; c.textAlign = 'left'; c.textBaseline = 'middle';
      c.strokeText(name, p.x + 22 * u, p.y - 18 * u); c.fillStyle = INK; s.write(name, p.x + 22 * u, p.y - 18 * u); c.restore();
    });
    c.save(); c.translate(s.marker.x, s.marker.y); c.fillStyle = INK; c.strokeStyle = '#f4e8cb'; c.lineWidth = 4 * u;
    c.rotate(s.marker.angle); c.beginPath(); c.moveTo(27 * u, 0); c.lineTo(-17 * u, 17 * u); c.lineTo(-8 * u, 0); c.lineTo(-17 * u, -17 * u); c.closePath(); c.stroke(); c.fill(); c.restore();
  },
  overlay: (s) => {
    const { c, u, w, h } = s;
    const frame = (inset: number, width: number): void => { c.lineWidth = width * u; c.strokeRect(inset * u, inset * u, w - inset * 2 * u, h - inset * 2 * u); };
    c.strokeStyle = INK; frame(26, 5); frame(38, 1.6);
    const compass = (x: number, y: number, r: number): void => {
      c.save(); c.translate(x, y); c.rotate(Math.sin(s.time * 0.9) * 0.05); c.strokeStyle = INK; c.lineWidth = 1.6 * u;
      c.beginPath(); c.arc(0, 0, r * 0.72, 0, TAU); c.stroke();
      for (let i = 0; i < 8; i += 1) {
        const long = i % 2 === 0; const l = long ? r : r * 0.58;
        c.fillStyle = i === 0 ? '#a63a24' : INK; c.beginPath(); c.moveTo(0, -l); c.lineTo(l * 0.13, -l * 0.18); c.lineTo(0, 0); c.lineTo(-l * 0.13, -l * 0.18); c.closePath(); c.fill(); c.rotate(TAU / 8);
      }
      c.restore();
    };
    const cartouche = (cy: number, width: number, height: number): void => {
      c.fillStyle = 'rgba(246,234,204,.95)'; c.strokeStyle = INK; const x = (w - width) / 2; const y = cy - height / 2; const n = 20 * u;
      const shape = (g: number): void => {
        c.beginPath(); c.moveTo(x + n + g, y + g); c.lineTo(x + width - n - g, y + g); c.quadraticCurveTo(x + width - n - g, y + n + g, x + width - g, y + n + g);
        c.lineTo(x + width - g, y + height - n - g); c.quadraticCurveTo(x + width - n - g, y + height - n - g, x + width - n - g, y + height - g); c.lineTo(x + n + g, y + height - g);
        c.quadraticCurveTo(x + n + g, y + height - n - g, x + g, y + height - n - g); c.lineTo(x + g, y + n + g); c.quadraticCurveTo(x + n + g, y + n + g, x + n + g, y + g); c.closePath();
      };
      shape(0); c.fill(); c.lineWidth = 4 * u; c.stroke(); shape(9 * u); c.lineWidth = 1.4 * u; c.stroke();
    };
    layer(s, s.intro, () => {
      cartouche(h * 0.46, 860 * u, 380 * u); c.fillStyle = INK;
      s.fit(s.texts.title, 740 * u, 108 * u, FONT.serif, 700, 0.06); s.write(s.texts.title, w / 2, h * 0.445, 'center');
      s.fit(s.texts.period, 700 * u, 36 * u, FONT.serif, 400, 0.12); s.write(s.texts.period, w / 2, h * 0.445 + 100 * u, 'center');
    });
    drawStats(s, { family: FONT.serif, weight: 700, ink: INK, accent: '#a63a24', soft: '#7a5638', back: (_x, y, bw, bh) => cartouche(y + bh / 2, bw, bh) });
    const cap = s.caption();
    layer(s, s.travel, () => {
      compass(w - 150 * u, 160 * u, 78 * u);
      c.fillStyle = INK; s.font(34 * u, FONT.serif); c.letterSpacing = `${3 * u}px`; s.write(s.date, 76 * u, 92 * u);
      if (!cap) return;
      const y = captionY(s); cartouche(y, 700 * u, 210 * u);
      layer(s, clamp(cap.age / 0.35 + 0.1), () => {
        c.fillStyle = INK; s.fit(cap.text, 580 * u, 92 * u, FONT.serif, 700, 0.1); s.write(cap.text, w / 2, y - 18 * u, 'center');
        s.font(30 * u, FONT.serif); c.letterSpacing = `${8 * u}px`; c.fillStyle = '#a63a24'; s.write(countryName(cap.country), w / 2, y + 62 * u, 'center');
      });
    });
    layer(s, s.finale, () => {
      veil(s, '#f1e4c3', 0.84 * s.finale); c.strokeStyle = INK; frame(26, 5); frame(38, 1.6);
      compass(w / 2, h * 0.1, 64 * u); c.fillStyle = INK;
      s.font(68 * u, FONT.serif, 700); c.letterSpacing = `${8 * u}px`; s.write('足跡所至', w / 2, h * 0.185, 'center');
      drawRecap(s, recapBox(s, { family: FONT.serif, weight: 600, center: true, centerY: true, gap: 0.8, headScale: 0.6 }), (item) => {
        if (item.kind === 'country') {
          c.fillStyle = '#a63a24'; s.font(item.size, FONT.serif, 600); c.letterSpacing = `${item.size * 0.25}px`; s.write(item.text, item.x + item.w / 2, item.y, 'center');
          const tw = c.measureText(item.text).width / 2 + 20 * u; c.strokeStyle = '#a63a24'; c.lineWidth = 1.6 * u;
          for (const d of [-1, 1]) { c.beginPath(); c.moveTo(item.x + item.w / 2 + d * tw, item.y); c.lineTo(item.x + item.w / 2 + d * (tw + 110 * u), item.y); c.stroke(); }
        } else { c.fillStyle = INK; s.font(item.size, FONT.serif, 600); s.write(item.text, item.x, item.y); }
      });
      c.fillStyle = INK; s.fit(s.totals.join('　'), w - 200 * u, 32 * u, FONT.serif); s.write(s.totals.join('　'), w / 2, h * 0.905, 'center');
    });
  },
};

/* 2 ------------------------------------------------------------ 霓虹 */
const glow = (s: Stage, color: string, blur: number, draw: () => void): void => {
  s.c.save(); s.c.shadowColor = color; s.c.shadowBlur = blur * s.u; draw(); draw(); s.c.restore();
};
const neon: Theme = {
  id: 'neon', name: '霓虹夜行', blurb: '發光軌跡穿過深夜城市', track: 'nightdrive', swatch: ['#0c0820', '#ff3d9a', '#35e6ff'],
  map: { land: '#0e0a24', water: '#070516', urban: '#171036', road: '#4a2f8f', minorRoad: '#2a1d58', border: '#6a4ad0', region: '#33246b', coast: '#3a2a86' },
  route: (s) => {
    const { c, u } = s;
    s.footprints('#7a5cff', 2.4, 0.5);
    const g = c.createLinearGradient(0, 0, s.w, s.h); g.addColorStop(0, '#35e6ff'); g.addColorStop(0.5, '#a06bff'); g.addColorStop(1, '#ff3d9a');
    s.route(() => {
      c.globalCompositeOperation = 'lighter'; c.strokeStyle = g;
      for (const [width, alpha] of [[44, 0.10], [24, 0.22], [11, 0.8]]) { c.lineWidth = width * u; c.globalAlpha = alpha; c.stroke(); }
      c.globalAlpha = 1; c.lineWidth = 3.4 * u; c.strokeStyle = '#fff'; c.stroke();
    });
    s.stops((p, _n, _i, a) => { c.save(); c.globalAlpha = a; c.strokeStyle = '#35e6ff'; c.lineWidth = 4 * u; c.shadowColor = '#35e6ff'; c.shadowBlur = 18 * u; c.beginPath(); c.arc(p.x, p.y, 13 * u, 0, TAU); c.stroke(); c.restore(); });
    const pulse = (s.time * 1.5) % 1; c.save(); c.globalAlpha = 1 - pulse; c.strokeStyle = '#ff3d9a'; c.lineWidth = 5 * u; c.beginPath(); c.arc(s.marker.x, s.marker.y, (16 + pulse * 62) * u, 0, TAU); c.stroke(); c.restore();
    glow(s, '#ff3d9a', 34, () => dot(s, s.marker.x, s.marker.y, 14 * u, '#fff'));
  },
  overlay: (s) => {
    const { c, u, w, h } = s;
    const shade = c.createLinearGradient(0, h * 0.62, 0, h); shade.addColorStop(0, 'rgba(7,5,22,0)'); shade.addColorStop(1, 'rgba(7,5,22,.92)'); c.fillStyle = shade; c.fillRect(0, h * 0.62, w, h * 0.38);
    const tube = (text: string, x: number, y: number, size: number, color: string, max: number, align: CanvasTextAlign = 'center'): void => {
      s.fit(text, max, size * u, FONT.round, 600, 0.06); glow(s, color, 38, () => { c.fillStyle = color; s.write(text, x, y, align); }); c.fillStyle = 'rgba(255,255,255,.88)'; s.write(text, x, y, align);
    };
    const flicker = s.time < 0.9 ? (noise(Math.floor(s.time * 24)) > 0.42 ? 1 : 0.25) : 1;
    layer(s, s.intro * flicker, () => {
      veil(s, '#070516', 0.45 * s.intro); tube(s.texts.title, w / 2, h * 0.46, 132, '#ff3d9a', w - 160 * u);
      tube(s.texts.period, w / 2, h * 0.46 + 128 * u, 42, '#35e6ff', w - 220 * u);
      c.strokeStyle = '#35e6ff'; c.lineWidth = 5 * u; glow(s, '#35e6ff', 24, () => { box(s, 70 * u, h * 0.46 - 160 * u, w - 140 * u, 370 * u, 46 * u); c.stroke(); });
    });
    drawStats(s, { family: FONT.round, weight: 600, ink: '#ff3d9a', accent: '#35e6ff', soft: '#35e6ff', back: (x, y, bw, bh) => { veil(s, '#070516', 0.6 * s.stats); c.strokeStyle = '#35e6ff'; c.lineWidth = 5 * u; glow(s, '#35e6ff', 24, () => { box(s, x, y, bw, bh, 46 * u); c.stroke(); }); }, write: (text, x, y, size, align, max, color) => tube(text, x, y, size / u, color, max, align) });
    const cap = s.caption();
    layer(s, s.travel, () => {
      tube(s.date, 72 * u, 100 * u, 38, '#35e6ff', 500 * u, 'left');
      if (!cap) return; const y = captionY(s);
      const on = cap.age < 0.4 ? (noise(Math.floor(cap.age * 30) + cap.index) > 0.35 ? 1 : 0.2) : 1;
      layer(s, on, () => { tube(cap.text, w / 2, y, cap.moving ? 92 : 136, '#ff3d9a', w - 160 * u); tube(countryName(cap.country), w / 2, y + 112 * u, 38, '#35e6ff', w * 0.6); });
    });
    layer(s, s.finale, () => {
      veil(s, '#070516', 0.8 * s.finale); tube('今晚的城市，都亮過', w / 2, h * 0.15, 64, '#ff3d9a', w - 160 * u);
      drawRecap(s, recapBox(s, { family: FONT.round, weight: 600, center: true, centerY: true, gap: 0.45, pad: 0.42, rowHeight: 1.75, headScale: 0.62, size: 54 }), (item) => {
        if (item.kind === 'country') tube(item.text, item.x + item.w / 2, item.y, item.size / u, '#35e6ff', item.w);
        else {
          c.strokeStyle = ['#ff3d9a', '#a06bff', '#35e6ff'][item.order % 3]; c.lineWidth = 3 * u; c.shadowColor = c.strokeStyle; c.shadowBlur = 16 * u;
          box(s, item.x, item.y - item.size * 0.72, item.w, item.size * 1.44, item.size * 0.72); c.stroke(); c.fillStyle = '#fff'; s.font(item.size, FONT.round, 600); s.write(item.text, item.x + item.w / 2, item.y, 'center');
        }
      });
      const line = s.totals.join(' ／ '); tube(line, w / 2, h * 0.91, 32, '#35e6ff', w - 160 * u);
    });
    c.save(); c.globalAlpha = 0.09; c.fillStyle = '#000'; for (let y = 0; y < h; y += 6 * u) c.fillRect(0, y, w, 2.4 * u); c.restore();
  },
};

/* 3 ------------------------------------------------------------ 旅行手帳 */
const TAPE = ['#ffc9b5', '#bfe0d2', '#ffe39a', '#c9d4f5'];
const scrapbook: Theme = {
  id: 'scrapbook', name: '旅行手帳', blurb: '紙膠帶、蠟筆線與郵票', track: 'morning', swatch: ['#fdf6e9', '#f0785a', '#7fb8a4'],
  map: { land: '#fbf2df', water: '#c4e1e4', green: '#d9e8c4', urban: '#f6e3cb', road: '#eed2ac', border: '#cda98a', region: '#e4cdb1', coast: '#9fcbd0', roadScale: 1.2 },
  route: (s) => {
    const { c, u } = s;
    s.footprints('#f0a58d', 4, 0.45);
    s.route(() => { c.strokeStyle = '#fffaf0'; c.lineWidth = 22 * u; c.stroke(); c.strokeStyle = '#f0785a'; c.lineWidth = 12 * u; c.setLineDash([1, 25 * u]); c.stroke(); c.lineWidth = 5 * u; c.setLineDash([]); c.globalAlpha = 0.45; c.stroke(); });
    s.stops((p, name, i, a) => {
      c.save(); c.translate(p.x, p.y); c.scale(a, a); c.fillStyle = '#7fb8a4'; c.beginPath(); c.moveTo(0, 0); c.bezierCurveTo(-34 * u, -34 * u, -20 * u, -68 * u, 0, -68 * u); c.bezierCurveTo(20 * u, -68 * u, 34 * u, -34 * u, 0, 0); c.fill(); dot(s, 0, -43 * u, 9 * u, '#fff');
      if (!name) { c.restore(); return; }
      c.rotate((noise(i) - 0.5) * 0.12); s.font(31 * u, FONT.hand, 600); const tw = c.measureText(name).width + 26 * u; c.fillStyle = '#fffaf0'; c.shadowColor = 'rgba(90,60,40,.25)'; c.shadowBlur = 8 * u; c.fillRect(26 * u, -70 * u, tw, 46 * u); c.shadowBlur = 0; c.fillStyle = '#5c4436'; s.write(name, 39 * u, -46 * u); c.restore();
    });
    dot(s, s.marker.x, s.marker.y, 25 * u, '#fff'); dot(s, s.marker.x, s.marker.y, 17 * u, '#f0785a'); dot(s, s.marker.x - 5 * u, s.marker.y - 5 * u, 5 * u, '#ffd9cc');
  },
  overlay: (s) => {
    const { c, u, w, h } = s;
    const tape = (x: number, y: number, tw: number, th: number, color: string, angle: number, content: () => void): void => {
      c.save(); c.translate(x, y); c.rotate(angle); c.shadowColor = 'rgba(90,60,40,.28)'; c.shadowBlur = 16 * u; c.shadowOffsetY = 6 * u; c.fillStyle = color; c.beginPath(); c.moveTo(-tw / 2, -th / 2);
      c.lineTo(tw / 2, -th / 2); for (let i = 1; i <= 8; i += 1) c.lineTo(tw / 2 + (i % 2 ? 9 * u : 0), -th / 2 + (th * i) / 8); c.lineTo(-tw / 2, th / 2); for (let i = 7; i >= 0; i -= 1) c.lineTo(-tw / 2 - (i % 2 ? 9 * u : 0), -th / 2 + (th * i) / 8); c.closePath(); c.fill();
      c.shadowColor = 'transparent'; c.save(); c.clip(); c.strokeStyle = 'rgba(255,255,255,.38)'; c.lineWidth = 13 * u; for (let i = -tw; i < tw; i += 44 * u) { c.beginPath(); c.moveTo(i, th / 2); c.lineTo(i + th, -th / 2); c.stroke(); } c.restore(); content(); c.restore();
    };
    layer(s, s.intro, () => {
      const y = h * 0.46; c.save(); c.translate(w / 2, y); c.rotate(-0.035 + (1 - ease(s.time / 0.7)) * 0.12); c.shadowColor = 'rgba(90,60,40,.35)'; c.shadowBlur = 40 * u; c.fillStyle = '#fffdf6'; c.fillRect(-430 * u, -250 * u, 860 * u, 500 * u); c.shadowBlur = 0;
      c.strokeStyle = '#dfeaf0'; c.lineWidth = 2 * u; for (let i = -190; i < 240; i += 54) { c.beginPath(); c.moveTo(-430 * u, i * u); c.lineTo(430 * u, i * u); c.stroke(); }
      c.fillStyle = '#5c4436'; s.fit(s.texts.title, 740 * u, 118 * u, FONT.hand, 700); s.write(s.texts.title, 0, -16 * u, 'center'); c.fillStyle = '#f0785a'; s.fit(s.texts.period, 700 * u, 42 * u, FONT.hand, 600); s.write(s.texts.period, 0, 100 * u, 'center'); c.restore();
      tape(w / 2, y - 252 * u, 300 * u, 72 * u, TAPE[2], 0.03, () => undefined);
    });
    drawStats(s, { family: FONT.hand, weight: 700, ink: '#5c4436', accent: '#f0785a', soft: '#5f9a86', back: (x, y, bw, bh) => { c.save(); c.shadowColor = 'rgba(90,60,40,.35)'; c.shadowBlur = 40 * u; c.fillStyle = '#fffdf6'; c.fillRect(x, y, bw, bh); c.restore(); tape(w / 2, y, 300 * u, 66 * u, TAPE[1], -0.03, () => undefined); } });
    const cap = s.caption();
    layer(s, s.travel, () => {
      tape(210 * u, 104 * u, 300 * u, 66 * u, TAPE[1], -0.04, () => { c.fillStyle = '#4c4a3c'; s.font(35 * u, FONT.hand, 600); s.write(s.date, 0, 2 * u, 'center'); });
      if (!cap) return; const pop = ease(cap.age / 0.4); const tilt = (noise(cap.index + 7) - 0.5) * 0.09;
      s.fit(cap.text, 760 * u, 110 * u, FONT.hand, 700, 0.05); const tw = c.measureText(cap.text).width + 150 * u; const y = captionY(s);
      tape(w / 2, y, Math.max(360 * u, tw), 172 * u, TAPE[cap.index % 4], tilt + (1 - pop) * 0.15, () => { c.globalAlpha *= pop; c.fillStyle = '#5c4436'; s.fit(cap.text, 760 * u, 110 * u, FONT.hand, 700, 0.05); s.write(cap.text, 0, 5 * u, 'center'); });
      c.save(); c.translate(w / 2 + Math.max(180 * u, tw / 2) - 40 * u, y - 100 * u); c.rotate(0.1); c.strokeStyle = '#d2543a'; c.fillStyle = '#d2543a'; c.lineWidth = 4 * u; s.font(30 * u, FONT.hand, 700); c.letterSpacing = '0px'; const cw = c.measureText(countryName(cap.country)).width + 34 * u; c.save(); c.fillStyle = 'rgba(255,250,240,.92)'; box(s, -cw / 2, -27 * u, cw, 54 * u, 27 * u); c.fill(); c.stroke(); c.restore(); s.write(countryName(cap.country), 0, 1 * u, 'center'); c.restore();
    });
    layer(s, s.finale, () => {
      veil(s, '#fdf6e9', 0.8 * s.finale); tape(w / 2, h * 0.14, 640 * u, 124 * u, TAPE[0], -0.02, () => { c.fillStyle = '#5c4436'; s.font(70 * u, FONT.hand, 700); s.write('這些地方，我去過', 0, 4 * u, 'center'); });
      drawRecap(s, recapBox(s, { family: FONT.hand, weight: 700, center: true, centerY: true, size: 54, gap: 0.42, pad: 0.45, rowHeight: 1.95, headScale: 0.68 }), (item, shown) => {
        if (item.kind === 'country') { c.fillStyle = '#d2543a'; s.font(item.size, FONT.hand, 700); s.write(`～ ${item.text} ～`, item.x + item.w / 2, item.y, 'center'); return; }
        c.translate(item.x + item.w / 2, item.y); c.rotate((noise(item.order) - 0.5) * 0.08); c.scale(1.35 - 0.35 * shown, 1.35 - 0.35 * shown); const hh = item.size * 1.55;
        c.fillStyle = '#fffdf6'; c.shadowColor = 'rgba(90,60,40,.3)'; c.shadowBlur = 10 * u; c.fillRect(-item.w / 2, -hh / 2, item.w, hh); c.shadowBlur = 0; c.fillStyle = '#fdf1dc'; const r = 5 * u;
        c.globalCompositeOperation = 'source-over'; for (let x = -item.w / 2 + r * 1.6; x < item.w / 2; x += r * 3.2) { dot(s, x, -hh / 2, r, '#f3e6cf'); dot(s, x, hh / 2, r, '#f3e6cf'); }
        c.strokeStyle = ['#f0785a', '#7fb8a4', '#e3b23c', '#7f95d6'][item.order % 4]; c.lineWidth = 3 * u; c.strokeRect(-item.w / 2 + 9 * u, -hh / 2 + 9 * u, item.w - 18 * u, hh - 18 * u); c.fillStyle = '#5c4436'; s.font(item.size, FONT.hand, 700); s.write(item.text, 0, 2 * u, 'center');
      });
      c.fillStyle = '#7a5c4a'; s.fit(s.totals.join('・'), w - 180 * u, 36 * u, FONT.hand, 600); s.write(s.totals.join('・'), w / 2, h * 0.905, 'center');
    });
  },
};

/* 4 ------------------------------------------------------------ 極簡 */
const minimal: Theme = {
  id: 'minimal', name: '極簡白', blurb: '大字、留白、一顆紅點', track: 'horizon', swatch: ['#f7f7f5', '#111111', '#ff3b1f'],
  map: { land: '#f7f7f5', water: '#e6e8ea', road: '#e2e2de', border: '#b9b9b4', region: '#dcdcd7' },
  route: (s) => {
    const { c, u } = s; s.footprints('#111', 1.8, 0.16); s.route(() => { c.strokeStyle = '#111'; c.lineWidth = 6 * u; c.stroke(); });
    s.stops((p, _n, _i, a) => { dot(s, p.x, p.y, 12 * u * a, '#111'); dot(s, p.x, p.y, 6 * u * a, '#f7f7f5'); }); dot(s, s.marker.x, s.marker.y, 23 * u, '#ff3b1f');
  },
  overlay: (s) => {
    const { c, u, w, h } = s; const m = 80 * u;
    const shade = c.createLinearGradient(0, h * 0.6, 0, h); shade.addColorStop(0, 'rgba(247,247,245,0)'); shade.addColorStop(0.75, 'rgba(247,247,245,.94)'); layer(s, 1 - Math.max(s.intro, s.stats), () => { c.fillStyle = shade; c.fillRect(0, h * 0.6, w, h * 0.4); });
    layer(s, s.intro, () => {
      veil(s, '#f7f7f5', 0.9 * s.intro); c.fillStyle = '#111'; const slide = (1 - ease(s.time / 0.8)) * 60 * u; s.fit(s.texts.title, w - m * 2, 176 * u, FONT.sans, 700, -0.02); s.write(s.texts.title, m, h * 0.47 + slide);
      s.font(38 * u, FONT.sans); c.letterSpacing = '0px'; c.fillStyle = '#777'; s.write(s.texts.period, m, h * 0.47 + 140 * u + slide); c.fillStyle = '#ff3b1f'; c.fillRect(m, h * 0.47 - 160 * u, 110 * u * ease(s.time / 0.9), 10 * u);
    });
    drawStats(s, { family: FONT.sans, weight: 700, ink: '#111', accent: '#ff3b1f', soft: '#777', back: () => veil(s, '#f7f7f5', 0.92 * s.stats) });
    const cap = s.caption();
    layer(s, s.travel, () => {
      c.fillStyle = '#111'; s.font(32 * u, FONT.sans, 500); c.letterSpacing = `${1.5 * u}px`; s.write(s.date, m, 100 * u);
      if (!cap) return; const y = captionY(s) + 24 * u; const rise = (1 - ease(cap.age / 0.5)) * 46 * u;
      c.save(); c.beginPath(); c.rect(0, y - 120 * u, w, 210 * u); c.clip(); c.globalAlpha *= clamp(cap.age / 0.25 + 0.05); s.fit(cap.text, w - m * 2, (cap.moving ? 110 : 190) * u, FONT.sans, 700, -0.02); s.write(cap.text, m, y + rise); c.restore();
      c.letterSpacing = '0px'; s.font(36 * u, FONT.sans, 500); c.fillStyle = '#777'; s.write(countryName(cap.country), m + 4 * u, y + 118 * u);
    });
    layer(s, s.finale, () => {
      veil(s, '#f7f7f5', 0.93 * s.finale); c.fillStyle = '#ff3b1f'; c.fillRect(m, h * 0.1, 110 * u, 10 * u);
      const opts = recapBox(s, { side: 80, top: 0.15, bottom: 0.17, size: 96, weight: 700, headScale: 0.36, rowHeight: 1.22, gap: 0.34 }); opts.x = m; opts.w = w - m * 2;
      drawRecap(s, opts, (item, shown) => { c.fillStyle = item.kind === 'country' ? '#8a8a86' : '#111'; s.font(item.size, FONT.sans, item.kind === 'country' ? 500 : 700); s.write(item.text, item.x, item.y + (1 - shown) * 24 * u); });
      c.fillStyle = '#111'; s.fit(s.totals.join('　'), w - m * 2, 36 * u, FONT.sans, 500); s.write(s.totals.join('　'), m, h * 0.895);
    });
  },
};

/* 5 ------------------------------------------------------------ 底片 */
const film: Theme = {
  id: 'film', name: '底片時光', blurb: '褪色、漏光與橘色日期', track: 'postcard', swatch: ['#c9b48f', '#ff8a2a', '#2b211a'],
  map: { land: '#d9c9a4', water: '#7fa09a', green: '#a9ad7c', urban: '#cdb58c', road: '#f0e2c0', minorRoad: '#e3d2ab', border: '#8d6f4f', region: '#b7a27b', building: '#c4ab82' },
  grade: (s) => {
    const { c, w, h, u } = s; c.save(); c.globalCompositeOperation = 'soft-light'; c.fillStyle = 'rgba(255,150,70,.35)'; c.fillRect(0, 0, w, h); c.restore();
    const drift = Math.sin(s.time * 0.55) * 0.5 + 0.5; c.save(); c.globalCompositeOperation = 'screen'; const leak = c.createRadialGradient(w * (0.95 + drift * 0.1), h * (0.15 + drift * 0.3), 0, w, h * 0.3, 760 * u); leak.addColorStop(0, `rgba(255,110,40,${0.45 + drift * 0.2})`); leak.addColorStop(1, 'rgba(255,110,40,0)'); c.fillStyle = leak; c.fillRect(0, 0, w, h); c.restore();
  },
  route: (s) => {
    const { c, u } = s; s.footprints('#fff3d6', 3, 0.45); s.route(() => { c.strokeStyle = 'rgba(43,33,26,.35)'; c.lineWidth = 17 * u; c.stroke(); c.strokeStyle = '#fff6e0'; c.lineWidth = 9 * u; c.stroke(); });
    s.stops((p, _n, _i, a) => { dot(s, p.x, p.y, 14 * u * a, '#2b211a'); dot(s, p.x, p.y, 8 * u * a, '#fff6e0'); }); dot(s, s.marker.x, s.marker.y, 25 * u, '#fff6e0'); dot(s, s.marker.x, s.marker.y, 16 * u, '#e2532b');
  },
  overlay: (s) => {
    const { c, u, w, h } = s; vignette(s, '30,18,8', 0.72);
    const stamp = (text: string, x: number, y: number, size: number, align: CanvasTextAlign, max: number): void => { s.fit(text, max, size * u, FONT.mono, 600, 0.06); c.save(); c.shadowColor = '#ff5a14'; c.shadowBlur = 16 * u; c.fillStyle = '#ffa24a'; s.write(text, x, y, align); c.restore(); };
    layer(s, s.intro, () => { veil(s, '#1a120c', 0.5 * s.intro); c.fillStyle = '#fff1d8'; s.fit(s.texts.title, w - 300 * u, 124 * u, FONT.serif, 700, 0.08); s.write(s.texts.title, w / 2, h * 0.46, 'center'); stamp(s.texts.period, w / 2, h * 0.46 + 122 * u, 40, 'center', w - 300 * u); });
    drawStats(s, { family: FONT.serif, weight: 700, ink: '#fff1d8', accent: '#ffa24a', soft: '#e0c79e', back: () => veil(s, '#1a120c', 0.72 * s.stats) });
    const cap = s.caption();
    layer(s, s.travel, () => {
      if (!cap) return; const y = captionY(s); layer(s, clamp(cap.age / 0.3 + 0.1), () => { c.save(); c.shadowColor = 'rgba(20,10,0,.8)'; c.shadowBlur = 26 * u; c.fillStyle = '#fff6e4'; s.fit(cap.text, w - 320 * u, (cap.moving ? 84 : 118) * u, FONT.serif, 700, 0.1); s.write(cap.text, 138 * u, y - 20 * u); s.font(36 * u, FONT.serif, 500); c.letterSpacing = `${6 * u}px`; s.write(countryName(cap.country), 142 * u, y + 66 * u); c.restore(); });
      stamp(s.date.replace(/^20/, "'").replaceAll('.', ' '), w - 138 * u, h * 0.915, 48, 'right', 500 * u);
    });
    layer(s, s.finale, () => {
      veil(s, '#1a120c', 0.8 * s.finale); c.fillStyle = '#fff1d8'; s.font(62 * u, FONT.serif, 700); c.letterSpacing = `${10 * u}px`; s.write('這一卷，拍到了', w / 2, h * 0.15, 'center');
      const opts = recapBox(s, { side: 150, family: FONT.serif, weight: 600, centerY: true, size: 58, gap: 0.75, headScale: 0.6 });
      drawRecap(s, opts, (item) => { if (item.kind === 'country') { stamp(`▸ ${item.text}`, item.x, item.y, item.size / u, 'left', item.w); } else { c.fillStyle = '#fff1d8'; s.font(item.size, FONT.serif, 600); s.write(item.text, item.x, item.y); } });
      stamp(s.totals.join('  '), w / 2, h * 0.905, 32, 'center', w - 300 * u);
    });
    // The film gate: perforations run past while travelling, and settle for the list.
    const band = 74 * u; c.fillStyle = '#120c08'; c.fillRect(0, 0, band, h); c.fillRect(w - band, 0, band, h); const pitch = 78 * u; const roll = ((s.time < s.journey.recapAt ? s.time : s.journey.recapAt) * 130 * u) % pitch; c.fillStyle = '#efe2c8';
    for (let y = -pitch + roll; y < h + pitch; y += pitch) for (const x of [band * 0.27, w - band * 0.73]) { box(s, x, y, band * 0.46, 42 * u, 9 * u); c.fill(); }
    c.save(); c.globalAlpha = 0.13; const frame = Math.floor(s.time * 15); for (let i = 0; i < 420; i += 1) { const n = noise(i * 1.7 + frame * 13.3); c.fillStyle = n > 0.5 ? '#fff' : '#000'; c.fillRect(noise(i + frame * 3.1) * w, noise(i * 2.3 + frame * 7.7) * h, (2 + n * 3) * u, (2 + n * 3) * u); } c.globalAlpha = 0.2; const scratch = noise(frame * 0.21) * w; if (noise(frame) > 0.6) { c.fillStyle = '#fff'; c.fillRect(scratch, 0, 1.8 * u, h); } c.restore();
  },
};

/* 6 ------------------------------------------------------------ 8-bit */
const pixel: Theme = {
  id: 'pixel', name: '像素冒險', blurb: '8-bit 地圖和對話框', track: 'arcade', swatch: ['#5fbf5f', '#3f7fe0', '#ffd83d'], pixel: 4,
  quantize: [[20, 20, 36], [248, 248, 248], [79, 176, 92], [126, 206, 110], [58, 120, 214], [92, 160, 240], [255, 214, 64], [228, 64, 56], [222, 190, 130], [150, 104, 66], [120, 124, 150], [44, 60, 128]],
  map: { land: '#7ece6e', water: '#3a78d6', green: '#4fb05c', urban: '#debe82', road: '#debe82', border: '#966842', region: '#4fb05c', coast: '#5ca0f0', roadScale: 1.6 },
  route: (s) => {
    const { c, u } = s; s.footprints('#966842', 5, 0.9); s.route(() => { c.lineCap = 'butt'; c.strokeStyle = '#141424'; c.lineWidth = 21 * u; c.stroke(); c.strokeStyle = '#ffd640'; c.lineWidth = 12 * u; c.stroke(); });
    s.stops((p) => { c.fillStyle = '#141424'; c.fillRect(p.x - 4 * u, p.y - 60 * u, 9 * u, 60 * u); c.fillStyle = '#e44038'; c.fillRect(p.x + 5 * u, p.y - 60 * u, 34 * u, 24 * u); });
    // A tiny traveller, hopping between two frames.
    const hop = Math.floor(s.time * 6) % 2; const g = 10 * u; const x = Math.round(s.marker.x - g * 4); const y = Math.round(s.marker.y - g * 9 - hop * g * 0.6);
    const art = ['..rrrr..', '.rrrrrr.', '..ssks..', '..ssss..', '.bbbbbb.', 's.bbbb.s', '..bbbb..', hop ? '..k..k..' : '.k....k.']; const ink: Record<string, string> = { r: '#e44038', s: '#debe82', k: '#141424', b: '#2c3c80' };
    c.fillStyle = '#f8f8f8'; c.fillRect(x + g, y - g * 0.5, g * 6, g * 8.6); art.forEach((row, j) => [...row].forEach((ch, i) => { if (ink[ch]) { c.fillStyle = ink[ch]; c.fillRect(x + i * g, y + j * g, g + 0.5, g + 0.5); } }));
  },
  overlay: (s) => {
    const { c, u, w, h } = s;
    const panel = (x: number, y: number, pw: number, ph: number): void => { c.fillStyle = '#f8f8f8'; c.fillRect(x, y, pw, ph); c.fillStyle = '#141424'; c.fillRect(x + 8 * u, y + 8 * u, pw - 16 * u, ph - 16 * u); };
    const typed = (text: string, age: number): string => [...text].slice(0, Math.ceil(Math.max(0, age) * 16)).join('');
    layer(s, s.intro > 0.5 ? 1 : 0, () => { panel(70 * u, h * 0.46 - 200 * u, w - 140 * u, 400 * u); c.fillStyle = '#ffd640'; s.fit(s.texts.title, w - 260 * u, 116 * u, FONT.sans, 700); s.write(s.texts.title, w / 2, h * 0.46 - 50 * u, 'center'); c.fillStyle = '#f8f8f8'; s.fit(s.texts.period, w - 260 * u, 52 * u, FONT.sans, 600); s.write(s.texts.period, w / 2, h * 0.46 + 55 * u, 'center'); if (Math.floor(s.time * 3) % 2 === 0) { s.font(48 * u, FONT.sans, 700); c.fillStyle = '#5ca0f0'; s.write('▶ 出發', w / 2, h * 0.46 + 135 * u, 'center'); } });
    drawStats(s, { family: FONT.sans, weight: 700, ink: '#f8f8f8', accent: '#ffd640', soft: '#5ca0f0', back: panel, hard: true });
    const cap = s.caption();
    layer(s, s.travel > 0.5 ? 1 : 0, () => {
      panel(40 * u, 40 * u, 420 * u, 96 * u); c.fillStyle = '#f8f8f8'; s.font(50 * u, FONT.sans, 700); s.write(s.date, 250 * u, 89 * u, 'center');
      if (!cap) return; const y = captionY(s) - 70 * u; panel(50 * u, y - 80 * u, w - 100 * u, 260 * u); c.fillStyle = '#5ca0f0'; s.font(52 * u, FONT.sans, 700); s.write(countryName(cap.country), 104 * u, y - 18 * u); c.fillStyle = '#f8f8f8'; const text = cap.moving ? cap.text : `抵達 ${cap.text}！`; s.fit(text, w - 220 * u, 92 * u, FONT.sans, 700); s.write(typed(text, cap.age), 104 * u, y + 88 * u);
    });
    layer(s, s.finale > 0.5 ? 1 : 0, () => {
      panel(40 * u, h * 0.06, w - 80 * u, h * 0.88); c.fillStyle = '#ffd640'; s.font(84 * u, FONT.sans, 700); s.write('全破！走過的關卡', w / 2, h * 0.13, 'center');
      drawRecap(s, recapBox(s, { side: 110, top: 0.2, bottom: 0.17, weight: 700, size: 66, headScale: 0.86, gap: 0.6 }), (item) => { c.globalAlpha = 1; c.fillStyle = item.kind === 'country' ? '#5ca0f0' : '#f8f8f8'; s.font(item.size, FONT.sans, 700); s.write(item.kind === 'country' ? `★ ${item.text}` : item.text, item.x, item.y); });
      c.fillStyle = '#7ece6e'; const line = s.totals.slice(0, 3).join(' '); s.fit(line, w - 200 * u, 52 * u, FONT.sans, 700); s.write(line, w / 2, h * 0.885, 'center');
    });
  },
};

/* 7 ------------------------------------------------------------ 藍圖 */
const blueprint: Theme = {
  id: 'blueprint', name: '工程藍圖', blurb: '方格、座標與標題欄', track: 'horizon', swatch: ['#14418b', '#ffffff', '#8fc1ff'],
  map: { land: '#17499a', water: '#123c82', road: '#3f74c6', minorRoad: '#2b5fb1', border: '#b9d6ff', region: '#5b8cd8', coast: '#9cc4ff', building: '#2458ab' },
  grade: (s) => { const { c, u, w, h } = s; const step = 54 * u; c.strokeStyle = 'rgba(200,225,255,.13)'; c.lineWidth = 1.2 * u; c.beginPath(); for (let x = (w / 2) % step; x < w; x += step) { c.moveTo(x, 0); c.lineTo(x, h); } for (let y = (h / 2) % step; y < h; y += step) { c.moveTo(0, y); c.lineTo(w, y); } c.stroke(); },
  route: (s) => {
    const { c, u, w, h } = s; s.footprints('#cfe3ff', 1.8, 0.5); s.route(() => { c.strokeStyle = '#fff'; c.lineWidth = 5 * u; c.stroke(); });
    s.stops((p, name, i, a) => { c.save(); c.globalAlpha = a; c.strokeStyle = '#fff'; c.fillStyle = '#fff'; c.lineWidth = 2.4 * u; c.beginPath(); c.arc(p.x, p.y, 15 * u, 0, TAU); if (!name) { c.stroke(); c.restore(); return; } c.moveTo(p.x + 11 * u, p.y - 11 * u); c.lineTo(p.x + 46 * u, p.y - 46 * u); c.lineTo(p.x + 128 * u, p.y - 46 * u); c.stroke(); s.font(27 * u, FONT.mono); s.write(`${String(i + 1).padStart(2, '0')} ${name}`, p.x + 50 * u, p.y - 64 * u); c.restore(); });
    const { x, y } = s.marker; c.save(); c.strokeStyle = 'rgba(255,255,255,.4)'; c.lineWidth = 1.6 * u; c.setLineDash([16 * u, 10 * u]); c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); c.restore(); c.strokeStyle = '#ffd84d'; c.lineWidth = 5 * u; c.beginPath(); c.arc(x, y, 24 * u, 0, TAU); c.stroke(); dot(s, x, y, 8 * u, '#ffd84d');
  },
  overlay: (s) => {
    const { c, u, w, h } = s; const m = 40 * u; c.strokeStyle = '#dbe9ff'; c.lineWidth = 3 * u; c.strokeRect(m, m, w - m * 2, h - m * 2);
    const cell = (x: number, y: number, cw: number, ch: number, label: string, value: string, size: number): void => { c.strokeStyle = '#dbe9ff'; c.lineWidth = 2.4 * u; c.strokeRect(x, y, cw, ch); c.fillStyle = '#9cc4ff'; s.font(22 * u, FONT.mono); c.letterSpacing = '0px'; s.write(label, x + 16 * u, y + 26 * u); c.fillStyle = '#fff'; s.fit(value, cw - 40 * u, size * u, FONT.sans, 600); s.write(value, x + 18 * u, y + ch / 2 + 16 * u); };
    layer(s, s.intro, () => {
      veil(s, '#123c82', 0.72 * s.intro); const grow = ease(s.time / 0.9); const half = (w / 2 - 110 * u) * grow; const y = h * 0.46; c.strokeStyle = '#fff'; c.lineWidth = 2.4 * u; c.beginPath(); c.moveTo(w / 2 - half, y + 105 * u); c.lineTo(w / 2 + half, y + 105 * u); for (const d of [-1, 1]) { c.moveTo(w / 2 + d * half, y + 85 * u); c.lineTo(w / 2 + d * half, y + 125 * u); } c.stroke();
      c.fillStyle = '#fff'; s.fit(s.texts.title, w - 260 * u, 128 * u, FONT.sans, 300, 0.06); s.write(s.texts.title, w / 2, y, 'center'); s.fit(s.texts.period, w - 260 * u, 36 * u, FONT.mono); s.write(s.texts.period, w / 2, y + 160 * u, 'center');
    });
    drawStats(s, { family: FONT.sans, weight: 400, ink: '#fff', accent: '#ffd84d', soft: '#9cc4ff', back: (x, y, bw, bh) => { veil(s, '#123c82', 0.72 * s.stats); c.strokeStyle = '#dbe9ff'; c.lineWidth = 2.4 * u; c.strokeRect(x, y, bw, bh); } });
    const cap = s.caption();
    layer(s, s.travel, () => {
      if (!cap) return; const bh = 230 * u; const y = h - m - bh; c.fillStyle = 'rgba(18,60,130,.93)'; c.fillRect(m, y, w - m * 2, bh); const bw = w - m * 2; const left = bw * 0.66;
      cell(m, y, left, bh, '地點', '', 10); layer(s, clamp(cap.age / 0.25 + 0.1), () => { c.fillStyle = '#fff'; s.fit(cap.text, left - 60 * u, 104 * u, FONT.sans, 500, 0.04); s.write(cap.text, m + 26 * u, y + bh / 2 + 16 * u); });
      cell(m + left, y, bw - left, bh / 2, '國家／地區', countryName(cap.country), 40); cell(m + left, y + bh / 2, bw - left, bh / 2, '日期', s.date, 36);
      const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * (s.pose.y + (s.marker.y - h / 2) / (Math.min(w, h) / s.pose.span))))) * 180) / Math.PI; const lon = ((((s.pose.x + (s.marker.x - w / 2) / (Math.min(w, h) / s.pose.span)) * 360) % 360) + 360) % 360 - 180;
      c.fillStyle = '#ffd84d'; s.font(28 * u, FONT.mono); c.letterSpacing = '0px'; const coordinate = `${Math.abs(lat).toFixed(3)}°${lat >= 0 ? 'N' : 'S'} ${Math.abs(lon).toFixed(3)}°${lon >= 0 ? 'E' : 'W'}`; s.write(coordinate, m + 26 * u, m + 42 * u);
    });
    layer(s, s.finale, () => {
      veil(s, '#123c82', 0.86 * s.finale); c.strokeStyle = '#dbe9ff'; c.lineWidth = 3 * u; c.strokeRect(m, m, w - m * 2, h - m * 2); c.fillStyle = '#fff'; s.font(64 * u, FONT.sans, 300); c.letterSpacing = `${8 * u}px`; s.write('足跡總圖', m + 40 * u, h * 0.115);
      const opts = recapBox(s, { side: 90, top: 0.18, bottom: 0.2, family: FONT.sans, weight: 400, size: 58, headScale: 0.56, gap: 0.8, rowHeight: 1.4 }); let number = 0;
      drawRecap(s, opts, (item, shown) => { if (item.kind === 'country') { c.strokeStyle = '#9cc4ff'; c.lineWidth = 1.8 * u; c.beginPath(); c.moveTo(item.x, item.y + item.size * 0.75); c.lineTo(item.x + item.w * shown, item.y + item.size * 0.75); c.stroke(); c.fillStyle = '#ffd84d'; s.font(item.size, FONT.mono); s.write(`${String(number += 1).padStart(2, '0')} ${item.text}`, item.x, item.y); } else { c.fillStyle = '#fff'; s.font(item.size, FONT.sans, 400); s.write(item.text, item.x, item.y); } });
      const y = h - m - 130 * u; const cw = (w - m * 2) / 4; s.totals.forEach((total, i) => cell(m + cw * i, y, cw, 130 * u, ['國家／地區', '地點', '總里程', '天數'][i], total.replace(' 個國家／地區', '').replace(' 個地方', ''), 42));
    });
  },
};

/* 8 ------------------------------------------------------------ 黑金 */
const goldLeaf = (s: Stage, x0: number, x1: number): CanvasGradient => { const g = s.c.createLinearGradient(x0, 0, x1, 0); const shift = (s.time * 0.16) % 1; for (const [at, color] of [[0, '#a87b35'], [0.3, '#f6dfa4'], [0.55, '#c99a4b'], [0.8, '#fff1c4'], [1, '#a87b35']] as const) g.addColorStop(clamp(at * 0.8 + shift * 0.2), color); return g; };
const gold: Theme = {
  id: 'gold', name: '黑金典藏', blurb: '金箔細線，像頒獎典禮', track: 'horizon', swatch: ['#0d0c0b', '#d8ad5c', '#fff1c4'],
  map: { land: '#151311', water: '#0b0a09', road: '#3a2f1e', minorRoad: '#231d15', border: '#7d6235', region: '#3a2f1e', coast: '#6a5330' },
  grade: (s) => vignette(s, '0,0,0', 0.75),
  route: (s) => {
    const { c, u } = s; s.footprints('#b98b43', 1.6, 0.45); s.route(() => { const g = goldLeaf(s, 0, s.w); c.strokeStyle = g; c.globalAlpha = 0.18; c.lineWidth = 26 * u; c.stroke(); c.globalAlpha = 1; c.lineWidth = 5 * u; c.stroke(); });
    s.stops((p, _n, _i, a) => { c.save(); c.translate(p.x, p.y); c.rotate(Math.PI / 4); c.scale(a, a); c.fillStyle = '#0d0c0b'; c.strokeStyle = '#f6dfa4'; c.lineWidth = 3 * u; c.fillRect(-10 * u, -10 * u, 20 * u, 20 * u); c.strokeRect(-10 * u, -10 * u, 20 * u, 20 * u); c.restore(); });
    for (let i = 0; i < 22; i += 1) { const life = (s.time * 0.8 + noise(i)) % 1; const angle = noise(i + 40) * TAU; const r = life * 95 * u; c.globalAlpha = (1 - life) * 0.8; dot(s, s.marker.x + Math.cos(angle) * r, s.marker.y + Math.sin(angle) * r, (1 + noise(i + 80) * 3) * u, '#fff1c4'); } c.globalAlpha = 1;
    const halo = c.createRadialGradient(s.marker.x, s.marker.y, 0, s.marker.x, s.marker.y, 62 * u); halo.addColorStop(0, 'rgba(255,241,196,.95)'); halo.addColorStop(0.2, 'rgba(246,223,164,.6)'); halo.addColorStop(1, 'rgba(246,223,164,0)'); dot(s, s.marker.x, s.marker.y, 62 * u, halo as unknown as string); dot(s, s.marker.x, s.marker.y, 9 * u, '#fff');
  },
  overlay: (s) => {
    const { c, u, w, h } = s; const rule = (y: number, half: number): void => { c.strokeStyle = goldLeaf(s, w / 2 - half, w / 2 + half); c.lineWidth = 2 * u; c.beginPath(); c.moveTo(w / 2 - half, y); c.lineTo(w / 2 - 18 * u, y); c.moveTo(w / 2 + 18 * u, y); c.lineTo(w / 2 + half, y); c.stroke(); c.save(); c.translate(w / 2, y); c.rotate(Math.PI / 4); c.fillStyle = '#f6dfa4'; c.fillRect(-5 * u, -5 * u, 10 * u, 10 * u); c.restore(); };
    const leaf = (text: string, x: number, y: number, size: number, max: number, spacing = 0.12): void => { s.fit(text, max, size * u, FONT.serif, 600, spacing); const half = c.measureText(text).width / 2; c.fillStyle = goldLeaf(s, x - half, x + half); s.write(text, x, y, 'center'); };
    const shade = c.createLinearGradient(0, h * 0.62, 0, h * 0.9); shade.addColorStop(0, 'rgba(10,9,8,0)'); shade.addColorStop(1, 'rgba(10,9,8,.92)'); c.fillStyle = shade; c.fillRect(0, h * 0.62, w, h * 0.38);
    layer(s, s.intro, () => { veil(s, '#0b0a09', 0.72 * s.intro); const grow = ease(s.time / 1.2); rule(h * 0.46 - 130 * u, 330 * u * grow); leaf(s.texts.title, w / 2, h * 0.46, 126, w - 200 * u); leaf(s.texts.period, w / 2, h * 0.46 + 112 * u, 36, w - 240 * u, 0.2); rule(h * 0.46 + 190 * u, 330 * u * grow); });
    drawStats(s, { family: FONT.serif, weight: 600, ink: '#f7efdd', accent: '#f6dfa4', soft: '#c99a4b', back: (_x, y, _w, bh) => { veil(s, '#0b0a09', 0.8 * s.stats); rule(y, 330 * u); rule(y + bh, 330 * u); } });
    const cap = s.caption();
    layer(s, s.travel, () => { leaf(s.date, w / 2, 104 * u, 34, 600 * u, 0.25); if (!cap) return; const y = captionY(s); layer(s, inOut(cap.age / 0.6 + 0.08), () => { leaf(cap.text, w / 2, y - 6 * u, cap.moving ? 84 : 124, w - 200 * u, 0.2); rule(y + 84 * u, 230 * u * ease(cap.age / 0.8 + 0.1)); leaf(countryName(cap.country), w / 2, y + 134 * u, 34, w * 0.6, 0.4); }); });
    layer(s, s.finale, () => {
      veil(s, '#0b0a09', 0.86 * s.finale); leaf('典藏足跡', w / 2, h * 0.13, 76, w - 200 * u, 0.3); rule(h * 0.18, 300 * u);
      drawRecap(s, recapBox(s, { family: FONT.serif, weight: 500, center: true, centerY: true, size: 58, headScale: 0.56, gap: 0.9, rowHeight: 1.5 }), (item) => { if (item.kind === 'country') leaf(item.text, item.x + item.w / 2, item.y, item.size / u, item.w, 0.5); else { c.fillStyle = '#f7efdd'; s.font(item.size, FONT.serif, 500); s.write(item.text, item.x, item.y); } });
      leaf(s.totals.join('　'), w / 2, h * 0.905, 32, w - 180 * u, 0.06);
    });
  },
};

/* 9 ------------------------------------------------------------ 捷運 */
const LINES = ['#0070bd', '#e3002c', '#008659', '#f8b61c', '#c48c31', '#8f4c9e', '#ef7a00'];
const lineColor = (s: Stage, code: string): string => LINES[Math.max(0, s.journey.countries.findIndex((country) => country.code === code)) % LINES.length];
const metro: Theme = {
  id: 'metro', name: '捷運路網', blurb: '站牌、路線色與停靠站', track: 'arcade', swatch: ['#ffffff', '#0070bd', '#e3002c'],
  map: { land: '#f3f4f2', water: '#d3e6f0', green: '#e3eedd', road: '#e4e5e2', border: '#b4b8bb', region: '#d6d9da' },
  route: (s) => {
    const { c, u } = s; const cap = s.caption(); const color = cap ? lineColor(s, cap.country) : LINES[0]; s.footprints('#8d9499', 3, 0.28); s.route(() => { c.strokeStyle = '#fff'; c.lineWidth = 30 * u; c.stroke(); c.strokeStyle = color; c.lineWidth = 19 * u; c.stroke(); });
    s.stops((p, name, _i, a) => { dot(s, p.x, p.y, 21 * u * a, '#222'); dot(s, p.x, p.y, 15 * u * a, '#fff'); if (!name) return; c.save(); c.globalAlpha = a; s.font(33 * u, FONT.sans, 700); c.lineJoin = 'round'; c.lineWidth = 9 * u; c.strokeStyle = '#fff'; c.textAlign = 'left'; c.textBaseline = 'middle'; c.strokeText(name, p.x + 32 * u, p.y); c.fillStyle = '#222'; s.write(name, p.x + 32 * u, p.y); c.restore(); });
    c.save(); c.translate(s.marker.x, s.marker.y); const flip = Math.cos(s.marker.angle) < 0; c.rotate(s.marker.angle + (flip ? Math.PI : 0)); c.fillStyle = '#fff'; c.strokeStyle = '#222'; c.lineWidth = 5 * u; box(s, -44 * u, -23 * u, 88 * u, 46 * u, 15 * u); c.fill(); c.stroke(); c.fillStyle = color; c.fillRect(-41 * u, 5 * u, 82 * u, 10 * u); c.fillStyle = '#334'; for (const x of [-31, -9, 13]) { box(s, x * u, -14 * u, 17 * u, 14 * u, 3 * u); c.fill(); } c.restore();
  },
  overlay: (s) => {
    const { c, u, w, h } = s; const sign = (y: number, sh: number, color: string): void => { c.save(); c.shadowColor = 'rgba(0,0,0,.28)'; c.shadowBlur = 34 * u; c.shadowOffsetY = 10 * u; c.fillStyle = '#fff'; box(s, 60 * u, y, w - 120 * u, sh, 18 * u); c.fill(); c.restore(); c.save(); box(s, 60 * u, y, w - 120 * u, sh, 18 * u); c.clip(); c.fillStyle = color; c.fillRect(60 * u, y + sh - 34 * u, w, 34 * u); c.restore(); };
    layer(s, s.intro, () => { const y = h * 0.46 - 190 * u; veil(s, '#f3f4f2', 0.45 * s.intro); sign(y, 380 * u, LINES[0]); c.fillStyle = '#222'; s.fit(s.texts.title, w - 260 * u, 126 * u, FONT.sans, 800); s.write(s.texts.title, w / 2, y + 140 * u, 'center'); c.fillStyle = '#666'; s.fit(s.texts.period, w - 260 * u, 42 * u, FONT.sans, 500); s.write(s.texts.period, w / 2, y + 256 * u, 'center'); });
    drawStats(s, { family: FONT.sans, weight: 800, ink: '#222', accent: LINES[0], soft: '#666', back: (_x, y, _w, bh) => { veil(s, '#f3f4f2', 0.45 * s.stats); sign(y, bh + 34 * u, LINES[0]); } });
    const cap = s.caption();
    layer(s, s.travel, () => {
      c.fillStyle = '#222'; box(s, 60 * u, 60 * u, 330 * u, 76 * u, 38 * u); c.fill(); c.fillStyle = '#ffcf3f'; s.font(38 * u, FONT.mono, 700); c.letterSpacing = '0px'; s.write(s.date, 225 * u, 100 * u, 'center');
      if (!cap) return; const color = lineColor(s, cap.country); const y = captionY(s) - 130 * u; sign(y, 262 * u, color); const badge = 116 * u; c.fillStyle = color; box(s, 98 * u, y + 54 * u, badge, badge, 20 * u); c.fill(); const station = s.journey.stops.findIndex((stop) => stop.name === cap.text) + 1; c.fillStyle = '#fff'; s.font(34 * u, FONT.sans, 800); c.letterSpacing = '0px'; s.write(cap.country, 98 * u + badge / 2, y + 88 * u, 'center'); s.font(50 * u, FONT.sans, 800); s.write(cap.moving ? '→' : String(station).padStart(2, '0'), 98 * u + badge / 2, y + 137 * u, 'center');
      c.save(); c.beginPath(); c.rect(236 * u, y, w - 320 * u, 226 * u); c.clip(); const slide = (1 - ease(cap.age / 0.4)) * 90 * u; c.fillStyle = '#222'; s.fit(cap.text, w - 360 * u, 104 * u, FONT.sans, 800); s.write(cap.text, 246 * u + slide, y + 92 * u); c.restore(); c.letterSpacing = '0px'; c.fillStyle = '#666'; s.font(36 * u, FONT.sans, 500); s.write(cap.moving ? `往 ${countryName(cap.country)}` : countryName(cap.country), 250 * u, y + 178 * u);
    });
    layer(s, s.finale, () => {
      veil(s, '#f7f8f6', 0.94 * s.finale); c.fillStyle = '#222'; c.fillRect(0, 0, w, h * 0.13); c.fillStyle = '#fff'; s.font(62 * u, FONT.sans, 800); s.write('本次行程停靠站', 80 * u, h * 0.072);
      const opts = recapBox(s, { side: 80, top: 0.18, bottom: 0.17, weight: 700, size: 50, headScale: 0.84, rowHeight: 2.35, gap: 0.65 }); opts.x = 80 * u; opts.w = w - 160 * u; const previous: { x: number; y: number }[] = [];
      const layout = s.layoutRecap(opts); // Lines go down first so that stations always sit on top.
      for (const item of layout.items) { const shown = s.reveal(item.order, layout.count); if (item.kind === 'country') { previous.length = 0; continue; } const at = { x: item.x + item.size * 0.35, y: item.y - item.size * 0.42 }; const last = previous.at(-1); if (last && shown > 0) { c.strokeStyle = lineColor(s, item.code); c.lineWidth = item.size * 0.26; c.lineJoin = 'round'; c.beginPath(); c.moveTo(last.x, last.y); if (last.y === at.y) c.lineTo(last.x + (at.x - last.x) * shown, at.y); else { const mid = last.y + item.size * 1.62; c.lineTo(last.x, mid); c.lineTo(at.x, mid); c.lineTo(at.x, at.y); } c.stroke(); } previous.push(at); }
      drawRecap(s, opts, (item) => { const color = lineColor(s, item.code); if (item.kind === 'country') { s.font(item.size * 0.86, FONT.sans, 800); const tw = c.measureText(item.text).width + item.size * 1.1; c.fillStyle = color; box(s, item.x, item.y - item.size * 0.62, tw, item.size * 1.24, item.size * 0.62); c.fill(); c.fillStyle = '#fff'; s.write(item.text, item.x + tw / 2, item.y, 'center'); } else { const x = item.x + item.size * 0.35; const y = item.y - item.size * 0.42; dot(s, x, y, item.size * 0.3, '#222'); dot(s, x, y, item.size * 0.2, '#fff'); c.fillStyle = '#222'; s.font(item.size, FONT.sans, 700); s.write(item.text, item.x, item.y + item.size * 0.46); } });
      c.fillStyle = '#222'; s.fit(s.totals.join('　'), w - 160 * u, 36 * u, FONT.sans, 700); s.write(s.totals.join('　'), w / 2, h * 0.9, 'center');
    });
  },
};

/* 10 ----------------------------------------------------------- 翻牌 */
const FLAP = '出入抵達航班轉機登境東西南北山海島城町港灣市州都京';
const departures: Theme = {
  id: 'departures', name: '機場翻牌', blurb: '喀噠翻動的航班看板', track: 'nightdrive', swatch: ['#15171a', '#ffcb2e', '#f4f4f0'],
  map: { land: '#2a2e33', water: '#1b1e22', urban: '#31363c', road: '#454b53', border: '#7d858f', region: '#424850', coast: '#4d545d' },
  route: (s) => {
    const { c, u } = s; s.footprints('#ffcb2e', 1.8, 0.35); s.route(() => { c.strokeStyle = '#ffcb2e'; c.lineWidth = 7 * u; c.stroke(); }); s.stops((p, _n, _i, a) => { dot(s, p.x, p.y, 15 * u * a, '#ffcb2e'); dot(s, p.x, p.y, 8 * u * a, '#15171a'); });
    c.save(); c.translate(s.marker.x, s.marker.y); c.rotate(s.marker.angle); c.scale(1.45 * u, 1.45 * u); c.fillStyle = '#fff'; c.strokeStyle = '#15171a'; c.lineWidth = 5; c.beginPath(); c.moveTo(34, 0); c.quadraticCurveTo(30, -5, 18, -5); c.lineTo(8, -5); c.lineTo(-9, -31); c.lineTo(-16, -31); c.lineTo(-7, -5); c.lineTo(-22, -5); c.lineTo(-29, -14); c.lineTo(-34, -14); c.lineTo(-30, 0); c.lineTo(-34, 14); c.lineTo(-29, 14); c.lineTo(-22, 5); c.lineTo(-7, 5); c.lineTo(-16, 31); c.lineTo(-9, 31); c.lineTo(8, 5); c.lineTo(18, 5); c.quadraticCurveTo(30, 5, 34, 0); c.closePath(); c.stroke(); c.fill(); c.restore();
  },
  overlay: (s) => {
    const { c, u, w, h } = s;
    /** One split-flap cell per character. Each runs through a few glyphs, then settles. */
    const flaps = (text: string, x: number, y: number, size: number, age: number, color: string, slots = 0): number => {
      const chars = [...text]; while (chars.length < slots) chars.push(' '); const cw = size * 1.16; const ch = size * 1.5; c.letterSpacing = '0px';
      chars.forEach((char, i) => {
        const settle = 0.16 + i * 0.05; const tick = Math.floor(age * 18); const spinning = age < settle; const glyph = spinning ? FLAP[Math.floor(noise(tick * 3.3 + i * 7.1) * FLAP.length)] : char; const cx = x + i * cw; c.fillStyle = '#0e0f11'; box(s, cx, y - ch / 2, cw * 0.94, ch, size * 0.09); c.fill(); c.fillStyle = '#26292d'; box(s, cx + size * 0.03, y - ch / 2 + size * 0.03, cw * 0.94 - size * 0.06, ch - size * 0.06, size * 0.07); c.fill();
        c.fillStyle = color; s.font(size, FONT.sans, 700); s.write(glyph, cx + cw * 0.47, y + size * 0.03, 'center'); if (spinning) { c.fillStyle = 'rgba(0,0,0,.5)'; c.fillRect(cx, y - ch / 2 + (ch / 2) * ((age * 18) % 1), cw * 0.94, ch * 0.14); } c.fillStyle = '#0e0f11'; c.fillRect(cx, y - size * 0.02, cw * 0.94, size * 0.045);
      }); return chars.length * cw;
    };
    const fitFlaps = (text: string, max: number, size: number): number => Math.min(size, max / ([...text].length * 1.16)); const board = (y: number, bh: number): void => { c.fillStyle = 'rgba(16,18,20,.94)'; c.fillRect(0, y, w, bh); c.fillStyle = '#ffcb2e'; c.fillRect(0, y, w, 7 * u); };
    layer(s, s.intro, () => { const y = h * 0.46; board(y - 210 * u, 430 * u); const size = fitFlaps(s.texts.title, w - 140 * u, 118 * u); const tw = [...s.texts.title].length * size * 1.16; flaps(s.texts.title, (w - tw) / 2, y - 25 * u, size, s.time - 0.15, '#f4f4f0'); c.fillStyle = '#ffcb2e'; s.fit(s.texts.period, w - 200 * u, 42 * u, FONT.sans, 600, 0.06); s.write(s.texts.period, w / 2, y + 128 * u, 'center'); });
    drawStats(s, { family: FONT.sans, weight: 700, ink: '#f4f4f0', accent: '#ffcb2e', soft: '#ffcb2e', back: (_x, y, _w, bh) => board(y - 20 * u, bh + 40 * u), name: (text, x, y, max, age) => { flaps(text, x, y, fitFlaps(text, max, 60 * u), age, '#f4f4f0'); } });
    const cap = s.caption();
    layer(s, s.travel, () => {
      c.fillStyle = 'rgba(16,18,20,.94)'; c.fillRect(0, 0, w, 122 * u); c.fillStyle = '#ffcb2e'; s.font(44 * u, FONT.sans, 700); c.letterSpacing = '0px'; s.write('✈ 目的地', 60 * u, 64 * u); c.fillStyle = '#f4f4f0'; s.font(40 * u, FONT.mono, 600); s.write(s.date, w - 60 * u, 64 * u, 'right');
      if (!cap) return; const y = captionY(s); board(y - 140 * u, 330 * u); const text = cap.text.replaceAll(' ', ''); const size = fitFlaps(text, w - 130 * u, 128 * u); flaps(text, 64 * u, y - 18 * u, size, cap.age, '#f4f4f0'); c.letterSpacing = '0px'; c.fillStyle = '#ffcb2e'; s.font(40 * u, FONT.sans, 600); s.write(countryName(cap.country), 66 * u, y + 132 * u); s.write(cap.moving ? '飛行中' : '已抵達', w - 64 * u, y + 132 * u, 'right');
    });
    layer(s, s.finale, () => {
      veil(s, '#101214', 0.95 * s.finale); c.fillStyle = '#ffcb2e'; s.font(66 * u, FONT.sans, 800); c.letterSpacing = '0px'; s.write('✈ 已抵達', 70 * u, h * 0.09); c.fillRect(0, h * 0.13, w, 6 * u);
      const opts = recapBox(s, { side: 70, top: 0.17, bottom: 0.15, weight: 700, size: 58, headScale: 0.62, rowHeight: 1.85, gap: 0.5, pad: 0.16 }); opts.x = 70 * u; opts.w = w - 140 * u; const layout = s.layoutRecap(opts);
      for (const item of layout.items) { const start = s.journey.recapAt + (item.order / Math.max(6, layout.count)) * 1.9; const age = s.time - start; if (age < 0) continue; if (item.kind === 'country') { c.fillStyle = '#ffcb2e'; s.font(item.size, FONT.sans, 700); s.write(item.text, item.x, item.y); } else { const size = item.w / ([...item.text].length * 1.16); flaps(item.text, item.x, item.y, Math.min(size, item.size), age, '#f4f4f0'); } }
      c.fillStyle = '#f4f4f0'; s.fit(s.totals.join('　'), w - 140 * u, 36 * u, FONT.sans, 600); s.write(s.totals.join('　'), 70 * u, h * 0.905);
    });
  },
};

export const THEMES: readonly Theme[] = [atlas, neon, scrapbook, minimal, film, pixel, blueprint, gold, metro, departures];
export const themeById = (id: string): Theme => THEMES.find((theme) => theme.id === id) ?? THEMES[0];
