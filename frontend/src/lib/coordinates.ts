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
