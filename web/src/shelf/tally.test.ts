import { describe, expect, it } from 'vitest';
import { dragBox, newReading, tally, type Reading } from './tally';

const answer = { items: [0.95, 0.8, 0.7, 0.4].map((score) => ({ box: [0, 0, 10, 10] as [number, number, number, number], score })), threshold: 0.7 };
const reading = (changes: Partial<Reading> = {}): Reading => ({ ...newReading(answer), ...changes });

describe('tally', () => {
  it('counts what scores at or above the threshold', () => {
    expect(tally(reading())).toEqual({ onPhoto: 3, total: 3 });
    expect(tally(reading({ threshold: 0.3 })).onPhoto).toBe(4);
    expect(tally(reading({ threshold: 0.9 })).onPhoto).toBe(1);
  });

  it('is corrected by taps and buttons, and never goes below nothing', () => {
    expect(tally(reading({ removed: new Set([0]) })).onPhoto).toBe(2);
    // An item below the threshold was not counted to begin with.
    expect(tally(reading({ removed: new Set([3]) })).onPhoto).toBe(3);
    expect(tally(reading({ added: [{ x: 1, y: 1 }, { x: 2, y: 2 }] })).onPhoto).toBe(5);
    expect(tally(reading({ adjust: -1 })).onPhoto).toBe(2);
    expect(tally(reading({ adjust: -9 })).onPhoto).toBe(0);
  });

  it('multiplies by how many deep the stock goes', () => {
    expect(tally(reading({ deep: 3, added: [{ x: 1, y: 1 }] }))).toEqual({ onPhoto: 4, total: 12 });
  });
});

describe('dragBox', () => {
  it('runs either way and stays inside the photo', () => {
    expect(dragBox({ x: 90.4, y: 70 }, { x: -5, y: 10 }, 120, 80)).toEqual([0, 10, 90, 70]);
    expect(dragBox({ x: 10, y: 10 }, { x: 500, y: 500 }, 120, 80)).toEqual([10, 10, 120, 80]);
  });

  it('is nothing when too small to hold an item', () => {
    expect(dragBox({ x: 10, y: 10 }, { x: 14, y: 60 }, 120, 80)).toBeNull();
  });
});
