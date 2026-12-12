import { ChevronDown, ChevronUp } from 'lucide-react';
import { ALLOWED_ANALYSIS_TYPES, ALLOWED_COMMODITY_GROUPS } from '../../types/contract';
import { ColorRamp } from '../../components/ui/ColorRamp';
import { COMMODITY_GROUP_STYLES } from '../../lib/commodityStyles';
import { ANALYSIS_TYPE_META } from '../../lib/formatters';
import type { MapOverlay } from '../../lib/mapOverlays';
import { useAppStore } from '../../store/useAppStore';

interface MapLayersPanelProps {
  overlays: MapOverlay[];
  selectedSiteId: string | null;
  isOpen: boolean;
  onToggleOpen: () => void;
}

const MAP_FEATURES = [
  { key: 'showBoundaries', label: 'Analysis boundaries' },
  { key: 'showProvinces', label: 'Province borders' },
  { key: 'showLabels', label: 'Names' },
] as const;

export function MapLayersPanel({ overlays, selectedSiteId, isOpen, onToggleOpen }: MapLayersPanelProps) {
  const visibleLayers = useAppStore((s) => s.visibleLayers);
  const layerOpacity = useAppStore((s) => s.layerOpacity);
  const toggleLayer = useAppStore((s) => s.toggleLayer);
  const setLayerOpacity = useAppStore((s) => s.setLayerOpacity);
  const toggleMapFeature = useAppStore((s) => s.toggleMapFeature);
  const features = {
    showBoundaries: useAppStore((s) => s.showBoundaries),
    showProvinces: useAppStore((s) => s.showProvinces),
    showLabels: useAppStore((s) => s.showLabels),
  };

  /** Ranges are fixed per layer except terrain, whose range is set per site. */
  const rangeFor = (type: MapOverlay['type']): string => {
    const ofType = overlays.filter((o) => o.type === type && o.legend);
    const own = ofType.find((o) => o.siteId === selectedSiteId)?.legend;
    const ranges = new Set(ofType.map((o) => `${o.legend!.min} to ${o.legend!.max}`));
    if (own) return `${own.min} to ${own.max}${type === 'terrain' ? ' m' : ''}`;
    if (ranges.size === 1) return Array.from(ranges)[0]!;
    return ranges.size > 1 ? 'Range set per site' : 'No image available';
  };

  return (
    <section aria-label="Map layers" data-testid="map-layers-panel" className="panel flex max-h-full w-64 flex-col overflow-hidden text-xs">
      <button type="button" onClick={onToggleOpen} aria-expanded={isOpen} className="flex shrink-0 items-center justify-between px-3 py-2 text-left hover:bg-surface-muted">
        <span className="text-sm font-semibold text-ink-900">Layers</span>
        <span className="flex items-center gap-2 text-ink-500">
          {visibleLayers.length} on
          {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
        </span>
      </button>

      {isOpen ? (
        <div className="min-h-0 overflow-y-auto border-t border-line px-3 py-2">
          <ul className="space-y-1">
            {ALLOWED_ANALYSIS_TYPES.map((type) => {
              const meta = ANALYSIS_TYPE_META[type];
              const on = visibleLayers.includes(type);
              const opacity = Math.round(layerOpacity[type] * 100);
              return (
                <li key={type}>
                  <label className="flex cursor-pointer items-center gap-2 py-1 text-ink-900">
                    <input type="checkbox" className="checkbox" checked={on} onChange={() => toggleLayer(type)} data-testid={`layer-${type}`} />
                    {meta.shortLabel}
                  </label>
                  {on ? (
                    <div className="mb-2 ml-[23px] space-y-1">
                      <ColorRamp palette={meta.palette} />
                      <p className="flex justify-between text-[11px] tabular-nums text-ink-500">
                        <span>{rangeFor(type)}</span>
                        <span>{opacity}%</span>
                      </p>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={opacity}
                        onChange={(e) => setLayerOpacity(type, Number(e.target.value) / 100)}
                        aria-label={`${meta.shortLabel} opacity`}
                        className="range w-full"
                      />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {visibleLayers.length > 1 ? <p className="pb-1 text-[11px] text-ink-500">The layer switched on last is on top.</p> : null}

          <ul className="mt-1 border-t border-line pt-2">
            {MAP_FEATURES.map(({ key, label }) => (
              <li key={key}>
                <label className="flex cursor-pointer items-center gap-2 py-1 text-ink-900">
                  <input type="checkbox" className="checkbox" checked={features[key]} onChange={() => toggleMapFeature(key)} data-testid={`map-${key}`} />
                  {label}
                </label>
              </li>
            ))}
          </ul>

          <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 border-t border-line pt-2 text-[11px] text-ink-700">
            {ALLOWED_COMMODITY_GROUPS.map((group) => (
              <li key={group} className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: COMMODITY_GROUP_STYLES[group].color }} />
                {COMMODITY_GROUP_STYLES[group].label}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
