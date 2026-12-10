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
      className={`rounded-xl border border-amber-400/35 bg-amber-500/12 text-amber-100 backdrop-blur-md ${
        compact ? 'px-3 py-2 text-xs' : 'p-3.5 text-xs'
      }`}
    >
      <div className="flex items-start gap-2.5">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-amber-200">{title}</span>
            {code ? (
              <span className="rounded bg-black/40 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-300">
                {code}
              </span>
            ) : null}
          </div>
          <p className="leading-relaxed text-amber-100/90">{message}</p>
          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="mt-1.5 inline-flex items-center gap-1 rounded-lg border border-amber-400/40 bg-amber-500/20 px-2.5 py-1 text-[11px] font-medium text-amber-100 hover:bg-amber-500/30"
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
