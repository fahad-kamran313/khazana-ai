import { useMutation, useQuery } from '@tanstack/react-query';
import type { AnalysisRequest, ChatRequest } from '../types/contract';
import { useAppStore } from '../store/useAppStore';
import { getDataSource, type SiteQueryFilters } from './dataSource';

export function useHealth() {
  const dataMode = useAppStore((s) => s.dataMode);
  const source = getDataSource(dataMode);
  return useQuery({
    queryKey: ['health', dataMode],
    queryFn: () => source.getHealth(),
    refetchInterval: dataMode === 'live' ? 30_000 : false,
    retry: false,
  });
}

export function useSites(filters?: SiteQueryFilters) {
  const dataMode = useAppStore((s) => s.dataMode);
  const source = getDataSource(dataMode);
  return useQuery({
    queryKey: ['sites', dataMode, filters ?? null],
    queryFn: () => source.getSites(filters),
    staleTime: 60_000,
    retry: 1,
  });
}

export function useSite(siteId: string | null) {
  const dataMode = useAppStore((s) => s.dataMode);
  const source = getDataSource(dataMode);
  return useQuery({
    queryKey: ['site', siteId, dataMode],
    queryFn: () => source.getSite(siteId!),
    enabled: Boolean(siteId),
    staleTime: 60_000,
    retry: false,
  });
}

export function useSiteAnalyses(siteId: string | null) {
  const dataMode = useAppStore((s) => s.dataMode);
  const source = getDataSource(dataMode);
  return useQuery({
    queryKey: ['site-analyses', siteId, dataMode],
    queryFn: () => source.getSiteAnalyses(siteId!),
    enabled: Boolean(siteId),
    staleTime: 60_000,
    retry: false,
  });
}

export function useAnalysis() {
  const dataMode = useAppStore((s) => s.dataMode);
  const source = getDataSource(dataMode);
  return useMutation({
    mutationFn: (request: AnalysisRequest) => source.runAnalysis(request),
  });
}

export function useChat() {
  const dataMode = useAppStore((s) => s.dataMode);
  const source = getDataSource(dataMode);
  return useMutation({
    mutationFn: (request: ChatRequest) => source.chat(request),
  });
}
