import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Crosshair, LocateFixed, MapPin, Minus, Plus } from 'lucide-react';
import type { AnalysisResult, Site } from '../../types/contract';
import {
  PAKISTAN_CENTER_LNGLAT,
  PAKISTAN_DEFAULT_ZOOM,
  boundsToMapLibreCoordinates,
  formatCoordinates,
  isWithinPakistanBounds,
  toMapLibreLngLat,
} from '../../lib/coordinates';
import { COMMODITY_GROUP_STYLES, FALLBACK_COMMODITY_GROUP_STYLE } from '../../lib/commodityStyles';
import { normalizeProvinceName } from '../../lib/formatters';
import { OFFLINE_MANIFEST } from '../../api/offlineManifest';
import { useAppStore } from '../../store/useAppStore';
import { MapLegendCard } from './MapLegendCard';

interface PakistanMapProps {
  sites: Site[];
  selectedSite: Site | null;
  activeOverlay: AnalysisResult | null;
}

const SITES_SOURCE_ID = 'mineral-sites-source';
const PROVINCES_SOURCE_ID = 'pakistan-provinces-source';
const OVERLAY_SOURCE_ID = 'satellite-overlay-source';
const OVERLAY_LAYER_ID = 'satellite-overlay-layer';
const UNMAPPED_POINT_SOURCE_ID = 'unmapped-point-source';

function buildSitesGeoJson(sites: Site[], selectedSiteId: string | null) {
  return {
    type: 'FeatureCollection' as const,
    features: sites.map((site) => ({
      type: 'Feature' as const,
      id: site.id,
      geometry: {
        type: 'Point' as const,
        coordinates: toMapLibreLngLat({ lat: site.lat, lon: site.lon }),
      },
      properties: {
        id: site.id,
        name: site.name,
        commodity: site.commodity,
        commodity_group: site.commodity_group,
        province: site.province,
        verified: site.verified,
        selected: site.id === selectedSiteId,
      },
    })),
  };
}

export function PakistanMap({ sites, selectedSite, activeOverlay }: PakistanMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const hasMountedSiteRef = useRef(false);
  const [mapReady, setMapReady] = useState(false);
  const [mapInitError, setMapInitError] = useState<string | null>(null);

  const selectedSiteId = useAppStore((s) => s.selectedSiteId);
  const selectedProvince = useAppStore((s) => s.selectedProvince);
  const unmappedPoint = useAppStore((s) => s.unmappedPoint);
  const overlayVisible = useAppStore((s) => s.overlayVisible);
  const overlayOpacity = useAppStore((s) => s.overlayOpacity);
  const selectSite = useAppStore((s) => s.selectSite);
  const setUnmappedPoint = useAppStore((s) => s.setUnmappedPoint);

  // Initialize strict 2D MapLibre map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    try {
      const map = new maplibregl.Map({
        container: containerRef.current,
        style: {
          version: 8,
          glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
          sources: {
            'dark-basemap': {
              type: 'raster',
              tiles: [
                'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
              ],
              tileSize: 256,
              attribution: '&copy; Esri, HERE, Garmin, OpenStreetMap',
            },
          },
          layers: [
            {
              id: 'canvas-bg',
              type: 'background',
              paint: { 'background-color': '#090f1d' },
            },
            {
              id: 'dark-basemap-layer',
              type: 'raster',
              source: 'dark-basemap',
              paint: {
                'raster-opacity': 0.85,
                'raster-brightness-max': 0.65,
                'raster-contrast': 0.2,
              },
            },
          ],
        },
        center: PAKISTAN_CENTER_LNGLAT,
        zoom: PAKISTAN_DEFAULT_ZOOM,
        minZoom: 4,
        maxZoom: 15,
        // Strictly 2D per Contract v4 (no 3D / pitch / extrusion)
        pitch: 0,
        maxPitch: 0,
        dragRotate: false,
        touchPitch: false,
        attributionControl: { compact: true },
      });

      mapRef.current = map;

      map.on('load', async () => {
        // 1. Real Pakistan Admin-1 boundaries (7 features incl. GB & AJK, neutral styling)
        try {
          const response = await fetch(OFFLINE_MANIFEST.boundariesUrl);
          if (response.ok) {
            const geojson = await response.json();
            if (!map.getSource(PROVINCES_SOURCE_ID)) {
              map.addSource(PROVINCES_SOURCE_ID, {
                type: 'geojson',
                data: geojson,
              });

              map.addLayer({
                id: 'province-fill',
                type: 'fill',
                source: PROVINCES_SOURCE_ID,
                paint: {
                  'fill-color': '#1e293b',
                  'fill-opacity': 0.18,
                },
              });

              map.addLayer({
                id: 'province-outline',
                type: 'line',
                source: PROVINCES_SOURCE_ID,
                paint: {
                  'line-color': '#cbd5e1',
                  'line-width': 1.35,
                  'line-opacity': 0.78,
                },
              });

              map.addLayer({
                id: 'province-labels',
                type: 'symbol',
                source: PROVINCES_SOURCE_ID,
                layout: {
                  'text-field': ['get', 'adm1_name'],
                  'text-size': 11,
                  'text-letter-spacing': 0.04,
                },
                paint: {
                  'text-color': '#cbd5e1',
                  'text-halo-color': '#090f1d',
                  'text-halo-width': 1.5,
                  'text-opacity': 0.82,
                },
              });
            }
          }
        } catch (err) {
          console.warn('Could not load pakistan_admin1_demo.geojson', err);
        }

        // 2. Sites source with clustering
        if (!map.getSource(SITES_SOURCE_ID)) {
          map.addSource(SITES_SOURCE_ID, {
            type: 'geojson',
            data: buildSitesGeoJson([], null),
            cluster: true,
            clusterMaxZoom: 6,
            clusterRadius: 28,
          });

          map.addLayer({
            id: 'site-clusters',
            type: 'circle',
            source: SITES_SOURCE_ID,
            filter: ['has', 'point_count'],
            paint: {
              'circle-color': '#0f766e',
              'circle-radius': ['step', ['get', 'point_count'], 15, 5, 19, 15, 24],
              'circle-stroke-width': 2,
              'circle-stroke-color': '#5eead4',
              'circle-opacity': 0.9,
            },
          });

          map.addLayer({
            id: 'site-cluster-count',
            type: 'symbol',
            source: SITES_SOURCE_ID,
            filter: ['has', 'point_count'],
            layout: {
              'text-field': '{point_count_abbreviated}',
              'text-size': 11,
            },
            paint: {
              'text-color': '#f8fafc',
            },
          });

          map.addLayer({
            id: 'site-selected-halo',
            type: 'circle',
            source: SITES_SOURCE_ID,
            filter: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'selected'], true]],
            paint: {
              'circle-radius': 13,
              'circle-color': '#38bdf8',
              'circle-opacity': 0.28,
              'circle-stroke-width': 2,
              'circle-stroke-color': '#f8fafc',
            },
          });

          map.addLayer({
            id: 'site-pins',
            type: 'circle',
            source: SITES_SOURCE_ID,
            filter: ['!', ['has', 'point_count']],
            paint: {
              'circle-radius': ['case', ['==', ['get', 'selected'], true], 7.5, 5.8],
              // Colored strictly by commodity_group with safe fallback per Contract v4
              'circle-color': [
                'match',
                ['get', 'commodity_group'],
                'metal',
                COMMODITY_GROUP_STYLES.metal.color,
                'industrial',
                COMMODITY_GROUP_STYLES.industrial.color,
                'energy',
                COMMODITY_GROUP_STYLES.energy.color,
                'gemstone',
                COMMODITY_GROUP_STYLES.gemstone.color,
                FALLBACK_COMMODITY_GROUP_STYLE.color,
              ],
              'circle-stroke-width': ['case', ['==', ['get', 'selected'], true], 2.2, 1.4],
              'circle-stroke-color': '#0b1120',
            },
          });
        }

        // 3. Unmapped click marker source
        if (!map.getSource(UNMAPPED_POINT_SOURCE_ID)) {
          map.addSource(UNMAPPED_POINT_SOURCE_ID, {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] },
          });
          map.addLayer({
            id: 'unmapped-point-ring',
            type: 'circle',
            source: UNMAPPED_POINT_SOURCE_ID,
            paint: {
              'circle-radius': 9,
              'circle-color': '#38bdf8',
              'circle-opacity': 0.25,
              'circle-stroke-width': 2,
              'circle-stroke-color': '#38bdf8',
            },
          });
        }

        // Interactions
        map.on('click', 'site-clusters', (e) => {
          const features = map.queryRenderedFeatures(e.point, { layers: ['site-clusters'] });
          const cluster = features[0];
          if (!cluster || cluster.geometry.type !== 'Point') return;
          const clusterCoords = cluster.geometry.coordinates as [number, number];
          const clusterId = cluster.properties?.cluster_id as number | undefined;
          const source = map.getSource(SITES_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
          if (source && clusterId !== undefined) {
            source.getClusterExpansionZoom(clusterId).then((zoom) => {
              map.easeTo({
                center: clusterCoords,
                zoom: zoom + 0.5,
              });
            });
          }
        });

        map.on('click', 'site-pins', (e) => {
          const feature = e.features?.[0];
          const id = feature?.properties?.id;
          if (typeof id === 'string') {
            selectSite(id);
          }
        });

        // Empty map click -> unmapped coordinate analysis (Phase 1 stretch)
        map.on('click', (e) => {
          const hit = map.queryRenderedFeatures(e.point, {
            layers: ['site-pins', 'site-clusters'],
          });
          if (hit.length > 0) return;

          const lat = Number(e.lngLat.lat.toFixed(4));
          const lon = Number(e.lngLat.lng.toFixed(4));
          if (isWithinPakistanBounds(lat, lon)) {
            setUnmappedPoint({ lat, lon });
          }
        });

        map.on('mouseenter', 'site-pins', () => {
          map.getCanvas().style.cursor = 'pointer';
        });
        map.on('mouseleave', 'site-pins', () => {
          map.getCanvas().style.cursor = '';
        });
        map.on('mouseenter', 'site-clusters', () => {
          map.getCanvas().style.cursor = 'pointer';
        });
        map.on('mouseleave', 'site-clusters', () => {
          map.getCanvas().style.cursor = '';
        });

        setMapReady(true);
      });
    } catch (err) {
      setMapInitError(
        err instanceof Error ? err.message : 'WebGL map failed to initialize in this browser.',
      );
    }

    return () => {
      mapRef.current?.remove();
      mapRef.current = null;
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update site pins GeoJSON when filtered sites or selection changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const source = map.getSource(SITES_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (source) {
      source.setData(buildSitesGeoJson(sites, selectedSiteId));
    }
  }, [sites, selectedSiteId, mapReady]);

  // Highlight selected province softly while keeping neutral boundary styling
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !map.getLayer('province-fill')) return;

    if (!selectedProvince) {
      map.setPaintProperty('province-fill', 'fill-opacity', 0.16);
      map.setPaintProperty('province-fill', 'fill-color', '#1e293b');
      return;
    }

    const target = normalizeProvinceName(selectedProvince);
    // Match against adm1_name in pakistan_admin1_demo.geojson (note: "Gilgit Baltistan" without hyphen)
    const matchName = target === 'gilgit-baltistan' ? 'Gilgit Baltistan' : selectedProvince;
    map.setPaintProperty('province-fill', 'fill-color', [
      'case',
      ['==', ['get', 'adm1_name'], matchName],
      '#10b981',
      '#1e293b',
    ]);
    map.setPaintProperty('province-fill', 'fill-opacity', [
      'case',
      ['==', ['get', 'adm1_name'], matchName],
      0.16,
      0.08,
    ]);
  }, [selectedProvince, mapReady]);

  // Update unmapped point marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const source = map.getSource(UNMAPPED_POINT_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (!source) return;
    if (!unmappedPoint) {
      source.setData({ type: 'FeatureCollection', features: [] });
      return;
    }
    source.setData({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: {
            type: 'Point',
            coordinates: toMapLibreLngLat(unmappedPoint),
          },
          properties: {},
        },
      ],
    });
  }, [unmappedPoint, mapReady]);

  // Fly smoothly to newly selected site (skip initial page load so full Pakistan view stays framed)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !selectedSite) return;
    if (!hasMountedSiteRef.current) {
      hasMountedSiteRef.current = true;
      return;
    }
    map.easeTo({
      center: toMapLibreLngLat({ lat: selectedSite.lat, lon: selectedSite.lon }),
      zoom: Math.max(map.getZoom(), 6.8),
      duration: 650,
    });
  }, [selectedSite, mapReady]);

  // Render static PNG overlay via MapLibre `image` source (Contract v4: never tile URLs)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    if (map.getLayer(OVERLAY_LAYER_ID)) {
      map.removeLayer(OVERLAY_LAYER_ID);
    }
    if (map.getSource(OVERLAY_SOURCE_ID)) {
      map.removeSource(OVERLAY_SOURCE_ID);
    }

    if (!activeOverlay?.overlay) return;

    const coords = boundsToMapLibreCoordinates(activeOverlay.overlay.bounds);
    map.addSource(OVERLAY_SOURCE_ID, {
      type: 'image',
      url: activeOverlay.overlay.image_url,
      coordinates: coords,
    });

    const beforeLayerId = map.getLayer('site-clusters') ? 'site-clusters' : undefined;
    map.addLayer(
      {
        id: OVERLAY_LAYER_ID,
        type: 'raster',
        source: OVERLAY_SOURCE_ID,
        paint: {
          'raster-opacity': overlayVisible ? overlayOpacity : 0,
          'raster-fade-duration': 0,
        },
      },
      beforeLayerId,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeOverlay, mapReady]);

  // Update overlay opacity/visibility without reloading the PNG image
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !map.getLayer(OVERLAY_LAYER_ID)) return;
    map.setPaintProperty(OVERLAY_LAYER_ID, 'raster-opacity', overlayVisible ? overlayOpacity : 0);
  }, [overlayVisible, overlayOpacity, mapReady]);

  const handleZoomIn = () => mapRef.current?.zoomIn({ duration: 250 });
  const handleZoomOut = () => mapRef.current?.zoomOut({ duration: 250 });
  const handleResetView = () =>
    mapRef.current?.easeTo({
      center: PAKISTAN_CENTER_LNGLAT,
      zoom: PAKISTAN_DEFAULT_ZOOM,
      duration: 500,
    });

  return (
    <main className="no-print relative flex-1 overflow-hidden bg-[#090f1d]">
      {mapInitError ? (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-center text-slate-300">
          <p className="text-sm font-semibold">Map canvas unavailable</p>
          <p className="max-w-sm text-xs text-slate-400">{mapInitError}</p>
        </div>
      ) : (
        <div ref={containerRef} data-testid="pakistan-map" className="h-full w-full" />
      )}

      {/* Top-Centre Coordinate & Context Pill */}
      <div className="pointer-events-none absolute left-1/2 top-3 z-10 -translate-x-1/2">
        <div className="pointer-events-auto flex items-center gap-2.5 rounded-full border border-slate-700/80 bg-[#0b1120]/90 px-3.5 py-1.5 text-xs text-slate-200 shadow-lg backdrop-blur-md">
          {selectedSite ? (
            <>
              <MapPin className="h-3.5 w-3.5 text-emerald-400" />
              <span className="font-medium text-slate-100">
                {selectedSite.district ? `${selectedSite.district}, ` : ''}
                {selectedSite.province}
              </span>
              <span className="text-slate-600">|</span>
              <span className="font-mono text-[11px] text-slate-300 tabular-nums">
                {formatCoordinates(selectedSite.lat, selectedSite.lon)}
              </span>
            </>
          ) : unmappedPoint ? (
            <>
              <Crosshair className="h-3.5 w-3.5 text-sky-400" />
              <span className="font-medium text-sky-200">Unmapped Point</span>
              <span className="text-slate-600">|</span>
              <span className="font-mono text-[11px] text-slate-300 tabular-nums">
                {formatCoordinates(unmappedPoint.lat, unmappedPoint.lon)}
              </span>
            </>
          ) : (
            <>
              <MapPin className="h-3.5 w-3.5 text-slate-400" />
              <span>Pakistan Mineral Explorer · Click a site or map point</span>
            </>
          )}
        </div>
      </div>

      {/* Bottom-Left Legend Card */}
      <div className="absolute bottom-4 left-4 z-10">
        <MapLegendCard activeOverlay={activeOverlay} overlayVisible={overlayVisible} />
      </div>

      {/* Bottom-Right 2D Zoom Controls (strictly no 2D/3D toggle) */}
      <div className="absolute bottom-6 right-4 z-10 flex flex-col gap-1.5">
        <div className="flex flex-col overflow-hidden rounded-lg border border-slate-700/80 bg-[#0b1120]/90 shadow-lg backdrop-blur-md">
          <button
            type="button"
            onClick={handleZoomIn}
            aria-label="Zoom in"
            className="flex h-8 w-8 items-center justify-center border-b border-slate-800 text-slate-200 hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleZoomOut}
            aria-label="Zoom out"
            className="flex h-8 w-8 items-center justify-center border-b border-slate-800 text-slate-200 hover:bg-slate-800"
          >
            <Minus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleResetView}
            aria-label="Reset map view to Pakistan"
            title="Reset view to Pakistan"
            className="flex h-8 w-8 items-center justify-center text-slate-200 hover:bg-slate-800"
          >
            <LocateFixed className="h-4 w-4" />
          </button>
        </div>
      </div>
    </main>
  );
}
