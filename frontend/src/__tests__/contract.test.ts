import { describe, expect, it } from 'vitest';
import demoSites from '../../public/demo-data/sites.json';
import demoAnalyses from '../../public/demo-data/analyses.json';
import {
  DEFAULT_RADIUS_KM,
  hasSiteCoordinates,
  normalizeSite,
  parseAnalysesSafely,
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
  it('parses all 59 synced sites including PK003 and PK005 with nullable lat/lon', () => {
    const result = parseSitesSafely(demoSites);
    expect(result.items).toHaveLength(59);
    expect(result.skippedCount).toBe(0);

    const mapped = result.items.filter(hasSiteCoordinates);
    expect(mapped).toHaveLength(57);

    const nokkundi = result.items.find((s) => s.id === 'PK003');
    const muslimBagh = result.items.find((s) => s.id === 'PK005');
    expect(nokkundi?.lat).toBeNull();
    expect(nokkundi?.lon).toBeNull();
    expect(muslimBagh?.lat).toBeNull();
    expect(muslimBagh?.lon).toBeNull();

    const rekoDiq = result.items.find((s) => s.id === 'PK001');
    expect(rekoDiq?.name).toBe('Reko Diq');
    expect(rekoDiq?.commodity).toBe('copper_gold');
    expect(rekoDiq?.commodity_group).toBe('metal');
    expect(rekoDiq?.location_precision).toBe('area');
    expect(rekoDiq?.verified).toBe(false);
    expect(rekoDiq?.district).toBeNull();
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

  it('parses keyed offline analyses.json for PK001 and resolves relative PNG paths', () => {
    const keyed = parseOfflineAnalysesManifest(demoAnalyses);
    const clay = keyed.PK001?.clay_alteration;
    expect(clay).toBeDefined();
    expect(clay?.overlay?.image_url).toBe('/demo-data/overlays/clay_alteration.png');
    expect(clay?.radius_km).toBe(DEFAULT_RADIUS_KM);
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
});
