import {
  AnalysisResultSchema,
  ChatResponseSchema,
  HealthResponseSchema,
  SiteSchema,
  parseAnalysesSafely,
  parseSitesSafely,
  type AnalysisRequest,
  type AnalysisResult,
  type ChatRequest,
  type ChatResponse,
  type Site,
} from '../types/contract';
import { ApiClientError, apiFetchJson } from './apiClient';
import { ANALYSIS_TYPE_META, formatCommodity, formatMetricValue } from '../lib/formatters';

export type DataMode = 'live' | 'offline';

export interface SitesFetchResult {
  sites: Site[];
  skippedCount: number;
  servedFrom: DataMode;
}

export interface HealthStatus {
  online: boolean;
  mode: DataMode;
  message: string;
}

export function getInitialDataMode(): DataMode {
  const envMode = import.meta.env.VITE_DATA_MODE;
  if (typeof envMode === 'string' && envMode.trim().toLowerCase() === 'offline') {
    return 'offline';
  }
  return 'live';
}

let offlineSitesCache: Site[] | null = null;
let offlineAnalysesCache: AnalysisResult[] | null = null;

async function fetchLocalJson(relativePath: string): Promise<unknown> {
  const response = await fetch(relativePath, { headers: { Accept: 'application/json' } });
  if (!response.ok) {
    throw new ApiClientError(
      `Offline demo file missing (${relativePath})`,
      response.status,
      'INTERNAL_ERROR',
    );
  }
  return response.json();
}

async function loadOfflineSites(): Promise<{ sites: Site[]; skippedCount: number }> {
  if (offlineSitesCache) {
    return { sites: offlineSitesCache, skippedCount: 0 };
  }
  const raw = await fetchLocalJson('/demo-data/sites.json');
  const parsed = parseSitesSafely(raw);
  offlineSitesCache = parsed.items;
  return { sites: parsed.items, skippedCount: parsed.skippedCount };
}

async function loadOfflineAnalyses(): Promise<AnalysisResult[]> {
  if (offlineAnalysesCache) {
    return offlineAnalysesCache;
  }
  const raw = await fetchLocalJson('/demo-data/analyses.json');
  const parsed = parseAnalysesSafely(raw);
  offlineAnalysesCache = parsed.items;
  return parsed.items;
}

export function resetOfflineCacheForTests(): void {
  offlineSitesCache = null;
  offlineAnalysesCache = null;
}

export async function checkHealth(mode: DataMode): Promise<HealthStatus> {
  if (mode === 'offline') {
    return {
      online: false,
      mode: 'offline',
      message: 'Offline Demo Mode',
    };
  }
  try {
    const raw = await apiFetchJson('/health', { timeoutMs: 4_000 });
    const parsed = HealthResponseSchema.safeParse(raw);
    if (parsed.success && parsed.data.status.toLowerCase() === 'ok') {
      return {
        online: true,
        mode: 'live',
        message: 'Online · FastAPI Connected',
      };
    }
    return {
      online: false,
      mode: 'offline',
      message: 'Backend Unhealthy · Offline Fallback',
    };
  } catch {
    return {
      online: false,
      mode: 'offline',
      message: 'Offline Demo Fallback',
    };
  }
}

export async function fetchSites(mode: DataMode): Promise<SitesFetchResult> {
  if (mode === 'offline') {
    const res = await loadOfflineSites();
    return { sites: res.sites, skippedCount: res.skippedCount, servedFrom: 'offline' };
  }

  try {
    const raw = await apiFetchJson('/sites', { timeoutMs: 10_000 });
    const parsed = parseSitesSafely(raw);
    return {
      sites: parsed.items,
      skippedCount: parsed.skippedCount,
      servedFrom: 'live',
    };
  } catch (err: unknown) {
    if (err instanceof ApiClientError && err.code === 'NETWORK_ERROR') {
      const res = await loadOfflineSites();
      return { sites: res.sites, skippedCount: res.skippedCount, servedFrom: 'offline' };
    }
    throw err;
  }
}

export async function fetchSiteById(id: string, mode: DataMode): Promise<Site> {
  if (mode === 'offline') {
    const { sites } = await loadOfflineSites();
    const match = sites.find((s) => s.id === id);
    if (!match) {
      throw new ApiClientError('Site not found in offline demo bundle.', 404, 'SITE_NOT_FOUND');
    }
    return match;
  }

  try {
    const raw = await apiFetchJson(`/sites/${encodeURIComponent(id)}`, { timeoutMs: 10_000 });
    const parsed = SiteSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiClientError('Site record returned invalid shape.', 500, 'INVALID_RESPONSE');
    }
    return parsed.data;
  } catch (err: unknown) {
    if (err instanceof ApiClientError && err.code === 'NETWORK_ERROR') {
      const { sites } = await loadOfflineSites();
      const match = sites.find((s) => s.id === id);
      if (match) return match;
    }
    throw err;
  }
}

export async function fetchSiteAnalyses(
  siteId: string,
  mode: DataMode,
): Promise<AnalysisResult[]> {
  if (mode === 'offline') {
    const all = await loadOfflineAnalyses();
    return all.filter((a) => a.site_id === siteId);
  }

  try {
    const raw = await apiFetchJson(`/sites/${encodeURIComponent(siteId)}/analyses`, {
      timeoutMs: 10_000,
    });
    return parseAnalysesSafely(raw).items;
  } catch (err: unknown) {
    if (err instanceof ApiClientError && err.code === 'NETWORK_ERROR') {
      const all = await loadOfflineAnalyses();
      return all.filter((a) => a.site_id === siteId);
    }
    throw err;
  }
}

export async function runAnalysis(
  request: AnalysisRequest,
  mode: DataMode,
): Promise<AnalysisResult> {
  if (mode === 'offline') {
    return runOfflineAnalysis(request);
  }

  try {
    const raw = await apiFetchJson('/analysis', {
      method: 'POST',
      body: JSON.stringify(request),
      timeoutMs: 45_000,
    });
    const parsed = AnalysisResultSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiClientError('Analysis response did not match Contract v4.', 500, 'ANALYSIS_FAILED');
    }
    return parsed.data;
  } catch (err: unknown) {
    if (err instanceof ApiClientError && err.code === 'NETWORK_ERROR') {
      return runOfflineAnalysis(request);
    }
    throw err;
  }
}

async function runOfflineAnalysis(request: AnalysisRequest): Promise<AnalysisResult> {
  const all = await loadOfflineAnalyses();
  if (request.site_id !== null) {
    const exact = all.find(
      (a) =>
        a.site_id === request.site_id &&
        a.analysis_type === request.analysis_type &&
        a.radius_km === request.radius_km,
    );
    if (exact) return exact;

    const sameType = all.find(
      (a) => a.site_id === request.site_id && a.analysis_type === request.analysis_type,
    );
    if (sameType) {
      return {
        ...sameType,
        radius_km: request.radius_km,
        cached: true,
      };
    }
    throw new ApiClientError(
      'No pre-cached offline analysis available for this site and analysis type.',
      404,
      'ANALYSIS_FAILED',
    );
  }

  // Unmapped point offline demo response (clearly marked as offline demo screening)
  const delta = request.radius_km / 111;
  return {
    analysis_id: `offline-point-${request.analysis_type}-${Date.now()}`,
    site_id: null,
    lat: request.lat,
    lon: request.lon,
    analysis_type: request.analysis_type,
    radius_km: request.radius_km,
    numbers:
      request.analysis_type === 'terrain'
        ? { elevation_mean_m: 1180, elevation_max_m: 1620, slope_mean_deg: 11.4 }
        : request.analysis_type === 'ndvi'
          ? { mean: 0.16, vegetated_fraction: 0.18 }
          : request.analysis_type === 'regional_anomaly'
            ? { z_score: 0.85, regional_percentile: 74 }
            : { mean: 1.18, max: 1.54, regional_percentile: 72 },
    overlay: {
      image_url: `/demo-data/overlays/${request.analysis_type}.png`,
      bounds: {
        south: request.lat - delta,
        west: request.lon - delta,
        north: request.lat + delta,
        east: request.lon + delta,
      },
      legend: {
        label: ANALYSIS_TYPE_META[request.analysis_type].label,
        min: 0.15,
        max: 1.85,
      },
    },
    explanation:
      'Offline demo screening preview for an unmapped coordinate. Connect to the live FastAPI backend for live Google Earth Engine computation. Spectral alteration indices are most reliable on arid bare ground and weakened by vegetation, cloud, or snow cover.',
    cached: true,
    created_at: new Date().toISOString(),
  };
}

export async function sendChatMessage(
  request: ChatRequest,
  mode: DataMode,
): Promise<ChatResponse> {
  if (mode === 'offline') {
    return buildOfflineChatReply(request);
  }

  try {
    const raw = await apiFetchJson('/chat', {
      method: 'POST',
      body: JSON.stringify(request),
      timeoutMs: 30_000,
    });
    const parsed = ChatResponseSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiClientError('Chat response did not match Contract v4.', 500, 'LLM_UNAVAILABLE');
    }
    return parsed.data;
  } catch (err: unknown) {
    if (err instanceof ApiClientError && err.code === 'NETWORK_ERROR') {
      return buildOfflineChatReply(request);
    }
    throw err;
  }
}

async function buildOfflineChatReply(request: ChatRequest): Promise<ChatResponse> {
  const { sites } = await loadOfflineSites();
  const analyses = await loadOfflineAnalyses();
  const site = request.site_id ? sites.find((s) => s.id === request.site_id) ?? null : null;

  if (!site) {
    return {
      session_id: request.session_id,
      reply:
        'Offline demo mode is active. Select any mineral site on the Pakistan map so I can ground answers in its verified geological record and pre-cached satellite analyses. Screening Information Only — Not a Resource Estimate.',
      sources: [],
      analyses: [],
    };
  }

  const siteAnalyses = analyses.filter((a) => a.site_id === site.id);
  const msgLower = request.message.toLowerCase();
  let matchedAnalysis: AnalysisResult | undefined;
  if (msgLower.includes('iron') || msgLower.includes('gossan')) {
    matchedAnalysis = siteAnalyses.find((a) => a.analysis_type === 'iron_oxide');
  } else if (msgLower.includes('terrain') || msgLower.includes('slope') || msgLower.includes('access')) {
    matchedAnalysis = siteAnalyses.find((a) => a.analysis_type === 'terrain');
  } else if (msgLower.includes('ndvi') || msgLower.includes('vegetation') || msgLower.includes('snow')) {
    matchedAnalysis = siteAnalyses.find((a) => a.analysis_type === 'ndvi');
  } else if (msgLower.includes('anomaly') || msgLower.includes('regional')) {
    matchedAnalysis = siteAnalyses.find((a) => a.analysis_type === 'regional_anomaly');
  } else if (msgLower.includes('clay') || msgLower.includes('alteration') || msgLower.includes('satellite')) {
    matchedAnalysis = siteAnalyses.find((a) => a.analysis_type === 'clay_alteration');
  }

  const parts: string[] = [];
  if (site.summary) {
    parts.push(site.summary);
  } else {
    parts.push(
      `${site.name} is recorded as a ${formatCommodity(site.commodity)} site in ${site.province}${site.district ? ` (${site.district} District)` : ''}. Detailed geological summary text is not yet populated for this record.`,
    );
  }

  if (matchedAnalysis) {
    const metricsSummary = Object.entries(matchedAnalysis.numbers)
      .map(([k, v]) => `${k}: ${formatMetricValue(k, v)}`)
      .join(', ');
    parts.push(
      `Cached ${ANALYSIS_TYPE_META[matchedAnalysis.analysis_type].label} (${matchedAnalysis.radius_km} km radius): ${metricsSummary}. ${matchedAnalysis.explanation ?? ''}`,
    );
  } else if (!site.analyses_available) {
    parts.push('Satellite analysis is not available for this site.');
  }

  parts.push('Note: Offline demo response. Screening Information Only — Not a Resource Estimate.');

  const sources =
    site.source_name
      ? [{ source_name: site.source_name, source_url: site.source_url }]
      : [];

  return {
    session_id: request.session_id,
    reply: parts.join('\n\n'),
    sources,
    analyses: matchedAnalysis ? [matchedAnalysis] : [],
  };
}
