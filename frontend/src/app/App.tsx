import { useEffect, useMemo, useState } from 'react';
import type { AnalysisResult, AnalysisType, RadiusKm } from '../types/contract';
import { getSessionId } from '../lib/session';
import {
  useAnalysis,
  useChat,
  useHealth,
  useSite,
  useSiteAnalyses,
  useSites,
} from '../api/queries';
import { useAppStore } from '../store/useAppStore';
import { ErrorBoundary } from '../components/ui/ErrorBoundary';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { MapSearchEngine } from '../components/ui/MapSearchEngine';
import { TopBar } from '../components/ui/TopBar';
import { LeftFilterRail } from '../features/filters/LeftFilterRail';
import { PakistanMap } from '../features/map/PakistanMap';
import { RightInspector } from '../features/inspector/RightInspector';

export function App() {
  const [isFilterPopupOpen, setIsFilterPopupOpen] = useState(false);

  const searchQuery = useAppStore((s) => s.searchQuery);
  const selectedCommodityGroups = useAppStore((s) => s.selectedCommodityGroups);
  const selectedCommodities = useAppStore((s) => s.selectedCommodities);
  const selectedProvince = useAppStore((s) => s.selectedProvince);
  const selectedTiers = useAppStore((s) => s.selectedTiers);
  const selectedSiteId = useAppStore((s) => s.selectedSiteId);
  const unmappedPoint = useAppStore((s) => s.unmappedPoint);
  const activeAnalysisType = useAppStore((s) => s.activeAnalysisType);
  const activeOverlay = useAppStore((s) => s.activeOverlay);
  const analysisCacheBySite = useAppStore((s) => s.analysisCacheBySite);

  const selectSite = useAppStore((s) => s.selectSite);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const setActiveAnalysisType = useAppStore((s) => s.setActiveAnalysisType);
  const setActiveOverlay = useAppStore((s) => s.setActiveOverlay);
  const setSiteAnalyses = useAppStore((s) => s.setSiteAnalyses);
  const upsertSiteAnalysis = useAppStore((s) => s.upsertSiteAnalysis);
  const appendChatMessage = useAppStore((s) => s.appendChatMessage);
  const applyAgentFilters = useAppStore((s) => s.applyAgentFilters);
  const resetFilters = useAppStore((s) => s.resetFilters);
  const triggerMapReset = useAppStore((s) => s.triggerMapReset);

  const healthQuery = useHealth();
  const sitesQuery = useSites();
  const siteDetailQuery = useSite(selectedSiteId);
  const siteAnalysesQuery = useSiteAnalyses(selectedSiteId);
  const runAnalysisMutation = useAnalysis();
  const sendChatMutation = useChat();

  const allSites = useMemo(() => sitesQuery.data?.sites ?? [], [sitesQuery.data]);

  useEffect(() => {
    if (allSites.length === 0 || !selectedSiteId) return;
    if (!allSites.some((s) => s.id === selectedSiteId)) {
      selectSite(allSites[0]?.id ?? null);
    }
  }, [allSites, selectedSiteId, selectSite]);

  const filteredSites = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allSites.filter((site) => {
      if (
        selectedCommodityGroups.length > 0 &&
        !selectedCommodityGroups.includes(site.commodity_group)
      ) {
        return false;
      }
      if (selectedCommodities.length > 0 && !selectedCommodities.includes(site.commodity)) {
        return false;
      }
      if (selectedProvince && site.province !== selectedProvince) {
        return false;
      }
      if (selectedTiers.length > 0 && !selectedTiers.includes(site.tier)) {
        return false;
      }
      if (q.length > 0) {
        const haystack = [
          site.name,
          site.commodity,
          site.commodity_group,
          site.province,
          site.district ?? '',
          site.deposit_type ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [
    allSites,
    searchQuery,
    selectedCommodityGroups,
    selectedCommodities,
    selectedProvince,
    selectedTiers,
  ]);

  const selectedSite = useMemo(() => {
    if (!selectedSiteId) return null;
    return siteDetailQuery.data ?? allSites.find((s) => s.id === selectedSiteId) ?? null;
  }, [selectedSiteId, siteDetailQuery.data, allSites]);

  useEffect(() => {
    if (!selectedSiteId || !siteAnalysesQuery.data) return;
    setSiteAnalyses(selectedSiteId, siteAnalysesQuery.data);

    const preferred =
      siteAnalysesQuery.data.find((a) => a.analysis_type === activeAnalysisType) ??
      siteAnalysesQuery.data[0] ??
      null;
    setActiveOverlay(preferred);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSiteId, siteAnalysesQuery.data]);

  const cachedAnalyses = useMemo(() => {
    if (!selectedSiteId) return [];
    return analysisCacheBySite[selectedSiteId] ?? siteAnalysesQuery.data ?? [];
  }, [selectedSiteId, analysisCacheBySite, siteAnalysesQuery.data]);

  const handleSelectAnalysisLayer = (type: AnalysisType) => {
    setActiveAnalysisType(type);
    const cached = cachedAnalyses.find((a) => a.analysis_type === type);
    if (cached) {
      setActiveOverlay(cached);
    } else if (selectedSite?.analyses_available) {
      setActiveTab('analysis');
    }
  };

  const handleRunAnalysis = (type: AnalysisType, radiusKm: RadiusKm) => {
    setActiveAnalysisType(type);
    if (selectedSite && selectedSite.analyses_available) {
      runAnalysisMutation.mutate(
        {
          site_id: selectedSite.id,
          lat: null,
          lon: null,
          analysis_type: type,
          radius_km: radiusKm,
        },
        {
          onSuccess: (result) => {
            upsertSiteAnalysis(selectedSite.id, result);
            setActiveOverlay(result);
          },
        },
      );
      return;
    }

    if (!selectedSite && unmappedPoint) {
      runAnalysisMutation.mutate(
        {
          site_id: null,
          lat: unmappedPoint.lat,
          lon: unmappedPoint.lon,
          analysis_type: type,
          radius_km: radiusKm,
        },
        {
          onSuccess: (result) => {
            setActiveOverlay(result);
          },
        },
      );
    }
  };

  const handleSendChat = (message: string) => {
    const threadKey = selectedSite?.id ?? '__global__';
    appendChatMessage(threadKey, {
      id: `user-${Date.now()}`,
      role: 'user',
      content: message,
      sources: [],
      analyses: [],
      timestamp: new Date().toISOString(),
    });

    sendChatMutation.mutate(
      {
        session_id: getSessionId(),
        site_id: selectedSite?.id ?? null,
        message,
      },
      {
        onSuccess: (response) => {
          const targetSiteFromAction = response.map_actions.find(
            (act) => act.type === 'focus_site' && act.site_id,
          )?.site_id;
          const destThreadKey = targetSiteFromAction ?? threadKey;

          appendChatMessage(destThreadKey, {
            id: `assistant-${Date.now()}`,
            role: 'assistant',
            content: response.reply,
            sources: response.sources,
            analyses: response.analyses,
            toolTrace: response.tool_trace,
            model: response.model ?? null,
            timestamp: new Date().toISOString(),
          });

          if (destThreadKey !== threadKey) {
            appendChatMessage(threadKey, {
              id: `assistant-mirror-${Date.now()}`,
              role: 'assistant',
              content: response.reply,
              sources: response.sources,
              analyses: response.analyses,
              toolTrace: response.tool_trace,
              model: response.model ?? null,
              timestamp: new Date().toISOString(),
            });
          }

          for (const action of response.map_actions) {
            if (action.type === 'focus_site' && action.site_id) {
              selectSite(action.site_id);
              if (action.analysis_type) {
                setActiveAnalysisType(action.analysis_type);
              }
            } else if (action.type === 'filter_sites') {
              applyAgentFilters({
                province: action.province,
                commodityGroup: action.commodity_group,
                commodity: action.commodity,
              });
            } else if (action.type === 'reset_view') {
              resetFilters();
              selectSite(null);
              triggerMapReset();
            }
          }

          const firstAnalysis = response.analyses[0];
          if (firstAnalysis) {
            const ownerSiteId = firstAnalysis.site_id ?? selectedSite?.id;
            if (ownerSiteId) {
              upsertSiteAnalysis(ownerSiteId, firstAnalysis);
              if (ownerSiteId !== selectedSite?.id) {
                selectSite(ownerSiteId);
              }
            }
            setActiveAnalysisType(firstAnalysis.analysis_type);
            setActiveOverlay(firstAnalysis);
          }
        },
      },
    );
  };

  const handleActivateOverlay = (analysis: AnalysisResult) => {
    setActiveAnalysisType(analysis.analysis_type);
    setActiveOverlay(analysis);
  };

  const handleExportBrief = () => {
    if (!selectedSite) return;
    setActiveTab('brief');
  };

  const inspectorVisible = true;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#0D120F] text-zinc-100 print:h-auto print:overflow-visible print:bg-white">
      {/* Full-Bleed 2D Pakistan Map Canvas */}
      <div className="no-print absolute inset-0 z-0">
        <ErrorBoundary panelName="Pakistan Map">
          <PakistanMap
            sites={filteredSites}
            selectedSite={selectedSite}
            activeOverlay={activeOverlay}
            inspectorOpen={inspectorVisible}
            filterPopupOpen={isFilterPopupOpen}
          />
        </ErrorBoundary>
      </div>

      {/* Floating Glass UI Chrome Overlay */}
      <div className="pointer-events-none relative z-10 flex h-full w-full flex-col justify-between print:block print:h-auto">
        <div className="pointer-events-auto">
          <TopBar
            health={healthQuery.data}
            filteredCount={filteredSites.length}
            isFilterOpen={isFilterPopupOpen}
            onToggleFilterPopup={() => setIsFilterPopupOpen((v) => !v)}
            onExportBrief={handleExportBrief}
          />

          {sitesQuery.isError ? (
            <div className="no-print mx-3 mt-2">
              <ErrorBanner
                compact
                message="Failed to load mineral sites. Switch to Offline Demo mode in the top bar or retry."
                onRetry={() => sitesQuery.refetch()}
              />
            </div>
          ) : null}
        </div>

        {/* Floating Body Workspace: Left Filter Pop-Up | Center Dedicated Search Engine | Right Site Inspector */}
        <div className="flex min-h-0 flex-1 items-start justify-between gap-3 p-3 print:block print:p-0">
          <div className="max-h-full shrink-0">
            <ErrorBoundary panelName="Filter & Layer Pop-up">
              <LeftFilterRail
                isOpen={isFilterPopupOpen}
                onOpen={() => setIsFilterPopupOpen(true)}
                onClose={() => setIsFilterPopupOpen(false)}
                allSites={allSites}
                filteredSites={filteredSites}
                onSelectAnalysisLayer={handleSelectAnalysisLayer}
              />
            </ErrorBoundary>
          </div>

          <div className="min-w-0 flex-1 px-2">
            <ErrorBoundary panelName="Search Engine">
              <MapSearchEngine allSites={allSites} filteredSites={filteredSites} />
            </ErrorBoundary>
          </div>

          <div className="pointer-events-auto h-full shrink-0 print:h-auto">
            <ErrorBoundary panelName="Site Inspector">
              <RightInspector
                site={selectedSite}
                unmappedPoint={unmappedPoint}
                siteError={siteDetailQuery.error}
                cachedAnalyses={cachedAnalyses}
                activeOverlay={activeOverlay}
                isLoadingAnalyses={siteAnalysesQuery.isLoading}
                isRunningAnalysis={runAnalysisMutation.isPending}
                analysisError={runAnalysisMutation.error}
                isSendingChat={sendChatMutation.isPending}
                chatError={sendChatMutation.error}
                onRunAnalysis={handleRunAnalysis}
                onSendChat={handleSendChat}
                onActivateOverlay={handleActivateOverlay}
              />
            </ErrorBoundary>
          </div>
        </div>
      </div>
    </div>
  );
}

export default App;
