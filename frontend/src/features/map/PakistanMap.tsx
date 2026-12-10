import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Crosshair, Globe2, LocateFixed, MapPin, Minus, Plus } from 'lucide-react';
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
import { formatCommodity, normalizeProvinceName } from '../../lib/formatters';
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
  matchProvince?: string;
}

const GEOLOGICAL_BELTS: GeologicalBelt[] = [
  {
    id: 'chagai',
    label: 'Chagai Copper-Gold Belt',
    lngLat: [62.15, 29.15],
    zoom: 7.4,
    color: '#f97316',
    targetSiteId: 'PK001',
    matchProvince: 'Balochistan',
  },
  {
    id: 'muslim-bagh',
    label: 'Muslim Bagh Ophiolite Belt',
    lngLat: [67.9, 30.78],
    zoom: 8.1,
    color: '#38bdf8',
    targetSiteId: 'MB001',
    matchProvince: 'Balochistan',
  },
  {
    id: 'salt-range',
    label: 'Salt Range Industrial Belt',
    lngLat: [72.65, 32.58],
    zoom: 7.6,
    color: '#10b981',
    targetSiteId: 'PK007',
    matchProvince: 'Punjab',
  },
  {
    id: 'thar',
    label: 'Thar Coal Basin',
    lngLat: [70.39, 24.78],
    zoom: 7.8,
    color: '#94a3b8',
    targetSiteId: 'PK009',
    matchProvince: 'Sindh',
  },
  {
    id: 'northern',
    label: 'Swat & Hazara Belt',
    lngLat: [72.9, 34.52],
    zoom: 7.6,
    color: '#e879f9',
    targetSiteId: 'PK010',
    matchProvince: 'Khyber Pakhtunkhwa',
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
    features: sites.filter(hasSiteCoordinates).map((site) => ({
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
  const beltMarkersRef = useRef<maplibregl.Marker[]>([]);
  const provinceBoundsRef = useRef<Record<string, [[number, number], [number, number]]>>({});
  const hoveredProvinceIdRef = useRef<number | null>(null);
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

    let pulseFrameId = 0;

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
              paint: { 'background-color': '#090f1b' },
            },
            {
              id: 'dark-basemap-layer',
              type: 'raster',
              source: 'dark-basemap',
              paint: {
                'raster-opacity': 0.86,
                'raster-brightness-max': 0.62,
                'raster-contrast': 0.24,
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

      const hoverPopup = new maplibregl.Popup({
        closeButton: false,
        closeOnClick: false,
        offset: 12,
        className: 'khazana-map-popup',
      });
      popupRef.current = hoverPopup;

      map.on('load', async () => {
        // 1. Real Pakistan Admin-1 boundaries (7 features incl. GB & AJK, neutral cartographic styling)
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
                    0.16,
                    0.12,
                  ],
                },
              });

              // Crisp outer glow + high-contrast white/silver border matching reference map
              map.addLayer({
                id: 'province-outline-glow',
                type: 'line',
                source: PROVINCES_SOURCE_ID,
                paint: {
                  'line-color': '#94a3b8',
                  'line-width': 3.5,
                  'line-blur': 2.5,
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
                    '#f8fafc',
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
                  'text-size': 12,
                  'text-letter-spacing': 0.05,
                },
                paint: {
                  'text-color': '#e2e8f0',
                  'text-halo-color': '#090f1b',
                  'text-halo-width': 1.8,
                  'text-opacity': 0.86,
                },
              });

              // Smooth province hover animation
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

        // 2. Soft regional geological belt glow zones (2D radial halos)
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
              'circle-radius': ['interpolate', ['linear'], ['zoom'], 4.5, 30, 7, 52],
              'circle-color': ['get', 'color'],
              'circle-opacity': 0.14,
              'circle-blur': 0.65,
            },
          });
        }

        // 3. Sites source with glowing 2D clusters & pulsing selected pin
        if (!map.getSource(SITES_SOURCE_ID)) {
          map.addSource(SITES_SOURCE_ID, {
            type: 'geojson',
            data: buildSitesGeoJson([], null),
            cluster: true,
            clusterMaxZoom: 6.5,
            clusterRadius: 34,
          });

          // Cluster soft outer halo
          map.addLayer({
            id: 'site-clusters-glow',
            type: 'circle',
            source: SITES_SOURCE_ID,
            filter: ['has', 'point_count'],
            paint: {
              'circle-color': [
                'step',
                ['get', 'point_count'],
                '#38bdf8',
                5,
                '#10b981',
                10,
                '#f97316',
              ],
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
              'circle-color': [
                'step',
                ['get', 'point_count'],
                'rgba(14, 116, 144, 0.88)',
                5,
                'rgba(5, 150, 105, 0.88)',
                10,
                'rgba(194, 65, 12, 0.90)',
              ],
              'circle-radius': ['step', ['get', 'point_count'], 14, 5, 17, 10, 20],
              'circle-stroke-width': 1.75,
              'circle-stroke-color': [
                'step',
                ['get', 'point_count'],
                '#7dd3fc',
                5,
                '#6ee7b7',
                10,
                '#fdba74',
              ],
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

          // Animated 2D radar pulse ring for the selected site
          map.addLayer({
            id: 'site-selected-pulse',
            type: 'circle',
            source: SITES_SOURCE_ID,
            filter: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'selected'], true]],
            paint: {
              'circle-radius': 10,
              'circle-color': '#38bdf8',
              'circle-opacity': 0.45,
              'circle-stroke-width': 1.5,
              'circle-stroke-color': '#7dd3fc',
              'circle-stroke-opacity': 0.65,
            },
          });

          map.addLayer({
            id: 'site-pins',
            type: 'circle',
            source: SITES_SOURCE_ID,
            filter: ['!', ['has', 'point_count']],
            paint: {
              'circle-radius': ['case', ['==', ['get', 'selected'], true], 7.2, 5.4],
              // Styled strictly by commodity_group with neutral fallback per Contract v4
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
              'circle-stroke-color': '#090f1b',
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
              'circle-opacity': 0.22,
              'circle-stroke-width': 2,
              'circle-stroke-color': '#38bdf8',
            },
          });
        }

        // 5. Interactive clickable geological belt callout markers (fade out when zoomed in)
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
            offset: [0, -18],
          })
            .setLngLat(belt.lngLat)
            .addTo(map);
          markers.push(marker);
        }
        beltMarkersRef.current = markers;

        const syncBeltVisibility = () => {
          const show = map.getZoom() < 6.4;
          for (const m of beltMarkersRef.current) {
            const el = m.getElement();
            el.style.opacity = show ? '1' : '0';
            el.style.pointerEvents = show ? 'auto' : 'none';
          }
        };
        map.on('zoom', syncBeltVisibility);
        syncBeltVisibility();

        // 6. Smooth 2D radar pulse animation for selected site
        const startTime = performance.now();
        const animatePulse = (now: number) => {
          const elapsed = ((now - startTime) % 1800) / 1800;
          if (map.getLayer('site-selected-pulse')) {
            map.setPaintProperty('site-selected-pulse', 'circle-radius', 8 + elapsed * 14);
            map.setPaintProperty('site-selected-pulse', 'circle-opacity', (1 - elapsed) * 0.42);
            map.setPaintProperty(
              'site-selected-pulse',
              'circle-stroke-opacity',
              (1 - elapsed) * 0.75,
            );
          }
          pulseFrameId = window.requestAnimationFrame(animatePulse);
        };
        pulseFrameId = window.requestAnimationFrame(animatePulse);

        // 7. Cluster & pin click + hover interactions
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

        map.on('mouseenter', 'site-pins', (e) => {
          map.getCanvas().style.cursor = 'pointer';
          const feat = e.features?.[0];
          if (!feat || feat.geometry.type !== 'Point') return;
          const coords = feat.geometry.coordinates as [number, number];
          const name = String(feat.properties?.name ?? '');
          const commodity = formatCommodity(String(feat.properties?.commodity ?? ''));
          const province = String(feat.properties?.province ?? '');
          const verified = Boolean(feat.properties?.verified);

          const wrapper = document.createElement('div');
          wrapper.className = 'khazana-tooltip-inner';
          const title = document.createElement('div');
          title.className = 'khazana-tooltip-title';
          title.textContent = name;
          const meta = document.createElement('div');
          meta.className = 'khazana-tooltip-meta';
          meta.textContent = `${commodity} · ${province} · ${verified ? 'Verified' : 'Unverified'}`;
          wrapper.appendChild(title);
          wrapper.appendChild(meta);

          hoverPopup.setLngLat(coords).setDOMContent(wrapper).addTo(map);
        });

        map.on('mouseleave', 'site-pins', () => {
          map.getCanvas().style.cursor = '';
          hoverPopup.remove();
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
      if (pulseFrameId) window.cancelAnimationFrame(pulseFrameId);
      for (const m of beltMarkersRef.current) m.remove();
      beltMarkersRef.current = [];
      popupRef.current?.remove();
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
        0.16,
        0.12,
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
      0.06,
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

  // Fly smoothly to newly selected site (skip initial mount so national overview frames all of Pakistan)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !selectedSite || !hasSiteCoordinates(selectedSite)) return;
    if (!hasMountedSiteRef.current) {
      hasMountedSiteRef.current = true;
      return;
    }
    map.flyTo({
      center: toMapLibreLngLat({ lat: selectedSite.lat, lon: selectedSite.lon }),
      zoom: Math.max(map.getZoom(), 7.2),
      speed: 1.15,
      curve: 1.35,
      essential: true,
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

      {/* Top-Centre Cartographic Context Pill */}
      <div className="pointer-events-none absolute left-1/2 top-3 z-10 -translate-x-1/2">
        <div className="pointer-events-auto flex items-center gap-2 rounded-md border border-slate-700/80 bg-[#0b111b]/92 px-3 py-1.5 text-xs text-slate-200 shadow-lg backdrop-blur-md">
          {unmappedPoint ? (
            <>
              <Crosshair className="h-3.5 w-3.5 text-sky-400" />
              <span className="font-medium text-sky-200">Unmapped Point</span>
              <span className="text-slate-600">|</span>
              <span className="font-mono text-[11px] text-slate-300 tabular-nums">
                {formatCoordinates(unmappedPoint.lat, unmappedPoint.lon)}
              </span>
            </>
          ) : selectedSite ? (
            <>
              <MapPin className="h-3.5 w-3.5 text-emerald-400" />
              <span className="font-medium text-slate-100">
                {selectedSite.name} · {selectedSite.province}
              </span>
              <span className="text-slate-600">|</span>
              <span className="font-mono text-[11px] text-slate-300 tabular-nums">
                {hasSiteCoordinates(selectedSite)
                  ? formatCoordinates(selectedSite.lat, selectedSite.lon)
                  : 'Coordinates pending'}
              </span>
            </>
          ) : (
            <>
              <Globe2 className="h-3.5 w-3.5 text-sky-400" />
              <span className="font-medium text-slate-100">
                National Overview · {sites.length} Mineral Occurrences
              </span>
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
            title="National overview"
            className="flex h-8 w-8 items-center justify-center text-slate-200 transition-colors hover:bg-slate-800"
          >
            <LocateFixed className="h-4 w-4" />
          </button>
        </div>
      </div>
    </main>
  );
}
