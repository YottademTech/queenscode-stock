import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { api } from '../api/client';
import type { Bootstrap, Dashboard, Product } from '../api/contract';
import { HandCountFlow } from '../handcount/HandCountFlow';
import { formatDay } from '../lib/day';
import { ProductForm } from '../products/ProductForm';
import { NoticeBox, type Notice } from '../shared/fields';
import { Icon } from '../shared/Icon';
import { ActivityPanel, ExpiryPanel, OverviewPanel, ProductSummary, ProductsPanel, type ExpiryWindow } from './AdminPanels';
import { alerts, overview, type AlertTarget, type ProductFilter } from './insights';

type Load = { kind: 'loading' } | { kind: 'failed'; message: string } | { kind: 'ready'; dashboard: Dashboard };

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'expiry', label: 'Expiry' },
  { id: 'activity', label: 'Stock taken' },
  { id: 'products', label: 'Products' },
] as const;
type TabId = (typeof TABS)[number]['id'];

/** The tabs, or one product open in the product form or the stock form. */
type View = { kind: 'tabs' } | { kind: 'editing'; product: Product | null } | { kind: 'adjusting'; code: string };

type AdminFlowProps = {
  bootstrap: Bootstrap;
  counter: string;
  /** Whether the screen is showing. It is loaded afresh each time it comes into view. */
  visible: boolean;
  /** Reloads the products, after a change or with Refresh. */
  onSaved: () => Promise<void>;
};

/**
 * The owner's view of the shop: what stock is worth, what needs attention, what is about to
 * expire, who counted what, and every product with its stock. Changes are made with the same
 * product form and stock form as the other screens, opened here for one product.
 */
export function AdminFlow({ bootstrap, counter, visible, onSaved }: AdminFlowProps) {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [tab, setTab] = useState<TabId>('overview');
  const [expiryWindow, setExpiryWindow] = useState<ExpiryWindow>('expired');
  const [productFilter, setProductFilter] = useState<ProductFilter>('all');
  const [view, setView] = useState<View>({ kind: 'tabs' });
  const [picked, setPicked] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [isSwitching, setIsSwitching] = useState(false);
  const panel = useRef<HTMLDialogElement>(null);
  const tabButtons = useRef<(HTMLButtonElement | null)[]>([]);
  const canLoad = bootstrap.actions.includes('dashboard');

  // Once figures are on screen, a failed refresh keeps them and says why above them.
  const hasFigures = useRef(false);
  const refresh = useCallback(async (withProducts: boolean) => {
    setIsRefreshing(true);
    const [result] = await Promise.all([api.dashboard(), withProducts ? onSaved() : Promise.resolve()]);
    setIsRefreshing(false);
    if (result.ok) {
      hasFigures.current = true;
      setLoad({ kind: 'ready', dashboard: result.data });
      setNotice((current) => (current?.tone === 'error' ? null : current));
    } else if (hasFigures.current) {
      setNotice({ tone: 'error', text: result.error.message });
    } else {
      setLoad({ kind: 'failed', message: result.error.message });
    }
  }, [onSaved]);

  useEffect(() => {
    if (visible && canLoad) void refresh(false);
  }, [visible, canLoad, refresh]);

  // The admin's switch between the shop's Mac and Claude. The server holds it, so it changes every
  // phone at once; this phone reloads to show it.
  const switchReader = async (reader: 'claude' | 'local', claudeFallback: boolean) => {
    setIsSwitching(true);
    setNotice(null);
    const result = await api.setPhotoReader(reader, claudeFallback);
    if (result.ok) await onSaved();
    setIsSwitching(false);
    setNotice(result.ok
      ? { tone: 'success', text: reader === 'claude' ? 'Photos are now read by C-111 (Claude Haiku).' : `Photos are now read on the shop's Mac${claudeFallback ? ', and by C-111 when it does not answer' : ''}.` }
      : { tone: 'error', text: `The reader was not switched. ${result.error.message}` });
  };

  // The product panel is a native dialog: opened when a product is picked, emptied when it closes.
  useEffect(() => {
    if (picked !== null && !panel.current?.open) panel.current?.showModal();
  }, [picked]);
  const closePanel = () => panel.current?.close();

  const openTarget = (target: AlertTarget) => {
    if (!target) return;
    if (target.tab === 'expiry') setExpiryWindow(target.window);
    if (target.tab === 'products') setProductFilter(target.filter);
    setTab(target.tab);
    tabButtons.current[TABS.findIndex((entry) => entry.id === target.tab)]?.focus();
  };

  // Arrow keys move along the tabs, as in any tab list.
  const handleTabKey = (event: KeyboardEvent, index: number) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = (index + step + TABS.length) % TABS.length;
    setTab(TABS[next]?.id ?? 'overview');
    tabButtons.current[next]?.focus();
  };

  const backToTabs = (message?: string) => {
    setView({ kind: 'tabs' });
    if (message) setNotice({ tone: 'success', text: message });
    window.scrollTo({ top: 0 });
  };

  const startEditing = (product: Product | null) => {
    closePanel();
    setNotice(null);
    setView({ kind: 'editing', product });
    window.scrollTo({ top: 0 });
  };

  const startAdjusting = (code: string) => {
    closePanel();
    setNotice(null);
    setView({ kind: 'adjusting', code });
    window.scrollTo({ top: 0 });
  };

  if (!canLoad) {
    return (
      <section aria-labelledby="admin-heading">
        <h2 id="admin-heading">Admin</h2>
        <p className="notice info">The server does not offer the Admin screen yet. Deploy the current server, then reload the app.</p>
      </section>
    );
  }

  if (view.kind === 'editing') {
    const product = view.product;
    const countedPieces = bootstrap.counted.filter((entry) => entry.code === product?.code).reduce((sum, entry) => sum + entry.pieces, 0);
    return (
      <section aria-label="Product details" className="product-details">
        <ProductForm
          key={product?.code ?? 'new'}
          product={product}
          countedPieces={countedPieces}
          canDelete={bootstrap.actions.includes('deleteProduct')}
          photoLimit={bootstrap.productPhotoLimit}
          currencies={bootstrap.currencies}
          canMarkUnavailable={bootstrap.marksUnavailable}
          onDone={(message) => { backToTabs(message); void refresh(true); }}
          onStale={() => void refresh(true)}
          onCancel={() => backToTabs()}
        />
      </section>
    );
  }

  if (view.kind === 'adjusting') {
    return (
      <section aria-label="Change the stock">
        <button type="button" className="button small quiet" onClick={() => { backToTabs(); void refresh(false); }}>
          <Icon name="back" size={18} />
          Back to Admin
        </button>
        <HandCountFlow key={view.code} bootstrap={bootstrap} counter={counter} presetProductCode={view.code} onSaved={() => void refresh(true)} />
      </section>
    );
  }

  const dashboard = load.kind === 'ready' ? load.dashboard : null;
  const pickedProduct = picked === null ? undefined : bootstrap.products.find((product) => product.code === picked);

  return (
    <section aria-labelledby="admin-heading" className="admin">
      <div className="heading-row">
        <div>
          <h2 id="admin-heading">Admin</h2>
          <p className="hint admin-sub">Stocktake of {formatDay(bootstrap.countDate)}</p>
        </div>
        <button type="button" className="button small" onClick={() => void refresh(true)} disabled={isRefreshing}>
          <Icon name="refresh" size={18} />
          {isRefreshing ? 'Loading…' : 'Refresh'}
        </button>
      </div>

      <div className="admin-tabs" role="tablist" aria-label="Admin">
        {TABS.map((entry, index) => (
          <button
            key={entry.id}
            ref={(element) => { tabButtons.current[index] = element; }}
            type="button"
            role="tab"
            id={`admin-tab-${entry.id}`}
            aria-selected={tab === entry.id}
            aria-controls="admin-panel"
            tabIndex={tab === entry.id ? 0 : -1}
            onClick={() => setTab(entry.id)}
            onKeyDown={(event) => handleTabKey(event, index)}
          >
            {entry.label}
          </button>
        ))}
      </div>

      <NoticeBox notice={notice} />

      <div id="admin-panel" role="tabpanel" aria-labelledby={`admin-tab-${tab}`} aria-busy={load.kind === 'loading'}>
        {load.kind === 'loading' && <p className="hint" role="status">Loading the shop's figures…</p>}
        {load.kind === 'failed' && (
          <div className="notice error" role="alert">
            <p>{load.message}</p>
            <button type="button" className="button small" onClick={() => { setLoad({ kind: 'loading' }); void refresh(false); }}>
              <Icon name="refresh" size={18} />
              Try again
            </button>
          </div>
        )}
        {dashboard && tab === 'overview' && (
          <OverviewPanel
            summary={overview(bootstrap.products, dashboard, bootstrap.currencies)}
            notes={alerts(bootstrap.products, dashboard)}
            claude={dashboard.claude}
            side={dashboard.sideBySide}
            vision={dashboard.vision}
            readerSwitch={bootstrap.photoReader && bootstrap.actions.includes('setPhotoReader')
              ? { reader: bootstrap.photoReader, busy: isSwitching, onSwitch: (reader, fallback) => void switchReader(reader, fallback) }
              : undefined}
            onOpen={openTarget}
          />
        )}
        {dashboard && tab === 'expiry' && (
          <ExpiryPanel products={bootstrap.products} stock={dashboard.stock} today={dashboard.today} window={expiryWindow} onWindow={setExpiryWindow} onPick={setPicked} />
        )}
        {dashboard && tab === 'activity' && <ActivityPanel dashboard={dashboard} products={bootstrap.products} onPick={setPicked} />}
        {dashboard && tab === 'products' && (
          <ProductsPanel bootstrap={bootstrap} dashboard={dashboard} filter={productFilter} onFilter={setProductFilter} onPick={setPicked} />
        )}
      </div>

      {/* One product, from any list: its stock, its details and what was entered for it. */}
      <dialog
        ref={panel}
        className="drawer-right"
        aria-labelledby="admin-product-title"
        onClose={() => setPicked(null)}
        onClick={(event) => { if (event.target === event.currentTarget) closePanel(); }}
      >
        {pickedProduct && dashboard && (
          <div className="drawer-panel">
            <div className="drawer-head">
              <h3 id="admin-product-title" className="form-title">
                <span className="form-title-action">{pickedProduct.size || 'Product'}</span>
                <span className="form-title-name">{pickedProduct.name}</span>
              </h3>
              <button type="button" className="drawer-close" aria-label="Close" onClick={closePanel}>
                <Icon name="close" size={22} />
              </button>
            </div>
            <div className="drawer-body">
              <ProductSummary
                product={pickedProduct}
                row={dashboard.stock.find((row) => row.code === pickedProduct.code)}
                entries={dashboard.recent.filter((entry) => entry.code === pickedProduct.code)}
                today={dashboard.today}
                bootstrap={bootstrap}
              />
            </div>
            <div className="drawer-foot button-row">
              <button type="button" className="button" onClick={() => startEditing(pickedProduct)}>
                <Icon name="pencil" size={18} />
                Edit product
              </button>
              <button type="button" className="button primary" onClick={() => startAdjusting(pickedProduct.code)}>
                <Icon name="box" size={18} />
                Change stock
              </button>
            </div>
          </div>
        )}
      </dialog>
    </section>
  );
}
