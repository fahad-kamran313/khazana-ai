import { ChevronRight, Compass, Download, Search, Wifi, WifiOff, X } from 'lucide-react';
import type { HealthStatus } from '../../api/dataSource';
import { HealthIndicator } from '../../features/health/HealthIndicator';
import { useAppStore } from '../../store/useAppStore';

interface TopBarProps {
  health: HealthStatus | undefined;
  totalCount: number;
  filteredCount: number;
  onExportBrief: () => void;
}

export function TopBar({ health, totalCount, filteredCount, onExportBrief }: TopBarProps) {
  const searchQuery = useAppStore((s) => s.searchQuery);
  const setSearchQuery = useAppStore((s) => s.setSearchQuery);
  const dataMode = useAppStore((s) => s.dataMode);
  const setDataMode = useAppStore((s) => s.setDataMode);
  const selectedSiteId = useAppStore((s) => s.selectedSiteId);
  const selectedProvince = useAppStore((s) => s.selectedProvince);

  return (
    <header className="no-print flex h-14 shrink-0 items-center justify-between gap-4 border-b border-stone-200/90 bg-white px-5">
      {/* Brand + Editorial Breadcrumb (Grid Atlas style) */}
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex items-center gap-2.5 whitespace-nowrap">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0f766e] text-white shadow-sm">
            <Compass className="h-4 w-4" />
          </div>
          <span className="text-[15px] font-semibold tracking-tight text-stone-900">
            Khazana AI
          </span>
        </div>

        <nav
          aria-label="Breadcrumb"
          className="hidden items-center gap-1.5 border-l border-stone-200 pl-3 text-xs text-stone-500 lg:flex"
        >
          <span>Pakistan Mineral Explorer</span>
          <ChevronRight className="h-3.5 w-3.5 text-stone-400" />
          <span>Site Discovery</span>
          <ChevronRight className="h-3.5 w-3.5 text-stone-400" />
          <span className="font-medium text-stone-800">
            {selectedProvince ?? 'All Regions'}
          </span>
        </nav>
      </div>

      {/* Centre Search Pill */}
      <div className="relative flex w-full max-w-md items-center">
        <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-stone-400" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder={`Search ${totalCount} mineral sites, commodities, provinces...`}
          aria-label="Search mineral sites"
          className="h-9 w-full rounded-full border border-stone-200 bg-[#F7F6F2] pl-9 pr-16 text-xs text-stone-900 placeholder-stone-400 transition-colors focus:border-[#0f766e] focus:bg-white focus:outline-none"
        />
        {searchQuery ? (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            aria-label="Clear search"
            className="absolute right-2.5 rounded-full p-0.5 text-stone-400 hover:bg-stone-200/70 hover:text-stone-700"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : (
          <span className="pointer-events-none absolute right-3 font-mono text-[10px] font-medium text-stone-500 tabular-nums">
            {filteredCount}/{totalCount}
          </span>
        )}
      </div>

      {/* Right Status + Offline Switch + Forest-Teal Export Brief CTA */}
      <div className="flex shrink-0 items-center gap-2">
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
          className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
            dataMode === 'offline'
              ? 'border-stone-200 bg-[#F7F6F2] text-stone-700 hover:bg-stone-200/60'
              : 'border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100/70'
          }`}
        >
          {dataMode === 'offline' ? (
            <>
              <Wifi className="h-3.5 w-3.5 text-[#0f766e]" />
              <span>Use Live API</span>
            </>
          ) : (
            <>
              <WifiOff className="h-3.5 w-3.5 text-amber-600" />
              <span>Use Offline</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onExportBrief}
          disabled={!selectedSiteId}
          data-testid="topbar-export-brief"
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0f766e] px-3 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#115e59] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Export Brief</span>
        </button>
      </div>
    </header>
  );
}
