import type { DataMode } from '../config/env';
import type {
  AnalysisRequest,
  AnalysisResult,
  ChatRequest,
  ChatResponse,
  Site,
} from '../types/contract';
import { liveApiDataSource } from './liveApi';
import { offlineBundleDataSource } from './offlineBundle';

export interface HealthStatus {
  online: boolean;
  mode: DataMode;
  message: string;
}

export interface SiteQueryFilters {
  commodity?: string;
  commodity_group?: string;
  province?: string;
  tier?: 1 | 2 | 3;
  bbox?: string;
}

export interface SitesFetchResult {
  sites: Site[];
  skippedCount: number;
  servedFrom: DataMode;
}

/**
 * Single DataSource interface implemented by both LiveApi and OfflineBundle.
 */
export interface DataSource {
  readonly mode: DataMode;
  getHealth(): Promise<HealthStatus>;
  getSites(filters?: SiteQueryFilters): Promise<SitesFetchResult>;
  getSite(id: string): Promise<Site>;
  getSiteAnalyses(siteId: string): Promise<AnalysisResult[]>;
  runAnalysis(request: AnalysisRequest): Promise<AnalysisResult>;
  chat(request: ChatRequest): Promise<ChatResponse>;
}

export function getDataSource(mode: DataMode): DataSource {
  return mode === 'offline' ? offlineBundleDataSource : liveApiDataSource;
}
