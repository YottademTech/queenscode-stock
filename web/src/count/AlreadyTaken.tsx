import { useEffect, useRef } from 'react';
import type { Product } from '../api/contract';
import { productLabel } from '../products/search';
import { Icon } from '../shared/Icon';

type AlreadyTakenProps = {
  product: Product;
  place: string;
  /** Pieces already saved for it at this place in the open stocktake. */
  savedHere: number;
  /** Pieces already saved for it at the other places. */
  savedElsewhere: number;
  /** Drops the close-ups just taken. */
  onCancel: () => void;
  /** Keeps them, as a row for this product. */
  onContinue: () => void;
};

const pieces = (count: number) => `${count} ${count === 1 ? 'piece is' : 'pieces are'}`;

/**
 * Asked when Details only reads a product that is already in the list: the same product, not
 * another variant of it. It has to be answered: Escape and a tap beside it do nothing, because
 * either answer changes what is kept.
 */
export function AlreadyTaken({ product, place, savedHere, savedElsewhere, onCancel, onContinue }: AlreadyTakenProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  return (
    <dialog ref={dialog} className="ask-dialog" aria-labelledby="already-taken-title" aria-describedby="already-taken-text" onCancel={(event) => event.preventDefault()}>
      <h3 id="already-taken-title"><Icon name="alert" size={22} /> Already taken</h3>
      <div id="already-taken-text">
        <p><strong>{productLabel(product)}</strong> is already in the product list.</p>
        <p>
          {savedHere > 0
            ? `${pieces(savedHere)} already saved for it at ${place} in this stocktake. Continuing adds a count on top.`
            : savedElsewhere > 0
              ? `${pieces(savedElsewhere)} already saved for it in other places in this stocktake, and none at ${place}.`
              : 'No count is saved for it in this stocktake yet.'}
        </p>
      </div>
      <div className="button-row">
        <button type="button" className="button" onClick={onCancel}>
          <Icon name="close" size={18} />
          Cancel
        </button>
        <button type="button" className="button primary" onClick={onContinue}>
          <Icon name="check" size={18} />
          Continue
        </button>
      </div>
      <p className="hint">Cancel drops these close-ups. Continue keeps them as a row for this product.</p>
    </dialog>
  );
}
