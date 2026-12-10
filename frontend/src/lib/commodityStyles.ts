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
    bgClass: 'bg-orange-500/15',
    textClass: 'text-orange-300',
    borderClass: 'border-orange-400/35',
  },
  industrial: {
    key: 'industrial',
    label: 'Industrial',
    color: '#10b981',
    bgClass: 'bg-emerald-500/15',
    textClass: 'text-emerald-300',
    borderClass: 'border-emerald-400/35',
  },
  energy: {
    key: 'energy',
    label: 'Energy',
    color: '#38bdf8',
    bgClass: 'bg-sky-500/15',
    textClass: 'text-sky-300',
    borderClass: 'border-sky-400/35',
  },
  gemstone: {
    key: 'gemstone',
    label: 'Gemstone',
    color: '#e879f9',
    bgClass: 'bg-fuchsia-500/15',
    textClass: 'text-fuchsia-300',
    borderClass: 'border-fuchsia-400/35',
  },
};

export const FALLBACK_COMMODITY_GROUP_STYLE: CommodityGroupStyle = {
  key: 'unknown',
  label: 'Other / Unclassified',
  color: '#94a3b8',
  bgClass: 'bg-white/10',
  textClass: 'text-zinc-300',
  borderClass: 'border-white/20',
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
