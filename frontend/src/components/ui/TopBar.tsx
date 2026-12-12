import { FileText, SlidersHorizontal } from 'lucide-react';
import type { HealthStatus } from '../../api/dataSource';
import { AccountMenu } from '../../features/auth/AccountMenu';
import { HealthIndicator } from '../../features/health/HealthIndicator';
import { useAppStore } from '../../store/useAppStore';
import { Button } from './Button';
import { KhazanaLogo } from './KhazanaLogo';

interface TopBarProps {
  health: HealthStatus | undefined;
  filteredCount: number;
  totalCount: number;
  isFilterOpen: boolean;
  onToggleFilterPopup: () => void;
  onExportBrief: () => void;
}

export function TopBar({ health, filteredCount, totalCount, isFilterOpen, onToggleFilterPopup, onExportBrief }: TopBarProps) {
  const dataMode = useAppStore((s) => s.dataMode);
  const setDataMode = useAppStore((s) => s.setDataMode);
  const selectedSiteId = useAppStore((s) => s.selectedSiteId);

  return (
    <header className="relative z-20 flex h-14 items-center justify-between border-b border-line bg-surface px-4">
      <div className="flex items-center gap-4">
        <KhazanaLogo />
        <Button
          variant={isFilterOpen ? 'primary' : 'secondary'}
          onClick={onToggleFilterPopup}
          aria-expanded={isFilterOpen}
          data-testid="filter-popup-trigger"
          icon={<SlidersHorizontal className="h-3.5 w-3.5" />}
        >
          Filters
          <span data-testid="filter-match-count" className="tabular-nums opacity-80">
            {filteredCount}/{totalCount}
          </span>
        </Button>
      </div>

      <div className="flex items-center gap-2">
        <HealthIndicator health={health} dataMode={dataMode} />
        <div className="inline-flex rounded-md border border-line bg-surface p-0.5 text-xs" role="group" aria-label="Data mode">
          <button
            type="button"
            onClick={() => setDataMode('live')}
            className={`rounded px-2.5 py-1 ${dataMode === 'live' ? 'bg-brand text-brand-fg' : 'text-ink-700 hover:bg-surface-muted'}`}
          >
            Live
          </button>
          <button
            type="button"
            onClick={() => setDataMode('offline')}
            data-testid="offline-mode-toggle"
            className={`rounded px-2.5 py-1 ${dataMode === 'offline' ? 'bg-brand text-brand-fg' : 'text-ink-700 hover:bg-surface-muted'}`}
          >
            Offline
          </button>
        </div>
        <Button
          variant="primary"
          onClick={onExportBrief}
          disabled={!selectedSiteId}
          data-testid="topbar-export-brief"
          icon={<FileText className="h-3.5 w-3.5" />}
        >
          Brief
        </Button>
        <AccountMenu />
      </div>
    </header>
  );
}
