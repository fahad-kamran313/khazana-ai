import { beforeEach, describe, expect, it } from 'vitest';
import demoAnalyses from '../../public/demo-data/analyses.json';
import { parseOfflineAnalysesManifest } from '../api/offlineManifest';
import { circleRing, ringBounds } from '../lib/coordinates';
import { buildBoundaries, buildMapOverlays, pickAnalyses } from '../lib/mapOverlays';
import { useAppStore } from '../store/useAppStore';
import type { AnalysisResult } from '../types/contract';

const all = Object.values(parseOfflineAnalysesManifest(demoAnalyses)).flatMap((t) => Object.values(t) as AnalysisResult[]);
const siteIds = new Set(all.map((a) => a.site_id!));
const rekoClay = all.find((a) => a.site_id === 'PK001' && a.analysis_type === 'clay_alteration')!;

describe('map layers on every site', () => {
  it('draws each visible layer on all nine analysed sites, in stacking order', () => {
    const overlays = buildMapOverlays(pickAnalyses(all, null, siteIds, false), ['terrain', 'iron_oxide']);
    expect(overlays).toHaveLength(18);
    expect(overlays.slice(0, 9).every((o) => o.type === 'terrain')).toBe(true);
    expect(overlays.slice(9).every((o) => o.type === 'iron_oxide')).toBe(true);
  });

  it('respects site filters and an empty layer list', () => {
    const picked = pickAnalyses(all, null, new Set(['PK001']), false);
    expect(buildMapOverlays(picked, ['ndvi']).map((o) => o.siteId)).toEqual(['PK001']);
    expect(buildMapOverlays(picked, [])).toEqual([]);
  });

  it('lets the opened analysis replace the 10 km default on its own site only', () => {
    const wide: AnalysisResult = { ...rekoClay, analysis_id: 'wide', radius_km: 25 };
    const picked = pickAnalyses([...all, wide], wide, siteIds, false);
    const clay = picked.filter((a) => a.analysis_type === 'clay_alteration');
    expect(clay).toHaveLength(9);
    expect(clay.find((a) => a.site_id === 'PK001')?.radius_km).toBe(25);
    expect(pickAnalyses([wide, ...all], null, siteIds, false).find((a) => a.site_id === 'PK001' && a.analysis_type === 'clay_alteration')?.radius_km).toBe(10);
  });

  it('outlines every analysed area and previews a radius that has not been analysed', () => {
    const picked = pickAnalyses(all, null, siteIds, false);
    const target = { siteId: 'PK001', localityId: null, lat: rekoClay.lat, lon: rekoClay.lon };
    expect(buildBoundaries(picked, ['clay_alteration', 'ndvi'], null, 10).features).toHaveLength(9);
    expect(buildBoundaries(picked, [], target, 10).features.filter((f) => f.properties?.selected)).toHaveLength(1);
    const preview = buildBoundaries(picked, ['clay_alteration'], target, 25).features.filter((f) => f.properties?.preview);
    expect(preview).toHaveLength(1);
    expect(preview[0]?.properties?.label).toBe('25 km preview');
  });

  it('matches the boundary circle to the Earth Engine image bounds', () => {
    for (const a of all) {
      const [[west, south], [east, north]] = ringBounds(circleRing(a, a.radius_km));
      const b = a.overlay!.bounds;
      expect(Math.abs(west - b.west) + Math.abs(east - b.east) + Math.abs(south - b.south) + Math.abs(north - b.north)).toBeLessThan(0.01);
    }
  });
});

describe('layer state', () => {
  beforeEach(() => useAppStore.setState({ visibleLayers: ['clay_alteration'] }));

  it('replaces a single layer but adds to a stack when an analysis is chosen', () => {
    useAppStore.getState().setActiveAnalysisType('terrain');
    expect(useAppStore.getState().visibleLayers).toEqual(['terrain']);
    useAppStore.getState().toggleLayer('ndvi');
    useAppStore.getState().setActiveAnalysisType('terrain');
    expect(useAppStore.getState().visibleLayers).toEqual(['ndvi', 'terrain']);
  });
});

describe('chat conversation', () => {
  it('stays visible when the assistant selects another site, and keeps stored history first', () => {
    useAppStore.setState({ chatMessages: [], chatHydrated: false, selectedSiteId: null });
    const { appendChatMessage, hydrateChat, selectSite } = useAppStore.getState();
    appendChatMessage({ id: '2', role: 'user', content: 'Show Reko Diq', sources: [], analyses: [], timestamp: '' });
    selectSite('PK001');
    hydrateChat([{ id: '1', site_id: 'PK010', role: 'user', content: 'Earlier', created_at: null }]);
    expect(useAppStore.getState().chatMessages.map((m) => m.content)).toEqual(['Earlier', 'Show Reko Diq']);
  });
});
