import { Download, Search, SlidersHorizontal, Wifi, WifiOff, X } from 'lucide-react';
import type { HealthStatus } from '../../api/dataSource';
import { HealthIndicator } from '../../features/health/HealthIndicator';
import { useAppStore } from '../../store/useAppStore';
import { KhazanaLogo } from './KhazanaLogo';

interface TopBarProps {
  health: HealthStatus | undefined;
  totalCount: number;
  filteredCount: number;
  isFilterOpen: boolean;
  onToggleFilterPopup: () => void;
  onExportBrief: () => void;
}

export function TopBar({
  health,
  totalCount,
  filteredCount,
  isFilterOpen,
  onToggleFilterPopup,
  onExportBrief,
}: TopBarProps) {
  const searchQuery = useAppStore((s) => s.searchQuery);
  const setSearchQuery = useAppStore((s) => s.setSearchQuery);
  const dataMode = useAppStore((s) => s.dataMode);
  const setDataMode = useAppStore((s) => s.setDataMode);
  const selectedSiteId = useAppStore((s) => s.selectedSiteId);
  const selectedCommodityGroups = useAppStore((s) => s.selectedCommodityGroups);
  const selectedCommodities = useAppStore((s) => s.selectedCommodities);
  const selectedProvince = useAppStore((s) => s.selectedProvince);
  const selectedTiers = useAppStore((s) => s.selectedTiers);

  const activeFiltersCount =
    selectedCommodityGroups.length +
    selectedCommodities.length +
    (selectedProvince !== null ? 1 : 0) +
    (selectedTiers.length > 0 ? 1 : 0);

  return (
    <header className="no-print khazana-glass relative z-30 mx-3 mt-3 grid h-16 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3 rounded-2xl px-4">
      {/* Left Wing: Minimized Personalize / Filter Pop-Up Trigger + Compact Search */}
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          type="button"
          onClick={onToggleFilterPopup}
          aria-expanded={isFilterOpen}
          data-testid="filter-popup-trigger"
          className={`inline-flex h-9 shrink-0 items-center gap-2 rounded-xl border px-3 text-xs font-semibold transition-all ${
            isFilterOpen
              ? 'border-[#5DC075]/60 bg-[#3E9B56]/30 text-white shadow-[0_0_16px_rgba(67,154,84,0.35)]'
              : 'border-white/15 bg-white/[0.06] text-zinc-100 hover:border-[#48A85A]/50 hover:bg-white/[0.1]'
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5 text-[#5DC075]" />
          <span>Filters &amp; Layers</span>
          <span
            data-testid="filter-match-count"
            className="rounded-full bg-[#3E9B56]/35 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-200 tabular-nums"
          >
            {activeFiltersCount > 0
              ? `${activeFiltersCount} active`
              : `${filteredCount} sites`}
          </span>
        </button>

        <div className="relative hidden max-w-[230px] flex-1 items-center md:flex">
          <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-zinc-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={`Search ${totalCount} sites...`}
            aria-label="Search mineral sites"
            className="h-9 w-full rounded-xl border border-white/12 bg-black/35 pl-8 pr-12 text-xs text-white placeholder-zinc-400 transition-colors focus:border-[#48A85A] focus:bg-black/55 focus:outline-none"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2 rounded-full p-0.5 text-zinc-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : (
            <span className="pointer-events-none absolute right-2.5 font-mono text-[10px] text-zinc-400 tabular-nums">
              {filteredCount}/{totalCount}
            </span>
          )}
        </div>
      </div>

      {/* Center: Official Khazana.AI Emblem & Wordmark */}
      <div className="flex items-center justify-center px-2" data-testid="centered-brand-logo">
        <KhazanaLogo />
      </div>

      {/* Right Wing: Health Pill + Live/Offline Switch + Mineral-Emerald Export Brief CTA */}
      <div className="flex items-center justify-end gap-2">
        <HealthIndicator health={health} dataMode={dataMode} />

        <button
          type="button"
          onClick={() => setDataMode(dataMode === 'offline' ? 'live' : 'offline')}
          data-testid="offline-mode-toggle"
          title={
            dataMode === 'offline'
              ? 'Running on local /demo-data/ bundle. Click to switch to live FastAPI.'
              : 'Connected to live FastAPI mode. Click to switch to offline demo bundle.'
          }
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-2.5 text-xs font-medium text-zinc-200 transition-colors hover:border-white/25 hover:bg-white/[0.12]"
        >
          {dataMode === 'offline' ? (
            <>
              <Wifi className="h-3.5 w-3.5 text-[#5DC075]" />
              <span className="hidden lg:inline">Use Live API</span>
            </>
          ) : (
            <>
              <WifiOff className="h-3.5 w-3.5 text-amber-400" />
              <span className="hidden lg:inline">Use Offline</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onExportBrief}
          disabled={!selectedSiteId}
          data-testid="topbar-export-brief"
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#5DC075]/45 bg-gradient-to-b from-[#46A55B] to-[#2B783E] px-3.5 text-xs font-semibold text-white shadow-[0_4px_16px_rgba(67,154,84,0.4)] transition-all hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Export Brief</span>
        </button>
      </div>
    </header>
  );
}
