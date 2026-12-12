import type { DataMode } from '../config/env';
import type {
  AnalysisRequest,
  AnalysisResult,
  ChatHistoryMessage,
  ChatRequest,
  ChatResponse,
  Locality,
  Site,
} from '../types/contract';
import { liveApiDataSource } from './liveApi';
import { offlineBundleDataSource } from './offlineBundle';

export interface HealthStatus {
  online: boolean;
  mode: DataMode;
  message: string;
  checks: Record<string, string>;
}

export interface SiteQueryFilters {
  commodity?: string;
  commodity_group?: string;
  province?: string;
  tier?: 1 | 2 | 3;
  bbox?: string;
  q?: string;
}

export interface SitesFetchResult {
  sites: Site[];
  skippedCount: number;
  servedFrom: DataMode;
}

/** One interface implemented by the live API client and the offline bundle. */
export interface DataSource {
  readonly mode: DataMode;
  getHealth(): Promise<HealthStatus>;
  getSites(filters?: SiteQueryFilters): Promise<SitesFetchResult>;
  getSite(id: string): Promise<Site>;
  getSiteAnalyses(siteId: string): Promise<AnalysisResult[]>;
  /** Cached 10 km analyses for every site, used to draw the map layers. */
  getAllAnalyses(): Promise<AnalysisResult[]>;
  getSiteLocalities(siteId: string): Promise<Locality[]>;
  runAnalysis(request: AnalysisRequest): Promise<AnalysisResult>;
  chat(request: ChatRequest): Promise<ChatResponse>;
  getChatHistory(sessionId: string): Promise<ChatHistoryMessage[]>;
}

export function getDataSource(mode: DataMode): DataSource {
  return mode === 'offline' ? offlineBundleDataSource : liveApiDataSource;
}
