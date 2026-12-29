import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { datafeed } from '../data';
import { ASSET_CLASS_NAMES, isValidMarketSymbol, searchInstruments, type Instrument } from '../data/instruments';
import { symbolsInWatchlistMode, WATCHLIST_MODE_LABELS, WATCHLIST_MODES } from '../data/watchlistModes';
import { hotkeyLabels } from '../hotkeys/keymap';
import { useWorkspaceStore } from '../store/workspaceStore';
import { MOTION } from '../chart/motion';
import type { AssetClass, Quote, SymbolInfo } from '../types/market';

const SECTION_ORDER: readonly AssetClass[] = ['etf', 'stock', 'fx', 'crypto', 'bond'];

/** Collapse/reveal duration. Keep under half a second — snappy by design. */
const WATCHLIST_ANIMATE_MS = 240;

function formatQuotePrice(price: number): string {
    const abs = Math.abs(price);
    if (abs >= 1000) return price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (abs >= 1) return price.toFixed(2);
    return price.toFixed(4);
}

function formatChange(percent: number): string {
    const sign = percent > 0 ? '+' : '';
    return `${sign}${percent.toFixed(2)}%`;
}

export function Watchlist() {
    const open = useWorkspaceStore((state) => state.watchlistOpen);
    // Single state machine: there are no two booleans to fall out of sync, so a
    // reopen can never mount with a stale 'closing' flag and immediately animate
    // itself shut (the bug that made the panel flash and vanish). WAAPI from
    // useLayoutEffect starts the animation before the first paint, so there is
    // no full-width flash either. Width is the animation: gutter, panel and
    // chart move as one unit at one speed.
    type Phase = 'closed' | 'opening' | 'open' | 'closing';
    const [phase, setPhase] = useState<Phase>(open ? 'open' : 'closed');
    const wrapperRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        setPhase((prev) => {
            if (open) return prev === 'closed' || prev === 'closing' ? 'opening' : prev;
            return prev === 'open' || prev === 'opening' ? 'closing' : prev;
        });
    }, [open]);

    useLayoutEffect(() => {
        if (phase !== 'opening' && phase !== 'closing') return;
        const el = wrapperRef.current;
        if (!el) return;
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const animation = el.animate(
            phase === 'closing'
                ? [{ width: '16rem', offset: 0 }, { width: '0px', offset: 1 }]
                : [{ width: '0px', offset: 0 }, { width: '16rem', offset: 1 }],
            {
              duration: reduced ? 0 : phase === 'closing' ? 205 : WATCHLIST_ANIMATE_MS,
              // Open blooms with a fast log-start; close gathers and slips away.
              easing: phase === 'closing' ? MOTION.drift.css : MOTION.snapSoft.css,
              fill: phase === 'closing' ? 'forwards' : 'none',
            },
        );
        animation.finished
            .then(() => setPhase((prev) => (prev === 'opening' ? 'open' : prev === 'closing' ? 'closed' : prev)))
            .catch(() => {}); // cancelled by cleanup (phase changed / unmount) — expected
        return () => animation.cancel();
    }, [phase]);
    const symbol = useWorkspaceStore((state) => state.symbol);
    const watchlist = useWorkspaceStore((state) => state.watchlist);
    const watchlistMode = useWorkspaceStore((state) => state.watchlistMode);
    const drawings = useWorkspaceStore((state) => state.drawings);
    const visibleWatchlist = useMemo(() => symbolsInWatchlistMode(watchlist, watchlistMode), [watchlist, watchlistMode]);

    const [catalog, setCatalog] = useState<Map<string, SymbolInfo>>(new Map());
    const [quotes, setQuotes] = useState<Map<string, Quote>>(new Map());
    const [query, setQuery] = useState('');
    const [searchFocused, setSearchFocused] = useState(false);
    const [highlighted, setHighlighted] = useState(0);
    const searchInputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        let cancelled = false;
        void datafeed.getSymbols().then((list) => {
            if (!cancelled) setCatalog(new Map(list.map((info) => [info.symbol, info])));
        });
        return () => {
            cancelled = true;
        };
    }, []);

    useEffect(() => {
        let cancelled = false;
        void datafeed.getQuotes(watchlist).then((list) => {
            if (!cancelled) setQuotes(new Map(list.map((quote) => [quote.symbol, quote])));
        });
        return () => {
            cancelled = true;
        };
    }, [watchlist]);

    const drawingCounts = useMemo(() => {
        const counts = new Map<string, number>();
        for (const drawing of drawings) {
            counts.set(drawing.symbol, (counts.get(drawing.symbol) ?? 0) + 1);
        }
        return counts;
    }, [drawings]);

    const sections = useMemo(() => {
        const grouped = new Map<AssetClass | 'other', string[]>();
        for (const listed of visibleWatchlist) {
            const group = catalog.get(listed)?.assetClass ?? 'other';
            const bucket = grouped.get(group);
            if (bucket !== undefined) bucket.push(listed);
            else grouped.set(group, [listed]);
        }
        const ordered: { key: string; label: string; symbols: string[] }[] = [];
        for (const assetClass of SECTION_ORDER) {
            const symbols = grouped.get(assetClass);
            if (symbols !== undefined && symbols.length > 0) {
                ordered.push({ key: assetClass, label: ASSET_CLASS_NAMES[assetClass], symbols });
            }
        }
        const other = grouped.get('other');
        if (other !== undefined && other.length > 0) {
            ordered.push({ key: 'other', label: 'Other', symbols: other });
        }
        return ordered;
    }, [visibleWatchlist, catalog]);

    const searchResults = useMemo((): Instrument[] => {
        const trimmed = query.trim().toUpperCase();
        // Empty query suggests symbols you have not added yet; a typed query finds both new and listed symbols.
        const matches = trimmed === '' ? searchInstruments('', watchlist, 8) : searchInstruments(trimmed, [], 8);
        if (isValidMarketSymbol(trimmed) && !matches.some((item) => item.symbol === trimmed)) {
            const custom: Instrument = { symbol: trimmed, name: 'Custom symbol', assetClass: 'etf', basePrice: 0 };
            return [custom, ...matches].slice(0, 8);
        }
        return matches;
    }, [query, watchlist]);

    useEffect(() => {
        setHighlighted(0);
    }, [query]);

    const selectSearchResult = (targetSymbol: string): void => {
        const store = useWorkspaceStore.getState();
        store.addToWatchlist(targetSymbol);
        store.setSymbol(targetSymbol);
        setQuery('');
        setSearchFocused(false);
        searchInputRef.current?.blur();
    };

    const onSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
        if (event.key === 'Escape') {
            event.preventDefault();
            setQuery('');
            setSearchFocused(false);
            searchInputRef.current?.blur();
            return;
        }
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            setHighlighted((index) => (searchResults.length === 0 ? 0 : (index + 1) % searchResults.length));
            return;
        }
        if (event.key === 'ArrowUp') {
            event.preventDefault();
            setHighlighted((index) =>
                searchResults.length === 0 ? 0 : (index - 1 + searchResults.length) % searchResults.length,
            );
            return;
        }
        if (event.key === 'Enter' && searchResults.length > 0) {
            event.preventDefault();
            const pick = searchResults[Math.min(highlighted, searchResults.length - 1)];
            if (pick !== undefined) selectSearchResult(pick.symbol);
        }
    };

    // Unmount only after the collapse animation has finished (phase machine above).
    if (phase === 'closed') return null;

    const toggleHint = hotkeyLabels('toggle_watchlist').join(' / ');

    return (
        /*
         * The wrapper's width is the animation: gutter and panel move as one
         * unit at one speed, so the chart reflows smoothly in step instead of
         * jumping first and the panel sliding in after. The panel is absolute
         * and right-anchored, clipped by the wrapper's overflow, so shrinking
         * width reads as the panel sliding right off the screen.
         */
        <div
            ref={wrapperRef}
            className="relative w-64 shrink-0 overflow-hidden"
        >
            <aside
                aria-label="Watchlist"
                className="pl-watchlist absolute inset-y-0 right-0 flex w-64 flex-col border-l border-[var(--pl-border)] bg-[var(--pl-panel)] text-xs"
            >
            <div className="flex items-center justify-between border-b border-[var(--pl-border)] px-3 py-2">
                <div className="flex items-center gap-1.5">
                    <span className="font-semibold tracking-tight text-[var(--pl-text)]">Watchlist</span>
                    <span className="rounded bg-[var(--pl-bg)] px-1.5 py-0.5 text-[10px] tabular-nums text-[var(--pl-muted)]">
                        {visibleWatchlist.length}
                    </span>
                </div>
                <button
                    type="button"
                    title={`Hide watchlist (${toggleHint})`}
                    aria-label="Hide watchlist"
                    onClick={() => useWorkspaceStore.getState().toggleWatchlist()}
                    className="rounded px-1.5 py-0.5 text-[var(--pl-muted)] hover:bg-[var(--pl-panel-hover)] hover:text-[var(--pl-text)]"
                >
                    ×
                </button>
            </div>

            <div role="tablist" aria-label="Watchlist mode" className="grid grid-cols-3 gap-1 border-b border-[var(--pl-border)] p-1.5">
                {WATCHLIST_MODES.map((mode) => {
                    const active = mode === watchlistMode;
                    return (
                        <button
                            key={mode}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            onClick={() => useWorkspaceStore.getState().setWatchlistMode(mode)}
                            className={`pl-wl-tab rounded px-1 py-1 text-[11px] font-medium ${active
                                    ? 'bg-[var(--pl-accent-soft)] text-[var(--pl-accent)]'
                                    : 'text-[var(--pl-muted)] hover:bg-[var(--pl-panel-hover)] hover:text-[var(--pl-text)]'
                                }`}
                        >
                            {WATCHLIST_MODE_LABELS[mode]}
                        </button>
                    );
                })}
            </div>

            <div className="relative border-b border-[var(--pl-border)] p-2">
                <input
                    ref={searchInputRef}
                    type="text"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    onFocus={() => setSearchFocused(true)}
                    onBlur={() => setSearchFocused(false)}
                    onKeyDown={onSearchKeyDown}
                    placeholder="+ Add symbol (PLTR, COIN, DOT...)"
                    aria-label="Add symbol to watchlist"
                    className="pl-wl-input w-full rounded border border-[var(--pl-border)] bg-[var(--pl-bg)] px-2 py-1 text-xs text-[var(--pl-text)] placeholder:text-[var(--pl-muted)] focus:outline-none"
                />

                {searchFocused && (
                    <div
                        role="listbox"
                        aria-label="Matching symbols"
                        className="absolute inset-x-2 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded border border-[var(--pl-border)] bg-[var(--pl-panel)] shadow-lg"
                    >
                        {searchResults.length === 0 ? (
                            <div className="px-2.5 py-2 text-[var(--pl-muted)]">No matching symbols</div>
                        ) : (
                            searchResults.map((item, index) => {
                                const listed = watchlist.includes(item.symbol);
                                const active = index === highlighted;
                                return (
                                    <button
                                        key={item.symbol}
                                        type="button"
                                        role="option"
                                        aria-selected={active}
                                        onMouseDown={(event) => {
                                            // Prevent blur from closing the list before the selection runs.
                                            event.preventDefault();
                                            selectSearchResult(item.symbol);
                                        }}
                                        onMouseEnter={() => setHighlighted(index)}
                                        className={`flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left ${active ? 'bg-[var(--pl-panel-hover)] text-[var(--pl-text)]' : 'text-[var(--pl-text)] hover:bg-[var(--pl-panel-hover)]'
                                            }`}
                                    >
                                        <span className="min-w-0">
                                            <span className="font-medium text-[var(--pl-text)]">{item.symbol}</span>
                                            <span className="ml-1.5 truncate text-[11px] text-[var(--pl-muted)]">{item.name}</span>
                                        </span>
                                        <span className="shrink-0 text-[10px] text-[var(--pl-muted)]">
                                            {listed ? 'Open' : '+ Add'}
                                        </span>
                                    </button>
                                );
                            })
                        )}
                    </div>
                )}
            </div>

            <div className="grid grid-cols-[1fr_auto_auto] gap-2 border-b border-[var(--pl-border)] px-3 py-1 text-[10px] font-medium uppercase tracking-wider text-[var(--pl-muted)]">
                <span>Symbol</span>
                <span className="text-right">Last</span>
                <span className="w-14 text-right">Chg%</span>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto">
                {visibleWatchlist.length === 0 ? (
                    <div className="px-3 py-6 text-center text-[var(--pl-muted)]">
                        {watchlist.length === 0 ? 'Search above to add stocks or crypto.' : `No ${WATCHLIST_MODE_LABELS[watchlistMode].toLowerCase()} symbols on the watchlist yet.`}
                    </div>
                ) : (
                    sections.map((section) => (
                        <div key={section.key}>
                            <div className="sticky top-0 bg-[var(--pl-panel)] px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--pl-muted)]">
                                {section.label}
                            </div>
                            {section.symbols.map((listed) => {
                                const info = catalog.get(listed);
                                const quote = quotes.get(listed);
                                const selected = listed === symbol;
                                const count = drawingCounts.get(listed) ?? 0;
                                const rising = quote !== undefined && quote.changePercent >= 0;

                                return (
                                    <div
                                        key={listed}
                                        role="button"
                                        tabIndex={0}
                                        aria-current={selected ? 'true' : undefined}
                                        onClick={() => useWorkspaceStore.getState().setSymbol(listed)}
                                        onKeyDown={(event) => {
                                            if (event.key === 'Enter' || event.key === ' ') {
                                                event.preventDefault();
                                                useWorkspaceStore.getState().setSymbol(listed);
                                            }
                                        }}
                                        title={info !== undefined ? `${info.symbol} — ${info.name}` : listed}
                                        className={`pl-wl-row group grid cursor-pointer grid-cols-[1fr_auto_auto] items-center gap-2 border-l-2 px-2.5 py-1.5 ${selected
                                                ? 'border-[var(--pl-accent)] bg-[var(--pl-accent-soft)] text-[var(--pl-text)]'
                                                : 'border-transparent text-[var(--pl-text)] hover:bg-[var(--pl-panel-hover)]'
                                            }`}
                                    >
                                        <div className="flex min-w-0 items-center gap-1.5">
                                            <span className="pl-wl-name truncate font-medium text-[var(--pl-text)]">{listed}</span>
                                            {count > 0 && (
                                                <span
                                                    title={`${count} drawing${count === 1 ? '' : 's'}`}
                                                    className="shrink-0 rounded bg-[var(--pl-accent-soft)] px-1 text-[10px] tabular-nums text-[var(--pl-accent)]"
                                                >
                                                    {count}
                                                </span>
                                            )}
                                        </div>

                                        <span className="text-right tabular-nums text-[var(--pl-text)]">
                                            {quote !== undefined ? formatQuotePrice(quote.price) : '—'}
                                        </span>

                                        <div className="flex w-14 items-center justify-end gap-1">
                                            <span
                                                className={`tabular-nums ${quote === undefined
                                                        ? 'text-[var(--pl-muted)]'
                                                        : rising
                                                            ? 'text-[var(--pl-up)]'
                                                            : 'text-[var(--pl-down)]'
                                                    }`}
                                            >
                                                {quote !== undefined ? formatChange(quote.changePercent) : '—'}
                                            </span>
                                            <button
                                                type="button"
                                                aria-label={`Remove ${listed} from watchlist`}
                                                title={`Remove ${listed}`}
                                                onClick={(event) => {
                                                    event.stopPropagation();
                                                    useWorkspaceStore.getState().removeFromWatchlist(listed);
                                                }}
                                                className="hidden rounded px-1 text-[var(--pl-muted)] hover:bg-[var(--pl-panel-hover)] hover:text-[var(--pl-text)] group-hover:inline focus:inline"
                                            >
                                                ×
                                            </button>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    ))
                )}
            </div>

            </aside>
        </div>
    );
}