import type { Stock } from '../api/contract';

export type StockRow = Stock['rows'][number];

/** The products counted on one day, the latest first. */
export type TimelineDay = { key: string; label: string; rows: StockRow[] };

export type StockTimeline = {
  /** False when the backend does not say when anything was counted: the list is then shown in its own order, without times. */
  timed: boolean;
  days: TimelineDay[];
  /** Products nobody has counted in this stocktake yet, in the list's own order. */
  waiting: StockRow[];
};

const dayLabel = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });

/** The calendar day of an instant on this phone, as YYYY-MM-DD. */
function localDay(instant: Date): string {
  const two = (value: number) => String(value).padStart(2, '0');
  return `${instant.getFullYear()}-${two(instant.getMonth() + 1)}-${two(instant.getDate())}`;
}

/** "14:05", by this phone's clock. Empty for a time that cannot be read. */
export function timeOfDay(iso: string): string {
  const instant = new Date(iso);
  return Number.isNaN(instant.getTime()) ? '' : clock.format(instant);
}

/**
 * The stock list as a timeline: what was counted most recently comes first, grouped by day, and
 * what has not been counted yet waits at the end.
 */
export function stockTimeline(rows: readonly StockRow[], now: Date): StockTimeline {
  if (rows.every((row) => row.lastCountedAt === undefined)) return { timed: false, days: [], waiting: [...rows] };

  const counted = rows
    .flatMap((row) => {
      const at = row.lastCountedAt ? new Date(row.lastCountedAt) : null;
      return at && !Number.isNaN(at.getTime()) ? [{ row, at }] : [];
    })
    .sort((a, b) => b.at.getTime() - a.at.getTime());

  const today = localDay(now);
  const yesterday = localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const days: TimelineDay[] = [];
  for (const { row, at } of counted) {
    const key = localDay(at);
    let day = days.at(-1);
    if (!day || day.key !== key) {
      day = { key, label: key === today ? 'Today' : key === yesterday ? 'Yesterday' : dayLabel.format(at), rows: [] };
      days.push(day);
    }
    day.rows.push(row);
  }
  const placed = new Set(counted.map(({ row }) => row.code));
  return { timed: true, days, waiting: rows.filter((row) => !placed.has(row.code)) };
}

/** The calendar day of an instant on this phone, as YYYY-MM-DD: the form a date box holds. Empty for a time that cannot be read. */
export function dayOf(iso: string): string {
  const instant = new Date(iso);
  return Number.isNaN(instant.getTime()) ? '' : localDay(instant);
}

/** The products last counted on one day (YYYY-MM-DD, by this phone's clock). With no day, all of them. */
export function countedOn(rows: readonly StockRow[], day: string): StockRow[] {
  return day === '' ? [...rows] : rows.filter((row) => !!row.lastCountedAt && dayOf(row.lastCountedAt) === day);
}

/** The figures for the top of the screen. */
export function stockSummary(rows: readonly StockRow[]) {
  return {
    products: rows.length,
    counted: rows.filter((row) => !!row.lastCountedAt).length,
    pieces: rows.reduce((sum, row) => sum + (row.total ?? 0), 0),
    toCheck: rows.filter((row) => row.review === 'CHECK').length,
    toReorder: rows.filter((row) => row.status === 'REORDER').length,
  };
}
