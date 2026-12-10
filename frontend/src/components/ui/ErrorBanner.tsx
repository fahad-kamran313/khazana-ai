import { AlertCircle, RefreshCw } from 'lucide-react';
import type { ApiErrorCode } from '../../types/contract';

interface ErrorBannerProps {
  code?: ApiErrorCode;
  message: string;
  onRetry?: () => void;
  compact?: boolean;
}

const CODE_TITLES: Record<ApiErrorCode, string> = {
  SITE_NOT_FOUND: 'Site Not Found',
  INVALID_INPUT: 'Invalid Selection or Input',
  ANALYSIS_FAILED: 'Satellite Analysis Failed',
  LLM_UNAVAILABLE: 'AI Geologist Unavailable',
  INTERNAL_ERROR: 'Service Error',
  TIMEOUT: 'Request Timed Out',
  NETWORK_ERROR: 'Connection Interrupted',
  INVALID_RESPONSE: 'Unexpected API Response',
};

export function ErrorBanner({ code, message, onRetry, compact = false }: ErrorBannerProps) {
  const title = code ? CODE_TITLES[code] : 'Notice';

  return (
    <div
      role="alert"
      className={`rounded-xl border border-amber-200 bg-amber-50 text-amber-950 ${
        compact ? 'px-3 py-2 text-xs' : 'p-3.5 text-xs'
      }`}
    >
      <div className="flex items-start gap-2.5">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-amber-900">{title}</span>
            {code ? (
              <span className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-800">
                {code}
              </span>
            ) : null}
          </div>
          <p className="leading-relaxed text-amber-900/90">{message}</p>
          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="mt-1.5 inline-flex items-center gap-1 rounded-md border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-medium text-amber-900 shadow-sm hover:bg-amber-100/60"
            >
              <RefreshCw className="h-3 w-3" />
              Retry
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
