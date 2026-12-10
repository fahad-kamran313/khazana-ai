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
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-medium backdrop-blur-md ${
        isLiveOnline
          ? 'border-[#48A85A]/45 bg-[#3E9B56]/20 text-emerald-200'
          : 'border-amber-400/35 bg-amber-500/15 text-amber-200'
      }`}
    >
      <span
        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
          isLiveOnline
            ? 'bg-[#5DC075] shadow-[0_0_8px_#5DC075]'
            : 'bg-amber-400 shadow-[0_0_6px_#fbbf24]'
        }`}
      />
      <span className="truncate">
        {health?.message ?? (dataMode === 'offline' ? 'Offline Demo Mode' : 'Checking...')}
      </span>
    </span>
  );
}
