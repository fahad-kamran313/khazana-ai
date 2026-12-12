import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Crosshair, Map as MapIcon, Minus, Plus, RotateCcw } from 'lucide-react';
import { hasSiteCoordinates, type Locality, type Site } from '../../types/contract';
import {
  PAKISTAN_CENTER_LNGLAT,
  PAKISTAN_DEFAULT_ZOOM,
  boundsToMapLibreCoordinates,
  isWithinPakistanBounds,
  toMapLibreLngLat,
  type LngLatBounds,
} from '../../lib/coordinates';
import { COMMODITY_GROUP_STYLES, FALLBACK_COMMODITY_GROUP_STYLE } from '../../lib/commodityStyles';
import { formatCommodity, normalizeProvinceName } from '../../lib/formatters';
import { OFFLINE_MANIFEST } from '../../api/offlineManifest';
import { useAppStore } from '../../store/useAppStore';
import type { MapOverlay } from '../../lib/mapOverlays';
import { MapLayersPanel } from './MapLayersPanel';

interface PakistanMapProps {
  sites: Site[];
  /** Layer images for every site, bottom to top. */
  overlays: MapOverlay[];
  boundaries: GeoJSON.FeatureCollection<GeoJSON.Polygon>;
  /** Localities of the selected site. */
  localities: Locality[];
  /** Area of the current selection, or null when nothing is selected. */
  focusBounds: LngLatBounds | null;
  filterPopupOpen: boolean;
}

type BasemapStyle = 'satellite' | 'dark';

// Text layers live on their own sources: if the glyph server is unreachable, only names are
// lost and the pins, borders and boundaries still draw.
const SITES_SOURCE_ID = 'mineral-sites';
const SITES_TEXT_SOURCE_ID = 'mineral-sites-text';
const PROVINCES_SOURCE_ID = 'pakistan-provinces';
const PROVINCES_TEXT_SOURCE_ID = 'pakistan-provinces-text';
const BOUNDARIES_SOURCE_ID = 'analysis-boundaries';
const BOUNDARIES_TEXT_SOURCE_ID = 'analysis-boundaries-text';
const LOCALITIES_SOURCE_ID = 'site-localities';
const LOCALITIES_TEXT_SOURCE_ID = 'site-localities-text';
const OUTSIDE_MASK_SOURCE_ID = 'pakistan-outside-mask';
const POINT_SOURCE_ID = 'inspect-point';
const OVERLAY_PREFIX = 'overlay:';
const FEATURE_LAYERS = {
  showBoundaries: ['boundary-casing', 'boundary-line', 'boundary-preview', 'boundary-labels'],
  showProvinces: ['province-fill', 'province-outline'],
  showLabels: ['province-labels', 'site-labels', 'locality-labels'],
} as const;
const CLUSTER_OPTIONS = { cluster: true, clusterMaxZoom: 5, clusterRadius: 30 } as const;
const PAKISTAN_BOUNDS: LngLatBounds = [[60.87, 23.69], [79.31, 37.08]];
// Wide enough that the whole country, Kashmir included, can be centred between the side panels.
const PAKISTAN_MAX_BOUNDS: LngLatBounds = [[36.0, 8.0], [110.0, 50.0]];
const BRAND = '#2BB3A3';
const APP_BG = '#0e1116';
const LABEL_TEXT = 'rgba(255, 255, 255, 0.92)';
const LABEL_HALO = 'rgba(14, 17, 22, 0.9)';

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

/** Space covered by the floating panels, reduced on small windows so a fit is always possible. */
function getViewportPadding(map: maplibregl.Map, filterPopupOpen: boolean, layersOpen: boolean) {
  const { clientWidth: width, clientHeight: height } = map.getContainer();
  const left = (filterPopupOpen ? 300 : 0) + (layersOpen ? 284 : 24);
  const right = 440;
  const scale = Math.min(1, Math.max(0, width - 220) / (left + right));
  const vertical = Math.min(64, height / 6);
  return { top: vertical + 16, bottom: vertical - 24 > 0 ? vertical - 24 : 0, left: left * scale, right: right * scale };
}

/** Centroid of the largest polygon, so a multi-part province gets a single name. */
function labelPoint(geom: GeoJSON.Geometry): [number, number] | null {
  const polygons = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
  let best: { area: number; point: [number, number] } | null = null;
  for (const polygon of polygons) {
    const ring = polygon[0] ?? [];
    let area = 0;
    let x = 0;
    let y = 0;
    for (let i = 0; i < ring.length - 1; i += 1) {
      const [x1 = 0, y1 = 0] = ring[i] ?? [];
      const [x2 = 0, y2 = 0] = ring[i + 1] ?? [];
      const cross = x1 * y2 - x2 * y1;
      area += cross;
      x += (x1 + x2) * cross;
      y += (y1 + y2) * cross;
    }
    if (area !== 0 && (!best || Math.abs(area) > best.area)) {
      best = { area: Math.abs(area), point: [x / (3 * area), y / (3 * area)] };
    }
  }
  return best?.point ?? null;
}

function buildLocalitiesGeoJson(localities: Locality[]): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: localities.filter(hasSiteCoordinates).map((loc) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: toMapLibreLngLat(loc) },
      properties: { id: loc.id, name: loc.name },
    })),
  };
}

function computeFeatureBbox(geom: GeoJSON.Geometry): LngLatBounds | null {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  const visit = (node: unknown) => {
    if (!Array.isArray(node)) return;
    if (typeof node[0] === 'number' && typeof node[1] === 'number') {
      minLon = Math.min(minLon, node[0]);
      maxLon = Math.max(maxLon, node[0]);
      minLat = Math.min(minLat, node[1]);
      maxLat = Math.max(maxLat, node[1]);
      return;
    }
    for (const child of node) visit(child);
  };
  if ('coordinates' in geom) visit(geom.coordinates);
  if (!Number.isFinite(minLon)) return null;
  return [[minLon, minLat], [maxLon, maxLat]];
}

function buildSitesGeoJson(sites: Site[], selectedSiteId: string | null): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: sites.filter(hasSiteCoordinates).map((site, idx) => ({
      type: 'Feature',
      id: idx + 1,
      geometry: { type: 'Point', coordinates: toMapLibreLngLat({ lat: site.lat, lon: site.lon }) },
      properties: {
        id: site.id,
        name: site.name,
        commodity_label: formatCommodity(site.commodity),
        commodity_group: site.commodity_group,
        province: site.province,
        selected: site.id === selectedSiteId,
      },
    })),
  };
}

const GROUP_COLOR_EXPR: maplibregl.DataDrivenPropertyValueSpecification<string> = [
  'match',
  ['get', 'commodity_group'],
  'metal', COMMODITY_GROUP_STYLES.metal.color,
  'industrial', COMMODITY_GROUP_STYLES.industrial.color,
  'energy', COMMODITY_GROUP_STYLES.energy.color,
  'gemstone', COMMODITY_GROUP_STYLES.gemstone.color,
  FALLBACK_COMMODITY_GROUP_STYLE.color,
];

export function PakistanMap({ sites, overlays, boundaries, localities, focusBounds, filterPopupOpen }: PakistanMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const provinceBoundsRef = useRef<Record<string, LngLatBounds>>({});
  const hoveredProvinceIdRef = useRef<number | null>(null);
  const pinInspectModeRef = useRef(false);
  const [mapReady, setMapReady] = useState(false);
  const [mapInitError, setMapInitError] = useState<string | null>(null);
  const [basemap, setBasemap] = useState<BasemapStyle>('satellite');
  const [pinInspectMode, setPinInspectMode] = useState(false);
  const [layersOpen, setLayersOpen] = useState(true);
  pinInspectModeRef.current = pinInspectMode;

  const selectedSiteId = useAppStore((s) => s.selectedSiteId);
  const selectedProvince = useAppStore((s) => s.selectedProvince);
  const unmappedPoint = useAppStore((s) => s.unmappedPoint);
  const layerOpacity = useAppStore((s) => s.layerOpacity);
  const showBoundaries = useAppStore((s) => s.showBoundaries);
  const showProvinces = useAppStore((s) => s.showProvinces);
  const showLabels = useAppStore((s) => s.showLabels);
  const mapResetToken = useAppStore((s) => s.mapResetToken);
  const mapFocusToken = useAppStore((s) => s.mapFocusToken);
  const selectSite = useAppStore((s) => s.selectSite);
  const setUnmappedPoint = useAppStore((s) => s.setUnmappedPoint);
  const setSelectedLocality = useAppStore((s) => s.setSelectedLocality);

  const fit = (bounds: LngLatBounds, maxZoom: number, duration: number) => {
    const map = mapRef.current;
    if (map) map.fitBounds(bounds, { padding: getViewportPadding(map, filterPopupOpen, layersOpen), maxZoom, duration, essential: true });
  };

  // ---- initialise map once ---------------------------------------------------------
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    let disposed = false;
    try {
      const map = new maplibregl.Map({
        container: containerRef.current,
        style: {
          version: 8,
          glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
          sources: {
            'satellite-basemap': {
              type: 'raster',
              tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
              tileSize: 256,
              attribution: '&copy; Esri, Maxar, Earthstar Geographics',
            },
            'dark-basemap': {
              type: 'raster',
              tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}'],
              tileSize: 256,
              attribution: '&copy; Esri, HERE, Garmin, OpenStreetMap contributors',
            },
          },
          layers: [
            { id: 'canvas-bg', type: 'background', paint: { 'background-color': APP_BG } },
            { id: 'satellite-basemap-layer', type: 'raster', source: 'satellite-basemap', layout: { visibility: 'visible' }, paint: { 'raster-saturation': -0.15, 'raster-brightness-max': 0.95 } },
            { id: 'dark-basemap-layer', type: 'raster', source: 'dark-basemap', layout: { visibility: 'none' } },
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
      if (import.meta.env.DEV) {
        (window as Window & { __khazanaMap?: maplibregl.Map }).__khazanaMap = map;
      }

      const hoverPopup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 14, className: 'map-popup' });
      popupRef.current = hoverPopup;

      // Not 'load': that waits for every satellite tile, which is slow on a weak connection.
      map.once('style.load', async () => {
       try {
        // Mask everything outside Pakistan.
        try {
          const res = await fetch(OFFLINE_MANIFEST.outsideMaskUrl);
          if (res.ok) {
            const data = (await res.json()) as GeoJSON.FeatureCollection;
            if (disposed) return;
            map.addSource(OUTSIDE_MASK_SOURCE_ID, { type: 'geojson', data });
            map.addLayer({ id: 'outside-mask', type: 'fill', source: OUTSIDE_MASK_SOURCE_ID, paint: { 'fill-color': APP_BG, 'fill-opacity': 1 } });
          }
        } catch (err) {
          console.warn('Outside-Pakistan mask not loaded', err);
        }

        // Province boundaries.
        try {
          const res = await fetch(OFFLINE_MANIFEST.boundariesUrl);
          if (res.ok) {
            const raw = (await res.json()) as GeoJSON.FeatureCollection;
            if (disposed) return;
            const features: GeoJSON.Feature[] = raw.features.map((feat, idx) => {
              const adm1 = String(feat.properties?.adm1_name ?? '');
              const shortLabel =
                adm1 === 'Khyber Pakhtunkhwa' ? 'KP'
                : adm1 === 'Gilgit Baltistan' ? 'GB'
                : adm1 === 'Azad Kashmir' ? 'AJK'
                : adm1 === 'Jammu and Kashmir' ? 'Kashmir'
                : adm1 === 'Islamabad' || adm1 === 'Siachen Glacier' ? ''
                : adm1;
              const bbox = computeFeatureBbox(feat.geometry);
              if (bbox && adm1) provinceBoundsRef.current[normalizeProvinceName(adm1)] = bbox;
              return { ...feat, id: idx + 1, properties: { ...feat.properties, short_label: shortLabel } };
            });

            map.addSource(PROVINCES_SOURCE_ID, { type: 'geojson', data: { type: 'FeatureCollection', features } });
            map.addLayer({
              id: 'province-fill',
              type: 'fill',
              source: PROVINCES_SOURCE_ID,
              paint: {
                'fill-color': '#ffffff',
                'fill-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 0.1, 0.0],
              },
            });
            map.addLayer({
              id: 'province-outline',
              type: 'line',
              source: PROVINCES_SOURCE_ID,
              paint: { 'line-color': 'rgba(255, 255, 255, 0.8)', 'line-width': ['case', ['boolean', ['feature-state', 'hover'], false], 1.8, 1.1] },
            });
            const labels = features.flatMap((feat): GeoJSON.Feature[] => {
              const point = feat.properties?.short_label ? labelPoint(feat.geometry) : null;
              return point ? [{ type: 'Feature', geometry: { type: 'Point', coordinates: point }, properties: feat.properties }] : [];
            });
            map.addSource(PROVINCES_TEXT_SOURCE_ID, { type: 'geojson', data: { type: 'FeatureCollection', features: labels } });
            map.addLayer({
              id: 'province-labels',
              type: 'symbol',
              source: PROVINCES_TEXT_SOURCE_ID,
              layout: { 'text-field': ['get', 'short_label'], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-letter-spacing': 0.08 },
              paint: { 'text-color': 'rgba(255, 255, 255, 0.7)', 'text-halo-color': LABEL_HALO, 'text-halo-width': 1.2 },
            });

            map.on('mousemove', 'province-fill', (e) => {
              const id = typeof e.features?.[0]?.id === 'number' ? (e.features[0].id as number) : null;
              if (hoveredProvinceIdRef.current !== null && hoveredProvinceIdRef.current !== id) {
                map.setFeatureState({ source: PROVINCES_SOURCE_ID, id: hoveredProvinceIdRef.current }, { hover: false });
              }
              if (id !== null) {
                hoveredProvinceIdRef.current = id;
                map.setFeatureState({ source: PROVINCES_SOURCE_ID, id }, { hover: true });
              }
            });
            map.on('mouseleave', 'province-fill', () => {
              if (hoveredProvinceIdRef.current !== null) {
                map.setFeatureState({ source: PROVINCES_SOURCE_ID, id: hoveredProvinceIdRef.current }, { hover: false });
                hoveredProvinceIdRef.current = null;
              }
            });
          }
        } catch (err) {
          console.warn('Province boundaries not loaded', err);
        }

        if (disposed) return;

        // Boundaries of the analysed areas. Layer images are inserted below 'boundary-fill'.
        map.addSource(BOUNDARIES_SOURCE_ID, { type: 'geojson', data: EMPTY });
        map.addSource(BOUNDARIES_TEXT_SOURCE_ID, { type: 'geojson', data: EMPTY });
        map.addLayer({ id: 'boundary-fill', type: 'fill', source: BOUNDARIES_SOURCE_ID, paint: { 'fill-color': '#000000', 'fill-opacity': 0 } });
        map.addLayer({
          id: 'boundary-casing',
          type: 'line',
          source: BOUNDARIES_SOURCE_ID,
          filter: ['!', ['get', 'preview']],
          paint: { 'line-color': APP_BG, 'line-opacity': 0.7, 'line-width': ['case', ['get', 'selected'], 5, 3.5] },
        });
        map.addLayer({
          id: 'boundary-line',
          type: 'line',
          source: BOUNDARIES_SOURCE_ID,
          filter: ['!', ['get', 'preview']],
          paint: { 'line-color': ['case', ['get', 'selected'], BRAND, '#ffffff'], 'line-width': ['case', ['get', 'selected'], 2.5, 1.5] },
        });
        map.addLayer({
          id: 'boundary-preview',
          type: 'line',
          source: BOUNDARIES_SOURCE_ID,
          filter: ['get', 'preview'],
          paint: { 'line-color': BRAND, 'line-width': 2, 'line-dasharray': [2, 2] },
        });
        map.addLayer({
          id: 'boundary-labels',
          type: 'symbol',
          source: BOUNDARIES_TEXT_SOURCE_ID,
          minzoom: 8,
          filter: ['get', 'selected'],
          layout: { 'symbol-placement': 'line', 'symbol-spacing': 600, 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-offset': [0, -1.2] },
          paint: { 'text-color': LABEL_TEXT, 'text-halo-color': LABEL_HALO, 'text-halo-width': 1.4 },
        });

        // Localities of the selected site.
        map.addSource(LOCALITIES_SOURCE_ID, { type: 'geojson', data: EMPTY });
        map.addSource(LOCALITIES_TEXT_SOURCE_ID, { type: 'geojson', data: EMPTY });
        map.addLayer({
          id: 'locality-pins',
          type: 'circle',
          source: LOCALITIES_SOURCE_ID,
          paint: { 'circle-radius': 5, 'circle-color': APP_BG, 'circle-stroke-width': 2, 'circle-stroke-color': '#ffffff' },
        });
        map.addLayer({
          id: 'locality-labels',
          type: 'symbol',
          source: LOCALITIES_TEXT_SOURCE_ID,
          layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-anchor': 'top', 'text-offset': [0, 0.8], 'text-optional': true },
          paint: { 'text-color': LABEL_TEXT, 'text-halo-color': LABEL_HALO, 'text-halo-width': 1.4 },
        });

        // Sites: clustered pins plus collision-aware labels.
        map.addSource(SITES_SOURCE_ID, { type: 'geojson', data: EMPTY, ...CLUSTER_OPTIONS });
        map.addSource(SITES_TEXT_SOURCE_ID, { type: 'geojson', data: EMPTY, ...CLUSTER_OPTIONS });
        map.addLayer({
          id: 'site-clusters',
          type: 'circle',
          source: SITES_SOURCE_ID,
          filter: ['has', 'point_count'],
          paint: { 'circle-color': BRAND, 'circle-radius': ['step', ['get', 'point_count'], 14, 5, 18, 10, 22], 'circle-stroke-width': 2, 'circle-stroke-color': '#ffffff' },
        });
        map.addLayer({
          id: 'site-cluster-count',
          type: 'symbol',
          source: SITES_TEXT_SOURCE_ID,
          filter: ['has', 'point_count'],
          layout: { 'text-field': '{point_count_abbreviated}', 'text-font': ['Noto Sans Regular'], 'text-size': 11 },
          paint: { 'text-color': '#07201C' },
        });
        map.addLayer({
          id: 'site-selected-ring',
          type: 'circle',
          source: SITES_SOURCE_ID,
          filter: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'selected'], true]],
          paint: { 'circle-radius': 13, 'circle-color': 'rgba(43, 179, 163, 0.2)', 'circle-stroke-width': 2, 'circle-stroke-color': BRAND },
        });
        map.addLayer({
          id: 'site-pins',
          type: 'circle',
          source: SITES_SOURCE_ID,
          filter: ['!', ['has', 'point_count']],
          paint: {
            'circle-radius': ['case', ['==', ['get', 'selected'], true], 7.5, 6],
            'circle-color': GROUP_COLOR_EXPR,
            'circle-stroke-width': 2,
            'circle-stroke-color': '#ffffff',
          },
        });
        map.addLayer({
          id: 'site-labels',
          type: 'symbol',
          source: SITES_TEXT_SOURCE_ID,
          filter: ['!', ['has', 'point_count']],
          layout: {
            'text-field': ['get', 'name'],
            'text-font': ['Noto Sans Regular'],
            'text-size': 11,
            'text-variable-anchor': ['top', 'bottom', 'left', 'right'],
            'text-radial-offset': 0.9,
            'text-justify': 'auto',
            'text-optional': true,
          },
          paint: { 'text-color': LABEL_TEXT, 'text-halo-color': LABEL_HALO, 'text-halo-width': 1.4 },
        });

        // Custom inspection point.
        map.addSource(POINT_SOURCE_ID, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({
          id: 'inspect-point-ring',
          type: 'circle',
          source: POINT_SOURCE_ID,
          paint: { 'circle-radius': 9, 'circle-color': 'rgba(43, 179, 163, 0.25)', 'circle-stroke-width': 2, 'circle-stroke-color': BRAND },
        });

        // Interactions.
        map.on('click', 'site-clusters', (e) => {
          const cluster = map.queryRenderedFeatures(e.point, { layers: ['site-clusters'] })[0];
          if (!cluster || cluster.geometry.type !== 'Point') return;
          const coords = cluster.geometry.coordinates as [number, number];
          const clusterId = cluster.properties?.cluster_id as number | undefined;
          const source = map.getSource(SITES_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
          if (source && clusterId !== undefined) {
            source.getClusterExpansionZoom(clusterId).then((zoom) => {
              map.flyTo({ center: coords, zoom: Math.min(zoom + 0.5, 11), essential: true });
            });
          }
        });

        const selectFeature = (e: maplibregl.MapLayerMouseEvent) => {
          const id = e.features?.[0]?.properties?.id;
          if (typeof id === 'string') selectSite(id);
        };
        map.on('click', 'site-pins', selectFeature);
        map.on('click', 'site-labels', selectFeature);
        map.on('click', 'locality-pins', (e) => {
          const id = e.features?.[0]?.properties?.id;
          if (typeof id === 'string') setSelectedLocality(id);
        });
        // Clicking inside an analysed area selects its site.
        map.on('click', 'boundary-fill', (e) => {
          if (pinInspectModeRef.current) return;
          if (map.queryRenderedFeatures(e.point, { layers: ['site-pins', 'site-clusters', 'locality-pins'] }).length > 0) return;
          const id = e.features?.[0]?.properties?.site_id;
          if (typeof id === 'string' && id !== useAppStore.getState().selectedSiteId) selectSite(id);
        });

        map.on('click', (e) => {
          if (!pinInspectModeRef.current) return;
          if (map.queryRenderedFeatures(e.point, { layers: ['site-pins', 'site-clusters', 'site-labels'] }).length > 0) return;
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
          const wrapper = document.createElement('div');
          const title = document.createElement('div');
          title.className = 'tooltip-title';
          title.textContent = String(feat.properties?.name ?? '');
          const meta = document.createElement('div');
          meta.className = 'tooltip-meta';
          meta.textContent = `${String(feat.properties?.commodity_label ?? '')} · ${String(feat.properties?.province ?? '')}`;
          wrapper.append(title, meta);
          hoverPopup.setLngLat(feat.geometry.coordinates as [number, number]).setDOMContent(wrapper).addTo(map);
        });
        map.on('mouseleave', 'site-pins', () => {
          map.getCanvas().style.cursor = pinInspectModeRef.current ? 'crosshair' : '';
          hoverPopup.remove();
        });

        setMapReady(true);
       } catch (err) {
        if (disposed) return;
        console.error('Map layer setup failed', err);
        setMapInitError(err instanceof Error ? err.message : 'Map layers failed to initialise.');
       }
      });
    } catch (err) {
      setMapInitError(err instanceof Error ? err.message : 'The map could not be initialised in this browser.');
    }

    return () => {
      disposed = true;
      popupRef.current?.remove();
      mapRef.current?.remove();
      mapRef.current = null;
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- basemap and cursor -----------------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    map.setLayoutProperty('satellite-basemap-layer', 'visibility', basemap === 'satellite' ? 'visible' : 'none');
    map.setLayoutProperty('dark-basemap-layer', 'visibility', basemap === 'dark' ? 'visible' : 'none');
  }, [basemap, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    map.getCanvas().style.cursor = pinInspectMode ? 'crosshair' : '';
  }, [pinInspectMode, mapReady]);

  // ---- data ------------------------------------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const data = buildSitesGeoJson(sites, selectedSiteId);
    for (const id of [SITES_SOURCE_ID, SITES_TEXT_SOURCE_ID]) (map.getSource(id) as maplibregl.GeoJSONSource).setData(data);
  }, [sites, selectedSiteId, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    for (const id of [BOUNDARIES_SOURCE_ID, BOUNDARIES_TEXT_SOURCE_ID]) (map.getSource(id) as maplibregl.GeoJSONSource).setData(boundaries);
  }, [boundaries, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const data = buildLocalitiesGeoJson(localities);
    for (const id of [LOCALITIES_SOURCE_ID, LOCALITIES_TEXT_SOURCE_ID]) (map.getSource(id) as maplibregl.GeoJSONSource).setData(data);
  }, [localities, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const visible = { showBoundaries, showProvinces, showLabels };
    for (const [feature, layerIds] of Object.entries(FEATURE_LAYERS)) {
      for (const id of layerIds) {
        if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visible[feature as keyof typeof visible] ? 'visible' : 'none');
      }
    }
  }, [showBoundaries, showProvinces, showLabels, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const source = map.getSource(POINT_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    source?.setData({
      type: 'FeatureCollection',
      features: unmappedPoint ? [{ type: 'Feature', geometry: { type: 'Point', coordinates: toMapLibreLngLat(unmappedPoint) }, properties: {} }] : [],
    });
  }, [unmappedPoint, mapReady]);

  // ---- viewport ----------------------------------------------------------------------------
  // Keep the selection, else the chosen province, else all of Pakistan inside the free area.
  const provinceBounds = selectedProvince ? provinceBoundsRef.current[normalizeProvinceName(selectedProvince)] ?? null : null;
  const focusKey = JSON.stringify(focusBounds);
  const wasFocusedRef = useRef(false);

  useEffect(() => {
    if (!mapReady) return;
    if (focusBounds) fit(focusBounds, 12, 900);
    else if (provinceBounds) fit(provinceBounds, 7.6, 800);
    else if (!wasFocusedRef.current) fit(PAKISTAN_BOUNDS, 6.2, 400);
    wasFocusedRef.current = Boolean(focusBounds);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey, mapFocusToken, selectedProvince, filterPopupOpen, layersOpen, mapReady]);

  useEffect(() => {
    if (mapReady && mapResetToken > 0) fit(PAKISTAN_BOUNDS, 6.2, 700);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapResetToken, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !map.getLayer('province-fill')) return;
    const hovered: maplibregl.ExpressionSpecification = ['boolean', ['feature-state', 'hover'], false];
    if (!selectedProvince) {
      map.setPaintProperty('province-fill', 'fill-opacity', ['case', hovered, 0.1, 0]);
      return;
    }
    const matchName = selectedProvince === 'Gilgit-Baltistan' ? 'Gilgit Baltistan' : selectedProvince;
    map.setPaintProperty('province-fill', 'fill-opacity', ['case', ['==', ['get', 'adm1_name'], matchName], 0.14, 0]);
  }, [selectedProvince, mapReady]);

  // ---- layer images on every site ---------------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const wanted = new Set(overlays.map((o) => OVERLAY_PREFIX + o.key));
    for (const layer of map.getStyle().layers) {
      if (layer.id.startsWith(OVERLAY_PREFIX) && !wanted.has(layer.id)) {
        map.removeLayer(layer.id);
        map.removeSource(layer.id);
      }
    }
    // Bottom to top: moving each layer directly under the boundaries leaves the last on top.
    for (const overlay of overlays) {
      const id = OVERLAY_PREFIX + overlay.key;
      if (map.getLayer(id)) {
        map.moveLayer(id, 'boundary-fill');
        continue;
      }
      map.addSource(id, { type: 'image', url: overlay.imageUrl, coordinates: boundsToMapLibreCoordinates(overlay.bounds) });
      map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-opacity': layerOpacity[overlay.type], 'raster-fade-duration': 0 } }, 'boundary-fill');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlays, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    for (const overlay of overlays) {
      const id = OVERLAY_PREFIX + overlay.key;
      if (map.getLayer(id)) map.setPaintProperty(id, 'raster-opacity', layerOpacity[overlay.type]);
    }
  }, [layerOpacity, overlays, mapReady]);

  useEffect(() => {
    if (!pinInspectMode) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setPinInspectMode(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pinInspectMode]);

  return (
    <main className="relative h-full w-full" data-testid="pakistan-map">
      {mapInitError ? (
        <div className="flex h-full w-full items-center justify-center p-8 text-center text-sm text-ink-700">{mapInitError}</div>
      ) : (
        <div ref={containerRef} className={`h-full w-full transition-opacity duration-500 ${mapReady ? 'opacity-100' : 'opacity-0'}`} />
      )}

      {/* Map controls */}
      <div className="pointer-events-auto absolute bottom-4 right-[404px] z-10 flex flex-col gap-2">
        <div className="panel flex flex-col overflow-hidden">
          <button type="button" onClick={() => mapRef.current?.zoomIn({ duration: 200 })} aria-label="Zoom in" className="flex h-8 w-8 items-center justify-center text-ink-700 hover:bg-surface-muted">
            <Plus className="h-4 w-4" />
          </button>
          <button type="button" onClick={() => mapRef.current?.zoomOut({ duration: 200 })} aria-label="Zoom out" className="flex h-8 w-8 items-center justify-center border-t border-line text-ink-700 hover:bg-surface-muted">
            <Minus className="h-4 w-4" />
          </button>
          <button type="button" onClick={() => fit(PAKISTAN_BOUNDS, 6.2, 700)} aria-label="Reset view to Pakistan" title="Reset view" className="flex h-8 w-8 items-center justify-center border-t border-line text-ink-700 hover:bg-surface-muted">
            <RotateCcw className="h-4 w-4" />
          </button>
        </div>
        <div className="panel flex flex-col overflow-hidden">
          <button
            type="button"
            onClick={() => setBasemap(basemap === 'satellite' ? 'dark' : 'satellite')}
            data-testid="basemap-toggle"
            aria-label={basemap === 'satellite' ? 'Switch to plain basemap' : 'Switch to satellite imagery'}
            title={basemap === 'satellite' ? 'Plain basemap' : 'Satellite imagery'}
            className={`flex h-8 w-8 items-center justify-center hover:bg-surface-muted ${basemap === 'satellite' ? 'text-brand' : 'text-ink-700'}`}
          >
            <MapIcon className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setPinInspectMode((v) => !v)}
            aria-pressed={pinInspectMode}
            aria-label="Inspect a custom coordinate"
            title={pinInspectMode ? 'Click on the map to choose a point (Esc to cancel)' : 'Inspect a custom coordinate'}
            className={`flex h-8 w-8 items-center justify-center border-t border-line hover:bg-surface-muted ${pinInspectMode ? 'bg-brand-soft text-brand' : 'text-ink-700'}`}
          >
            <Crosshair className="h-4 w-4" />
          </button>
        </div>
      </div>

      {pinInspectMode ? (
        <div className="pointer-events-none absolute left-1/2 top-16 z-10 -translate-x-1/2 rounded-md border border-line bg-surface px-3 py-1.5 text-xs text-ink-700 shadow-panel">
          Click anywhere inside Pakistan to analyse that point
        </div>
      ) : null}

      <div className={`pointer-events-none absolute bottom-4 top-3 z-10 flex flex-col justify-end [&>*]:pointer-events-auto ${filterPopupOpen ? 'left-[312px]' : 'left-3'}`}>
        <MapLayersPanel overlays={overlays} selectedSiteId={selectedSiteId} isOpen={layersOpen} onToggleOpen={() => setLayersOpen((v) => !v)} />
      </div>
    </main>
  );
}
