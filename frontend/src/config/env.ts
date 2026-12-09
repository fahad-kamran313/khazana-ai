export type DataMode = 'live' | 'offline';

/**
 * Only two client environment variables are permitted per Integration Contract v4:
 * - VITE_API_BASE_URL
 * - VITE_DATA_MODE
 * Zero secrets, zero Supabase/LLM/Earth Engine SDK keys.
 */
export function getApiBaseUrl(): string {
  const raw = import.meta.env.VITE_API_BASE_URL;
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return raw.trim().replace(/\/+$/, '');
  }
  return 'http://localhost:8000';
}

export function getInitialDataMode(): DataMode {
  const raw = import.meta.env.VITE_DATA_MODE;
  if (typeof raw === 'string' && raw.trim().toLowerCase() === 'offline') {
    return 'offline';
  }
  return 'live';
}
