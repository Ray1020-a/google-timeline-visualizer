import { distanceAt, INTRO_SECONDS, pointAt } from './journey';
import type { CameraPose, CountryRecap, Journey } from './journey';
import type { WorldPoint } from '../types';

/** The places list starts here. Every soundtrack peaks on the same moment. */

export const FONT = {
  sans: '"PingFang TC","Noto Sans TC","Microsoft JhengHei",system-ui,sans-serif',
  serif: '"Songti TC","Noto Serif TC","Source Han Serif TC","PMingLiU",serif',
  hand: '"Kaiti TC","BiauKaiTC","DFKai-SB","TW-Kai",serif',
  round: '"Yuanti TC","jf-openhuninn","Hiragino Maru Gothic ProN","PingFang TC","Microsoft JhengHei",sans-serif',
  mono: '"SF Mono",Menlo,Consolas,"PingFang TC","Noto Sans TC","Microsoft JhengHei",monospace',
};

export interface Texts { title: string; period: string }
export interface Dot { x: number; y: number }

export const clamp = (v: number, a = 0, b = 1): number => Math.max(a, Math.min(b, v));
export const ease = (t: number): number => 1 - (1 - clamp(t)) ** 3;
export const inOut = (t: number): number => { const x = clamp(t); return x * x * (3 - 2 * x); };
/** Deterministic noise, so a preview and its export are the same film. */
export const noise = (n: number): number => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };

export class Stage {
  readonly u: number;
  /** The layout column: full width on portrait, a readable measure on landscape. */
  readonly margin: number;
  readonly marker: Dot & { angle: number };
  readonly at: number;
  private readonly scale: number;

  constructor(
    readonly c: CanvasRenderingContext2D,
    readonly w: number,
    readonly h: number,
    readonly time: number,
    readonly journey: Journey,
    readonly pose: CameraPose,
    readonly texts: Texts,
  ) {
    this.u = Math.min(w, h) / 1080;
    this.margin = 72 * this.u;
    this.scale = Math.min(w, h) / pose.span;
    this.at = distanceAt(journey, time);
    const here = pointAt(journey, this.at);
    const ahead = pointAt(journey, Math.min(journey.length.at(-1)!, this.at + pose.span * 0.012));
    const behind = pointAt(journey, Math.max(0, this.at - pose.span * 0.012));
    this.marker = { ...this.project(here), angle: Math.atan2(ahead.y - behind.y, ahead.x - behind.x) };
  }

  project(p: WorldPoint): Dot {
    return { x: this.w / 2 + (p.x - this.pose.x) * this.scale, y: this.h / 2 + (p.y - this.pose.y) * this.scale };
  }

  /** 1 while travelling, 0 on the opening card and once the places list takes over. */
  get travel(): number { return inOut((this.time - INTRO_SECONDS + 0.3) / 0.6) * (1 - inOut((this.time - this.journey.finaleStart) / 0.5)); }
  private get opening(): number { return 1 - inOut((this.time - INTRO_SECONDS + 0.5) / 0.6); }
  /** The plain title card, for a period without a single place to count. */
  get intro(): number { return this.journey.summary.top.length ? 0 : this.opening; }
  /** The usual opening: title and statistics on one card. Up from the first frame, which players use as the cover. */
  get stats(): number { return this.journey.summary.top.length ? this.opening : 0; }
  get finale(): number { return inOut((this.time - this.journey.recapAt + 0.5) / 0.7); }

  get date(): string {
    let found = this.journey.dates[0]?.date ?? '';
    for (const entry of this.journey.dates) { if (entry.time > this.time) break; found = entry.date; }
    return found.replaceAll('-', '.');
  }

  caption(): { text: string; country: string; moving: boolean; age: number; left: number; index: number } | null {
    const list = this.journey.captions;
    let index = list.findIndex((entry) => this.time < entry.to);
    if (index < 0) index = list.length - 1;
    const entry = list[index];
    if (!entry) return null;
    return { ...entry, age: this.time - Math.max(entry.from, INTRO_SECONDS), left: entry.to - this.time, index };
  }

  font(size: number, family: string, weight: number | string = 400): void { this.c.font = `${weight} ${Math.max(1, size)}px ${family}`; }

  /** Sets the largest size up to `size` that fits, and returns it. */
  fit(text: string, max: number, size: number, family: string, weight: number | string = 400, spacing = 0): number {
    this.font(size, family, weight);
    this.c.letterSpacing = `${spacing * size}px`;
    const wide = this.c.measureText(text).width;
    const next = wide > max ? (size * max) / wide : size;
    this.font(next, family, weight);
    this.c.letterSpacing = `${spacing * next}px`;
    return next;
  }

  write(text: string, x: number, y: number, align: CanvasTextAlign = 'left', baseline: CanvasTextBaseline = 'middle'): void {
    // Canvas keeps trailing letter spacing, which visibly shifts centred titles.
    const spacing = parseFloat(this.c.letterSpacing || '0') || 0;
    this.c.textAlign = align;
    this.c.textBaseline = baseline;
    this.c.fillText(text, x + (align === 'center' ? spacing / 2 : align === 'right' ? spacing : 0), y);
  }

  private trace(points: WorldPoint[], until: number, lengths?: number[]): void {
    const { c } = this;
    const pad = Math.max(this.w, this.h) * 0.3;
    c.beginPath();
    let open = false;
    let a = this.project(points[0]);
    for (let i = 1; i < points.length; i += 1) {
      let b = this.project(points[i]);
      let last = false;
      if (lengths && lengths[i] >= until) { b = this.project(pointAt(this.journey, until)); last = true; }
      // Only the visible part is stroked. Dashing thousands of off-screen kilometres stalls the browser.
      const clipped = clipSegment(a, b, -pad, -pad, this.w + pad, this.h + pad);
      if (clipped) {
        if (!open || clipped.cutStart) c.moveTo(clipped.a.x, clipped.a.y);
        c.lineTo(clipped.b.x, clipped.b.y);
        open = !clipped.cutEnd;
      } else open = false;
      a = b;
      if (last) break;
    }
  }

  /** The animated line, from the start of the film to the marker. Calls `paint` with the path set. */
  route(paint: (c: CanvasRenderingContext2D) => void): void {
    if (this.at <= 0) return;
    this.c.save();
    this.c.lineJoin = 'round';
    this.c.lineCap = 'round';
    this.trace(this.journey.path, this.at, this.journey.length);
    paint(this.c);
    this.c.restore();
  }

  /** Every other recorded move, revealed as the film passes its date. */
  footprints(color: string, width: number, alpha = 0.35): void {
    const { c } = this;
    c.save();
    c.strokeStyle = color;
    c.lineWidth = width * this.u;
    c.lineJoin = 'round';
    for (const { points, time } of this.journey.background) {
      const shown = clamp((this.time - time) / 0.6);
      if (shown === 0) continue;
      c.globalAlpha = alpha * shown;
      this.trace(points, Infinity);
      c.stroke();
    }
    c.restore();
  }

  stops(draw: (p: Dot, name: string, index: number, appear: number) => void): void {
    const near = 74 * this.u;
    const placed = this.journey.stops.map((stop) => ({ ...this.project(stop), shown: this.time > stop.time }));
    this.journey.stops.forEach((stop, i) => {
      // Zoomed out, neighbours collapse onto each other. Only the latest arrival keeps its name.
      const covered = placed.some((other, k) => k > i && other.shown && Math.abs(other.x - placed[i].x) < near * 1.6 && Math.abs(other.y - placed[i].y) < near * 0.7);
      const appear = ease((this.time - stop.time) / 0.5);
      if (appear <= 0) return;
      const p = this.project(stop);
      if (p.x < -99 || p.y < -99 || p.x > this.w + 99 || p.y > this.h + 99) return;
      draw(p, covered ? '' : stop.name, i, appear);
    });
  }

  get totals(): string[] {
    const { countries, distanceKm, dayCount } = this.journey;
    return [
      `${countries.length} 個國家／地區`,
      `${countries.reduce((n, c) => n + c.places.length, 0)} 個地方`,
      `${Math.round(distanceKm).toLocaleString('en-US')} 公里`,
      `${dayCount} 天`,
    ];
  }

  /** Lays out every country and place in the box, shrinking the type before leaving anything out. */
  layoutRecap(options: RecapLayoutOptions): RecapLayout {
    const { c } = this;
    let shown = this.journey.countries;
    const columns = this.w > this.h * 1.3 && shown.length > 2 ? 2 : 1;
    const gutter = columns > 1 ? options.w * 0.07 : 0;
    const columnWidth = (options.w - gutter * (columns - 1)) / columns;
    // Balance by rough weight: a country costs a heading plus its places.
    const weights = shown.map((country) => 1.4 + Math.ceil(country.places.length / 5));
    const half = weights.reduce((a, b) => a + b, 0) / 2;
    let running = 0;
    const splitCode = shown.find((_, i) => { const before = running; running += weights[i]; return before > 0 && before + weights[i] / 2 >= half; })?.code;
    const measure = (size: number, countries: CountryRecap[]): RecapLayout => {
      const items: RecapItem[] = [];
      const bottoms: number[] = Array(columns).fill(options.y);
      let column = 0;
      let order = 0;
      const gapX = size * options.gap;
      for (const country of countries) {
        // Reading order runs down the first column, then the second.
        if (columns > 1 && column === 0 && country.code === splitCode) column = 1;
        const left = options.x + column * (columnWidth + gutter);
        let y = bottoms[column];
        const headSize = size * options.headScale;
        items.push({ kind: 'country', text: country.name, code: country.code, x: left, y: y + headSize * 0.6, w: columnWidth, size: headSize, order: order += 1, index: 0 });
        y += headSize * 1.45;
        this.font(size, options.family, options.weight);
        c.letterSpacing = '0px';
        let row: RecapItem[] = [];
        let x = 0;
        const closeRow = (): void => {
          const shift = options.center ? (columnWidth - (x - gapX)) / 2 : 0;
          for (const item of row) { item.x += shift; items.push(item); }
          row = [];
          x = 0;
          y += size * options.rowHeight;
        };
        country.places.forEach((place, index) => {
          const w = c.measureText(place).width + size * options.pad * 2;
          if (x > 0 && x + w > columnWidth) closeRow();
          row.push({ kind: 'place', text: place, code: country.code, x: left + x, y: y + (size * options.rowHeight) / 2, w, size, order: order += 1, index });
          x += w + gapX;
        });
        closeRow();
        bottoms[column] = y + size * 0.75;
      }
      return { items, height: Math.max(...bottoms) - options.y - size * 0.75, count: order };
    };
    const total = shown.reduce((n, country) => n + country.places.length, 0);
    let size = options.size * this.u * (total <= 5 ? 1.55 : total <= 12 ? 1.25 : 1.08);
    const smallest = 25 * this.u;
    let layout = measure(size, shown);
    const tooWide = (): boolean => layout.items.some((item) => item.kind === 'place' && item.w > columnWidth);
    while ((layout.height > options.h || tooWide()) && size > smallest) { size *= 0.94; layout = measure(size, shown); }
    // A very long list keeps every country and trims only the briefest stays.
    let cap = Math.max(...shown.map((country) => country.places.length));
    while (layout.height > options.h && cap > 1) {
      cap -= 1;
      shown = this.journey.countries.map((country) => (country.places.length > cap
        ? { ...country, places: [...country.places.slice(0, cap), `等 ${country.places.length} 處`] } : country));
      layout = measure(size, shown);
    }
    if (options.centerY) {
      const shift = (options.h - layout.height) / 2;
      for (const item of layout.items) item.y += shift;
    }
    return layout;
  }

  /** Reveal of one list item: all of them are up two seconds after the list opens. */
  reveal(order: number, count: number): number {
    return ease((this.time - this.journey.recapAt - (order / Math.max(6, count)) * 1.9) / 0.45);
  }
}

export interface RecapLayoutOptions {
  x: number; y: number; w: number; h: number; size: number; family: string; weight: number | string;
  headScale: number; rowHeight: number; gap: number; pad: number; center?: boolean; centerY?: boolean;
}
export interface RecapItem { kind: 'country' | 'place'; text: string; code: string; x: number; y: number; w: number; size: number; order: number; index: number }
export interface RecapLayout { items: RecapItem[]; height: number; count: number }

function clipSegment(a: Dot, b: Dot, x0: number, y0: number, x1: number, y1: number): { a: Dot; b: Dot; cutStart: boolean; cutEnd: boolean } | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;
  for (const [p, q] of [[-dx, a.x - x0], [dx, x1 - a.x], [-dy, a.y - y0], [dy, y1 - a.y]]) {
    if (p === 0) { if (q < 0) return null; continue; }
    const r = q / p;
    if (p < 0) { if (r > t1) return null; t0 = Math.max(t0, r); } else { if (r < t0) return null; t1 = Math.min(t1, r); }
  }
  return {
    a: { x: a.x + dx * t0, y: a.y + dy * t0 }, b: { x: a.x + dx * t1, y: a.y + dy * t1 }, cutStart: t0 > 0, cutEnd: t1 < 1,
  };
}
