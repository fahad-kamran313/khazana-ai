/**
 * Chat session id. Created once per browser tab and kept in sessionStorage so a page
 * reload keeps the same thread (the backend stores history per session and site).
 */
const STORAGE_KEY = 'khazana.session_id';
let cachedSessionId: string | null = null;

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/** Forget the session so the next account starts its own threads. */
export function resetSession(): void {
  cachedSessionId = null;
  try {
    globalThis.sessionStorage?.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function getSessionId(): string {
  if (cachedSessionId) return cachedSessionId;
  try {
    const stored = globalThis.sessionStorage?.getItem(STORAGE_KEY);
    if (stored && stored.length > 0 && stored.length <= 128) {
      cachedSessionId = stored;
      return stored;
    }
  } catch {
    // sessionStorage unavailable (private mode, tests); fall through
  }
  cachedSessionId = generateUuid();
  try {
    globalThis.sessionStorage?.setItem(STORAGE_KEY, cachedSessionId);
  } catch {
    // ignore
  }
  return cachedSessionId;
}
