import type { OverlayBounds } from '../types/contract';

/**
 * Single coordinate conversion module per Integration Agreement v4 (Section 1.3 & 2.10).
 * API always sends named `lat` and `lon`.
 * GeoJSON and MapLibre GL JS always expect `[lon, lat]`.
 */

export type MapLibreLngLat = [number, number];

export type MapLibreImageCoordinates = [
  [number, number], // top-left: [west, north]
  [number, number], // top-right: [east, north]
  [number, number], // bottom-right: [east, south]
  [number, number], // bottom-left: [west, south]
];

export const PAKISTAN_CENTER_LNGLAT: MapLibreLngLat = [68.8, 30.2];
export const PAKISTAN_DEFAULT_ZOOM = 4.6;

export function toMapLibreLngLat(point: { lat: number; lon: number }): MapLibreLngLat {
  return [point.lon, point.lat];
}

export function boundsToMapLibreCoordinates(bounds: OverlayBounds): MapLibreImageCoordinates {
  return [
    [bounds.west, bounds.north],
    [bounds.east, bounds.north],
    [bounds.east, bounds.south],
    [bounds.west, bounds.south],
  ];
}

export function formatCoordinates(lat: number, lon: number, decimals = 2): string {
  const latDir = lat >= 0 ? 'N' : 'S';
  const lonDir = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(decimals)}° ${latDir}, ${Math.abs(lon).toFixed(decimals)}° ${lonDir}`;
}

export function formatRawCoordinates(lat: number, lon: number): string {
  return `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
}

export function isWithinPakistanBounds(lat: number, lon: number): boolean {
  return lat >= 23 && lat <= 38 && lon >= 60 && lon <= 78;
}

export type LngLatBounds = [[number, number], [number, number]];

const EARTH_RADIUS_KM = 6371.0088;

/** Closed ring of `[lon, lat]` points on a geodesic circle, matching the Earth Engine buffer. */
export function circleRing(center: { lat: number; lon: number }, radiusKm: number, steps = 96): MapLibreLngLat[] {
  const rad = Math.PI / 180;
  const d = radiusKm / EARTH_RADIUS_KM;
  const lat1 = center.lat * rad;
  const lon1 = center.lon * rad;
  const ring: MapLibreLngLat[] = [];
  for (let i = 0; i < steps; i += 1) {
    const bearing = (i / steps) * 2 * Math.PI;
    const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(bearing));
    const lon2 = lon1 + Math.atan2(Math.sin(bearing) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
    ring.push([lon2 / rad, lat2 / rad]);
  }
  ring.push(ring[0]!);
  return ring;
}

export function ringBounds(points: MapLibreLngLat[]): LngLatBounds {
  const lons = points.map((p) => p[0]);
  const lats = points.map((p) => p[1]);
  return [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]];
}
