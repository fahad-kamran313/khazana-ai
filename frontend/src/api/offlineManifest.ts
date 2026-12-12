import { AnalysisResultSchema, type AnalysisResult, type AnalysisType } from '../types/contract';

/**
 * Paths of the offline demo bundle written by backend/demo_export.py into
 * frontend/public/demo-data (served by Vite at /demo-data).
 */
export const OFFLINE_MANIFEST = {
  baseDir: '/demo-data',
  sitesUrl: '/demo-data/sites.json',
  analysesUrl: '/demo-data/analyses.json',
  localitiesUrl: '/demo-data/localities.json',
  boundariesUrl: '/data/pakistan_admin1_demo.geojson',
  outsideMaskUrl: '/data/pakistan_outside_mask.geojson',
} as const;

export type KeyedAnalysesMap = Record<string, Partial<Record<AnalysisType, AnalysisResult>>>;

export function resolveOfflineOverlayUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('/')) {
    return trimmed;
  }
  return `${OFFLINE_MANIFEST.baseDir}/${trimmed.replace(/^\.\//, '')}`;
}

function normalizeOverlayUrl(result: AnalysisResult): AnalysisResult {
  if (!result.overlay) return result;
  return {
    ...result,
    overlay: { ...result.overlay, image_url: resolveOfflineOverlayUrl(result.overlay.image_url) },
  };
}

/**
 * Parses analyses.json keyed by site_id then analysis_type. A flat array is also accepted.
 */
export function parseOfflineAnalysesManifest(raw: unknown): KeyedAnalysesMap {
  const map: KeyedAnalysesMap = {};

  if (Array.isArray(raw)) {
    for (const item of raw) {
      const parsed = AnalysisResultSchema.safeParse(item);
      if (!parsed.success || !parsed.data.site_id) continue;
      const entry = map[parsed.data.site_id] ?? {};
      entry[parsed.data.analysis_type] = normalizeOverlayUrl(parsed.data);
      map[parsed.data.site_id] = entry;
    }
    return map;
  }

  if (raw && typeof raw === 'object') {
    for (const [siteId, byType] of Object.entries(raw as Record<string, unknown>)) {
      if (!byType || typeof byType !== 'object') continue;
      const entry: Partial<Record<AnalysisType, AnalysisResult>> = {};
      for (const candidate of Object.values(byType as Record<string, unknown>)) {
        const parsed = AnalysisResultSchema.safeParse(candidate);
        if (parsed.success) entry[parsed.data.analysis_type] = normalizeOverlayUrl(parsed.data);
      }
      if (Object.keys(entry).length > 0) map[siteId] = entry;
    }
  }
  return map;
}
