import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  Crosshair,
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
  inspectorOpen?: boolean;
  filterPopupOpen?: boolean;
}

type BasemapStyle = 'satellite' | 'obsidian';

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
    color: '#48a85a',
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

export function PakistanMap({
  sites,
  selectedSite,
  activeOverlay,
  inspectorOpen = true,
  filterPopupOpen = false,
}: PakistanMapProps) {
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

  // Initialize strict 2D MapLibre map once (pitch: 0, maxPitch: 0 per Contract v4)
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
            'obsidian-basemap': {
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
              paint: { 'background-color': '#0d120f' },
            },
            {
              id: 'satellite-basemap-layer',
              type: 'raster',
              source: 'satellite-basemap',
              layout: { visibility: 'visible' },
              paint: {
                'raster-opacity': 0.94,
                'raster-contrast': 0.14,
                'raster-brightness-max': 0.92,
                'raster-saturation': 0.08,
              },
            },
            {
              id: 'obsidian-basemap-layer',
              type: 'raster',
              source: 'obsidian-basemap',
              layout: { visibility: 'none' },
              paint: {
                'raster-opacity': 0.88,
                'raster-brightness-max': 0.58,
                'raster-contrast': 0.28,
              },
            },
          ],
        },
        // Offset center slightly east so full Pakistan sits framed cleanly beside right inspector
        center: [70.2, 30.2],
        zoom: PAKISTAN_DEFAULT_ZOOM,
        minZoom: 4,
        maxZoom: 16,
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
        offset: 16,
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
                    '#48a85a',
                    '#1f5e33',
                  ],
                  'fill-opacity': [
                    'case',
                    ['boolean', ['feature-state', 'hover'], false],
                    0.18,
                    0.05,
                  ],
                },
              });

              map.addLayer({
                id: 'province-outline-glow',
                type: 'line',
                source: PROVINCES_SOURCE_ID,
                paint: {
                  'line-color': '#48a85a',
                  'line-width': 4.0,
                  'line-blur': 2.5,
                  'line-opacity': 0.32,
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
                    'rgba(255, 255, 255, 0.86)',
                  ],
                  'line-width': [
                    'case',
                    ['boolean', ['feature-state', 'hover'], false],
                    2.2,
                    1.35,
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
                  'text-letter-spacing': 0.08,
                },
                paint: {
                  'text-color': '#f4f4f5',
                  'text-halo-color': 'rgba(13, 18, 15, 0.88)',
                  'text-halo-width': 2.0,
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

        // 2. Layered 2D Geological Belt Depth Zones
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
              'circle-radius': ['interpolate', ['linear'], ['zoom'], 4.5, 28, 7, 50],
              'circle-color': ['get', 'color'],
              'circle-opacity': 0.22,
              'circle-blur': 0.35,
              'circle-stroke-width': 1.5,
              'circle-stroke-color': 'rgba(255, 255, 255, 0.65)',
            },
          });
        }

        // 3. Tactile 2D Multi-Layer Jewel Pins around Mineral Locations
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
              'circle-color': '#2b783e',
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

          const groupColorExpr: maplibregl.DataDrivenPropertyValueSpecification<string> = [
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
          ];

          // Layer A: Ground elevation drop shadow beneath every pin (creates floating 2D depth!)
          map.addLayer({
            id: 'site-pin-shadow',
            type: 'circle',
            source: SITES_SOURCE_ID,
            filter: ['!', ['has', 'point_count']],
            paint: {
              'circle-radius': ['case', ['==', ['get', 'selected'], true], 13, 10],
              'circle-color': '#000000',
              'circle-opacity': 0.65,
              'circle-blur': 0.65,
              'circle-translate': [0, 5],
            },
          });

          // Layer B: Luminous mineral aura halo around every location
          map.addLayer({
            id: 'site-pin-aura',
            type: 'circle',
            source: SITES_SOURCE_ID,
            filter: ['!', ['has', 'point_count']],
            paint: {
              'circle-radius': ['case', ['==', ['get', 'selected'], true], 20, 15],
              'circle-color': groupColorExpr,
              'circle-opacity': ['case', ['==', ['get', 'selected'], true], 0.45, 0.28],
              'circle-blur': 0.55,
            },
          });

          // Layer C: Main glossy cabochon jewel pin with white rim
          map.addLayer({
            id: 'site-pins',
            type: 'circle',
            source: SITES_SOURCE_ID,
            filter: ['!', ['has', 'point_count']],
            paint: {
              'circle-radius': ['case', ['==', ['get', 'selected'], true], 10, 8],
              'circle-color': groupColorExpr,
              'circle-stroke-width': ['case', ['==', ['get', 'selected'], true], 3.0, 2.2],
              'circle-stroke-color': '#ffffff',
            },
          });

          // Layer D: Top-left specular light reflection dot (3D-shaded glass dome illusion in 2D!)
          map.addLayer({
            id: 'site-pin-specular',
            type: 'circle',
            source: SITES_SOURCE_ID,
            filter: ['!', ['has', 'point_count']],
            paint: {
              'circle-radius': ['case', ['==', ['get', 'selected'], true], 3.2, 2.5],
              'circle-color': '#ffffff',
              'circle-opacity': 0.82,
              'circle-blur': 0.15,
              'circle-translate': [-2.4, -2.4],
            },
          });

          // Layer E: Crisp mine name labels
          map.addLayer({
            id: 'site-name-labels',
            type: 'symbol',
            source: SITES_SOURCE_ID,
            filter: ['!', ['has', 'point_count']],
            layout: {
              'text-field': ['get', 'name'],
              'text-font': ['Open Sans Regular'],
              'text-size': ['case', ['==', ['get', 'selected'], true], 12.5, 11.2],
              'text-offset': [0, 1.45],
              'text-anchor': 'top',
              'text-allow-overlap': false,
              'text-optional': true,
            },
            paint: {
              'text-color': '#ffffff',
              'text-halo-color': 'rgba(13, 18, 15, 0.92)',
              'text-halo-width': 2.2,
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
              'circle-radius': 10,
              'circle-color': '#48a85a',
              'circle-opacity': 0.3,
              'circle-stroke-width': 2.5,
              'circle-stroke-color': '#ffffff',
            },
          });
        }

        // 5. Floating Glassy Belt Callout Pills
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

  // Toggle 2D Basemap (2D Satellite Imagery vs 2D Obsidian Dark Map)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const isSat = basemap === 'satellite';
    if (map.getLayer('satellite-basemap-layer')) {
      map.setLayoutProperty('satellite-basemap-layer', 'visibility', isSat ? 'visible' : 'none');
    }
    if (map.getLayer('obsidian-basemap-layer')) {
      map.setLayoutProperty('obsidian-basemap-layer', 'visibility', isSat ? 'none' : 'visible');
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
        0.05,
      ]);
      return;
    }

    const target = normalizeProvinceName(selectedProvince);
    const matchName = target === 'gilgit-baltistan' ? 'Gilgit Baltistan' : selectedProvince;
    map.setPaintProperty('province-fill', 'fill-opacity', [
      'case',
      ['==', ['get', 'adm1_name'], matchName],
      0.22,
      0.03,
    ]);

    const bbox = provinceBoundsRef.current[target];
    if (bbox) {
      map.fitBounds(bbox, { padding: 60, duration: 850, maxZoom: 7.6 });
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

  // Zero-CPU CSS compositor pulse beacon on the active site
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

    const beforeLayerId = map.getLayer('site-pin-shadow') ? 'site-pin-shadow' : undefined;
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
    : '#48a85a';

  return (
    <main className="no-print relative h-full w-full overflow-hidden bg-[#0D120F]">
      {mapInitError ? (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[#0D120F] p-6 text-center text-zinc-300">
          <p className="text-sm font-semibold text-white">Map canvas unavailable</p>
          <p className="max-w-sm text-xs text-zinc-400">{mapInitError}</p>
        </div>
      ) : (
        <div ref={containerRef} data-testid="pakistan-map" className="h-full w-full" />
      )}

      {/* Floating Glass Map Controls Dock — anchored bottom-right beside Right Inspector so top-center Search Engine has full breathing room */}
      <div
        className={`absolute bottom-5 z-20 flex flex-col gap-2 transition-all duration-200 ${
          inspectorOpen ? 'right-[372px] xl:right-[420px]' : 'right-4'
        }`}
      >
        <div className="khazana-glass flex flex-col overflow-hidden rounded-2xl">
          <button
            type="button"
            onClick={handleZoomIn}
            aria-label="Zoom in"
            title="Zoom in"
            className="flex h-9 w-9 items-center justify-center border-b border-white/10 text-zinc-100 transition-colors hover:bg-white/10"
          >
            <Plus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleZoomOut}
            aria-label="Zoom out"
            title="Zoom out"
            className="flex h-9 w-9 items-center justify-center border-b border-white/10 text-zinc-100 transition-colors hover:bg-white/10"
          >
            <Minus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleResetView}
            aria-label="Reset map view to Pakistan"
            title="Reset to full Pakistan overview"
            className="flex h-9 w-9 items-center justify-center text-zinc-100 transition-colors hover:bg-white/10"
          >
            <LocateFixed className="h-4 w-4" />
          </button>
        </div>

        {/* 2D Basemap & Pin Inspect Pill (strictly 2D — zero 3D toggle) */}
        <div className="khazana-glass flex flex-col overflow-hidden rounded-2xl">
          <button
            type="button"
            onClick={() => setBasemap('satellite')}
            data-testid="basemap-satellite"
            aria-label="2D Satellite imagery basemap"
            title="2D Satellite imagery"
            className={`flex h-9 w-9 items-center justify-center border-b border-white/10 transition-colors ${
              basemap === 'satellite'
                ? 'bg-[#3E9B56]/35 text-[#5DC075]'
                : 'text-zinc-300 hover:bg-white/10'
            }`}
          >
            <Satellite className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setBasemap('obsidian')}
            data-testid="basemap-obsidian"
            aria-label="2D Obsidian dark basemap"
            title="2D Obsidian dark map"
            className={`flex h-9 w-9 items-center justify-center border-b border-white/10 transition-colors ${
              basemap === 'obsidian'
                ? 'bg-[#3E9B56]/35 text-[#5DC075]'
                : 'text-zinc-300 hover:bg-white/10'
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
            className={`flex h-9 w-9 items-center justify-center transition-colors ${
              pinInspectMode
                ? 'bg-[#3E9B56]/35 text-[#5DC075]'
                : 'text-zinc-300 hover:bg-white/10'
            }`}
          >
            <Crosshair className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Bottom-Left Floating Glass Stack — shifts right smoothly when Filter Pop-up is open! */}
      <div
        className={`pointer-events-none absolute bottom-4 z-20 flex flex-col items-start gap-2.5 transition-all duration-200 ${
          filterPopupOpen ? 'left-[336px]' : 'left-4'
        }`}
      >
        <div className="khazana-glass pointer-events-auto max-w-sm rounded-2xl px-3.5 py-2.5 text-xs text-zinc-100">
          {unmappedPoint ? (
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 font-semibold text-white">
                <Crosshair className="h-3.5 w-3.5 text-[#5DC075]" />
                <span>Custom Screening Coordinate</span>
              </div>
              <div className="font-mono text-[11px] text-zinc-300 tabular-nums">
                {formatCoordinates(unmappedPoint.lat, unmappedPoint.lon, 2)}
              </div>
            </div>
          ) : selectedSite ? (
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-white">{selectedSite.name}</span>
                <span className="text-zinc-500">·</span>
                <span className="font-mono text-[10.5px] font-medium text-emerald-300">
                  {selectedSite.id}
                </span>
              </div>
              <div className="truncate text-[11px] text-zinc-300">{selectedRegionLabel}</div>
              <div className="flex items-center gap-2 pt-0.5 text-[11px]">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#5DC075]">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: selectedGroupColor }}
                  />
                  {formatCommodity(selectedSite.commodity)}
                </span>
                <span className="text-zinc-500">·</span>
                <span className="font-mono text-[10.5px] text-zinc-300 tabular-nums">
                  {hasSiteCoordinates(selectedSite)
                    ? formatCoordinates(selectedSite.lat, selectedSite.lon, 2)
                    : 'Location not available'}
                </span>
              </div>
            </div>
          ) : (
            <div className="space-y-0.5">
              <div className="font-semibold text-white">Pakistan Mineral Overview</div>
              <div className="text-[11px] text-zinc-300">
                {sites.length} occurrences · Click any illuminated site beacon
              </div>
            </div>
          )}
        </div>

        <div className="pointer-events-auto">
          <MapLegendCard activeOverlay={activeOverlay} overlayVisible={overlayVisible} />
        </div>
      </div>
    </main>
  );
}
