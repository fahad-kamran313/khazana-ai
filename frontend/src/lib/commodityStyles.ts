import type { KnownCommodityGroup } from '../types/contract';

export interface CommodityGroupStyle {
  key: string;
  label: string;
  color: string;
  bgClass: string;
  textClass: string;
  borderClass: string;
}

export const COMMODITY_GROUP_STYLES: Record<KnownCommodityGroup, CommodityGroupStyle> = {
  metal: {
    key: 'metal',
    label: 'Metal',
    color: '#f97316',
    bgClass: 'bg-orange-50',
    textClass: 'text-orange-800',
    borderClass: 'border-orange-200',
  },
  industrial: {
    key: 'industrial',
    label: 'Industrial',
    color: '#10b981',
    bgClass: 'bg-teal-50',
    textClass: 'text-teal-800',
    borderClass: 'border-teal-200',
  },
  energy: {
    key: 'energy',
    label: 'Energy',
    color: '#38bdf8',
    bgClass: 'bg-sky-50',
    textClass: 'text-sky-800',
    borderClass: 'border-sky-200',
  },
  gemstone: {
    key: 'gemstone',
    label: 'Gemstone',
    color: '#e879f9',
    bgClass: 'bg-fuchsia-50',
    textClass: 'text-fuchsia-800',
    borderClass: 'border-fuchsia-200',
  },
};

export const FALLBACK_COMMODITY_GROUP_STYLE: CommodityGroupStyle = {
  key: 'unknown',
  label: 'Other / Unclassified',
  color: '#94a3b8',
  bgClass: 'bg-stone-100',
  textClass: 'text-stone-700',
  borderClass: 'border-stone-200',
};

export function getCommodityGroupStyle(group: string | null | undefined): CommodityGroupStyle {
  if (!group) return FALLBACK_COMMODITY_GROUP_STYLE;
  const normalized = group.trim().toLowerCase();
  if (normalized in COMMODITY_GROUP_STYLES) {
    return COMMODITY_GROUP_STYLES[normalized as KnownCommodityGroup];
  }
  return {
    ...FALLBACK_COMMODITY_GROUP_STYLE,
    key: normalized,
    label: group.charAt(0).toUpperCase() + group.slice(1),
  };
}
