import {
  AnalysisResultSchema,
  type AnalysisResult,
  type AnalysisType,
} from '../types/contract';

/**
 * Single isolation point for all offline demo bundle paths & export layout assumptions.
 * When the backend delivers the real offline export on 10–11 Dec, only this file needs updating.
 */
export const OFFLINE_MANIFEST = {
  baseDir: '/demo-data',
  sitesUrl: '/demo-data/sites.json',
  analysesUrl: '/demo-data/analyses.json',
  boundariesUrl: '/data/pakistan_admin1_demo.geojson',
  fallbackOverlayPath: (type: AnalysisType) => `overlays/${type}.png`,
} as const;

export type KeyedAnalysesMap = Record<string, Partial<Record<AnalysisType, AnalysisResult>>>;

export function resolveOfflineOverlayUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('/')
  ) {
    return trimmed;
  }
  const cleaned = trimmed.replace(/^\.\//, '');
  return `${OFFLINE_MANIFEST.baseDir}/${cleaned}`;
}

function normalizeOverlayUrl(result: AnalysisResult): AnalysisResult {
  if (!result.overlay) return result;
  return {
    ...result,
    overlay: {
      ...result.overlay,
      image_url: resolveOfflineOverlayUrl(result.overlay.image_url),
    },
  };
}

/**
 * Parses `public/demo-data/analyses.json` keyed by `site_id` then `analysis_type`:
 * `{ [site_id]: { [analysis_type]: AnalysisResult } }`.
 * Also gracefully accepts a flat array fallback if a future export uses an array.
 */
export function parseOfflineAnalysesManifest(raw: unknown): KeyedAnalysesMap {
  const map: KeyedAnalysesMap = {};

  if (Array.isArray(raw)) {
    for (const item of raw) {
      const parsed = AnalysisResultSchema.safeParse(item);
      if (!parsed.success || !parsed.data.site_id) continue;
      const siteId = parsed.data.site_id;
      const siteEntry = map[siteId] ?? {};
      siteEntry[parsed.data.analysis_type] = normalizeOverlayUrl(parsed.data);
      map[siteId] = siteEntry;
    }
    return map;
  }

  if (raw && typeof raw === 'object') {
    for (const [siteId, byType] of Object.entries(raw as Record<string, unknown>)) {
      if (!byType || typeof byType !== 'object') continue;
      const siteEntry: Partial<Record<AnalysisType, AnalysisResult>> = {};
      for (const [, candidate] of Object.entries(byType as Record<string, unknown>)) {
        const parsed = AnalysisResultSchema.safeParse(candidate);
        if (parsed.success) {
          siteEntry[parsed.data.analysis_type] = normalizeOverlayUrl(parsed.data);
        }
      }
      if (Object.keys(siteEntry).length > 0) {
        map[siteId] = siteEntry;
      }
    }
  }

  return map;
}
