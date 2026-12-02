import { FieldError, NumberField } from '../shared/fields';
import { useId, type ReactNode } from 'react';
import { ShelfCountButton } from '../shelf/ShelfCounter';
import { ANY_PACK, type Container } from './containers';
import type { Quantities } from './countState';

type QuantityFieldsProps = {
  value: Quantities;
  /** What stock is packed in at the chosen place, or null where it is kept as single pieces. */
  container: Container | null;
  /** The pieces per pack already recorded for the product, shown as the value that will be used. */
  recordedPackSize: number | null;
  onChange: (change: Partial<Quantities>) => void;
  /** What is missing, shown under the box it is about: the pieces per pack, or how many pieces. */
  errors?: { packSize?: string; pieces?: string };
  /**
   * Given where the shop's Mac can count from a photo: the pieces can then be counted with outlines
   * and filled in. `photoUrl` is the photo this count came from, when there is one, and `phrase` the
   * words it was counted by, after a hover count. `waitingOn` keeps the button off, and names the
   * words on screen that say what is still needed.
   */
  shelf?: { photoUrl: string | null; phrase?: string | undefined; waitingOn?: string | undefined };
  /** Shown under the boxes at the right, on the line of the Count with outlines button: the form's total. */
  beside?: ReactNode;
  /** True while nobody has entered a count (details only): the count boxes are then empty, not 0. */
  blank?: boolean;
};

/** On a shelf this is one "Pieces" box. In the warehouse it asks for full bags or sacks as well. */
export function QuantityFields({ value, container, recordedPackSize, onChange, errors = {}, shelf, beside, blank = false }: QuantityFieldsProps) {
  const shown = (count: number) => (blank ? null : count);
  const id = useId();
  // Packs already on the row (Claude saw a closed carton on a shelf) are never hidden.
  const showsPacks = container !== null || value.fullCartons > 0 || value.packSize !== null;
  const unit = container ?? ANY_PACK;
  const button = shelf && <ShelfCountButton photoUrl={shelf.photoUrl} phrase={shelf.phrase} waitingOn={shelf.waitingOn} onUse={(pieces) => onChange({ loosePieces: pieces })} />;
  // With something to show beside it, the button and that share one line: the button left, the other right.
  const outlines = beside ? <div className="quantity-foot">{button}{beside}</div> : button;

  if (!showsPacks) {
    return (
      <>
        <NumberField label="Pieces" value={shown(value.loosePieces)} error={errors.pieces} onChange={(pieces) => onChange({ loosePieces: pieces ?? 0 })} />
        {outlines}
      </>
    );
  }
  return (
    <>
    <div className="grid-3">
      <NumberField label={`Full ${unit.many}`} value={shown(value.fullCartons)} onChange={(full) => onChange({ fullCartons: full ?? 0 })} />
      <NumberField
        label={`Pieces per ${unit.one}`}
        value={value.packSize}
        placeholder={recordedPackSize ? String(recordedPackSize) : 'e.g. 24'}
        error={errors.packSize}
        onChange={(pieces) => onChange({ packSize: pieces || null })}
      />
      <NumberField label="Loose pieces" value={shown(value.loosePieces)} onChange={(pieces) => onChange({ loosePieces: pieces ?? 0 })} />
    </div>
    {/* Pieces can be full packs, loose ones or both, so this one goes under the three boxes. */}
    <FieldError id={`${id}-pieces`} error={errors.pieces} />
    {outlines}
    </>
  );
}
