import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RADIUS_KM,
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

describe('Contract v4 zod safeParse & null-safety', () => {
  it('parses valid site with null optional fields and skips malformed rows without crashing', () => {
    const raw = [
      {
        id: 'neelum-ruby',
        name: 'Neelum Valley Ruby',
        commodity: 'ruby',
        commodity_group: 'gemstone',
        deposit_type: null,
        status: null,
        province: 'Azad Kashmir',
        district: null,
        lat: 34.598,
        lon: 73.908,
        location_precision: 'area',
        tier: 3,
        verified: false,
        data_origin: 'usgs',
        summary: null,
        source_name: null,
        source_url: null,
        analyses_available: false,
      },
      {
        // Bad record: missing id & invalid lat
        name: 'Broken Row',
        lat: 'not-a-number',
      },
    ];

    const result = parseSitesSafely(raw);
    expect(result.items).toHaveLength(1);
    expect(result.skippedCount).toBe(1);
    expect(result.items[0]?.deposit_type).toBeNull();
    expect(result.items[0]?.summary).toBeNull();
    expect(result.items[0]?.verified).toBe(false);
  });

  it('provides a safe fallback style for unknown commodity_group values', () => {
    const unknown = getCommodityGroupStyle('exotic_mineral');
    expect(unknown.color).toBe(FALLBACK_COMMODITY_GROUP_STYLE.color);
    expect(getCommodityGroupStyle('metal').color).toBe('#f97316');
    expect(getCommodityGroupStyle('gemstone').color).toBe('#e879f9');
  });

  it('converts lat/lon and overlay bounds to MapLibre [lon, lat] order', () => {
    expect(toMapLibreLngLat({ lat: 29.152, lon: 62.054 })).toEqual([62.054, 29.152]);
    expect(
      boundsToMapLibreCoordinates({ south: 29.0, west: 61.9, north: 29.3, east: 62.2 }),
    ).toEqual([
      [61.9, 29.3],
      [62.2, 29.3],
      [62.2, 29.0],
      [61.9, 29.0],
    ]);
  });

  it('handles analysis results when overlay is null and preserves default radius 10', () => {
    expect(DEFAULT_RADIUS_KM).toBe(10);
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
