import type { AnalysisResult, AnalysisType, OverlayBounds, OverlayLegend, RadiusKm } from '../types/contract';
import { circleRing } from './coordinates';

export interface MapOverlay {
  key: string;
  type: AnalysisType;
  siteId: string | null;
  imageUrl: string;
  bounds: OverlayBounds;
  legend: OverlayLegend | null;
}

export interface AnalysisTarget {
  siteId: string | null;
  localityId: string | null;
  lat: number;
  lon: number;
}

/** A site (or locality of a site) is one drawing target; a custom point is the target "point". */
function targetKey(a: AnalysisResult): string {
  return a.site_id ? `${a.site_id}:${a.locality_id ?? ''}` : 'point';
}

/**
 * One analysis per target and type. The 10 km result is the default on every site; the
 * analysis the user just ran or opened (any radius) replaces it on its own target.
 */
export function pickAnalyses(
  analyses: AnalysisResult[],
  active: AnalysisResult | null,
  siteIds: ReadonlySet<string>,
  includePoint: boolean,
): AnalysisResult[] {
  const chosen = new Map<string, AnalysisResult>();
  for (const a of analyses) {
    if (!a.site_id || !siteIds.has(a.site_id)) continue;
    const key = `${targetKey(a)}|${a.analysis_type}`;
    const current = chosen.get(key);
    if (!current || (current.radius_km !== 10 && a.radius_km === 10)) chosen.set(key, a);
  }
  if (active && (active.site_id ? siteIds.has(active.site_id) : includePoint)) {
    chosen.set(`${targetKey(active)}|${active.analysis_type}`, active);
  }
  return Array.from(chosen.values());
}

/** Images to draw, bottom to top in the order of `visibleLayers`. */
export function buildMapOverlays(picked: AnalysisResult[], visibleLayers: AnalysisType[]): MapOverlay[] {
  return visibleLayers.flatMap((type) =>
    picked
      .filter((a) => a.analysis_type === type && a.overlay)
      .map((a) => ({
        key: `${type}:${a.analysis_id}`,
        type,
        siteId: a.site_id,
        imageUrl: a.overlay!.image_url,
        bounds: a.overlay!.bounds,
        legend: a.overlay!.legend,
      })),
  );
}

/**
 * Outlines of the analysed areas, plus a dashed preview for the selected target when the
 * chosen radius has not been analysed yet. These are analysis areas, not lease boundaries.
 */
export function buildBoundaries(
  picked: AnalysisResult[],
  visibleLayers: AnalysisType[],
  selected: AnalysisTarget | null,
  radiusKm: RadiusKm,
): GeoJSON.FeatureCollection<GeoJSON.Polygon> {
  const features = new Map<string, GeoJSON.Feature<GeoJSON.Polygon>>();
  const add = (target: string, siteId: string | null, at: { lat: number; lon: number }, radius: number, isSelected: boolean, preview: boolean) => {
    const key = `${target}|${radius}`;
    if (features.has(key)) return;
    features.set(key, {
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [circleRing(at, radius)] },
      properties: { site_id: siteId, selected: isSelected, preview, label: `${radius} km ${preview ? 'preview' : 'analysis area'}` },
    });
  };

  const selectedKey = selected ? (selected.siteId ? `${selected.siteId}:${selected.localityId ?? ''}` : 'point') : null;
  const shown = visibleLayers.length > 0 ? picked.filter((a) => visibleLayers.includes(a.analysis_type)) : picked;
  for (const a of shown) {
    const key = targetKey(a);
    add(key, a.site_id, a, a.radius_km, key === selectedKey, false);
  }
  if (selected && selectedKey) add(selectedKey, selected.siteId, selected, radiusKm, true, true);
  return { type: 'FeatureCollection', features: Array.from(features.values()) };
}
