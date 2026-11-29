import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import type { DashboardEntry } from '../api/contract';
import { Icon } from '../shared/Icon';
import { timeOfDay } from '../stock/timeline';
import type { SavedCount } from './countState';

/** What was done, in a word, before the number. */
const DONE: Record<DashboardEntry['kind'], string> = { count: 'Counted', correct: 'Corrected to', add: 'Added', remove: 'Removed' };

type Load = { kind: 'loading' } | { kind: 'failed'; message: string } | { kind: 'ready'; entries: readonly DashboardEntry[] };

type SavedTodayProps = {
  /** Today, by the shop's clock, as YYYY-MM-DD. */
  today: string;
  /** False where the backend cannot list a day's entries: the panel then shows what this phone saved. */
  fromServer: boolean;
  /** What this phone has saved since the app was opened, the newest first. */
  saved: readonly SavedCount[];
  onClose: () => void;
};

/**
 * A panel from the right with everything saved today: by anyone, on any phone, as the server has
 * it. Saves still waiting on this phone for a signal are not on the server yet, and are listed first.
 */
export function SavedToday({ today, fromServer, saved, onClose }: SavedTodayProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const waiting = saved.filter((entry) => entry.waitingForSignal);

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  useEffect(() => {
    if (!fromServer) return;
    let current = true;
    void api.entriesOn(today).then((result) => {
      if (current) setLoad(result.ok ? { kind: 'ready', entries: result.data.entries } : { kind: 'failed', message: result.error.message });
    });
    return () => { current = false; };
  }, [today, fromServer]);

  // Without the server's list, this phone's own saves are what there is to show.
  const ownOnly = !fromServer || load.kind === 'failed';
  const own = ownOnly ? saved : waiting;
  const entries = fromServer && load.kind === 'ready' ? load.entries : [];
  const nothing = own.length === 0 && entries.length === 0 && (ownOnly || load.kind === 'ready');

  return (
    <dialog
      ref={dialog}
      className="drawer-right"
      aria-labelledby="saved-today-title"
      onClose={onClose}
      onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}
    >
      <div className="drawer-panel">
        <div className="drawer-head">
          <h3 id="saved-today-title">Saved today</h3>
          <button type="button" className="drawer-close" aria-label="Close" onClick={() => dialog.current?.close()}>
            <Icon name="close" size={22} />
          </button>
        </div>
        <div className="drawer-body saved-today">
          <div role="status" aria-live="polite">
            {fromServer && load.kind === 'loading' && <p className="hint">Loading what was saved today…</p>}
            {fromServer && load.kind === 'ready' && entries.length > 0 && (
              <p className="hint">{entries.length} {entries.length === 1 ? 'entry' : 'entries'} today, the newest first.</p>
            )}
          </div>
          {fromServer && load.kind === 'failed' && (
            <p className="notice error" role="alert">{load.message} Showing what this phone has saved since the app was opened.</p>
          )}
          {nothing && (
            <div className="empty-state" role="status">
              <span className="empty-state-icon" aria-hidden="true"><Icon name="box" size={34} /></span>
              <p>Nothing has been saved today yet.</p>
            </div>
          )}

          {own.length > 0 && (
            <>
              {!ownOnly && <h4 className="day-title">On this phone until the signal is back</h4>}
              <ul className="saved-list">
                {own.map((entry) => (
                  <li key={entry.id}>
                    <span className="saved-name">
                      <strong>{entry.name}</strong>
                      <small>{entry.location}{ownOnly && entry.waitingForSignal && ' · on this phone until the signal is back'}</small>
                    </span>
                    {entry.confidence === 'Low' && <span className="badge low">CHECK</span>}
                    <span className="saved-pieces">{entry.pieces}</span>
                  </li>
                ))}
              </ul>
            </>
          )}

          {entries.length > 0 && (
            <ul className="saved-list">
              {entries.map((entry, index) => (
                <li key={`${entry.at}-${entry.code}-${index}`}>
                  <span className="saved-name">
                    <strong>{entry.name}</strong>
                    <small>{[DONE[entry.kind], entry.location, timeOfDay(entry.at), entry.counter].filter(Boolean).join(' · ')}</small>
                  </span>
                  {entry.confidence === 'Low' && <span className="badge low">CHECK</span>}
                  <span className="saved-pieces">{entry.pieces}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </dialog>
  );
}
