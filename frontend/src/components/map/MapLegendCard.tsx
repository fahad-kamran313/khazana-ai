import { ALLOWED_COMMODITY_GROUPS, SCREENING_DISCLAIMER, type AnalysisResult } from '../../types/contract';
import { COMMODITY_GROUP_STYLES } from '../../lib/commodityStyles';
import { ANALYSIS_TYPE_META } from '../../lib/formatters';

interface MapLegendCardProps {
  activeOverlay: AnalysisResult | null;
  overlayVisible: boolean;
}

export function MapLegendCard({ activeOverlay, overlayVisible }: MapLegendCardProps) {
  if (activeOverlay && overlayVisible && activeOverlay.overlay) {
    const meta = ANALYSIS_TYPE_META[activeOverlay.analysis_type];
    const legend = activeOverlay.overlay.legend;

    return (
      <div
        data-testid="map-overlay-legend"
        className="w-72 rounded-lg border border-slate-700/80 bg-[#0b1120]/92 p-3 shadow-xl backdrop-blur-md"
      >
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-100">
            {legend?.label ?? meta.label}
          </span>
          <span className="font-mono text-[10px] text-slate-400 tabular-nums">
            {activeOverlay.radius_km} km
          </span>
        </div>

        <div className="mb-1 flex items-center gap-2">
          <span className="font-mono text-[10px] text-slate-300 tabular-nums">
            {legend ? legend.min : 'Low'}
          </span>
          <div
            className="h-2.5 flex-1 rounded-sm border border-slate-700/60"
            style={{ background: meta.gradientCss }}
          />
          <span className="font-mono text-[10px] text-slate-300 tabular-nums">
            {legend ? legend.max : 'High'}
          </span>
        </div>

        <div className="mb-2 flex items-center justify-between text-[10px] text-slate-400">
          <span>{meta.lowLabel}</span>
          <span>{meta.highLabel}</span>
        </div>

        <div className="border-t border-slate-800 pt-1.5 text-[10px] font-medium text-amber-300/95">
          {SCREENING_DISCLAIMER}
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="map-pin-legend"
      className="rounded-lg border border-slate-700/80 bg-[#0b1120]/90 px-3 py-2.5 shadow-lg backdrop-blur-md"
    >
      <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
        Commodity Groups
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1">
        {ALLOWED_COMMODITY_GROUPS.map((group) => {
          const style = COMMODITY_GROUP_STYLES[group];
          return (
            <div key={group} className="flex items-center gap-1.5 text-[11px] text-slate-200">
              <span
                className="h-2.5 w-2.5 rounded-full border border-slate-900"
                style={{ backgroundColor: style.color }}
              />
              <span>{style.label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
