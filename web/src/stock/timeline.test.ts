import { describe, expect, it } from 'vitest';
import { countedOn, dayOf, stockSummary, stockTimeline, timeOfDay, type StockRow } from './timeline';

const row = (code: string, lastCountedAt: string | null | undefined, overrides: Partial<StockRow> = {}): StockRow => ({
  code, name: code, locations: [], total: 10, photoTotal: 10, difference: 0, reorderLevel: null, status: 'OK', review: '',
  ...(lastCountedAt === undefined ? {} : { lastCountedAt }), lastCountedBy: 'Ama', ...overrides,
});
// Midday, so the day is the same whatever time zone the tests run in.
const at = (day: string, time = '12:00') => new Date(`${day}T${time}:00`).toISOString();
const now = new Date('2026-11-29T15:00:00');

describe('the stock timeline', () => {
  it('puts what was counted most recently first, grouped by day, and what is not counted yet last', () => {
    const rows = [row('A', at('2026-11-27')), row('B', null), row('C', at('2026-11-29', '09:30')), row('D', at('2026-11-28')), row('E', at('2026-11-29', '14:10')), row('F', null)];
    const timeline = stockTimeline(rows, now);
    expect(timeline.timed).toBe(true);
    expect(timeline.days.map((day) => [day.label, day.rows.map((entry) => entry.code)])).toEqual([
      ['Today', ['E', 'C']],
      ['Yesterday', ['D']],
      ['Fri 27 Nov', ['A']],
    ]);
    expect(timeline.waiting.map((entry) => entry.code)).toEqual(['B', 'F']);
  });

  it('keeps the list as it came, without times, when the backend does not say when anything was counted', () => {
    const rows = [row('A', undefined), row('B', undefined)];
    expect(stockTimeline(rows, now)).toEqual({ timed: false, days: [], waiting: rows });
  });

  it('treats a time it cannot read as not counted', () => {
    expect(stockTimeline([row('A', 'not a time'), row('B', at('2026-11-29'))], now)).toMatchObject({ days: [{ rows: [{ code: 'B' }] }], waiting: [{ code: 'A' }] });
  });

  it('shows the time of day by the phone\'s clock', () => {
    expect(timeOfDay(at('2026-11-29', '14:05'))).toBe('14:05');
    expect(timeOfDay('not a time')).toBe('');
  });

  it('narrows to the products last counted on one day', () => {
    const rows = [row('A', at('2026-11-27')), row('B', null), row('C', at('2026-11-29', '09:30')), row('D', at('2026-11-29', '14:10')), row('E', 'not a time')];
    expect(countedOn(rows, '2026-11-29').map((entry) => entry.code)).toEqual(['C', 'D']);
    expect(countedOn(rows, '2026-11-27').map((entry) => entry.code)).toEqual(['A']);
    expect(countedOn(rows, '2026-11-01')).toEqual([]);
    // No day picked: everything, counted or not.
    expect(countedOn(rows, '')).toEqual(rows);
    expect(dayOf(at('2026-11-29', '14:10'))).toBe('2026-11-29');
    expect(dayOf('not a time')).toBe('');
  });

  it('sums up the stocktake for the top of the screen', () => {
    const rows = [row('A', at('2026-11-29'), { total: 12, review: 'CHECK' }), row('B', null, { total: 0, status: 'REORDER' }), row('C', at('2026-11-28'), { total: null })];
    expect(stockSummary(rows)).toEqual({ products: 3, counted: 2, pieces: 12, toCheck: 1, toReorder: 1 });
  });
});
