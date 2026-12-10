import { AlertTriangle, CheckCircle2, MapPin } from 'lucide-react';
import { getCommodityGroupStyle } from '../../lib/commodityStyles';

export function VerifiedBadge({ verified }: { verified: boolean }) {
  if (verified) {
    return (
      <span
        data-testid="verified-badge"
        className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-teal-800"
      >
        <CheckCircle2 className="h-3 w-3 text-teal-600" />
        Verified
      </span>
    );
  }
  return (
    <span
      data-testid="unverified-badge"
      className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800"
    >
      <AlertTriangle className="h-3 w-3 text-amber-600" />
      Unverified
    </span>
  );
}

export function TierBadge({ tier }: { tier: 1 | 2 | 3 }) {
  return (
    <span className="inline-flex items-center rounded-full border border-stone-200 bg-stone-100 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-stone-700">
      Tier {tier}
    </span>
  );
}

export function CommodityGroupBadge({ group }: { group: string }) {
  const style = getCommodityGroupStyle(group);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${style.bgClass} ${style.textClass} ${style.borderClass}`}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: style.color }} />
      {style.label}
    </span>
  );
}

export function ApproximateLocationNotice() {
  return (
    <div
      data-testid="approximate-location-notice"
      className="flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50/80 px-3 py-2 text-[11px] text-sky-900"
    >
      <MapPin className="h-3.5 w-3.5 shrink-0 text-sky-600" />
      <span>
        <strong className="font-semibold">Approximate location</strong> — coordinates represent the
        general district or occurrence area, not an exact collar.
      </span>
    </div>
  );
}
