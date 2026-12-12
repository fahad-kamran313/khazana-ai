import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../types/contract';
import { LiveApi, LIVE_API_TIMEOUTS_MS, mapHttpErrorToApiError } from '../api/liveApi';
import { OfflineBundle } from '../api/offlineBundle';
import { getDataSource } from '../api/dataSource';
import mockSites from '../../public/demo-data/sites.json';
import mockAnalyses from '../../public/demo-data/analyses.json';

describe('DataSource adapter error mapping & mode switching', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('maps every Contract v4 HTTP status & error body to typed ApiError', () => {
    const e404 = mapHttpErrorToApiError(404, { error: 'Site not found', code: 'SITE_NOT_FOUND' });
    expect(e404).toBeInstanceOf(ApiError);
    expect(e404.status).toBe(404);
    expect(e404.code).toBe('SITE_NOT_FOUND');

    const e422 = mapHttpErrorToApiError(422, { error: 'Bad radius', code: 'INVALID_INPUT' });
    expect(e422.code).toBe('INVALID_INPUT');

    const e503Analysis = mapHttpErrorToApiError(
      503,
      { error: 'GEE timeout', code: 'ANALYSIS_FAILED' },
      '/analysis',
    );
    expect(e503Analysis.code).toBe('ANALYSIS_FAILED');

    const e503Chat = mapHttpErrorToApiError(
      503,
      { error: 'LLM rate limited', code: 'LLM_UNAVAILABLE' },
      '/chat',
    );
    expect(e503Chat.code).toBe('LLM_UNAVAILABLE');

    const e500Fallback = mapHttpErrorToApiError(500, 'raw html error');
    expect(e500Fallback.code).toBe('INTERNAL_ERROR');
  });

  it('uses client timeouts longer than the backend budgets (10s sites, 90s analysis, 60s chat)', () => {
    expect(LIVE_API_TIMEOUTS_MS.sites).toBe(10_000);
    expect(LIVE_API_TIMEOUTS_MS.analysis).toBe(90_000);
    expect(LIVE_API_TIMEOUTS_MS.chat).toBe(60_000);
  });

  it('maps HTTP 429 to RATE_LIMITED', () => {
    expect(mapHttpErrorToApiError(429, { error: 'slow down', code: 'RATE_LIMITED' }).code).toBe('RATE_LIMITED');
    expect(mapHttpErrorToApiError(429, null).code).toBe('RATE_LIMITED');
  });

  it('maps fetch AbortError to TIMEOUT and network failure to NETWORK_ERROR in LiveApi', async () => {
    const api = new LiveApi();

    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new DOMException('Aborted', 'AbortError'));
    await expect(api.getSites()).rejects.toMatchObject({ code: 'TIMEOUT', status: 408 });

    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(api.getSite('reko-diq')).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      status: 0,
    });
  });

  it('switches cleanly between LiveApi and OfflineBundle via getDataSource(mode)', async () => {
    expect(getDataSource('live').mode).toBe('live');
    expect(getDataSource('offline').mode).toBe('offline');

    const bundle = new OfflineBundle();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('sites.json')) {
        return new Response(JSON.stringify(mockSites), { status: 200 });
      }
      if (url.includes('analyses.json')) {
        return new Response(JSON.stringify(mockAnalyses), { status: 200 });
      }
      return new Response(null, { status: 404 });
    });

    const { sites } = await bundle.getSites();
    expect(sites).toHaveLength(10);

    const analysis = await bundle.runAnalysis({
      site_id: 'PK001',
      lat: null,
      lon: null,
      analysis_type: 'clay_alteration',
      radius_km: 10,
    });
    expect(analysis.overlay?.image_url).toBe('/demo-data/overlays/PK001_clay_alteration.png');

    await expect(bundle.getSite('does-not-exist')).rejects.toMatchObject({
      code: 'SITE_NOT_FOUND',
      status: 404,
    });

    // Offline never fabricates: other radii and point analyses need the live backend
    await expect(
      bundle.runAnalysis({ site_id: 'PK001', lat: null, lon: null, analysis_type: 'clay_alteration', radius_km: 25 }),
    ).rejects.toMatchObject({ code: 'ANALYSIS_FAILED' });
    await expect(
      bundle.runAnalysis({ site_id: null, lat: 29.5, lon: 63.2, analysis_type: 'terrain', radius_km: 10 }),
    ).rejects.toMatchObject({ code: 'ANALYSIS_FAILED', status: 503 });
    await expect(bundle.chat()).rejects.toMatchObject({ code: 'LLM_UNAVAILABLE' });
    expect(await bundle.getChatHistory()).toEqual([]);
  });
});
