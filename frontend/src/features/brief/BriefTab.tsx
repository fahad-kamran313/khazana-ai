import { ExternalLink, Printer } from 'lucide-react';
import {
  SCREENING_DISCLAIMER,
  hasSiteCoordinates,
  type AnalysisResult,
  type Site,
} from '../../types/contract';
import { formatCoordinates } from '../../lib/coordinates';
import { resolveDepositKind } from '../../lib/curatedDepositMeta';
import {
  ANALYSIS_TYPE_META,
  formatCommodity,
  formatMetricKey,
  formatMetricValue,
  formatStatus,
  sanitizeExternalUrl,
} from '../../lib/formatters';
import { ScreeningDisclaimer } from '../../components/ui/ScreeningDisclaimer';

interface BriefTabProps {
  site: Site;
  analyses: AnalysisResult[];
  activeOverlay: AnalysisResult | null;
}

export function BriefTab({ site, analyses, activeOverlay }: BriefTabProps) {
  const safeUrl = sanitizeExternalUrl(site.source_url);
  const featuredAnalyses =
    activeOverlay && activeOverlay.site_id === site.id
      ? [
          activeOverlay,
          ...analyses.filter((a) => a.analysis_id !== activeOverlay.analysis_id),
        ].slice(0, 3)
      : analyses.slice(0, 3);

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-4 p-4 text-xs text-zinc-200">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold text-white">1-Page Site Brief</h3>
          <p className="text-[10px] text-zinc-400">
            Exports cleanly to PDF or printer directly in the browser.
          </p>
        </div>
        <button
          type="button"
          onClick={handlePrint}
          data-testid="print-brief-button"
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#5DC075]/45 bg-gradient-to-b from-[#46A55B] to-[#2B783E] px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:brightness-110"
        >
          <Printer className="h-3.5 w-3.5" />
          Print / Save PDF
        </button>
      </div>

      {/* Printable Brief Sheet */}
      <article
        data-testid="brief-preview"
        className="print-only-brief khazana-glass-card space-y-3 rounded-xl p-4 text-zinc-200 print:border-none print:bg-white print:p-0 print:text-slate-900"
      >
        <div className="flex items-start justify-between border-b border-white/10 pb-2.5 print:border-slate-300">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-widest text-[#5DC075] print:text-emerald-700">
              Khazana.AI · Pakistan Mineral Screening Brief
            </p>
            <h2 className="mt-0.5 text-base font-bold text-white print:text-slate-900">
              {site.name}
            </h2>
            <p className="text-[11px] text-zinc-400 print:text-slate-600">
              {site.district ? `${site.district} District, ` : ''}
              {site.province} ·{' '}
              {hasSiteCoordinates(site)
                ? formatCoordinates(site.lat, site.lon)
                : 'Location not available'}
            </p>
          </div>
          <div className="text-right text-[10px]">
            <div className="font-semibold uppercase text-zinc-100 print:text-slate-800">
              {site.verified ? 'Verified Record' : 'Unverified Record'}
            </div>
            <div className="text-zinc-400 print:text-slate-600">
              Tier {site.tier} ·{' '}
              {site.location_precision === 'area' ? 'Approximate location' : 'Exact location'}
            </div>
          </div>
        </div>

        <ScreeningDisclaimer compact />

        <div className="grid grid-cols-2 gap-2 text-[11px]">
          <div>
            <span className="text-zinc-400 print:text-slate-500">Commodity: </span>
            <strong className="text-white print:text-slate-900">
              {formatCommodity(site.commodity)}
            </strong>
          </div>
          <div>
            <span className="text-zinc-400 print:text-slate-500">Group: </span>
            <strong className="capitalize text-white print:text-slate-900">
              {site.commodity_group}
            </strong>
          </div>
          <div>
            <span className="text-zinc-400 print:text-slate-500">Deposit Type: </span>
            <strong className="text-white print:text-slate-900">
              {resolveDepositKind(site.id, site.deposit_type).label}
            </strong>
          </div>
          <div>
            <span className="text-zinc-400 print:text-slate-500">Status: </span>
            <strong className="text-white print:text-slate-900">
              {formatStatus(site.status)}
            </strong>
          </div>
        </div>

        <div className="space-y-1">
          <h4 className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 print:text-slate-600">
            Geological Summary
          </h4>
          <p className="text-[11px] leading-relaxed text-zinc-200 print:text-slate-800">
            {site.summary ?? 'No geological summary recorded for this site.'}
          </p>
        </div>

        <div className="space-y-2">
          <h4 className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 print:text-slate-600">
            Satellite Screening Metrics
          </h4>
          {featuredAnalyses.length === 0 ? (
            <p className="text-[11px] italic text-zinc-400 print:text-slate-600">
              {site.analyses_available
                ? 'Run an analysis in the Analysis tab to include satellite metrics in this brief.'
                : 'Satellite analysis not available for this site.'}
            </p>
          ) : (
            <div className="space-y-2">
              {featuredAnalyses.map((analysis) => (
                <div
                  key={analysis.analysis_id}
                  className="rounded-xl border border-white/10 bg-black/30 p-2.5 print:border-slate-300 print:bg-slate-50"
                >
                  <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-white print:text-slate-900">
                    <span>{ANALYSIS_TYPE_META[analysis.analysis_type].label}</span>
                    <span className="font-mono text-[10px] font-normal text-zinc-400 tabular-nums print:text-slate-600">
                      Radius: {analysis.radius_km} km
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[10px] text-zinc-300 tabular-nums print:text-slate-800">
                    {Object.entries(analysis.numbers).map(([k, v]) => (
                      <span key={k}>
                        {formatMetricKey(k)}: <strong>{formatMetricValue(k, v)}</strong>
                      </span>
                    ))}
                  </div>
                  {analysis.explanation ? (
                    <p className="mt-1 text-[10px] leading-relaxed text-zinc-300 print:text-slate-700">
                      {analysis.explanation}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="border-t border-white/10 pt-2 text-[10px] print:border-slate-300">
          <div className="font-semibold uppercase tracking-wider text-zinc-400 print:text-slate-600">
            Source Citation
          </div>
          {safeUrl ? (
            <a
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-0.5 inline-flex items-center gap-1 font-medium text-[#5DC075] underline print:text-slate-800"
            >
              <span>{site.source_name ?? safeUrl}</span>
              <ExternalLink className="no-print h-2.5 w-2.5" />
            </a>
          ) : (
            <span className="text-zinc-400 print:text-slate-700">
              {site.source_name ?? 'No source URL recorded.'}
            </span>
          )}
          <p className="mt-2 font-medium text-amber-300 print:text-slate-700">
            {SCREENING_DISCLAIMER}
          </p>
        </div>
      </article>
    </div>
  );
}
