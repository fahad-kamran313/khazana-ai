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
    <div className="space-y-4 p-4 text-xs text-stone-700">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold text-stone-900">1-Page Site Brief</h3>
          <p className="text-[10px] text-stone-500">
            Exports cleanly to PDF or printer directly in the browser.
          </p>
        </div>
        <button
          type="button"
          onClick={handlePrint}
          data-testid="print-brief-button"
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f766e] px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-[#115e59]"
        >
          <Printer className="h-3.5 w-3.5" />
          Print / Save PDF
        </button>
      </div>

      {/* Printable Brief Sheet */}
      <article
        data-testid="brief-preview"
        className="print-only-brief space-y-3 rounded-xl border border-stone-200 bg-[#F7F6F2] p-4 text-stone-800 print:border-none print:bg-white print:p-0 print:text-slate-900"
      >
        <div className="flex items-start justify-between border-b border-stone-200 pb-2.5 print:border-slate-300">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-widest text-[#0f766e]">
              Khazana AI · Pakistan Mineral Screening Brief
            </p>
            <h2 className="mt-0.5 text-base font-bold text-stone-900">{site.name}</h2>
            <p className="text-[11px] text-stone-500">
              {site.district ? `${site.district} District, ` : ''}
              {site.province} ·{' '}
              {hasSiteCoordinates(site)
                ? formatCoordinates(site.lat, site.lon)
                : 'Location not available'}
            </p>
          </div>
          <div className="text-right text-[10px]">
            <div className="font-semibold uppercase text-stone-800">
              {site.verified ? 'Verified Record' : 'Unverified Record'}
            </div>
            <div className="text-stone-500">
              Tier {site.tier} ·{' '}
              {site.location_precision === 'area' ? 'Approximate location' : 'Exact location'}
            </div>
          </div>
        </div>

        <ScreeningDisclaimer compact />

        <div className="grid grid-cols-2 gap-2 text-[11px]">
          <div>
            <span className="text-stone-500">Commodity: </span>
            <strong className="text-stone-900">{formatCommodity(site.commodity)}</strong>
          </div>
          <div>
            <span className="text-stone-500">Group: </span>
            <strong className="capitalize text-stone-900">{site.commodity_group}</strong>
          </div>
          <div>
            <span className="text-stone-500">Deposit Type: </span>
            <strong className="text-stone-900">
              {resolveDepositKind(site.id, site.deposit_type).label}
            </strong>
          </div>
          <div>
            <span className="text-stone-500">Status: </span>
            <strong className="text-stone-900">{formatStatus(site.status)}</strong>
          </div>
        </div>

        <div className="space-y-1">
          <h4 className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
            Geological Summary
          </h4>
          <p className="text-[11px] leading-relaxed text-stone-700">
            {site.summary ?? 'No geological summary recorded for this site.'}
          </p>
        </div>

        <div className="space-y-2">
          <h4 className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
            Satellite Screening Metrics
          </h4>
          {featuredAnalyses.length === 0 ? (
            <p className="text-[11px] italic text-stone-500">
              {site.analyses_available
                ? 'Run an analysis in the Analysis tab to include satellite metrics in this brief.'
                : 'Satellite analysis not available for this site.'}
            </p>
          ) : (
            <div className="space-y-2">
              {featuredAnalyses.map((analysis) => (
                <div
                  key={analysis.analysis_id}
                  className="rounded-lg border border-stone-200 bg-white p-2.5"
                >
                  <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-stone-900">
                    <span>{ANALYSIS_TYPE_META[analysis.analysis_type].label}</span>
                    <span className="font-mono text-[10px] font-normal text-stone-500 tabular-nums">
                      Radius: {analysis.radius_km} km
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[10px] text-stone-700 tabular-nums">
                    {Object.entries(analysis.numbers).map(([k, v]) => (
                      <span key={k}>
                        {formatMetricKey(k)}: <strong>{formatMetricValue(k, v)}</strong>
                      </span>
                    ))}
                  </div>
                  {analysis.explanation ? (
                    <p className="mt-1 text-[10px] leading-relaxed text-stone-600">
                      {analysis.explanation}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="border-t border-stone-200 pt-2 text-[10px]">
          <div className="font-semibold uppercase tracking-wider text-stone-400">
            Source Citation
          </div>
          {safeUrl ? (
            <a
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-0.5 inline-flex items-center gap-1 font-medium text-[#0f766e] underline print:text-slate-800"
            >
              <span>{site.source_name ?? safeUrl}</span>
              <ExternalLink className="no-print h-2.5 w-2.5" />
            </a>
          ) : (
            <span className="text-stone-500">
              {site.source_name ?? 'No source URL recorded.'}
            </span>
          )}
          <p className="mt-2 font-medium text-amber-800">{SCREENING_DISCLAIMER}</p>
        </div>
      </article>
    </div>
  );
}
