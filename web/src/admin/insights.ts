import type { Currency, Dashboard, Product } from '../api/contract';
import { formatPrice } from '../products/price';

// What the admin page works out from the products and the dashboard. Pure, so it is tested on its own.

type StockRow = Dashboard['stock'][number];

const DAY_MS = 86_400_000;
/** "Expiring soon" on the admin page: within this many days. */
export const SOON_DAYS = 30;
/** How far ahead the expiry list looks. */
export const AHEAD_DAYS = 90;

/**
 * The last day a product is good for. A label that shows only a month and year ("2027-03") is good
 * to the end of that month. Anything else is not a date the app wrote, and is left out.
 */
export function lastGoodDay(expiry: string): string | null {
  const text = expiry.trim();
  const day = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.exec(text);
  if (day) return text;
  const month = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(text);
  if (!month) return null;
  // Day 0 of the next month is the last day of this one.
  const last = new Date(Date.UTC(Number(month[1]), Number(month[2]), 0));
  return last.toISOString().slice(0, 10);
}

/** Whole days from one YYYY-MM-DD to another: negative when `to` is earlier. */
export function daysFrom(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

export type ExpiryEntry = {
  product: Product;
  lastDay: string;
  /** Days from today to the last good day: 0 is today, negative is past. */
  daysLeft: number;
  /** Pieces in stock in the open stocktake, or null when it is not in the stock list. */
  pieces: number | null;
};

/** Products that have expired or expire within `aheadDays`, soonest first. */
export function expiryList(products: readonly Product[], stock: readonly StockRow[], today: string, aheadDays = AHEAD_DAYS): ExpiryEntry[] {
  const piecesByCode = new Map(stock.map((row) => [row.code, row.total]));
  const entries: ExpiryEntry[] = [];
  for (const product of products) {
    const lastDay = lastGoodDay(product.expiry);
    if (lastDay === null) continue;
    const daysLeft = daysFrom(today, lastDay);
    if (daysLeft > aheadDays) continue;
    entries.push({ product, lastDay, daysLeft, pieces: piecesByCode.get(product.code) ?? null });
  }
  return entries.sort((a, b) => a.daysLeft - b.daysLeft || a.product.name.localeCompare(b.product.name));
}

/** "Expired 3 days ago", "Expires today", "12 days left". */
export function expiryWords(daysLeft: number): string {
  if (daysLeft < -1) return `Expired ${-daysLeft} days ago`;
  if (daysLeft === -1) return 'Expired yesterday';
  if (daysLeft === 0) return 'Expires today';
  if (daysLeft === 1) return 'Expires tomorrow';
  return `${daysLeft} days left`;
}

export type Overview = {
  products: number;
  /** Pieces in stock across every place, from the open stocktake. */
  pieces: number;
  /** Stock value at selling price, one line per currency, largest first. */
  value: string[];
  /** Products in stock that have no price, so are missing from the value. */
  unpriced: number;
  counted: number;
  reorder: number;
  check: number;
  entriesToday: number;
};

export function overview(products: readonly Product[], dashboard: Dashboard, currencies: readonly Currency[]): Overview {
  const piecesByCode = new Map(dashboard.stock.map((row) => [row.code, row.total ?? 0]));
  const valueByCurrency = new Map<string, number>();
  let unpriced = 0;
  for (const product of products) {
    const pieces = Math.max(piecesByCode.get(product.code) ?? 0, 0);
    if (pieces === 0) continue;
    if (product.price === null || product.currency === '') {
      unpriced += 1;
      continue;
    }
    valueByCurrency.set(product.currency, (valueByCurrency.get(product.currency) ?? 0) + product.price * pieces);
  }
  const counted = new Set(dashboard.countedCodes);
  return {
    products: products.length,
    pieces: dashboard.stock.reduce((sum, row) => sum + Math.max(row.total ?? 0, 0), 0),
    value: [...valueByCurrency].sort((a, b) => b[1] - a[1]).map(([code, amount]) => formatPrice(roundMoney(amount), code, currencies)),
    unpriced,
    counted: products.filter((product) => counted.has(product.code)).length,
    reorder: dashboard.stock.filter((row) => row.status === 'REORDER').length,
    check: dashboard.stock.filter((row) => row.review === 'CHECK').length,
    entriesToday: dashboard.counters.reduce((sum, counter) => sum + counter.today, 0),
  };
}

/** Sums of prices pick up float dust (0.1 + 0.2); a total is shown to the pesewa. */
const roundMoney = (amount: number) => Math.round(amount * 1000) / 1000;

/** Where on the admin page an alert takes the reader. */
export type AlertTarget =
  | { tab: 'expiry'; window: 'expired' | 'soon' }
  | { tab: 'products'; filter: ProductFilter }
  | { tab: 'activity' }
  | null;

export type Alert = { id: string; tone: 'danger' | 'warn' | 'info'; title: string; detail: string; target: AlertTarget };

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** A few names, then how many more: "A, B and 3 more". */
function someNames(names: readonly string[], shown = 2): string {
  if (names.length <= shown + 1) return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? '');
  return `${names.slice(0, shown).join(', ')} and ${names.length - shown} more`;
}

/** What needs the owner's attention, most urgent first. Worked out from the data, so it is never out of date. */
export function alerts(products: readonly Product[], dashboard: Dashboard): Alert[] {
  const list: Alert[] = [];
  const expiry = expiryList(products, dashboard.stock, dashboard.today, SOON_DAYS);
  const expired = expiry.filter((entry) => entry.daysLeft < 0);
  const soon = expiry.filter((entry) => entry.daysLeft >= 0);

  if (dashboard.sheet.refused > 0) {
    list.push({
      id: 'sheet-refused', tone: 'danger',
      title: `${plural(dashboard.sheet.refused, 'change', 'changes')} never reached the Google Sheet`,
      detail: 'The app has them. The Sheet refused them in the last 30 days, often because a tab is full.',
      target: null,
    });
  }
  if (expired.length > 0) {
    const inStock = expired.filter((entry) => (entry.pieces ?? 0) > 0);
    list.push({
      id: 'expired', tone: 'danger',
      title: `${plural(expired.length, 'product has', 'products have')} expired`,
      detail: inStock.length > 0
        ? `Still in stock: ${someNames(inStock.map((entry) => entry.product.name))}. Take them off the shelf.`
        : someNames(expired.map((entry) => entry.product.name)),
      target: { tab: 'expiry', window: 'expired' },
    });
  }
  if (soon.length > 0) {
    list.push({
      id: 'expiring', tone: 'warn',
      title: `${plural(soon.length, 'product expires', 'products expire')} within ${SOON_DAYS} days`,
      detail: someNames(soon.map((entry) => entry.product.name)),
      target: { tab: 'expiry', window: 'soon' },
    });
  }
  const reorder = dashboard.stock.filter((row) => row.status === 'REORDER');
  if (reorder.length > 0) {
    list.push({
      id: 'reorder', tone: 'warn',
      title: `${plural(reorder.length, 'product is', 'products are')} at or below the reorder level`,
      detail: someNames(reorder.map((row) => row.name)),
      target: { tab: 'products', filter: 'reorder' },
    });
  }
  const check = dashboard.stock.filter((row) => row.review === 'CHECK');
  if (check.length > 0) {
    list.push({
      id: 'check', tone: 'warn',
      title: `${plural(check.length, 'count needs', 'counts need')} a second check`,
      detail: `Claude was unsure. Count by hand: ${someNames(check.map((row) => row.name))}.`,
      target: { tab: 'products', filter: 'check' },
    });
  }
  if (dashboard.sheet.late) {
    list.push({
      id: 'sheet-late', tone: 'warn',
      title: `The Google Sheet is behind by ${plural(dashboard.sheet.waiting, 'change', 'changes')}`,
      detail: `Nothing is lost: the app has them and keeps sending.${dashboard.sheet.lastError ? ` Last problem: ${dashboard.sheet.lastError}` : ''}`,
      target: null,
    });
  }
  const { usedToday, dailyLimit } = dashboard.claude;
  if (usedToday >= dailyLimit * 0.8) {
    list.push({
      id: 'claude', tone: usedToday >= dailyLimit ? 'danger' : 'warn',
      title: usedToday >= dailyLimit ? "Today's photo limit is used up" : `Claude has read ${usedToday} of ${dailyLimit} photos today`,
      detail: 'Counting by photo stops at the limit until tomorrow (UTC). Counting by hand still works.',
      target: null,
    });
  }
  const counted = new Set(dashboard.countedCodes);
  const uncounted = products.filter((product) => !counted.has(product.code));
  if (uncounted.length > 0) {
    list.push({
      id: 'uncounted', tone: 'info',
      title: `${plural(uncounted.length, 'product is', 'products are')} not counted yet`,
      detail: 'In this stocktake.',
      target: { tab: 'products', filter: 'uncounted' },
    });
  }
  const unpriced = products.filter((product) => product.price === null);
  if (unpriced.length > 0) {
    list.push({
      id: 'unpriced', tone: 'info',
      title: `${plural(unpriced.length, 'product has', 'products have')} no price`,
      detail: 'They are left out of the stock value.',
      target: { tab: 'products', filter: 'unpriced' },
    });
  }
  return list;
}

export const PRODUCT_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'reorder', label: 'Reorder' },
  { id: 'check', label: 'Check' },
  { id: 'uncounted', label: 'Not counted' },
  { id: 'unpriced', label: 'No price' },
] as const;
export type ProductFilter = (typeof PRODUCT_FILTERS)[number]['id'];

export function keepsProduct(filter: ProductFilter, product: Product, row: StockRow | undefined, counted: ReadonlySet<string>): boolean {
  switch (filter) {
    case 'all': return true;
    case 'reorder': return row?.status === 'REORDER';
    case 'check': return row?.review === 'CHECK';
    case 'uncounted': return !counted.has(product.code);
    case 'unpriced': return product.price === null;
  }
}

/** Entries grouped by the phone's calendar day, newest day first, each named "Today", "Yesterday" or by its date. */
export function byDay<T extends { at: string }>(entries: readonly T[], now: Date): { day: string; entries: T[] }[] {
  const dayOf = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const today = dayOf(now);
  const yesterday = dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const label = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  const groups: { day: string; entries: T[] }[] = [];
  let last = '';
  for (const entry of entries) {
    const date = new Date(entry.at);
    const key = dayOf(date);
    if (key !== last) {
      groups.push({ day: key === today ? 'Today' : key === yesterday ? 'Yesterday' : label.format(date), entries: [] });
      last = key;
    }
    groups.at(-1)?.entries.push(entry);
  }
  return groups;
}

const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
export const timeOf = (iso: string) => clock.format(new Date(iso));

export type SideBySide = NonNullable<Dashboard['sideBySide']>;

/** Each method's record against what counters saved, for the side-by-side card. Null until something is compared. */
export function sideBySideScores(side: SideBySide): { name: string; exact: string; off: string }[] | null {
  if (side.compared === 0) return null;
  const score = (name: string, exact: number, off: number) => ({
    name, exact: `${Math.round((exact / side.compared) * 100)}%`, off: (off / side.compared).toFixed(1),
  });
  return [score('Claude', side.claudeExact, side.claudeOff), score('SAM 3', side.sam3Exact, side.sam3Off)];
}
