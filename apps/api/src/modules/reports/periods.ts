/** Report grouping: day, month, calendar year, or Indian financial year (April to March, shown as 2026-27). All in India time. */
export type Gran = 'day' | 'month' | 'year' | 'fy';
export const GRAN_NAME: Record<Gran, string> = { day: 'Daily', month: 'Monthly', year: 'Yearly', fy: 'Financial-year' };
export const GRAN_COLUMN: Record<Gran, string> = { day: 'Date', month: 'Month', year: 'Year', fy: 'Financial year' };
const TZ = 'Asia/Kolkata';

/** Longest date range allowed: a year for day/month reports, ten years for yearly ones. */
export const maxDaysFor = (g?: Gran) => (g === 'year' || g === 'fy' ? 3660 : 366);

/** The label of the period a moment falls in. */
export function periodLabel(d: Date, g: Gran = 'day'): string {
  const ist = new Date(d.getTime() + 19_800_000), y = ist.getUTCFullYear(), m = ist.getUTCMonth() + 1;
  if (g === 'year') return String(y);
  if (g === 'month') return `${y}-${String(m).padStart(2, '0')}`;
  if (g === 'fy') { const s = m >= 4 ? y : y - 1; return `${s}-${String(s + 1).slice(2)}`; }
  return ist.toISOString().slice(0, 10);
}

/** The same label as a MongoDB expression, for aggregation pipelines. */
export function periodExpr(g: Gran = 'day', field: string) {
  const date = { date: field, timezone: TZ };
  if (g === 'year') return { $dateToString: { format: '%Y', ...date } };
  if (g === 'month') return { $dateToString: { format: '%Y-%m', ...date } };
  if (g === 'fy')
    return { $let: { vars: { y: { $year: date }, m: { $month: date } }, in: { $let: { vars: { s: { $cond: [{ $gte: ['$$m', 4] }, '$$y', { $subtract: ['$$y', 1] }] } },
      in: { $concat: [{ $toString: '$$s' }, '-', { $substrCP: [{ $toString: { $add: ['$$s', 1] } }, 2, 2] }] } } } } };
  return { $dateToString: { format: '%Y-%m-%d', ...date } };
}
