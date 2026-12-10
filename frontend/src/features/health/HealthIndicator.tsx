import type { HealthStatus } from '../../api/dataSource';
import type { DataMode } from '../../config/env';

interface HealthIndicatorProps {
  health: HealthStatus | undefined;
  dataMode: DataMode;
}

export function HealthIndicator({ health, dataMode }: HealthIndicatorProps) {
  const isLiveOnline = dataMode === 'live' && health?.online === true;

  return (
    <span
      data-testid="health-indicator"
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
        isLiveOnline
          ? 'border-teal-200 bg-teal-50 text-teal-800'
          : 'border-amber-200 bg-amber-50 text-amber-800'
      }`}
    >
      <span
        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
          isLiveOnline ? 'bg-teal-600' : 'bg-amber-500'
        }`}
      />
      <span className="truncate">
        {health?.message ?? (dataMode === 'offline' ? 'Offline Demo Mode' : 'Checking...')}
      </span>
    </span>
  );
}
