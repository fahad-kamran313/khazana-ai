import { SCREENING_DISCLAIMER } from '../../types/contract';

export function ScreeningDisclaimer({ compact = false }: { compact?: boolean }) {
  return (
    <p
      data-testid="screening-disclaimer"
      className={`rounded-md border border-warn-line bg-warn-bg font-medium text-warn-text ${compact ? 'px-2 py-1 text-[10px]' : 'px-3 py-1.5 text-[11px]'}`}
    >
      {SCREENING_DISCLAIMER}
    </p>
  );
}
