import {
  ApiError,
  parseSitesSafely,
  type AnalysisRequest,
  type AnalysisResult,
  type ChatRequest,
  type ChatResponse,
  type Site,
} from '../types/contract';
import { ANALYSIS_TYPE_META, formatCommodity, formatMetricValue } from '../lib/formatters';
import type { DataSource, HealthStatus, SiteQueryFilters, SitesFetchResult } from './dataSource';
import {
  OFFLINE_MANIFEST,
  parseOfflineAnalysesManifest,
  resolveOfflineOverlayUrl,
  type KeyedAnalysesMap,
} from './offlineManifest';

export class OfflineBundle implements DataSource {
  readonly mode = 'offline' as const;

  private sitesCache: { items: Site[]; skippedCount: number } | null = null;
  private analysesCache: KeyedAnalysesMap | null = null;

  resetCache(): void {
    this.sitesCache = null;
    this.analysesCache = null;
  }

  private async fetchLocalJson(url: string): Promise<unknown> {
    const response = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!response.ok) {
      throw new ApiError(
        `Offline demo asset not found (${url})`,
        response.status,
        'INTERNAL_ERROR',
      );
    }
    return response.json();
  }

  private async loadSites(): Promise<{ items: Site[]; skippedCount: number }> {
    if (this.sitesCache) return this.sitesCache;
    const raw = await this.fetchLocalJson(OFFLINE_MANIFEST.sitesUrl);
    const parsed = parseSitesSafely(raw);
    this.sitesCache = parsed;
    return parsed;
  }

  private async loadAnalyses(): Promise<KeyedAnalysesMap> {
    if (this.analysesCache) return this.analysesCache;
    const raw = await this.fetchLocalJson(OFFLINE_MANIFEST.analysesUrl);
    const parsed = parseOfflineAnalysesManifest(raw);
    this.analysesCache = parsed;
    return parsed;
  }

  async getHealth(): Promise<HealthStatus> {
    return {
      online: false,
      mode: 'offline',
      message: 'Offline Demo Mode',
    };
  }

  async getSites(filters?: SiteQueryFilters): Promise<SitesFetchResult> {
    const { items, skippedCount } = await this.loadSites();
    const filtered = filters
      ? items.filter((site) => {
          if (filters.commodity && site.commodity !== filters.commodity) return false;
          if (filters.commodity_group && site.commodity_group !== filters.commodity_group) {
            return false;
          }
          if (filters.province && site.province !== filters.province) return false;
          if (filters.tier !== undefined && site.tier !== filters.tier) return false;
          return true;
        })
      : items;

    return {
      sites: filtered,
      skippedCount,
      servedFrom: 'offline',
    };
  }

  async getSite(id: string): Promise<Site> {
    const { items } = await this.loadSites();
    const match = items.find((s) => s.id === id);
    if (!match) {
      throw new ApiError('Site not found in offline demo bundle.', 404, 'SITE_NOT_FOUND');
    }
    return match;
  }

  async getSiteAnalyses(siteId: string): Promise<AnalysisResult[]> {
    const map = await this.loadAnalyses();
    const byType = map[siteId];
    if (!byType) return [];
    return Object.values(byType).filter((item): item is AnalysisResult => Boolean(item));
  }

  async runAnalysis(request: AnalysisRequest): Promise<AnalysisResult> {
    const map = await this.loadAnalyses();
    if (request.site_id !== null) {
      const match = map[request.site_id]?.[request.analysis_type];
      if (match) {
        return { ...match, radius_km: request.radius_km, cached: true };
      }
      throw new ApiError(
        'No pre-cached offline analysis available for this site and analysis type.',
        404,
        'ANALYSIS_FAILED',
      );
    }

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
        image_url: resolveOfflineOverlayUrl(
          OFFLINE_MANIFEST.fallbackOverlayPath(request.analysis_type),
        ),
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
        'Offline demo screening preview for an unmapped coordinate. Connect to the live FastAPI backend for live Google Earth Engine computation. Spectral alteration indices are weakened by vegetation, cloud, or snow cover.',
      cached: true,
      created_at: new Date().toISOString(),
    };
  }

  async chat(request: ChatRequest): Promise<ChatResponse> {
    const { items } = await this.loadSites();
    const analysesMap = await this.loadAnalyses();
    const site = request.site_id ? items.find((s) => s.id === request.site_id) ?? null : null;

    if (!site) {
      return {
        session_id: request.session_id,
        reply:
          'Offline demo mode is active. Select a mineral site on the map so responses are grounded in its record and cached analyses. Screening Information Only — Not a Resource Estimate.',
        sources: [],
        analyses: [],
        model: null,
      };
    }

    const siteByType = analysesMap[site.id] ?? {};
    const msgLower = request.message.toLowerCase();
    let matchedAnalysis: AnalysisResult | undefined;
    if (msgLower.includes('iron') || msgLower.includes('gossan')) {
      matchedAnalysis = siteByType.iron_oxide;
    } else if (msgLower.includes('terrain') || msgLower.includes('slope') || msgLower.includes('access')) {
      matchedAnalysis = siteByType.terrain;
    } else if (msgLower.includes('ndvi') || msgLower.includes('vegetation') || msgLower.includes('snow')) {
      matchedAnalysis = siteByType.ndvi;
    } else if (msgLower.includes('anomaly') || msgLower.includes('regional')) {
      matchedAnalysis = siteByType.regional_anomaly;
    } else if (msgLower.includes('clay') || msgLower.includes('alteration') || msgLower.includes('satellite')) {
      matchedAnalysis = siteByType.clay_alteration;
    }

    const parts: string[] = [];
    if (site.summary) {
      parts.push(site.summary);
    } else {
      parts.push(
        `${site.name} is listed as a ${formatCommodity(site.commodity)} record in ${site.province}${site.district ? ` (${site.district} District)` : ''}. No geological summary is recorded yet.`,
      );
    }

    if (matchedAnalysis) {
      const metrics = Object.entries(matchedAnalysis.numbers)
        .map(([k, v]) => `${k}: ${formatMetricValue(k, v)}`)
        .join(', ');
      parts.push(
        `Cached ${ANALYSIS_TYPE_META[matchedAnalysis.analysis_type].label} (${matchedAnalysis.radius_km} km): ${metrics}. ${matchedAnalysis.explanation ?? ''}`,
      );
    } else if (!site.analyses_available) {
      parts.push('Satellite analysis is not available for this site.');
    }

    parts.push('Note: Offline demo response. Screening Information Only — Not a Resource Estimate.');

    const sources = site.source_name
      ? [{ source_name: site.source_name, source_url: site.source_url }]
      : [];

    return {
      session_id: request.session_id,
      reply: parts.join('\n\n'),
      sources,
      analyses: matchedAnalysis ? [matchedAnalysis] : [],
      model: null,
    };
  }
}

export const offlineBundleDataSource = new OfflineBundle();
