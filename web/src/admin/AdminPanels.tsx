import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../api/client';
import type { Bootstrap, Dashboard, DashboardEntry, PhotoReader, Product } from '../api/contract';
import { formatDay } from '../lib/day';
import { driveThumbnail } from '../lib/image';
import { UNAVAILABLE_WORDS, UnavailableBadge } from '../products/availability';
import { formatPrice } from '../products/price';
import { matchesSearch } from '../products/search';
import { Icon } from '../shared/Icon';
import { STAFF } from '../SignIn';
import {
  AHEAD_DAYS, PRODUCT_FILTERS, SOON_DAYS, byDay, expiryList, expiryWords, keepsProduct, sideBySideScores, timeOf,
  type Alert, type AlertTarget, type ExpiryEntry, type Overview, type ProductFilter, type SideBySide,
} from './insights';

// The four panels of the Admin screen. Each only shows; changes go through the product form and
// the stock form, the same ones the other screens use.

type StockRow = Dashboard['stock'][number];

const ENTRY_WORDS: Record<DashboardEntry['kind'], { badge: string; verb: string }> = {
  count: { badge: 'Photo', verb: 'counted' },
  correct: { badge: 'Corrected', verb: 'corrected to' },
  add: { badge: 'Added', verb: 'added' },
  remove: { badge: 'Removed', verb: 'removed' },
};

const colourOf = (name: string) => STAFF.find((member) => member.name === name)?.color ?? '#8f8771';
const initialsOf = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]?.toUpperCase()).join('');

function Avatar({ name }: { name: string }) {
  return <span className="avatar" style={{ background: colourOf(name) }} aria-hidden="true">{initialsOf(name)}</span>;
}

function Thumb({ product }: { product: Product | undefined }) {
  const url = product ? driveThumbnail(product.imageUrl, 160) : null;
  return url
    ? <img className="thumb" src={url} alt="" loading="lazy" referrerPolicy="no-referrer" />
    : <span className="thumb placeholder" aria-hidden="true"><Icon name="box" size={20} /></span>;
}

/* ---------- Overview ---------- */

/** The switch as the Overview shows it: the reader now, and what a tap does. Absent where the server has no switch. */
export type ReaderSwitchProps = {
  reader: PhotoReader;
  /** True while a switch is on its way to the server. */
  busy: boolean;
  onSwitch: (reader: 'claude' | 'local', claudeFallback: boolean) => void;
};

/**
 * Who reads photos, for every phone: C-111 (Claude Haiku), or the free model on the shop's Mac. It is
 * for the times the Mac is not serving its model. A tap switches at once.
 */
function ReaderSwitch({ reader, busy, onSwitch }: ReaderSwitchProps) {
  const now = reader.reader;
  return (
    <fieldset className="field-group reader-switch" aria-busy={busy}>
      <legend><Icon name="sparkle" size={18} /> Who reads photos</legend>
      <div className="choice-row two">
        <label className="choice">
          <input type="radio" name="photo-reader" checked={now === 'local'} disabled={busy} onChange={() => onSwitch('local', reader.claudeFallback)} />
          <strong>The shop's Mac</strong>
          <small>Free. The Mac must be on.</small>
        </label>
        <label className="choice">
          <input type="radio" name="photo-reader" checked={now === 'claude'} disabled={busy} onChange={() => onSwitch('claude', false)} />
          <strong>C-111</strong>
          <small>Claude Haiku. Paid per photo.</small>
        </label>
      </div>
      {now === 'local' && (
        <label className="check-line">
          <input type="checkbox" checked={reader.claudeFallback} disabled={busy} onChange={(event) => onSwitch('local', event.target.checked)} />
          <span>If the Mac does not answer, let C-111 read the photo instead</span>
        </label>
      )}
      <p className="hint" role="status">
        {busy ? 'Switching…'
          : now === 'auto' ? 'Not switched yet: product photos are read on the Mac when it is set up, and counts by C-111. Choose one for every phone.'
            : now === 'claude' ? 'Every phone now reads photos with C-111. Switch back when the Mac is serving again. The hover count still needs the Mac.'
              : 'Every phone now reads photos on the Mac. Switch to C-111 when the Mac is not serving.'}
      </p>
    </fieldset>
  );
}

export function OverviewPanel({ summary, notes, claude, side, vision, readerSwitch, onOpen }: {
  summary: Overview;
  notes: readonly Alert[];
  claude: Dashboard['claude'];
  side: SideBySide | undefined;
  vision: Dashboard['vision'];
  readerSwitch: ReaderSwitchProps | undefined;
  onOpen: (target: AlertTarget) => void;
}) {
  const countedShare = summary.products === 0 ? 0 : summary.counted / summary.products;
  const claudeShare = Math.min(claude.usedToday / claude.dailyLimit, 1);
  return (
    <>
      <dl className="stat-grid">
        <div className="stat hero">
          <dt>Stock value</dt>
          <dd>
            {summary.value.length === 0 ? <span className="stat-value">–</span> : summary.value.map((line) => <span key={line} className="stat-value">{line}</span>)}
            <small>{summary.unpriced > 0 ? `At selling price. ${summary.unpriced} in stock without a price ${summary.unpriced === 1 ? 'is' : 'are'} left out.` : 'At selling price.'}</small>
          </dd>
        </div>
        <div className="stat">
          <dt>Pieces in stock</dt>
          <dd><span className="stat-value">{summary.pieces.toLocaleString('en-GB')}</span></dd>
        </div>
        <div className="stat">
          <dt>Products</dt>
          <dd><span className="stat-value">{summary.products}</span></dd>
        </div>
        <div className="stat">
          <dt>Counted</dt>
          <dd>
            <span className="stat-value">{summary.counted}<small> of {summary.products}</small></span>
            <span className="meter" aria-hidden="true"><span style={{ width: `${countedShare * 100}%` }} /></span>
          </dd>
        </div>
        <div className="stat">
          <dt>Entries today</dt>
          <dd><span className="stat-value">{summary.entriesToday}</span></dd>
        </div>
        <div className="stat wide">
          {/* C-111 is the shop's name for the paid photo reader. */}
          <dt>Photos read by C-111 today</dt>
          <dd>
            <span className="stat-value">{claude.usedToday}<small> of {claude.dailyLimit}</small></span>
            <span className={`meter${claudeShare >= 0.8 ? ' high' : ''}`} aria-hidden="true"><span style={{ width: `${claudeShare * 100}%` }} /></span>
          </dd>
        </div>
        {vision && (
          <div className="stat wide">
            {/* Pro Vision is the shop's name for its own computer vision, on the Mac. */}
            <dt>Images read by Pro Vision today</dt>
            <dd>
              <span className="stat-value">{vision.imagesToday.toLocaleString('en-GB')}</span>
            </dd>
          </div>
        )}
      </dl>

      {readerSwitch && <ReaderSwitch {...readerSwitch} />}

      <h3 className="section-title"><Icon name="bell" size={20} /> Notifications</h3>
      {notes.length === 0 && (
        <p className="all-clear"><Icon name="check" size={22} /> All clear. Nothing needs you right now.</p>
      )}
      <ul className="alert-list">
        {notes.map((note) => {
          const body = (
            <>
              <span className="alert-icon" aria-hidden="true"><Icon name={note.tone === 'info' ? 'bell' : 'alert'} size={18} /></span>
              <span className="alert-text">
                <strong>{note.title}</strong>
                <small>{note.detail}</small>
              </span>
              {note.target && <span className="alert-go" aria-hidden="true"><Icon name="forward" size={18} /></span>}
            </>
          );
          return (
            <li key={note.id} className={`alert ${note.tone}`}>
              {note.target ? <button type="button" onClick={() => onOpen(note.target)}>{body}</button> : <div>{body}</div>}
            </li>
          );
        })}
      </ul>

      {side && (side.enabled || side.readings > 0) && <SideBySideCard side={side} />}
    </>
  );
}

/**
 * The test of SAM 3 against Claude. Counters only ever see Claude's number, so a count they saved
 * unchanged leans towards Claude: the telling line is how often SAM 3 had the number they changed it to.
 */
function SideBySideCard({ side }: { side: SideBySide }) {
  const scores = sideBySideScores(side);
  return (
    <section className="side-by-side" aria-labelledby="side-by-side-title">
      <h3 id="side-by-side-title" className="section-title"><Icon name="camera" size={20} /> Claude vs SAM 3 <small className="hint">(test)</small></h3>
      {scores === null ? (
        <p className="hint">
          Running in the background: SAM 3 has looked at {side.readings} {side.readings === 1 ? 'photo' : 'photos'}
          {side.waiting > 0 ? `, ${side.waiting} still on the way` : ''}. Results show once counts of photos with one product are saved.
        </p>
      ) : (
        <>
          <table className="compare-table">
            <thead><tr><th scope="col">Against saved counts</th><th scope="col">Exact</th><th scope="col">Off by, on average</th></tr></thead>
            <tbody>
              {scores.map((score) => (
                <tr key={score.name}><th scope="row">{score.name}</th><td>{score.exact}</td><td>{score.off}</td></tr>
              ))}
            </tbody>
          </table>
          <p className="hint">
            {side.changed === 0
              ? `Counters kept Claude's number every time.`
              : `Counters changed Claude's number ${side.changed} ${side.changed === 1 ? 'time' : 'times'}; SAM 3 had their number ${side.sam3HadChange} of those.`}
            {' '}From {side.compared} saved {side.compared === 1 ? 'count' : 'counts'} of one product each. Counters see only Claude's number, which favours Claude.
          </p>
        </>
      )}
      {side.failed > 0 && <p className="hint">SAM 3 could not count {side.failed} {side.failed === 1 ? 'photo' : 'photos'}.{side.lastError ? ` Last problem: ${side.lastError}` : ''}</p>}
    </section>
  );
}

/* ---------- Expiry ---------- */

const WINDOWS = [
  { id: 'expired', label: 'Expired', keeps: (entry: ExpiryEntry) => entry.daysLeft < 0 },
  { id: 'soon', label: `${SOON_DAYS} days`, keeps: (entry: ExpiryEntry) => entry.daysLeft >= 0 && entry.daysLeft <= SOON_DAYS },
  { id: 'later', label: `${AHEAD_DAYS} days`, keeps: (entry: ExpiryEntry) => entry.daysLeft > SOON_DAYS },
] as const;
export type ExpiryWindow = (typeof WINDOWS)[number]['id'];

export function ExpiryPanel({ products, stock, today, window, onWindow, onPick }: {
  products: readonly Product[];
  stock: readonly StockRow[];
  today: string;
  window: ExpiryWindow;
  onWindow: (window: ExpiryWindow) => void;
  onPick: (code: string) => void;
}) {
  const all = expiryList(products, stock, today);
  const chosen = WINDOWS.find((option) => option.id === window) ?? WINDOWS[0];
  const shown = all.filter(chosen.keeps);
  const undated = products.filter((product) => product.expiry.trim() === '').length;
  return (
    <>
      <div className="filter-pills scroll" role="group" aria-label="Show">
        {WINDOWS.map((option) => (
          <button key={option.id} type="button" className={`filter-pill ${option.id === 'expired' ? 'check' : 'reorder'}`} aria-pressed={window === option.id} onClick={() => onWindow(option.id)}>
            {option.label}
            <span className="pill-count">{all.filter(option.keeps).length}</span>
          </button>
        ))}
      </div>
      {shown.length === 0 && (
        <p className="hint" role="status">
          {window === 'expired' ? 'Nothing has expired.' : window === 'soon' ? `Nothing expires in the next ${SOON_DAYS} days.` : `Nothing else expires in the next ${AHEAD_DAYS} days.`}
        </p>
      )}
      <ul className="admin-list">
        {shown.map((entry) => (
          <li key={entry.product.code}>
            <button type="button" className="admin-row" onClick={() => onPick(entry.product.code)}>
              <Thumb product={entry.product} />
              <span className="admin-row-text">
                <strong>{entry.product.name}</strong>
                <small>{[entry.product.size, `Good to ${formatDay(entry.lastDay)}`].filter(Boolean).join(' · ')}</small>
                <span className={`badge ${entry.daysLeft < 0 ? 'low' : entry.daysLeft <= SOON_DAYS ? 'medium' : 'quiet'}`}>{expiryWords(entry.daysLeft)}</span>
              </span>
              <span className="admin-row-figure">
                <strong>{entry.pieces ?? '–'}</strong>
                <small>in stock</small>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {undated > 0 && <p className="hint">{undated} {undated === 1 ? 'product has' : 'products have'} no expiry date. Add it on the product to have it watched here.</p>}
    </>
  );
}

/* ---------- Stock taken ---------- */

const FIRST_ENTRIES = 15;

/** Shown where a list has nothing in it: an empty box, with the words under it. */
function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="empty-state">
      <span className="empty-state-icon" aria-hidden="true"><Icon name="box" size={34} /></span>
      <p>{children}</p>
    </div>
  );
}

/** The entries of one day picked on the calendar: asked of the server, which holds every day, not only the newest entries. */
type DayLoad = { kind: 'loading' } | { kind: 'failed'; message: string } | { kind: 'ready'; entries: readonly DashboardEntry[] };

export function ActivityPanel({ dashboard, products, onPick }: { dashboard: Dashboard; products: readonly Product[]; onPick: (code: string) => void }) {
  const [showAll, setShowAll] = useState(false);
  // '' is no day picked: the newest entries, whatever their day.
  const [day, setDay] = useState('');
  const [dayLoad, setDayLoad] = useState<DayLoad>({ kind: 'loading' });
  const byCode = new Map(products.map((product) => [product.code, product]));

  useEffect(() => {
    if (day === '') return;
    let current = true;
    setDayLoad({ kind: 'loading' });
    void api.entriesOn(day).then((result) => {
      if (current) setDayLoad(result.ok ? { kind: 'ready', entries: result.data.entries } : { kind: 'failed', message: result.error.message });
    });
    // A day picked after this one takes over: this one's answer is then dropped.
    return () => { current = false; };
    // Asked again when the page is refreshed, which brings a new dashboard.
  }, [day, dashboard]);

  const entries = day !== '' ? (dayLoad.kind === 'ready' ? dayLoad.entries : []) : showAll ? dashboard.recent : dashboard.recent.slice(0, FIRST_ENTRIES);
  return (
    <>
      {dashboard.counters.length === 0 && day === '' && <EmptyState>Nothing is counted yet in the stocktake of {formatDay(dashboard.countDate)}.</EmptyState>}
      {dashboard.counters.length > 0 && (
        <ul className="people" aria-label="Who has counted">
          {dashboard.counters.map((person) => (
            <li key={person.counter} className="person">
              <Avatar name={person.counter} />
              <span className="person-text">
                <strong>{person.counter}</strong>
                <small>{person.entries} {person.entries === 1 ? 'entry' : 'entries'} · {person.products} {person.products === 1 ? 'product' : 'products'}</small>
                <small>{person.today > 0 ? `${person.today} today · last at ${timeOf(person.lastAt)}` : `Last on ${formatDay(person.lastAt.slice(0, 10))}`}</small>
              </span>
            </li>
          ))}
        </ul>
      )}

      {/* The calendar: one day's entries, all of them. Without a day, the newest entries. */}
      <div className="day-filter">
        <label htmlFor="activity-day">Show one day</label>
        <input id="activity-day" type="date" value={day} max={dashboard.today} onChange={(event) => setDay(event.target.value)} />
        {day !== '' && (
          <button type="button" className="button small quiet" onClick={() => setDay('')}>
            <Icon name="close" size={16} />
            All days
          </button>
        )}
      </div>
      <div role="status" aria-live="polite">
        {day !== '' && dayLoad.kind === 'loading' && <p className="hint">Loading {formatDay(day)}…</p>}
        {day !== '' && dayLoad.kind === 'ready' && dayLoad.entries.length > 0 && (
          <p className="hint">{dayLoad.entries.length} {dayLoad.entries.length === 1 ? 'entry' : 'entries'} on {formatDay(day)}.</p>
        )}
        {day !== '' && dayLoad.kind === 'ready' && dayLoad.entries.length === 0 && <EmptyState>Nothing was entered on {formatDay(day)}.</EmptyState>}
      </div>
      {day !== '' && dayLoad.kind === 'failed' && <p className="notice error" role="alert">{dayLoad.message}</p>}

      {byDay(entries, new Date()).map((group) => (
        <section key={group.day} aria-label={group.day}>
          <h4 className="day-title">{group.day}</h4>
          <ul className="admin-list">
            {group.entries.map((entry, index) => (
              <li key={`${entry.at}-${entry.code}-${index}`}>
                <EntryRow entry={entry} listed={byCode.has(entry.code)} onPick={onPick} />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {day === '' && !showAll && dashboard.recent.length > FIRST_ENTRIES && (
        <button type="button" className="button small quiet wide" onClick={() => setShowAll(true)}>Show {dashboard.recent.length - FIRST_ENTRIES} more</button>
      )}
      {day === '' && showAll && <p className="hint">The newest {dashboard.recent.length} entries. For an earlier day, pick it on the calendar above.</p>}
    </>
  );
}

/**
 * One entry: the product, what was done and how many, on one line. The rest (who, where, when, the
 * note) folds away under it, with the way into the product.
 */
function EntryRow({ entry, listed, onPick }: { entry: DashboardEntry; listed: boolean; onPick: (code: string) => void }) {
  const words = ENTRY_WORDS[entry.kind];
  return (
    <details className="entry">
      <summary>
        <Avatar name={entry.counter} />
        <span className="admin-row-text">
          <strong>{entry.name}</strong>
          <small>{words.verb} {entry.pieces}</small>
        </span>
        <span className="admin-row-figure">
          <span className={`badge kind-${entry.kind}`}>{words.badge}</span>
          {entry.confidence === 'Low' && <span className="badge low">Unsure</span>}
        </span>
      </summary>
      <div className="entry-more">
        <dl className="facts">
          <div><dt>By</dt><dd>{entry.counter}</dd></div>
          <div><dt>Where</dt><dd>{entry.location}</dd></div>
          <div><dt>When</dt><dd>{formatDay(entry.at.slice(0, 10))}, {timeOf(entry.at)}</dd></div>
          {entry.confidence && <div><dt>Confidence</dt><dd>{entry.confidence}</dd></div>}
          {entry.note && <div><dt>Note</dt><dd className="entry-note">{entry.note}</dd></div>}
        </dl>
        <button type="button" className="button small" onClick={() => onPick(entry.code)} disabled={!listed}>
          <Icon name="box" size={18} />
          {listed ? 'Open the product' : 'No longer listed'}
        </button>
      </div>
    </details>
  );
}

/* ---------- Products ---------- */

export function ProductsPanel({ bootstrap, dashboard, filter, onFilter, onPick }: {
  bootstrap: Bootstrap;
  dashboard: Dashboard;
  filter: ProductFilter;
  onFilter: (filter: ProductFilter) => void;
  onPick: (code: string) => void;
}) {
  const [search, setSearch] = useState('');
  const rows = new Map(dashboard.stock.map((row) => [row.code, row]));
  const counted = new Set(dashboard.countedCodes);
  const searched = bootstrap.products.filter((product) => matchesSearch(product, search));
  const shown = searched.filter((product) => keepsProduct(filter, product, rows.get(product.code), counted));
  return (
    <>
      <div className="product-search">
        <label htmlFor="admin-search" className="visually-hidden">Search products</label>
        <input id="admin-search" type="search" placeholder="Search by name, size, brand or barcode" autoComplete="off" enterKeyHint="search" value={search} onChange={(event) => setSearch(event.target.value)} />
        {search !== '' && (
          <button type="button" className="search-clear" aria-label="Clear the search" onClick={() => setSearch('')}>
            <Icon name="close" size={18} />
          </button>
        )}
      </div>
      <div className="filter-pills scroll" role="group" aria-label="Show">
        {PRODUCT_FILTERS.map((option) => (
          <button key={option.id} type="button" className={`filter-pill ${option.id}`} aria-pressed={filter === option.id} onClick={() => onFilter(filter === option.id ? 'all' : option.id)}>
            {option.label}
            <span className="pill-count">{searched.filter((product) => keepsProduct(option.id, product, rows.get(product.code), counted)).length}</span>
          </button>
        ))}
      </div>
      <p className="hint" role="status" aria-live="polite">{shown.length} {shown.length === 1 ? 'product' : 'products'}</p>
      <ul className="admin-list">
        {shown.map((product) => {
          const row = rows.get(product.code);
          const price = formatPrice(product.price, product.currency, bootstrap.currencies);
          return (
            <li key={product.code}>
              <button type="button" className="admin-row" onClick={() => onPick(product.code)}>
                <Thumb product={product} />
                <span className="admin-row-text">
                  <strong>{product.name}</strong>
                  <small>{[product.size, price || 'No price'].filter(Boolean).join(' · ')}</small>
                  <span className="badges">
                    {row?.status === 'REORDER' && <span className="badge reorder">REORDER</span>}
                    {row?.review === 'CHECK' && <span className="badge low">CHECK</span>}
                    {!counted.has(product.code) && <span className="badge quiet">Not counted</span>}
                    <UnavailableBadge reason={product.unavailable} />
                  </span>
                </span>
                <span className="admin-row-figure">
                  <strong>{row?.total ?? '–'}</strong>
                  <small>pieces</small>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/* ---------- One product ---------- */

export function ProductSummary({ product, row, entries, today, bootstrap }: {
  product: Product;
  row: StockRow | undefined;
  entries: readonly DashboardEntry[];
  today: string;
  bootstrap: Bootstrap;
}) {
  const photo = driveThumbnail(product.imageUrl, 600);
  const expiry = expiryList([product], [], today, Number.POSITIVE_INFINITY)[0];
  const facts: [string, string][] = [
    ['Availability', product.unavailable === '' ? 'Available' : `Unavailable: ${UNAVAILABLE_WORDS[product.unavailable].toLowerCase()}`],
    ['Price', formatPrice(product.price, product.currency, bootstrap.currencies) || 'Not set'],
    ['Expiry', expiry ? `${formatDay(expiry.lastDay)} · ${expiryWords(expiry.daysLeft)}` : 'Not recorded'],
    ['Reorder at', product.reorderLevel === null ? 'Not set' : `${product.reorderLevel} pieces`],
    ['Pack size', product.packSize === null ? 'Not set' : `${product.packSize} per pack`],
    ...(product.barcode ? [['Barcode', product.barcode] as [string, string]] : []),
  ];
  return (
    <>
      {photo && <img className="summary-photo" src={photo} alt={product.name} referrerPolicy="no-referrer" />}
      <p className="summary-total"><strong>{row?.total ?? '–'}</strong> pieces in stock</p>
      {row && (
        <dl className="stock-places">
          {row.locations.map((place) => (
            <div key={place.location}>
              <dt>{place.location}</dt>
              <dd>{place.final ?? '–'}</dd>
            </div>
          ))}
        </dl>
      )}
      <dl className="facts">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {entries.length > 0 && (
        <>
          <h4 className="day-title">Latest entries</h4>
          <ul className="mini-entries">
            {entries.slice(0, 5).map((entry, index) => (
              <li key={`${entry.at}-${index}`}>
                <Avatar name={entry.counter} />
                <span>{entry.counter} {ENTRY_WORDS[entry.kind].verb} {entry.pieces} · {entry.location}</span>
                <small>{formatDay(entry.at.slice(0, 10))} {timeOf(entry.at)}</small>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
