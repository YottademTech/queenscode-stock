import { confidenceSchema, type Confidence, type Product, type ProductDetails } from '../api/contract';
import { DETAIL_LABELS } from '../products/details';
import { listedTwin, productLabel } from '../products/search';
import { ProductDetailFields } from '../products/ProductDetailFields';
import { ProductPicker, SelectField } from '../shared/fields';
import { Icon } from '../shared/Icon';
import { ANY_PACK, containerAt } from './containers';
import { QuantityFields } from './QuantityFields';
import { COUNT_TO_ENTER, detailsToFill, findProduct, packSizeFor, totalPieces, type CountRow, type Quantities, type RowDetails, type RowErrors } from './countState';

type CountRowCardProps = {
  row: CountRow;
  position: number;
  products: readonly Product[];
  photoPreviewUrl: string | null;
  problems: readonly string[];
  /** Pieces of this product already saved at this row's place in the current stocktake. */
  alreadyCounted: number;
  /** How many rows waiting here name the same product at the same place. */
  rowsForSameProduct: number;
  onDetailsChange: (change: Partial<RowDetails>) => void;
  onQuantitiesChange: (change: Partial<Quantities>) => void;
  onRemove: () => void;
  /** False inside the hand-count panel, which has its own title and close button. */
  showHead?: boolean;
  /** Given, each problem shows under its own field instead of in the list at the end of the card. */
  fieldErrors?: RowErrors;
  /** True where the shop's Mac can count from a photo: the row then offers counting with outlines. */
  offerShelfCount?: boolean;
  /** Given, a listed product's details can be opened from the row, to look at or put right. */
  onViewProduct?: (code: string) => void;
  /** Given, the row has a Save of its own. `canSave` is false while the row still has something to put right. */
  onSave?: () => void;
  canSave?: boolean;
};

export function CountRowCard(props: CountRowCardProps) {
  const { row, position, products, photoPreviewUrl, problems, alreadyCounted, rowsForSameProduct } = props;
  const product = findProduct(products, row.productCode);
  const container = containerAt(row.location);
  const unit = container ?? ANY_PACK;
  const filling = detailsToFill(row, product);
  // Read as a new product, yet already in the list: saving would attach the count to that product, so say so.
  const twin = row.productCode === null ? listedTwin(products, row.newProduct) : null;

  const changeNewProduct = (change: Partial<ProductDetails>) =>
    props.onDetailsChange({ newProduct: { ...row.newProduct, ...change } });

  return (
    <li className={`card row-card confidence-${row.confidence.toLowerCase()}${props.showHead === false ? ' bare' : ''}`}>
      {props.showHead !== false && <div className="row-head">
        {photoPreviewUrl ? <img src={photoPreviewUrl} alt="" className="thumb" /> : <span className="thumb placeholder" aria-hidden="true">✎</span>}
        <div className="row-title">
          <strong>Row {position}</strong>
          <small>{row.location}</small>
          <span className={`badge ${row.confidence.toLowerCase()}`}>{row.confidence} confidence</span>
        </div>
        <button type="button" className="button small quiet" onClick={props.onRemove} aria-label={`Remove row ${position}`}>
          <Icon name="trash" size={18} />
          Remove
        </button>
      </div>}

      {row.note && <p className="row-note">{row.note}</p>}

      <ProductPicker label="Product" products={products} value={row.productCode} allowNew error={props.fieldErrors?.product} onChange={(code) => props.onDetailsChange({ productCode: code })} />

      {product && props.onViewProduct && (
        <button type="button" className="button small quiet" onClick={() => props.onViewProduct?.(product.code)}>
          <Icon name="box" size={18} />
          View product details
        </button>
      )}

      {twin && (
        <div className="notice info already-listed" role="status">
          <p><strong>Already in the list:</strong> {productLabel(twin)}. It will not be added as a new product.</p>
          <div className="button-row">
            <button type="button" className="button small primary" onClick={() => props.onDetailsChange({ productCode: twin.code })}>
              <Icon name="check" size={18} />
              Use this product
            </button>
            {props.onViewProduct && (
              <button type="button" className="button small" onClick={() => props.onViewProduct?.(twin.code)}>
                <Icon name="box" size={18} />
                View details
              </button>
            )}
          </div>
        </div>
      )}

      {row.productCode === null && (
        <fieldset className="new-product">
          <legend>New product details (added to the Products tab)</legend>
          <ProductDetailFields value={row.newProduct} errors={props.fieldErrors?.details} onChange={changeNewProduct} />
        </fieldset>
      )}

      {filling.length > 0 && (
        <p className="hint">
          Read from the photos and added to this product, where the Sheet has nothing yet:{' '}
          {filling.map((key) => (key === 'barcode' ? `barcode ${row.newProduct.barcode.trim()}` : DETAIL_LABELS[key].toLowerCase())).join(', ')}.
        </p>
      )}

      <QuantityFields
        value={row}
        container={container}
        recordedPackSize={product?.packSize ?? null}
        // A count still to be entered is said under its box, where it is typed, and not again in the list below.
        errors={{ ...(props.fieldErrors ? { packSize: props.fieldErrors.packSize } : {}), ...(row.countToEnter ? { pieces: COUNT_TO_ENTER } : {}) }}
        // A close-up of one item is nothing to count from: outlines then start from a photo of the stock.
        shelf={props.offerShelfCount ? { photoUrl: row.countToEnter ? null : photoPreviewUrl, phrase: row.shelfPhrase } : undefined}
        blank={row.countToEnter}
        onChange={props.onQuantitiesChange}
      />

      <div className="row-foot">
        <p className="total">
          Total <strong>{row.countToEnter ? '–' : totalPieces(row, product)}</strong> pieces
          {row.fullCartons > 0 && packSizeFor(row, product) && (
            <small>
              {row.fullCartons} {row.fullCartons === 1 ? unit.one : unit.many} × {packSizeFor(row, product)} + {row.loosePieces} loose
            </small>
          )}
        </p>
        <SelectField
          label="Confidence"
          value={row.confidence}
          options={confidenceSchema.options}
          onChange={(confidence) => props.onDetailsChange({ confidence: confidence as Confidence })}
        />
      </div>

      {rowsForSameProduct > 1 && (
        <p className="hint warn">This product is in {rowsForSameProduct} rows for this place. Their totals are added together, so remove one if it is the same stock twice.</p>
      )}
      {alreadyCounted > 0 && (
        <p className="hint warn">{alreadyCounted} pieces are already saved here for this stocktake. Saving adds this row on top.</p>
      )}
      {problems.some((problem) => problem !== COUNT_TO_ENTER) && !props.fieldErrors && (
        <ul className="problems">
          {problems.filter((problem) => problem !== COUNT_TO_ENTER).map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      )}
      {/* This row alone, saved without waiting for the others. */}
      {props.onSave && (
        <button type="button" className="button primary wide row-save" disabled={!props.canSave} onClick={props.onSave}>
          <Icon name="check" />
          Save
        </button>
      )}
    </li>
  );
}
