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
import {
  formatCommodity,
  formatStatus,
  sanitizeExternalUrl,
} from '../../lib/formatters';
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
    <div className="space-y-3.5 p-4 text-xs text-slate-200">
      {/* Top Key Mine Snapshot: Commodity, Kind of Mine, Operational Status */}
      <section className="space-y-2 rounded-lg border border-slate-800 bg-[#101826] p-3">
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-md border border-slate-800/90 bg-[#0b111b] p-2.5">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              <Gem className="h-3 w-3 text-amber-400" />
              Primary Mineral
            </div>
            <div className="mt-1 text-sm font-bold text-slate-100">
              {formatCommodity(site.commodity)}
            </div>
            <div className="mt-0.5 text-[10px] capitalize text-slate-400">
              {site.commodity_group} group
            </div>
          </div>

          <div className="rounded-md border border-slate-800/90 bg-[#0b111b] p-2.5">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              <Activity className="h-3 w-3 text-emerald-400" />
              Operational Status
            </div>
            <div className="mt-1 text-sm font-bold text-slate-100">
              {formatStatus(site.status)}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-400">
              {site.status ? 'Recorded status' : 'Status not specified in record'}
            </div>
          </div>
        </div>

        <div className="rounded-md border border-slate-800/90 bg-[#0b111b] p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              <Pickaxe className="h-3 w-3 text-sky-400" />
              Deposit / Mine Type
            </span>
            {depositInfo.meta ? (
              <span className="text-[10px] text-slate-400">
                {depositInfo.meta.classificationConfidence}
              </span>
            ) : null}
          </div>
          <div className="mt-1 text-xs font-semibold text-slate-100">{depositInfo.label}</div>
          {depositInfo.meta?.hostRockSetting ? (
            <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
              <strong className="font-medium text-slate-300">Host Rock:</strong>{' '}
              {depositInfo.meta.hostRockSetting}
            </p>
          ) : null}
        </div>
      </section>

      {/* Human-Friendly Location Card */}
      <section className="space-y-2 rounded-lg border border-slate-800 bg-[#101826] p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              <MapPin className="h-3 w-3 text-emerald-400" />
              Location
            </div>
            <div className="text-xs font-semibold text-slate-100">{regionLabel}</div>
            <div className="text-[11px] text-slate-400">
              Province: <span className="text-slate-200">{site.province}</span>
              {site.district ? ` · ${site.district} District` : ''}
            </div>
          </div>

          {hasSiteCoordinates(site) ? (
            <button
              type="button"
              onClick={handleCopyCoords}
              title="Copy decimal coordinates"
              className="inline-flex shrink-0 items-center gap-1.5 rounded border border-slate-700 bg-[#0b111b] px-2 py-1 font-mono text-[10px] text-slate-300 tabular-nums hover:border-slate-600 hover:text-slate-100"
            >
              <span>{formatCoordinates(site.lat, site.lon, 2)}</span>
              {copied ? (
                <Check className="h-3 w-3 text-emerald-400" />
              ) : (
                <Copy className="h-3 w-3 text-slate-400" />
              )}
            </button>
          ) : (
            <span
              data-testid="location-not-available"
              className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-200"
            >
              Location not available
            </span>
          )}
        </div>

        {site.location_precision === 'area' ? <ApproximateLocationNotice /> : null}
      </section>

      {/* Geological Summary */}
      <section className="rounded-lg border border-slate-800 bg-[#101826] p-3">
        <h3 className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          <FileText className="h-3.5 w-3.5 text-emerald-400" />
          Geological Summary
        </h3>
        {site.summary ? (
          <p className="leading-relaxed text-slate-200">{site.summary}</p>
        ) : (
          <p className="italic text-slate-400">
            No geological summary recorded for this site yet.
          </p>
        )}
      </section>

      {/* Source Citation */}
      <section className="rounded-lg border border-slate-800 bg-[#101826] p-3">
        <h3 className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          <ShieldCheck className="h-3.5 w-3.5 text-sky-400" />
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
                className="inline-flex items-center gap-1.5 font-medium text-sky-300 underline decoration-sky-500/40 underline-offset-2 hover:text-sky-200"
              >
                <span>{site.source_name ?? safeSourceUrl}</span>
                <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
            ) : (
              <p className="font-medium text-slate-200">{site.source_name}</p>
            )}
            <p className="text-[10px] text-slate-400">
              {site.verified
                ? 'Coordinates and summary checked against cited source.'
                : 'Unverified record — verify facts and coordinates against the source before field use.'}
            </p>
          </div>
        ) : (
          <p className="italic text-amber-300/90">
            No source citation recorded for this site. Treat as unverified.
          </p>
        )}
      </section>

      {/* Quick Actions */}
      <div className="grid grid-cols-2 gap-2 pt-0.5">
        <button
          type="button"
          onClick={() => setActiveTab('chat')}
          className="inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-700 bg-slate-800/90 px-3 py-2 text-xs font-medium text-slate-100 hover:bg-slate-700"
        >
          <MessageSquare className="h-3.5 w-3.5 text-emerald-400" />
          Ask Geologist
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('analysis')}
          className="inline-flex items-center justify-center gap-1.5 rounded-md border border-sky-500/40 bg-sky-500/15 px-3 py-2 text-xs font-medium text-sky-200 hover:bg-sky-500/25"
        >
          <Layers className="h-3.5 w-3.5 text-sky-400" />
          Satellite Layers
        </button>
      </div>
    </div>
  );
}
