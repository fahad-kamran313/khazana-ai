import { Loader2 } from 'lucide-react';
import {
  ALLOWED_ANALYSIS_TYPES,
  ALLOWED_RADII_KM,
  ApiError,
  hasSiteCoordinates,
  type AnalysisResult,
  type AnalysisType,
  type Locality,
  type RadiusKm,
  type Site,
} from '../../types/contract';
import { ANALYSIS_TYPE_META, formatMetricKey, formatMetricValue } from '../../lib/formatters';
import { formatCoordinates } from '../../lib/coordinates';
import { useAppStore, type MapPoint } from '../../store/useAppStore';
import { Button } from '../../components/ui/Button';
import { ColorRamp } from '../../components/ui/ColorRamp';
import { ErrorBanner } from '../../components/ui/ErrorBanner';
import { ScreeningDisclaimer } from '../../components/ui/ScreeningDisclaimer';

interface AnalysisTabProps {
  site: Site | null;
  unmappedPoint: MapPoint | null;
  localities?: Locality[];
  cachedAnalyses: AnalysisResult[];
  activeResult: AnalysisResult | null;
  isLoadingCached: boolean;
  isRunning: boolean;
  error: unknown;
  onRunAnalysis: (type: AnalysisType, radiusKm: RadiusKm) => void;
}

export function AnalysisTab({
  site,
  unmappedPoint,
  localities = [],
  cachedAnalyses,
  activeResult,
  isLoadingCached,
  isRunning,
  error,
  onRunAnalysis,
}: AnalysisTabProps) {
  const dataMode = useAppStore((s) => s.dataMode);
  const activeAnalysisType = useAppStore((s) => s.activeAnalysisType);
  const radiusKm = useAppStore((s) => s.radiusKm);
  const selectedLocalityId = useAppStore((s) => s.selectedLocalityId);
  const setActiveAnalysisType = useAppStore((s) => s.setActiveAnalysisType);
  const setRadiusKm = useAppStore((s) => s.setRadiusKm);
  const setSelectedLocality = useAppStore((s) => s.setSelectedLocality);
  const setActiveOverlay = useAppStore((s) => s.setActiveOverlay);

  const meta = ANALYSIS_TYPE_META[activeAnalysisType];
  const mappedLocalities = localities.filter(hasSiteCoordinates);
  const selectedLocality = mappedLocalities.find((l) => l.id === selectedLocalityId) ?? null;
  const siteHasCoords = site ? hasSiteCoordinates(site) : false;

  // Target: the site itself, one of its localities, or a custom point.
  const targetHasCoords = site ? (selectedLocality ? true : siteHasCoords) : Boolean(unmappedPoint);
  // Offline only serves pre-computed results; live can compute anything with coordinates.
  const canRun = dataMode === 'offline'
    ? (site ? site.analyses_available : false)
    : targetHasCoords;

  const matchesTarget = (a: AnalysisResult) =>
    site ? (a.locality_id ?? null) === (selectedLocality?.id ?? null) : true;
  const targetAnalyses = cachedAnalyses.filter(matchesTarget);

  const displayedResult =
    activeResult && activeResult.analysis_type === activeAnalysisType && matchesTarget(activeResult)
      ? activeResult
      : targetAnalyses.find((a) => a.analysis_type === activeAnalysisType) ?? null;

  const errorObj = error instanceof ApiError ? error : null;

  const handleSelectType = (type: AnalysisType) => {
    setActiveAnalysisType(type);
    const cached = targetAnalyses.find((a) => a.analysis_type === type);
    if (cached) setActiveOverlay(cached);
  };

  const showTargetPicker = Boolean(site) && (mappedLocalities.length > 0 || !siteHasCoords);

  return (
    <div className="space-y-4 p-4 text-xs text-ink-700">
      <ScreeningDisclaimer />

      {unmappedPoint && !site ? (
        <div className="rounded-md border border-line bg-surface-muted px-3 py-2">
          <p className="label">Custom point</p>
          <p className="mt-0.5 font-mono text-sm tabular-nums text-ink-900">{formatCoordinates(unmappedPoint.lat, unmappedPoint.lon, 4)}</p>
          <p className="mt-1 text-[11px] text-ink-500">
            Spectral indices are most reliable on dry, bare rock. In vegetated or snow-covered terrain read NDVI and terrain first.
          </p>
        </div>
      ) : null}

      {showTargetPicker ? (
        <section>
          <p className="label mb-1">Target</p>
          <select
            value={selectedLocality?.id ?? ''}
            onChange={(e) => setSelectedLocality(e.target.value || null)}
            className="input"
            aria-label="Analysis target"
            data-testid="analysis-target"
          >
            <option value="" disabled={!siteHasCoords}>
              {siteHasCoords ? `${site?.name} (site centre)` : `${site?.name} (no site coordinates)`}
            </option>
            {mappedLocalities.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {loc.name} ({loc.id})
              </option>
            ))}
          </select>
          {!siteHasCoords && !selectedLocality ? (
            <p className="mt-1 text-[11px] text-ink-500">
              {mappedLocalities.length > 0
                ? 'This site has no confirmed coordinates. Choose a locality to analyse.'
                : 'This site has no confirmed coordinates and no mapped localities yet.'}
            </p>
          ) : null}
        </section>
      ) : null}

      <section>
        <p className="label mb-1">Analysis</p>
        <div className="space-y-1">
          {ALLOWED_ANALYSIS_TYPES.map((type) => {
            const itemMeta = ANALYSIS_TYPE_META[type];
            const isSelected = activeAnalysisType === type;
            const hasCached = targetAnalyses.some((a) => a.analysis_type === type);
            return (
              <button
                key={type}
                type="button"
                onClick={() => handleSelectType(type)}
                className={`flex w-full items-center justify-between rounded-md border px-3 py-2 text-left ${isSelected ? 'border-brand bg-brand-soft text-ink-900' : 'border-line text-ink-700 hover:bg-surface-muted'}`}
              >
                <span>{itemMeta.label}</span>
                {hasCached ? <span className="text-[10px] font-medium text-brand">Cached</span> : null}
              </button>
            );
          })}
        </div>
      </section>

      {site && !canRun && dataMode === 'offline' ? (
        <div data-testid="analysis-unavailable-notice" className="rounded-md border border-line bg-surface-muted px-3 py-2">
          <p className="font-medium text-ink-900">Satellite analysis not available for this site.</p>
          <p className="mt-0.5 text-[11px] text-ink-500">No pre-computed results are in the offline bundle. Switch to live mode to compute new analyses.</p>
        </div>
      ) : canRun ? (
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="label">Radius</span>
            <div className="inline-flex rounded-md border border-line p-0.5">
              {ALLOWED_RADII_KM.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRadiusKm(r)}
                  disabled={dataMode === 'offline' && r !== 10}
                  title={dataMode === 'offline' && r !== 10 ? 'Needs the live backend' : undefined}
                  data-testid={`radius-${r}`}
                  className={`rounded px-2.5 py-1 tabular-nums disabled:cursor-not-allowed disabled:opacity-40 ${radiusKm === r ? 'bg-brand text-brand-fg' : 'text-ink-700 hover:bg-surface-muted'}`}
                >
                  {r} km
                </button>
              ))}
            </div>
          </div>
          {radiusKm !== 10 ? (
            <p className="text-[11px] text-ink-500">10 km results are pre-computed. {radiusKm} km runs live and can take up to a minute.</p>
          ) : null}
          <Button
            variant="primary"
            disabled={isRunning}
            onClick={() => onRunAnalysis(activeAnalysisType, radiusKm)}
            data-testid="run-analysis-button"
            className="w-full py-2"
            icon={isRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
          >
            {isRunning ? `Running ${meta.shortLabel}...` : `Run ${meta.shortLabel} (${radiusKm} km)`}
          </Button>
        </section>
      ) : null}

      {error ? (
        <ErrorBanner
          code={errorObj?.code ?? 'ANALYSIS_FAILED'}
          message={errorObj?.message ?? 'The analysis could not be completed. Please retry.'}
          onRetry={canRun ? () => onRunAnalysis(activeAnalysisType, radiusKm) : undefined}
        />
      ) : null}

      {isLoadingCached && !displayedResult ? (
        <p className="flex items-center gap-2 text-ink-500">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading cached analyses...
        </p>
      ) : displayedResult ? (
        <section data-testid="analysis-results-card" className="space-y-3 rounded-md border border-line p-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-ink-900">{meta.label}</h4>
            <span className="tabular-nums text-[11px] text-ink-500">
              {displayedResult.radius_km} km · {displayedResult.cached ? 'cached' : 'live'}
            </span>
          </div>
          {displayedResult.locality_id ? (
            <p className="text-[11px] text-ink-500">
              Computed at locality {displayedResult.locality_id} ({formatCoordinates(displayedResult.lat, displayedResult.lon, 3)}).
            </p>
          ) : null}

          <div className="grid grid-cols-2 gap-2">
            {Object.entries(displayedResult.numbers).map(([key, val]) => (
              <div key={key} className="rounded-md border border-line bg-surface-muted px-3 py-2">
                <p className="text-[11px] text-ink-500">{formatMetricKey(key)}</p>
                <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-ink-900">{formatMetricValue(key, val)}</p>
              </div>
            ))}
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] text-ink-700">
              <span>{displayedResult.overlay?.legend?.label ?? meta.label}</span>
              {displayedResult.overlay?.legend ? (
                <span className="font-mono tabular-nums text-ink-500">
                  {displayedResult.overlay.legend.min} to {displayedResult.overlay.legend.max}
                </span>
              ) : null}
            </div>
            <ColorRamp palette={meta.palette} />
            <div className="flex justify-between text-[10px] text-ink-500">
              <span>{meta.lowLabel}</span>
              <span>{meta.highLabel}</span>
            </div>
            {!displayedResult.overlay ? <p className="text-[11px] italic text-ink-500">No overlay image for this run; numbers and reading are shown.</p> : null}
          </div>

          {displayedResult.explanation ? (
            <div>
              <p className="label mb-1">Reading and limits</p>
              <p className="leading-relaxed text-ink-900">{displayedResult.explanation}</p>
            </div>
          ) : null}
        </section>
      ) : (
        <p className="text-[11px] text-ink-500">{meta.description}</p>
      )}
    </div>
  );
}
