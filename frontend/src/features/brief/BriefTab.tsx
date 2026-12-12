import { ExternalLink, Printer } from 'lucide-react';
import { SCREENING_DISCLAIMER, hasSiteCoordinates, type AnalysisResult, type Site } from '../../types/contract';
import { formatCoordinates } from '../../lib/coordinates';
import { resolveDepositKind } from '../../lib/curatedDepositMeta';
import { ANALYSIS_TYPE_META, formatCommodity, formatMetricKey, formatMetricValue, formatStatus, sanitizeExternalUrl } from '../../lib/formatters';
import { Button } from '../../components/ui/Button';
import { ScreeningDisclaimer } from '../../components/ui/ScreeningDisclaimer';

interface BriefTabProps {
  site: Site;
  analyses: AnalysisResult[];
  activeOverlay: AnalysisResult | null;
}

export function BriefTab({ site, analyses, activeOverlay }: BriefTabProps) {
  const safeUrl = sanitizeExternalUrl(site.source_url);
  const featured =
    activeOverlay && activeOverlay.site_id === site.id
      ? [activeOverlay, ...analyses.filter((a) => a.analysis_id !== activeOverlay.analysis_id)].slice(0, 3)
      : analyses.slice(0, 3);
  const generatedOn = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

  return (
    <div className="space-y-3 p-4 text-xs">
      <div className="no-print flex items-center justify-between gap-2">
        <p className="text-ink-500">One-page screening brief. Prints to A4 or saves as PDF from the browser.</p>
        <Button variant="primary" onClick={() => window.print()} data-testid="print-brief-button" icon={<Printer className="h-3.5 w-3.5" />}>
          Print
        </Button>
      </div>

      <article data-testid="brief-preview" className="rounded-md border border-line bg-surface p-4 text-ink-900 print:border-0 print:p-0">
        <header className="border-b border-line pb-2">
          <p className="text-[10px] uppercase tracking-wide text-ink-500">Khazana AI · Mineral site screening brief · {generatedOn}</p>
          <h2 className="mt-1 text-lg font-semibold">{site.name}</h2>
          <p className="text-ink-700">
            {site.district ? `${site.district} District, ` : ''}
            {site.province} · {hasSiteCoordinates(site) ? formatCoordinates(site.lat, site.lon, 4) : 'Location not available'}
          </p>
          <p className="mt-0.5 text-[11px] text-ink-500">
            {site.verified ? 'Verified record' : 'Unverified record'} · Tier {site.tier} ·{' '}
            {site.location_precision === 'area' ? 'Approximate location' : 'Exact location'} · {site.id}
          </p>
        </header>

        <div className="mt-2">
          <ScreeningDisclaimer compact />
        </div>

        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1">
          <dt className="text-ink-500">Commodity</dt>
          <dd className="font-medium">{formatCommodity(site.commodity)} ({site.commodity_group})</dd>
          <dt className="text-ink-500">Deposit type</dt>
          <dd className="font-medium">{resolveDepositKind(site.id, site.deposit_type).label}</dd>
          <dt className="text-ink-500">Status</dt>
          <dd className="font-medium">{formatStatus(site.status)}</dd>
        </dl>

        <section className="mt-3">
          <h3 className="label mb-1">Geological summary</h3>
          <p className="leading-relaxed">{site.summary ?? 'No geological summary recorded for this site.'}</p>
        </section>

        <section className="mt-3">
          <h3 className="label mb-1">Satellite screening</h3>
          {featured.length === 0 ? (
            <p className="text-ink-500">
              {site.analyses_available ? 'Run an analysis in the Analysis tab to include it here.' : 'No satellite analysis available for this site.'}
            </p>
          ) : (
            <ul className="space-y-2">
              {featured.map((analysis) => (
                <li key={analysis.analysis_id} className="rounded-md border border-line p-2">
                  <div className="flex items-center justify-between">
                    <span className="font-medium">{ANALYSIS_TYPE_META[analysis.analysis_type].label}</span>
                    <span className="tabular-nums text-ink-500">
                      {analysis.radius_km} km{analysis.locality_id ? ` · locality ${analysis.locality_id}` : ''}
                    </span>
                  </div>
                  <p className="mt-1 flex flex-wrap gap-x-3 tabular-nums text-ink-700">
                    {Object.entries(analysis.numbers).map(([k, v]) => (
                      <span key={k}>
                        {formatMetricKey(k)}: <strong className="font-medium text-ink-900">{formatMetricValue(k, v)}</strong>
                      </span>
                    ))}
                  </p>
                  {analysis.explanation ? <p className="mt-1 leading-relaxed text-ink-700">{analysis.explanation}</p> : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="mt-3 border-t border-line pt-2">
          <h3 className="label mb-1">Source</h3>
          {safeUrl ? (
            <a href={safeUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-brand underline underline-offset-2">
              {site.source_name ?? safeUrl}
              <ExternalLink className="h-3 w-3" />
            </a>
          ) : (
            <p>{site.source_name ?? 'No source recorded.'}</p>
          )}
          <p className="mt-2 text-[10px] text-ink-500">{SCREENING_DISCLAIMER}</p>
        </section>
      </article>
    </div>
  );
}
