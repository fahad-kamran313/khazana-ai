import { describe, expect, it } from 'vitest';
import mockSites from '../../public/demo-data/sites.json';
import mockAnalyses from '../../public/demo-data/analyses.json';
import {
  DEFAULT_RADIUS_KM,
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

describe('Contract v4 zod schemas & normalizer edge cases', () => {
  it('parses all 8 mock edge-case sites without throwing and never bakes N/A into schema', () => {
    const result = parseSitesSafely(mockSites);
    expect(result.items).toHaveLength(8);
    expect(result.skippedCount).toBe(0);

    for (const site of result.items) {
      expect(site.verified).toBe(false);
      expect(site.source_name).toBe('MOCK - replace');
      expect(site.deposit_type).not.toBe('N/A');
      expect(site.summary).not.toBe('N/A');
      expect(site.district).not.toBe('N/A');
    }

    // Specific required edge cases present in mock bundle
    const areaSite = result.items.find((s) => s.id === 'mock-area-precision');
    expect(areaSite?.location_precision).toBe('area');

    const noAnalysisSite = result.items.find((s) => s.id === 'mock-no-analyses');
    expect(noAnalysisSite?.tier).toBe(1);
    expect(noAnalysisSite?.analyses_available).toBe(false);

    const missingOpt = result.items.find((s) => s.id === 'mock-missing-optionals');
    expect(missingOpt?.deposit_type).toBeNull();
    expect(missingOpt?.district).toBeNull();
    expect(missingOpt?.summary).toBeNull();
    expect(missingOpt?.source_url).toBeNull();

    const unknownGroup = result.items.find((s) => s.id === 'mock-unknown-group');
    expect(unknownGroup?.commodity_group).toBe('other_test');
    expect(getCommodityGroupStyle(unknownGroup?.commodity_group).color).toBe(
      FALLBACK_COMMODITY_GROUP_STYLE.color,
    );
  });

  it('normalizes missing optional fields to null and skips malformed rows without crashing', () => {
    const normalized = normalizeSite({
      id: 'minimal-site',
      name: 'Minimal Site',
      commodity: 'iron',
      commodity_group: 'metal',
      province: 'Punjab',
      lat: 31.7,
      lon: 72.9,
    });
    expect(normalized).not.toBeNull();
    expect(normalized?.deposit_type).toBeNull();
    expect(normalized?.status).toBeNull();
    expect(normalized?.district).toBeNull();
    expect(normalized?.summary).toBeNull();
    expect(normalized?.tier).toBe(3);
    expect(normalized?.verified).toBe(false);
    expect(normalized?.location_precision).toBe('area');
    expect(normalized?.analyses_available).toBe(false);

    const bad = normalizeSite({ name: 'Broken Row', lat: 'not-a-number' });
    expect(bad).toBeNull();

    const mixed = parseSitesSafely([
      {
        id: 'ok-1',
        name: 'OK Site',
        commodity: 'salt',
        commodity_group: 'industrial',
        province: 'Punjab',
        lat: 32.6,
        lon: 73.0,
      },
      { id: '', lat: 999 },
    ]);
    expect(mixed.items).toHaveLength(1);
    expect(mixed.skippedCount).toBe(1);
  });

  it('parses keyed offline analyses.json and resolves relative PNG paths', () => {
    const keyed = parseOfflineAnalysesManifest(mockAnalyses);
    const clay = keyed['mock-chagai-porphyry']?.clay_alteration;
    expect(clay).toBeDefined();
    expect(clay?.overlay?.image_url).toBe('/demo-data/overlays/clay_alteration.png');
    expect(clay?.radius_km).toBe(DEFAULT_RADIUS_KM);

    const nullOverlay = keyed['mock-salt-range']?.terrain;
    expect(nullOverlay).toBeDefined();
    expect(nullOverlay?.overlay).toBeNull();
  });

  it('converts lat/lon and overlay bounds to MapLibre [lon, lat] order and handles null overlay arrays', () => {
    expect(toMapLibreLngLat({ lat: 29.152, lon: 62.054 })).toEqual([62.054, 29.152]);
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
        site_id: 'reko-diq',
        lat: 29.152,
        lon: 62.054,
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
