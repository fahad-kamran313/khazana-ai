/**
 * Contract v4 (Section 1.6 & 2.7):
 * session_id is a UUID created by the frontend once per page load.
 */
let cachedSessionId: string | null = null;

export function getSessionId(): string {
  if (cachedSessionId) return cachedSessionId;

  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    cachedSessionId = crypto.randomUUID();
    return cachedSessionId;
  }

  // Fallback RFC4122-like v4 UUID for environments without crypto.randomUUID
  cachedSessionId = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
  return cachedSessionId;
}
