import { z } from 'zod';

/**
 * Integration Agreement Version 4 (frozen 8 Dec 2026) — Single Source of Truth.
 *
 * Rules enforced here:
 * - Never invent field names, endpoints, or response shapes.
 * - Every optional field uses `.nullish()` and stays `null` (never baking "N/A" into the schema).
 * - Always parse with `safeParse` via `normalizeSite` / `parseSitesSafely` so bad rows never crash.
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
export type ContractErrorCode = (typeof API_ERROR_CODES)[number];
export type ApiErrorCode = ContractErrorCode | 'TIMEOUT' | 'NETWORK_ERROR' | 'INVALID_RESPONSE';

const optionalText = z.string().nullish();

function cleanNullableString(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Raw Site schema — optional fields are `.nullish()` and never defaulted to "N/A".
 */
export const SiteSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  commodity: z.string().min(1),
  // Any non-empty string accepted so unknown commodity_group values fall back safely in UI styling
  commodity_group: z.string().min(1),
  deposit_type: optionalText,
  status: optionalText,
  province: z.string().min(1),
  district: optionalText,
  lat: z.number().finite().min(20).max(40).nullish(),
  lon: z.number().finite().min(58).max(80).nullish(),
  location_precision: z.enum(['exact', 'area']).nullish(),
  tier: z.union([z.literal(1), z.literal(2), z.literal(3)]).nullish(),
  verified: z.boolean().nullish(),
  data_origin: z.enum(['usgs', 'curated']).nullish(),
  summary: optionalText,
  source_name: optionalText,
  source_url: optionalText,
  analyses_available: z.boolean().nullish(),
});
export type RawSite = z.infer<typeof SiteSchema>;

/**
 * Normalized Site returned to the UI:
 * - Required Contract v4 fields have safe defaults per Section 1.3 (tier=3, verified=false, location_precision="area", analyses_available=false).
 * - Optional fields are explicitly `string | null` (never undefined, never "N/A").
 */
export interface Site {
  id: string;
  name: string;
  commodity: string;
  commodity_group: string;
  deposit_type: string | null;
  status: string | null;
  province: string;
  district: string | null;
  lat: number | null;
  lon: number | null;
  location_precision: 'exact' | 'area';
  tier: 1 | 2 | 3;
  verified: boolean;
  data_origin: 'usgs' | 'curated';
  summary: string | null;
  source_name: string | null;
  source_url: string | null;
  analyses_available: boolean;
}

export function normalizeSite(raw: unknown): Site | null {
  const parsed = SiteSchema.safeParse(raw);
  if (!parsed.success) return null;
  const d = parsed.data;
  return {
    id: d.id,
    name: d.name,
    commodity: d.commodity,
    commodity_group: d.commodity_group,
    deposit_type: cleanNullableString(d.deposit_type),
    status: cleanNullableString(d.status),
    province: d.province,
    district: cleanNullableString(d.district),
    lat: d.lat ?? null,
    lon: d.lon ?? null,
    location_precision: d.location_precision ?? 'area',
    tier: d.tier ?? 3,
    verified: d.verified ?? false,
    data_origin: d.data_origin ?? 'usgs',
    summary: cleanNullableString(d.summary),
    source_name: cleanNullableString(d.source_name),
    source_url: cleanNullableString(d.source_url),
    analyses_available: d.analyses_available ?? false,
  };
}

export function hasSiteCoordinates(site: Site): site is Site & { lat: number; lon: number } {
  return (
    typeof site.lat === 'number' &&
    Number.isFinite(site.lat) &&
    typeof site.lon === 'number' &&
    Number.isFinite(site.lon)
  );
}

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
  site_id: optionalText.transform(cleanNullableString),
  lat: z.number().finite(),
  lon: z.number().finite(),
  analysis_type: z.enum(ALLOWED_ANALYSIS_TYPES),
  radius_km: z.number().finite(),
  numbers: z
    .record(z.string(), z.number().finite().nullable())
    .nullish()
    .transform((v) => v ?? {}),
  overlay: OverlaySchema.nullish().transform((v) => v ?? null),
  explanation: optionalText.transform(cleanNullableString),
  cached: z.boolean().nullish().transform((v) => v ?? false),
  created_at: optionalText.transform(cleanNullableString),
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
  source_url: optionalText.transform(cleanNullableString),
});
export type ChatSource = z.infer<typeof ChatSourceSchema>;

export const ChatRequestSchema = z.object({
  session_id: z.string().min(1),
  site_id: z.string().min(1).nullable(),
  message: z.string().min(1),
});
export type ChatRequest = z.infer<typeof ChatRequestSchema>;

export const MapActionSchema = z.object({
  type: z.enum(['focus_site', 'filter_sites', 'reset_view']),
  site_id: optionalText.transform(cleanNullableString),
  analysis_type: z.enum(ALLOWED_ANALYSIS_TYPES).nullish().transform((v) => v ?? null),
  province: optionalText.transform(cleanNullableString),
  commodity_group: optionalText.transform(cleanNullableString),
  commodity: optionalText.transform(cleanNullableString),
});
export type MapAction = z.infer<typeof MapActionSchema>;

export const ToolTraceEntrySchema = z.object({
  tool: z.string().min(1),
  status: z.string().min(1),
  summary: z.string(),
});
export type ToolTraceEntry = z.infer<typeof ToolTraceEntrySchema>;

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
        if (parsed.success) valid.push(parsed.data);
      }
      return valid;
    }),
  map_actions: z
    .array(z.unknown())
    .nullish()
    .transform((items) => {
      if (!items) return [];
      const valid: MapAction[] = [];
      for (const item of items) {
        const parsed = MapActionSchema.safeParse(item);
        if (parsed.success) valid.push(parsed.data);
      }
      return valid;
    }),
  tool_trace: z
    .array(z.unknown())
    .nullish()
    .transform((items) => {
      if (!items) return [];
      const valid: ToolTraceEntry[] = [];
      for (const item of items) {
        const parsed = ToolTraceEntrySchema.safeParse(item);
        if (parsed.success) valid.push(parsed.data);
      }
      return valid;
    }),
  // Optional: displayed only if the backend returns it; never hardcoded.
  model: optionalText.transform(cleanNullableString),
});
export type ChatResponse = z.infer<typeof ChatResponseSchema>;

export const HealthResponseSchema = z.object({
  status: z.string(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const ApiErrorBodySchema = z.object({
  error: z.string().min(1),
  code: z.string().min(1),
});
export type ApiErrorBody = z.infer<typeof ApiErrorBodySchema>;

export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;

  constructor(message: string, status: number, code: ApiErrorCode) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export interface SafeParseListResult<T> {
  items: T[];
  skippedCount: number;
}

export function parseSitesSafely(raw: unknown): SafeParseListResult<Site> {
  const list = Array.isArray(raw) ? raw : null;
  if (!list) return { items: [], skippedCount: 0 };

  const items: Site[] = [];
  let skippedCount = 0;
  for (const row of list) {
    const normalized = normalizeSite(row);
    if (normalized) {
      items.push(normalized);
    } else {
      skippedCount += 1;
    }
  }
  return { items, skippedCount };
}

export function parseAnalysesSafely(raw: unknown): SafeParseListResult<AnalysisResult> {
  if (!Array.isArray(raw)) return { items: [], skippedCount: 0 };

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
