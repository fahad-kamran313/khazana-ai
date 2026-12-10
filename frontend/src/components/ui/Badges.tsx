import { AlertTriangle, CheckCircle2, MapPin } from 'lucide-react';
import { getCommodityGroupStyle } from '../../lib/commodityStyles';

export function VerifiedBadge({ verified }: { verified: boolean }) {
  if (verified) {
    return (
      <span
        data-testid="verified-badge"
        className="inline-flex items-center gap-1 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-300"
      >
        <CheckCircle2 className="h-3 w-3 text-emerald-400" />
        Verified
      </span>
    );
  }
  return (
    <span
      data-testid="unverified-badge"
      className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-200"
    >
      <AlertTriangle className="h-3 w-3 text-amber-400" />
      Unverified
    </span>
  );
}

export function TierBadge({ tier }: { tier: 1 | 2 | 3 }) {
  return (
    <span className="inline-flex items-center rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-200">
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
      className="flex items-center gap-2 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-100"
    >
      <MapPin className="h-3.5 w-3.5 shrink-0 text-[#5DC075]" />
      <span>
        <strong className="font-semibold text-white">Approximate location</strong> — coordinates
        represent the general district or occurrence area, not an exact collar.
      </span>
    </div>
  );
}
