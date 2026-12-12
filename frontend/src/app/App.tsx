import { useEffect, useMemo, useState } from 'react';
import { hasSiteCoordinates, type AnalysisResult, type AnalysisType, type ChatResponse, type RadiusKm } from '../types/contract';
import { circleRing, ringBounds, type LngLatBounds } from '../lib/coordinates';
import { buildBoundaries, buildMapOverlays, pickAnalyses, type AnalysisTarget } from '../lib/mapOverlays';
import { getSessionId } from '../lib/session';
import { useAllAnalyses, useAnalysis, useChat, useChatHistory, useHealth, useSite, useSiteAnalyses, useSiteLocalities, useSites } from '../api/queries';
import { threadKeyFor, useAppStore } from '../store/useAppStore';
import { ErrorBoundary } from '../components/ui/ErrorBoundary';
import { ErrorBanner } from '../components/ui/ErrorBanner';
import { MapSearchEngine } from '../components/ui/MapSearchEngine';
import { TopBar } from '../components/ui/TopBar';
import { LeftFilterRail } from '../features/filters/LeftFilterRail';
import { PakistanMap } from '../features/map/PakistanMap';
import { RightInspector } from '../features/inspector/RightInspector';

export function App() {
  const [isFilterOpen, setIsFilterOpen] = useState(false);

  const searchQuery = useAppStore((s) => s.searchQuery);
  const selectedCommodityGroups = useAppStore((s) => s.selectedCommodityGroups);
  const selectedCommodities = useAppStore((s) => s.selectedCommodities);
  const selectedProvince = useAppStore((s) => s.selectedProvince);
  const selectedTiers = useAppStore((s) => s.selectedTiers);
  const selectedSiteId = useAppStore((s) => s.selectedSiteId);
  const selectedLocalityId = useAppStore((s) => s.selectedLocalityId);
  const unmappedPoint = useAppStore((s) => s.unmappedPoint);
  const activeAnalysisType = useAppStore((s) => s.activeAnalysisType);
  const activeOverlay = useAppStore((s) => s.activeOverlay);
  const visibleLayers = useAppStore((s) => s.visibleLayers);
  const radiusKm = useAppStore((s) => s.radiusKm);
  const analysisCacheBySite = useAppStore((s) => s.analysisCacheBySite);
  const chatHydrated = useAppStore((s) => s.chatHydrated);

  const selectSite = useAppStore((s) => s.selectSite);
  const setUnmappedPoint = useAppStore((s) => s.setUnmappedPoint);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const setSelectedLocality = useAppStore((s) => s.setSelectedLocality);
  const setVisibleLayers = useAppStore((s) => s.setVisibleLayers);
  const setActiveAnalysisType = useAppStore((s) => s.setActiveAnalysisType);
  const setActiveOverlay = useAppStore((s) => s.setActiveOverlay);
  const setSiteAnalyses = useAppStore((s) => s.setSiteAnalyses);
  const upsertSiteAnalysis = useAppStore((s) => s.upsertSiteAnalysis);
  const appendChatMessage = useAppStore((s) => s.appendChatMessage);
  const hydrateChat = useAppStore((s) => s.hydrateChat);
  const applyAgentFilters = useAppStore((s) => s.applyAgentFilters);
  const resetFilters = useAppStore((s) => s.resetFilters);
  const triggerMapReset = useAppStore((s) => s.triggerMapReset);

  const sessionId = getSessionId();
  const healthQuery = useHealth();
  const sitesQuery = useSites();
  const siteDetailQuery = useSite(selectedSiteId);
  const siteAnalysesQuery = useSiteAnalyses(selectedSiteId);
  const siteLocalitiesQuery = useSiteLocalities(selectedSiteId);
  const allAnalysesQuery = useAllAnalyses();
  const chatHistoryQuery = useChatHistory(sessionId, !chatHydrated);
  const runAnalysisMutation = useAnalysis();
  const sendChatMutation = useChat();

  const allSites = useMemo(() => sitesQuery.data?.sites ?? [], [sitesQuery.data]);

  // Restore the chat threads of this browser session once the backend answers.
  useEffect(() => {
    if (chatHistoryQuery.data && !chatHydrated) hydrateChat(chatHistoryQuery.data);
  }, [chatHistoryQuery.data, chatHydrated, hydrateChat]);

  // An analysis error belongs to the request that caused it.
  const resetAnalysisError = runAnalysisMutation.reset;
  useEffect(() => {
    resetAnalysisError();
  }, [selectedSiteId, selectedLocalityId, unmappedPoint, radiusKm, activeAnalysisType, resetAnalysisError]);

  // Drop a selection that no longer exists in the loaded data set.
  useEffect(() => {
    if (allSites.length === 0 || !selectedSiteId) return;
    if (!allSites.some((s) => s.id === selectedSiteId)) selectSite(null);
  }, [allSites, selectedSiteId, selectSite]);

  const filteredSites = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allSites.filter((site) => {
      if (selectedCommodityGroups.length > 0 && !selectedCommodityGroups.includes(site.commodity_group)) return false;
      if (selectedCommodities.length > 0 && !selectedCommodities.includes(site.commodity)) return false;
      if (selectedProvince && site.province !== selectedProvince) return false;
      if (selectedTiers.length > 0 && !selectedTiers.includes(site.tier)) return false;
      if (q.length > 0) {
        const haystack = [site.id, site.name, site.commodity, site.commodity_group, site.province, site.district ?? '', site.deposit_type ?? '']
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [allSites, searchQuery, selectedCommodityGroups, selectedCommodities, selectedProvince, selectedTiers]);

  const selectedSite = useMemo(() => {
    if (!selectedSiteId) return null;
    return siteDetailQuery.data ?? allSites.find((s) => s.id === selectedSiteId) ?? null;
  }, [selectedSiteId, siteDetailQuery.data, allSites]);

  // When a site's cached analyses load, open the one matching the active type. A result the
  // user or the assistant just opened for this site is kept.
  useEffect(() => {
    if (!selectedSiteId || !siteAnalysesQuery.data) return;
    setSiteAnalyses(selectedSiteId, siteAnalysesQuery.data);
    if (useAppStore.getState().activeOverlay?.site_id === selectedSiteId) return;
    setActiveOverlay(siteAnalysesQuery.data.find((a) => a.analysis_type === activeAnalysisType) ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSiteId, siteAnalysesQuery.data]);

  const localities = useMemo(() => siteLocalitiesQuery.data ?? [], [siteLocalitiesQuery.data]);

  // A site without its own coordinates is analysed at a locality: preselect the analysed one.
  useEffect(() => {
    if (!selectedSite || hasSiteCoordinates(selectedSite) || selectedLocalityId) return;
    const mapped = localities.filter((l) => l.site_id === selectedSite.id && hasSiteCoordinates(l));
    const analysed = mapped.find((l) => siteAnalysesQuery.data?.some((a) => a.locality_id === l.id));
    const choice = analysed ?? mapped[0];
    if (choice) setSelectedLocality(choice.id);
  }, [selectedSite, selectedLocalityId, localities, siteAnalysesQuery.data, setSelectedLocality]);

  const cachedAnalyses = useMemo(() => {
    if (!selectedSiteId) return [];
    return analysisCacheBySite[selectedSiteId] ?? siteAnalysesQuery.data ?? [];
  }, [selectedSiteId, analysisCacheBySite, siteAnalysesQuery.data]);

  // Where the next analysis would run: the custom point, the chosen locality, or the site.
  const target = useMemo<AnalysisTarget | null>(() => {
    if (unmappedPoint) return { siteId: null, localityId: null, ...unmappedPoint };
    if (!selectedSite) return null;
    const locality = localities.find((l) => l.id === selectedLocalityId && l.site_id === selectedSite.id);
    if (locality && hasSiteCoordinates(locality)) return { siteId: selectedSite.id, localityId: locality.id, lat: locality.lat, lon: locality.lon };
    if (hasSiteCoordinates(selectedSite)) return { siteId: selectedSite.id, localityId: null, lat: selectedSite.lat, lon: selectedSite.lon };
    return null;
  }, [unmappedPoint, selectedSite, selectedLocalityId, localities]);

  const pickedAnalyses = useMemo(() => {
    const ids = new Set(filteredSites.map((s) => s.id));
    const ranThisSession = Object.values(analysisCacheBySite).flat();
    return pickAnalyses([...(allAnalysesQuery.data ?? []), ...ranThisSession], activeOverlay, ids, Boolean(unmappedPoint));
  }, [allAnalysesQuery.data, analysisCacheBySite, activeOverlay, filteredSites, unmappedPoint]);
  const mapOverlays = useMemo(() => buildMapOverlays(pickedAnalyses, visibleLayers), [pickedAnalyses, visibleLayers]);
  const boundaries = useMemo(() => buildBoundaries(pickedAnalyses, visibleLayers, target, radiusKm), [pickedAnalyses, visibleLayers, target, radiusKm]);
  const focusBounds = useMemo<LngLatBounds | null>(() => (target ? ringBounds(circleRing(target, radiusKm * 1.15)) : null), [target, radiusKm]);

  const handleRunAnalysis = (type: AnalysisType, radiusKm: RadiusKm) => {
    setActiveAnalysisType(type);
    if (selectedSite) {
      runAnalysisMutation.mutate(
        { site_id: selectedSite.id, locality_id: selectedLocalityId, lat: null, lon: null, analysis_type: type, radius_km: radiusKm },
        {
          onSuccess: (result) => {
            upsertSiteAnalysis(selectedSite.id, result);
            setActiveOverlay(result);
          },
        },
      );
      return;
    }
    if (unmappedPoint) {
      runAnalysisMutation.mutate(
        { site_id: null, lat: unmappedPoint.lat, lon: unmappedPoint.lon, analysis_type: type, radius_km: radiusKm },
        { onSuccess: (result) => setActiveOverlay(result) },
      );
    }
  };

  const applyMapActions = (response: ChatResponse) => {
    for (const action of response.map_actions) {
      if (action.type === 'focus_site' && action.site_id) {
        selectSite(action.site_id);
        if (action.analysis_type) setActiveAnalysisType(action.analysis_type);
      } else if (action.type === 'focus_point' && action.lat !== null && action.lon !== null) {
        setUnmappedPoint({ lat: action.lat, lon: action.lon });
        if (action.analysis_type) setActiveAnalysisType(action.analysis_type);
      } else if (action.type === 'show_layers' && action.layers) {
        setVisibleLayers(action.layers);
      } else if (action.type === 'filter_sites') {
        applyAgentFilters({ province: action.province, commodityGroup: action.commodity_group, commodity: action.commodity });
      } else if (action.type === 'reset_view') {
        resetFilters();
        selectSite(null);
        triggerMapReset();
      }
    }

    const firstAnalysis = response.analyses[0];
    if (firstAnalysis) {
      if (firstAnalysis.site_id) {
        upsertSiteAnalysis(firstAnalysis.site_id, firstAnalysis);
        if (firstAnalysis.site_id !== selectedSite?.id) selectSite(firstAnalysis.site_id);
      }
      if (!response.map_actions.some((a) => a.type === 'show_layers')) setActiveAnalysisType(firstAnalysis.analysis_type);
      setActiveOverlay(firstAnalysis);
    }
  };

  const handleSendChat = (message: string) => {
    const threadKey = threadKeyFor(selectedSite?.id);
    const now = new Date().toISOString();
    appendChatMessage(threadKey, { id: `user-${Date.now()}`, role: 'user', content: message, sources: [], analyses: [], timestamp: now });

    sendChatMutation.mutate(
      { session_id: sessionId, site_id: selectedSite?.id ?? null, message },
      {
        onSuccess: (response) => {
          appendChatMessage(threadKey, {
            id: `assistant-${Date.now()}`,
            role: 'assistant',
            content: response.reply,
            sources: response.sources,
            analyses: response.analyses,
            toolTrace: response.tool_trace,
            model: response.model ?? null,
            timestamp: new Date().toISOString(),
          });
          applyMapActions(response);
          // Keep the conversation visible even if a map action changed the selected site.
          setActiveTab('chat');
        },
      },
    );
  };

  const handleActivateOverlay = (analysis: AnalysisResult) => {
    if (analysis.site_id && analysis.site_id !== selectedSiteId) selectSite(analysis.site_id);
    setActiveAnalysisType(analysis.analysis_type);
    setActiveOverlay(analysis);
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-surface-app text-ink-900 print:h-auto print:overflow-visible print:bg-white">
      <div className="no-print">
        <TopBar
          health={healthQuery.data}
          filteredCount={filteredSites.length}
          totalCount={allSites.length}
          isFilterOpen={isFilterOpen}
          onToggleFilterPopup={() => setIsFilterOpen((v) => !v)}
          onExportBrief={() => setActiveTab('brief')}
        />
      </div>

      <div className="relative min-h-0 flex-1 print:block print:h-auto">
        <div className="no-print absolute inset-0">
          <ErrorBoundary panelName="Map">
            <PakistanMap sites={filteredSites} overlays={mapOverlays} boundaries={boundaries} localities={localities} focusBounds={focusBounds} filterPopupOpen={isFilterOpen} />
          </ErrorBoundary>
        </div>

        <div className="pointer-events-none relative z-10 flex h-full flex-col print:block print:h-auto">
          {sitesQuery.isError ? (
            <div className="no-print pointer-events-auto mx-3 mt-3">
              <ErrorBanner compact message="Mineral sites could not be loaded. Retry, or switch to offline mode." onRetry={() => sitesQuery.refetch()} />
            </div>
          ) : null}

          <div className="flex min-h-0 flex-1 items-start gap-3 p-3 print:block print:p-0">
            <div className="pointer-events-auto max-h-full shrink-0">
              <ErrorBoundary panelName="Filters">
                <LeftFilterRail isOpen={isFilterOpen} onClose={() => setIsFilterOpen(false)} allSites={allSites} filteredSites={filteredSites} />
              </ErrorBoundary>
            </div>

            <div className="min-w-0 flex-1">
              <ErrorBoundary panelName="Search">
                <MapSearchEngine allSites={allSites} filteredSites={filteredSites} />
              </ErrorBoundary>
            </div>

            <div className="pointer-events-auto h-full shrink-0 print:h-auto">
              <ErrorBoundary panelName="Site inspector">
                <RightInspector
                  site={selectedSite}
                  unmappedPoint={unmappedPoint}
                  siteError={siteDetailQuery.error}
                  localities={localities}
                  isLoadingLocalities={siteLocalitiesQuery.isLoading}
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
    </div>
  );
}

export default App;
