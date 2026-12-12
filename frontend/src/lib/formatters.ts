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
    /** Colour stops used by backend/earth_engine.py, low to high. */
    palette: readonly string[];
    lowLabel: string;
    highLabel: string;
  }
> = {
  clay_alteration: {
    label: 'Clay alteration (B11/B12)',
    shortLabel: 'Clay alteration',
    description: 'Sentinel-2 SWIR band ratio. High values suggest hydroxyl-bearing clay or carbonate minerals on bare ground.',
    palette: ['#2c7bb6', '#abd9e9', '#ffffbf', '#fdae61', '#d7191c'],
    lowLabel: 'Low ratio',
    highLabel: 'High ratio',
  },
  iron_oxide: {
    label: 'Iron oxide (B4/B2)',
    shortLabel: 'Iron oxide',
    description: 'Sentinel-2 red/blue band ratio. High values suggest ferric iron staining on exposed rock.',
    palette: ['#2c7bb6', '#abd9e9', '#ffffbf', '#fdae61', '#d7191c'],
    lowLabel: 'Low ratio',
    highLabel: 'High ratio',
  },
  terrain: {
    label: 'Terrain (SRTM)',
    shortLabel: 'Terrain',
    description: 'SRTM 30 m elevation and slope statistics for relief and access context.',
    palette: ['#2b83ba', '#abdda4', '#ffffbf', '#fdae61', '#d7191c'],
    lowLabel: 'Lower elevation',
    highLabel: 'Higher elevation',
  },
  ndvi: {
    label: 'Vegetation (NDVI)',
    shortLabel: 'Vegetation',
    description: 'Sentinel-2 NDVI and vegetated fraction. Shows how much cover may mask rock spectra.',
    palette: ['#8c510a', '#d8b365', '#f6e8c3', '#a6dba0', '#1b7837'],
    lowLabel: 'Bare ground',
    highLabel: 'Dense vegetation',
  },
  regional_anomaly: {
    label: 'Regional anomaly (z-score)',
    shortLabel: 'Regional anomaly',
    description: 'Combined iron oxide and clay signal compared with the surrounding region (at least 50 km).',
    palette: ['#2c7bb6', '#abd9e9', '#ffffbf', '#fdae61', '#d7191c'],
    lowLabel: 'Below background',
    highLabel: 'Above background',
  },
};

const METRIC_LABELS: Record<string, { label: string; unit?: string; isPercent?: boolean }> = {
  mean: { label: 'Mean' },
  max: { label: 'Maximum' },
  regional_percentile: { label: 'Regional percentile', unit: '%' },
  elevation_mean_m: { label: 'Mean elevation', unit: 'm' },
  elevation_max_m: { label: 'Max elevation', unit: 'm' },
  slope_mean_deg: { label: 'Mean slope', unit: '°' },
  vegetated_fraction: { label: 'Vegetated area', isPercent: true },
  z_score: { label: 'Regional z-score', unit: 'σ' },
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
