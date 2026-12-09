import { ShieldAlert } from 'lucide-react';
import { SCREENING_DISCLAIMER } from '../../types/contract';

interface ScreeningDisclaimerProps {
  compact?: boolean;
}

export function ScreeningDisclaimer({ compact = false }: ScreeningDisclaimerProps) {
  return (
    <div
      data-testid="screening-disclaimer"
      className={`flex items-center gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 text-amber-200 ${
        compact ? 'px-2 py-1 text-[10px]' : 'px-2.5 py-1.5 text-[11px]'
      }`}
    >
      <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-400" />
      <span className="font-medium tracking-tight">{SCREENING_DISCLAIMER}</span>
    </div>
  );
}
