import { ExternalLink, FileText, Layers, MessageSquare, ShieldCheck } from 'lucide-react';
import { hasSiteCoordinates, type Site } from '../../types/contract';
import { formatCoordinates } from '../../lib/coordinates';
import {
  formatCommodity,
  formatNullableText,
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
  const safeSourceUrl = sanitizeExternalUrl(site.source_url);

  const metadataRows: Array<{ label: string; value: string; mono?: boolean }> = [
    { label: 'Commodity', value: formatCommodity(site.commodity) },
    { label: 'Deposit Type', value: formatNullableText(site.deposit_type) },
    { label: 'Status', value: formatStatus(site.status) },
    { label: 'Province', value: site.province },
    { label: 'District', value: formatNullableText(site.district) },
    {
      label: 'Coordinates',
      value: hasSiteCoordinates(site)
        ? formatCoordinates(site.lat, site.lon)
        : 'Pending verification',
      mono: hasSiteCoordinates(site),
    },
    {
      label: 'Data Origin',
      value: site.data_origin === 'curated' ? 'Curated Record' : 'USGS Bulk Import',
    },
    { label: 'Curation Tier', value: `Tier ${site.tier}` },
  ];

  return (
    <div className="space-y-4 p-4 text-xs text-slate-200">
      {/* Approximate location notice when location_precision === "area" */}
      {site.location_precision === 'area' ? <ApproximateLocationNotice /> : null}

      {/* Metadata Grid */}
      <section className="rounded-lg border border-slate-800 bg-[#0f172a]/80 p-3">
        <h3 className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Site Record
        </h3>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-2.5">
          {metadataRows.map((row) => (
            <div key={row.label} className="min-w-0">
              <dt className="text-[10px] uppercase tracking-wide text-slate-500">{row.label}</dt>
              <dd
                className={`mt-0.5 truncate text-xs font-medium text-slate-100 ${
                  row.mono ? 'font-mono text-[11px] tabular-nums' : ''
                }`}
              >
                {row.value}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      {/* Geological Summary */}
      <section className="rounded-lg border border-slate-800 bg-[#0f172a]/80 p-3">
        <h3 className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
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
      <section className="rounded-lg border border-slate-800 bg-[#0f172a]/80 p-3">
        <h3 className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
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
      <div className="grid grid-cols-2 gap-2 pt-1">
        <button
          type="button"
          onClick={() => setActiveTab('chat')}
          className="inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-700 bg-slate-800/90 px-3 py-2 text-xs font-medium text-slate-100 hover:bg-slate-700"
        >
          <MessageSquare className="h-3.5 w-3.5 text-emerald-400" />
          Ask AI Geologist
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('analysis')}
          className="inline-flex items-center justify-center gap-1.5 rounded-md border border-sky-500/40 bg-sky-500/15 px-3 py-2 text-xs font-medium text-sky-200 hover:bg-sky-500/25"
        >
          <Layers className="h-3.5 w-3.5 text-sky-400" />
          Satellite Analysis
        </button>
      </div>
    </div>
  );
}
