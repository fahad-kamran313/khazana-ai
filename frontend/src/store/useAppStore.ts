import { create } from 'zustand';
import {
  DEFAULT_RADIUS_KM,
  type AnalysisResult,
  type AnalysisType,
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

export interface UnmappedPoint {
  lat: number;
  lon: number;
}

interface AppState {
  dataMode: DataMode;
  searchQuery: string;
  selectedCommodityGroups: string[];
  selectedCommodities: string[];
  selectedProvince: string | null;
  selectedTiers: Array<1 | 2 | 3>;

  selectedSiteId: string | null;
  unmappedPoint: UnmappedPoint | null;
  activeTab: InspectorTab;

  activeAnalysisType: AnalysisType;
  radiusKm: RadiusKm;
  activeOverlay: AnalysisResult | null;
  overlayVisible: boolean;
  overlayOpacity: number;
  analysisCacheBySite: Record<string, AnalysisResult[]>;

  chatByKey: Record<string, ChatMessageEntry[]>;
  mapResetToken: number;
  mapFocusToken: number;

  setDataMode: (mode: DataMode) => void;
  setSearchQuery: (q: string) => void;
  toggleCommodityGroup: (group: string) => void;
  toggleCommodity: (commodity: string) => void;
  setSelectedProvince: (province: string | null) => void;
  toggleTier: (tier: 1 | 2 | 3) => void;
  resetFilters: () => void;
  applyAgentFilters: (filters: {
    province?: string | null;
    commodityGroup?: string | null;
    commodity?: string | null;
  }) => void;
  triggerMapReset: () => void;

  selectSite: (siteId: string | null) => void;
  setUnmappedPoint: (point: UnmappedPoint | null) => void;
  setActiveTab: (tab: InspectorTab) => void;

  setActiveAnalysisType: (type: AnalysisType) => void;
  setRadiusKm: (radius: RadiusKm) => void;
  setActiveOverlay: (overlay: AnalysisResult | null) => void;
  setOverlayVisible: (visible: boolean) => void;
  setOverlayOpacity: (opacity: number) => void;
  upsertSiteAnalysis: (siteId: string, analysis: AnalysisResult) => void;
  setSiteAnalyses: (siteId: string, analyses: AnalysisResult[]) => void;

  appendChatMessage: (threadKey: string, entry: ChatMessageEntry) => void;
}

export const useAppStore = create<AppState>((set) => ({
  dataMode: getInitialDataMode(),
  searchQuery: '',
  selectedCommodityGroups: [],
  selectedCommodities: [],
  selectedProvince: null,
  selectedTiers: [],

  selectedSiteId: 'PK001',
  unmappedPoint: null,
  activeTab: 'details',

  activeAnalysisType: 'clay_alteration',
  radiusKm: DEFAULT_RADIUS_KM,
  activeOverlay: null,
  overlayVisible: true,
  overlayOpacity: 0.75,
  analysisCacheBySite: {},

  chatByKey: {},
  mapResetToken: 0,
  mapFocusToken: 0,

  setDataMode: (dataMode) => set({ dataMode }),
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
    set({
      searchQuery: '',
      selectedCommodityGroups: [],
      selectedCommodities: [],
      selectedProvince: null,
      selectedTiers: [],
    }),

  applyAgentFilters: ({ province, commodityGroup, commodity }) =>
    set({
      searchQuery: '',
      selectedProvince: province ?? null,
      selectedCommodityGroups: commodityGroup ? [commodityGroup] : [],
      selectedCommodities: commodity ? [commodity] : [],
      selectedTiers: [],
    }),

  triggerMapReset: () =>
    set((state) => ({
      mapResetToken: state.mapResetToken + 1,
    })),

  selectSite: (selectedSiteId) =>
    set((state) => ({
      selectedSiteId,
      unmappedPoint: null,
      mapFocusToken: selectedSiteId ? state.mapFocusToken + 1 : state.mapFocusToken,
    })),

  setUnmappedPoint: (unmappedPoint) =>
    set({
      unmappedPoint,
      selectedSiteId: unmappedPoint ? null : undefined,
      activeTab: unmappedPoint ? 'analysis' : 'details',
    }),

  setActiveTab: (activeTab) => set({ activeTab }),

  setActiveAnalysisType: (activeAnalysisType) => set({ activeAnalysisType }),
  setRadiusKm: (radiusKm) => set({ radiusKm }),
  setActiveOverlay: (activeOverlay) =>
    set({
      activeOverlay,
      overlayVisible: activeOverlay ? true : false,
    }),
  setOverlayVisible: (overlayVisible) => set({ overlayVisible }),
  setOverlayOpacity: (overlayOpacity) =>
    set({ overlayOpacity: Math.min(1, Math.max(0, overlayOpacity)) }),

  upsertSiteAnalysis: (siteId, analysis) =>
    set((state) => {
      const existing = state.analysisCacheBySite[siteId] ?? [];
      const filtered = existing.filter(
        (a) => !(a.analysis_type === analysis.analysis_type && a.radius_km === analysis.radius_km),
      );
      return {
        analysisCacheBySite: {
          ...state.analysisCacheBySite,
          [siteId]: [analysis, ...filtered],
        },
      };
    }),

  setSiteAnalyses: (siteId, analyses) =>
    set((state) => ({
      analysisCacheBySite: {
        ...state.analysisCacheBySite,
        [siteId]: analyses,
      },
    })),

  appendChatMessage: (threadKey, entry) =>
    set((state) => ({
      chatByKey: {
        ...state.chatByKey,
        [threadKey]: [...(state.chatByKey[threadKey] ?? []), entry],
      },
    })),
}));
