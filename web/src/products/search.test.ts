import { describe, expect, it } from 'vitest';
import type { Product } from '../api/contract';
import { emptyDetails } from './details';
import { listedTwin, matchesSearch, takenAlready } from './search';

const product = (overrides: Partial<Product> = {}): Product => ({
  ...emptyDetails(),
  code: 'LGCFF', name: 'Lovillea Gelly Cologne Fruity Floral', size: '100 ml', barcode: '4902806012538', brand: 'Mandom', category: 'Body cologne',
  packSize: null, reorderLevel: null, unavailable: '', imageUrl: '', imageUrls: [], price: null, currency: '',
  ...overrides,
});

describe('product search', () => {
  it('matches every typed word anywhere in the name, size, code, barcode, brand or category, in any case', () => {
    expect(matchesSearch(product(), '')).toBe(true);
    expect(matchesSearch(product(), 'lovillea')).toBe(true);
    expect(matchesSearch(product(), 'FRUITY  cologne')).toBe(true);
    expect(matchesSearch(product(), '100 ml')).toBe(true);
    expect(matchesSearch(product(), '4902806')).toBe(true);
    expect(matchesSearch(product(), 'mandom')).toBe(true);
    expect(matchesSearch(product(), 'lgcff')).toBe(true);
  });

  it('leaves out a product missing any of the words', () => {
    expect(matchesSearch(product(), 'lovillea musk')).toBe(false);
    expect(matchesSearch(product(), 'cussons')).toBe(false);
  });
});

describe('recognising a product that is already listed', () => {
  const listed = [product(), product({ code: 'QBHCO-100', name: 'QBH Carrot Oil', size: '100ml', barcode: '' }), product({ code: 'QBHCO-250', name: 'QBH Carrot Oil 250ml', size: '250ml', barcode: '' })];
  const read = (name: string, size = '', barcode = '') => ({ name, size, barcode });

  it('goes by the barcode first, whatever the label was read as', () => {
    expect(listedTwin(listed, read('Lovilea Gely Cologne', '100ml', '4902806012538'))?.code).toBe('LGCFF');
  });

  it('goes by the name, in any case and spacing, with the same size where both say one', () => {
    expect(listedTwin(listed, read('  qbh   carrot OIL ', '100ml'))?.code).toBe('QBHCO-100');
    expect(listedTwin(listed, read('QBH Carrot Oil'))?.code).toBe('QBHCO-100');
    // The name of a second size is the name with its size added.
    expect(listedTwin(listed, read('QBH Carrot Oil', '250ml'))?.code).toBe('QBHCO-250');
  });

  it('finds nothing for a product that is new, or for a label with no name and no barcode', () => {
    expect(listedTwin(listed, read('QBH Carrot Oil', '500ml'))).toBeNull();
    expect(listedTwin(listed, read('QBH Shea Butter', '100ml'))).toBeNull();
    expect(listedTwin(listed, read('', '100ml'))).toBeNull();
  });
});

describe('telling a product already taken from another variant of it', () => {
  const listed = [
    product({ variant: 'Fruity Floral' }),
    product({ code: 'QBHCO-100', name: 'QBH Carrot Oil', size: '100ml', barcode: '', variant: '' }),
  ];
  const read = (productCode: string | null, details: Partial<{ name: string; size: string; barcode: string; variant: string }>) =>
    ({ productCode, details: { name: '', size: '', barcode: '', variant: '', ...details } });

  it('is the product the reader named, or the one the details are the twin of', () => {
    expect(takenAlready(listed, read('QBHCO-100', { name: 'QBH Carrot Oil' }))?.code).toBe('QBHCO-100');
    expect(takenAlready(listed, read(null, { name: 'qbh carrot oil', size: '100ml' }))?.code).toBe('QBHCO-100');
    expect(takenAlready(listed, read(null, { name: 'Read badly', barcode: '4902806012538' }))?.code).toBe('LGCFF');
  });

  it('is nothing for a new product, or for a code no longer in the list', () => {
    expect(takenAlready(listed, read(null, { name: 'QBH Shea Butter' }))).toBeNull();
    expect(takenAlready(listed, read('GONE-1', { name: 'QBH Carrot Oil' }))).toBeNull();
  });

  it('is nothing for another variant: a different barcode, or a different variant where both say one', () => {
    const lovillea = { name: 'Lovillea Gelly Cologne Fruity Floral', size: '100 ml' };
    expect(takenAlready(listed, read('LGCFF', { ...lovillea, barcode: '4902806012545' }))).toBeNull();
    expect(takenAlready(listed, read('LGCFF', { ...lovillea, variant: 'Sweet Musk' }))).toBeNull();
    // The same barcode is the same product, whatever the variant was read as.
    expect(takenAlready(listed, read('LGCFF', { ...lovillea, barcode: '4902806012538', variant: 'Sweet Musk' }))?.code).toBe('LGCFF');
    // A variant only one of them states does not make them different.
    expect(takenAlready(listed, read('LGCFF', lovillea))?.code).toBe('LGCFF');
    expect(takenAlready(listed, read('QBHCO-100', { name: 'QBH Carrot Oil', variant: 'Original' }))?.code).toBe('QBHCO-100');
  });
});
