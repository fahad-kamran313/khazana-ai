import { create } from 'zustand';
import {
  DEFAULT_RADIUS_KM,
  type AnalysisResult,
  type AnalysisType,
  type ChatHistoryMessage,
  type ChatSource,
  type RadiusKm,
  type ToolTraceEntry,
} from '../types/contract';
import { getInitialDataMode, type DataMode } from '../config/env';

export type InspectorTab = 'details' | 'chat' | 'analysis' | 'brief';

export interface ChatMessageEntry {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sources: ChatSource[];
  analyses: AnalysisResult[];
  toolTrace?: ToolTraceEntry[];
  model?: string | null;
  timestamp: string;
}

export interface MapPoint {
  lat: number;
  lon: number;
}

export const GLOBAL_THREAD_KEY = '__global__';

export function threadKeyFor(siteId: string | null | undefined): string {
  return siteId ?? GLOBAL_THREAD_KEY;
}

interface AppState {
  dataMode: DataMode;
  searchQuery: string;
  selectedCommodityGroups: string[];
  selectedCommodities: string[];
  selectedProvince: string | null;
  selectedTiers: Array<1 | 2 | 3>;

  selectedSiteId: string | null;
  selectedLocalityId: string | null;
  unmappedPoint: MapPoint | null;
  activeTab: InspectorTab;

  activeAnalysisType: AnalysisType;
  radiusKm: RadiusKm;
  activeOverlay: AnalysisResult | null;
  /** Layers drawn on every site, bottom to top. */
  visibleLayers: AnalysisType[];
  layerOpacity: Record<AnalysisType, number>;
  showBoundaries: boolean;
  showProvinces: boolean;
  showLabels: boolean;
  analysisCacheBySite: Record<string, AnalysisResult[]>;

  chatByKey: Record<string, ChatMessageEntry[]>;
  chatHydrated: boolean;
  mapResetToken: number;
  mapFocusToken: number;

  setDataMode: (mode: DataMode) => void;
  setSearchQuery: (q: string) => void;
  toggleCommodityGroup: (group: string) => void;
  toggleCommodity: (commodity: string) => void;
  setSelectedProvince: (province: string | null) => void;
  toggleTier: (tier: 1 | 2 | 3) => void;
  resetFilters: () => void;
  applyAgentFilters: (filters: { province?: string | null; commodityGroup?: string | null; commodity?: string | null }) => void;
  triggerMapReset: () => void;

  selectSite: (siteId: string | null) => void;
  setSelectedLocality: (localityId: string | null) => void;
  setUnmappedPoint: (point: MapPoint | null) => void;
  setActiveTab: (tab: InspectorTab) => void;

  setActiveAnalysisType: (type: AnalysisType) => void;
  setRadiusKm: (radius: RadiusKm) => void;
  setActiveOverlay: (overlay: AnalysisResult | null) => void;
  toggleLayer: (type: AnalysisType) => void;
  setVisibleLayers: (types: AnalysisType[]) => void;
  setLayerOpacity: (type: AnalysisType, opacity: number) => void;
  toggleMapFeature: (feature: 'showBoundaries' | 'showProvinces' | 'showLabels') => void;
  upsertSiteAnalysis: (siteId: string, analysis: AnalysisResult) => void;
  setSiteAnalyses: (siteId: string, analyses: AnalysisResult[]) => void;

  appendChatMessage: (threadKey: string, entry: ChatMessageEntry) => void;
  hydrateChat: (messages: ChatHistoryMessage[]) => void;
  /** Removes one account's chat and results when it signs out. */
  clearUserData: () => void;
}

export const useAppStore = create<AppState>((set) => ({
  dataMode: getInitialDataMode(),
  searchQuery: '',
  selectedCommodityGroups: [],
  selectedCommodities: [],
  selectedProvince: null,
  selectedTiers: [],

  selectedSiteId: null,
  selectedLocalityId: null,
  unmappedPoint: null,
  activeTab: 'details',

  activeAnalysisType: 'clay_alteration',
  radiusKm: DEFAULT_RADIUS_KM,
  activeOverlay: null,
  visibleLayers: ['clay_alteration'],
  layerOpacity: { iron_oxide: 0.75, clay_alteration: 0.75, terrain: 0.75, ndvi: 0.75, regional_anomaly: 0.75 },
  showBoundaries: true,
  showProvinces: true,
  showLabels: true,
  analysisCacheBySite: {},

  chatByKey: {},
  chatHydrated: false,
  mapResetToken: 0,
  mapFocusToken: 0,

  setDataMode: (dataMode) => set({ dataMode, chatHydrated: false, activeOverlay: null, analysisCacheBySite: {}, radiusKm: DEFAULT_RADIUS_KM }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),

  toggleCommodityGroup: (group) =>
    set((state) => ({
      selectedCommodityGroups: state.selectedCommodityGroups.includes(group)
        ? state.selectedCommodityGroups.filter((g) => g !== group)
        : [...state.selectedCommodityGroups, group],
    })),

  toggleCommodity: (commodity) =>
    set((state) => ({
      selectedCommodities: state.selectedCommodities.includes(commodity)
        ? state.selectedCommodities.filter((c) => c !== commodity)
        : [...state.selectedCommodities, commodity],
    })),

  setSelectedProvince: (selectedProvince) => set({ selectedProvince }),

  toggleTier: (tier) =>
    set((state) => ({
      selectedTiers: state.selectedTiers.includes(tier)
        ? state.selectedTiers.filter((t) => t !== tier)
        : [...state.selectedTiers, tier],
    })),

  resetFilters: () =>
    set({ searchQuery: '', selectedCommodityGroups: [], selectedCommodities: [], selectedProvince: null, selectedTiers: [] }),

  applyAgentFilters: ({ province, commodityGroup, commodity }) =>
    set({
      searchQuery: '',
      selectedProvince: province ?? null,
      selectedCommodityGroups: commodityGroup ? [commodityGroup] : [],
      selectedCommodities: commodity ? [commodity] : [],
      selectedTiers: [],
    }),

  triggerMapReset: () => set((state) => ({ mapResetToken: state.mapResetToken + 1 })),

  selectSite: (selectedSiteId) =>
    set((state) => ({
      selectedSiteId,
      selectedLocalityId: null,
      unmappedPoint: null,
      activeOverlay: selectedSiteId ? state.activeOverlay : null,
      mapFocusToken: selectedSiteId ? state.mapFocusToken + 1 : state.mapFocusToken,
    })),

  setSelectedLocality: (selectedLocalityId) => set({ selectedLocalityId }),

  setUnmappedPoint: (unmappedPoint) =>
    set((state) => ({
      unmappedPoint,
      selectedSiteId: unmappedPoint ? null : state.selectedSiteId,
      selectedLocalityId: unmappedPoint ? null : state.selectedLocalityId,
      activeOverlay: unmappedPoint ? null : state.activeOverlay,
      activeTab: unmappedPoint ? 'analysis' : state.activeTab,
      mapFocusToken: unmappedPoint ? state.mapFocusToken + 1 : state.mapFocusToken,
    })),

  setActiveTab: (activeTab) => set({ activeTab }),

  // Choosing an analysis also draws it: it replaces a single layer, or joins a stack on top.
  setActiveAnalysisType: (activeAnalysisType) =>
    set((state) => ({
      activeAnalysisType,
      visibleLayers:
        state.visibleLayers.length <= 1
          ? [activeAnalysisType]
          : [...state.visibleLayers.filter((t) => t !== activeAnalysisType), activeAnalysisType],
    })),
  setRadiusKm: (radiusKm) => set({ radiusKm }),
  setActiveOverlay: (activeOverlay) => set({ activeOverlay }),
  toggleLayer: (type) =>
    set((state) =>
      state.visibleLayers.includes(type)
        ? { visibleLayers: state.visibleLayers.filter((t) => t !== type) }
        : { visibleLayers: [...state.visibleLayers, type], activeAnalysisType: type },
    ),
  setVisibleLayers: (types) => set({ visibleLayers: Array.from(new Set(types)) }),
  setLayerOpacity: (type, opacity) =>
    set((state) => ({ layerOpacity: { ...state.layerOpacity, [type]: Math.min(1, Math.max(0, opacity)) } })),
  toggleMapFeature: (feature) => set((state) => ({ [feature]: !state[feature] })),

  upsertSiteAnalysis: (siteId, analysis) =>
    set((state) => {
      const existing = state.analysisCacheBySite[siteId] ?? [];
      const filtered = existing.filter(
        (a) =>
          !(
            a.analysis_type === analysis.analysis_type &&
            a.radius_km === analysis.radius_km &&
            (a.locality_id ?? null) === (analysis.locality_id ?? null)
          ),
      );
      return { analysisCacheBySite: { ...state.analysisCacheBySite, [siteId]: [analysis, ...filtered] } };
    }),

  setSiteAnalyses: (siteId, analyses) =>
    set((state) => ({ analysisCacheBySite: { ...state.analysisCacheBySite, [siteId]: analyses } })),

  appendChatMessage: (threadKey, entry) =>
    set((state) => ({
      chatByKey: { ...state.chatByKey, [threadKey]: [...(state.chatByKey[threadKey] ?? []), entry] },
    })),

  clearUserData: () =>
    set({ chatByKey: {}, chatHydrated: false, analysisCacheBySite: {}, activeOverlay: null, selectedSiteId: null, selectedLocalityId: null, unmappedPoint: null, activeTab: 'details' }),

  hydrateChat: (messages) =>
    set((state) => {
      if (state.chatHydrated) return { chatHydrated: true };
      const chatByKey: Record<string, ChatMessageEntry[]> = {};
      for (const msg of messages) {
        const key = threadKeyFor(msg.site_id);
        (chatByKey[key] ??= []).push({
          id: `history-${msg.id}`,
          role: msg.role,
          content: msg.content,
          sources: [],
          analyses: [],
          timestamp: msg.created_at ?? new Date().toISOString(),
        });
      }
      // Messages sent during this page load win over stored history for the same thread.
      for (const [key, entries] of Object.entries(state.chatByKey)) {
        chatByKey[key] = [...(chatByKey[key] ?? []), ...entries];
      }
      return { chatByKey, chatHydrated: true };
    }),
}));
