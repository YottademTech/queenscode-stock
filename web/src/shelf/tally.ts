import type { ShelfAnswer } from '../api/contract';

export type Point = { x: number; y: number };
export type Box = [number, number, number, number];

/** What the Mac found in a photo, and what the counter has since corrected by hand. */
export type Reading = {
  items: ShelfAnswer['items'];
  /** An item counts when its score is at or above this. The slider moves it. */
  threshold: number;
  /** Found items tapped off, by their place in `items`. */
  removed: ReadonlySet<number>;
  /** Spots tapped on the photo for items it missed. */
  added: readonly Point[];
  /** The − and + buttons. */
  adjust: number;
  /** How many deep the stock goes: more of the same behind each item in view. */
  deep: number;
};

export const newReading = (answer: ShelfAnswer): Reading => ({ ...answer, removed: new Set(), added: [], adjust: 0, deep: 1 });

/**
 * How many are on the photo and in all. On the photo: what was found at or above the threshold,
 * less the ones tapped off, plus the ones tapped on, plus the − and + buttons. In all: that many
 * for every row deep.
 */
export function tally({ items, threshold, removed, added, adjust, deep }: Reading): { onPhoto: number; total: number } {
  const found = items.filter((item, index) => item.score >= threshold && !removed.has(index)).length;
  const onPhoto = Math.max(0, found + added.length + adjust);
  return { onPhoto, total: onPhoto * deep };
}

/** The box dragged between two points, kept inside the photo. Null when too small to hold an item. */
export function dragBox(start: Point, end: Point, width: number, height: number, least = 8): Box | null {
  const within = (value: number, most: number) => Math.min(Math.max(value, 0), most);
  const left = within(Math.min(start.x, end.x), width);
  const right = within(Math.max(start.x, end.x), width);
  const top = within(Math.min(start.y, end.y), height);
  const bottom = within(Math.max(start.y, end.y), height);
  if (right - left < least || bottom - top < least) return null;
  return [Math.round(left), Math.round(top), Math.round(right), Math.round(bottom)];
}
