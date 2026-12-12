import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { hasSiteCoordinates, type Site } from '../../types/contract';
import { getCommodityGroupStyle } from '../../lib/commodityStyles';
import { formatCommodity } from '../../lib/formatters';
import { useAppStore } from '../../store/useAppStore';

interface MapSearchEngineProps {
  allSites: Site[];
  filteredSites: Site[];
}

export function MapSearchEngine({ allSites, filteredSites }: MapSearchEngineProps) {
  const searchQuery = useAppStore((s) => s.searchQuery);
  const setSearchQuery = useAppStore((s) => s.setSearchQuery);
  const selectedSiteId = useAppStore((s) => s.selectedSiteId);
  const selectSite = useAppStore((s) => s.selectSite);
  const [isFocused, setIsFocused] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onPointerDown = (ev: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) setIsFocused(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, []);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      const tag = (ev.target as HTMLElement | null)?.tagName;
      if (ev.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA') {
        ev.preventDefault();
        inputRef.current?.focus();
        setIsFocused(true);
      } else if (ev.key === 'Escape' && isFocused) {
        setIsFocused(false);
        inputRef.current?.blur();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFocused]);

  const results = filteredSites.slice(0, 8);
  const showDropdown = isFocused && (searchQuery.trim().length > 0 || results.length > 0);

  return (
    <div ref={containerRef} data-testid="map-search-engine" className="pointer-events-auto relative mx-auto w-full max-w-md">
      <div className="panel flex items-center gap-2 px-3">
        <Search className="h-4 w-4 shrink-0 text-ink-400" />
        <input
          ref={inputRef}
          type="text"
          value={searchQuery}
          onFocus={() => setIsFocused(true)}
          onChange={(e) => {
            setSearchQuery(e.target.value);
            setIsFocused(true);
          }}
          placeholder="Search sites, commodities, provinces"
          aria-label="Search mineral sites"
          className="h-9 w-full bg-transparent text-sm text-ink-900 placeholder:text-ink-400 focus:outline-none"
        />
        {searchQuery ? (
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              inputRef.current?.focus();
            }}
            aria-label="Clear search"
            className="text-ink-400 hover:text-ink-700"
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
          <kbd className="rounded border border-line px-1.5 text-[10px] text-ink-400">/</kbd>
        )}
      </div>

      {showDropdown ? (
        <div role="listbox" aria-label="Matching mineral sites" className="panel absolute left-0 right-0 top-full mt-1 overflow-hidden shadow-pop">
          <div className="border-b border-line px-3 py-1.5 text-[11px] text-ink-500">
            {searchQuery.trim() ? `${filteredSites.length} of ${allSites.length} sites match` : 'Sites'}
          </div>
          {results.length === 0 ? (
            <div className="px-3 py-3 text-xs text-ink-500">No sites match &ldquo;{searchQuery}&rdquo;.</div>
          ) : (
            <ul className="max-h-80 overflow-y-auto py-1">
              {results.map((site) => {
                const style = getCommodityGroupStyle(site.commodity_group);
                const isSelected = site.id === selectedSiteId;
                return (
                  <li key={site.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        selectSite(site.id);
                        setSearchQuery('');
                        setIsFocused(false);
                      }}
                      className={`flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-surface-muted ${isSelected ? 'bg-brand-soft' : ''}`}
                    >
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: style.color }} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium text-ink-900">{site.name}</span>
                        <span className="block truncate text-[11px] text-ink-500">
                          {site.id} · {formatCommodity(site.commodity)} · {site.province}
                        </span>
                      </span>
                      {!hasSiteCoordinates(site) ? (
                        <span className="text-[10px] text-ink-400">No coordinates</span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
