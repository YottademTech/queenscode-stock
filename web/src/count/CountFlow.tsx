import { useEffect, useReducer, useRef, useState } from 'react';
import { api } from '../api/client';
import { offersShelfCount, type Bootstrap } from '../api/contract';
import { rememberChoice, rememberedChoice } from '../lib/choices';
import { createRequestIds, newId } from '../lib/id';
import { COUNT_PHOTO_EDGE, preparePhoto, type PreparedPhoto } from '../lib/image';
import { submitSave } from '../lib/saves';
import { unlockSounds } from '../lib/sounds';
import { takenAlready } from '../products/search';
import { NoticeBox, PhotoButtons, SelectField, type Notice } from '../shared/fields';
import { Icon } from '../shared/Icon';
import { AlreadyTaken } from './AlreadyTaken';
import { CameraSheet, canUseCamera, type CameraCount, type CaptureMode } from './CameraSheet';
import { viewsThatFit } from './videoViews';
import { CountRowCard } from './CountRowCard';
import { SavedToday } from './SavedToday';
import { ShelfCountSheet } from '../shelf/ShelfCounter';
import { ANY_PACK, containerAt, countingHint } from './containers';
import {
  awaitsFirstLook, awaitsLook, countReducer, countSummary, handRow, lookPieces, rowErrors, emptyCount, groupByLocation, photoCount, rowProblems, rowsFromAnalysis, rowsPerProduct, savedCount,
  toCountRowInput, viewCount, type CountRow, type Photo,
} from './countState';

/** Claude takes a few seconds per photo, so several are read side by side. */
const PHOTOS_READ_AT_ONCE = 4;
const AUTO_RETRY_LIMIT = 5;
const AUTO_RETRY_MS = 15_000;
/** Failures that pass on their own: no signal, a busy server, Claude overloaded. */
const PASSING_FAILURES = new Set(['network', 'busy', 'claude_unavailable', 'service_unavailable']);

// A new key: photo sets became the default, and a choice of "off" saved before that should not keep
// phones counting each photo of a product as a product of its own.
const PHOTO_SETS_KEY = 'stock.photosets.v2';
/** Whether a set's stock is taken as a video around it, not as one photo. Off until the counter chooses it. */
const VIDEO_COUNT_KEY = 'stock.videocount';

/** Close-ups a hover count may hold after its video. The server allows as many (MAX_HOVER_DETAILS). */
const HOVER_MOST_DETAILS = 6;
/** How many of this phone's saves the Photo screen lists. The rest, and everyone else's, are in the panel behind "more". */
const SAVED_SHOWN = 3;
/** Views kept from a hover count's video. Each takes the Mac about two seconds to count, and the count is waited for. */
const HOVER_VIEWS = 5;

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

type CountFlowProps = {
  bootstrap: Bootstrap;
  counter: string;
  onSaved: () => void;
  /** Opens a listed product's details, on the Products screen, to look at or put right. */
  onViewProduct: (code: string) => void;
};

export function CountFlow({ bootstrap, counter, onSaved, onViewProduct }: CountFlowProps) {
  const [state, dispatch] = useReducer(countReducer, emptyCount);
  const [location, setLocation] = useState(bootstrap.locations[0] ?? '');
  // On unless the counter chose "One by one" in the camera, where this is chosen: photos taken together are
  // one product's stock, front and back.
  const [photoSets, setPhotoSets] = useState(() => rememberedChoice(PHOTO_SETS_KEY, true));
  const [videoCount, setVideoCount] = useState(() => rememberedChoice(VIDEO_COUNT_KEY, false));
  const [cameraOpen, setCameraOpen] = useState(false);
  const [savedOpen, setSavedOpen] = useState(false);
  // Set while the camera is open from one of the Mac's own cards: a hover count (a video over the stock,
  // then close-ups), or details only (close-ups, and the count typed in afterwards).
  const [macWay, setMacWay] = useState<'hover' | 'details' | null>(null);
  const hovering = macWay === 'hover';
  const detailsOnly = macWay === 'details';
  const [notice, setNotice] = useState<Notice | null>(null);
  // The row being filled in by hand, in the panel on the right. It joins the list only when added.
  const [handDraft, setHandDraft] = useState<CountRow | null>(null);
  const handPanel = useRef<HTMLDialogElement>(null);
  // Errors in the panel show under their fields once Add has been tapped, then follow the typing.
  const [showHandErrors, setShowHandErrors] = useState(false);
  const startedPhotoIds = useRef(new Set<string>());
  const startedFirstLooks = useRef(new Set<string>());
  const startedLooks = useRef(new Set<string>());
  // Rows from Details only whose product is already in the list, each waiting to be asked about in turn.
  const [takenRowIds, setTakenRowIds] = useState<readonly string[]>([]);
  // The hover count whose outlines are open for checking, and those already shown once.
  const [reviewId, setReviewId] = useState<string | null>(null);
  const reviewed = useRef(new Set<string>());
  const requestIds = useRef(createRequestIds()).current;

  async function saveRows(rows: readonly CountRow[], place: string, requestId: string): Promise<boolean> {
    const rowIds = rows.map((row) => row.id);
    const outcome = await submitSave({
      kind: 'counts',
      id: requestId,
      label: `${plural(rows.length, 'photo count row', 'photo count rows')} for ${place}`,
      payload: { requestId, location: place, counter: counter.trim(), rows: rows.map(toCountRowInput) },
      lastError: null,
    });

    if (outcome.kind === 'rejected') {
      // The rows come back into view so the counter can put right what the server refused.
      dispatch({ type: 'savingFailed', rowIds });
      setNotice({ tone: 'error', text: outcome.message });
      return false;
    }
    dispatch({ type: 'rowsSaved', rowIds, saved: rows.map((row) => savedCount(row, bootstrap.products, outcome.kind === 'queued')) });
    onSaved();
    return true;
  }

  // Sends waiting photos to Claude the moment they are taken, several at a time. The counter
  // never waits for this. The ref stops a photo being sent twice between renders.
  useEffect(() => {
    const readingNow = state.photos.filter((photo) => photo.status.kind === 'reading').length;
    // A set closed without detail photos, whose first look is still on its way, needs no request of its own.
    // Nor does a hover count whose video is still being counted: its close-ups go once the count is in, or has failed.
    const next = state.photos.find((photo) => photo.status.kind === 'waiting' && !awaitsFirstLook(photo) && !awaitsLook(photo) && !startedPhotoIds.current.has(photo.id));
    if (!next || readingNow >= PHOTOS_READ_AT_ONCE) return;

    startedPhotoIds.current.add(next.id);
    dispatch({ type: 'readingStarted', photoId: next.id });
    // With detail photos added, a video's views may no longer all fit in one request: then fewer go.
    const details = next.details.map((detail) => detail.image);
    const views = viewsThatFit([next.image, ...next.views.map((view) => view.image)], details, bootstrap.requestLimit);
    // A hover count is read and counted on the shop's Mac. Everything else goes to Claude. With its
    // video already counted, one picture of the stock is enough: the one the count was made in.
    const look = next.look?.kind === 'done' ? next.look : null;
    // Details only: the close-ups are read on the Mac, and nothing is counted.
    const reading = next.countedBy === 'hand' ? api.analyzeDetails(next.location, [next.image, ...details])
      : next.countedBy !== 'outlines' ? api.analyzeCount(next.location, [...views, ...details], views.length)
      : look ? api.analyzeHover(next.location, [next.image, ...details], 1, { phrase: look.phrase, counts: [...look.counts], checked: look.checked })
        : api.analyzeHover(next.location, [...views, ...details], views.length);
    void reading.then((result) => {
      startedPhotoIds.current.delete(next.id);
      if (!result.ok) {
        dispatch({ type: 'readingFailed', photoId: next.id, message: result.error.message, retryable: PASSING_FAILURES.has(result.error.code) });
        return;
      }

      // After a hover count, the view the most was found in stands for the video from now on, so
      // the row's outlines open on what was counted.
      const shown = result.data.items.find((item) => item.outlines)?.outlines?.view;
      const stock = shown === undefined ? undefined : [next, ...next.views].find((view) => view.image === views[shown]);
      // Every row waits for the counter to check it and tap Save.
      const rows = rowsFromAnalysis(next, result.data, newId);
      dispatch({
        type: 'readingSucceeded', photoId: next.id, note: result.data.photoNote, rows,
        ...(stock ? { stock: { image: stock.image, previewUrl: stock.previewUrl } } : {}),
      });
      // Details only is how products are first taken down, so one that is already in the list is asked about.
      if (next.countedBy === 'hand') {
        const taken = rows.filter((row) => takenAlready(bootstrap.products, { productCode: row.productCode, details: row.newProduct })).map((row) => row.id);
        if (taken.length > 0) setTakenRowIds((waiting) => [...waiting, ...taken]);
      }
    });
  }, [state.photos]);

  // The stock taken in the camera, as a photo or as the views from a video, is counted on its own
  // straight away, so the number shows in the camera while the counter takes the front and back.
  // The whole set is still read on "Next".
  useEffect(() => {
    const wanted = state.photos.find((photo) => photo.firstLook?.kind === 'wanted' && !startedFirstLooks.current.has(photo.id));
    if (!wanted) return;

    startedFirstLooks.current.add(wanted.id);
    dispatch({ type: 'firstLookStarted', photoId: wanted.id });
    void api.analyzeCount(wanted.location, [wanted.image, ...wanted.views.map((view) => view.image)], viewCount(wanted)).then((result) => {
      if (!result.ok) {
        dispatch({ type: 'firstLookFailed', photoId: wanted.id });
        return;
      }
      dispatch({ type: 'firstLookSucceeded', photoId: wanted.id, note: result.data.photoNote, rows: rowsFromAnalysis(wanted, result.data, newId) });
    });
  }, [state.photos]);

  // A hover count's video is counted the moment it ends, while the counter takes the close-ups.
  useEffect(() => {
    const wanted = state.photos.find((photo) => photo.look?.kind === 'wanted' && !startedLooks.current.has(photo.id));
    if (!wanted) return;

    startedLooks.current.add(wanted.id);
    dispatch({ type: 'lookStarted', photoId: wanted.id });
    const views = [{ image: wanted.image, previewUrl: wanted.previewUrl }, ...wanted.views];
    void api.hoverLook(views.map((view) => view.image)).then((result) => {
      if (!result.ok) {
        dispatch({ type: 'lookFailed', photoId: wanted.id });
        return;
      }
      const { phrase, counts, answer, view } = result.data;
      dispatch({ type: 'lookSucceeded', photoId: wanted.id, phrase, counts, answer, stock: views[view] ?? (views[0] as PreparedPhoto) });
    });
  }, [state.photos]);

  // Its outlines open by themselves, once, while the counter is still in the camera with that product.
  useEffect(() => {
    const ready = state.photos.find((photo) => photo.look?.kind === 'done' && photo.status.kind === 'collecting' && !reviewed.current.has(photo.id));
    if (!ready || !cameraOpen) return;
    reviewed.current.add(ready.id);
    setReviewId(ready.id);
  }, [state.photos, cameraOpen]);

  // Photos that failed for lack of signal are sent again on their own, so the counter can keep
  // moving: after a pause, or as soon as the phone reports it is back online.
  useEffect(() => {
    const stuck = state.photos.filter((photo) => photo.status.kind === 'failed' && photo.status.retryable && photo.failures < AUTO_RETRY_LIMIT);
    if (stuck.length === 0) return;

    const retry = () => stuck.forEach((photo) => dispatch({ type: 'photoRetried', photoId: photo.id }));
    const timer = window.setTimeout(retry, AUTO_RETRY_MS);
    window.addEventListener('online', retry);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('online', retry);
    };
  }, [state.photos]);

  const reviewRows = state.rows.filter((row) => !row.saving);
  const savingRows = state.rows.length - reviewRows.length;
  const problemsByRow = new Map(reviewRows.map((row) => [row.id, rowProblems(row, bootstrap.products, containerAt(row.location) ?? ANY_PACK)]));
  const rowsWithProblems = [...problemsByRow.values()].filter((problems) => problems.length > 0).length;
  const sameProductRows = rowsPerProduct(reviewRows);
  const countingPhotos = state.photos.filter((photo) => photo.status.kind === 'waiting' || photo.status.kind === 'reading').length;
  const failedPhotos = state.photos.filter((photo) => photo.status.kind === 'failed').length;

  // A set is the count photo plus detail photos of the same stock, read by Claude in one request.
  // The option only exists when the Apps Script can take more than one photo.
  const setLimit = bootstrap.photoSetLimit;
  const usingSets = photoSets && setLimit > 1;
  // Counting from a video needs a backend that takes several views, and the in-app camera.
  const viewLimit = canUseCamera && setLimit > 1 ? bootstrap.countViewLimit : 1;
  const captureMode: CaptureMode = macWay ?? (!usingSets ? 'single' : videoCount && viewLimit > 1 ? 'video' : 'set');
  // A hover count needs the in-app camera, a server that takes one, and the shop's Mac set up to count.
  const offersHover = canUseCamera && bootstrap.countViewLimit > 1 && offersShelfCount(bootstrap) && bootstrap.actions.includes('analyzeHover');
  // Details only is offered beside it, by a server that has it.
  const offersDetails = offersHover && bootstrap.actions.includes('analyzeDetails');
  const openSet = state.photos.find((photo) => photo.status.kind === 'collecting') ?? null;
  const openSetSize = openSet ? photoCount(openSet) : 0;
  const openSetHolds = !openSet ? ''
    // A hover count's stock is a video even when only one view of it was worth keeping.
    : openSet.views.length === 0 && openSet.countedBy !== 'outlines' ? plural(openSetSize, 'photo', 'photos')
      : openSet.details.length === 0 ? 'a video' : `a video and ${plural(openSet.details.length, 'photo', 'photos')}`;

  // What waits for the counter: the images whose counts are to be checked, or rows added by hand when there are none.
  const imagesToReview = new Set(reviewRows.map((row) => row.photoId).filter((id) => id !== null)).size;
  // What is going on, in a line. The camera's copy also says how many are saved; on the page the
  // Saved list under it shows that.
  const status = (withSaved: boolean) => [
    openSet && `1 set open (${openSetHolds})`,
    countingPhotos > 0 && `${plural(countingPhotos, 'photo', 'photos')} being counted`,
    savingRows > 0 && `${plural(savingRows, 'row', 'rows')} saving`,
    withSaved && state.saved.length > 0 && `${state.saved.length} saved`,
    reviewRows.length > 0 && (imagesToReview > 0 ? `Review ${plural(imagesToReview, 'image', 'images')}` : `Review ${plural(reviewRows.length, 'row', 'rows')}`),
    failedPhotos > 0 && `${plural(failedPhotos, 'photo', 'photos')} not read`,
  ].filter(Boolean).join(' · ');
  const progress = status(true);

  const blockers: string[] = [];
  if (counter.trim() === '') blockers.push('Sign in again with your name.');
  if (rowsWithProblems > 0) blockers.push(`${plural(rowsWithProblems, 'row has', 'rows have')} something to put right first. The others can be saved one by one.`);

  // The first row still to be asked about. One removed or saved meanwhile, or put right by hand, is passed over.
  const answerTaken = (rowId: string) => setTakenRowIds((waiting) => waiting.filter((id) => id !== rowId));
  const asked = takenRowIds
    .map((id) => state.rows.find((row) => row.id === id))
    .flatMap((row) => {
      const product = row ? takenAlready(bootstrap.products, { productCode: row.productCode, details: row.newProduct }) : null;
      return row && product ? [{ row, product }] : [];
    })[0];
  const askedRow = asked?.row;
  const askedProduct = asked?.product;
  /** Pieces saved for a product in the open stocktake: at one place, or at every other place than the asked row's. */
  const savedFor = (code: string, place: string | null) =>
    bootstrap.counted.filter((entry) => entry.code === code && (place === null ? entry.location !== askedRow?.location : entry.location === place))
      .reduce((sum, entry) => sum + entry.pieces, 0);

  const alreadyCounted = (row: CountRow) =>
    bootstrap.counted.find((entry) => entry.code === row.productCode && entry.location === row.location)?.pieces ?? 0;

  // `views` are the other views of the same stock, when it was taken as a video around it.
  const addPhoto = (prepared: PreparedPhoto, fromCamera = false, views: readonly PreparedPhoto[] = []) => {
    const photo: Photo = { id: newId(), ...prepared, views, details: [], location, failures: 0, status: { kind: 'waiting' } };
    if (hovering) {
      // Always a set, with room for more close-ups, and no first look: the count comes with the details.
      // The look is asked for the video only: a close-up joins the open set as a picture, and brings nothing else.
      dispatch({ type: 'setPhotoAdded', photo: { ...photo, countedBy: 'outlines', look: { kind: 'wanted' } }, limit: 1 + HOVER_MOST_DETAILS });
      return;
    }
    if (detailsOnly) {
      // Close-ups only, as many as a hover count takes after its video, and nothing to count.
      dispatch({ type: 'setPhotoAdded', photo: { ...photo, countedBy: 'hand' }, limit: HOVER_MOST_DETAILS });
      return;
    }
    dispatch(usingSets ? { type: 'setPhotoAdded', photo, limit: setLimit, firstLook: fromCamera } : { type: 'photoAdded', photo });
  };

  // The first view stands for the video on this screen; all of them are counted together.
  const addVideo = ([first, ...others]: PreparedPhoto[]) => {
    if (first) addPhoto(first, true, others);
  };

  // "7 pieces", or "2 full sacks + 3 pieces" where the pieces in a full sack are not known yet.
  const cameraHeadline = (rows: readonly CountRow[]): CameraCount => {
    const summary = countSummary(rows, bootstrap.products);
    const unit = containerAt(openSet?.location ?? location) ?? ANY_PACK;
    const parts = [
      summary.unsizedPacks > 0 && `${summary.unsizedPacks} full ${summary.unsizedPacks === 1 ? unit.one : unit.many}`,
      (summary.pieces > 0 || summary.unsizedPacks === 0) && plural(summary.pieces, 'piece', 'pieces'),
    ].filter(Boolean);
    return { kind: 'done', headline: parts.join(' + '), label: summary.label, nothing: rows.length === 0 };
  };

  // What the camera shows for the open set's stock photo: still counting, the count, or nothing yet.
  const firstLook = openSet?.firstLook;
  const cameraCount: CameraCount | null = !firstLook
    ? null
    : firstLook.kind === 'done'
      ? cameraHeadline(firstLook.rows)
      : firstLook.kind === 'failed' ? { kind: 'failed' } : { kind: 'counting' };

  // The same, for a hover count: what the Mac counted in the video, by the words it counted by.
  const look = openSet?.look;
  const hoverCount: CameraCount | null = !look ? null
    : look.kind === 'failed' ? { kind: 'failed' }
      : look.kind !== 'done' ? { kind: 'counting' }
        : { kind: 'done', headline: plural(lookPieces(look), 'piece', 'pieces'), label: `${look.phrase} · ${look.checked === null ? 'tap to see the outlines' : 'checked'}`, nothing: false };
  const reviewPhoto = state.photos.find((photo) => photo.id === reviewId);
  const review = reviewPhoto?.look?.kind === 'done' ? { photo: reviewPhoto, look: reviewPhoto.look } : null;

  const handleFiles = async (files: File[]) => {
    setNotice(null);
    const room = setLimit - openSetSize;
    if (usingSets && files.length > room) {
      const text = room === 0
        ? 'This set is full. Count it before adding more photos.'
        : openSet
          ? `This set has room for ${plural(room, 'more photo', 'more photos')}. Pick fewer, or count it first.`
          : `A set holds up to ${setLimit} photos: 1 to count and ${setLimit - 1} for details. Pick fewer.`;
      setNotice({ tone: 'error', text });
      return;
    }
    let unreadable = 0;
    for (const file of files) {
      try {
        addPhoto(await preparePhoto(file, COUNT_PHOTO_EDGE));
      } catch {
        unreadable += 1;
      }
    }
    if (unreadable > 0) {
      setNotice({ tone: 'error', text: `${plural(unreadable, 'file', 'files')} could not be opened as a photo.` });
    } else if (!usingSets && files.length > 1 && files.length <= setLimit) {
      // The same photos would have made one set, so say which way they went.
      setNotice({ tone: 'info', text: `These ${files.length} photos are each counted on their own. For one product's stock, front and back, open the camera and choose a set there first.` });
    }
  };

  const closeOpenSet = () => dispatch({ type: 'openSetClosed' });

  const handlePhotoSetsChange = (enabled: boolean) => {
    setPhotoSets(enabled);
    rememberChoice(PHOTO_SETS_KEY, enabled);
    // A set left open would never be counted once the option is off.
    if (!enabled) closeOpenSet();
  };

  const handleVideoCountChange = (enabled: boolean) => {
    setVideoCount(enabled);
    rememberChoice(VIDEO_COUNT_KEY, enabled);
  };

  const handleModeChange = (mode: CaptureMode) => {
    handlePhotoSetsChange(mode !== 'single');
    if (mode !== 'single') handleVideoCountChange(mode === 'video');
  };

  // Leaving the camera sends the set in hand, so nothing waits on a button the counter may not see.
  const handleCameraClose = () => {
    closeOpenSet();
    setCameraOpen(false);
    setMacWay(null);
  };

  const openMacWay = (way: 'hover' | 'details') => {
    // A set left open by Upload is sent first: these start a set of their own.
    closeOpenSet();
    unlockSounds();
    setMacWay(way);
    setCameraOpen(true);
  };

  // The panel opens once its row exists, so the form inside it is there to receive the focus.
  useEffect(() => {
    if (handDraft && !handPanel.current?.open) handPanel.current?.showModal();
  }, [handDraft]);

  const closeHandPanel = () => handPanel.current?.close();
  const handDraftProblems = handDraft ? rowProblems(handDraft, bootstrap.products, containerAt(handDraft.location) ?? ANY_PACK) : [];

  const addHandRow = () => {
    if (!handDraft) return;
    if (handDraftProblems.length > 0) {
      setShowHandErrors(true);
      // Takes the counter to the first field that needs them, once its message is on screen.
      window.requestAnimationFrame(() => {
        const field = handPanel.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
        field?.focus({ preventScroll: true });
        field?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      });
      return;
    }
    dispatch({ type: 'rowAdded', row: handDraft });
    closeHandPanel();
  };

  const handleSave = async () => {
    setNotice(null);
    const groups = [...groupByLocation(reviewRows)];
    dispatch({ type: 'savingStarted', rowIds: reviewRows.map((row) => row.id) });

    const results = await Promise.all(
      groups.map(([place, rows]) => saveRows(rows, place, requestIds.for({ place, counter: counter.trim(), rows: rows.map(toCountRowInput) }))),
    );
    if (results.every(Boolean)) requestIds.reset();
  };

  /** One row, saved on its own. */
  const handleSaveRow = async (row: CountRow) => {
    setNotice(null);
    dispatch({ type: 'savingStarted', rowIds: [row.id] });
    const saved = await saveRows([row], row.location, requestIds.for({ place: row.location, counter: counter.trim(), rows: [toCountRowInput(row)] }));
    if (saved) requestIds.reset();
  };

  return (
    <section aria-labelledby="count-heading" className="under-float">
      <h2 id="count-heading">Take Stock By Photo</h2>

      <SelectField label="Where are you counting from?" value={location} options={bootstrap.locations} onChange={setLocation} />
      {countingHint(location) && <p className="hint">{countingHint(location)}</p>}

      <details className="tips">
        <summary>How to take a photo that can be counted</summary>
        <ul>
          <li>One product per photo is counted in a few seconds. A whole shelf of different products takes about half a minute.</li>
          <li>Straight on or from above, with a single layer visible. Stand bottles upright.</li>
          <li>Bags and sacks: step back so every one in the pile shows. The full ones are counted; you enter the pieces in each.</li>
          <li>Open bags and sacks are not full ones. Count what is left inside as loose pieces.</li>
          <li>Keep variants apart. Rich Glow black and Rich Glow yellow are different products.</li>
          {setLimit > 1 && <li>In a set: take the stock first, then close-ups of one item, label filling the frame, and the barcode close enough to read its digits. Only the first photo is counted.</li>}
          {offersDetails && <li>Details only: one product at a time, when you would rather count it yourself. Take up to 6 close-ups of one item: front, back, barcode, and anything else printed on it, then tap Finish to send them as that one product. {bootstrap.photoReader?.reader === 'claude' ? 'C-111 reads' : "The shop's Mac reads"} the details, and the row comes back with an empty count for you to type in.</li>}
          {offersHover && <li>Hover count: one product at a time. Hover the phone slowly over its stock so every piece is seen at some moment, then take 3 to 6 close-ups of one item: front, back, barcode, and anything else printed on it. The shop's Mac counts it and reads the details, so the Mac must be on.</li>}
          {viewLimit > 1 && <li>Counting from a video (Video set, in the camera): one product at a time. Move slowly, a few seconds, from the front, from above and from the sides, so every piece shows in at least one view. Pause a moment at each angle: a still view is a sharp one.</li>}
        </ul>
      </details>

      <PhotoButtons multiple onFiles={handleFiles} onOpenCamera={canUseCamera ? () => { unlockSounds(); setCameraOpen(true); } : undefined} onOpenHover={offersHover ? () => openMacWay('hover') : undefined} onOpenDetails={offersDetails ? () => openMacWay('details') : undefined} />
      <NoticeBox notice={notice} />

      <p className="progress" role="status" aria-live="polite">{status(false)}</p>

      {state.photos.length > 0 && (
        // The images side by side, to swipe through: they use the width of the screen, not its length.
        <ul className="photo-strip swipe" aria-label="Photos" tabIndex={0}>
          {state.photos.map((photo, index) => (
            <li key={photo.id} className={`photo${photo.status.kind === 'collecting' ? ' open-set' : ''}`}>
              <img src={photo.previewUrl} alt={`${photo.views.length > 0 ? 'Video' : 'Photo'} ${index + 1}, ${photo.location}`} />
              {photo.views.length > 0 && <span className="views-badge">Video · {plural(viewCount(photo), 'view', 'views')}</span>}
              {photo.details.length > 0 && (
                <ul className="detail-photos" aria-label={`Detail photos of photo ${index + 1}`}>
                  {photo.details.map((detail, detailIndex) => (
                    <li key={detailIndex}>
                      {photo.status.kind === 'collecting' ? (
                        <button
                          type="button"
                          className="detail-photo"
                          aria-label={`Remove detail photo ${detailIndex + 1}`}
                          onClick={() => dispatch({ type: 'detailPhotoRemoved', photoId: photo.id, index: detailIndex })}
                        >
                          <img src={detail.previewUrl} alt="" />
                          <span className="detail-remove-mark" aria-hidden="true"><Icon name="close" size={12} /></span>
                        </button>
                      ) : (
                        <img src={detail.previewUrl} alt={`Detail photo ${detailIndex + 1}`} />
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <p className="photo-status">
                {photo.status.kind === 'collecting' && (photo.details.length === 0
                  ? `This ${photo.views.length > 0 ? 'video' : 'photo'} is counted. Add the front and back of the product, then count the set.`
                  : `Counted ${photo.views.length > 0 ? 'video' : 'photo'} plus ${plural(photo.details.length, 'detail photo', 'detail photos')}. Tap a detail photo to remove it.`)}
                {photo.status.kind === 'waiting' && (awaitsFirstLook(photo) ? 'Processing…' : 'Waiting its turn')}
                {photo.status.kind === 'reading' && 'Processing…'}
                {photo.status.kind === 'done' && (photo.status.note || 'Counted')}
                {photo.status.kind === 'failed' && (
                  <span className="error-text">
                    {photo.status.message}
                    {photo.status.retryable && photo.failures < AUTO_RETRY_LIMIT && ' Trying again on its own.'}
                  </span>
                )}
              </p>
              <div className="button-row">
                {photo.status.kind === 'collecting' && (
                  <button type="button" className="button small primary" onClick={closeOpenSet}>
                    <Icon name="check" size={18} />
                    Count this set
                  </button>
                )}
                {photo.status.kind === 'failed' && (
                  <button type="button" className="button small" onClick={() => dispatch({ type: 'photoRetried', photoId: photo.id })}>
                    <Icon name="refresh" size={18} />
                    Try again
                  </button>
                )}
                <button
                  type="button"
                  className="button small quiet"
                  aria-label={`Remove photo ${index + 1} and its rows`}
                  onClick={() => dispatch({ type: 'photoRemoved', photoId: photo.id })}
                >
                  <Icon name="trash" size={18} />
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {reviewRows.length > 0 && (
        <>
          <hr className="gold-divider" />
          <h3>Check the count before saving</h3>
          <p className="hint">
            Nothing here is saved yet. Correct any number that is wrong, then save each row, or all of them together.
            {reviewRows.length > 1 && ` ${reviewRows.length} rows: swipe sideways to go through them.`}
          </p>
          {/* Every row at once. A single row has its own Save, and needs no other. */}
          {reviewRows.length > 1 && (
            <div className="save-all">
              <button
                type="button"
                className="button primary wide"
                disabled={blockers.length > 0}
                aria-describedby={blockers.length > 0 ? 'count-blockers' : undefined}
                onClick={handleSave}
              >
                <Icon name="check" />
                Save all {reviewRows.length} rows
              </button>
              {blockers.length > 0 && (
                <ul className="problems" id="count-blockers">
                  {blockers.map((blocker) => (
                    <li key={blocker}>{blocker}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {/* The rows side by side, one filling the screen and the next showing at its edge. */}
          <ul className="row-list swipe" aria-label="Rows to check" tabIndex={0}>
            {reviewRows.map((row, index) => (
              <CountRowCard
                key={row.id}
                row={row}
                position={index + 1}
                products={bootstrap.products}
                photoPreviewUrl={state.photos.find((photo) => photo.id === row.photoId)?.previewUrl ?? null}
                offerShelfCount={offersShelfCount(bootstrap)}
                problems={problemsByRow.get(row.id) ?? []}
                alreadyCounted={alreadyCounted(row)}
                rowsForSameProduct={sameProductRows(row)}
                onDetailsChange={(change) => dispatch({ type: 'rowDetailsChanged', rowId: row.id, change })}
                onQuantitiesChange={(change) => dispatch({ type: 'rowQuantitiesChanged', rowId: row.id, change })}
                onRemove={() => dispatch({ type: 'rowRemoved', rowId: row.id })}
                onViewProduct={onViewProduct}
                onSave={() => void handleSaveRow(row)}
                canSave={counter.trim() !== '' && (problemsByRow.get(row.id) ?? []).length === 0}
              />
            ))}
          </ul>
        </>
      )}

      {/* Floats at the bottom right of the screen, over the page, so it is always under the thumb and never moves. */}
      <div className="corner-float">
        <button
          type="button"
          className="button icon-button"
          aria-label="Add a product by hand"
          title="Add a product by hand"
          aria-haspopup="dialog"
          onClick={() => {
            setShowHandErrors(false);
            setHandDraft(handRow(newId(), location));
          }}
        >
          <Icon name="handPlus" size={28} />
        </button>
      </div>

      {/* Filling in a row by hand happens in a panel from the right, so the list stays as it was until
          the row is added. Closing it any way (X, Escape, a tap beside it) drops the unfinished row. */}
      <dialog
        ref={handPanel}
        className="drawer-right"
        aria-labelledby="hand-panel-title"
        onClose={() => setHandDraft(null)}
        onClick={(event) => { if (event.target === event.currentTarget) closeHandPanel(); }}
      >
        {handDraft && (
          <div className="drawer-panel">
            <div className="drawer-head">
              <h3 id="hand-panel-title">Add a product by hand</h3>
              <button type="button" className="drawer-close" aria-label="Close without adding" onClick={closeHandPanel}>
                <Icon name="close" size={22} />
              </button>
            </div>
            <div className="drawer-body">
            <p className="hint">Choose the product and enter what you counted at {handDraft.location}. The row joins the list on the Photo screen, to be saved with the others.</p>
            <ul className="row-list">
              <CountRowCard
                row={handDraft}
                position={reviewRows.length + 1}
                products={bootstrap.products}
                photoPreviewUrl={null}
                offerShelfCount={offersShelfCount(bootstrap)}
                problems={handDraftProblems}
                alreadyCounted={alreadyCounted(handDraft)}
                rowsForSameProduct={rowsPerProduct([...reviewRows, handDraft])(handDraft)}
                onDetailsChange={(change) => setHandDraft((current) => (current ? { ...current, ...change } : current))}
                onQuantitiesChange={(change) => setHandDraft((current) => (current ? { ...current, ...change } : current))}
                onRemove={closeHandPanel}
                showHead={false}
                fieldErrors={showHandErrors ? rowErrors(handDraft, bootstrap.products, containerAt(handDraft.location) ?? ANY_PACK) : { details: {} }}
              />
            </ul>
            </div>
            {/* A footer of its own under the form, so the button never covers a field. */}
            <div className="drawer-foot">
              <button type="button" className="button primary wide" onClick={addHandRow}>
                <Icon name="plus" />
                Add to the list
              </button>
            </div>
          </div>
        )}
      </dialog>

      {state.saved.length > 0 && (
        <>
          <hr className="gold-divider" />
          <h3>Saved</h3>
          <ul className="saved-list">
            {state.saved.slice(0, SAVED_SHOWN).map((entry) => (
              <li key={entry.id}>
                <span className="saved-name">
                  <strong>{entry.name}</strong>
                  <small>
                    {entry.location}
                    {entry.waitingForSignal && ' · on this phone until the signal is back'}
                  </small>
                </span>
                {entry.confidence === 'Low' && <span className="badge low">CHECK</span>}
                <span className="saved-pieces">{entry.pieces}</span>
              </li>
            ))}
          </ul>
          {/* The rest, and what everyone else saved today, open in a panel from the right. */}
          <button type="button" className="button small quiet wide" aria-haspopup="dialog" onClick={() => setSavedOpen(true)}>
            <Icon name="plus" size={18} />
            {state.saved.length > SAVED_SHOWN ? `${state.saved.length - SAVED_SHOWN} more` : 'more'}
          </button>
          <p className="hint">Rows marked CHECK were counted with low confidence. Count those by hand to correct them.</p>
        </>
      )}
      {savedOpen && (
        <SavedToday today={bootstrap.today} fromServer={bootstrap.actions.includes('entriesOn')} saved={state.saved} onClose={() => setSavedOpen(false)} />
      )}

      {cameraOpen && (
        <CameraSheet
          location={location}
          progress={progress}
          sets={setLimit > 1 || macWay ? {
            mode: captureMode, onModeChange: handleModeChange, viewLimit: hovering ? Math.min(viewLimit, HOVER_VIEWS) : viewLimit, requestLimit: bootstrap.requestLimit,
            taken: openSetSize, limit: hovering ? 1 + HOVER_MOST_DETAILS : detailsOnly ? HOVER_MOST_DETAILS : setLimit, onNext: closeOpenSet,
            count: hovering ? hoverCount : detailsOnly ? null : cameraCount,
            onShowCount: hovering && openSet?.look?.kind === 'done' ? () => setReviewId(openSet.id) : undefined,
            onRetake: () => { if (openSet) dispatch({ type: 'photoRemoved', photoId: openSet.id }); },
          } : undefined}
          onShot={(photo) => addPhoto(photo, true)}
          onVideo={addVideo}
          onClose={handleCameraClose}
        />
      )}

      {/* A product Details only read that is already in the list: drop the close-ups, or keep them for it. */}
      {askedRow && askedProduct && (
        <AlreadyTaken
          key={askedRow.id}
          product={askedProduct}
          place={askedRow.location}
          savedHere={savedFor(askedProduct.code, askedRow.location)}
          savedElsewhere={savedFor(askedProduct.code, null)}
          onCancel={() => {
            if (askedRow.photoId) dispatch({ type: 'photoRemoved', photoId: askedRow.photoId });
            else dispatch({ type: 'rowRemoved', rowId: askedRow.id });
            answerTaken(askedRow.id);
          }}
          onContinue={() => {
            // Read as new, yet the same as a listed product: the row is put on that product.
            if (askedRow.productCode === null) dispatch({ type: 'rowDetailsChanged', rowId: askedRow.id, change: { productCode: askedProduct.code } });
            answerTaken(askedRow.id);
          }}
        />
      )}

      {/* What the Mac counted in a hover count's video, on the view it found most in: checked here,
          tap by tap, before the close-ups are read. Closing it keeps the Mac's own number. */}
      {review && (
        <ShelfCountSheet
          key={review.photo.id}
          title="What the video counted"
          startPhotoUrl={review.photo.previewUrl}
          startPhrase={review.look.phrase}
          startAnswer={review.look.answer}
          fixedPhoto
          onUse={(pieces) => { dispatch({ type: 'lookChecked', photoId: review.photo.id, pieces }); setReviewId(null); }}
          onClose={() => setReviewId(null)}
        />
      )}
    </section>
  );
}
