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
    color: '#f97316', // warm copper-orange
    bgClass: 'bg-orange-500/15',
    textClass: 'text-orange-300',
    borderClass: 'border-orange-500/40',
  },
  industrial: {
    key: 'industrial',
    label: 'Industrial',
    color: '#10b981', // emerald
    bgClass: 'bg-emerald-500/15',
    textClass: 'text-emerald-300',
    borderClass: 'border-emerald-500/40',
  },
  energy: {
    key: 'energy',
    label: 'Energy',
    color: '#38bdf8', // sky-cyan
    bgClass: 'bg-sky-500/15',
    textClass: 'text-sky-300',
    borderClass: 'border-sky-500/40',
  },
  gemstone: {
    key: 'gemstone',
    label: 'Gemstone',
    color: '#e879f9', // fuchsia-gem
    bgClass: 'bg-fuchsia-500/15',
    textClass: 'text-fuchsia-300',
    borderClass: 'border-fuchsia-500/40',
  },
};

export const FALLBACK_COMMODITY_GROUP_STYLE: CommodityGroupStyle = {
  key: 'unknown',
  label: 'Other / Unclassified',
  color: '#94a3b8', // neutral slate fallback
  bgClass: 'bg-slate-500/15',
  textClass: 'text-slate-300',
  borderClass: 'border-slate-500/40',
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
