import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AnalysisRequest, ChatRequest } from '../types/contract';
import { useAppStore } from '../store/useAppStore';
import { getDataSource, type SiteQueryFilters } from './dataSource';

function useSource() {
  const dataMode = useAppStore((s) => s.dataMode);
  return { dataMode, source: getDataSource(dataMode) };
}

export function useHealth() {
  const { dataMode, source } = useSource();
  return useQuery({
    queryKey: ['health', dataMode],
    queryFn: () => source.getHealth(),
    refetchInterval: dataMode === 'live' ? 30_000 : false,
    retry: false,
  });
}

export function useSites(filters?: SiteQueryFilters) {
  const { dataMode, source } = useSource();
  return useQuery({
    queryKey: ['sites', dataMode, filters ?? null],
    queryFn: () => source.getSites(filters),
    staleTime: 60_000,
    retry: 1,
  });
}

export function useSite(siteId: string | null) {
  const { dataMode, source } = useSource();
  return useQuery({
    queryKey: ['site', siteId, dataMode],
    queryFn: () => source.getSite(siteId!),
    enabled: Boolean(siteId),
    staleTime: 60_000,
    retry: false,
  });
}

export function useSiteAnalyses(siteId: string | null) {
  const { dataMode, source } = useSource();
  return useQuery({
    queryKey: ['site-analyses', siteId, dataMode],
    queryFn: () => source.getSiteAnalyses(siteId!),
    enabled: Boolean(siteId),
    staleTime: 60_000,
    retry: false,
  });
}

export function useAllAnalyses() {
  const { dataMode, source } = useSource();
  return useQuery({
    queryKey: ['all-analyses', dataMode],
    queryFn: () => source.getAllAnalyses(),
    staleTime: 60_000,
    retry: 1,
  });
}

export function useSiteLocalities(siteId: string | null) {
  const { dataMode, source } = useSource();
  return useQuery({
    queryKey: ['site-localities', siteId, dataMode],
    queryFn: () => source.getSiteLocalities(siteId!),
    enabled: Boolean(siteId),
    staleTime: 5 * 60_000,
    retry: false,
  });
}

export function useChatHistory(sessionId: string, enabled: boolean) {
  const { dataMode, source } = useSource();
  return useQuery({
    queryKey: ['chat-history', sessionId, dataMode],
    queryFn: () => source.getChatHistory(sessionId),
    enabled: enabled && dataMode === 'live',
    staleTime: Infinity,
    retry: false,
  });
}

export function useAnalysis() {
  const { source } = useSource();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: AnalysisRequest) => source.runAnalysis(request),
    onSuccess: (result) => {
      if (!result.site_id) return;
      void queryClient.invalidateQueries({ queryKey: ['site-analyses', result.site_id] });
      void queryClient.invalidateQueries({ queryKey: ['all-analyses'] });
    },
  });
}

export function useChat() {
  const { source } = useSource();
  return useMutation({ mutationFn: (request: ChatRequest) => source.chat(request) });
}
