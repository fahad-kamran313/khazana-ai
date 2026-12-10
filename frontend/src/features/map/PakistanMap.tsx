import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  Crosshair,
  Layers,
  LocateFixed,
  Map as MapIcon,
  Minus,
  Plus,
  Satellite,
} from 'lucide-react';
import { hasSiteCoordinates, type AnalysisResult, type Site } from '../../types/contract';
import {
  PAKISTAN_CENTER_LNGLAT,
  PAKISTAN_DEFAULT_ZOOM,
  boundsToMapLibreCoordinates,
  formatCoordinates,
  isWithinPakistanBounds,
  toMapLibreLngLat,
} from '../../lib/coordinates';
import {
  COMMODITY_GROUP_STYLES,
  FALLBACK_COMMODITY_GROUP_STYLE,
  getCommodityGroupStyle,
} from '../../lib/commodityStyles';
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

type BasemapStyle = 'satellite' | 'light';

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
    color: '#0f766e',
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
    color: '#0284c7',
    targetSiteId: 'PK009',
  },
  {
    id: 'northern',
    label: 'Swat Emerald Belt',
    lngLat: [72.37, 34.79],
    zoom: 9.2,
    color: '#c026d3',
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
  // Default to rich 2D Satellite terrain matching Grid Atlas template!
  const [basemap, setBasemap] = useState<BasemapStyle>('satellite');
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
            'satellite-basemap': {
              type: 'raster',
              tiles: [
                'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
              ],
              tileSize: 256,
              attribution: '&copy; Esri, Maxar, Earthstar Geographics',
            },
            'light-basemap': {
              type: 'raster',
              tiles: [
                'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
              ],
              tileSize: 256,
              attribution: '&copy; Esri, HERE, Garmin, OpenStreetMap',
            },
          },
          layers: [
            {
              id: 'canvas-bg',
              type: 'background',
              paint: { 'background-color': '#e7e5e0' },
            },
            {
              id: 'satellite-basemap-layer',
              type: 'raster',
              source: 'satellite-basemap',
              layout: { visibility: 'visible' },
              paint: {
                'raster-opacity': 0.96,
                'raster-contrast': 0.06,
                'raster-saturation': 0.04,
              },
            },
            {
              id: 'light-basemap-layer',
              type: 'raster',
              source: 'light-basemap',
              layout: { visibility: 'none' },
              paint: {
                'raster-opacity': 0.96,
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
                    '#0d9488',
                    '#0f766e',
                  ],
                  'fill-opacity': [
                    'case',
                    ['boolean', ['feature-state', 'hover'], false],
                    0.18,
                    0.04,
                  ],
                },
              });

              map.addLayer({
                id: 'province-outline-casing',
                type: 'line',
                source: PROVINCES_SOURCE_ID,
                paint: {
                  'line-color': 'rgba(15, 23, 42, 0.35)',
                  'line-width': 3.0,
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
                    'rgba(255, 255, 255, 0.88)',
                  ],
                  'line-width': [
                    'case',
                    ['boolean', ['feature-state', 'hover'], false],
                    2.2,
                    1.4,
                  ],
                },
              });

              map.addLayer({
                id: 'province-labels',
                type: 'symbol',
                source: PROVINCES_SOURCE_ID,
                layout: {
                  'text-field': ['get', 'short_label'],
                  'text-font': ['Open Sans Regular'],
                  'text-size': 11.5,
                  'text-letter-spacing': 0.06,
                },
                paint: {
                  'text-color': '#ffffff',
                  'text-halo-color': 'rgba(15, 23, 42, 0.78)',
                  'text-halo-width': 1.8,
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

        // 2. Soft regional geological belt zones (Grid Atlas parcel tint look)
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
              'circle-radius': ['interpolate', ['linear'], ['zoom'], 4.5, 26, 7, 46],
              'circle-color': ['get', 'color'],
              'circle-opacity': 0.24,
              'circle-stroke-width': 1.5,
              'circle-stroke-color': '#ffffff',
              'circle-stroke-opacity': 0.85,
            },
          });
        }

        // 3. Sites source — crisp white-ringed pins & readable labels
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
              'circle-color': '#0f766e',
              'circle-radius': ['step', ['get', 'point_count'], 15, 5, 18, 10, 22],
              'circle-stroke-width': 2.5,
              'circle-stroke-color': '#ffffff',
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
              'text-color': '#ffffff',
            },
          });

          map.addLayer({
            id: 'site-pins',
            type: 'circle',
            source: SITES_SOURCE_ID,
            filter: ['!', ['has', 'point_count']],
            paint: {
              'circle-radius': ['case', ['==', ['get', 'selected'], true], 9.5, 7.5],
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
              'circle-stroke-width': ['case', ['==', ['get', 'selected'], true], 3.0, 2.2],
              'circle-stroke-color': '#ffffff',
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
              'text-size': ['case', ['==', ['get', 'selected'], true], 12.5, 11.2],
              'text-offset': [0, 1.35],
              'text-anchor': 'top',
              'text-allow-overlap': false,
              'text-optional': true,
            },
            paint: {
              'text-color': '#ffffff',
              'text-halo-color': 'rgba(15, 23, 42, 0.85)',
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
              'circle-color': '#0f766e',
              'circle-opacity': 0.28,
              'circle-stroke-width': 2.5,
              'circle-stroke-color': '#ffffff',
            },
          });
        }

        // 5. Floating frosted-white geological belt callout cards (Grid Atlas style)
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
            offset: [0, -20],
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

        // 6. Cluster & pin click + hover preview card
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
          wrapper.appendChild(title);
          wrapper.appendChild(meta);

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

  // Toggle 2D Basemap (2D Satellite Imagery vs Clean Light Cartographic)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const isSat = basemap === 'satellite';
    if (map.getLayer('satellite-basemap-layer')) {
      map.setLayoutProperty('satellite-basemap-layer', 'visibility', isSat ? 'visible' : 'none');
    }
    if (map.getLayer('light-basemap-layer')) {
      map.setLayoutProperty('light-basemap-layer', 'visibility', isSat ? 'none' : 'visible');
    }
    if (map.getLayer('province-outline')) {
      map.setPaintProperty(
        'province-outline',
        'line-color',
        isSat ? 'rgba(255, 255, 255, 0.88)' : '#64748b',
      );
    }
    if (map.getLayer('province-labels')) {
      map.setPaintProperty('province-labels', 'text-color', isSat ? '#ffffff' : '#334155');
      map.setPaintProperty(
        'province-labels',
        'text-halo-color',
        isSat ? 'rgba(15, 23, 42, 0.78)' : 'rgba(255, 255, 255, 0.92)',
      );
    }
    if (map.getLayer('site-name-labels')) {
      map.setPaintProperty('site-name-labels', 'text-color', isSat ? '#ffffff' : '#0f172a');
      map.setPaintProperty(
        'site-name-labels',
        'text-halo-color',
        isSat ? 'rgba(15, 23, 42, 0.85)' : 'rgba(255, 255, 255, 0.95)',
      );
    }
  }, [basemap, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    map.getCanvas().style.cursor = pinInspectMode ? 'crosshair' : '';
  }, [pinInspectMode, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const source = map.getSource(SITES_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (source) {
      source.setData(buildSitesGeoJson(sites, selectedSiteId));
    }
  }, [sites, selectedSiteId, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !map.getLayer('province-fill')) return;

    if (!selectedProvince) {
      map.setPaintProperty('province-fill', 'fill-opacity', [
        'case',
        ['boolean', ['feature-state', 'hover'], false],
        0.18,
        0.04,
      ]);
      return;
    }

    const target = normalizeProvinceName(selectedProvince);
    const matchName = target === 'gilgit-baltistan' ? 'Gilgit Baltistan' : selectedProvince;
    map.setPaintProperty('province-fill', 'fill-opacity', [
      'case',
      ['==', ['get', 'adm1_name'], matchName],
      0.18,
      0.03,
    ]);

    const bbox = provinceBoundsRef.current[target];
    if (bbox) {
      map.fitBounds(bbox, { padding: 48, duration: 850, maxZoom: 7.6 });
    }
  }, [selectedProvince, mapReady]);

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

  // Fly smoothly to newly selected site (or PK005's cached analysis overlay)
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

  const selectedGroupColor = selectedSite
    ? getCommodityGroupStyle(selectedSite.commodity_group).color
    : '#0f766e';

  return (
    <main className="no-print relative flex-1 overflow-hidden rounded-2xl border border-stone-200/90 bg-[#e7e5e0] shadow-sm">
      {mapInitError ? (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-white p-6 text-center text-stone-700">
          <p className="text-sm font-semibold text-stone-900">Map canvas unavailable</p>
          <p className="max-w-sm text-xs text-stone-500">{mapInitError}</p>
        </div>
      ) : (
        <div ref={containerRef} data-testid="pakistan-map" className="h-full w-full" />
      )}

      {/* Top-Left Floating Frosted-White Callout Card (Grid Atlas "Mesa Ridge · AZ-042" style) */}
      <div className="pointer-events-none absolute left-3.5 top-3.5 z-10 max-w-[calc(100%-96px)]">
        <div className="pointer-events-auto rounded-xl border border-stone-200/90 bg-white/95 px-3.5 py-2.5 text-xs text-stone-800 shadow-[0_8px_24px_rgba(15,23,42,0.12)] backdrop-blur-md">
          {unmappedPoint ? (
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 font-semibold text-stone-900">
                <Crosshair className="h-3.5 w-3.5 text-[#0f766e]" />
                <span>Custom Screening Coordinate</span>
              </div>
              <div className="font-mono text-[11px] text-stone-500 tabular-nums">
                {formatCoordinates(unmappedPoint.lat, unmappedPoint.lon, 2)}
              </div>
            </div>
          ) : selectedSite ? (
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-stone-900">{selectedSite.name}</span>
                <span className="text-stone-300">·</span>
                <span className="font-mono text-[11px] font-medium text-stone-500">
                  {selectedSite.id}
                </span>
              </div>
              <div className="truncate text-[11px] text-stone-500">{selectedRegionLabel}</div>
              <div className="flex items-center gap-2 pt-0.5 text-[11px]">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#0f766e]">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: selectedGroupColor }}
                  />
                  {formatCommodity(selectedSite.commodity)}
                </span>
                <span className="text-stone-300">·</span>
                <span className="font-mono text-[10.5px] text-stone-500 tabular-nums">
                  {hasSiteCoordinates(selectedSite)
                    ? formatCoordinates(selectedSite.lat, selectedSite.lon, 2)
                    : 'Location not available'}
                </span>
              </div>
            </div>
          ) : (
            <div className="space-y-0.5">
              <div className="font-semibold text-stone-900">Discover mineral sites</div>
              <div className="text-[11px] text-stone-500">
                {sites.length} Pakistan occurrences · Click any site pin
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Right-Edge Floating White Vertical Pill Toolbar (Grid Atlas right map toolbar style) */}
      <div className="absolute right-3.5 top-3.5 z-10 flex flex-col gap-2">
        <div className="flex flex-col overflow-hidden rounded-xl border border-stone-200/90 bg-white/95 shadow-[0_8px_24px_rgba(15,23,42,0.12)] backdrop-blur-md">
          <button
            type="button"
            onClick={handleZoomIn}
            aria-label="Zoom in"
            title="Zoom in"
            className="flex h-8 w-8 items-center justify-center border-b border-stone-100 text-stone-700 transition-colors hover:bg-stone-100"
          >
            <Plus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleZoomOut}
            aria-label="Zoom out"
            title="Zoom out"
            className="flex h-8 w-8 items-center justify-center border-b border-stone-100 text-stone-700 transition-colors hover:bg-stone-100"
          >
            <Minus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleResetView}
            aria-label="Reset map view to Pakistan"
            title="Reset to full Pakistan overview"
            className="flex h-8 w-8 items-center justify-center text-stone-700 transition-colors hover:bg-stone-100"
          >
            <LocateFixed className="h-4 w-4" />
          </button>
        </div>

        {/* 2D Basemap & Pin Inspect Pill (strictly 2D — zero 3D toggle) */}
        <div className="flex flex-col overflow-hidden rounded-xl border border-stone-200/90 bg-white/95 shadow-[0_8px_24px_rgba(15,23,42,0.12)] backdrop-blur-md">
          <button
            type="button"
            onClick={() => setBasemap('satellite')}
            data-testid="basemap-satellite"
            aria-label="2D Satellite imagery basemap"
            title="2D Satellite imagery"
            className={`flex h-8 w-8 items-center justify-center border-b border-stone-100 transition-colors ${
              basemap === 'satellite'
                ? 'bg-teal-50 text-[#0f766e]'
                : 'text-stone-600 hover:bg-stone-100'
            }`}
          >
            <Satellite className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setBasemap('light')}
            data-testid="basemap-light"
            aria-label="2D Clean light basemap"
            title="2D Clean light map"
            className={`flex h-8 w-8 items-center justify-center border-b border-stone-100 transition-colors ${
              basemap === 'light'
                ? 'bg-teal-50 text-[#0f766e]'
                : 'text-stone-600 hover:bg-stone-100'
            }`}
          >
            <MapIcon className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setPinInspectMode((v) => !v)}
            aria-label="Toggle custom map point inspection"
            title={
              pinInspectMode
                ? 'Click any point on Pakistan to inspect (click again to cancel)'
                : 'Inspect custom map coordinate'
            }
            className={`flex h-8 w-8 items-center justify-center transition-colors ${
              pinInspectMode ? 'bg-teal-50 text-[#0f766e]' : 'text-stone-600 hover:bg-stone-100'
            }`}
          >
            {pinInspectMode ? <Crosshair className="h-4 w-4" /> : <Layers className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Bottom-Left Floating Frosted-White Legend Card */}
      <div className="absolute bottom-3.5 left-3.5 z-10">
        <MapLegendCard activeOverlay={activeOverlay} overlayVisible={overlayVisible} />
      </div>
    </main>
  );
}
