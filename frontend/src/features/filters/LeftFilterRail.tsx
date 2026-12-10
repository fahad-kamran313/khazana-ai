import { useEffect } from 'react';
import { Eye, EyeOff, Layers, RotateCcw, Search, SlidersHorizontal, X } from 'lucide-react';
import {
  ALLOWED_ANALYSIS_TYPES,
  ALLOWED_COMMODITY_GROUPS,
  ALLOWED_PROVINCES,
  hasSiteCoordinates,
  type AnalysisType,
  type Site,
} from '../../types/contract';
import { getCommodityGroupStyle } from '../../lib/commodityStyles';
import { ANALYSIS_TYPE_META, formatCommodity } from '../../lib/formatters';
import { useAppStore } from '../../store/useAppStore';

interface LeftFilterRailProps {
  isOpen: boolean;
  onOpen: () => void;
  onClose: () => void;
  allSites: Site[];
  filteredSites: Site[];
  onSelectAnalysisLayer: (type: AnalysisType) => void;
}

const PROVINCE_SHORT_LABELS: Record<string, string> = {
  Balochistan: 'Balochistan',
  Punjab: 'Punjab',
  Sindh: 'Sindh',
  'Khyber Pakhtunkhwa': 'KP',
  'Gilgit-Baltistan': 'Gilgit-Baltistan',
  'Azad Kashmir': 'Azad Kashmir',
};

export function LeftFilterRail({
  isOpen,
  onOpen,
  onClose,
  allSites,
  filteredSites,
  onSelectAnalysisLayer,
}: LeftFilterRailProps) {
  const selectedCommodityGroups = useAppStore((s) => s.selectedCommodityGroups);
  const selectedCommodities = useAppStore((s) => s.selectedCommodities);
  const selectedProvince = useAppStore((s) => s.selectedProvince);
  const selectedTiers = useAppStore((s) => s.selectedTiers);
  const searchQuery = useAppStore((s) => s.searchQuery);
  const setSearchQuery = useAppStore((s) => s.setSearchQuery);

  const toggleCommodityGroup = useAppStore((s) => s.toggleCommodityGroup);
  const toggleCommodity = useAppStore((s) => s.toggleCommodity);
  const setSelectedProvince = useAppStore((s) => s.setSelectedProvince);
  const toggleTier = useAppStore((s) => s.toggleTier);
  const resetFilters = useAppStore((s) => s.resetFilters);

  const activeAnalysisType = useAppStore((s) => s.activeAnalysisType);
  const activeOverlay = useAppStore((s) => s.activeOverlay);
  const overlayVisible = useAppStore((s) => s.overlayVisible);
  const overlayOpacity = useAppStore((s) => s.overlayOpacity);
  const setOverlayVisible = useAppStore((s) => s.setOverlayVisible);
  const setOverlayOpacity = useAppStore((s) => s.setOverlayOpacity);
  const selectedSiteId = useAppStore((s) => s.selectedSiteId);
  const selectSite = useAppStore((s) => s.selectSite);

  // Allow Esc key to dismiss the pop-up cleanly
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const unmappedSites = filteredSites.filter((s) => !hasSiteCoordinates(s));

  const activeCriteriaCount =
    selectedCommodityGroups.length +
    selectedCommodities.length +
    (selectedProvince !== null ? 1 : 0) +
    (selectedTiers.length > 0 ? 1 : 0) +
    (searchQuery.trim().length > 0 ? 1 : 0);

  const hasActiveFilters = activeCriteriaCount > 0;

  const discoveredGroups = Array.from(
    new Set([...ALLOWED_COMMODITY_GROUPS, ...allSites.map((s) => s.commodity_group)]),
  );

  const visibleCommodities = Array.from(
    new Set(
      allSites
        .filter(
          (s) =>
            selectedCommodityGroups.length === 0 ||
            selectedCommodityGroups.includes(s.commodity_group),
        )
        .map((s) => s.commodity),
    ),
  ).sort();

  const countByGroup = (group: string) =>
    allSites.filter((s) => s.commodity_group === group).length;

  const countByProvince = (province: string) =>
    allSites.filter((s) => s.province === province).length;

  const isCuratedOnly =
    selectedTiers.length === 2 && selectedTiers.includes(1) && selectedTiers.includes(2);

  const handleToggleCuratedOnly = () => {
    if (isCuratedOnly) {
      toggleTier(1);
      toggleTier(2);
    } else {
      if (!selectedTiers.includes(1)) toggleTier(1);
      if (!selectedTiers.includes(2)) toggleTier(2);
      if (selectedTiers.includes(3)) toggleTier(3);
    }
  };

  if (!isOpen) {
    // Minimized sleek floating glass mini-bar (quick layer status + 1-click pop-up)
    return (
      <div className="no-print pointer-events-auto flex items-center gap-2">
        <button
          type="button"
          onClick={onOpen}
          data-testid="minimized-filter-pill"
          className="khazana-glass inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-medium text-zinc-100 transition-all hover:border-[#5DC075]/55 hover:text-white"
        >
          <Layers className="h-3.5 w-3.5 text-[#5DC075]" />
          <span>
            {activeOverlay
              ? ANALYSIS_TYPE_META[activeOverlay.analysis_type].shortLabel
              : 'Satellite Layers'}
          </span>
          {activeOverlay ? (
            <span className="rounded-full bg-[#3E9B56]/35 px-1.5 py-0.5 font-mono text-[10px] text-emerald-200 tabular-nums">
              {overlayVisible ? `${Math.round(overlayOpacity * 100)}%` : 'Hidden'}
            </span>
          ) : null}
        </button>

        {activeOverlay ? (
          <button
            type="button"
            onClick={() => setOverlayVisible(!overlayVisible)}
            aria-label={overlayVisible ? 'Hide overlay' : 'Show overlay'}
            title={overlayVisible ? 'Hide satellite overlay' : 'Show satellite overlay'}
            className="khazana-glass flex h-8 w-8 items-center justify-center rounded-full text-zinc-200 transition-colors hover:border-[#5DC075]/50 hover:text-white"
          >
            {overlayVisible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <aside
      role="dialog"
      aria-label="Filters and Satellite Layers Pop-up"
      data-testid="filter-popup-panel"
      className="no-print khazana-glass khazana-popover-enter pointer-events-auto flex max-h-full w-[312px] flex-col overflow-hidden rounded-2xl text-zinc-100"
    >
      {/* Pop-Up Header */}
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-3.5 w-3.5 text-[#5DC075]" />
          <h2 className="text-xs font-semibold tracking-wide text-white">
            Filters &amp; Satellite Layers
          </h2>
        </div>
        <div className="flex items-center gap-1.5">
          {hasActiveFilters ? (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] font-medium text-emerald-300 hover:bg-white/10"
            >
              <RotateCcw className="h-2.5 w-2.5" />
              Reset
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            aria-label="Minimize filters pop-up"
            data-testid="close-filter-popup"
            className="rounded-lg p-1 text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Scrollable Pop-Up Body */}
      <div className="flex-1 space-y-3.5 overflow-y-auto px-4 py-3.5">
        {/* Search inside pop-up for narrow viewports */}
        <div className="relative flex items-center md:hidden">
          <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-zinc-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={`Search ${allSites.length} sites...`}
            className="h-8 w-full rounded-xl border border-white/15 bg-black/40 pl-8 pr-3 text-xs text-white placeholder-zinc-400 focus:border-[#48A85A] focus:outline-none"
          />
        </div>

        {/* Commodity Group */}
        <section className="space-y-1.5">
          <div className="flex items-center justify-between">
            <h3 className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
              Commodity Group
            </h3>
            <span className="font-mono text-[10px] text-zinc-400 tabular-nums">
              {filteredSites.length}/{allSites.length}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {discoveredGroups.map((group) => {
              const style = getCommodityGroupStyle(group);
              const checked = selectedCommodityGroups.includes(group);
              const count = countByGroup(group);
              return (
                <label
                  key={group}
                  className={`flex cursor-pointer items-center justify-between rounded-xl border px-2.5 py-1.5 text-xs transition-colors ${
                    checked
                      ? 'border-[#5DC075]/50 bg-[#3E9B56]/20 text-white'
                      : 'border-white/10 bg-white/[0.04] text-zinc-200 hover:bg-white/[0.08]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleCommodityGroup(group)}
                      className="khazana-checkbox"
                    />
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: style.color }}
                    />
                    <span className="truncate font-medium">{style.label}</span>
                  </span>
                  <span className="ml-1 font-mono text-[10px] text-zinc-400 tabular-nums">
                    {count}
                  </span>
                </label>
              );
            })}
          </div>
        </section>

        {/* Province Pills */}
        <section className="space-y-1.5 border-t border-white/10 pt-3">
          <h3 className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
            Region / Province
          </h3>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedProvince(null)}
              className={`rounded-lg border px-2.5 py-1 text-[11px] transition-colors ${
                selectedProvince === null
                  ? 'border-[#5DC075]/55 bg-[#3E9B56]/25 font-semibold text-emerald-200'
                  : 'border-white/10 bg-white/[0.04] text-zinc-300 hover:border-white/25 hover:text-white'
              }`}
            >
              All ({allSites.length})
            </button>
            {ALLOWED_PROVINCES.map((province) => {
              const active = selectedProvince === province;
              const count = countByProvince(province);
              return (
                <button
                  key={province}
                  type="button"
                  onClick={() => setSelectedProvince(active ? null : province)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] transition-colors ${
                    active
                      ? 'border-[#5DC075]/55 bg-[#3E9B56]/25 font-semibold text-emerald-200'
                      : 'border-white/10 bg-white/[0.04] text-zinc-300 hover:border-white/25 hover:text-white'
                  }`}
                >
                  {PROVINCE_SHORT_LABELS[province] ?? province}{' '}
                  <span className="font-mono text-[10px] opacity-75 tabular-nums">({count})</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Commodity */}
        <section className="space-y-1.5 border-t border-white/10 pt-3">
          <h3 className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
            Commodity
          </h3>
          <div className="grid max-h-24 grid-cols-2 gap-1 overflow-y-auto pr-1">
            {visibleCommodities.map((commodity) => {
              const checked = selectedCommodities.includes(commodity);
              return (
                <label
                  key={commodity}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-xs hover:bg-white/[0.06]"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleCommodity(commodity)}
                    className="khazana-checkbox"
                  />
                  <span className="truncate text-zinc-200">{formatCommodity(commodity)}</span>
                </label>
              );
            })}
          </div>
        </section>

        {/* Satellite Analysis Overlays */}
        <section className="space-y-2 border-t border-white/10 pt-3">
          <div className="flex items-center justify-between">
            <h3 className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
              Satellite Layers
            </h3>
            {activeOverlay ? (
              <button
                type="button"
                onClick={() => setOverlayVisible(!overlayVisible)}
                aria-label={overlayVisible ? 'Hide overlay' : 'Show overlay'}
                className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] font-medium text-zinc-200 hover:bg-white/10"
              >
                {overlayVisible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                {overlayVisible ? 'Visible' : 'Hidden'}
              </button>
            ) : null}
          </div>

          <div className="space-y-1">
            {ALLOWED_ANALYSIS_TYPES.map((type) => {
              const meta = ANALYSIS_TYPE_META[type];
              const isSelected = activeAnalysisType === type;
              const isRendered =
                activeOverlay?.analysis_type === type &&
                overlayVisible &&
                Boolean(activeOverlay.overlay);
              return (
                <button
                  key={type}
                  type="button"
                  onClick={() => onSelectAnalysisLayer(type)}
                  className={`flex w-full items-center justify-between rounded-xl border px-2.5 py-1.5 text-left text-xs transition-colors ${
                    isSelected
                      ? 'border-[#5DC075]/50 bg-[#3E9B56]/20 font-medium text-white'
                      : 'border-transparent text-zinc-300 hover:bg-white/[0.06]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        isSelected
                          ? 'bg-[#5DC075] shadow-[0_0_8px_#5DC075]'
                          : 'border border-zinc-500 bg-transparent'
                      }`}
                    />
                    <span className="truncate">{meta.shortLabel}</span>
                  </span>
                  {isRendered ? (
                    <span className="ml-1 shrink-0 rounded-full bg-[#3E9B56]/35 px-2 py-0.5 text-[9px] font-semibold uppercase text-emerald-200">
                      Active
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {/* Opacity Slider */}
          <div className="space-y-1 pt-0.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-zinc-400">Overlay Opacity</span>
              <span className="font-mono font-medium text-white tabular-nums">
                {Math.round(overlayOpacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(overlayOpacity * 100)}
              onChange={(e) => setOverlayOpacity(Number(e.target.value) / 100)}
              aria-label="Overlay opacity"
              className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-white/15 accent-[#48A85A]"
            />
          </div>
        </section>

        {/* Curation Quick Filter */}
        <section className="space-y-1.5 border-t border-white/10 pt-3">
          <h3 className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
            Curation Filter
          </h3>
          <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-xs hover:bg-white/[0.06]">
            <input
              type="checkbox"
              checked={isCuratedOnly}
              onChange={handleToggleCuratedOnly}
              className="khazana-checkbox"
            />
            <span className="text-zinc-200">Tier 1 &amp; 2 curated sites only</span>
          </label>
        </section>

        {/* Sites without coordinates yet (PK003 Nokkundi, PK005 Muslim Bagh) */}
        {unmappedSites.length > 0 ? (
          <section className="space-y-1.5 border-t border-white/10 pt-3 pb-1">
            <div className="flex items-center justify-between">
              <h3 className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                Location Not Available
              </h3>
              <span className="font-mono text-[10px] text-zinc-400 tabular-nums">
                {unmappedSites.length}
              </span>
            </div>
            <div className="space-y-1">
              {unmappedSites.map((site) => {
                const active = selectedSiteId === site.id;
                return (
                  <button
                    key={site.id}
                    type="button"
                    onClick={() => {
                      selectSite(site.id);
                      onClose();
                    }}
                    className={`flex w-full items-center justify-between rounded-xl border px-2.5 py-1.5 text-left text-xs transition-colors ${
                      active
                        ? 'border-[#5DC075]/55 bg-[#3E9B56]/25 font-semibold text-white'
                        : 'border-white/10 bg-white/[0.04] text-zinc-200 hover:border-white/25'
                    }`}
                  >
                    <span className="truncate font-medium">{site.name}</span>
                    <span className="ml-2 shrink-0 text-[10px] text-zinc-400">
                      {site.province}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        ) : null}
      </div>
    </aside>
  );
}
