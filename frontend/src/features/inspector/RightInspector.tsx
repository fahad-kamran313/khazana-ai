import { FileText, Layers, MapPin, MessageSquare, Printer, X } from 'lucide-react';
import {
  ApiError,
  type AnalysisResult,
  type AnalysisType,
  type RadiusKm,
  type Site,
} from '../../types/contract';
import { CURATED_DEPOSIT_META } from '../../lib/curatedDepositMeta';
import { useAppStore, type InspectorTab, type UnmappedPoint } from '../../store/useAppStore';
import { CommodityGroupBadge, TierBadge, VerifiedBadge } from '../../components/ui/Badges';
import { ErrorBanner } from '../../components/ui/ErrorBanner';
import { BriefTab } from '../brief/BriefTab';
import { ChatTab } from '../chat/ChatTab';
import { AnalysisTab } from './AnalysisTab';
import { DetailsTab } from './DetailsTab';

interface RightInspectorProps {
  site: Site | null;
  unmappedPoint: UnmappedPoint | null;
  siteError: unknown;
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

const TABS: Array<{ id: InspectorTab; label: string; icon: typeof FileText }> = [
  { id: 'details', label: 'Details', icon: FileText },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'analysis', label: 'Analysis', icon: Layers },
  { id: 'brief', label: 'Brief', icon: Printer },
];

export function RightInspector({
  site,
  unmappedPoint,
  siteError,
  cachedAnalyses,
  activeOverlay,
  isLoadingAnalyses,
  isRunningAnalysis,
  analysisError,
  isSendingChat,
  chatError,
  onRunAnalysis,
  onSendChat,
  onActivateOverlay,
}: RightInspectorProps) {
  const activeTab = useAppStore((s) => s.activeTab);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const selectSite = useAppStore((s) => s.selectSite);
  const setUnmappedPoint = useAppStore((s) => s.setUnmappedPoint);

  const siteErrObj = siteError instanceof ApiError ? siteError : null;

  return (
    <aside
      aria-label="Site Inspector"
      className="flex h-full w-[344px] shrink-0 flex-col overflow-hidden rounded-2xl border border-stone-200/90 bg-white text-stone-800 shadow-sm xl:w-[396px] print:w-full print:rounded-none print:border-none print:shadow-none"
    >
      {/* Inspector Header (Grid Atlas clean title + ID + trust badges) */}
      <div className="no-print border-b border-stone-100 px-4 py-3.5">
        {site ? (
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="truncate text-base font-semibold tracking-tight text-stone-900">
                    {site.name}
                  </h1>
                  <span className="shrink-0 rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[10px] font-medium text-stone-500">
                    {site.id}
                  </span>
                </div>
                <p className="truncate text-xs text-stone-500">
                  {CURATED_DEPOSIT_META[site.id]?.regionHint ??
                    (site.district ? `${site.district} District, ${site.province}` : site.province)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => selectSite(null)}
                aria-label="Clear selected site"
                className="rounded-lg p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
              >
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
              <h1 className="text-base font-semibold tracking-tight text-stone-900">
                Unmapped Location
              </h1>
              <p className="text-xs text-stone-500">Click-anywhere satellite screening point</p>
            </div>
            <button
              type="button"
              onClick={() => setUnmappedPoint(null)}
              aria-label="Clear unmapped point"
              className="rounded-lg p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2 py-1 text-stone-500">
            <MapPin className="h-4 w-4 text-[#0f766e]" />
            <span className="text-xs">Select a mineral site pin on the Pakistan map</span>
          </div>
        )}
      </div>

      {/* 4-Tab Bar (Details, Chat, Analysis, Brief) */}
      <nav
        aria-label="Inspector Tabs"
        className="no-print grid grid-cols-4 border-b border-stone-100 bg-white px-2 pt-1"
      >
        {TABS.map(({ id, label, icon: Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(id)}
              data-testid={`tab-${id}`}
              className={`flex items-center justify-center gap-1.5 border-b-2 py-2.5 text-xs font-medium transition-colors ${
                isActive
                  ? 'border-[#0f766e] font-semibold text-[#0f766e]'
                  : 'border-transparent text-stone-500 hover:text-stone-800'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      {/* SITE_NOT_FOUND / INVALID_INPUT inline banner */}
      {siteError ? (
        <div className="no-print p-3">
          <ErrorBanner
            code={siteErrObj?.code ?? 'SITE_NOT_FOUND'}
            message={
              siteErrObj?.message ??
              'The selected site could not be found. Please choose a valid site marker on the map.'
            }
          />
        </div>
      ) : null}

      {/* Tab Body */}
      <div className="min-h-0 flex-1 overflow-y-auto print:overflow-visible">
        {activeTab === 'details' ? (
          site ? (
            <DetailsTab site={site} />
          ) : (
            <div className="p-6 text-center text-xs text-stone-500">
              Select a site marker on the map to inspect verified metadata, summary, and source
              citations.
            </div>
          )
        ) : null}

        {activeTab === 'chat' ? (
          <ChatTab
            site={site}
            isSending={isSendingChat}
            error={chatError}
            onSendMessage={onSendChat}
            onActivateOverlay={onActivateOverlay}
          />
        ) : null}

        {activeTab === 'analysis' ? (
          site || unmappedPoint ? (
            <AnalysisTab
              site={site}
              unmappedPoint={unmappedPoint}
              cachedAnalyses={cachedAnalyses}
              activeResult={activeOverlay}
              isLoadingCached={isLoadingAnalyses}
              isRunning={isRunningAnalysis}
              error={analysisError}
              onRunAnalysis={onRunAnalysis}
            />
          ) : (
            <div className="p-6 text-center text-xs text-stone-500">
              Select a site marker or toggle custom point inspection on the map to view satellite
              screening analyses.
            </div>
          )
        ) : null}

        {activeTab === 'brief' ? (
          site ? (
            <BriefTab site={site} analyses={cachedAnalyses} activeOverlay={activeOverlay} />
          ) : (
            <div className="p-6 text-center text-xs text-stone-500">
              Select a site marker on the map to generate a 1-page printable screening brief.
            </div>
          )
        ) : null}
      </div>
    </aside>
  );
}
