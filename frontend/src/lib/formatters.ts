import type { AnalysisType } from '../types/contract';

const COMMODITY_LABELS: Record<string, string> = {
  copper_gold: 'Copper-Gold',
  iron: 'Iron Ore',
  chromite: 'Chromite',
  lead_zinc: 'Lead-Zinc',
  rare_earth: 'Rare Earths',
  antimony: 'Antimony',
  tungsten: 'Tungsten',
  tin: 'Tin',
  uranium: 'Uranium',
  sulphur: 'Sulphur',
  salt: 'Rock Salt',
  gypsum: 'Gypsum',
  limestone: 'Limestone',
  barite: 'Barite',
  phosphate: 'Rock Phosphate',
  magnesite: 'Magnesite',
  granite: 'Granite',
  marble: 'Marble',
  coal: 'Coal / Lignite',
  emerald: 'Emerald',
  ruby: 'Ruby',
  aquamarine: 'Aquamarine',
  peridot: 'Peridot',
  other: 'Other',
};

export const ANALYSIS_TYPE_META: Record<
  AnalysisType,
  {
    label: string;
    shortLabel: string;
    description: string;
    gradientCss: string;
    lowLabel: string;
    highLabel: string;
  }
> = {
  clay_alteration: {
    label: 'Clay & Alteration Index',
    shortLabel: 'Clay & Alteration (SWIR)',
    description: 'Sentinel-2 SWIR ratio highlighting hydrothermally altered clay/sericite zones.',
    gradientCss: 'linear-gradient(90deg, #1d4ed8 0%, #06b6d4 28%, #22c55e 52%, #eab308 76%, #ef4444 100%)',
    lowLabel: 'Low Alteration',
    highLabel: 'High Clay / Alunite Signal',
  },
  iron_oxide: {
    label: 'Iron-Oxide Index',
    shortLabel: 'Iron-Oxide (Gossan)',
    description: 'Sentinel-2 red/blue ratio highlighting iron-oxide caps (gossans) over oxidised ground.',
    gradientCss: 'linear-gradient(90deg, #1e293b 0%, #78350f 35%, #d97706 70%, #ef4444 100%)',
    lowLabel: 'Low Iron Oxide',
    highLabel: 'Strong Gossan Signature',
  },
  terrain: {
    label: 'Terrain (SRTM)',
    shortLabel: 'Terrain (SRTM)',
    description: 'NASA SRTM elevation, slope, and relief metrics for structural and access context.',
    gradientCss: 'linear-gradient(90deg, #065f46 0%, #65a30d 35%, #ca8a04 68%, #d6d3d1 100%)',
    lowLabel: 'Lower Elevation',
    highLabel: 'High Relief / Ridge',
  },
  ndvi: {
    label: 'Vegetation Cover (NDVI)',
    shortLabel: 'Vegetation Cover (NDVI)',
    description: 'Vegetation/snow cover screening to assess how much surface cover obscures rock signals.',
    gradientCss: 'linear-gradient(90deg, #78350f 0%, #ca8a04 35%, #65a30d 70%, #15803d 100%)',
    lowLabel: 'Bare / Arid Ground',
    highLabel: 'Dense Vegetation',
  },
  regional_anomaly: {
    label: 'Regional Anomaly',
    shortLabel: 'Regional Anomaly',
    description: 'Zonal statistics comparing the target radius against the surrounding 50 km region.',
    gradientCss: 'linear-gradient(90deg, #312e81 0%, #2563eb 35%, #14b8a6 65%, #f59e0b 100%)',
    lowLabel: 'Background',
    highLabel: 'Elevated Regional Z-Score',
  },
};

const METRIC_LABELS: Record<string, { label: string; unit?: string; isPercent?: boolean }> = {
  mean: { label: 'Mean Index' },
  max: { label: 'Peak (Max)' },
  regional_percentile: { label: 'Regional Percentile', unit: '%' },
  elevation_mean_m: { label: 'Mean Elevation', unit: 'm' },
  elevation_max_m: { label: 'Max Elevation', unit: 'm' },
  slope_mean_deg: { label: 'Mean Slope', unit: '°' },
  vegetated_fraction: { label: 'Vegetated Fraction', isPercent: true },
  z_score: { label: 'Regional Z-Score', unit: 'σ' },
};

export function formatCommodity(commodity: string | null | undefined): string {
  if (!commodity) return 'Not recorded';
  const key = commodity.trim().toLowerCase();
  if (key in COMMODITY_LABELS) {
    return COMMODITY_LABELS[key] ?? commodity;
  }
  return key
    .split('_')
    .map((part) => (part ? part.charAt(0).toUpperCase() + part.slice(1) : ''))
    .join(' ');
}

export function formatNullableText(value: string | null | undefined, fallback = 'Not recorded'): string {
  if (value === null || value === undefined) return fallback;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

export function formatStatus(status: string | null | undefined): string {
  if (!status || status.trim().length === 0) return 'Not specified';
  const trimmed = status.trim();
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
}

export function formatMetricKey(key: string): string {
  const known = METRIC_LABELS[key];
  if (known) return known.label;
  return key
    .split('_')
    .map((part) => (part ? part.charAt(0).toUpperCase() + part.slice(1) : ''))
    .join(' ');
}

export function formatMetricValue(key: string, value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  const known = METRIC_LABELS[key];
  if (known?.isPercent) {
    const pct = value <= 1 ? value * 100 : value;
    return `${pct.toFixed(1)}%`;
  }
  if (known?.unit === 'm') {
    return `${Math.round(value).toLocaleString('en-US')} m`;
  }
  if (known?.unit === '%') {
    return `${Math.round(value)}th %ile`;
  }
  if (known?.unit === '°') {
    return `${value.toFixed(1)}°`;
  }
  if (known?.unit === 'σ') {
    const sign = value > 0 ? '+' : '';
    return `${sign}${value.toFixed(2)} σ`;
  }
  return value.toFixed(2);
}

export function sanitizeExternalUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function normalizeProvinceName(name: string | null | undefined): string {
  if (!name) return '';
  const cleaned = name.trim().toLowerCase().replace(/[-_]+/g, ' ');
  if (cleaned === 'gilgit baltistan') return 'gilgit-baltistan';
  if (cleaned === 'azad jammu and kashmir' || cleaned === 'azad kashmir') return 'azad kashmir';
  return cleaned;
}
