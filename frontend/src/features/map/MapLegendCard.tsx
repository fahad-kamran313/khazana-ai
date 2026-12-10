import {
  ALLOWED_COMMODITY_GROUPS,
  SCREENING_DISCLAIMER,
  type AnalysisResult,
} from '../../types/contract';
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
        className="w-72 rounded-xl border border-stone-200/90 bg-white/95 p-3 text-stone-800 shadow-[0_8px_24px_rgba(15,23,42,0.12)] backdrop-blur-md"
      >
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-stone-900">
            {legend?.label ?? meta.label}
          </span>
          <span className="rounded-full bg-stone-100 px-2 py-0.5 font-mono text-[10px] font-medium text-stone-600 tabular-nums">
            {activeOverlay.radius_km} km
          </span>
        </div>

        <div className="mb-1 flex items-center gap-2">
          <span className="font-mono text-[10px] font-medium text-stone-600 tabular-nums">
            {legend ? legend.min : 'Low'}
          </span>
          <div
            className="h-2.5 flex-1 rounded-full border border-stone-200"
            style={{ background: meta.gradientCss }}
          />
          <span className="font-mono text-[10px] font-medium text-stone-600 tabular-nums">
            {legend ? legend.max : 'High'}
          </span>
        </div>

        <div className="mb-2 flex items-center justify-between text-[10px] text-stone-500">
          <span>{meta.lowLabel}</span>
          <span>{meta.highLabel}</span>
        </div>

        <div className="border-t border-stone-100 pt-1.5 text-[10px] font-medium text-amber-800">
          {SCREENING_DISCLAIMER}
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="map-pin-legend"
      className="rounded-xl border border-stone-200/90 bg-white/95 px-3.5 py-2.5 text-stone-800 shadow-[0_8px_24px_rgba(15,23,42,0.12)] backdrop-blur-md"
    >
      <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-stone-400">
        Commodity Groups
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1">
        {ALLOWED_COMMODITY_GROUPS.map((group) => {
          const style = COMMODITY_GROUP_STYLES[group];
          return (
            <div key={group} className="flex items-center gap-1.5 text-[11px] font-medium text-stone-700">
              <span
                className="h-2.5 w-2.5 rounded-full ring-1 ring-black/10"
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
