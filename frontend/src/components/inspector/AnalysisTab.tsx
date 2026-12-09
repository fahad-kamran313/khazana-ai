import { AlertTriangle, Layers, Loader2, Play } from 'lucide-react';
import {
  ALLOWED_ANALYSIS_TYPES,
  ALLOWED_RADII_KM,
  type AnalysisResult,
  type AnalysisType,
  type RadiusKm,
  type Site,
} from '../../types/contract';
import {
  ANALYSIS_TYPE_META,
  formatMetricKey,
  formatMetricValue,
} from '../../lib/formatters';
import { formatCoordinates } from '../../lib/coordinates';
import { ApiClientError } from '../../services/apiClient';
import { useAppStore, type UnmappedPoint } from '../../store/useAppStore';
import { ErrorBanner } from '../common/ErrorBanner';
import { ScreeningDisclaimer } from '../common/ScreeningDisclaimer';

interface AnalysisTabProps {
  site: Site | null;
  unmappedPoint: UnmappedPoint | null;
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
  cachedAnalyses,
  activeResult,
  isLoadingCached,
  isRunning,
  error,
  onRunAnalysis,
}: AnalysisTabProps) {
  const activeAnalysisType = useAppStore((s) => s.activeAnalysisType);
  const radiusKm = useAppStore((s) => s.radiusKm);
  const setActiveAnalysisType = useAppStore((s) => s.setActiveAnalysisType);
  const setRadiusKm = useAppStore((s) => s.setRadiusKm);
  const setActiveOverlay = useAppStore((s) => s.setActiveOverlay);

  const meta = ANALYSIS_TYPE_META[activeAnalysisType];

  // Contract v4 rule: Run-analysis button gated strictly by analyses_available, NEVER tier.
  const canRunForSite = site !== null && site.analyses_available === true;
  const canRunForPoint = site === null && unmappedPoint !== null;
  const canRun = canRunForSite || canRunForPoint;

  const displayedResult =
    activeResult && activeResult.analysis_type === activeAnalysisType
      ? activeResult
      : cachedAnalyses.find((a) => a.analysis_type === activeAnalysisType) ?? null;

  const errorObj = error instanceof ApiClientError ? error : null;

  const handleSelectType = (type: AnalysisType) => {
    setActiveAnalysisType(type);
    const cached = cachedAnalyses.find((a) => a.analysis_type === type);
    if (cached) {
      setActiveOverlay(cached);
    }
  };

  return (
    <div className="space-y-3.5 p-4 text-xs text-slate-200">
      {/* Permanent screening disclaimer */}
      <ScreeningDisclaimer />

      {/* Unmapped point context & non-arid reliability warning */}
      {canRunForPoint && unmappedPoint ? (
        <div className="space-y-2 rounded-lg border border-sky-500/35 bg-sky-500/10 p-3">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-sky-200">Unmapped Point Screening</span>
            <span className="font-mono text-[11px] text-sky-300 tabular-nums">
              {formatCoordinates(unmappedPoint.lat, unmappedPoint.lon)}
            </span>
          </div>
          <div className="flex items-start gap-2 text-[11px] text-amber-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span>
              Spectral alteration indices are most reliable on arid, bare rock (e.g. Chagai). In
              vegetated, cultivated, or snow-covered terrain, interpret with NDVI and terrain first.
            </span>
          </div>
        </div>
      ) : null}

      {/* 5-Type Analysis Switcher */}
      <section className="space-y-1.5">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Satellite Analysis Type
        </h3>
        <div className="grid grid-cols-1 gap-1.5">
          {ALLOWED_ANALYSIS_TYPES.map((type) => {
            const itemMeta = ANALYSIS_TYPE_META[type];
            const isSelected = activeAnalysisType === type;
            const hasCached = cachedAnalyses.some((a) => a.analysis_type === type);
            return (
              <button
                key={type}
                type="button"
                onClick={() => handleSelectType(type)}
                className={`flex items-center justify-between rounded-md border px-2.5 py-2 text-left transition-colors ${
                  isSelected
                    ? 'border-sky-500/50 bg-sky-500/15 text-sky-100'
                    : 'border-slate-800 bg-[#0f172a]/70 text-slate-300 hover:border-slate-700 hover:bg-slate-800/60'
                }`}
              >
                <span className="font-medium">{itemMeta.label}</span>
                {hasCached ? (
                  <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                    Cached
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </section>

      {/* Radius selector (5, 10 default, 25) + Run action */}
      {site && !site.analyses_available ? (
        <div
          data-testid="analysis-unavailable-notice"
          className="rounded-lg border border-slate-700 bg-slate-900/90 p-3 text-slate-300"
        >
          <p className="font-semibold text-slate-100">
            Satellite analysis not available for this site.
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            Pre-run satellite screening is not enabled for this record yet. Verified site details
            and AI geologist chat remain available.
          </p>
        </div>
      ) : canRun ? (
        <section className="space-y-2.5 rounded-lg border border-slate-800 bg-[#0f172a]/80 p-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Analysis Radius
            </span>
            <div className="inline-flex rounded-md border border-slate-700 bg-slate-900 p-0.5">
              {ALLOWED_RADII_KM.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRadiusKm(r)}
                  data-testid={`radius-${r}`}
                  className={`rounded px-2 py-1 font-mono text-[11px] tabular-nums transition-colors ${
                    radiusKm === r
                      ? 'bg-emerald-500/20 font-semibold text-emerald-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {r} km
                </button>
              ))}
            </div>
          </div>

          {radiusKm !== 10 ? (
            <p className="text-[10px] text-amber-300/90">
              10 km is pre-cached for instant load; {radiusKm} km runs live on first request and
              may take several seconds.
            </p>
          ) : null}

          <button
            type="button"
            disabled={isRunning}
            onClick={() => onRunAnalysis(activeAnalysisType, radiusKm)}
            data-testid="run-analysis-button"
            className="flex w-full items-center justify-center gap-2 rounded-md bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isRunning ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Running {meta.label}...
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" />
                Run {meta.label} ({radiusKm} km)
              </>
            )}
          </button>
        </section>
      ) : null}

      {/* Error banner (keeps map pins & details untouched) */}
      {error ? (
        <ErrorBanner
          code={errorObj?.code ?? 'ANALYSIS_FAILED'}
          message={
            errorObj?.message ?? 'Satellite analysis could not be completed. Please retry.'
          }
          onRetry={canRun ? () => onRunAnalysis(activeAnalysisType, radiusKm) : undefined}
        />
      ) : null}

      {/* Results Card */}
      {isLoadingCached && !displayedResult ? (
        <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-[#0f172a]/70 p-3 text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
          Loading cached satellite analyses...
        </div>
      ) : displayedResult ? (
        <section
          data-testid="analysis-results-card"
          className="space-y-3 rounded-lg border border-slate-800 bg-[#0f172a]/90 p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5 text-sky-400" />
              <h4 className="font-semibold text-slate-100">{meta.label}</h4>
            </div>
            <span className="font-mono text-[10px] text-slate-400 tabular-nums">
              {displayedResult.radius_km} km · {displayedResult.cached ? 'Cached' : 'Live'}
            </span>
          </div>

          {/* Numeric metrics (tabular aligned) */}
          <div className="grid grid-cols-2 gap-2">
            {Object.entries(displayedResult.numbers).map(([key, val]) => (
              <div
                key={key}
                className="rounded-md border border-slate-800 bg-[#0b1120] px-2.5 py-2"
              >
                <div className="text-[10px] text-slate-400">{formatMetricKey(key)}</div>
                <div className="mt-0.5 font-mono text-sm font-semibold text-slate-100 tabular-nums">
                  {formatMetricValue(key, val)}
                </div>
              </div>
            ))}
          </div>

          {/* Colour-ramp legend */}
          <div className="space-y-1 rounded-md border border-slate-800/80 bg-[#0b1120] p-2.5">
            <div className="flex items-center justify-between text-[10px] text-slate-300">
              <span>{displayedResult.overlay?.legend?.label ?? meta.label}</span>
              {displayedResult.overlay?.legend ? (
                <span className="font-mono text-slate-400 tabular-nums">
                  {displayedResult.overlay.legend.min} – {displayedResult.overlay.legend.max}
                </span>
              ) : null}
            </div>
            <div
              className="h-2 w-full rounded-sm"
              style={{ background: meta.gradientCss }}
            />
            <div className="flex justify-between text-[10px] text-slate-400">
              <span>{meta.lowLabel}</span>
              <span>{meta.highLabel}</span>
            </div>
            {!displayedResult.overlay ? (
              <p className="pt-1 text-[10px] italic text-slate-400">
                Overlay image unavailable for this run; showing numeric metrics and explanation.
              </p>
            ) : null}
          </div>

          {/* Plain-language geological explanation */}
          {displayedResult.explanation ? (
            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Geological Reading &amp; Limits
              </div>
              <p className="leading-relaxed text-slate-200">{displayedResult.explanation}</p>
            </div>
          ) : null}
        </section>
      ) : (
        <p className="text-[11px] text-slate-400">{meta.description}</p>
      )}
    </div>
  );
}
