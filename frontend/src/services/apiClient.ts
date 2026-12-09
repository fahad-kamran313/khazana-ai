import { ApiErrorBodySchema, type ApiErrorCode } from '../types/contract';

export type ClientErrorCode = ApiErrorCode | 'NETWORK_ERROR' | 'INVALID_RESPONSE';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: ClientErrorCode;

  constructor(message: string, status: number, code: ClientErrorCode) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
  }
}

export function getApiBaseUrl(): string {
  const raw = import.meta.env.VITE_API_BASE_URL;
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return raw.trim().replace(/\/+$/, '');
  }
  return 'http://localhost:8000';
}

export async function apiFetchJson(
  path: string,
  init?: RequestInit & { timeoutMs?: number },
): Promise<unknown> {
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
  const timeoutMs = init?.timeoutMs ?? 20_000;

  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers ?? {}),
      },
      signal: controller.signal,
    });

    const text = await response.text();
    let parsed: unknown = null;
    if (text.length > 0) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
    }

    if (!response.ok) {
      const errorBody = ApiErrorBodySchema.safeParse(parsed);
      if (errorBody.success) {
        const knownCodes: ReadonlySet<string> = new Set([
          'SITE_NOT_FOUND',
          'INVALID_INPUT',
          'ANALYSIS_FAILED',
          'LLM_UNAVAILABLE',
          'INTERNAL_ERROR',
        ]);
        const code: ClientErrorCode = knownCodes.has(errorBody.data.code)
          ? (errorBody.data.code as ApiErrorCode)
          : 'INTERNAL_ERROR';
        throw new ApiClientError(errorBody.data.error, response.status, code);
      }

      const fallbackCode: ClientErrorCode =
        response.status === 404
          ? 'SITE_NOT_FOUND'
          : response.status === 422
            ? 'INVALID_INPUT'
            : response.status === 503
              ? 'ANALYSIS_FAILED'
              : 'INTERNAL_ERROR';

      throw new ApiClientError(
        `Request failed with HTTP ${response.status}`,
        response.status,
        fallbackCode,
      );
    }

    return parsed;
  } catch (err: unknown) {
    if (err instanceof ApiClientError) {
      throw err;
    }
    throw new ApiClientError(
      'Unable to reach the Khazana AI backend. Offline demo mode is available.',
      0,
      'NETWORK_ERROR',
    );
  } finally {
    globalThis.clearTimeout(timer);
  }
}
