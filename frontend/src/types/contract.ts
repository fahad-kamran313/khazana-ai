import { z } from 'zod';

/**
 * Integration Agreement Version 4 (frozen 8 Dec 2026) — Single Source of Truth.
 * Never invent field names, endpoints, or response shapes outside this contract.
 */

export const SCREENING_DISCLAIMER =
  'Screening Information Only — Not a Resource Estimate' as const;

export const ALLOWED_COMMODITY_GROUPS = [
  'metal',
  'industrial',
  'energy',
  'gemstone',
] as const;
export type KnownCommodityGroup = (typeof ALLOWED_COMMODITY_GROUPS)[number];

export const ALLOWED_COMMODITIES = [
  'copper_gold',
  'iron',
  'chromite',
  'lead_zinc',
  'rare_earth',
  'antimony',
  'tungsten',
  'tin',
  'uranium',
  'sulphur',
  'salt',
  'gypsum',
  'limestone',
  'barite',
  'phosphate',
  'magnesite',
  'granite',
  'marble',
  'coal',
  'emerald',
  'ruby',
  'aquamarine',
  'peridot',
  'other',
] as const;
export type AllowedCommodity = (typeof ALLOWED_COMMODITIES)[number];

export const COMMODITY_GROUP_MAP: Record<KnownCommodityGroup, readonly AllowedCommodity[]> = {
  metal: [
    'copper_gold',
    'iron',
    'chromite',
    'lead_zinc',
    'rare_earth',
    'antimony',
    'tungsten',
    'tin',
  ],
  industrial: [
    'sulphur',
    'salt',
    'gypsum',
    'limestone',
    'barite',
    'phosphate',
    'magnesite',
    'granite',
    'marble',
  ],
  energy: ['coal', 'uranium'],
  gemstone: ['emerald', 'ruby', 'aquamarine', 'peridot'],
};

export const ALLOWED_PROVINCES = [
  'Balochistan',
  'Punjab',
  'Sindh',
  'Khyber Pakhtunkhwa',
  'Gilgit-Baltistan',
  'Azad Kashmir',
] as const;
export type AllowedProvince = (typeof ALLOWED_PROVINCES)[number];

export const ALLOWED_STATUSES = [
  'producing',
  'development',
  'exploration',
  'occurrence',
] as const;
export type SiteStatus = (typeof ALLOWED_STATUSES)[number];

export const ALLOWED_ANALYSIS_TYPES = [
  'iron_oxide',
  'clay_alteration',
  'terrain',
  'ndvi',
  'regional_anomaly',
] as const;
export type AnalysisType = (typeof ALLOWED_ANALYSIS_TYPES)[number];

export const ALLOWED_RADII_KM = [5, 10, 25] as const;
export type RadiusKm = (typeof ALLOWED_RADII_KM)[number];
export const DEFAULT_RADIUS_KM: RadiusKm = 10;

export const API_ERROR_CODES = [
  'SITE_NOT_FOUND',
  'INVALID_INPUT',
  'ANALYSIS_FAILED',
  'LLM_UNAVAILABLE',
  'INTERNAL_ERROR',
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

const nullableString = z
  .string()
  .nullish()
  .transform((val) => {
    if (val === null || val === undefined) return null;
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
  });

export const SiteSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  commodity: z.string().min(1),
  // Accept any non-empty string so unknown commodity_group values fall back safely instead of crashing
  commodity_group: z.string().min(1),
  deposit_type: nullableString,
  status: nullableString,
  province: z.string().min(1),
  district: nullableString,
  lat: z.number().finite().min(20).max(40),
  lon: z.number().finite().min(58).max(80),
  location_precision: z.enum(['exact', 'area']).default('area'),
  tier: z.union([z.literal(1), z.literal(2), z.literal(3)]).default(3),
  verified: z.boolean().default(false),
  data_origin: z.enum(['usgs', 'curated']).default('usgs'),
  summary: nullableString,
  source_name: nullableString,
  source_url: nullableString,
  analyses_available: z.boolean().default(false),
});
export type Site = z.infer<typeof SiteSchema>;

export const OverlayBoundsSchema = z.object({
  south: z.number().finite(),
  west: z.number().finite(),
  north: z.number().finite(),
  east: z.number().finite(),
});
export type OverlayBounds = z.infer<typeof OverlayBoundsSchema>;

export const OverlayLegendSchema = z.object({
  label: z.string().min(1),
  min: z.number().finite(),
  max: z.number().finite(),
});
export type OverlayLegend = z.infer<typeof OverlayLegendSchema>;

export const OverlaySchema = z.object({
  image_url: z.string().min(1),
  bounds: OverlayBoundsSchema,
  legend: OverlayLegendSchema.nullish().transform((v) => v ?? null),
});
export type AnalysisOverlay = z.infer<typeof OverlaySchema>;

export const AnalysisResultSchema = z.object({
  analysis_id: z.string().min(1),
  site_id: nullableString,
  lat: z.number().finite(),
  lon: z.number().finite(),
  analysis_type: z.enum(ALLOWED_ANALYSIS_TYPES),
  radius_km: z.number().finite(),
  numbers: z
    .record(z.string(), z.number().finite().nullable())
    .nullish()
    .transform((v) => v ?? {}),
  overlay: OverlaySchema.nullish().transform((v) => v ?? null),
  explanation: nullableString,
  cached: z.boolean().nullish().transform((v) => v ?? false),
  created_at: nullableString,
});
export type AnalysisResult = z.infer<typeof AnalysisResultSchema>;

export interface SiteAnalysisRequest {
  site_id: string;
  lat: null;
  lon: null;
  analysis_type: AnalysisType;
  radius_km: RadiusKm;
}

export interface PointAnalysisRequest {
  site_id: null;
  lat: number;
  lon: number;
  analysis_type: AnalysisType;
  radius_km: RadiusKm;
}

export type AnalysisRequest = SiteAnalysisRequest | PointAnalysisRequest;

export const ChatSourceSchema = z.object({
  source_name: z.string().min(1),
  source_url: nullableString,
});
export type ChatSource = z.infer<typeof ChatSourceSchema>;

export const ChatResponseSchema = z.object({
  session_id: z.string().min(1),
  reply: z.string(),
  sources: z
    .array(ChatSourceSchema)
    .nullish()
    .transform((v) => v ?? []),
  analyses: z
    .array(z.unknown())
    .nullish()
    .transform((items) => {
      if (!items) return [];
      const valid: AnalysisResult[] = [];
      for (const item of items) {
        const parsed = AnalysisResultSchema.safeParse(item);
        if (parsed.success) {
          valid.push(parsed.data);
        }
      }
      return valid;
    }),
  // Optional: only shown if the backend explicitly includes a model string; never hardcoded.
  model: nullableString.optional(),
});
export type ChatResponse = z.infer<typeof ChatResponseSchema>;

export interface ChatRequest {
  session_id: string;
  site_id: string | null;
  message: string;
}

export const HealthResponseSchema = z.object({
  status: z.string(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const ApiErrorBodySchema = z.object({
  error: z.string().min(1),
  code: z.string().min(1),
});
export type ApiErrorBody = z.infer<typeof ApiErrorBodySchema>;

export interface SafeParseListResult<T> {
  items: T[];
  skippedCount: number;
}

export function parseSitesSafely(raw: unknown): SafeParseListResult<Site> {
  if (!Array.isArray(raw)) {
    return { items: [], skippedCount: 0 };
  }
  const items: Site[] = [];
  let skippedCount = 0;
  for (const row of raw) {
    const parsed = SiteSchema.safeParse(row);
    if (parsed.success) {
      items.push(parsed.data);
    } else {
      skippedCount += 1;
    }
  }
  return { items, skippedCount };
}

export function parseAnalysesSafely(raw: unknown): SafeParseListResult<AnalysisResult> {
  if (!Array.isArray(raw)) {
    return { items: [], skippedCount: 0 };
  }
  const items: AnalysisResult[] = [];
  let skippedCount = 0;
  for (const row of raw) {
    const parsed = AnalysisResultSchema.safeParse(row);
    if (parsed.success) {
      items.push(parsed.data);
    } else {
      skippedCount += 1;
    }
  }
  return { items, skippedCount };
}
