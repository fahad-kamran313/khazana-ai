import type { HealthStatus } from '../../api/dataSource';
import type { DataMode } from '../../config/env';

interface HealthIndicatorProps {
  health: HealthStatus | undefined;
  dataMode: DataMode;
}

export function HealthIndicator({ health, dataMode }: HealthIndicatorProps) {
  const isLiveOnline = dataMode === 'live' && health?.online === true;

  return (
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
  );
}
