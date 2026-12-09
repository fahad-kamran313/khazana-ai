import { AlertTriangle, CheckCircle2, MapPin } from 'lucide-react';
import { getCommodityGroupStyle } from '../../lib/commodityStyles';

export function VerifiedBadge({ verified }: { verified: boolean }) {
  if (verified) {
    return (
      <span
        data-testid="verified-badge"
        className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-300"
      >
        <CheckCircle2 className="h-3 w-3" />
        Verified
      </span>
    );
  }
  return (
    <span
      data-testid="unverified-badge"
      className="inline-flex items-center gap-1 rounded-full border border-amber-500/45 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-300"
    >
      <AlertTriangle className="h-3 w-3" />
      Unverified
    </span>
  );
}

export function TierBadge({ tier }: { tier: 1 | 2 | 3 }) {
  return (
    <span className="inline-flex items-center rounded-full border border-slate-600/70 bg-slate-800/80 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-200">
      Tier {tier}
    </span>
  );
}

export function CommodityGroupBadge({ group }: { group: string }) {
  const style = getCommodityGroupStyle(group);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${style.bgClass} ${style.textClass} ${style.borderClass}`}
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
      className="flex items-center gap-2 rounded-md border border-sky-500/35 bg-sky-500/10 px-2.5 py-1.5 text-[11px] text-sky-200"
    >
      <MapPin className="h-3.5 w-3.5 shrink-0 text-sky-400" />
      <span>
        <strong className="font-semibold">Approximate location</strong> — coordinates represent the
        general district or occurrence area, not an exact collar.
      </span>
    </div>
  );
}
