import { useEffect } from 'react';
import { X } from 'lucide-react';
import {
  ALLOWED_COMMODITY_GROUPS,
  ALLOWED_PROVINCES,
  hasSiteCoordinates,
  type Site,
} from '../../types/contract';
import { getCommodityGroupStyle } from '../../lib/commodityStyles';
import { formatCommodity } from '../../lib/formatters';
import { useAppStore } from '../../store/useAppStore';
import { Button } from '../../components/ui/Button';

interface LeftFilterRailProps {
  isOpen: boolean;
  onClose: () => void;
  allSites: Site[];
  filteredSites: Site[];
}

const PROVINCE_SHORT_LABELS: Record<string, string> = {
  'Khyber Pakhtunkhwa': 'KP',
};

export function LeftFilterRail({ isOpen, onClose, allSites, filteredSites }: LeftFilterRailProps) {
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

  const selectedSiteId = useAppStore((s) => s.selectedSiteId);
  const selectSite = useAppStore((s) => s.selectSite);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const unmappedSites = filteredSites.filter((s) => !hasSiteCoordinates(s));
  const hasActiveFilters =
    selectedCommodityGroups.length + selectedCommodities.length > 0 ||
    selectedProvince !== null ||
    selectedTiers.length > 0 ||
    searchQuery.trim().length > 0;

  const groups = Array.from(new Set([...ALLOWED_COMMODITY_GROUPS, ...allSites.map((s) => s.commodity_group)]));
  const commodities = Array.from(
    new Set(
      allSites
        .filter((s) => selectedCommodityGroups.length === 0 || selectedCommodityGroups.includes(s.commodity_group))
        .map((s) => s.commodity),
    ),
  ).sort();
  const countByGroup = (group: string) => allSites.filter((s) => s.commodity_group === group).length;
  const countByProvince = (province: string) => allSites.filter((s) => s.province === province).length;

  return (
    <aside role="dialog" aria-label="Filters" data-testid="filter-popup-panel" className="panel flex max-h-full w-72 flex-col overflow-hidden">
      <div className="flex items-center justify-between border-b border-line px-3 py-2">
        <span className="text-sm font-semibold text-ink-900">Filters</span>
        <div className="flex items-center gap-1">
          {hasActiveFilters ? (
            <Button variant="ghost" onClick={resetFilters} className="px-2 py-1">
              Reset
            </Button>
          ) : null}
          <button type="button" onClick={onClose} aria-label="Close filters" data-testid="close-filter-popup" className="btn-icon h-7 w-7 border-transparent">
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3 text-xs">
        <section>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="label">Commodity group</span>
            <span className="tabular-nums text-ink-500">{filteredSites.length}/{allSites.length} sites</span>
          </div>
          <div className="space-y-1">
            {groups.map((group) => {
              const style = getCommodityGroupStyle(group);
              const checked = selectedCommodityGroups.includes(group);
              return (
                <label key={group} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 hover:bg-surface-muted">
                  <input type="checkbox" className="checkbox" checked={checked} onChange={() => toggleCommodityGroup(group)} />
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: style.color }} />
                  <span className="flex-1 text-ink-900">{style.label}</span>
                  <span className="tabular-nums text-ink-500">{countByGroup(group)}</span>
                </label>
              );
            })}
          </div>
        </section>

        <section>
          <p className="label mb-1.5">Province</p>
          <div className="flex flex-wrap gap-1">
            <button type="button" onClick={() => setSelectedProvince(null)} className={`chip ${selectedProvince === null ? 'chip-active' : ''}`}>
              All ({allSites.length})
            </button>
            {ALLOWED_PROVINCES.map((province) => {
              const active = selectedProvince === province;
              return (
                <button key={province} type="button" onClick={() => setSelectedProvince(active ? null : province)} className={`chip ${active ? 'chip-active' : ''}`}>
                  {PROVINCE_SHORT_LABELS[province] ?? province} ({countByProvince(province)})
                </button>
              );
            })}
          </div>
        </section>

        {commodities.length > 0 ? (
          <section>
            <p className="label mb-1.5">Commodity</p>
            <div className="flex flex-wrap gap-1">
              {commodities.map((commodity) => {
                const checked = selectedCommodities.includes(commodity);
                return (
                  <button key={commodity} type="button" onClick={() => toggleCommodity(commodity)} className={`chip ${checked ? 'chip-active' : ''}`}>
                    {formatCommodity(commodity)}
                  </button>
                );
              })}
            </div>
          </section>
        ) : null}

        <section>
          <p className="label mb-1.5">Record tier</p>
          <div className="flex gap-1">
            {([1, 2, 3] as const).map((tier) => (
              <button key={tier} type="button" onClick={() => toggleTier(tier)} className={`chip ${selectedTiers.includes(tier) ? 'chip-active' : ''}`}>
                Tier {tier}
              </button>
            ))}
          </div>
          <p className="mt-1 text-[10px] text-ink-500">Tier 1 and 2 are curated records. Tier 3 are database occurrences.</p>
        </section>

        {unmappedSites.length > 0 ? (
          <section>
            <p className="label mb-1.5">Sites without coordinates</p>
            <div className="space-y-1">
              {unmappedSites.map((site) => (
                <button
                  key={site.id}
                  type="button"
                  onClick={() => {
                    selectSite(site.id);
                    onClose();
                  }}
                  className={`flex w-full items-center justify-between rounded border px-2 py-1.5 text-left ${selectedSiteId === site.id ? 'border-brand bg-brand-soft' : 'border-line hover:bg-surface-muted'}`}
                >
                  <span className="text-ink-900">{site.name}</span>
                  <span className="text-[10px] text-ink-500">{site.province}</span>
                </button>
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </aside>
  );
}
