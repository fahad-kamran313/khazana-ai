import type { KnownCommodityGroup } from '../types/contract';

/** Categorical colours for map pins and badges. Chosen for contrast on satellite imagery and dark panels. */
export interface CommodityGroupStyle {
  key: string;
  label: string;
  color: string;
}

export const COMMODITY_GROUP_STYLES: Record<KnownCommodityGroup, CommodityGroupStyle> = {
  metal: { key: 'metal', label: 'Metal', color: '#E8743B' },
  industrial: { key: 'industrial', label: 'Industrial', color: '#5B8DEF' },
  energy: { key: 'energy', label: 'Energy', color: '#D5DAE1' },
  gemstone: { key: 'gemstone', label: 'Gemstone', color: '#B18CFF' },
};

export const FALLBACK_COMMODITY_GROUP_STYLE: CommodityGroupStyle = {
  key: 'unknown',
  label: 'Other',
  color: '#9CA3AF',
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
