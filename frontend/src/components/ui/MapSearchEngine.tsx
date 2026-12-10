import { useEffect, useRef, useState } from 'react';
import { MapPin, Search, X } from 'lucide-react';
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

  // Close dropdown when clicking outside
  useEffect(() => {
    const handlePointerDown = (ev: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setIsFocused(false);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    return () => window.removeEventListener('mousedown', handlePointerDown);
  }, []);

  // Allow '/' shortcut to focus the Search Engine when not typing in another input
  useEffect(() => {
    const handleKeyDown = (ev: KeyboardEvent) => {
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
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFocused]);

  const previewResults = filteredSites.slice(0, 7);
  const showDropdown = isFocused && (searchQuery.trim().length > 0 || previewResults.length > 0);

  return (
    <div
      ref={containerRef}
      data-testid="map-search-engine"
      className="no-print pointer-events-auto relative mx-auto w-full max-w-[440px]"
    >
      {/* Dedicated Floating Glass Search Engine Pill */}
      <div
        className={`khazana-glass flex h-11 items-center gap-2.5 rounded-full px-4 transition-all ${
          isFocused
            ? 'border-[#5DC075]/70 shadow-[0_12px_36px_rgba(0,0,0,0.65),0_0_22px_rgba(72,168,90,0.32)]'
            : 'hover:border-white/25'
        }`}
      >
        <Search className="h-4 w-4 shrink-0 text-[#5DC075]" />
        <input
          ref={inputRef}
          type="text"
          value={searchQuery}
          onFocus={() => setIsFocused(true)}
          onChange={(e) => {
            setSearchQuery(e.target.value);
            setIsFocused(true);
          }}
          placeholder={`Search ${allSites.length} mineral sites, commodities, provinces...`}
          aria-label="Search mineral sites"
          className="h-full min-w-0 flex-1 bg-transparent text-xs font-medium text-white placeholder-zinc-400 focus:outline-none"
        />

        {searchQuery ? (
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              inputRef.current?.focus();
            }}
            aria-label="Clear search"
            className="rounded-full p-1 text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : (
          <div className="flex shrink-0 items-center gap-1.5">
            <span className="rounded-full border border-white/12 bg-white/[0.06] px-2 py-0.5 font-mono text-[10px] font-medium text-emerald-200 tabular-nums">
              {filteredSites.length}/{allSites.length}
            </span>
            <kbd className="hidden rounded border border-white/15 bg-black/35 px-1.5 py-0.5 font-mono text-[9.5px] text-zinc-400 sm:inline-block">
              /
            </kbd>
          </div>
        )}
      </div>

      {/* Instant Glass Autocomplete Results Dropdown */}
      {showDropdown ? (
        <div
          role="listbox"
          aria-label="Matching mineral sites"
          className="khazana-glass khazana-popover-enter absolute left-0 right-0 top-[50px] z-40 overflow-hidden rounded-2xl p-1.5"
        >
          <div className="flex items-center justify-between px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
            <span>
              {searchQuery.trim() ? 'Matching Mineral Sites' : 'Quick Jump · Priority Sites'}
            </span>
            <span className="font-mono tabular-nums">{filteredSites.length} matches</span>
          </div>

          {previewResults.length === 0 ? (
            <div className="px-3 py-4 text-center text-xs text-zinc-400">
              No mineral sites match &ldquo;{searchQuery}&rdquo;.
            </div>
          ) : (
            <div className="max-h-60 space-y-0.5 overflow-y-auto">
              {previewResults.map((site) => {
                const style = getCommodityGroupStyle(site.commodity_group);
                const isSelected = site.id === selectedSiteId;
                const mapped = hasSiteCoordinates(site);
                return (
                  <button
                    key={site.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      selectSite(site.id);
                      setIsFocused(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors ${
                      isSelected
                        ? 'bg-[#3E9B56]/30 text-white'
                        : 'text-zinc-200 hover:bg-white/[0.08]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-white/30"
                        style={{ backgroundColor: style.color }}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-semibold text-white">{site.name}</span>
                          <span className="shrink-0 font-mono text-[10px] text-zinc-400">
                            {site.id}
                          </span>
                        </div>
                        <div className="truncate text-[10.5px] text-zinc-400">
                          {formatCommodity(site.commodity)} · {site.province}
                        </div>
                      </div>
                    </div>

                    <span className="inline-flex shrink-0 items-center gap-1 text-[10px] text-emerald-300">
                      <MapPin className="h-3 w-3" />
                      {mapped ? 'Fly to' : 'Regional'}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
