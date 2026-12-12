import { X } from 'lucide-react';
import { ApiError, type AnalysisResult, type AnalysisType, type Locality, type RadiusKm, type Site } from '../../types/contract';
import { CURATED_DEPOSIT_META } from '../../lib/curatedDepositMeta';
import { useAppStore, type InspectorTab, type MapPoint } from '../../store/useAppStore';
import { CommodityGroupBadge, TierBadge, VerifiedBadge } from '../../components/ui/Badges';
import { ErrorBanner } from '../../components/ui/ErrorBanner';
import { BriefTab } from '../brief/BriefTab';
import { ChatTab } from '../chat/ChatTab';
import { AnalysisTab } from './AnalysisTab';
import { DetailsTab } from './DetailsTab';

interface RightInspectorProps {
  site: Site | null;
  unmappedPoint: MapPoint | null;
  siteError: unknown;
  localities: Locality[];
  isLoadingLocalities: boolean;
  cachedAnalyses: AnalysisResult[];
  activeOverlay: AnalysisResult | null;
  isLoadingAnalyses: boolean;
  isRunningAnalysis: boolean;
  analysisError: unknown;
  isSendingChat: boolean;
  chatError: unknown;
  onRunAnalysis: (type: AnalysisType, radiusKm: RadiusKm) => void;
  onSendChat: (message: string) => void;
  onActivateOverlay: (analysis: AnalysisResult) => void;
}

const TABS: Array<{ id: InspectorTab; label: string }> = [
  { id: 'details', label: 'Details' },
  { id: 'chat', label: 'Chat' },
  { id: 'analysis', label: 'Analysis' },
  { id: 'brief', label: 'Brief' },
];

export function RightInspector(props: RightInspectorProps) {
  const { site, unmappedPoint, siteError, localities, isLoadingLocalities, cachedAnalyses, activeOverlay } = props;
  const activeTab = useAppStore((s) => s.activeTab);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const selectSite = useAppStore((s) => s.selectSite);
  const setUnmappedPoint = useAppStore((s) => s.setUnmappedPoint);
  const siteErrObj = siteError instanceof ApiError ? siteError : null;

  return (
    <aside aria-label="Site inspector" className="panel flex h-full w-[380px] shrink-0 flex-col overflow-hidden print:h-auto print:w-full print:border-0 print:shadow-none">
      <div className="no-print border-b border-line px-4 py-3">
        {site ? (
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h1 className="truncate text-base font-semibold text-ink-900">{site.name}</h1>
                <p className="truncate text-xs text-ink-500">
                  {site.id} · {CURATED_DEPOSIT_META[site.id]?.regionHint ?? (site.district ? `${site.district} District, ${site.province}` : site.province)}
                </p>
              </div>
              <button type="button" onClick={() => selectSite(null)} aria-label="Clear selected site" className="btn-icon h-7 w-7 border-transparent">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <VerifiedBadge verified={site.verified} />
              <TierBadge tier={site.tier} />
              <CommodityGroupBadge group={site.commodity_group} />
            </div>
          </div>
        ) : unmappedPoint ? (
          <div className="flex items-start justify-between gap-2">
            <div>
              <h1 className="text-base font-semibold text-ink-900">Custom point</h1>
              <p className="text-xs text-ink-500">Satellite screening at a chosen coordinate</p>
            </div>
            <button type="button" onClick={() => setUnmappedPoint(null)} aria-label="Clear custom point" className="btn-icon h-7 w-7 border-transparent">
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <p className="py-1 text-xs text-ink-500">Select a site on the map, or search above.</p>
        )}
      </div>

      <nav aria-label="Inspector tabs" className="no-print grid grid-cols-4 border-b border-line">
        {TABS.map(({ id, label }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(id)}
              data-testid={`tab-${id}`}
              className={`border-b-2 py-2 text-xs font-medium ${isActive ? 'border-brand text-brand' : 'border-transparent text-ink-500 hover:text-ink-900'}`}
            >
              {label}
            </button>
          );
        })}
      </nav>

      {siteError ? (
        <div className="no-print p-3">
          <ErrorBanner code={siteErrObj?.code ?? 'SITE_NOT_FOUND'} message={siteErrObj?.message ?? 'The selected site could not be loaded.'} />
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto print:overflow-visible">
        {activeTab === 'details' ? (
          site ? (
            <DetailsTab site={site} localities={localities} isLoadingLocalities={isLoadingLocalities} />
          ) : (
            <p className="p-6 text-center text-xs text-ink-500">Select a site to see its record, summary and sources.</p>
          )
        ) : null}

        {activeTab === 'chat' ? (
          <ChatTab site={site} isSending={props.isSendingChat} error={props.chatError} onSendMessage={props.onSendChat} onActivateOverlay={props.onActivateOverlay} />
        ) : null}

        {activeTab === 'analysis' ? (
          site || unmappedPoint ? (
            <AnalysisTab
              site={site}
              unmappedPoint={unmappedPoint}
              localities={localities}
              cachedAnalyses={cachedAnalyses}
              activeResult={activeOverlay}
              isLoadingCached={props.isLoadingAnalyses}
              isRunning={props.isRunningAnalysis}
              error={props.analysisError}
              onRunAnalysis={props.onRunAnalysis}
            />
          ) : (
            <p className="p-6 text-center text-xs text-ink-500">Select a site, or use the crosshair tool on the map to analyse any point.</p>
          )
        ) : null}

        {activeTab === 'brief' ? (
          site ? (
            <BriefTab site={site} analyses={cachedAnalyses} activeOverlay={activeOverlay} />
          ) : (
            <p className="p-6 text-center text-xs text-ink-500">Select a site to generate a printable brief.</p>
          )
        ) : null}
      </div>
    </aside>
  );
}
