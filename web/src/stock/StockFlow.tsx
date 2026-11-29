import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import type { Stock } from '../api/contract';
import { formatDay } from '../lib/day';
import { Icon } from '../shared/Icon';
import { countedOn, dayOf, stockSummary, stockTimeline, timeOfDay, type StockRow } from './timeline';

type StockLoad = { kind: 'loading' } | { kind: 'failed'; message: string } | { kind: 'ready'; stock: Stock };

/** The pills above the list: everything, or only the rows that need something done. */
const FILTERS = [
  { id: 'all', label: 'All', keeps: () => true },
  { id: 'check', label: 'Check', keeps: (row: StockRow) => row.review === 'CHECK' },
  { id: 'reorder', label: 'Reorder', keeps: (row: StockRow) => row.status === 'REORDER' },
] as const;
type FilterId = (typeof FILTERS)[number]['id'];

const pieces = new Intl.NumberFormat('en-GB');

export function StockFlow() {
  const [load, setLoad] = useState<StockLoad>({ kind: 'loading' });
  // Kept through a refresh, so a counter working through the CHECK rows stays on them.
  const [filter, setFilter] = useState<FilterId>('all');
  // The day picked on the calendar, as YYYY-MM-DD: only what was counted that day shows. '' is every day.
  const [day, setDay] = useState('');

  const refresh = useCallback(async () => {
    setLoad({ kind: 'loading' });
    const result = await api.stock();
    setLoad(result.ok ? { kind: 'ready', stock: result.data } : { kind: 'failed', message: result.error.message });
  }, []);

  // Loads the stock when the screen opens; the server works it out from every count and adjustment.
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const rows = load.kind === 'ready' ? load.stock.rows : [];
  const keeps = FILTERS.find((option) => option.id === filter)?.keeps ?? (() => true);
  const now = new Date();
  const timeline = stockTimeline(countedOn(rows.filter(keeps), day), now);
  const summary = stockSummary(rows);
  const shown = timeline.days.reduce((count, day) => count + day.rows.length, 0) + timeline.waiting.length;

  return (
    <section aria-labelledby="stock-heading" className="stock">
      <div className="heading-row">
        <h2 id="stock-heading">Stock taken</h2>
        <button type="button" className="button small" onClick={refresh} disabled={load.kind === 'loading'}>
          <Icon name="refresh" size={18} />
          Refresh
        </button>
      </div>

      <div role="status" aria-live="polite">
        {load.kind === 'loading' && <p className="hint">Loading the stock…</p>}
      </div>
      {load.kind === 'failed' && <p className="notice error" role="alert">{load.message}</p>}
      {load.kind === 'ready' && rows.length === 0 && <p className="hint">No products yet.</p>}

      {load.kind === 'ready' && rows.length > 0 && (
        <>
          {/* The stocktake at a glance: how far it has got, and how much stock that is. */}
          <div className="stock-summary">
            {timeline.timed || filter !== 'all' || summary.counted > 0 ? (
              <>
                <p className="stock-summary-lead">
                  <strong>{summary.counted}</strong> of {summary.products} {summary.products === 1 ? 'product' : 'products'} counted
                </p>
                <div className="stock-progress" role="progressbar" aria-label="Products counted" aria-valuemin={0} aria-valuemax={summary.products} aria-valuenow={summary.counted}>
                  <span style={{ width: `${(summary.counted / summary.products) * 100}%` }} />
                </div>
              </>
            ) : (
              <p className="stock-summary-lead"><strong>{summary.products}</strong> {summary.products === 1 ? 'product' : 'products'}</p>
            )}
            <dl className="stock-figures">
              <div><dt>Pieces</dt><dd>{pieces.format(summary.pieces)}</dd></div>
              <div><dt>To check</dt><dd>{summary.toCheck}</dd></div>
              <div><dt>To reorder</dt><dd>{summary.toReorder}</dd></div>
            </dl>
          </div>

          <div className="filter-pills" role="group" aria-label="Show">
            {FILTERS.map((option) => (
              <button
                key={option.id}
                type="button"
                className={`filter-pill ${option.id}`}
                aria-pressed={filter === option.id}
                // Tapping the chosen pill again goes back to everything.
                onClick={() => setFilter(filter === option.id ? 'all' : option.id)}
              >
                {option.label}
                <span className="pill-count">{rows.filter(option.keeps).length}</span>
              </button>
            ))}
            {/* The calendar, at the right of the pills: a pill of its own, with the day box laid over
                it, so a tap anywhere on it opens the phone's own calendar. */}
            <label className={`filter-pill day${day !== '' ? ' chosen' : ''}`} title="Show one day">
              <Icon name="calendar" size={20} />
              <span className="visually-hidden">Show what was counted on one day</span>
              <input
                type="date"
                value={day}
                max={dayOf(now.toISOString())}
                onChange={(event) => setDay(event.target.value)}
                // Where a tap on the box alone does not open the calendar, this does.
                onClick={(event) => { try { event.currentTarget.showPicker?.(); } catch { /* It opens by itself, or the browser has no calendar to show. */ } }}
              />
            </label>
          </div>
          {day !== '' && (
            <p className="day-chosen" role="status">
              <span>Counted on <strong>{formatDay(day)}</strong></span>
              <button type="button" className="button small quiet" onClick={() => setDay('')}>
                <Icon name="close" size={16} />
                All days
              </button>
            </p>
          )}
          <p className="hint">
            <span className="badge low">CHECK</span> needs a second check: count it by hand.{' '}
            <span className="badge reorder">REORDER</span> is at or below its reorder level.
          </p>
          {shown === 0 && day !== '' && (
            <div className="empty-state" role="status">
              <span className="empty-state-icon" aria-hidden="true"><Icon name="box" size={34} /></span>
              <p>{filter === 'all' ? `Nothing was counted on ${formatDay(day)}.` : `Nothing counted on ${formatDay(day)} ${filter === 'check' ? 'needs a second check' : 'is at or below its reorder level'}.`}</p>
            </div>
          )}
          {shown === 0 && day === '' && (
            <p className="hint" role="status">{filter === 'check' ? 'Nothing needs a second check.' : 'Nothing is at or below its reorder level.'}</p>
          )}

          {/* Down the left runs the line of the stocktake: the latest count at the top, each with its time. */}
          <ol className="timeline">
            {timeline.days.map((day) => (
              <li key={day.key}>
                <h3 className="timeline-day">{day.label}</h3>
                <ol className="timeline-entries">
                  {day.rows.map((row) => <TimelineEntry key={row.code} row={row} />)}
                </ol>
              </li>
            ))}
            {timeline.waiting.length > 0 && (
              <li>
                {timeline.timed && <h3 className="timeline-day waiting">Not counted yet</h3>}
                <ol className="timeline-entries">
                  {timeline.waiting.map((row) => <TimelineEntry key={row.code} row={row} waiting={timeline.timed} />)}
                </ol>
              </li>
            )}
          </ol>
        </>
      )}
    </section>
  );
}

/** One product on the line: when it was last counted, its total, and where the pieces are. */
function TimelineEntry({ row, waiting = false }: { row: StockRow; waiting?: boolean }) {
  const needsCheck = row.review === 'CHECK';
  const reorder = row.status === 'REORDER';
  const tone = waiting ? 'waiting' : needsCheck ? 'check' : reorder ? 'reorder' : 'done';
  const time = row.lastCountedAt ? timeOfDay(row.lastCountedAt) : '';
  const otherStatus = !reorder && row.status !== 'OK' && row.status !== '' ? row.status : '';
  return (
    <li className={`timeline-entry ${tone}`}>
      <span className="timeline-time">{time !== '' && row.lastCountedAt && <time dateTime={row.lastCountedAt}>{time}</time>}</span>
      <span className="timeline-rail" aria-hidden="true"><span className="timeline-node" /></span>
      <article className={`card stock-card${needsCheck ? ' needs-check' : ''}`}>
        <div className="stock-head">
          <div className="stock-title">
            <strong className="stock-name">{row.name}</strong>
            {row.lastCountedBy !== '' && !waiting && <small>Counted by {row.lastCountedBy}</small>}
          </div>
          <p className="stock-total">
            <strong>{row.total ?? '–'}</strong> <small>{row.total === 1 ? 'piece' : 'pieces'}</small>
          </p>
        </div>
        <dl className="stock-places">
          {row.locations.map((entry) => (
            <div key={entry.location}>
              <dt>{entry.location}</dt>
              <dd>{entry.final ?? '–'}</dd>
            </div>
          ))}
        </dl>
        {(needsCheck || reorder || otherStatus !== '') && (
          <p className="stock-flags">
            {needsCheck && <span className="badge low">CHECK</span>}
            {reorder && <span className="badge reorder">REORDER</span>}
            {otherStatus.startsWith('Unavailable') ? <span className="badge unavailable">{otherStatus}</span> : otherStatus !== '' && <small>{otherStatus}</small>}
          </p>
        )}
      </article>
    </li>
  );
}
