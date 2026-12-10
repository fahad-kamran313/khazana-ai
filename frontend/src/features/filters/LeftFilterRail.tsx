import { Eye, EyeOff, RotateCcw } from 'lucide-react';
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
  allSites,
  filteredSites,
  onSelectAnalysisLayer,
}: LeftFilterRailProps) {
  const selectedCommodityGroups = useAppStore((s) => s.selectedCommodityGroups);
  const selectedCommodities = useAppStore((s) => s.selectedCommodities);
  const selectedProvince = useAppStore((s) => s.selectedProvince);
  const selectedTiers = useAppStore((s) => s.selectedTiers);
  const searchQuery = useAppStore((s) => s.searchQuery);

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

  const unmappedSites = filteredSites.filter((s) => !hasSiteCoordinates(s));

  const hasActiveFilters =
    selectedCommodityGroups.length > 0 ||
    selectedCommodities.length > 0 ||
    selectedProvince !== null ||
    selectedTiers.length > 0 ||
    searchQuery.trim().length > 0;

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

  return (
    <aside
      aria-label="Explore and Filter"
      className="no-print flex h-full w-[236px] shrink-0 flex-col border-r border-slate-800/90 bg-[#0b111b] text-slate-200 xl:w-[264px]"
    >
      {/* Rail Header */}
      <div className="flex items-center justify-between border-b border-slate-800/80 px-3.5 py-2.5">
        <h2 className="text-xs font-semibold tracking-wide text-slate-100">Explore &amp; Filter</h2>
        {hasActiveFilters ? (
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-sky-400 hover:bg-sky-500/10"
          >
            <RotateCcw className="h-2.5 w-2.5" />
            Reset
          </button>
        ) : (
          <span
            data-testid="filter-match-count"
            className="font-mono text-[10px] text-slate-400 tabular-nums"
          >
            {filteredSites.length} sites
          </span>
        )}
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 space-y-3.5 overflow-y-auto px-3.5 py-3">
        {/* Commodity Group */}
        <section className="space-y-1.5">
          <div className="flex items-center justify-between">
            <h3 className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Commodity Group
            </h3>
            <span className="font-mono text-[10px] text-slate-500 tabular-nums">
              {filteredSites.length}/{allSites.length}
            </span>
          </div>
          <div className="space-y-1">
            {discoveredGroups.map((group) => {
              const style = getCommodityGroupStyle(group);
              const checked = selectedCommodityGroups.includes(group);
              const count = countByGroup(group);
              return (
                <label
                  key={group}
                  className="flex cursor-pointer items-center justify-between rounded px-1.5 py-0.5 text-xs hover:bg-slate-800/50"
                >
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleCommodityGroup(group)}
                      className="khazana-checkbox"
                    />
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: style.color }}
                    />
                    <span className="text-slate-200">{style.label}</span>
                  </span>
                  <span className="font-mono text-[10px] text-slate-400 tabular-nums">{count}</span>
                </label>
              );
            })}
          </div>
        </section>

        {/* Province Pills (compact grid matching reference layout) */}
        <section className="space-y-1.5 border-t border-slate-800/70 pt-3">
          <h3 className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Province
          </h3>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedProvince(null)}
              className={`rounded-md border px-2 py-1 text-[11px] transition-colors ${
                selectedProvince === null
                  ? 'border-sky-500/60 bg-sky-500/15 font-medium text-sky-200'
                  : 'border-slate-700/80 bg-[#101826] text-slate-300 hover:border-slate-600'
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
                  className={`rounded-md border px-2 py-1 text-[11px] transition-colors ${
                    active
                      ? 'border-sky-500/60 bg-sky-500/15 font-medium text-sky-200'
                      : 'border-slate-700/80 bg-[#101826] text-slate-300 hover:border-slate-600'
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
        <section className="space-y-1.5 border-t border-slate-800/70 pt-3">
          <h3 className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Commodity
          </h3>
          <div className="max-h-24 space-y-0.5 overflow-y-auto pr-1">
            {visibleCommodities.map((commodity) => {
              const checked = selectedCommodities.includes(commodity);
              return (
                <label
                  key={commodity}
                  className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-0.5 text-xs hover:bg-slate-800/50"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleCommodity(commodity)}
                    className="khazana-checkbox"
                  />
                  <span className="truncate text-slate-300">{formatCommodity(commodity)}</span>
                </label>
              );
            })}
          </div>
        </section>

        {/* Satellite Analysis Overlays */}
        <section className="space-y-2 border-t border-slate-800/70 pt-3">
          <div className="flex items-center justify-between">
            <h3 className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Satellite Analysis
            </h3>
            {activeOverlay ? (
              <button
                type="button"
                onClick={() => setOverlayVisible(!overlayVisible)}
                aria-label={overlayVisible ? 'Hide overlay' : 'Show overlay'}
                className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800/80 px-1.5 py-0.5 text-[10px] text-slate-200 hover:bg-slate-700"
              >
                {overlayVisible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                {overlayVisible ? 'On' : 'Off'}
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
                  className={`flex w-full items-center justify-between rounded-md px-2 py-1 text-left text-xs transition-colors ${
                    isSelected
                      ? 'border border-sky-500/40 bg-sky-500/12 text-sky-100'
                      : 'text-slate-300 hover:bg-slate-800/50'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full border ${
                        isSelected
                          ? 'border-sky-300 bg-sky-400'
                          : 'border-slate-500 bg-transparent'
                      }`}
                    />
                    <span className="truncate">{meta.shortLabel}</span>
                  </span>
                  {isRendered ? (
                    <span className="ml-1 shrink-0 rounded bg-sky-500/20 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-sky-300">
                      On
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {/* Opacity Slider */}
          <div className="space-y-1 pt-0.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-400">Overlay Opacity</span>
              <span className="font-mono text-slate-200 tabular-nums">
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
              className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-700 accent-sky-400"
            />
          </div>
        </section>

        {/* Quick Curated Toggle */}
        <section className="space-y-1.5 border-t border-slate-800/70 pt-3 pb-2">
          <h3 className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Quick Filter
          </h3>
          <label className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs hover:bg-slate-800/50">
            <input
              type="checkbox"
              checked={isCuratedOnly}
              onChange={handleToggleCuratedOnly}
              className="khazana-checkbox"
            />
            <span className="text-slate-300">Show Tier 1 &amp; 2 curated sites only</span>
          </label>
        </section>

        {/* Sites without coordinates yet (e.g. PK003 Nokkundi, PK005 Muslim Bagh) */}
        {unmappedSites.length > 0 ? (
          <section className="space-y-1.5 border-t border-slate-800/70 pt-3 pb-2">
            <div className="flex items-center justify-between">
              <h3 className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Location Not Available
              </h3>
              <span className="font-mono text-[10px] text-slate-500 tabular-nums">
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
                    onClick={() => selectSite(site.id)}
                    className={`flex w-full items-center justify-between rounded-md border px-2 py-1 text-left text-xs transition-colors ${
                      active
                        ? 'border-sky-500/60 bg-sky-500/15 text-sky-100'
                        : 'border-slate-800 bg-[#101826] text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <span className="truncate font-medium">{site.name}</span>
                    <span className="ml-2 shrink-0 text-[10px] text-slate-400">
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
