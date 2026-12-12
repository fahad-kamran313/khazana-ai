import type { HealthStatus } from '../../api/dataSource';
import type { DataMode } from '../../config/env';

interface HealthIndicatorProps {
  health: HealthStatus | undefined;
  dataMode: DataMode;
}

const CHECK_LABELS: Record<string, string> = {
  database: 'Database',
  earth_engine: 'Earth Engine',
  llm: 'AI model',
  overlay_storage: 'Overlay storage',
};

export function HealthIndicator({ health, dataMode }: HealthIndicatorProps) {
  const isLiveOnline = dataMode === 'live' && health?.online === true;
  const message = health?.message ?? (dataMode === 'offline' ? 'Offline demo data' : 'Checking...');
  const details = Object.entries(health?.checks ?? {})
    .map(([key, value]) => `${CHECK_LABELS[key] ?? key}: ${value.replace('_', ' ')}`)
    .join('\n');

  return (
    <div
      data-testid="health-indicator"
      title={details || undefined}
      className="inline-flex items-center gap-2 rounded-md border border-line bg-surface px-2.5 py-1 text-xs text-ink-700"
    >
      <span className={`h-2 w-2 rounded-full ${isLiveOnline ? 'bg-brand' : 'bg-warn-text'}`} />
      <span>{message}</span>
    </div>
  );
}
