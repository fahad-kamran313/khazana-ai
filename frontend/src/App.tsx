import { useEffect, useMemo } from 'react';
import type { AnalysisResult, AnalysisType, RadiusKm } from './types/contract';
import { getSessionId } from './lib/session';
import {
  useHealthQuery,
  useRunAnalysisMutation,
  useSendChatMutation,
  useSiteAnalysesQuery,
  useSiteDetailQuery,
  useSitesQuery,
} from './services/queries';
import { useAppStore } from './store/useAppStore';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { ErrorBanner } from './components/common/ErrorBanner';
import { TopBar } from './components/layout/TopBar';
import { LeftFilterRail } from './components/rail/LeftFilterRail';
import { PakistanMap } from './components/map/PakistanMap';
import { RightInspector } from './components/inspector/RightInspector';

export function App() {
  const dataMode = useAppStore((s) => s.dataMode);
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

  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const setActiveAnalysisType = useAppStore((s) => s.setActiveAnalysisType);
  const setActiveOverlay = useAppStore((s) => s.setActiveOverlay);
  const setSiteAnalyses = useAppStore((s) => s.setSiteAnalyses);
  const upsertSiteAnalysis = useAppStore((s) => s.upsertSiteAnalysis);
  const appendChatMessage = useAppStore((s) => s.appendChatMessage);

  const healthQuery = useHealthQuery(dataMode);
  const sitesQuery = useSitesQuery(dataMode);
  const siteDetailQuery = useSiteDetailQuery(selectedSiteId, dataMode);
  const siteAnalysesQuery = useSiteAnalysesQuery(selectedSiteId, dataMode);
  const runAnalysisMutation = useRunAnalysisMutation(dataMode);
  const sendChatMutation = useSendChatMutation(dataMode);

  const allSites = useMemo(() => sitesQuery.data?.sites ?? [], [sitesQuery.data]);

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

  // Sync fetched cached analyses into store and display initial overlay if available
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
          appendChatMessage(threadKey, {
            id: `assistant-${Date.now()}`,
            role: 'assistant',
            content: response.reply,
            sources: response.sources,
            analyses: response.analyses,
            model: response.model ?? null,
            timestamp: new Date().toISOString(),
          });

          // Contract v4 Section 2.8: automatically activate overlays returned by chat
          const firstAnalysis = response.analyses[0];
          if (firstAnalysis) {
            if (selectedSite?.id && firstAnalysis.site_id === selectedSite.id) {
              upsertSiteAnalysis(selectedSite.id, firstAnalysis);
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

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#070b14] text-slate-100 print:h-auto print:overflow-visible print:bg-white">
      <TopBar
        health={healthQuery.data}
        totalCount={allSites.length}
        filteredCount={filteredSites.length}
        onExportBrief={handleExportBrief}
      />

      {sitesQuery.isError ? (
        <div className="no-print border-b border-slate-800 bg-[#0b1120] px-4 py-2">
          <ErrorBanner
            compact
            message="Failed to load mineral sites. Switch to Offline Demo mode in the top bar or retry."
            onRetry={() => sitesQuery.refetch()}
          />
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 overflow-hidden print:block print:overflow-visible">
        <ErrorBoundary panelName="Filter & Layer Rail">
          <LeftFilterRail
            allSites={allSites}
            filteredSites={filteredSites}
            onSelectAnalysisLayer={handleSelectAnalysisLayer}
          />
        </ErrorBoundary>

        <ErrorBoundary panelName="Pakistan Map">
          <PakistanMap
            sites={filteredSites}
            selectedSite={selectedSite}
            activeOverlay={activeOverlay}
          />
        </ErrorBoundary>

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
  );
}

export default App;
