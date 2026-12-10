import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Crosshair, Globe2, LocateFixed, Map as MapIcon, MapPin, Minus, Plus, Satellite } from 'lucide-react';
import { hasSiteCoordinates, type AnalysisResult, type Site } from '../../types/contract';
import {
  PAKISTAN_CENTER_LNGLAT,
  PAKISTAN_DEFAULT_ZOOM,
  boundsToMapLibreCoordinates,
  formatCoordinates,
  isWithinPakistanBounds,
  toMapLibreLngLat,
} from '../../lib/coordinates';
import { COMMODITY_GROUP_STYLES, FALLBACK_COMMODITY_GROUP_STYLE } from '../../lib/commodityStyles';
import { CURATED_DEPOSIT_META, resolveDepositKind } from '../../lib/curatedDepositMeta';
import { formatCommodity, normalizeProvinceName } from '../../lib/formatters';
import { OFFLINE_MANIFEST } from '../../api/offlineManifest';
import { useAppStore } from '../../store/useAppStore';
import { MapLegendCard } from './MapLegendCard';

interface PakistanMapProps {
  sites: Site[];
  selectedSite: Site | null;
  activeOverlay: AnalysisResult | null;
}

type BasemapStyle = 'dark' | 'satellite';

const SITES_SOURCE_ID = 'mineral-sites-source';
const PROVINCES_SOURCE_ID = 'pakistan-provinces-source';
const OUTSIDE_MASK_SOURCE_ID = 'pakistan-outside-mask-source';
const OVERLAY_SOURCE_ID = 'satellite-overlay-source';
const OVERLAY_LAYER_ID = 'satellite-overlay-layer';
const UNMAPPED_POINT_SOURCE_ID = 'unmapped-point-source';
const PAKISTAN_MAX_BOUNDS: [[number, number], [number, number]] = [
  [58.2, 22.0],
  [81.2, 38.6],
];

function computeFeatureBbox(geom: GeoJSON.Geometry): [[number, number], [number, number]] | null {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;

  const visit = (node: unknown) => {
    if (!Array.isArray(node)) return;
    if (typeof node[0] === 'number' && typeof node[1] === 'number') {
      const lon = node[0];
      const lat = node[1];
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      return;
    }
    for (const child of node) visit(child);
  };

  if ('coordinates' in geom) {
    visit(geom.coordinates);
  }
  if (!Number.isFinite(minLon)) return null;
  return [
    [minLon, minLat],
    [maxLon, maxLat],
  ];
}

function buildSitesGeoJson(sites: Site[], selectedSiteId: string | null) {
  return {
    type: 'FeatureCollection' as const,
    features: sites.filter(hasSiteCoordinates).map((site, idx) => {
      const kind = resolveDepositKind(site.id, site.deposit_type).label;
      return {
        type: 'Feature' as const,
        id: idx + 1,
        geometry: {
          type: 'Point' as const,
          coordinates: toMapLibreLngLat({ lat: site.lat, lon: site.lon }),
        },
        properties: {
          id: site.id,
          name: site.name,
          commodity: site.commodity,
          commodity_label: formatCommodity(site.commodity),
          deposit_kind: kind,
          commodity_group: site.commodity_group,
          province: site.province,
          verified: site.verified,
          selected: site.id === selectedSiteId,
        },
      };
    }),
  };
}

export function PakistanMap({ sites, selectedSite, activeOverlay }: PakistanMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const provinceBoundsRef = useRef<Record<string, [[number, number], [number, number]]>>({});
  const hoveredProvinceIdRef = useRef<number | null>(null);
  const hasMountedSiteRef = useRef(false);
  const pinInspectModeRef = useRef(false);

  const [mapReady, setMapReady] = useState(false);
  const [mapInitError, setMapInitError] = useState<string | null>(null);
  const [basemap, setBasemap] = useState<BasemapStyle>('dark');
  const [pinInspectMode, setPinInspectMode] = useState(false);

  pinInspectModeRef.current = pinInspectMode;

  const selectedSiteId = useAppStore((s) => s.selectedSiteId);
  const selectedProvince = useAppStore((s) => s.selectedProvince);
  const unmappedPoint = useAppStore((s) => s.unmappedPoint);
  const overlayVisible = useAppStore((s) => s.overlayVisible);
  const overlayOpacity = useAppStore((s) => s.overlayOpacity);
  const mapResetToken = useAppStore((s) => s.mapResetToken);
  const mapFocusToken = useAppStore((s) => s.mapFocusToken);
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
            'satellite-basemap': {
              type: 'raster',
              tiles: [
                'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
              ],
              tileSize: 256,
              attribution: '&copy; Esri, Maxar, Earthstar Geographics',
            },
          },
          layers: [
            {
              id: 'canvas-bg',
              type: 'background',
              paint: { 'background-color': '#090f1b' },
            },
            {
              id: 'dark-basemap-layer',
              type: 'raster',
              source: 'dark-basemap',
              layout: { visibility: 'visible' },
              paint: {
                'raster-opacity': 0.88,
                'raster-brightness-max': 0.64,
                'raster-contrast': 0.24,
              },
            },
            {
              id: 'satellite-basemap-layer',
              type: 'raster',
              source: 'satellite-basemap',
              layout: { visibility: 'none' },
              paint: {
                'raster-opacity': 0.92,
                'raster-contrast': 0.08,
              },
            },
          ],
        },
        center: PAKISTAN_CENTER_LNGLAT,
        zoom: PAKISTAN_DEFAULT_ZOOM,
        minZoom: 4.8,
        maxZoom: 16,
        maxBounds: PAKISTAN_MAX_BOUNDS,
        // Strictly 2D per Contract v4 (no 3D / pitch / extrusion)
        pitch: 0,
        maxPitch: 0,
        dragRotate: false,
        touchPitch: false,
        attributionControl: { compact: true },
      });

      mapRef.current = map;

      const hoverPopup = new maplibregl.Popup({
        closeButton: false,
        closeOnClick: false,
        offset: 14,
        className: 'khazana-map-popup',
      });
      popupRef.current = hoverPopup;

      map.on('load', async () => {
        // 0. Mask out the entire world outside unified Pakistan (including Kashmir)
        try {
          const maskRes = await fetch('/data/pakistan_outside_mask.geojson');
          if (maskRes.ok) {
            const maskGeo = (await maskRes.json()) as GeoJSON.FeatureCollection;
            if (!map.getSource(OUTSIDE_MASK_SOURCE_ID)) {
              map.addSource(OUTSIDE_MASK_SOURCE_ID, {
                type: 'geojson',
                data: maskGeo,
              });
              map.addLayer({
                id: 'outside-pakistan-mask-layer',
                type: 'fill',
                source: OUTSIDE_MASK_SOURCE_ID,
                paint: {
                  'fill-color': '#070b14',
                  'fill-opacity': 1,
                },
              });
            }
          }
        } catch (err) {
          console.warn('Could not load pakistan_outside_mask.geojson', err);
        }

        // 1. Unified Pakistan Admin-1 boundaries (including GB, AJK & Kashmir)
        try {
          const response = await fetch(OFFLINE_MANIFEST.boundariesUrl);
          if (response.ok) {
            const rawGeo = (await response.json()) as GeoJSON.FeatureCollection;
            const indexedFeatures: GeoJSON.Feature[] = rawGeo.features.map((feat, idx) => {
              const adm1 = String(feat.properties?.adm1_name ?? '');
              const shortLabel =
                String(feat.properties?.short_label ?? '') ||
                (adm1 === 'Khyber Pakhtunkhwa'
                  ? 'KP'
                  : adm1 === 'Gilgit Baltistan'
                    ? 'GB'
                    : adm1 === 'Azad Kashmir'
                      ? 'AJK'
                      : adm1 === 'Jammu and Kashmir'
                        ? 'Kashmir'
                        : adm1 === 'Islamabad' || adm1 === 'Siachen Glacier'
                          ? ''
                          : adm1);

              const bbox = computeFeatureBbox(feat.geometry);
              if (bbox && adm1) {
                provinceBoundsRef.current[normalizeProvinceName(adm1)] = bbox;
              }
              return {
                ...feat,
                id: idx + 1,
                properties: {
                  ...feat.properties,
                  short_label: shortLabel,
                },
              };
            });

            if (!map.getSource(PROVINCES_SOURCE_ID)) {
              map.addSource(PROVINCES_SOURCE_ID, {
                type: 'geojson',
                data: {
                  type: 'FeatureCollection',
                  features: indexedFeatures,
                },
              });

              map.addLayer({
                id: 'province-fill',
                type: 'fill',
                source: PROVINCES_SOURCE_ID,
                paint: {
                  'fill-color': [
                    'case',
                    ['boolean', ['feature-state', 'hover'], false],
                    '#38bdf8',
                    '#0f172a',
                  ],
                  'fill-opacity': [
                    'case',
                    ['boolean', ['feature-state', 'hover'], false],
                    0.12,
                    0.05,
                  ],
                },
              });

              map.addLayer({
                id: 'province-outline',
                type: 'line',
                source: PROVINCES_SOURCE_ID,
                paint: {
                  'line-color': [
                    'case',
                    ['boolean', ['feature-state', 'hover'], false],
                    '#e2e8f0',
                    '#64748b',
                  ],
                  'line-width': [
                    'case',
                    ['boolean', ['feature-state', 'hover'], false],
                    1.6,
                    1.1,
                  ],
                  'line-opacity': 0.85,
                },
              });

              map.addLayer({
                id: 'province-labels',
                type: 'symbol',
                source: PROVINCES_SOURCE_ID,
                layout: {
                  'text-field': ['get', 'short_label'],
                  'text-font': ['Open Sans Regular'],
                  'text-size': 10.5,
                  'text-letter-spacing': 0.05,
                },
                paint: {
                  'text-color': '#cbd5e1',
                  'text-halo-color': '#070b14',
                  'text-halo-width': 1.6,
                  'text-opacity': 0.72,
                },
              });

              map.on('mousemove', 'province-fill', (e) => {
                const feat = e.features?.[0];
                const id = typeof feat?.id === 'number' ? feat.id : null;
                if (hoveredProvinceIdRef.current !== null && hoveredProvinceIdRef.current !== id) {
                  map.setFeatureState(
                    { source: PROVINCES_SOURCE_ID, id: hoveredProvinceIdRef.current },
                    { hover: false },
                  );
                }
                if (id !== null) {
                  hoveredProvinceIdRef.current = id;
                  map.setFeatureState({ source: PROVINCES_SOURCE_ID, id }, { hover: true });
                }
              });

              map.on('mouseleave', 'province-fill', () => {
                if (hoveredProvinceIdRef.current !== null) {
                  map.setFeatureState(
                    { source: PROVINCES_SOURCE_ID, id: hoveredProvinceIdRef.current },
                    { hover: false },
                  );
                  hoveredProvinceIdRef.current = null;
                }
              });
            }
          }
        } catch (err) {
          console.warn('Could not load pakistan_admin1_demo.geojson', err);
        }

        // 2. Sites source — clean cartographic markers colored by commodity_group
        if (!map.getSource(SITES_SOURCE_ID)) {
          map.addSource(SITES_SOURCE_ID, {
            type: 'geojson',
            data: buildSitesGeoJson([], null),
            cluster: true,
            clusterMaxZoom: 3.5,
            clusterRadius: 24,
          });

          map.addLayer({
            id: 'site-clusters',
            type: 'circle',
            source: SITES_SOURCE_ID,
            filter: ['has', 'point_count'],
            paint: {
              'circle-color': '#0f172a',
              'circle-radius': ['step', ['get', 'point_count'], 13, 5, 16, 10, 19],
              'circle-stroke-width': 1.5,
              'circle-stroke-color': '#38bdf8',
            },
          });

          map.addLayer({
            id: 'site-cluster-count',
            type: 'symbol',
            source: SITES_SOURCE_ID,
            filter: ['has', 'point_count'],
            layout: {
              'text-field': '{point_count_abbreviated}',
              'text-font': ['Open Sans Regular'],
              'text-size': 11,
            },
            paint: {
              'text-color': '#f8fafc',
            },
          });

          // Crisp vector selection halo (no pulsing animation)
          map.addLayer({
            id: 'site-selected-ring',
            type: 'circle',
            source: SITES_SOURCE_ID,
            filter: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'selected'], true]],
            paint: {
              'circle-radius': 13,
              'circle-color': 'rgba(56, 189, 248, 0.14)',
              'circle-stroke-width': 1.5,
              'circle-stroke-color': '#38bdf8',
            },
          });

          map.addLayer({
            id: 'site-pins',
            type: 'circle',
            source: SITES_SOURCE_ID,
            filter: ['!', ['has', 'point_count']],
            paint: {
              'circle-radius': ['case', ['==', ['get', 'selected'], true], 8, 6.5],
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
              'circle-stroke-width': ['case', ['==', ['get', 'selected'], true], 2.2, 1.5],
              'circle-stroke-color': '#f8fafc',
            },
          });

          map.addLayer({
            id: 'site-name-labels',
            type: 'symbol',
            source: SITES_SOURCE_ID,
            filter: ['!', ['has', 'point_count']],
            layout: {
              'text-field': ['get', 'name'],
              'text-font': ['Open Sans Regular'],
              'text-size': ['case', ['==', ['get', 'selected'], true], 12, 11],
              'text-offset': [0, 1.3],
              'text-anchor': 'top',
              'text-allow-overlap': false,
              'text-optional': true,
            },
            paint: {
              'text-color': ['case', ['==', ['get', 'selected'], true], '#ffffff', '#e2e8f0'],
              'text-halo-color': '#070b14',
              'text-halo-width': 1.8,
            },
          });
        }

        // 3. Unmapped point ring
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
              'circle-radius': 8,
              'circle-color': '#38bdf8',
              'circle-opacity': 0.2,
              'circle-stroke-width': 1.5,
              'circle-stroke-color': '#38bdf8',
            },
          });
        }

        // 6. Cluster & pin click + rich hover preview card
        map.on('click', 'site-clusters', (e) => {
          const features = map.queryRenderedFeatures(e.point, { layers: ['site-clusters'] });
          const cluster = features[0];
          if (!cluster || cluster.geometry.type !== 'Point') return;
          const clusterCoords = cluster.geometry.coordinates as [number, number];
          const clusterId = cluster.properties?.cluster_id as number | undefined;
          const source = map.getSource(SITES_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
          if (source && clusterId !== undefined) {
            source.getClusterExpansionZoom(clusterId).then((zoom) => {
              map.flyTo({
                center: clusterCoords,
                zoom: Math.min(zoom + 0.8, 10),
                speed: 1.2,
                essential: true,
              });
            });
          }
        });

        const handleSelectFeature = (e: maplibregl.MapLayerMouseEvent) => {
          const feature = e.features?.[0];
          const id = feature?.properties?.id;
          if (typeof id === 'string') {
            selectSite(id);
          }
        };

        map.on('click', 'site-pins', handleSelectFeature);
        map.on('click', 'site-name-labels', handleSelectFeature);

        // Only trigger unmapped coordinate screening when Pin Inspect Mode is explicitly toggled ON
        map.on('click', (e) => {
          if (!pinInspectModeRef.current) return;
          const hit = map.queryRenderedFeatures(e.point, {
            layers: ['site-pins', 'site-name-labels', 'site-clusters'],
          });
          if (hit.length > 0) return;

          const lat = Number(e.lngLat.lat.toFixed(4));
          const lon = Number(e.lngLat.lng.toFixed(4));
          if (isWithinPakistanBounds(lat, lon)) {
            setUnmappedPoint({ lat, lon });
            setPinInspectMode(false);
          }
        });

        map.on('mouseenter', 'site-pins', (e) => {
          map.getCanvas().style.cursor = 'pointer';
          const feat = e.features?.[0];
          if (!feat || feat.geometry.type !== 'Point') return;
          const coords = feat.geometry.coordinates as [number, number];
          const name = String(feat.properties?.name ?? '');
          const commodity = String(feat.properties?.commodity_label ?? '');
          const depositKind = String(feat.properties?.deposit_kind ?? '');
          const province = String(feat.properties?.province ?? '');

          const wrapper = document.createElement('div');
          wrapper.className = 'khazana-tooltip-inner';
          const title = document.createElement('div');
          title.className = 'khazana-tooltip-title';
          title.textContent = `${name} · ${province}`;
          const meta = document.createElement('div');
          meta.className = 'khazana-tooltip-meta';
          meta.textContent = `${commodity} — ${depositKind}`;
          const hint = document.createElement('div');
          hint.className = 'khazana-tooltip-meta';
          hint.textContent = 'Click to view mine details & satellite layers';
          wrapper.appendChild(title);
          wrapper.appendChild(meta);
          wrapper.appendChild(hint);

          hoverPopup.setLngLat(coords).setDOMContent(wrapper).addTo(map);
        });

        map.on('mouseleave', 'site-pins', () => {
          map.getCanvas().style.cursor = pinInspectModeRef.current ? 'crosshair' : '';
          hoverPopup.remove();
        });

        setMapReady(true);
      });
    } catch (err) {
      setMapInitError(
        err instanceof Error ? err.message : 'WebGL map failed to initialize in this browser.',
      );
    }

    return () => {
      popupRef.current?.remove();
      mapRef.current?.remove();
      mapRef.current = null;
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Toggle 2D Basemap (Dark Cartographic vs 2D Satellite Imagery)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (map.getLayer('dark-basemap-layer')) {
      map.setLayoutProperty(
        'dark-basemap-layer',
        'visibility',
        basemap === 'dark' ? 'visible' : 'none',
      );
    }
    if (map.getLayer('satellite-basemap-layer')) {
      map.setLayoutProperty(
        'satellite-basemap-layer',
        'visibility',
        basemap === 'satellite' ? 'visible' : 'none',
      );
    }
  }, [basemap, mapReady]);

  // Cursor cue for Pin Inspect Mode
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    map.getCanvas().style.cursor = pinInspectMode ? 'crosshair' : '';
  }, [pinInspectMode, mapReady]);

  // Update site pins GeoJSON when filtered sites or selection changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const source = map.getSource(SITES_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (source) {
      source.setData(buildSitesGeoJson(sites, selectedSiteId));
    }
  }, [sites, selectedSiteId, mapReady]);

  // Smoothly highlight & fitBounds to selected province
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !map.getLayer('province-fill')) return;

    if (!selectedProvince) {
      map.setPaintProperty('province-fill', 'fill-color', [
        'case',
        ['boolean', ['feature-state', 'hover'], false],
        '#38bdf8',
        '#1e293b',
      ]);
      map.setPaintProperty('province-fill', 'fill-opacity', [
        'case',
        ['boolean', ['feature-state', 'hover'], false],
        0.14,
        0.08,
      ]);
      return;
    }

    const target = normalizeProvinceName(selectedProvince);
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
      0.05,
    ]);

    const bbox = provinceBoundsRef.current[target];
    if (bbox) {
      map.fitBounds(bbox, { padding: 48, duration: 850, maxZoom: 7.6 });
    }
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

  // Reset map view when triggered by AI agent control_map(reset_view)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || mapResetToken === 0) return;
    map.flyTo({
      center: PAKISTAN_CENTER_LNGLAT,
      zoom: PAKISTAN_DEFAULT_ZOOM,
      speed: 1.2,
      essential: true,
    });
  }, [mapResetToken, mapReady]);

  // Fly smoothly to newly selected site — or for null-coord sites like PK005, fly to their cached analysis overlay!
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !selectedSite) return;
    if (!hasMountedSiteRef.current) {
      hasMountedSiteRef.current = true;
      return;
    }
    if (hasSiteCoordinates(selectedSite)) {
      map.flyTo({
        center: toMapLibreLngLat({ lat: selectedSite.lat, lon: selectedSite.lon }),
        zoom: Math.max(map.getZoom(), 9.4),
        speed: 1.15,
        curve: 1.35,
        essential: true,
      });
      return;
    }
    if (activeOverlay && activeOverlay.site_id === selectedSite.id) {
      map.flyTo({
        center: toMapLibreLngLat({ lat: activeOverlay.lat, lon: activeOverlay.lon }),
        zoom: 10.0,
        speed: 1.15,
        curve: 1.35,
        essential: true,
      });
    }
  }, [selectedSite, activeOverlay, mapFocusToken, mapReady]);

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
          'raster-fade-duration': 200,
        },
      },
      beforeLayerId,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeOverlay, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !map.getLayer(OVERLAY_LAYER_ID)) return;
    map.setPaintProperty(OVERLAY_LAYER_ID, 'raster-opacity', overlayVisible ? overlayOpacity : 0);
  }, [overlayVisible, overlayOpacity, mapReady]);

  const handleZoomIn = () => mapRef.current?.zoomIn({ duration: 260 });
  const handleZoomOut = () => mapRef.current?.zoomOut({ duration: 260 });
  const handleResetView = () =>
    mapRef.current?.flyTo({
      center: PAKISTAN_CENTER_LNGLAT,
      zoom: PAKISTAN_DEFAULT_ZOOM,
      speed: 1.2,
      essential: true,
    });

  const selectedRegionLabel = selectedSite
    ? CURATED_DEPOSIT_META[selectedSite.id]?.regionHint ??
      (selectedSite.district
        ? `${selectedSite.district} District, ${selectedSite.province}`
        : selectedSite.province)
    : null;

  return (
    <main className="no-print relative flex-1 overflow-hidden bg-[#090f1b]">
      {mapInitError ? (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-center text-slate-300">
          <p className="text-sm font-semibold">Map canvas unavailable</p>
          <p className="max-w-sm text-xs text-slate-400">{mapInitError}</p>
        </div>
      ) : (
        <div ref={containerRef} data-testid="pakistan-map" className="h-full w-full" />
      )}

      {/* Top-Left Friendly Location Pill (never collides with top-right basemap toggle) */}
      <div className="pointer-events-none absolute left-3 top-3 z-10 max-w-[calc(100%-210px)]">
        <div className="pointer-events-auto flex items-center gap-2 truncate rounded-md border border-slate-700/80 bg-[#0b111b]/92 px-3 py-1.5 text-xs text-slate-200 shadow-lg backdrop-blur-md">
          {unmappedPoint ? (
            <>
              <Crosshair className="h-3.5 w-3.5 text-sky-400" />
              <span className="font-medium text-sky-200">Custom Point</span>
              <span className="text-slate-600">·</span>
              <span className="font-mono text-[11px] text-slate-300 tabular-nums">
                {formatCoordinates(unmappedPoint.lat, unmappedPoint.lon, 2)}
              </span>
            </>
          ) : selectedSite ? (
            <>
              <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span className="shrink-0 font-semibold text-slate-100">{selectedSite.name}</span>
              <span className="shrink-0 text-slate-500">·</span>
              <span className="min-w-0 truncate text-slate-300">{selectedRegionLabel}</span>
              {hasSiteCoordinates(selectedSite) ? (
                <>
                  <span className="hidden shrink-0 text-slate-600 sm:inline">|</span>
                  <span className="hidden shrink-0 font-mono text-[11px] text-slate-400 tabular-nums sm:inline">
                    {formatCoordinates(selectedSite.lat, selectedSite.lon, 2)}
                  </span>
                </>
              ) : (
                <>
                  <span className="hidden shrink-0 text-slate-600 sm:inline">|</span>
                  <span className="hidden shrink-0 text-[11px] text-amber-300 sm:inline">
                    Location not available
                  </span>
                </>
              )}
            </>
          ) : (
            <>
              <Globe2 className="h-3.5 w-3.5 text-sky-400" />
              <span className="font-medium text-slate-100">
                Pakistan Overview · {sites.length} Mineral Sites
              </span>
            </>
          )}
        </div>
      </div>

      {/* Top-Right 2D Basemap Switcher (Dark Cartographic | 2D Satellite Imagery — strictly 2D) */}
      <div className="absolute right-3 top-3 z-10 flex items-center gap-1 rounded-md border border-slate-700/80 bg-[#0b111b]/92 p-1 shadow-lg backdrop-blur-md">
        <button
          type="button"
          onClick={() => setBasemap('dark')}
          data-testid="basemap-dark"
          className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
            basemap === 'dark'
              ? 'bg-slate-800 text-slate-100'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <MapIcon className="h-3 w-3" />
          Dark Map
        </button>
        <button
          type="button"
          onClick={() => setBasemap('satellite')}
          data-testid="basemap-satellite"
          className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
            basemap === 'satellite'
              ? 'bg-sky-500/20 text-sky-200'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Satellite className="h-3 w-3" />
          Satellite
        </button>
      </div>

      {/* Bottom-Left Legend Card */}
      <div className="absolute bottom-4 left-4 z-10">
        <MapLegendCard activeOverlay={activeOverlay} overlayVisible={overlayVisible} />
      </div>

      {/* Bottom-Right 2D Zoom & Pin-Inspect Controls (strictly no 2D/3D toggle) */}
      <div className="absolute bottom-6 right-4 z-10 flex flex-col gap-1.5">
        <div className="flex flex-col overflow-hidden rounded-md border border-slate-700/80 bg-[#0b111b]/92 shadow-lg backdrop-blur-md">
          <button
            type="button"
            onClick={handleZoomIn}
            aria-label="Zoom in"
            className="flex h-8 w-8 items-center justify-center border-b border-slate-800 text-slate-200 transition-colors hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleZoomOut}
            aria-label="Zoom out"
            className="flex h-8 w-8 items-center justify-center border-b border-slate-800 text-slate-200 transition-colors hover:bg-slate-800"
          >
            <Minus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleResetView}
            aria-label="Reset map view to Pakistan"
            title="Reset to full Pakistan overview"
            className="flex h-8 w-8 items-center justify-center border-b border-slate-800 text-slate-200 transition-colors hover:bg-slate-800"
          >
            <LocateFixed className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setPinInspectMode((v) => !v)}
            aria-label="Toggle custom map point inspection"
            title={
              pinInspectMode
                ? 'Click any point on Pakistan to inspect (click again to cancel)'
                : 'Inspect custom map coordinate (stretch mode)'
            }
            className={`flex h-8 w-8 items-center justify-center transition-colors ${
              pinInspectMode
                ? 'bg-sky-500/25 text-sky-300'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Crosshair className="h-4 w-4" />
          </button>
        </div>
      </div>
    </main>
  );
}
