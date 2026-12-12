import { z } from 'zod';

/**
 * API contract shared with the FastAPI backend (backend/main.py).
 *
 * Rules:
 * - Optional fields use `.nullish()` and normalise to `null`, never to placeholder text.
 * - Lists are parsed row by row with `safeParse` so one bad record never breaks the UI.
 */

export const SCREENING_DISCLAIMER = 'Screening information only. Not a resource estimate.' as const;

export const ALLOWED_COMMODITY_GROUPS = ['metal', 'industrial', 'energy', 'gemstone'] as const;
export type KnownCommodityGroup = (typeof ALLOWED_COMMODITY_GROUPS)[number];

export const ALLOWED_COMMODITIES = [
  'copper_gold', 'iron', 'chromite', 'lead_zinc', 'rare_earth', 'antimony', 'tungsten', 'tin',
  'uranium', 'sulphur', 'salt', 'gypsum', 'limestone', 'barite', 'phosphate', 'magnesite',
  'granite', 'marble', 'coal', 'emerald', 'ruby', 'aquamarine', 'peridot', 'other',
] as const;
export type AllowedCommodity = (typeof ALLOWED_COMMODITIES)[number];

export const ALLOWED_PROVINCES = [
  'Balochistan', 'Punjab', 'Sindh', 'Khyber Pakhtunkhwa', 'Gilgit-Baltistan', 'Azad Kashmir',
] as const;
export type AllowedProvince = (typeof ALLOWED_PROVINCES)[number];

export const ALLOWED_STATUSES = ['producing', 'development', 'exploration', 'occurrence'] as const;
export type SiteStatus = (typeof ALLOWED_STATUSES)[number];

export const ALLOWED_ANALYSIS_TYPES = [
  'iron_oxide', 'clay_alteration', 'terrain', 'ndvi', 'regional_anomaly',
] as const;
export type AnalysisType = (typeof ALLOWED_ANALYSIS_TYPES)[number];

export const ALLOWED_RADII_KM = [5, 10, 25] as const;
export type RadiusKm = (typeof ALLOWED_RADII_KM)[number];
export const DEFAULT_RADIUS_KM: RadiusKm = 10;

/** Pakistan bounding box used by both the backend validator and the map click handler. */
export const PAKISTAN_BOUNDS = { minLat: 23, maxLat: 38, minLon: 60, maxLon: 78 } as const;

export const API_ERROR_CODES = [
  'SITE_NOT_FOUND', 'INVALID_INPUT', 'ANALYSIS_FAILED', 'LLM_UNAVAILABLE', 'INTERNAL_ERROR',
  'RATE_LIMITED', 'UNAUTHENTICATED',
] as const;
export type ContractErrorCode = (typeof API_ERROR_CODES)[number];
export type ApiErrorCode = ContractErrorCode | 'TIMEOUT' | 'NETWORK_ERROR' | 'INVALID_RESPONSE';

const optionalText = z.string().nullish();

function cleanNullableString(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

const latSchema = z.number().finite().min(PAKISTAN_BOUNDS.minLat).max(PAKISTAN_BOUNDS.maxLat);
const lonSchema = z.number().finite().min(PAKISTAN_BOUNDS.minLon).max(PAKISTAN_BOUNDS.maxLon);

// ---------------------------------------------------------------------------------------
// Sites
// ---------------------------------------------------------------------------------------

export const SiteSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  commodity: z.string().min(1),
  commodity_group: z.string().min(1),
  deposit_type: optionalText,
  status: optionalText,
  province: z.string().min(1),
  district: optionalText,
  lat: latSchema.nullish(),
  lon: lonSchema.nullish(),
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

export function hasSiteCoordinates<T extends { lat: number | null; lon: number | null }>(
  site: T,
): site is T & { lat: number; lon: number } {
  return (
    typeof site.lat === 'number' && Number.isFinite(site.lat) &&
    typeof site.lon === 'number' && Number.isFinite(site.lon)
  );
}

// ---------------------------------------------------------------------------------------
// Localities (sub-sites with their own coordinates)
// ---------------------------------------------------------------------------------------

export const LocalitySchema = z.object({
  id: z.string().min(1),
  site_id: z.string().min(1),
  name: optionalText.transform((v) => cleanNullableString(v) ?? 'Unnamed locality'),
  massif: optionalText.transform(cleanNullableString),
  locality_type: optionalText.transform(cleanNullableString),
  lat: latSchema.nullish().transform((v) => v ?? null),
  lon: lonSchema.nullish().transform((v) => v ?? null),
  location_precision: z.enum(['exact', 'area']).nullish().transform((v) => v ?? 'area'),
  geological_summary: optionalText.transform(cleanNullableString),
  source_name: optionalText.transform(cleanNullableString),
  source_url: optionalText.transform(cleanNullableString),
  confidence: optionalText.transform(cleanNullableString),
  limitations: optionalText.transform(cleanNullableString),
});
export type Locality = z.infer<typeof LocalitySchema>;

export function parseLocalitiesSafely(raw: unknown): Locality[] {
  if (!Array.isArray(raw)) return [];
  const items: Locality[] = [];
  for (const row of raw) {
    const parsed = LocalitySchema.safeParse(row);
    if (parsed.success) items.push(parsed.data);
  }
  return items;
}

// ---------------------------------------------------------------------------------------
// Analyses
// ---------------------------------------------------------------------------------------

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
  locality_id: optionalText.transform(cleanNullableString),
  lat: z.number().finite(),
  lon: z.number().finite(),
  analysis_type: z.enum(ALLOWED_ANALYSIS_TYPES),
  radius_km: z.number().finite(),
  numbers: z.record(z.string(), z.number().finite().nullable()).nullish().transform((v) => v ?? {}),
  overlay: OverlaySchema.nullish().transform((v) => v ?? null),
  explanation: optionalText.transform(cleanNullableString),
  cached: z.boolean().nullish().transform((v) => v ?? false),
  created_at: optionalText.transform(cleanNullableString),
});
export type AnalysisResult = z.infer<typeof AnalysisResultSchema>;

export interface SiteAnalysisRequest {
  site_id: string;
  locality_id?: string | null;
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

// ---------------------------------------------------------------------------------------
// Chat
// ---------------------------------------------------------------------------------------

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
  type: z.enum(['focus_site', 'focus_point', 'filter_sites', 'show_layers', 'reset_view']),
  site_id: optionalText.transform(cleanNullableString),
  analysis_type: z.enum(ALLOWED_ANALYSIS_TYPES).nullish().transform((v) => v ?? null),
  layers: z.array(z.enum(ALLOWED_ANALYSIS_TYPES)).nullish().transform((v) => v ?? null),
  lat: z.number().finite().nullish().transform((v) => v ?? null),
  lon: z.number().finite().nullish().transform((v) => v ?? null),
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

function parseList<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>) {
  return z.array(z.unknown()).nullish().transform((items) => {
    const valid: T[] = [];
    for (const item of items ?? []) {
      const parsed = schema.safeParse(item);
      if (parsed.success) valid.push(parsed.data);
    }
    return valid;
  });
}

export const ChatResponseSchema = z.object({
  session_id: z.string().min(1),
  reply: z.string(),
  sources: parseList(ChatSourceSchema),
  analyses: parseList(AnalysisResultSchema),
  map_actions: parseList(MapActionSchema),
  tool_trace: parseList(ToolTraceEntrySchema),
  /** Shown only when the backend reports it; never hardcoded in the UI. */
  model: optionalText.transform(cleanNullableString),
});
export type ChatResponse = z.infer<typeof ChatResponseSchema>;

export const ChatHistoryMessageSchema = z.object({
  id: z.union([z.string(), z.number()]).transform(String),
  site_id: optionalText.transform(cleanNullableString),
  role: z.enum(['user', 'assistant']),
  content: z.string(),
  created_at: optionalText.transform(cleanNullableString),
});
export type ChatHistoryMessage = z.infer<typeof ChatHistoryMessageSchema>;

export const ChatHistoryResponseSchema = z.object({
  session_id: z.string().min(1),
  messages: parseList(ChatHistoryMessageSchema),
});
export type ChatHistoryResponse = z.infer<typeof ChatHistoryResponseSchema>;

// ---------------------------------------------------------------------------------------
// Health and errors
// ---------------------------------------------------------------------------------------

export const HealthResponseSchema = z.object({
  status: z.string(),
  checks: z.record(z.string(), z.string()).nullish().transform((v) => v ?? {}),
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
  if (!Array.isArray(raw)) return { items: [], skippedCount: 0 };
  const items: Site[] = [];
  let skippedCount = 0;
  for (const row of raw) {
    const normalized = normalizeSite(row);
    if (normalized) items.push(normalized);
    else skippedCount += 1;
  }
  return { items, skippedCount };
}

export function parseAnalysesSafely(raw: unknown): SafeParseListResult<AnalysisResult> {
  if (!Array.isArray(raw)) return { items: [], skippedCount: 0 };
  const items: AnalysisResult[] = [];
  let skippedCount = 0;
  for (const row of raw) {
    const parsed = AnalysisResultSchema.safeParse(row);
    if (parsed.success) items.push(parsed.data);
    else skippedCount += 1;
  }
  return { items, skippedCount };
}
