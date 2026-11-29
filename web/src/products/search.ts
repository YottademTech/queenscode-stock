import type { Product } from '../api/contract';

/** Whether a product matches what was typed: every word must appear in its name, size, code, barcode, brand or category. */
export function matchesSearch(product: Product, search: string): boolean {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const text = [product.name, product.size, product.code, product.barcode, product.brand, product.category].join(' ').toLowerCase();
  return words.every((word) => text.includes(word));
}

const sameText = (left: string, right: string) => left.toLowerCase().replace(/\s+/g, ' ').trim() === right.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * The listed product that newly read details belong to, if any: the same barcode, or the same name
 * with the same size where both say one. The name rule is the server's own (matchProductByName),
 * which attaches a count to that product when it is saved; this lets the screen say so beforehand.
 */
export function listedTwin(products: readonly Product[], details: { name: string; size: string; barcode: string }): Product | null {
  const name = details.name.trim();
  const barcode = details.barcode.trim();
  if (barcode !== '') {
    const byBarcode = products.find((product) => product.barcode === barcode);
    if (byBarcode) return byBarcode;
  }
  if (name === '') return null;
  const sized = details.size.trim() ? `${name} ${details.size.trim()}` : name;
  return products.find((product) =>
    (sameText(product.name, name) && (!product.size || !details.size.trim() || sameText(product.size, details.size)))
    || sameText(product.name, sized)) ?? null;
}

/** How a product is named in a list: its name, with the size when there is one. */
export function productLabel(product: Product): string {
  return product.size ? `${product.name} (${product.size})` : product.name;
}
