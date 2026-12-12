import { AlertCircle } from 'lucide-react';
import type { ApiErrorCode } from '../../types/contract';

interface ErrorBannerProps {
  code?: ApiErrorCode;
  message: string;
  onRetry?: () => void;
  compact?: boolean;
}

const CODE_TITLES: Record<ApiErrorCode, string> = {
  SITE_NOT_FOUND: 'Site not found',
  INVALID_INPUT: 'Invalid input',
  ANALYSIS_FAILED: 'Analysis failed',
  LLM_UNAVAILABLE: 'Assistant unavailable',
  INTERNAL_ERROR: 'Server error',
  RATE_LIMITED: 'Too many requests',
  UNAUTHENTICATED: 'Sign in needed',
  TIMEOUT: 'Request timed out',
  NETWORK_ERROR: 'Connection failed',
  INVALID_RESPONSE: 'Unexpected response',
};

export function ErrorBanner({ code, message, onRetry, compact = false }: ErrorBannerProps) {
  return (
    <div role="alert" className={`rounded-md border border-danger-line bg-danger-bg text-danger-text ${compact ? 'px-3 py-2' : 'p-3'}`}>
      <div className="flex items-start gap-2">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
        <div className="min-w-0 flex-1 text-xs">
          <p className="font-semibold">{code ? CODE_TITLES[code] : 'Notice'}</p>
          <p className="mt-0.5 leading-relaxed">{message}</p>
          {onRetry ? (
            <button type="button" onClick={onRetry} className="mt-1.5 text-xs font-medium underline underline-offset-2">
              Retry
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
