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
const OUTSIDE_MASK_SOURCE_ID = 'pakistan-outside-mask-source';
const OVERLAY_SOURCE_ID = 'satellite-overlay-source';
const OVERLAY_LAYER_ID = 'satellite-overlay-layer';
const UNMAPPED_POINT_SOURCE_ID = 'unmapped-point-source';
const PAKISTAN_BOUNDS: [[number, number], [number, number]] = [
  [60.87, 23.69],
  [77.84, 37.09],
];
const PAKISTAN_MAX_BOUNDS: [[number, number], [number, number]] = [
  [52.0, 18.0],
  [88.0, 41.5],
];

// Smart label anchor per site so nearby deposits (e.g., Reko Diq & Saindak, Khewra & Kalabagh) never overlap
const SITE_LABEL_PLACEMENT: Record<
  string,
  { anchor: maplibregl.PositionAnchor; offset: [number, number] }
> = {
  PK001: { anchor: 'left', offset: [11, 2] },
  PK002: { anchor: 'right', offset: [-11, -2] },
  PK004: { anchor: 'top', offset: [0, 11] },
  PK006: { anchor: 'top', offset: [0, 11] },
  PK007: { anchor: 'left', offset: [11, 0] },
  PK008: { anchor: 'right', offset: [-11, 0] },
  PK009: { anchor: 'top', offset: [0, 11] },
  PK010: { anchor: 'bottom', offset: [0, -11] },
};

function getViewportPadding(inspectorOpen: boolean, filterPopupOpen: boolean): maplibregl.PaddingOptions {
  const isXl = typeof window !== 'undefined' && window.innerWidth >= 1280;
  return {
    top: 126,
    bottom: 92,
    left: filterPopupOpen ? 352 : 68,
    right: inspectorOpen ? (isXl ? 452 : 404) : 68,
  };
}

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
  const siteLabelMarkersRef = useRef<maplibregl.Marker[]>([]);
  const provinceBoundsRef = useRef<Record<string, [[number, number], [number, number]]>>({});
  const hoveredProvinceIdRef = useRef<number | null>(null);
  const hasMountedSiteRef = useRef(false);
  const pinInspectModeRef = useRef(false);
  const inspectorOpenRef = useRef(inspectorOpen);
  const filterPopupOpenRef = useRef(filterPopupOpen);
  inspectorOpenRef.current = inspectorOpen;
  filterPopupOpenRef.current = filterPopupOpen;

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
  const mapResetToken = useAppStore((s) => s.mapResetToken);
  const mapFocusToken = useAppStore((s) => s.mapFocusToken);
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
        center: PAKISTAN_CENTER_LNGLAT,
        zoom: PAKISTAN_DEFAULT_ZOOM,
        minZoom: 3.6,
        maxZoom: 16,
        maxBounds: PAKISTAN_MAX_BOUNDS,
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
        // 0. Mask everything outside Pakistan (including Kashmir) so only Pakistan is shown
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
                  'fill-color': '#0d120f',
                  'fill-opacity': 1,
                },
              });
            }
          }
        } catch (err) {
          console.warn('Could not load pakistan_outside_mask.geojson', err);
        }

        // 1. Unified Pakistan Admin-1 boundaries (including Kashmir with uniform styling)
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
                      : adm1 === 'Jammu and Kashmir'
                        ? 'Kashmir'
                        : adm1 === 'Islamabad' || adm1 === 'Siachen Glacier'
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
                  'text-size': 10,
                  'text-letter-spacing': 0.12,
                },
                paint: {
                  'text-color': 'rgba(212, 212, 216, 0.58)',
                  'text-halo-color': 'rgba(13, 18, 15, 0.85)',
                  'text-halo-width': 1.5,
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

        // 2. Mineral Site Markers (clean, crisp 2D cartographic styling)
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

          // Subtle ground shadow beneath each pin
          map.addLayer({
            id: 'site-pin-shadow',
            type: 'circle',
            source: SITES_SOURCE_ID,
            filter: ['!', ['has', 'point_count']],
            paint: {
              'circle-radius': ['case', ['==', ['get', 'selected'], true], 12, 9],
              'circle-color': '#000000',
              'circle-opacity': 0.5,
              'circle-blur': 0.5,
              'circle-translate': [0, 3],
            },
          });

          // Crisp ring highlighting the currently selected site
          map.addLayer({
            id: 'site-selected-ring',
            type: 'circle',
            source: SITES_SOURCE_ID,
            filter: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'selected'], true]],
            paint: {
              'circle-radius': 15,
              'circle-color': 'rgba(72, 168, 90, 0.14)',
              'circle-stroke-width': 2,
              'circle-stroke-color': '#ffffff',
            },
          });

          // Crisp site pin marker
          map.addLayer({
            id: 'site-pins',
            type: 'circle',
            source: SITES_SOURCE_ID,
            filter: ['!', ['has', 'point_count']],
            paint: {
              'circle-radius': ['case', ['==', ['get', 'selected'], true], 9.5, 7.5],
              'circle-color': groupColorExpr,
              'circle-stroke-width': ['case', ['==', ['get', 'selected'], true], 2.8, 2.0],
              'circle-stroke-color': '#ffffff',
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

        // 4. Cluster & pin click + hover preview card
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

        map.on('click', (e) => {
          if (!pinInspectModeRef.current) return;
          const hit = map.queryRenderedFeatures(e.point, {
            layers: ['site-pins', 'site-clusters'],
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

        // Fit full Pakistan + Kashmir centered inside the unobstructed viewport
        map.fitBounds(PAKISTAN_BOUNDS, {
          padding: getViewportPadding(inspectorOpenRef.current, filterPopupOpenRef.current),
          duration: 0,
          maxZoom: 6.2,
        });

        setMapReady(true);
      });
    } catch (err) {
      setMapInitError(
        err instanceof Error ? err.message : 'WebGL map failed to initialize in this browser.',
      );
    }

    return () => {
      for (const m of siteLabelMarkersRef.current) m.remove();
      siteLabelMarkersRef.current = [];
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

    // Render crisp, theme-matched site name labels directly on the map
    for (const marker of siteLabelMarkersRef.current) {
      marker.remove();
    }
    siteLabelMarkersRef.current = [];

    const nextMarkers: maplibregl.Marker[] = [];
    for (const site of sites) {
      if (!hasSiteCoordinates(site)) continue;
      const isSelected = site.id === selectedSiteId;
      const style = getCommodityGroupStyle(site.commodity_group);
      const placement = SITE_LABEL_PLACEMENT[site.id] ?? {
        anchor: 'top' as maplibregl.PositionAnchor,
        offset: [0, 11] as [number, number],
      };

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = isSelected
        ? 'khazana-site-label khazana-site-label--selected'
        : 'khazana-site-label';
      btn.title = `${site.name} (${site.id})`;

      const dot = document.createElement('span');
      dot.className = 'khazana-site-label-dot';
      dot.style.backgroundColor = style.color;

      const text = document.createElement('span');
      text.textContent = site.name;

      btn.appendChild(dot);
      btn.appendChild(text);
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        selectSite(site.id);
      });

      const marker = new maplibregl.Marker({
        element: btn,
        anchor: placement.anchor,
        offset: placement.offset,
      })
        .setLngLat(toMapLibreLngLat({ lat: site.lat, lon: site.lon }))
        .addTo(map);
      nextMarkers.push(marker);
    }
    siteLabelMarkersRef.current = nextMarkers;
  }, [sites, selectedSiteId, mapReady, selectSite]);

  // Smoothly re-center map when left filter popup or right inspector toggles
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (!selectedSite && !selectedProvince) {
      map.fitBounds(PAKISTAN_BOUNDS, {
        padding: getViewportPadding(inspectorOpen, filterPopupOpen),
        duration: 420,
        maxZoom: 6.2,
      });
    } else {
      map.easeTo({
        padding: getViewportPadding(inspectorOpen, filterPopupOpen),
        duration: 380,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inspectorOpen, filterPopupOpen, mapReady]);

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
      const vp = getViewportPadding(inspectorOpenRef.current, filterPopupOpenRef.current);
      map.fitBounds(bbox, {
        padding: {
          top: (vp.top ?? 0) + 24,
          bottom: (vp.bottom ?? 0) + 24,
          left: (vp.left ?? 0) + 24,
          right: (vp.right ?? 0) + 24,
        },
        duration: 850,
        maxZoom: 7.6,
      });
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

  // Reset map overview when triggered by AI agent control_map tool
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || mapResetToken === 0) return;
    map.fitBounds(PAKISTAN_BOUNDS, {
      padding: getViewportPadding(inspectorOpenRef.current, filterPopupOpenRef.current),
      duration: 750,
      maxZoom: 6.2,
    });
  }, [mapResetToken, mapReady]);

  // Fly smoothly to newly selected site (or PK005's cached analysis overlay)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !selectedSite) return;
    if (!hasMountedSiteRef.current) {
      hasMountedSiteRef.current = true;
      return;
    }
    const padding = getViewportPadding(inspectorOpenRef.current, filterPopupOpenRef.current);
    if (hasSiteCoordinates(selectedSite)) {
      map.flyTo({
        center: toMapLibreLngLat({ lat: selectedSite.lat, lon: selectedSite.lon }),
        zoom: Math.max(map.getZoom(), 9.4),
        padding,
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
        padding,
        speed: 1.15,
        curve: 1.35,
        essential: true,
      });
    }
  }, [selectedSite, activeOverlay, mapReady, mapFocusToken]);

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
    mapRef.current?.fitBounds(PAKISTAN_BOUNDS, {
      padding: getViewportPadding(inspectorOpenRef.current, filterPopupOpenRef.current),
      duration: 750,
      maxZoom: 6.2,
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
                {sites.length} occurrences · Click any site marker to inspect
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
