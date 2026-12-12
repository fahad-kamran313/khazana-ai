export type DataMode = 'live' | 'offline';

/**
 * Client settings. Everything here is public by design, including the Firebase web config,
 * which only identifies the project. Never add Supabase, LLM or Earth Engine keys.
 */
function read(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

export function getApiBaseUrl(): string {
  return (read(import.meta.env.VITE_API_BASE_URL) ?? 'http://localhost:8000').replace(/\/+$/, '');
}

export function getInitialDataMode(): DataMode {
  return read(import.meta.env.VITE_DATA_MODE)?.toLowerCase() === 'offline' ? 'offline' : 'live';
}

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId?: string;
}

/** Null until the Firebase settings are filled in; the sign-in form is then disabled. */
export function getFirebaseConfig(): FirebaseWebConfig | null {
  const apiKey = read(import.meta.env.VITE_FIREBASE_API_KEY);
  const projectId = read(import.meta.env.VITE_FIREBASE_PROJECT_ID);
  if (!apiKey || !projectId) return null;
  const appId = read(import.meta.env.VITE_FIREBASE_APP_ID);
  return {
    apiKey,
    projectId,
    authDomain: read(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN) ?? `${projectId}.firebaseapp.com`,
    ...(appId ? { appId } : {}),
  };
}

/** Local testing against `firebase emulators:start --only auth`. Ignored in production builds. */
export function getAuthEmulatorUrl(): string | null {
  return import.meta.env.DEV ? read(import.meta.env.VITE_FIREBASE_AUTH_EMULATOR_URL) : null;
}
