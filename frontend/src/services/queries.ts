import { useMutation, useQuery } from '@tanstack/react-query';
import type { AnalysisRequest, ChatRequest } from '../types/contract';
import {
  checkHealth,
  fetchSiteAnalyses,
  fetchSiteById,
  fetchSites,
  runAnalysis,
  sendChatMessage,
  type DataMode,
} from './dataAdapter';

export function useHealthQuery(mode: DataMode) {
  return useQuery({
    queryKey: ['health', mode],
    queryFn: () => checkHealth(mode),
    refetchInterval: mode === 'live' ? 30_000 : false,
    retry: false,
  });
}

export function useSitesQuery(mode: DataMode) {
  return useQuery({
    queryKey: ['sites', mode],
    queryFn: () => fetchSites(mode),
    staleTime: 60_000,
    retry: 1,
  });
}

export function useSiteDetailQuery(siteId: string | null, mode: DataMode) {
  return useQuery({
    queryKey: ['site', siteId, mode],
    queryFn: () => fetchSiteById(siteId!, mode),
    enabled: Boolean(siteId),
    staleTime: 60_000,
    retry: false,
  });
}

export function useSiteAnalysesQuery(siteId: string | null, mode: DataMode) {
  return useQuery({
    queryKey: ['site-analyses', siteId, mode],
    queryFn: () => fetchSiteAnalyses(siteId!, mode),
    enabled: Boolean(siteId),
    staleTime: 60_000,
    retry: false,
  });
}

export function useRunAnalysisMutation(mode: DataMode) {
  return useMutation({
    mutationFn: (request: AnalysisRequest) => runAnalysis(request, mode),
  });
}

export function useSendChatMutation(mode: DataMode) {
  return useMutation({
    mutationFn: (request: ChatRequest) => sendChatMessage(request, mode),
  });
}
