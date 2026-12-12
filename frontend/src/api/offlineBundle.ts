import {
  ApiError,
  parseLocalitiesSafely,
  parseSitesSafely,
  type AnalysisRequest,
  type AnalysisResult,
  type ChatHistoryMessage,
  type ChatResponse,
  type Locality,
  type Site,
} from '../types/contract';
import type { DataSource, HealthStatus, SiteQueryFilters, SitesFetchResult } from './dataSource';
import { OFFLINE_MANIFEST, parseOfflineAnalysesManifest, type KeyedAnalysesMap } from './offlineManifest';

/**
 * Read-only data source backed by the exported demo bundle. It never fabricates results:
 * anything that is not pre-computed (point analyses, other radii, chat) reports that a
 * live connection is required.
 */
export class OfflineBundle implements DataSource {
  readonly mode = 'offline' as const;

  private sitesCache: { items: Site[]; skippedCount: number } | null = null;
  private analysesCache: KeyedAnalysesMap | null = null;
  private localitiesCache: Record<string, Locality[]> | null = null;

  resetCache(): void {
    this.sitesCache = null;
    this.analysesCache = null;
    this.localitiesCache = null;
  }

  private async fetchLocalJson(url: string): Promise<unknown> {
    const response = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!response.ok) {
      throw new ApiError(`Offline demo asset not found (${url})`, response.status, 'INTERNAL_ERROR');
    }
    return response.json();
  }

  private async loadSites() {
    if (this.sitesCache) return this.sitesCache;
    this.sitesCache = parseSitesSafely(await this.fetchLocalJson(OFFLINE_MANIFEST.sitesUrl));
    return this.sitesCache;
  }

  private async loadAnalyses(): Promise<KeyedAnalysesMap> {
    if (this.analysesCache) return this.analysesCache;
    this.analysesCache = parseOfflineAnalysesManifest(await this.fetchLocalJson(OFFLINE_MANIFEST.analysesUrl));
    return this.analysesCache;
  }

  private async loadLocalities(): Promise<Record<string, Locality[]>> {
    if (this.localitiesCache) return this.localitiesCache;
    let raw: unknown = {};
    try {
      raw = await this.fetchLocalJson(OFFLINE_MANIFEST.localitiesUrl);
    } catch {
      raw = {};
    }
    const map: Record<string, Locality[]> = {};
    if (raw && typeof raw === 'object') {
      for (const [siteId, list] of Object.entries(raw as Record<string, unknown>)) {
        map[siteId] = parseLocalitiesSafely(list);
      }
    }
    this.localitiesCache = map;
    return map;
  }

  async getHealth(): Promise<HealthStatus> {
    return { online: false, mode: 'offline', message: 'Offline demo data', checks: {} };
  }

  async getSites(filters?: SiteQueryFilters): Promise<SitesFetchResult> {
    const { items, skippedCount } = await this.loadSites();
    const q = filters?.q?.trim().toLowerCase();
    const filtered = filters
      ? items.filter((site) => {
          if (filters.commodity && site.commodity !== filters.commodity) return false;
          if (filters.commodity_group && site.commodity_group !== filters.commodity_group) return false;
          if (filters.province && site.province !== filters.province) return false;
          if (filters.tier !== undefined && site.tier !== filters.tier) return false;
          if (q && !`${site.name} ${site.district ?? ''} ${site.id}`.toLowerCase().includes(q)) return false;
          return true;
        })
      : items;
    return { sites: filtered, skippedCount, servedFrom: 'offline' };
  }

  async getSite(id: string): Promise<Site> {
    const { items } = await this.loadSites();
    const match = items.find((s) => s.id === id);
    if (!match) throw new ApiError('Site not found in the offline demo bundle.', 404, 'SITE_NOT_FOUND');
    return match;
  }

  async getSiteAnalyses(siteId: string): Promise<AnalysisResult[]> {
    const byType = (await this.loadAnalyses())[siteId];
    if (!byType) return [];
    return Object.values(byType).filter((item): item is AnalysisResult => Boolean(item));
  }

  async getAllAnalyses(): Promise<AnalysisResult[]> {
    return Object.values(await this.loadAnalyses()).flatMap((byType) =>
      Object.values(byType).filter((item): item is AnalysisResult => Boolean(item)),
    );
  }

  async getSiteLocalities(siteId: string): Promise<Locality[]> {
    return (await this.loadLocalities())[siteId] ?? [];
  }

  async runAnalysis(request: AnalysisRequest): Promise<AnalysisResult> {
    if (request.site_id === null) {
      throw new ApiError('Point analysis needs a live connection to Google Earth Engine.', 503, 'ANALYSIS_FAILED');
    }
    const match = (await this.loadAnalyses())[request.site_id]?.[request.analysis_type];
    if (!match) {
      throw new ApiError('No cached result for this site and analysis type in the offline bundle.', 404, 'ANALYSIS_FAILED');
    }
    if (match.radius_km !== request.radius_km) {
      throw new ApiError(
        `Only the ${match.radius_km} km result is cached offline. Connect to the live backend for ${request.radius_km} km.`,
        503,
        'ANALYSIS_FAILED',
      );
    }
    if (request.locality_id && match.locality_id && match.locality_id !== request.locality_id) {
      throw new ApiError('Only one locality is cached offline for this site.', 404, 'ANALYSIS_FAILED');
    }
    return { ...match, cached: true };
  }

  async chat(): Promise<ChatResponse> {
    throw new ApiError('The AI geologist requires a live connection.', 503, 'LLM_UNAVAILABLE');
  }

  async getChatHistory(): Promise<ChatHistoryMessage[]> {
    return [];
  }
}

export const offlineBundleDataSource = new OfflineBundle();
