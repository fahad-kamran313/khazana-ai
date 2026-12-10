import { ShieldAlert } from 'lucide-react';
import { SCREENING_DISCLAIMER } from '../../types/contract';

interface ScreeningDisclaimerProps {
  compact?: boolean;
}

export function ScreeningDisclaimer({ compact = false }: ScreeningDisclaimerProps) {
  return (
    <div
      data-testid="screening-disclaimer"
      className={`flex items-center gap-1.5 rounded-xl border border-amber-400/30 bg-amber-500/10 text-amber-100 print:border-amber-300 print:bg-amber-50 print:text-amber-900 ${
        compact ? 'px-2.5 py-1 text-[10px]' : 'px-3 py-1.5 text-[11px]'
      }`}
    >
      <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-400 print:text-amber-600" />
      <span className="font-medium tracking-tight">{SCREENING_DISCLAIMER}</span>
    </div>
  );
}
