import { useEffect, useMemo, useRef, useState } from 'react';
import { datafeed } from '../data';
import { ASSET_CLASS_NAMES, searchInstruments } from '../data/instruments';
import { hotkeyLabels } from '../hotkeys/keymap';
import { useWorkspaceStore } from '../store/workspaceStore';
import type { AssetClass, Quote, SymbolInfo } from '../types/market';

const SECTION_ORDER: readonly AssetClass[] = ['etf', 'stock', 'crypto'];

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
  const symbol = useWorkspaceStore((state) => state.symbol);
  const watchlist = useWorkspaceStore((state) => state.watchlist);
  const drawings = useWorkspaceStore((state) => state.drawings);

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
    for (const listed of watchlist) {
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
  }, [watchlist, catalog]);

  const searchResults = useMemo(() => {
    const trimmed = query.trim();
    // Empty query suggests symbols you have not added yet; a typed query finds both new and listed symbols.
    return trimmed === '' ? searchInstruments('', watchlist, 8) : searchInstruments(trimmed, [], 8);
  }, [query, watchlist]);

  useEffect(() => {
    setHighlighted(0);
  }, [query]);

  if (!open) return null;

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

  const toggleHint = hotkeyLabels('toggle_watchlist').join(' / ');

  return (
    <aside
      aria-label="Watchlist"
      className="flex w-64 shrink-0 flex-col border-l border-zinc-800 bg-zinc-950 text-xs"
    >
      <div className="flex items-center justify-between border-b border-zinc-800 px-3 py-2">
        <div className="flex items-center gap-1.5">
          <span className="font-semibold tracking-tight text-zinc-100">Watchlist</span>
          <span className="rounded bg-zinc-900 px-1.5 py-0.5 text-[10px] tabular-nums text-zinc-500">
            {watchlist.length}
          </span>
        </div>
        <button
          type="button"
          title={`Hide watchlist (${toggleHint})`}
          aria-label="Hide watchlist"
          onClick={() => useWorkspaceStore.getState().toggleWatchlist()}
          className="rounded px-1.5 py-0.5 text-zinc-500 hover:bg-zinc-900 hover:text-zinc-200"
        >
          ×
        </button>
      </div>

      <div className="relative border-b border-zinc-800 p-2">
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
          className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-sky-500/60 focus:outline-none"
        />

        {searchFocused && (
          <div
            role="listbox"
            aria-label="Matching symbols"
            className="absolute inset-x-2 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded border border-zinc-700 bg-zinc-900 shadow-lg"
          >
            {searchResults.length === 0 ? (
              <div className="px-2.5 py-2 text-zinc-500">No matching symbols</div>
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
                    className={`flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left ${
                      active ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-300 hover:bg-zinc-800/60'
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="font-medium text-zinc-100">{item.symbol}</span>
                      <span className="ml-1.5 truncate text-[11px] text-zinc-500">{item.name}</span>
                    </span>
                    <span className="shrink-0 text-[10px] text-zinc-500">
                      {listed ? 'Open' : '+ Add'}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-[1fr_auto_auto] gap-2 border-b border-zinc-800/80 px-3 py-1 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
        <span>Symbol</span>
        <span className="text-right">Last</span>
        <span className="w-14 text-right">Chg%</span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {watchlist.length === 0 ? (
          <div className="px-3 py-6 text-center text-zinc-500">Search above to add stocks or crypto.</div>
        ) : (
          sections.map((section) => (
            <div key={section.key}>
              <div className="sticky top-0 bg-zinc-950/95 px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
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
                    className={`group grid cursor-pointer grid-cols-[1fr_auto_auto] items-center gap-2 border-l-2 px-2.5 py-1.5 transition-colors ${
                      selected
                        ? 'border-sky-400 bg-sky-500/15 text-zinc-100'
                        : 'border-transparent text-zinc-300 hover:bg-zinc-900'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate font-medium text-zinc-100">{listed}</span>
                      {count > 0 && (
                        <span
                          title={`${count} drawing${count === 1 ? '' : 's'}`}
                          className="shrink-0 rounded bg-sky-500/20 px-1 text-[10px] tabular-nums text-sky-300"
                        >
                          {count}
                        </span>
                      )}
                    </div>

                    <span className="text-right tabular-nums text-zinc-200">
                      {quote !== undefined ? formatQuotePrice(quote.price) : '—'}
                    </span>

                    <div className="flex w-14 items-center justify-end gap-1">
                      <span
                        className={`tabular-nums ${
                          quote === undefined
                            ? 'text-zinc-600'
                            : rising
                              ? 'text-emerald-400'
                              : 'text-rose-400'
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
                        className="hidden rounded px-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-100 group-hover:inline focus:inline"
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
  );
}
