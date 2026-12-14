import { describe, expect, it } from 'vitest';
import { DETAIL_KEYS, bootstrapSchema, productSchema, saveCountsInputSchema } from './contract';

const product = (details: Record<string, string>) => ({ ...details, code: 'QBH-1', packSize: null, reorderLevel: null, imageUrl: '' });
const allDetails = Object.fromEntries(DETAIL_KEYS.map((key) => [key, key === 'name' ? 'QBH Carrot Oil' : '']));

describe('productSchema', () => {
  it('keeps what a QR code holds', () => {
    expect(productSchema.parse(product({ ...allDetails, qrCode: 'https://qbh.example/p/1' })).qrCode).toBe('https://qbh.example/p/1');
  });

  it('accepts a product from an Apps Script that predates the QR code field', () => {
    const { qrCode: _left_out, ...older } = allDetails;
    expect(productSchema.parse(product(older)).qrCode).toBe('');
  });

  it('still refuses a product that lacks any other detail', () => {
    const { barcode: _left_out, ...broken } = allDetails;
    expect(productSchema.safeParse(product(broken)).success).toBe(false);
  });
});

describe('photo sets', () => {
  const bootstrap = { countDate: '2026-11-24', today: '2026-11-24', locations: ['Shop shelf'], adjustmentTypes: { correct: 'a', add: 'b', remove: 'c' }, products: [], counted: [] };

  it('reads how many photos one count request may hold, and assumes one for an older Apps Script', () => {
    expect(bootstrapSchema.parse({ ...bootstrap, photoSetLimit: 4 }).photoSetLimit).toBe(4);
    expect(bootstrapSchema.parse(bootstrap).photoSetLimit).toBe(1);
  });

  it('reads every photo of a product, and makes a list of the one photo an older Apps Script sends', () => {
    expect(productSchema.parse({ ...product(allDetails), imageUrl: 'a', imageUrls: ['a', 'b'] }).imageUrls).toEqual(['a', 'b']);
    expect(productSchema.parse({ ...product(allDetails), imageUrl: 'a' }).imageUrls).toEqual(['a']);
    expect(productSchema.parse(product(allDetails)).imageUrls).toEqual([]);
    expect(bootstrapSchema.parse(bootstrap).productPhotoLimit).toBe(1);
    expect(bootstrapSchema.parse({ ...bootstrap, productPhotoLimit: 10 }).productPhotoLimit).toBe(10);
  });

  it('reads what the Apps Script can do, and assumes nothing newer of one that does not say', () => {
    expect(bootstrapSchema.parse({ ...bootstrap, actions: ['bootstrap', 'deleteProduct'] }).actions).toContain('deleteProduct');
    expect(bootstrapSchema.parse(bootstrap).actions).toEqual([]);
  });

  it('reads who reads photos, and shows no switch for a server that does not say', () => {
    expect(bootstrapSchema.parse({ ...bootstrap, photoReader: { reader: 'local', claudeFallback: true } }).photoReader).toEqual({ reader: 'local', claudeFallback: true });
    expect(bootstrapSchema.parse({ ...bootstrap, photoReader: { reader: 'auto', claudeFallback: false } }).photoReader?.reader).toBe('auto');
    expect(bootstrapSchema.parse(bootstrap).photoReader).toBeUndefined();
  });

  it('still accepts a save kept on the phone from before rows carried read details', () => {
    const older = { requestId: 'r-1', location: 'Shop shelf', counter: 'Ama', rows: [{ productCode: 'QBH-1', newProduct: null, fullCartons: 0, packSize: null, loosePieces: 3, confidence: 'High', note: '' }] };
    expect(saveCountsInputSchema.parse(older).rows[0]?.details).toBeNull();
  });
});
