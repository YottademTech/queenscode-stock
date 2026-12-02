import { DETAIL_KEYS, type Confidence, type CountAnalysis, type CountRowInput, type DetailKey, type EncodedImage, type Product, type ProductDetails, type ShelfAnswer } from '../api/contract';
import type { PreparedPhoto } from '../lib/image';
import { detailErrors, detailProblems, emptyDetails, pickDetails, trimDetails, type DetailErrors } from '../products/details';
import type { Container } from './containers';

export type PhotoStatus =
  /** An open photo set: the counter is still adding detail photos, so it is not sent to Claude yet. */
  | { kind: 'collecting' }
  | { kind: 'waiting' }
  | { kind: 'reading' }
  | { kind: 'done'; note: string }
  /** `retryable` failures (no signal, server busy) are tried again without the counter doing anything. */
  | { kind: 'failed'; message: string; retryable: boolean };

/**
 * The count of a set's first photo on its own, asked for the moment it is taken in the camera, so
 * the counter sees a number before taking the detail photos. `wanted` has not been sent yet.
 */
export type FirstLook =
  | { kind: 'wanted' }
  | { kind: 'counting' }
  | { kind: 'done'; note: string; rows: readonly CountRow[] }
  | { kind: 'failed' };

/**
 * The look at a hover count's video, asked for the moment it ends: the shop's Mac says what one
 * piece looks like and counts the pieces in every view. `checked` is the number the counter settled
 * on after seeing the outlines on the phone, or null while they have not.
 */
export type OutlineLook =
  | { kind: 'wanted' }
  | { kind: 'counting' }
  | { kind: 'done'; phrase: string; counts: readonly number[]; answer: ShelfAnswer; checked: number | null }
  | { kind: 'failed' };

/** How many pieces a finished look stands for: what the counter settled on, else the most found in one view. */
export function lookPieces(look: Extract<OutlineLook, { kind: 'done' }>): number {
  return look.checked ?? Math.max(...look.counts);
}

/** True while a hover count's look is on its way: its set is not sent for reading until the count is in, or has failed. */
export function awaitsLook(photo: Photo): boolean {
  return photo.look?.kind === 'wanted' || photo.look?.kind === 'counting';
}

export type Photo = {
  id: string;
  previewUrl: string;
  image: EncodedImage;
  /**
   * More views of the same stock, kept from a video taken around it. They are counted together
   * with the photo, as one arrangement seen from several angles. Empty for a single photo.
   */
  views: readonly PreparedPhoto[];
  /** Close-ups of the same stock (front, back, markings). Claude reads them in the same request, and counts only the photo and its views. */
  details: readonly PreparedPhoto[];
  /** The place chosen when the photo was taken. It stays with the photo when the counter moves on. */
  location: string;
  /** How many times Claude has been asked to read it and failed. */
  failures: number;
  status: PhotoStatus;
  firstLook?: FirstLook;
  /**
   * `outlines`: a hover count, whose views the shop's Mac counts by outlines and whose close-ups it reads.
   * `hand`: details only, close-ups of one item that the Mac reads, counted by a person. Otherwise Claude reads and counts.
   * In details only there is no stock photo: `image` is the first close-up, and `details` the others.
   */
  countedBy?: 'outlines' | 'hand';
  look?: OutlineLook;
};

export type CountRow = {
  id: string;
  /** The photo this row came from, or null for a row the counter added by hand. */
  photoId: string | null;
  location: string;
  /** null means a product that is not in the Sheet yet; `newProduct` then describes it. */
  productCode: string | null;
  /** What was read from the photos. For a listed product it fills the details the Sheet does not have yet. */
  newProduct: ProductDetails;
  fullCartons: number;
  packSize: number | null;
  loosePieces: number;
  confidence: Confidence;
  note: string;
  /** The side-by-side test's record of the reading this row came from, or null. */
  readingId: string | null;
  /** In a hover count, the words the Mac counted by, so the row's outlines can be opened as it saw them. */
  shelfPhrase?: string;
  /** True for a row from details only until a person enters its count: until then it has none, and cannot be saved. */
  countToEnter?: boolean;
  /** True while the row is on its way to the Sheet; it is then not shown for review. */
  saving: boolean;
};

/** One line of the "Saved" list, kept so the counter can see what went to the Sheet. */
export type SavedCount = { id: string; name: string; pieces: number; location: string; confidence: Confidence; waitingForSignal: boolean };

export type CountState = { photos: readonly Photo[]; rows: readonly CountRow[]; saved: readonly SavedCount[] };

export type Quantities = Pick<CountRow, 'fullCartons' | 'packSize' | 'loosePieces'>;
export type RowDetails = Pick<CountRow, 'productCode' | 'newProduct' | 'confidence' | 'note'>;

export type CountAction =
  | { type: 'photoAdded'; photo: Photo }
  /** A photo taken while photo sets are on: it starts a set, or joins the open one as a detail photo. */
  | { type: 'setPhotoAdded'; photo: Photo; limit: number; firstLook?: boolean }
  | { type: 'firstLookStarted'; photoId: string }
  | { type: 'firstLookSucceeded'; photoId: string; note: string; rows: readonly CountRow[] }
  | { type: 'firstLookFailed'; photoId: string }
  | { type: 'lookStarted'; photoId: string }
  /** `stock` is the view the most was found in, shown for the video from now on. */
  | { type: 'lookSucceeded'; photoId: string; phrase: string; counts: readonly number[]; answer: ShelfAnswer; stock: PreparedPhoto }
  | { type: 'lookFailed'; photoId: string }
  /** The counter saw the outlines on the phone and settled on a number. */
  | { type: 'lookChecked'; photoId: string; pieces: number }
  | { type: 'detailPhotoRemoved'; photoId: string; index: number }
  | { type: 'openSetClosed' }
  | { type: 'readingStarted'; photoId: string }
  /** `stock` is the view to show for the photo from now on: in a hover count, the one the most was found in. */
  | { type: 'readingSucceeded'; photoId: string; note: string; rows: readonly CountRow[]; stock?: PreparedPhoto }
  | { type: 'readingFailed'; photoId: string; message: string; retryable: boolean }
  | { type: 'photoRetried'; photoId: string }
  | { type: 'photoRemoved'; photoId: string }
  /** A row the counter filled in by hand. */
  | { type: 'rowAdded'; row: CountRow }
  | { type: 'rowDetailsChanged'; rowId: string; change: Partial<RowDetails> }
  | { type: 'rowQuantitiesChanged'; rowId: string; change: Partial<Quantities> }
  | { type: 'rowRemoved'; rowId: string }
  | { type: 'savingStarted'; rowIds: readonly string[] }
  | { type: 'rowsSaved'; rowIds: readonly string[]; saved: readonly SavedCount[] }
  | { type: 'savingFailed'; rowIds: readonly string[] };

export const emptyCount: CountState = { photos: [], rows: [], saved: [] };

const SAVED_LIST_LENGTH = 40;

export function countReducer(state: CountState, action: CountAction): CountState {
  switch (action.type) {
    case 'photoAdded':
      return { ...state, photos: [...state.photos, action.photo] };

    case 'setPhotoAdded': {
      const open = state.photos.find((photo) => photo.status.kind === 'collecting');
      if (!open) {
        const first: Photo = { ...action.photo, details: [], status: { kind: 'collecting' }, firstLook: action.firstLook ? { kind: 'wanted' } : undefined };
        return { ...state, photos: [...state.photos, first] };
      }
      // The screen stops the counter before a set is full; a shot that slips past is not counted as a new set.
      if (1 + open.details.length >= action.limit) return state;
      const detail = { image: action.photo.image, previewUrl: action.photo.previewUrl };
      return withPhoto(state, open.id, (photo) => ({ ...photo, details: [...photo.details, detail] }));
    }

    case 'detailPhotoRemoved':
      return withPhoto(state, action.photoId, (photo) => ({ ...photo, details: photo.details.filter((_, index) => index !== action.index) }));

    case 'openSetClosed': {
      const open = state.photos.find((photo) => photo.status.kind === 'collecting');
      if (!open) return state;
      // With no detail photos, the first look already is the whole answer: no second request.
      if (open.details.length === 0 && open.firstLook?.kind === 'done') return finishWith(state, open.id, open.firstLook.note, open.firstLook.rows);
      return withPhoto(state, open.id, (photo) => ({ ...photo, status: { kind: 'waiting' } }));
    }

    case 'firstLookStarted':
      return withPhoto(state, action.photoId, (photo) => ({ ...photo, firstLook: { kind: 'counting' } }));

    case 'firstLookSucceeded': {
      const photo = state.photos.find((candidate) => candidate.id === action.photoId);
      // The photo may have been removed, or the whole set counted, while the first look was on its way.
      if (!photo || photo.status.kind === 'done') return state;
      // The set was closed without detail photos and was waiting for exactly this.
      if (awaitsFirstLook(photo)) return finishWith(state, photo.id, action.note, action.rows);
      return withPhoto(state, photo.id, (current) => ({ ...current, firstLook: { kind: 'done', note: action.note, rows: action.rows } }));
    }

    case 'firstLookFailed':
      // A set waiting on it is then counted the usual way.
      return withPhoto(state, action.photoId, (photo) => ({ ...photo, firstLook: { kind: 'failed' } }));

    case 'lookStarted':
      return withPhoto(state, action.photoId, (photo) => ({ ...photo, look: { kind: 'counting' } }));

    case 'lookSucceeded':
      // Only a look still waited for counts: the photo may have been removed meanwhile.
      return withPhoto(state, action.photoId, (photo) => (photo.look?.kind !== 'counting' ? photo : {
        ...photo,
        image: action.stock.image,
        previewUrl: action.stock.previewUrl,
        look: { kind: 'done', phrase: action.phrase, counts: action.counts, answer: action.answer, checked: null },
      }));

    case 'lookFailed':
      // Its set is then counted with the close-ups, the long way.
      return withPhoto(state, action.photoId, (photo) => (photo.look?.kind !== 'counting' ? photo : { ...photo, look: { kind: 'failed' } }));

    case 'lookChecked':
      return withPhoto(state, action.photoId, (photo) => (photo.look?.kind !== 'done' ? photo : { ...photo, look: { ...photo.look, checked: action.pieces } }));

    case 'readingStarted':
      return withPhoto(state, action.photoId, (photo) => ({ ...photo, status: { kind: 'reading' } }));

    case 'readingSucceeded': {
      // The counter may have removed the photo while Claude was still reading it.
      const photo = state.photos.find((candidate) => candidate.id === action.photoId);
      if (!photo) return state;
      // The stock photo has now been counted twice: once alone, once with its detail photos.
      const rows = photo.firstLook?.kind === 'done' ? flagIfCountsDiffer(photo.firstLook.rows, action.rows) : action.rows;
      const { stock } = action;
      const shown = stock ? withPhoto(state, photo.id, (current) => ({ ...current, image: stock.image, previewUrl: stock.previewUrl })) : state;
      return finishWith(shown, photo.id, action.note, rows);
    }

    case 'readingFailed':
      return withPhoto(state, action.photoId, (photo) => ({
        ...photo,
        failures: photo.failures + 1,
        status: { kind: 'failed', message: action.message, retryable: action.retryable },
      }));

    case 'photoRetried':
      return withPhoto(state, action.photoId, (photo) => ({ ...photo, status: { kind: 'waiting' } }));

    case 'photoRemoved':
      return {
        ...state,
        photos: state.photos.filter((photo) => photo.id !== action.photoId),
        rows: state.rows.filter((row) => row.photoId !== action.photoId),
      };

    case 'rowAdded':
      return { ...state, rows: [...state.rows, action.row] };

    case 'rowDetailsChanged':
      return withRows(state, [action.rowId], (row) => ({ ...row, ...action.change }));

    case 'rowQuantitiesChanged':
      // A person who changes a number has counted it themselves, so the row no longer needs a recheck,
      // and a count that was waiting to be entered now has one.
      return withRows(state, [action.rowId], (row) => ({ ...row, ...action.change, confidence: 'High', countToEnter: false }));

    case 'rowRemoved':
      return { ...state, rows: state.rows.filter((row) => row.id !== action.rowId) };

    case 'savingStarted':
      return withRows(state, action.rowIds, (row) => ({ ...row, saving: true }));

    case 'savingFailed':
      return withRows(state, action.rowIds, (row) => ({ ...row, saving: false }));

    case 'rowsSaved': {
      const savedPhotoIds = new Set(state.rows.filter((row) => action.rowIds.includes(row.id)).map((row) => row.photoId));
      const rows = state.rows.filter((row) => !action.rowIds.includes(row.id));
      // A photo leaves the screen once everything read from it is in the Sheet.
      const photos = state.photos.filter((photo) => !savedPhotoIds.has(photo.id) || rows.some((row) => row.photoId === photo.id));
      return { photos, rows, saved: [...action.saved, ...state.saved].slice(0, SAVED_LIST_LENGTH) };
    }

    default: {
      const unhandled: never = action;
      return unhandled;
    }
  }
}

/** True for a set closed without detail photos whose first look is still on its way: that answer is the count. */
export function awaitsFirstLook(photo: Photo): boolean {
  return photo.status.kind === 'waiting' && photo.details.length === 0 && photo.firstLook?.kind === 'counting';
}

function finishWith(state: CountState, photoId: string, note: string, rows: readonly CountRow[]): CountState {
  return {
    // Once counted, the other views of a video are not needed again, and they are the largest
    // thing held for it. Their pictures are let go; how many there were stays, for the screen.
    ...withPhoto(state, photoId, (photo) => ({ ...photo, status: { kind: 'done', note }, views: photo.views.map(() => EMPTY_VIEW) })),
    rows: [...state.rows, ...rows],
  };
}

const EMPTY_VIEW: PreparedPhoto = { image: { data: '', mediaType: 'image/jpeg' }, previewUrl: '' };

/** The server's limit on a row's note. */
const NOTE_MAX = 300;

const tally = (rows: readonly CountRow[]) => ({
  full: rows.reduce((sum, row) => sum + row.fullCartons, 0),
  loose: rows.reduce((sum, row) => sum + row.loosePieces, 0),
});
const describeTally = ({ full, loose }: { full: number; loose: number }) => (full > 0 ? `${full} full and ${loose} loose` : `${loose}`);

/**
 * Two counts of the same photo that disagree mean the photo is hard to count. The rows are then
 * marked Low, with both numbers in the note, so the counter checks them by hand.
 */
export function flagIfCountsDiffer(first: readonly CountRow[], second: readonly CountRow[]): readonly CountRow[] {
  const [before, after] = [tally(first), tally(second)];
  if (before.full === after.full && before.loose === after.loose) return second;
  const warning = `Counted twice with different results: ${describeTally(before)}, then ${describeTally(after)}. Count by hand.`;
  return second.map((row) => ({ ...row, confidence: 'Low' as const, note: `${warning} ${row.note}`.trim().slice(0, NOTE_MAX) }));
}

function withPhoto(state: CountState, photoId: string, change: (photo: Photo) => Photo): CountState {
  return { ...state, photos: state.photos.map((photo) => (photo.id === photoId ? change(photo) : photo)) };
}

function withRows(state: CountState, rowIds: readonly string[], change: (row: CountRow) => CountRow): CountState {
  return { ...state, rows: state.rows.map((row) => (rowIds.includes(row.id) ? change(row) : row)) };
}

// --- What a row means ------------------------------------------------------

/** An empty row for the counter to fill in by hand: counted by a person, so High confidence. */
export function handRow(id: string, location: string): CountRow {
  return {
    id, photoId: null, location, productCode: null, newProduct: emptyDetails(),
    fullCartons: 0, packSize: null, loosePieces: 0, confidence: 'High', note: '', readingId: null, saving: false,
  };
}

/** Claude's reading of one photo, as rows for the place where the photo was taken. */
export function rowsFromAnalysis(photo: Photo, analysis: CountAnalysis, nextId: () => string): CountRow[] {
  return analysis.items.map((item) => ({
    id: nextId(),
    photoId: photo.id,
    location: photo.location,
    productCode: item.productCode,
    newProduct: pickDetails(item),
    fullCartons: item.fullCartons,
    packSize: item.packSize,
    loosePieces: item.loosePieces,
    confidence: item.confidence,
    note: item.note,
    readingId: analysis.readingId ?? null,
    ...(item.outlines ? { shelfPhrase: item.outlines.phrase } : {}),
    // Details only: the Mac read the close-ups and counted nothing. A person enters the count.
    ...(photo.countedBy === 'hand' ? { fullCartons: 0, packSize: null, loosePieces: 0, countToEnter: true } : {}),
    saving: false,
  }));
}

export function findProduct(products: readonly Product[], code: string | null): Product | null {
  return products.find((product) => product.code === code) ?? null;
}

/** Pieces per bag, sack or carton: the row's own value wins, otherwise the one recorded for the product. */
export function packSizeFor(quantities: Quantities, product: Product | null): number | null {
  return quantities.packSize ?? product?.packSize ?? null;
}

export function totalPieces(quantities: Quantities, product: Product | null): number {
  return quantities.fullCartons * (packSizeFor(quantities, product) ?? 0) + quantities.loosePieces;
}

export type RowErrors = { product?: string; packSize?: string; pieces?: string; details: DetailErrors };

/** What a row from details only says until its count is entered. */
export const COUNT_TO_ENTER = 'Enter the count: how many there are here.';

/** Everything that would make the server refuse this row, by the field it is about. */
export function rowErrors(row: CountRow, products: readonly Product[], unit: Container): RowErrors {
  const product = findProduct(products, row.productCode);
  return {
    product: row.productCode !== null && !product ? 'This product is no longer in the Sheet. Choose it again.' : undefined,
    packSize: row.fullCartons > 0 && !packSizeFor(row, product) ? `Enter the pieces per ${unit.one}.` : undefined,
    pieces: row.countToEnter ? COUNT_TO_ENTER : undefined,
    details: row.productCode === null ? detailErrors(row.newProduct) : {},
  };
}

/** The same checks as one list, in words the counter can act on. */
export function rowProblems(row: CountRow, products: readonly Product[], unit: Container): string[] {
  const errors = rowErrors(row, products, unit);
  return [...Object.values(errors.details), errors.product, errors.packSize, errors.pieces].filter((error): error is string => !!error);
}

export function savedCount(row: CountRow, products: readonly Product[], waitingForSignal: boolean): SavedCount {
  const product = findProduct(products, row.productCode);
  return {
    id: row.id,
    name: product?.name ?? (row.newProduct.name.trim() || row.productCode || 'Product'),
    pieces: totalPieces(row, product),
    location: row.location,
    confidence: row.confidence,
    waitingForSignal,
  };
}

/**
 * What the camera shows once a photo is counted: the pieces in all, what they are, and the full
 * bags, sacks or cartons whose size nobody has entered yet, which cannot be turned into pieces.
 */
export function countSummary(rows: readonly CountRow[], products: readonly Product[]): { pieces: number; unsizedPacks: number; label: string } {
  let pieces = 0;
  let unsizedPacks = 0;
  for (const row of rows) {
    const product = findProduct(products, row.productCode);
    pieces += totalPieces(row, product);
    if (!packSizeFor(row, product)) unsizedPacks += row.fullCartons;
  }
  const [only] = rows;
  const label = rows.length === 1 && only
    ? findProduct(products, only.productCode)?.name ?? (only.newProduct.name.trim() || 'New product')
    : rows.length > 1 ? `${rows.length} products` : '';
  return { pieces, unsizedPacks, label };
}

/** The size of a set: its stock, taken as one photo or as one video, plus its detail photos. */
export function photoCount(photo: Photo): number {
  return 1 + photo.details.length;
}

/** How many pictures of the stock are counted together: the photo, plus the other views from a video. */
export function viewCount(photo: Photo): number {
  return 1 + photo.views.length;
}

/**
 * The details of a listed product that saving this row will fill in: those read from the photos
 * that the Sheet does not have yet. The server applies the same rule, and it is the one that
 * decides. A Low-confidence row fills too: the counter confirms the product before saving.
 */
export function detailsToFill(row: CountRow, product: Product | null): DetailKey[] {
  if (!product || readDetails(row) === null) return [];
  return DETAIL_KEYS.filter((key) => key !== 'name' && product[key] === '' && row.newProduct[key].trim() !== '');
}

/** What was read from the photos, when there is anything the server would accept. */
function readDetails(row: CountRow): ProductDetails | null {
  const details = trimDetails(row.newProduct);
  const hasAny = DETAIL_KEYS.some((key) => key !== 'name' && details[key] !== '');
  // The name is not checked: a listed product keeps its own.
  return hasAny && detailProblems({ ...details, name: 'listed' }).length === 0 ? details : null;
}

export function toCountRowInput(row: CountRow): CountRowInput {
  const isNew = row.productCode === null;
  return {
    productCode: row.productCode,
    newProduct: isNew ? trimDetails(row.newProduct) : null,
    details: isNew ? null : readDetails(row),
    fullCartons: row.fullCartons,
    packSize: row.packSize,
    loosePieces: row.loosePieces,
    confidence: row.confidence,
    note: row.note.trim(),
    readingId: row.readingId,
  };
}

/** How many rows name the same listed product at the same place: more than one means their totals add up. */
export function rowsPerProduct(rows: readonly CountRow[]): (row: CountRow) => number {
  const key = (row: CountRow) => JSON.stringify([row.productCode, row.location]);
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (row.productCode !== null) counts.set(key(row), (counts.get(key(row)) ?? 0) + 1);
  }
  return (row) => (row.productCode === null ? 1 : counts.get(key(row)) ?? 1);
}

export function groupByLocation(rows: readonly CountRow[]): Map<string, CountRow[]> {
  const groups = new Map<string, CountRow[]>();
  for (const row of rows) groups.set(row.location, [...(groups.get(row.location) ?? []), row]);
  return groups;
}
