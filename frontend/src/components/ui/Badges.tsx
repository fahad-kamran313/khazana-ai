import { getCommodityGroupStyle } from '../../lib/commodityStyles';

const BASE = 'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium';

export function VerifiedBadge({ verified }: { verified: boolean }) {
  if (verified) {
    return (
      <span data-testid="verified-badge" className={`${BASE} border-brand-ring bg-brand-soft text-brand`}>
        Verified
      </span>
    );
  }
  return (
    <span data-testid="unverified-badge" className={`${BASE} border-warn-line bg-warn-bg text-warn-text`}>
      Unverified
    </span>
  );
}

export function TierBadge({ tier }: { tier: 1 | 2 | 3 }) {
  return <span className={`${BASE} border-line bg-surface-muted text-ink-700`}>Tier {tier}</span>;
}

export function CommodityGroupBadge({ group }: { group: string }) {
  const style = getCommodityGroupStyle(group);
  return (
    <span className={`${BASE} border-line bg-surface text-ink-700`}>
      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: style.color }} />
      {style.label}
    </span>
  );
}

export function ApproximateLocationNotice() {
  return (
    <p data-testid="approximate-location-notice" className="rounded-md border border-line bg-surface-muted px-2.5 py-1.5 text-[11px] text-ink-700">
      <span className="font-medium text-ink-900">Approximate location.</span> Coordinates mark the
      general area, not a surveyed point.
    </p>
  );
}
