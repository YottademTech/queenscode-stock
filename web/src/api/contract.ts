import { z } from 'zod';

// The shapes the Apps Script backend (apps-script/Code.gs) accepts and returns.

export const confidenceSchema = z.enum(['High', 'Medium', 'Low']);
export type Confidence = z.infer<typeof confidenceSchema>;

export const adjustmentKinds = ['correct', 'add', 'remove'] as const;
export type AdjustmentKind = (typeof adjustmentKinds)[number];

/** Every product detail the app keeps, all as text. Mirrors DETAIL_FIELDS in apps-script/Code.gs. */
export const DETAIL_KEYS = [
  'name', 'size', 'barcode', 'category', 'expiry', 'brand', 'variant', 'description', 'batchNumber', 'manufactureDate',
  'manufacturer', 'countryOfOrigin', 'ingredients', 'directions', 'otherDetails', 'labelText', 'qrCode',
] as const;
export type DetailKey = (typeof DETAIL_KEYS)[number];
export type ProductDetails = Record<DetailKey, string>;

const productDetailsShape = {
  ...(Object.fromEntries(DETAIL_KEYS.map((key) => [key, z.string()])) as Record<DetailKey, z.ZodString>),
  // Added after the first release. The app and the Apps Script are deployed separately, so a
  // script that has not been updated yet leaves it out; the app must still load.
  qrCode: z.string().default(''),
};

/** Why a product can be marked as not for sale. It stays in the list, with its stock and its counts. */
export const unavailableReasons = ['expired', 'discontinued', 'challenged'] as const;
/** Empty for a product that is available, or the reason it is not. */
export type Availability = '' | (typeof unavailableReasons)[number];

export const productSchema = z
  .object({
    ...productDetailsShape,
    code: z.string(),
    packSize: z.number().nullable(),
    reorderLevel: z.number().nullable(),
    // A backend from before this says nothing, and a reason this app does not know reads as available.
    unavailable: z.enum(['', ...unavailableReasons]).default('').catch(''),
    /** The first photo, the one the product list shows. */
    imageUrl: z.string(),
    // Every photo of the product, in order. An Apps Script from before several photos sends only imageUrl.
    imageUrls: z.array(z.string()).optional(),
    /** Selling price per piece, in the currency's major unit (cedis, not pesewas). Set by a person, never by Claude. */
    price: z.number().nullable().default(null),
    /** ISO 4217 code of the price's currency, such as GHS; empty when there is no price. */
    currency: z.string().default(''),
    // A fingerprint of the product as loaded, sent back with an edit so the Apps Script can refuse
    // one made from an older copy. An Apps Script from before this sends none, and checks nothing.
    version: z.string().optional(),
  })
  .transform((product) => ({ ...product, imageUrls: product.imageUrls ?? (product.imageUrl ? [product.imageUrl] : []) }));
export type Product = z.infer<typeof productSchema>;

export const currencySchema = z.object({ code: z.string(), name: z.string(), shortName: z.string(), decimals: z.number().int().min(0).max(3) });
export type Currency = z.infer<typeof currencySchema>;

/**
 * Who reads the shop's photos: `claude`, which reads until the admin switches, or `local` for the
 * free model on the shop's Mac, which can fall back to Claude when the Mac does not answer. `auto`
 * comes only from a server before Claude was the default: labels on the Mac, counts with Claude.
 */
export const photoReaderSchema = z.object({ reader: z.enum(['auto', 'claude', 'local']), claudeFallback: z.boolean() });
export type PhotoReader = z.infer<typeof photoReaderSchema>;

export const bootstrapSchema = z.object({
  countDate: z.string(),
  today: z.string(),
  locations: z.array(z.string()).min(1),
  adjustmentTypes: z.object({ correct: z.string(), add: z.string(), remove: z.string() }),
  products: z.array(productSchema),
  counted: z.array(z.object({ code: z.string(), location: z.string(), pieces: z.number() })),
  // How many photos one count request may hold: the count photo plus detail photos. An Apps Script
  // from before photo sets does not say, and reads one photo.
  photoSetLimit: z.number().int().min(1).default(1),
  // How many views of the same stock one count may hold: the moments kept from a video taken around
  // it. A backend from before counting from a video does not say, and counts from one photo.
  countViewLimit: z.number().int().min(1).default(1),
  // How much photo data one request may carry, in base64 characters. Hosts differ a great deal
  // (some refuse anything over 4.5 MB), so the app sizes a video's views to fit. An older backend
  // does not say.
  requestLimit: z.number().int().positive().optional(),
  // How many photos one product can hold. An Apps Script from before several photos keeps one, and
  // replaces it when a new one is sent.
  productPhotoLimit: z.number().int().min(1).default(1),
  // The currencies a price can be in. An Apps Script from before prices sends none, and the app
  // then shows no price fields.
  currencies: z.array(currencySchema).default([]),
  // What the deployed Apps Script can do. One from before it said so offers nothing newer.
  actions: z.array(z.string()).default([]),
  // Whether the backend keeps a product's availability. One from before it says nothing, and marking is not offered.
  marksUnavailable: z.boolean().default(false),
  // Whether the shop's Mac has set up a shelf counter (SAM 3). A backend from before it says nothing.
  shelfCounter: z.boolean().default(false),
  // Who reads photos. A backend from before the admin's switch says nothing, and no switch is shown.
  photoReader: photoReaderSchema.optional(),
});
export type Bootstrap = z.infer<typeof bootstrapSchema>;

/** Whether counting with outlines can be offered: the server passes photos on, and a counter has been set up. */
export const offersShelfCount = (bootstrap: Bootstrap) => bootstrap.shelfCounter && bootstrap.actions.includes('shelfCount');

/**
 * What the shelf counter found in a photo: a box around each item, in the photo's pixels, with how
 * sure it is, and the score at or above which it suggests counting an item.
 */
export const shelfAnswerSchema = z.object({
  items: z.array(z.object({ box: z.tuple([z.number(), z.number(), z.number(), z.number()]), score: z.number() })),
  threshold: z.number(),
});
export type ShelfAnswer = z.infer<typeof shelfAnswerSchema>;

/**
 * The first half of a hover count, back the moment the video ends: the words the Mac counted by, how
 * many it found in each view, which view held the most, and the outlines in that view.
 */
export const hoverLookSchema = z.object({
  phrase: z.string(),
  counts: z.array(z.number().int().min(0)).min(1),
  view: z.number().int().min(0),
  answer: shelfAnswerSchema,
});
export type HoverLook = z.infer<typeof hoverLookSchema>;

export const countAnalysisSchema = z.object({
  photoNote: z.string(),
  items: z.array(
    z.object({
      ...productDetailsShape,
      productCode: z.string().nullable(),
      fullCartons: z.number(),
      packSize: z.number().nullable(),
      loosePieces: z.number(),
      confidence: confidenceSchema,
      note: z.string(),
      /** In a hover count: the words the shop's Mac counted by, and which view it found the most in. */
      outlines: z.object({ phrase: z.string(), view: z.number().int().min(0) }).optional(),
    }),
  ),
  /** The side-by-side test's record of this reading, sent back with the save. Absent when the test is off. */
  readingId: z.string().optional(),
});
export type CountAnalysis = z.infer<typeof countAnalysisSchema>;

export const labelReadingSchema = z.object({ ...productDetailsShape, note: z.string() });
export type LabelReading = z.infer<typeof labelReadingSchema>;

export const saveResultSchema = z.object({ duplicate: z.boolean() });
export type SaveResult = z.infer<typeof saveResultSchema>;

export const stockSchema = z.object({
  rows: z.array(
    z.object({
      code: z.string(),
      name: z.string(),
      locations: z.array(
        z.object({
          location: z.string(),
          photoCount: z.number().nullable(),
          correction: z.number().nullable(),
          addRemove: z.number().nullable(),
          final: z.number().nullable(),
        }),
      ),
      total: z.number().nullable(),
      photoTotal: z.number().nullable(),
      difference: z.number().nullable(),
      reorderLevel: z.number().nullable(),
      status: z.string(),
      review: z.string(),
      // When the product was last counted or adjusted in this stocktake, and by whom: null when it
      // has not been. A backend from before the timeline says nothing, and the list then has no times.
      lastCountedAt: z.string().nullable().optional(),
      lastCountedBy: z.string().default(''),
    }),
  ),
});
export type Stock = z.infer<typeof stockSchema>;

/** What the admin page shows: the stock, who entered what, and how the Sheet and Claude are doing. */
/** One thing entered in the stocktake: a photo count, or an entry made by hand. */
const dashboardEntrySchema = z.object({
  at: z.string(),
  kind: z.enum(['count', ...adjustmentKinds]),
  counter: z.string(),
  code: z.string(),
  name: z.string(),
  location: z.string(),
  pieces: z.number(),
  confidence: confidenceSchema.nullable(),
  note: z.string(),
});

/** Everything entered on one day, the newest first: what the admin page's calendar asks for. */
export const entriesOnSchema = z.object({ day: z.string(), entries: z.array(dashboardEntrySchema) });

export const dashboardSchema = z.object({
  countDate: z.string(),
  today: z.string(),
  stock: stockSchema.shape.rows,
  /** Products with any photo count or entry by hand in the open stocktake. */
  countedCodes: z.array(z.string()),
  /** The newest entries first. */
  recent: z.array(dashboardEntrySchema),
  counters: z.array(z.object({ counter: z.string(), entries: z.number(), products: z.number(), today: z.number(), lastAt: z.string() })),
  sheet: z.object({ waiting: z.number(), refused: z.number(), late: z.boolean(), lastError: z.string().nullable() }),
  claude: z.object({ usedToday: z.number(), dailyLimit: z.number() }),
  /** The side-by-side test of SAM 3 against Claude. Absent from a server without it. */
  sideBySide: z.object({
    enabled: z.boolean(),
    readings: z.number(),
    waiting: z.number(),
    failed: z.number(),
    lastError: z.string().nullable(),
    /** Saved counts compared: one product in the photo, loose pieces on every side. */
    compared: z.number(),
    claudeExact: z.number(),
    /** Pieces off, added up over the compared counts. */
    claudeOff: z.number(),
    sam3Exact: z.number(),
    sam3Off: z.number(),
    /** Counts where the counter saved a different number from Claude's, and how many of those SAM 3 had. */
    changed: z.number(),
    sam3HadChange: z.number(),
    /** Saved counts left out because their photo showed more than one product. */
    mixed: z.number(),
  }).optional(),
  /** How many images the shop's own computer vision has read today. Absent from a server without it. */
  vision: z.object({ imagesToday: z.number() }).optional(),
});
export type Dashboard = z.infer<typeof dashboardSchema>;
export type DashboardEntry = Dashboard['recent'][number];

export type EncodedImage = { data: string; mediaType: 'image/jpeg' };

const productDetailsSchema = z.object(productDetailsShape);

// Saves are also kept in the phone's storage while there is no signal, so they have schemas too.
export const saveCountsInputSchema = z.object({
  requestId: z.string(),
  location: z.string(),
  counter: z.string(),
  rows: z.array(
    z.object({
      productCode: z.string().nullable(),
      newProduct: productDetailsSchema.nullable(),
      // Details read from the photos of a listed product. Saves kept on a phone from before this existed have none.
      details: productDetailsSchema.nullable().default(null),
      fullCartons: z.number(),
      packSize: z.number().nullable(),
      loosePieces: z.number(),
      confidence: confidenceSchema,
      note: z.string(),
      // The reading the row came from, for the side-by-side test. Saves kept on a phone from before this existed have none.
      readingId: z.string().nullable().default(null),
    }),
  ),
});
export type SaveCountsInput = z.infer<typeof saveCountsInputSchema>;
export type CountRowInput = SaveCountsInput['rows'][number];

export const adjustmentInputSchema = z.object({
  requestId: z.string(),
  location: z.string(),
  counter: z.string(),
  productCode: z.string(),
  type: z.enum(adjustmentKinds),
  quantity: z.number(),
  reason: z.string(),
});
export type AdjustmentInput = z.infer<typeof adjustmentInputSchema>;

export type DeleteProductInput = { requestId: string; productCode: string };

export type SaveProductInput = {
  requestId: string;
  product: ProductDetails & { code: string | null; packSize: number | null; reorderLevel: number | null; unavailable?: Availability } & Partial<PriceInput>;
  /** The one new photo, for an Apps Script that keeps one photo per product. */
  image?: EncodedImage | null;
  /** New photos, added after the kept ones. */
  images?: EncodedImage[];
  /** The product's photos that were removed here. A photo someone else added meanwhile is not among them, and stays. */
  removeImageUrls?: string[];
  /** The photos to keep, for an Apps Script from before `removeImageUrls`; a newer one goes by the removed ones. */
  keepImageUrls?: string[];
  /** The version of the product this edit started from. */
  productVersion?: string;
};

/** A product's price: null clears it. Left out of a save, the price in the Sheet is kept. */
export type PriceInput = { price: number | null; currency: string };

export type SetPriceInput = PriceInput & { requestId: string; productCode: string };
