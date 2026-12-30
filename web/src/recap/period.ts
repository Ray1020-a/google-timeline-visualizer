export type PeriodMode = 'year' | 'month' | 'range';
export interface Period { start: string; end: string; title: string; label: string }

const dotted = (date: string): string => date.replaceAll('-', '.');
export function lastDayOfMonth(month: string): string {
  const [year, number] = month.split('-').map(Number);
  return `${month}-${String(new Date(year, number, 0).getDate()).padStart(2, '0')}`;
}

/** Turns the chosen kind of recap into exact dates and the default words for its title card. */
export function resolvePeriod(mode: PeriodMode, value: string, end = ''): Period | null {
  if (mode === 'year') {
    if (!/^\d{4}$/.test(value)) return null;
    return { start: `${value}-01-01`, end: `${value}-12-31`, title: `${value} 年度回顧`, label: `${value}.01.01 – ${value}.12.31` };
  }
  if (mode === 'month') {
    if (!/^\d{4}-\d{2}$/.test(value)) return null;
    const [year, month] = value.split('-').map(Number);
    const last = lastDayOfMonth(value);
    return { start: `${value}-01`, end: last, title: `${month} 月回顧`, label: `${year} 年 ${month} 月` };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || value > end) return null;
  return { start: value, end, title: '旅程回顧', label: value === end ? dotted(value) : `${dotted(value)} – ${dotted(end)}` };
}
