/**
 * Verified deposit-kind and geological-setting metadata derived directly from
 * `data/processed/mineral_deposit_classification.csv` (Data & Geology track).
 *
 * Used strictly as a display fallback when `site.deposit_type` in the database
 * row is `null` (pending Tausif's final SQL update), never overwriting non-null API values.
 */
export interface CuratedDepositMeta {
  depositKind: string;
  hostRockSetting: string;
  supportingEvidence: string;
  classificationConfidence: string;
  regionHint: string;
}

export const CURATED_DEPOSIT_META: Record<string, CuratedDepositMeta> = {
  PK001: {
    depositKind: 'Porphyry Copper-Gold',
    hostRockSetting:
      'Diorite to quartz-diorite intrusions cutting volcanic and volcanogenic sedimentary formations',
    supportingEvidence:
      'Porphyritic intrusions; potassic, argillic and propylitic alteration; chalcopyrite and bornite mineralization',
    classificationConfidence: 'Source-supported (High)',
    regionHint: 'Chagai Arc, Western Balochistan',
  },
  PK002: {
    depositKind: 'Intrusive-hydrothermal Cu-Au (porphyry / replacement / vein)',
    hostRockSetting: 'Quartz-diorite stocks; limestone beds and reefs; volcanic rocks',
    supportingEvidence:
      'Disseminated copper sulphides; hematite and pyrrhotite replacement; hydrothermal veins',
    classificationConfidence: 'Provisional (Moderate)',
    regionHint: 'Western Chagai Belt, Balochistan',
  },
  PK003: {
    depositKind: 'Magnetite-bearing iron occurrences (type undetermined)',
    hostRockSetting: 'Sinjrani Volcanics (Pachin Koh & Chigendik areas)',
    supportingEvidence: 'Magnetite and hematite reported at Pachin Koh and Chigendik',
    classificationConfidence: 'Unclassified (Low)',
    regionHint: 'Nokkundi Region, Chagai, Balochistan',
  },
  PK004: {
    depositKind: 'Volcanic solfataric sulphur deposit',
    hostRockSetting: 'Volcanic ash and tuff associated with the Koh-e-Sultan volcanic system',
    supportingEvidence: 'Sulphur impregnations and cavity fillings; associated quartz, gypsum and alum',
    classificationConfidence: 'Source-supported (High)',
    regionHint: 'Koh-e-Sultan Volcano, Chagai, Balochistan',
  },
  PK005: {
    depositKind: 'Podiform chromite in ophiolite complex',
    hostRockSetting:
      'Dunite and foliated peridotite within the Jang Tor Ghar and Saplai Tor Ghar massifs',
    supportingEvidence: 'Chromite pods, lenses and tabular bodies hosted in ultramafic mantle rocks',
    classificationConfidence: 'Source-supported (High)',
    regionHint: 'Muslim Bagh Ophiolite Complex, Balochistan',
  },
  PK006: {
    depositKind: 'Sedimentary Exhalative (SEDEX) Pb-Zn',
    hostRockSetting: 'Lower Jurassic Shirinab Formation (Anjira Member)',
    supportingEvidence: 'Zinc-lead sulphide mineralization with vertical zonation and separate barite body',
    classificationConfidence: 'Source-supported (High)',
    regionHint: 'Lasbela Axial Belt, Southern Balochistan',
  },
  PK007: {
    depositKind: 'Sedimentary evaporite rock-salt deposit',
    hostRockSetting: 'Precambrian Salt Range Formation (Billianwala Salt Marl Member)',
    supportingEvidence: 'Thick halite-dominated evaporite beds with associated gypsum and potash marl',
    classificationConfidence: 'Source-supported (High)',
    regionHint: 'Salt Range Escarpment, Punjab',
  },
  PK008: {
    depositKind: 'Iron Oxide Copper-Gold (IOCG, source-reported)',
    hostRockSetting: 'Buried Precambrian basement beneath Indus plain alluvium',
    supportingEvidence: 'Magnetite- and hematite-bearing iron ore (IOCG classification pending validation)',
    classificationConfidence: 'Source-reported; validation pending',
    regionHint: 'Chiniot Basement High, Central Punjab',
  },
  PK009: {
    depositKind: 'Sedimentary lignite coal deposit',
    hostRockSetting: 'Paleocene Bara Formation beneath dune sand and alluvial overburden',
    supportingEvidence: 'Multiple lignite-B to lignite-A coal seams in clastic sedimentary basin',
    classificationConfidence: 'Source-supported (High)',
    regionHint: 'Thar Coalfield, Southeastern Sindh',
  },
  PK010: {
    depositKind: 'Tectonic-hydrothermal suture-zone emerald deposit',
    hostRockSetting: 'Indus Suture Zone / Mingora ophiolitic mélange (talc-carbonate schists)',
    supportingEvidence: 'Metasomatic zoning; emerald-bearing quartz/carbonate veins along thrust shear zones',
    classificationConfidence: 'Source-supported (High)',
    regionHint: 'Swat Valley, Khyber Pakhtunkhwa',
  },
};

export function resolveDepositKind(siteId: string, apiDepositType: string | null): {
  label: string;
  fromClassificationCsv: boolean;
  meta: CuratedDepositMeta | null;
} {
  const meta = CURATED_DEPOSIT_META[siteId] ?? null;
  if (apiDepositType && apiDepositType.trim().length > 0) {
    return { label: apiDepositType.trim(), fromClassificationCsv: false, meta };
  }
  if (meta) {
    return { label: meta.depositKind, fromClassificationCsv: true, meta };
  }
  return { label: 'Not classified in record', fromClassificationCsv: false, meta: null };
}
