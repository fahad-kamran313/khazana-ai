import { useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { hasSiteCoordinates, type Locality, type Site } from '../../types/contract';
import { formatCoordinates, formatRawCoordinates } from '../../lib/coordinates';
import { resolveDepositKind } from '../../lib/curatedDepositMeta';
import { formatCommodity, formatStatus, sanitizeExternalUrl } from '../../lib/formatters';
import { ApproximateLocationNotice } from '../../components/ui/Badges';
import { Button } from '../../components/ui/Button';
import { useAppStore } from '../../store/useAppStore';

interface DetailsTabProps {
  site: Site;
  localities?: Locality[];
  isLoadingLocalities?: boolean;
}

function Field({ label, value, hint }: { label: string; value: string; hint?: string | null }) {
  return (
    <div className="rounded-md border border-line bg-surface-muted px-3 py-2">
      <p className="label">{label}</p>
      <p className="mt-0.5 text-sm font-medium text-ink-900">{value}</p>
      {hint ? <p className="mt-0.5 text-[11px] text-ink-500">{hint}</p> : null}
    </div>
  );
}

export function DetailsTab({ site, localities = [], isLoadingLocalities = false }: DetailsTabProps) {
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const setSelectedLocality = useAppStore((s) => s.setSelectedLocality);
  const [copied, setCopied] = useState(false);

  const safeSourceUrl = sanitizeExternalUrl(site.source_url);
  const deposit = resolveDepositKind(site.id, site.deposit_type);
  const regionLabel = deposit.meta?.regionHint ?? (site.district ? `${site.district} District, ${site.province}` : site.province);

  const handleCopyCoords = () => {
    if (!hasSiteCoordinates(site)) return;
    navigator.clipboard?.writeText(formatRawCoordinates(site.lat, site.lon)).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div className="space-y-4 p-4 text-xs text-ink-700">
      <section className="grid grid-cols-2 gap-2">
        <Field label="Commodity" value={formatCommodity(site.commodity)} hint={`${site.commodity_group} group`} />
        <Field label="Status" value={formatStatus(site.status)} hint={site.status ? null : 'Not recorded'} />
        <div className="col-span-2 rounded-md border border-line bg-surface-muted px-3 py-2">
          <div className="flex items-center justify-between gap-2">
            <p className="label">Deposit type</p>
            {deposit.meta ? <span className="text-[10px] text-ink-500">{deposit.meta.classificationConfidence}</span> : null}
          </div>
          <p className="mt-0.5 text-sm font-medium text-ink-900">{deposit.label}</p>
          {deposit.meta?.hostRockSetting ? (
            <p className="mt-1 leading-relaxed text-ink-700">
              <span className="font-medium text-ink-900">Host rock: </span>
              {deposit.meta.hostRockSetting}
            </p>
          ) : null}
        </div>
      </section>

      <section className="space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="label">Location</p>
            <p className="mt-0.5 text-sm font-medium text-ink-900">{regionLabel}</p>
            <p className="text-[11px] text-ink-500">
              {site.province}
              {site.district ? ` · ${site.district} District` : ''}
            </p>
          </div>
          {hasSiteCoordinates(site) ? (
            <button type="button" onClick={handleCopyCoords} title="Copy decimal coordinates" className="chip font-mono tabular-nums">
              {formatCoordinates(site.lat, site.lon, 3)}
              {copied ? <Check className="h-3 w-3 text-brand" /> : <Copy className="h-3 w-3 text-ink-400" />}
            </button>
          ) : (
            <span data-testid="location-not-available" className="rounded-md border border-warn-line bg-warn-bg px-2 py-0.5 text-[11px] font-medium text-warn-text">
              Location not available
            </span>
          )}
        </div>
        {site.location_precision === 'area' ? <ApproximateLocationNotice /> : null}
      </section>

      <section>
        <p className="label mb-1">Geological summary</p>
        {site.summary ? (
          <p className="leading-relaxed text-ink-900">{site.summary}</p>
        ) : (
          <p className="italic text-ink-500">No geological summary recorded for this site.</p>
        )}
      </section>

      <section>
        <p className="label mb-1">Source</p>
        {site.source_name || safeSourceUrl ? (
          <div className="space-y-1">
            {safeSourceUrl ? (
              <a href={safeSourceUrl} target="_blank" rel="noopener noreferrer" data-testid="site-source-link" className="inline-flex items-center gap-1 font-medium text-brand underline underline-offset-2">
                <span>{site.source_name ?? safeSourceUrl}</span>
                <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
            ) : (
              <p className="font-medium text-ink-900">{site.source_name}</p>
            )}
            <p className="text-[11px] text-ink-500">
              {site.verified
                ? 'Coordinates and summary checked against the cited source.'
                : 'Unverified record. Check facts and coordinates against the source before field use.'}
            </p>
          </div>
        ) : (
          <p className="italic text-warn-text">No source recorded. Treat as unverified.</p>
        )}
      </section>

      {isLoadingLocalities || localities.length > 0 ? (
        <section>
          <p className="label mb-1">Localities</p>
          {isLoadingLocalities ? (
            <p className="text-ink-500">Loading localities...</p>
          ) : (
            <ul className="divide-y divide-line rounded-md border border-line">
              {localities.map((loc) => (
                <li key={loc.id} className="flex items-start justify-between gap-2 px-3 py-2">
                  <div className="min-w-0">
                    <p className="font-medium text-ink-900">
                      {loc.name} <span className="font-normal text-ink-500">{loc.id}</span>
                    </p>
                    <p className="text-[11px] text-ink-500">
                      {[loc.locality_type, loc.massif].filter(Boolean).join(' · ') || 'Locality'}
                      {hasSiteCoordinates(loc) ? ` · ${formatCoordinates(loc.lat, loc.lon, 3)}` : ' · no coordinates'}
                    </p>
                    {loc.limitations ? <p className="mt-0.5 text-[11px] text-ink-500">{loc.limitations}</p> : null}
                  </div>
                  {hasSiteCoordinates(loc) ? (
                    <Button
                      variant="ghost"
                      className="shrink-0 px-2 py-1"
                      onClick={() => {
                        setSelectedLocality(loc.id);
                        setActiveTab('analysis');
                      }}
                    >
                      Analyse
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      <div className="grid grid-cols-2 gap-2 pt-1">
        <Button onClick={() => setActiveTab('chat')}>Ask the geologist</Button>
        <Button variant="primary" onClick={() => setActiveTab('analysis')}>Satellite analysis</Button>
      </div>
    </div>
  );
}
