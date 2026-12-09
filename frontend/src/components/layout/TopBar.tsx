import { Compass, Download, Search, Wifi, WifiOff, X } from 'lucide-react';
import type { HealthStatus } from '../../services/dataAdapter';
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

  const isLiveOnline = dataMode === 'live' && health?.online === true;

  return (
    <header className="no-print flex h-14 shrink-0 items-center justify-between gap-4 border-b border-slate-800/90 bg-[#0b1120] px-4">
      {/* Brand + Health */}
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-emerald-500/40 bg-emerald-500/15 text-emerald-400">
          <Compass className="h-4 w-4" />
        </div>
        <div className="min-w-0 leading-tight">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold tracking-wide text-slate-100">
              KHAZANA <span className="text-emerald-400">AI</span>
            </span>
            <span className="hidden text-xs text-slate-400 md:inline">
              Pakistan Mineral Explorer
            </span>
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <span>System Status:</span>
            <span
              data-testid="health-indicator"
              className={`inline-flex items-center gap-1 font-medium ${
                isLiveOnline ? 'text-emerald-400' : 'text-amber-300'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isLiveOnline ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
              />
              {health?.message ?? (dataMode === 'offline' ? 'Offline Demo Mode' : 'Checking...')}
            </span>
          </div>
        </div>
      </div>

      {/* Centre Search */}
      <div className="relative flex w-full max-w-md items-center">
        <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-slate-400" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder={`Search ${totalCount} sites, commodities, districts...`}
          aria-label="Search mineral sites"
          className="h-8 w-full rounded-md border border-slate-700/80 bg-[#0f172a] pl-8 pr-16 text-xs text-slate-100 placeholder-slate-400 focus:border-emerald-500/60 focus:outline-none"
        />
        {searchQuery ? (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            aria-label="Clear search"
            className="absolute right-2 rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : (
          <span className="pointer-events-none absolute right-2.5 font-mono text-[10px] text-slate-400 tabular-nums">
            {filteredCount}/{totalCount}
          </span>
        )}
      </div>

      {/* Right Controls: Offline Toggle + Export Brief */}
      <div className="flex shrink-0 items-center gap-2.5">
        <button
          type="button"
          onClick={() => setDataMode(dataMode === 'offline' ? 'live' : 'offline')}
          data-testid="offline-mode-toggle"
          title={
            dataMode === 'offline'
              ? 'Running on local /demo-data/ bundle. Click to switch to live FastAPI.'
              : 'Connected to live FastAPI mode. Click to switch to offline demo bundle.'
          }
          className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors ${
            dataMode === 'offline'
              ? 'border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
              : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
          }`}
        >
          {dataMode === 'offline' ? (
            <>
              <WifiOff className="h-3.5 w-3.5" />
              <span>Offline Demo</span>
            </>
          ) : (
            <>
              <Wifi className="h-3.5 w-3.5" />
              <span>Live API</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onExportBrief}
          disabled={!selectedSiteId}
          data-testid="topbar-export-brief"
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800/90 px-3 text-xs font-semibold text-slate-100 transition-colors hover:border-slate-600 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Download className="h-3.5 w-3.5 text-emerald-400" />
          <span>Export Brief</span>
        </button>
      </div>
    </header>
  );
}
