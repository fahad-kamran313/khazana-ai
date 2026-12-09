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

  it('configures exact AbortController timeouts (10s sites, 60s analysis, 30s chat)', () => {
    expect(LIVE_API_TIMEOUTS_MS.sites).toBe(10_000);
    expect(LIVE_API_TIMEOUTS_MS.analysis).toBe(60_000);
    expect(LIVE_API_TIMEOUTS_MS.chat).toBe(30_000);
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
    expect(sites).toHaveLength(8);

    const analysis = await bundle.runAnalysis({
      site_id: 'mock-chagai-porphyry',
      lat: null,
      lon: null,
      analysis_type: 'clay_alteration',
      radius_km: 10,
    });
    expect(analysis.overlay?.image_url).toBe('/demo-data/overlays/clay_alteration.png');

    await expect(bundle.getSite('does-not-exist')).rejects.toMatchObject({
      code: 'SITE_NOT_FOUND',
      status: 404,
    });
  });
});
