import { useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Gem,
  Layers,
  MapPin,
  MessageSquare,
  Pickaxe,
  ShieldCheck,
} from 'lucide-react';
import { hasSiteCoordinates, type Site } from '../../types/contract';
import { formatCoordinates, formatRawCoordinates } from '../../lib/coordinates';
import { resolveDepositKind } from '../../lib/curatedDepositMeta';
import { formatCommodity, formatStatus, sanitizeExternalUrl } from '../../lib/formatters';
import { ApproximateLocationNotice } from '../../components/ui/Badges';
import { useAppStore } from '../../store/useAppStore';

interface DetailsTabProps {
  site: Site;
}

export function DetailsTab({ site }: DetailsTabProps) {
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const [copied, setCopied] = useState(false);

  const safeSourceUrl = sanitizeExternalUrl(site.source_url);
  const depositInfo = resolveDepositKind(site.id, site.deposit_type);
  const regionLabel =
    depositInfo.meta?.regionHint ??
    (site.district ? `${site.district} District, ${site.province}` : site.province);

  const handleCopyCoords = () => {
    if (!hasSiteCoordinates(site)) return;
    const raw = formatRawCoordinates(site.lat, site.lon);
    navigator.clipboard?.writeText(raw).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <div className="space-y-3.5 p-4 text-xs text-stone-700">
      {/* Grid Atlas-style Key Metric Strip: Primary Mineral, Operational Status, Deposit Type */}
      <section className="space-y-2.5 rounded-xl border border-stone-200/90 bg-[#F7F6F2] p-3">
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-lg border border-stone-200/80 bg-white p-2.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-stone-400">
              <Gem className="h-3 w-3 text-[#0f766e]" />
              Primary Mineral
            </div>
            <div className="mt-1 text-sm font-semibold text-stone-900">
              {formatCommodity(site.commodity)}
            </div>
            <div className="mt-0.5 text-[10px] capitalize text-stone-500">
              {site.commodity_group} group
            </div>
          </div>

          <div className="rounded-lg border border-stone-200/80 bg-white p-2.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-stone-400">
              <Activity className="h-3 w-3 text-[#0f766e]" />
              Operational Status
            </div>
            <div className="mt-1 text-sm font-semibold text-stone-900">
              {formatStatus(site.status)}
            </div>
            <div className="mt-0.5 text-[10px] text-stone-500">
              {site.status ? 'Recorded status' : 'Status not specified in record'}
            </div>
          </div>
        </div>

        <div className="rounded-lg border border-stone-200/80 bg-white p-2.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-stone-400">
              <Pickaxe className="h-3 w-3 text-[#0f766e]" />
              Deposit / Mine Type
            </span>
            {depositInfo.meta ? (
              <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-medium text-stone-600">
                {depositInfo.meta.classificationConfidence}
              </span>
            ) : null}
          </div>
          <div className="mt-1 text-xs font-semibold text-stone-900">{depositInfo.label}</div>
          {depositInfo.meta?.hostRockSetting ? (
            <p className="mt-1 text-[11px] leading-relaxed text-stone-600">
              <strong className="font-medium text-stone-800">Host Rock:</strong>{' '}
              {depositInfo.meta.hostRockSetting}
            </p>
          ) : null}
        </div>
      </section>

      {/* Human-Friendly Location Card */}
      <section className="space-y-2 rounded-xl border border-stone-200/90 bg-white p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-stone-400">
              <MapPin className="h-3 w-3 text-[#0f766e]" />
              Location
            </div>
            <div className="text-xs font-semibold text-stone-900">{regionLabel}</div>
            <div className="text-[11px] text-stone-500">
              Province: <span className="font-medium text-stone-800">{site.province}</span>
              {site.district ? ` · ${site.district} District` : ''}
            </div>
          </div>

          {hasSiteCoordinates(site) ? (
            <button
              type="button"
              onClick={handleCopyCoords}
              title="Copy decimal coordinates"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-stone-200 bg-[#F7F6F2] px-2 py-1 font-mono text-[10px] font-medium text-stone-700 tabular-nums hover:border-stone-300 hover:bg-stone-100"
            >
              <span>{formatCoordinates(site.lat, site.lon, 2)}</span>
              {copied ? (
                <Check className="h-3 w-3 text-[#0f766e]" />
              ) : (
                <Copy className="h-3 w-3 text-stone-400" />
              )}
            </button>
          ) : (
            <span
              data-testid="location-not-available"
              className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-800"
            >
              Location not available
            </span>
          )}
        </div>

        {site.location_precision === 'area' ? <ApproximateLocationNotice /> : null}
      </section>

      {/* Geological Summary */}
      <section className="rounded-xl border border-stone-200/90 bg-white p-3">
        <h3 className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-stone-400">
          <FileText className="h-3.5 w-3.5 text-[#0f766e]" />
          Geological Summary
        </h3>
        {site.summary ? (
          <p className="leading-relaxed text-stone-700">{site.summary}</p>
        ) : (
          <p className="italic text-stone-400">
            No geological summary recorded for this site yet.
          </p>
        )}
      </section>

      {/* Source Citation */}
      <section className="rounded-xl border border-stone-200/90 bg-white p-3">
        <h3 className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-stone-400">
          <ShieldCheck className="h-3.5 w-3.5 text-[#0f766e]" />
          Source Citation
        </h3>
        {site.source_name || safeSourceUrl ? (
          <div className="space-y-1">
            {safeSourceUrl ? (
              <a
                href={safeSourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="site-source-link"
                className="inline-flex items-center gap-1.5 font-semibold text-[#0f766e] underline decoration-[#0f766e]/35 underline-offset-2 hover:text-[#115e59]"
              >
                <span>{site.source_name ?? safeSourceUrl}</span>
                <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
            ) : (
              <p className="font-medium text-stone-800">{site.source_name}</p>
            )}
            <p className="text-[10px] text-stone-500">
              {site.verified
                ? 'Coordinates and summary checked against cited source.'
                : 'Unverified record — verify facts and coordinates against the source before field use.'}
            </p>
          </div>
        ) : (
          <p className="italic text-amber-800">
            No source citation recorded for this site. Treat as unverified.
          </p>
        )}
      </section>

      {/* Quick Actions (Grid Atlas forest-teal primary CTA + clean secondary button) */}
      <div className="grid grid-cols-2 gap-2 pt-0.5">
        <button
          type="button"
          onClick={() => setActiveTab('chat')}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs font-semibold text-stone-800 shadow-sm hover:bg-stone-50"
        >
          <MessageSquare className="h-3.5 w-3.5 text-[#0f766e]" />
          Ask Geologist
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('analysis')}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0f766e] px-3 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#115e59]"
        >
          <Layers className="h-3.5 w-3.5" />
          Satellite Layers
        </button>
      </div>
    </div>
  );
}
