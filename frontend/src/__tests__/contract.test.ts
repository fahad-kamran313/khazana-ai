import { describe, expect, it } from 'vitest';
import demoSites from '../../public/demo-data/sites.json';
import demoAnalyses from '../../public/demo-data/analyses.json';
import {
  ChatResponseSchema,
  DEFAULT_RADIUS_KM,
  hasSiteCoordinates,
  normalizeSite,
  parseAnalysesSafely,
  parseLocalitiesSafely,
  parseSitesSafely,
} from '../types/contract';
import {
  boundsToMapLibreCoordinates,
  toMapLibreLngLat,
} from '../lib/coordinates';
import {
  FALLBACK_COMMODITY_GROUP_STYLE,
  getCommodityGroupStyle,
} from '../lib/commodityStyles';
import { parseOfflineAnalysesManifest } from '../api/offlineManifest';

describe('Contract v4 zod schemas & normalizer with real data/processed/ sites', () => {
  it('parses all 10 official demo/sites.json records including PK003 and PK005 with nullable lat/lon', () => {
    const result = parseSitesSafely(demoSites);
    expect(result.items).toHaveLength(10);
    expect(result.skippedCount).toBe(0);

    const mapped = result.items.filter(hasSiteCoordinates);
    expect(mapped).toHaveLength(8);

    const nokkundi = result.items.find((s) => s.id === 'PK003');
    const muslimBagh = result.items.find((s) => s.id === 'PK005');
    expect(nokkundi?.lat).toBeNull();
    expect(nokkundi?.lon).toBeNull();
    expect(nokkundi?.analyses_available).toBe(false);
    expect(muslimBagh?.lat).toBeNull();
    expect(muslimBagh?.lon).toBeNull();
    expect(muslimBagh?.analyses_available).toBe(true);

    const rekoDiq = result.items.find((s) => s.id === 'PK001');
    expect(rekoDiq?.name).toBe('Reko Diq');
    expect(rekoDiq?.commodity).toBe('copper_gold');
    expect(rekoDiq?.commodity_group).toBe('metal');
    expect(rekoDiq?.location_precision).toBe('area');
    expect(rekoDiq?.verified).toBe(false);
    expect(rekoDiq?.tier).toBe(1);
    expect(rekoDiq?.district).toBe('Chagai');
    expect(rekoDiq?.status).toBeNull();

    // Never bakes "N/A" into optional fields
    for (const site of result.items) {
      expect(site.deposit_type).not.toBe('N/A');
      expect(site.summary).not.toBe('N/A');
      expect(site.district).not.toBe('N/A');
    }
  });

  it('handles every Contract v4 edge case without throwing (unknown commodity_group, missing optionals, analyses_available=false)', () => {
    const unknownGroupSite = normalizeSite({
      id: 'edge-unknown-group',
      name: 'Unknown Group Site',
      commodity: 'other',
      commodity_group: 'other_test',
      province: 'Khyber Pakhtunkhwa',
      lat: 34.55,
      lon: 71.73,
      analyses_available: false,
    });
    expect(unknownGroupSite).not.toBeNull();
    expect(unknownGroupSite?.commodity_group).toBe('other_test');
    expect(getCommodityGroupStyle(unknownGroupSite?.commodity_group).color).toBe(
      FALLBACK_COMMODITY_GROUP_STYLE.color,
    );
    expect(unknownGroupSite?.deposit_type).toBeNull();
    expect(unknownGroupSite?.status).toBeNull();
    expect(unknownGroupSite?.district).toBeNull();
    expect(unknownGroupSite?.summary).toBeNull();
    expect(unknownGroupSite?.tier).toBe(3);
    expect(unknownGroupSite?.verified).toBe(false);
    expect(unknownGroupSite?.location_precision).toBe('area');
    expect(unknownGroupSite?.analyses_available).toBe(false);

    expect(normalizeSite({ name: 'Broken Row', lat: 'not-a-number' })).toBeNull();
  });

  it('parses all 45 real Google Earth Engine analyses across 9 sites in demo/analyses.json', () => {
    const keyed = parseOfflineAnalysesManifest(demoAnalyses);
    const siteIds = Object.keys(keyed);
    expect(siteIds).toHaveLength(9);

    let totalAnalyses = 0;
    for (const id of siteIds) {
      totalAnalyses += Object.keys(keyed[id] ?? {}).length;
    }
    expect(totalAnalyses).toBe(45);

    const clay = keyed.PK001?.clay_alteration;
    expect(clay).toBeDefined();
    expect(clay?.overlay?.image_url).toBe('/demo-data/overlays/PK001_clay_alteration.png');
    expect(clay?.radius_km).toBe(DEFAULT_RADIUS_KM);

    const mbClay = keyed.PK005?.clay_alteration;
    expect(mbClay?.overlay?.image_url).toBe('/demo-data/overlays/PK005_clay_alteration.png');
  });

  it('converts lat/lon and overlay bounds to MapLibre [lon, lat] order and handles null overlay arrays', () => {
    expect(toMapLibreLngLat({ lat: 29.083333, lon: 62.05 })).toEqual([62.05, 29.083333]);
    expect(
      boundsToMapLibreCoordinates({ south: 29.0, west: 61.9, north: 29.3, east: 62.2 }),
    ).toEqual([
      [61.9, 29.3],
      [62.2, 29.3],
      [62.2, 29.0],
      [61.9, 29.0],
    ]);

    const parsed = parseAnalysesSafely([
      {
        analysis_id: 'a-1',
        site_id: 'PK001',
        lat: 29.083333,
        lon: 62.05,
        analysis_type: 'ndvi',
        radius_km: 10,
        numbers: { mean: 0.04, vegetated_fraction: 0.02 },
        overlay: null,
        explanation: 'Bare arid ground.',
        cached: true,
        created_at: '2026-12-10T12:00:00Z',
      },
    ]);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0]?.overlay).toBeNull();
  });

  it('parses localities and keeps locality_id on analyses', () => {
    const localities = parseLocalitiesSafely([
      { id: 'MB001', site_id: 'PK005', name: 'Sola', lat: 30.734367, lon: 67.812117, source_name: 'Kakar et al. (2013)' },
      { id: 'bad', site_id: 'PK005', name: 'Off map', lat: 10, lon: 10 },
    ]);
    expect(localities).toHaveLength(1);
    expect(localities[0]?.location_precision).toBe('area');
    expect(localities[0]?.massif).toBeNull();

    const parsed = parseAnalysesSafely([
      { analysis_id: 'a', site_id: 'PK005', locality_id: 'MB001', lat: 30.73, lon: 67.81, analysis_type: 'terrain', radius_km: 10, numbers: {}, overlay: null, explanation: 'x', cached: true, created_at: null },
    ]);
    expect(parsed.items[0]?.locality_id).toBe('MB001');
  });

  it('parses chat responses with focus_point map actions, tool traces and model', () => {
    const parsed = ChatResponseSchema.parse({
      session_id: 's',
      reply: 'ok',
      sources: [{ source_name: 'USGS', source_url: null }],
      analyses: [],
      map_actions: [
        { type: 'focus_point', lat: 29.5, lon: 63.2, analysis_type: 'ndvi' },
        { type: 'focus_site', site_id: 'PK001' },
        { type: 'teleport' },
      ],
      tool_trace: [{ tool: 'run_analysis', status: 'ok', summary: 'ndvi' }],
      model: 'gemini-3.5-flash-lite',
    });
    expect(parsed.map_actions).toHaveLength(2);
    expect(parsed.map_actions[0]).toMatchObject({ type: 'focus_point', lat: 29.5, lon: 63.2, analysis_type: 'ndvi' });
    expect(parsed.model).toBe('gemini-3.5-flash-lite');
    expect(parsed.tool_trace[0]?.tool).toBe('run_analysis');
  });
});
