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
const BELTS_SOURCE_ID = 'geological-belts-source';
const OVERLAY_SOURCE_ID = 'satellite-overlay-source';
const OVERLAY_LAYER_ID = 'satellite-overlay-layer';
const UNMAPPED_POINT_SOURCE_ID = 'unmapped-point-source';

interface GeologicalBelt {
  id: string;
  label: string;
  lngLat: [number, number];
  zoom: number;
  color: string;
  targetSiteId: string;
}

const GEOLOGICAL_BELTS: GeologicalBelt[] = [
  {
    id: 'chagai',
    label: 'Chagai Copper-Gold Belt',
    lngLat: [62.05, 29.15],
    zoom: 8.2,
    color: '#f97316',
    targetSiteId: 'PK001',
  },
  {
    id: 'muslim-bagh',
    label: 'Muslim Bagh Ophiolite Belt',
    lngLat: [67.81, 30.73],
    zoom: 9.8,
    color: '#38bdf8',
    targetSiteId: 'PK005',
  },
  {
    id: 'salt-range',
    label: 'Salt Range Industrial Belt',
    lngLat: [73.01, 32.65],
    zoom: 8.8,
    color: '#10b981',
    targetSiteId: 'PK007',
  },
  {
    id: 'thar',
    label: 'Thar Coal Basin',
    lngLat: [70.39, 24.78],
    zoom: 8.8,
    color: '#38bdf8',
    targetSiteId: 'PK009',
  },
  {
    id: 'northern',
    label: 'Swat Emerald Belt',
    lngLat: [72.37, 34.79],
    zoom: 9.2,
    color: '#e879f9',
    targetSiteId: 'PK010',
  },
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

function buildBeltsGeoJson() {
  return {
    type: 'FeatureCollection' as const,
    features: GEOLOGICAL_BELTS.map((b) => ({
      type: 'Feature' as const,
      geometry: {
        type: 'Point' as const,
        coordinates: b.lngLat,
      },
      properties: {
        id: b.id,
        color: b.color,
      },
    })),
  };
}

export function PakistanMap({ sites, selectedSite, activeOverlay }: PakistanMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const pulseMarkerRef = useRef<maplibregl.Marker | null>(null);
  const beltMarkersRef = useRef<maplibregl.Marker[]>([]);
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
        minZoom: 4,
        maxZoom: 16,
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
        // 1. Real Pakistan Admin-1 boundaries (7 features incl. GB & AJK, neutral styling)
        try {
          const response = await fetch(OFFLINE_MANIFEST.boundariesUrl);
          if (response.ok) {
            const rawGeo = (await response.json()) as GeoJSON.FeatureCollection;
            const indexedFeatures: GeoJSON.Feature[] = rawGeo.features.map((feat, idx) => {
              const adm1 = String(feat.properties?.adm1_name ?? '');
              const shortLabel =
                adm1 === 'Khyber Pakhtunkhwa'
                  ? 'KP'
                  : adm1 === 'Gilgit Baltistan'
                    ? 'GB'
                    : adm1 === 'Azad Kashmir'
                      ? 'AJK'
                      : adm1 === 'Islamabad'
                        ? ''
                        : adm1;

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
                    '#1e293b',
                  ],
                  'fill-opacity': [
                    'case',
                    ['boolean', ['feature-state', 'hover'], false],
                    0.14,
                    0.08,
                  ],
                },
              });

              map.addLayer({
                id: 'province-outline-glow',
                type: 'line',
                source: PROVINCES_SOURCE_ID,
                paint: {
                  'line-color': '#94a3b8',
                  'line-width': 3.2,
                  'line-blur': 2.2,
                  'line-opacity': 0.28,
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
                    '#ffffff',
                    '#e2e8f0',
                  ],
                  'line-width': [
                    'case',
                    ['boolean', ['feature-state', 'hover'], false],
                    2.0,
                    1.35,
                  ],
                  'line-opacity': 0.88,
                },
              });

              map.addLayer({
                id: 'province-labels',
                type: 'symbol',
                source: PROVINCES_SOURCE_ID,
                layout: {
                  'text-field': ['get', 'short_label'],
                  'text-font': ['Open Sans Regular'],
                  'text-size': 11,
                  'text-letter-spacing': 0.06,
                },
                paint: {
                  'text-color': '#cbd5e1',
                  'text-halo-color': '#090f1b',
                  'text-halo-width': 1.8,
                  'text-opacity': 0.78,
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

        // 2. Soft regional geological belt glow zones
        if (!map.getSource(BELTS_SOURCE_ID)) {
          map.addSource(BELTS_SOURCE_ID, {
            type: 'geojson',
            data: buildBeltsGeoJson(),
          });
          map.addLayer({
            id: 'geological-belts-halo',
            type: 'circle',
            source: BELTS_SOURCE_ID,
            maxzoom: 7.4,
            paint: {
              'circle-radius': ['interpolate', ['linear'], ['zoom'], 4.5, 28, 7, 48],
              'circle-color': ['get', 'color'],
              'circle-opacity': 0.14,
              'circle-blur': 0.65,
            },
          });
        }

        // 3. Sites source — keep priority pins distinct & always named on the map
        if (!map.getSource(SITES_SOURCE_ID)) {
          map.addSource(SITES_SOURCE_ID, {
            type: 'geojson',
            data: buildSitesGeoJson([], null),
            cluster: true,
            clusterMaxZoom: 3.5,
            clusterRadius: 24,
          });

          map.addLayer({
            id: 'site-clusters-glow',
            type: 'circle',
            source: SITES_SOURCE_ID,
            filter: ['has', 'point_count'],
            paint: {
              'circle-color': '#38bdf8',
              'circle-radius': ['step', ['get', 'point_count'], 22, 5, 27, 10, 32],
              'circle-opacity': 0.22,
              'circle-blur': 0.45,
            },
          });

          map.addLayer({
            id: 'site-clusters',
            type: 'circle',
            source: SITES_SOURCE_ID,
            filter: ['has', 'point_count'],
            paint: {
              'circle-color': 'rgba(14, 116, 144, 0.88)',
              'circle-radius': ['step', ['get', 'point_count'], 14, 5, 17, 10, 20],
              'circle-stroke-width': 1.75,
              'circle-stroke-color': '#7dd3fc',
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

          // Prominent, easy-to-click mine markers colored by commodity_group
          map.addLayer({
            id: 'site-pins',
            type: 'circle',
            source: SITES_SOURCE_ID,
            filter: ['!', ['has', 'point_count']],
            paint: {
              'circle-radius': ['case', ['==', ['get', 'selected'], true], 9, 7.2],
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
              'circle-stroke-width': ['case', ['==', ['get', 'selected'], true], 2.5, 1.8],
              'circle-stroke-color': '#f8fafc',
            },
          });

          // Always-visible readable mine name labels right beside pins
          map.addLayer({
            id: 'site-name-labels',
            type: 'symbol',
            source: SITES_SOURCE_ID,
            filter: ['!', ['has', 'point_count']],
            layout: {
              'text-field': ['get', 'name'],
              'text-font': ['Open Sans Regular'],
              'text-size': ['case', ['==', ['get', 'selected'], true], 12.5, 11.2],
              'text-offset': [0, 1.35],
              'text-anchor': 'top',
              'text-allow-overlap': false,
              'text-optional': true,
            },
            paint: {
              'text-color': ['case', ['==', ['get', 'selected'], true], '#ffffff', '#f1f5f9'],
              'text-halo-color': '#070b14',
              'text-halo-width': 2.0,
            },
          });
        }

        // 4. Unmapped point ring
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

        // 5. Interactive clickable geological belt callouts (fade out when zoomed into a mine)
        const markers: maplibregl.Marker[] = [];
        for (const belt of GEOLOGICAL_BELTS) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'khazana-belt-pill';
          btn.style.setProperty('--belt-accent', belt.color);
          btn.textContent = belt.label;
          btn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            selectSite(belt.targetSiteId);
            map.flyTo({
              center: belt.lngLat,
              zoom: belt.zoom,
              speed: 1.15,
              curve: 1.35,
              essential: true,
            });
          });

          const marker = new maplibregl.Marker({
            element: btn,
            anchor: 'bottom',
            offset: [0, -22],
          })
            .setLngLat(belt.lngLat)
            .addTo(map);
          markers.push(marker);
        }
        beltMarkersRef.current = markers;

        const syncBeltVisibility = () => {
          const show = map.getZoom() < 6.2;
          for (const m of beltMarkersRef.current) {
            const el = m.getElement();
            el.style.opacity = show ? '1' : '0';
            el.style.pointerEvents = show ? 'auto' : 'none';
          }
        };
        map.on('zoom', syncBeltVisibility);
        syncBeltVisibility();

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
      pulseMarkerRef.current?.remove();
      pulseMarkerRef.current = null;
      for (const m of beltMarkersRef.current) m.remove();
      beltMarkersRef.current = [];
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

  // Zero-CPU CSS compositor pulse marker on the selected site
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    pulseMarkerRef.current?.remove();
    pulseMarkerRef.current = null;

    const pulseCoords =
      selectedSite && hasSiteCoordinates(selectedSite)
        ? toMapLibreLngLat({ lat: selectedSite.lat, lon: selectedSite.lon })
        : selectedSite && activeOverlay && activeOverlay.site_id === selectedSite.id
          ? toMapLibreLngLat({ lat: activeOverlay.lat, lon: activeOverlay.lon })
          : null;

    if (!pulseCoords) return;

    const ringEl = document.createElement('div');
    ringEl.className = 'khazana-pulse-ring';
    pulseMarkerRef.current = new maplibregl.Marker({
      element: ringEl,
      anchor: 'center',
    })
      .setLngLat(pulseCoords)
      .addTo(map);
  }, [selectedSite, activeOverlay, mapReady]);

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
  }, [selectedSite, activeOverlay, mapReady]);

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

    const beforeLayerId = map.getLayer('site-clusters-glow') ? 'site-clusters-glow' : undefined;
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
