import { describe, expect, it } from 'vitest';
import type { Currency, Dashboard, Product } from '../api/contract';
import { productSchema } from '../api/contract';
import { emptyDetails } from '../products/details';
import { alerts, byDay, daysFrom, expiryList, expiryWords, keepsProduct, lastGoodDay, overview, sideBySideScores } from './insights';

const GHS: Currency = { code: 'GHS', name: 'Ghana cedi', shortName: 'GH₵', decimals: 2 };

const product = (code: string, overrides: Partial<Product> = {}): Product =>
  productSchema.parse({ ...emptyDetails(), name: `Product ${code}`, code, packSize: null, reorderLevel: null, imageUrl: '', ...overrides });

const row = (code: string, total: number, overrides: Partial<Dashboard['stock'][number]> = {}): Dashboard['stock'][number] => ({
  code, name: `Product ${code}`, locations: [], total, photoTotal: total, difference: 0, reorderLevel: null, status: 'OK', review: '', lastCountedBy: '', ...overrides,
});

const dashboard = (overrides: Partial<Dashboard> = {}): Dashboard => ({
  countDate: '2026-11-23', today: '2026-11-27', stock: [], countedCodes: [], recent: [], counters: [],
  sheet: { waiting: 0, refused: 0, late: false, lastError: null }, claude: { usedToday: 0, dailyLimit: 1500 }, ...overrides,
});

describe('expiry', () => {
  it('reads a day as itself and a month as good to its last day, and ignores anything else', () => {
    expect(lastGoodDay('2027-03-15')).toBe('2027-03-15');
    expect(lastGoodDay('2027-02')).toBe('2027-02-28');
    expect(lastGoodDay('2028-02')).toBe('2028-02-29');
    expect(lastGoodDay('2026-12')).toBe('2026-12-31');
    expect(lastGoodDay('')).toBeNull();
    expect(lastGoodDay('March 2027')).toBeNull();
  });

  it('counts whole days across a month end', () => {
    expect(daysFrom('2026-11-27', '2026-12-01')).toBe(4);
    expect(daysFrom('2026-11-27', '2026-11-20')).toBe(-7);
  });

  it('lists what has expired or expires soon, soonest first, with the stock left', () => {
    const products = [
      product('LATER', { expiry: '2027-06' }),
      product('SOON', { expiry: '2026-12-10' }),
      product('PAST', { expiry: '2026-10' }),
      product('NONE'),
    ];
    const list = expiryList(products, [row('PAST', 4)], '2026-11-27', 90);
    expect(list.map((entry) => [entry.product.code, entry.daysLeft, entry.pieces])).toEqual([['PAST', -27, 4], ['SOON', 13, null]]);
  });

  it('says how long is left in words', () => {
    expect([-5, -1, 0, 1, 12].map(expiryWords)).toEqual(['Expired 5 days ago', 'Expired yesterday', 'Expires today', 'Expires tomorrow', '12 days left']);
  });
});

describe('overview', () => {
  it('adds up pieces and their value at selling price, and says what has no price', () => {
    const products = [product('A', { price: 25.5, currency: 'GHS' }), product('B', { price: 0.1, currency: 'GHS' }), product('C'), product('D')];
    const data = dashboard({
      stock: [row('A', 10), row('B', 3), row('C', 2), row('D', -1, { status: 'REORDER', review: 'CHECK' })],
      countedCodes: ['A', 'C'],
      counters: [{ counter: 'Ama', entries: 3, products: 2, today: 2, lastAt: '2026-11-27T10:00:00Z' }],
    });
    expect(overview(products, data, [GHS])).toEqual({
      products: 4, pieces: 15, value: ['GH₵ 255.30'], unpriced: 1, counted: 2, reorder: 1, check: 1, entriesToday: 2,
    });
  });
});

describe('alerts', () => {
  it('puts what is urgent first, and names the products', () => {
    const products = [product('OLD', { name: 'Shea butter', expiry: '2026-11-01' }), product('NEW', { name: 'Cocoa oil', expiry: '2026-12-05', price: 10, currency: 'GHS' })];
    const data = dashboard({
      stock: [row('OLD', 6), row('NEW', 2, { status: 'REORDER', name: 'Cocoa oil' })],
      countedCodes: ['OLD', 'NEW'],
      sheet: { waiting: 3, refused: 0, late: true, lastError: 'timeout' },
      claude: { usedToday: 1300, dailyLimit: 1500 },
    });
    const list = alerts(products, data);
    expect(list.map((alert) => alert.id)).toEqual(['expired', 'expiring', 'reorder', 'sheet-late', 'claude', 'unpriced']);
    expect(list[0]).toMatchObject({ tone: 'danger', title: '1 product has expired', detail: 'Still in stock: Shea butter. Take them off the shelf.' });
    expect(list[1]?.target).toEqual({ tab: 'expiry', window: 'soon' });
    expect(list[3]?.detail).toContain('timeout');
  });

  it('says nothing when all is well', () => {
    const products = [product('A', { price: 1, currency: 'GHS' })];
    expect(alerts(products, dashboard({ stock: [row('A', 5)], countedCodes: ['A'] }))).toEqual([]);
  });
});

describe('product filters', () => {
  it('keeps the products each pill is about', () => {
    const counted = new Set(['A']);
    expect(keepsProduct('uncounted', product('A'), undefined, counted)).toBe(false);
    expect(keepsProduct('uncounted', product('B'), undefined, counted)).toBe(true);
    expect(keepsProduct('reorder', product('A'), row('A', 1, { status: 'REORDER' }), counted)).toBe(true);
    expect(keepsProduct('unpriced', product('A', { price: 3, currency: 'GHS' }), undefined, counted)).toBe(false);
  });
});

describe('byDay', () => {
  it('groups entries under Today, Yesterday and their date', () => {
    const now = new Date(2026, 10, 27, 15, 0);
    const at = (day: number, hour: number) => new Date(2026, 10, day, hour, 0).toISOString();
    const groups = byDay([{ at: at(27, 14) }, { at: at(27, 9) }, { at: at(26, 18) }, { at: at(23, 12) }], now);
    expect(groups.map((group) => [group.day, group.entries.length])).toEqual([['Today', 2], ['Yesterday', 1], ['Mon 23 Nov', 1]]);
  });
});

describe('side by side', () => {
  const side = {
    enabled: true, readings: 9, waiting: 0, failed: 0, lastError: null,
    compared: 0, claudeExact: 0, claudeOff: 0, sam3Exact: 0, sam3Off: 0, changed: 0, sam3HadChange: 0, mixed: 0,
  };
  it('scores each method against the saved counts, once there are any', () => {
    expect(sideBySideScores(side)).toBeNull();
    expect(sideBySideScores({ ...side, compared: 8, claudeExact: 5, claudeOff: 6, sam3Exact: 7, sam3Off: 1 })).toEqual([
      { name: 'Claude', exact: '63%', off: '0.8' },
      { name: 'SAM 3', exact: '88%', off: '0.1' },
    ]);
  });
});
