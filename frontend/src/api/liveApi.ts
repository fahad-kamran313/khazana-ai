import { getApiBaseUrl } from '../config/env';
import {
  API_ERROR_CODES,
  AnalysisResultSchema,
  ApiError,
  ApiErrorBodySchema,
  ChatResponseSchema,
  HealthResponseSchema,
  normalizeSite,
  parseAnalysesSafely,
  parseSitesSafely,
  type AnalysisRequest,
  type AnalysisResult,
  type ApiErrorCode,
  type ChatRequest,
  type ChatResponse,
  type Site,
} from '../types/contract';
import type { DataSource, HealthStatus, SiteQueryFilters, SitesFetchResult } from './dataSource';

export const LIVE_API_TIMEOUTS_MS = {
  health: 5_000,
  sites: 10_000,
  analysis: 60_000,
  chat: 30_000,
} as const;

const KNOWN_CONTRACT_CODES: ReadonlySet<string> = new Set(API_ERROR_CODES);

export function mapHttpErrorToApiError(status: number, body: unknown, fallbackPath = ''): ApiError {
  const parsed = ApiErrorBodySchema.safeParse(body);
  if (parsed.success) {
    const code: ApiErrorCode = KNOWN_CONTRACT_CODES.has(parsed.data.code)
      ? (parsed.data.code as ApiErrorCode)
      : 'INTERNAL_ERROR';
    return new ApiError(parsed.data.error, status, code);
  }

  let fallbackCode: ApiErrorCode = 'INTERNAL_ERROR';
  if (status === 404) {
    fallbackCode = 'SITE_NOT_FOUND';
  } else if (status === 422) {
    fallbackCode = 'INVALID_INPUT';
  } else if (status === 503) {
    fallbackCode = fallbackPath.includes('/chat') ? 'LLM_UNAVAILABLE' : 'ANALYSIS_FAILED';
  }

  return new ApiError(`Request failed with HTTP ${status}`, status, fallbackCode);
}

async function fetchJsonWithTimeout(
  path: string,
  timeoutMs: number,
  init?: RequestInit,
): Promise<unknown> {
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers ?? {}),
      },
      signal: controller.signal,
    });

    const text = await response.text();
    let body: unknown = null;
    if (text.length > 0) {
      try {
        body = JSON.parse(text);
      } catch {
        body = null;
      }
    }

    if (!response.ok) {
      throw mapHttpErrorToApiError(response.status, body, path);
    }

    return body;
  } catch (err: unknown) {
    if (err instanceof ApiError) {
      throw err;
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError(
        `Request to ${path} timed out after ${Math.round(timeoutMs / 1000)}s.`,
        408,
        'TIMEOUT',
      );
    }
    throw new ApiError(
      'Unable to reach the Khazana AI backend. Switch to Offline Demo mode if disconnected.',
      0,
      'NETWORK_ERROR',
    );
  } finally {
    globalThis.clearTimeout(timer);
  }
}

function buildSitesQueryString(filters?: SiteQueryFilters): string {
  if (!filters) return '';
  const params = new URLSearchParams();
  if (filters.commodity) params.set('commodity', filters.commodity);
  if (filters.commodity_group) params.set('commodity_group', filters.commodity_group);
  if (filters.province) params.set('province', filters.province);
  if (filters.tier !== undefined) params.set('tier', String(filters.tier));
  if (filters.bbox) params.set('bbox', filters.bbox);
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

export class LiveApi implements DataSource {
  readonly mode = 'live' as const;

  async getHealth(): Promise<HealthStatus> {
    try {
      const raw = await fetchJsonWithTimeout('/health', LIVE_API_TIMEOUTS_MS.health);
      const parsed = HealthResponseSchema.safeParse(raw);
      if (parsed.success && parsed.data.status.toLowerCase() === 'ok') {
        return { online: true, mode: 'live', message: 'Online · FastAPI Connected' };
      }
      return { online: false, mode: 'live', message: 'Backend Unhealthy' };
    } catch {
      return { online: false, mode: 'live', message: 'Backend Unreachable' };
    }
  }

  async getSites(filters?: SiteQueryFilters): Promise<SitesFetchResult> {
    const qs = buildSitesQueryString(filters);
    const raw = await fetchJsonWithTimeout(`/sites${qs}`, LIVE_API_TIMEOUTS_MS.sites);
    const parsed = parseSitesSafely(raw);
    return {
      sites: parsed.items,
      skippedCount: parsed.skippedCount,
      servedFrom: 'live',
    };
  }

  async getSite(id: string): Promise<Site> {
    const raw = await fetchJsonWithTimeout(
      `/sites/${encodeURIComponent(id)}`,
      LIVE_API_TIMEOUTS_MS.sites,
    );
    const site = normalizeSite(raw);
    if (!site) {
      throw new ApiError('Site record returned an invalid shape.', 500, 'INVALID_RESPONSE');
    }
    return site;
  }

  async getSiteAnalyses(siteId: string): Promise<AnalysisResult[]> {
    const raw = await fetchJsonWithTimeout(
      `/sites/${encodeURIComponent(siteId)}/analyses`,
      LIVE_API_TIMEOUTS_MS.sites,
    );
    return parseAnalysesSafely(raw).items;
  }

  async runAnalysis(request: AnalysisRequest): Promise<AnalysisResult> {
    const raw = await fetchJsonWithTimeout('/analysis', LIVE_API_TIMEOUTS_MS.analysis, {
      method: 'POST',
      body: JSON.stringify(request),
    });
    const parsed = AnalysisResultSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiError(
        'Analysis response did not match Integration Contract v4.',
        500,
        'ANALYSIS_FAILED',
      );
    }
    return parsed.data;
  }

  async chat(request: ChatRequest): Promise<ChatResponse> {
    const raw = await fetchJsonWithTimeout('/chat', LIVE_API_TIMEOUTS_MS.chat, {
      method: 'POST',
      body: JSON.stringify(request),
    });
    const parsed = ChatResponseSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiError(
        'Chat response did not match Integration Contract v4.',
        500,
        'LLM_UNAVAILABLE',
      );
    }
    return parsed.data;
  }
}

export const liveApiDataSource = new LiveApi();
