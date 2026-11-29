import { useEffect, useId, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api/client';
import type { EncodedImage, ShelfAnswer } from '../api/contract';
import { COUNT_PHOTO_EDGE, preparePhoto } from '../lib/image';
import { NoticeBox, PhotoButtons, type Notice } from '../shared/fields';
import { Icon } from '../shared/Icon';
import { dragBox, newReading, tally, type Box, type Point, type Reading } from './tally';

/** Shapes most of the shop's stock comes in, as one-tap starting words. */
const SHAPES = ['bottle', 'jar', 'tube', 'box', 'lipstick', 'nail polish', 'can', 'sachet', 'soap bar', 'tin'];
const MOST_PHRASE_CHARS = 60;
const JPEG_DATA_URL = 'data:image/jpeg;base64,';

type ShelfPhoto = { image: EncodedImage; previewUrl: string; width: number; height: number };

/** A photo the app already holds, as a JPEG data link, with its size in pixels: the boxes are drawn in them. */
async function shelfPhoto(previewUrl: string): Promise<ShelfPhoto> {
  if (!previewUrl.startsWith(JPEG_DATA_URL)) throw new Error('Not a photo the counter can use.');
  const picture = new Image();
  picture.src = previewUrl;
  await picture.decode();
  return { image: { data: previewUrl.slice(JPEG_DATA_URL.length), mediaType: 'image/jpeg' }, previewUrl, width: picture.naturalWidth, height: picture.naturalHeight };
}

type ShelfCountButtonProps = {
  /** The photo this count is about, when one has been taken already. Without it the counter takes its own. */
  photoUrl?: string | null;
  /** The words that photo was already counted by, after a hover count: the outlines then show as the sheet opens. */
  phrase?: string | undefined;
  /** The pieces counted, once the counter has checked them. */
  onUse: (pieces: number) => void;
  /** Given, the button is off, and this is the id of the words on screen that say what is still needed. */
  waitingOn?: string | undefined;
};

/**
 * Opens the shelf counter: the shop's Mac outlines every item in a photo that matches a few words
 * or one marked example, the counter corrects the outlines by tapping, and the number is handed back.
 */
export function ShelfCountButton({ photoUrl = null, phrase = '', onUse, waitingOn }: ShelfCountButtonProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="button small quiet shelf-open" disabled={waitingOn !== undefined} aria-describedby={waitingOn} onClick={() => setOpen(true)}>
        <Icon name="camera" size={18} />
        Count with outlines
      </button>
      {open && <ShelfCountSheet startPhotoUrl={photoUrl} startPhrase={phrase} onClose={() => setOpen(false)} onUse={(pieces) => { onUse(pieces); setOpen(false); }} />}
    </>
  );
}

type SheetProps = {
  startPhotoUrl: string | null;
  startPhrase: string;
  /** What the Mac already found in that photo by those words: shown as the sheet opens, with nothing asked again. */
  startAnswer?: ShelfAnswer;
  /** True when the photo is the one being checked, as after a hover count's video: no other can be put in its place. */
  fixedPhoto?: boolean;
  title?: string;
  onUse: (pieces: number) => void;
  onClose: () => void;
};

/** The sheet itself, over whatever is on screen. It is put outside the form it was opened from, so nothing typed here can submit that form. */
export function ShelfCountSheet(props: SheetProps) {
  return createPortal(<ShelfCounterSheet {...props} />, document.body);
}

const FOUND_NONE = 'It found none. Try other words, like the colour and shape ("white bottle"), or show it one item.';

function ShelfCounterSheet({ startPhotoUrl, startPhrase, startAnswer, fixedPhoto = false, title = 'Count with outlines', onUse, onClose }: SheetProps) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const overlay = useRef<SVGSVGElement>(null);
  const alive = useRef(true);
  const [photo, setPhoto] = useState<ShelfPhoto | null>(null);
  const [phrase, setPhrase] = useState(startPhrase);
  const [reading, setReading] = useState<Reading | null>(null);
  /** The box dragged around one item, shown to the Mac as its example. */
  const [example, setExample] = useState<Box | null>(null);
  const [marking, setMarking] = useState(false);
  const [drag, setDrag] = useState<{ start: Point; end: Point } | null>(null);
  /** A drag ends with a tap of its own, which must not also count as a tap on the photo. */
  const dragEnded = useRef(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => {
    // Set here, not only where it is declared: in development React runs this twice, and the first
    // run's clean-up would otherwise leave the sheet deaf to its own photos and counts.
    alive.current = true;
    if (!dialog.current?.open) dialog.current?.showModal();
    return () => { alive.current = false; };
  }, []);

  // Starts from the photo already taken for this count, when there is one. After a hover count the
  // words are known too, and the outlines are fetched straight away: once, though React runs this twice in development.
  const started = useRef(false);
  useEffect(() => {
    if (!startPhotoUrl || started.current) return;
    started.current = true;
    shelfPhoto(startPhotoUrl).then((loaded) => {
      if (!alive.current) return;
      setPhoto((current) => current ?? loaded);
      if (startAnswer) {
        setReading(newReading(startAnswer));
        if (startAnswer.items.length === 0) setNotice({ tone: 'info', text: FOUND_NONE });
      } else if (startPhrase.trim() !== '') void count(null, loaded, startPhrase);
    }, () => {});
  }, [startPhotoUrl]);

  const usePhotoFile = async (files: File[]) => {
    const [file] = files;
    if (!file) return;
    try {
      const prepared = await preparePhoto(file, COUNT_PHOTO_EDGE);
      const loaded = await shelfPhoto(prepared.previewUrl);
      if (!alive.current) return;
      setPhoto(loaded);
      setReading(null);
      setExample(null);
      setMarking(false);
      setNotice(null);
    } catch {
      setNotice({ tone: 'error', text: 'That photo could not be opened. Try another one.' });
    }
  };

  /** Counts the photo on screen by the words typed, unless told which photo and words: on opening, neither is in state yet. */
  const count = async (withExample: Box | null, of: ShelfPhoto | null = photo, by: string = phrase) => {
    const words = by.trim();
    const photo = of;
    if (!photo || busy) return;
    if (words === '' && !withExample) {
      setNotice({ tone: 'error', text: 'Say what to count, or mark one item on the photo.' });
      return;
    }
    setBusy(true);
    setNotice(null);
    const result = await api.shelfCount(photo.image, words, withExample);
    if (!alive.current) return;
    setBusy(false);
    if (!result.ok) {
      setNotice({ tone: 'error', text: result.error.message });
      return;
    }
    setReading(newReading(result.data));
    if (result.data.items.length === 0) {
      setNotice({
        tone: 'info',
        text: withExample
          ? 'It found nothing like the item you marked. Drag the box closely around one whole item, or take the photo closer.'
          : FOUND_NONE,
      });
    }
  };

  /** Where a tap landed, in the photo's own pixels. */
  const pointAt = (event: { clientX: number; clientY: number }): Point | null => {
    const matrix = overlay.current?.getScreenCTM();
    if (!matrix) return null;
    const at = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return { x: at.x, y: at.y };
  };

  // Once counted: an outlined item is taken off or put back, a tapped-on dot is removed, and a tap
  // anywhere else marks an item that was missed.
  const handleTap = (event: MouseEvent<SVGSVGElement>) => {
    if (marking || !reading || performance.now() - dragEnded.current < 400) return;
    const { index, added } = (event.target as SVGElement).dataset;
    if (index !== undefined) {
      const removed = new Set(reading.removed);
      if (!removed.delete(Number(index))) removed.add(Number(index));
      setReading({ ...reading, removed });
    } else if (added !== undefined) {
      setReading({ ...reading, added: reading.added.filter((_, at) => at !== Number(added)) });
    } else {
      const at = pointAt(event);
      if (at) setReading({ ...reading, added: [...reading.added, at] });
    }
  };

  const handlePointerDown = (event: PointerEvent<SVGSVGElement>) => {
    const at = marking ? pointAt(event) : null;
    if (!at) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ start: at, end: at });
  };
  const handlePointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const at = drag ? pointAt(event) : null;
    if (drag && at) setDrag({ ...drag, end: at });
  };
  const handlePointerUp = () => {
    if (!drag || !photo) return;
    const dragged = dragBox(drag.start, drag.end, photo.width, photo.height);
    setDrag(null);
    dragEnded.current = performance.now();
    if (!dragged) {
      setNotice({ tone: 'error', text: 'That box is too small. Drag it around one whole item.' });
      return;
    }
    setExample(dragged);
    setMarking(false);
    void count(dragged);
  };

  const { onPhoto, total } = reading ? tally(reading) : { onPhoto: 0, total: 0 };
  const dragging = drag && photo ? dragBox(drag.start, drag.end, photo.width, photo.height, 1) : null;
  const rect = ([left, top, right, bottom]: Readonly<Box>) => ({ x: left, y: top, width: right - left, height: bottom - top });

  return (
    <dialog
      ref={dialog}
      className="drawer-right"
      aria-labelledby={`${id}-title`}
      onClose={onClose}
      onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}
    >
      <div className="drawer-panel">
        <div className="drawer-head">
          <h3 id={`${id}-title`}>{title}</h3>
          <button type="button" className="drawer-close" aria-label="Close without using the count" onClick={() => dialog.current?.close()}>
            <Icon name="close" size={22} />
          </button>
        </div>

        <div className="drawer-body shelf">
          {!photo && <p className="hint">Photograph one shelf section, straight on, close enough that each item is easy to tell apart.</p>}
          {photo && (
            <div className="shelf-stage">
              <img src={photo.previewUrl} alt="The photo being counted" />
              <svg
                ref={overlay}
                className={marking ? 'marking' : undefined}
                viewBox={`0 0 ${photo.width} ${photo.height}`}
                role="img"
                aria-label="What was counted, outlined on the photo"
                onClick={handleTap}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={() => setDrag(null)}
              >
                {reading?.items.map((item, index) => item.score >= reading.threshold && (
                  <rect key={index} {...rect(item.box)} className={reading.removed.has(index) ? 'shelf-off' : 'shelf-found'} data-index={index} />
                ))}
                {reading?.added.map((at, index) => (
                  <circle key={index} cx={at.x} cy={at.y} r={Math.max(photo.width, photo.height) / 55} className="shelf-added" data-added={index} />
                ))}
                {example && <rect {...rect(example)} className="shelf-example" />}
                {dragging && <rect {...rect(dragging)} className="shelf-example" />}
              </svg>
            </div>
          )}
          {marking && <p className="hint" role="status">Drag a box closely around one whole item on the photo.</p>}
          {/* The two large cards ask for the first photo. After it, a small button changes it, and the
              words and the count stay close under the photo. */}
          {fixedPhoto ? null : photo ? (
            <label className={`button small quiet shelf-change${busy ? ' disabled' : ''}`}>
              <Icon name="camera" size={18} />
              Use another photo
              <input
                type="file"
                accept="image/*"
                className="visually-hidden"
                disabled={busy}
                onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ''; void usePhotoFile(files); }}
              />
            </label>
          ) : (
            <PhotoButtons multiple={false} disabled={busy} onFiles={usePhotoFile} />
          )}

          {photo && (
            <>
              <div className="field">
                <label htmlFor={`${id}-phrase`}>A few words for one item: its colour and shape</label>
                <input
                  id={`${id}-phrase`}
                  type="text"
                  value={phrase}
                  maxLength={MOST_PHRASE_CHARS}
                  autoComplete="off"
                  autoCapitalize="none"
                  enterKeyHint="go"
                  placeholder="white pump bottle"
                  onChange={(event) => setPhrase(event.target.value)}
                  onKeyDown={(event) => { if (event.key === 'Enter') void count(example); }}
                />
              </div>
              <div className="shelf-chips" role="group" aria-label="Common shapes">
                {SHAPES.map((shape) => (
                  <button key={shape} type="button" onClick={() => setPhrase(shape)}>{shape}</button>
                ))}
              </div>
              <button type="button" className="button primary wide" disabled={busy} onClick={() => void count(example)}>
                {busy ? 'Counting…' : reading ? 'Count again' : 'Count'}
              </button>
              <button type="button" className="button wide shelf-mark" aria-pressed={marking} disabled={busy} onClick={() => { setMarking(!marking); setDrag(null); setNotice(null); }}>
                {marking ? 'Cancel marking' : 'Or show it one: drag a box around one item'}
              </button>
              {example && !marking && (
                <button type="button" className="button small quiet" onClick={() => setExample(null)}>Forget the item I marked</button>
              )}
            </>
          )}

          <NoticeBox notice={notice} />

          {reading && (
            <div className="shelf-result">
              <div className="shelf-total">
                <button type="button" className="shelf-step" aria-label="One fewer" disabled={onPhoto === 0} onClick={() => setReading({ ...reading, adjust: reading.adjust - 1 })}>−</button>
                <output aria-live="polite">{total}</output>
                <button type="button" className="shelf-step" aria-label="One more" onClick={() => setReading({ ...reading, adjust: reading.adjust + 1 })}>+</button>
              </div>
              <p className="shelf-sum">{reading.deep > 1 ? `${onPhoto} on the photo × ${reading.deep} deep` : 'pieces on the photo'}</p>
              <p className="hint">Check the outlines. Tap an outlined item that should not count; tap an item it missed.</p>

              <div className="field">
                <label htmlFor={`${id}-threshold`}>It counted too many or too few?</label>
                {/* A new cut-off is a new starting count, so the − and + presses made on the old one are dropped. */}
                <input
                  id={`${id}-threshold`}
                  type="range"
                  min="0.2"
                  max="0.95"
                  step="0.05"
                  value={reading.threshold}
                  onChange={(event) => setReading({ ...reading, threshold: Number(event.target.value), adjust: 0 })}
                />
                <div className="shelf-ends" aria-hidden="true"><span>Count more</span><span>Count fewer</span></div>
              </div>

              <div className="field">
                <span id={`${id}-deep`} className="shelf-label">How many deep? More of the same behind each one you can see</span>
                <div className="shelf-deep" role="group" aria-labelledby={`${id}-deep`}>
                  <button type="button" className="shelf-step" aria-label="One less deep" disabled={reading.deep === 1} onClick={() => setReading({ ...reading, deep: reading.deep - 1 })}>−</button>
                  <output aria-live="polite">{reading.deep}</output>
                  <button type="button" className="shelf-step" aria-label="One more deep" onClick={() => setReading({ ...reading, deep: reading.deep + 1 })}>+</button>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="drawer-foot">
          <button type="button" className="button primary wide" disabled={!reading || busy} onClick={() => onUse(total)}>
            <Icon name="check" />
            {reading ? `Use ${total} ${total === 1 ? 'piece' : 'pieces'}` : 'Use the count'}
          </button>
        </div>
      </div>
    </dialog>
  );
}
