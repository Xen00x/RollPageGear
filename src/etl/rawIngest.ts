import {
  ABILITY_KEYS,
  CompendiumLicenseMetaSchema,
  CompendiumSourceAttributionSchema,
  type CompendiumLicenseMeta,
  type CompendiumSourceAttribution,
} from '@/db/schemas';
import type { JsonRecord } from '@/etl/copyResolver';

/**
 * Browser-safe shared raw-document ingestion & subrace merging helpers.
 * Reused by both the Node build-time ETL (`rawLoader.ts`, `buildPipeline.ts`)
 * and the client-side user library converter (`userLibraryConverter.ts`).
 */

export interface RawCompendiumBundle {
  spells: Record<string, unknown>[];
  classes: Record<string, unknown>[];
  classFeatures: Record<string, unknown>[];
  subclasses: Record<string, unknown>[];
  subclassFeatures: Record<string, unknown>[];
  species: Record<string, unknown>[];
  subraces: Record<string, unknown>[];
  backgrounds: Record<string, unknown>[];
  feats: Record<string, unknown>[];
  optionalFeatures: Record<string, unknown>[];
  items: Record<string, unknown>[];
  rules: Record<string, unknown>[];
}

export const SUPPORTED_RAW_ENTITY_KEYS: ReadonlySet<string> = new Set([
  'spell',
  'class',
  'classFeature',
  'subclass',
  'subclassFeature',
  'race',
  'species',
  'subrace',
  'background',
  'feat',
  'optionalfeature',
  'baseitem',
  'item',
  'condition',
  'status',
  'action',
  'variantrule',
  'rule',
  // Non-entity metadata/wrapper keys ignored when reporting unsupported categories
  '_meta',
  'meta',
  'license',
  'sourceAttributions',
  'label',
  'format',
  'schemaVersion',
  'manifest',
]);

export function createEmptyRawBundle(): RawCompendiumBundle {
  return {
    spells: [],
    classes: [],
    classFeatures: [],
    subclasses: [],
    subclassFeatures: [],
    species: [],
    subraces: [],
    backgrounds: [],
    feats: [],
    optionalFeatures: [],
    items: [],
    rules: [],
  };
}

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function asRecordArray(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isPlainRecord);
}

export function getBaseFileName(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/');
  return (idx >= 0 ? normalized.slice(idx + 1) : normalized).toLowerCase();
}

export function shouldSkipRawFilename(filePath: string): boolean {
  const baseName = getBaseFileName(filePath);
  return (
    baseName === 'index.json' ||
    baseName.startsWith('fluff-') ||
    baseName.startsWith('foundry')
  );
}

export function isMetaOnlyDocument(parsed: Record<string, unknown>): boolean {
  const keys = Object.keys(parsed);
  return (
    keys.length > 0 &&
    keys.every(
      (k) =>
        k === '_meta' ||
        k === 'meta' ||
        k === 'license' ||
        k === 'sourceAttributions' ||
        k === 'label',
    )
  );
}

function hasSpellSourceEntryShape(entry: unknown): boolean {
  return (
    isPlainRecord(entry) &&
    (Array.isArray(entry.class) || Array.isArray(entry.classVariant))
  );
}

export function isSpellSourcesDocument(
  filePath: string,
  parsed: Record<string, unknown>,
): boolean {
  if (getBaseFileName(filePath) === 'sources.json') {
    return true;
  }
  for (const [key, value] of Object.entries(parsed)) {
    if (key === '_meta' || key === 'meta' || !isPlainRecord(value)) {
      continue;
    }
    if (hasSpellSourceEntryShape(value)) {
      return true;
    }
    for (const inner of Object.values(value)) {
      if (hasSpellSourceEntryShape(inner)) {
        return true;
      }
    }
  }
  return false;
}

export function ingestSpellSources(
  parsed: Record<string, unknown>,
  spellClassMap: Map<string, Set<string>>,
  spellVariantClassMap: Map<string, Set<string>>,
  sourceFilter?: (source: string) => boolean,
): void {
  const pushFromList = (list: unknown, target: Set<string>): void => {
    if (!Array.isArray(list)) return;
    for (const entry of list) {
      if (
        isPlainRecord(entry) &&
        typeof entry.name === 'string' &&
        entry.name.trim().length > 0
      ) {
        if (
          sourceFilter &&
          typeof entry.source === 'string' &&
          !sourceFilter(entry.source)
        ) {
          continue;
        }
        target.add(entry.name.trim());
      } else if (typeof entry === 'string' && entry.trim().length > 0) {
        target.add(entry.trim());
      }
    }
  };

  const addClassSet = (key: string, meta: Record<string, unknown>): void => {
    const existingBase = spellClassMap.get(key) ?? new Set<string>();
    const existingVariant = spellVariantClassMap.get(key) ?? new Set<string>();
    pushFromList(meta.class, existingBase);
    pushFromList(meta.classVariant, existingVariant);
    if (existingBase.size > 0) spellClassMap.set(key, existingBase);
    if (existingVariant.size > 0) spellVariantClassMap.set(key, existingVariant);
  };

  for (const [topKey, topVal] of Object.entries(parsed)) {
    if (topKey === '_meta' || topKey === 'meta' || !isPlainRecord(topVal)) {
      continue;
    }
    if (hasSpellSourceEntryShape(topVal)) {
      addClassSet(`${topKey.trim().toLowerCase()}|*`, topVal);
      continue;
    }
    const sourceLower = topKey.trim().toLowerCase();
    for (const [spellName, meta] of Object.entries(topVal)) {
      if (isPlainRecord(meta)) {
        addClassSet(`${spellName.trim().toLowerCase()}|${sourceLower}`, meta);
      }
    }
  }
}

export function enrichSpellsWithSources(
  spells: Record<string, unknown>[],
  spellClassMap: Map<string, Set<string>>,
  spellVariantClassMap: Map<string, Set<string>>,
): void {
  if (spellClassMap.size === 0 && spellVariantClassMap.size === 0) {
    return;
  }

  const collectForSpell = (
    spell: Record<string, unknown>,
    map: Map<string, Set<string>>,
    existingField: '_sourceClasses' | '_sourceVariantClasses',
  ): void => {
    const name = typeof spell.name === 'string' ? spell.name.trim().toLowerCase() : '';
    const source = typeof spell.source === 'string' ? spell.source.trim().toLowerCase() : '';
    if (!name) return;

    const matched = new Set<string>();
    const existing = spell[existingField];
    if (Array.isArray(existing)) {
      for (const cls of existing) {
        if (typeof cls === 'string' && cls.trim().length > 0) {
          matched.add(cls.trim());
        }
      }
    }

    const exact = source ? map.get(`${name}|${source}`) : undefined;
    if (exact) {
      for (const cls of exact) matched.add(cls);
    }

    const wildcard = map.get(`${name}|*`);
    if (wildcard) {
      for (const cls of wildcard) matched.add(cls);
    }

    if (matched.size > 0) {
      spell[existingField] = Array.from(matched);
    }
  };

  for (const spell of spells) {
    collectForSpell(spell, spellClassMap, '_sourceClasses');
    collectForSpell(spell, spellVariantClassMap, '_sourceVariantClasses');
  }
}

function appendRuleRecords(
  target: Record<string, unknown>[],
  items: Record<string, unknown>[],
  defaultCategory: string,
): void {
  for (const item of items) {
    target.push({
      category: typeof item.category === 'string' ? item.category : defaultCategory,
      ...item,
    });
  }
}

/**
 * Extracts optional license and source attribution records from a raw JSON
 * document (`license`, `sourceAttributions`, and `_meta.sources`).
 */
export function extractDocumentAttributions(parsed: Record<string, unknown>): {
  license: CompendiumLicenseMeta | null;
  attributions: CompendiumSourceAttribution[];
} {
  let license: CompendiumLicenseMeta | null = null;
  const attributions: CompendiumSourceAttribution[] = [];

  if (isPlainRecord(parsed.license)) {
    const valid = CompendiumLicenseMetaSchema.safeParse(parsed.license);
    if (valid.success) {
      license = valid.data;
    }
  }

  if (Array.isArray(parsed.sourceAttributions)) {
    for (const rawAttr of parsed.sourceAttributions) {
      const valid = CompendiumSourceAttributionSchema.safeParse(rawAttr);
      if (valid.success) {
        attributions.push(valid.data);
      }
    }
  }

  // Extract structured source info from `_meta.sources` (standard homebrew JSON convention)
  if (isPlainRecord(parsed._meta) && Array.isArray(parsed._meta.sources)) {
    for (const src of parsed._meta.sources) {
      if (!isPlainRecord(src)) continue;
      const code =
        typeof src.json === 'string' && src.json.trim().length > 0
          ? src.json.trim()
          : typeof src.abbreviation === 'string' && src.abbreviation.trim().length > 0
            ? src.abbreviation.trim()
            : null;
      if (!code) continue;

      const authors = Array.isArray(src.authors)
        ? src.authors.filter((a): a is string => typeof a === 'string' && a.trim().length > 0)
        : typeof src.author === 'string' && src.author.trim().length > 0
          ? [src.author.trim()]
          : [];

      const rawBasis = typeof src.licenseBasis === 'string' ? src.licenseBasis : undefined;
      const parsedAttr = CompendiumSourceAttributionSchema.safeParse({
        source: code,
        title: typeof src.full === 'string' ? src.full.trim() : undefined,
        author: authors.length > 0 ? authors.join(', ') : undefined,
        publisher: typeof src.publisher === 'string' ? src.publisher.trim() : undefined,
        licenseBasis: rawBasis ?? 'unspecified',
        licenseName: typeof src.licenseName === 'string' ? src.licenseName.trim() : undefined,
        licenseUrl: typeof src.licenseUrl === 'string' ? src.licenseUrl.trim() : undefined,
        attribution: typeof src.attribution === 'string' ? src.attribution.trim() : undefined,
        modifications:
          typeof src.modifications === 'string' ? src.modifications.trim() : undefined,
      });
      if (parsedAttr.success) {
        attributions.push(parsedAttr.data);
      }
    }
  }

  return { license, attributions };
}

/**
 * Ingests a parsed JSON document into `bundle` and reports any unsupported
 * top-level entity arrays (e.g. `monster`, `adventure`, `book`, `table`, etc.).
 */
export function ingestRawDocumentIntoBundle(
  filePath: string,
  parsed: Record<string, unknown>,
  bundle: RawCompendiumBundle,
  spellClassMap: Map<string, Set<string>>,
  spellVariantClassMap: Map<string, Set<string>>,
  options?: { sourceFilter?: (source: string) => boolean },
): {
  unsupportedCategories: Array<{ key: string; count: number }>;
  license: CompendiumLicenseMeta | null;
  attributions: CompendiumSourceAttribution[];
} {
  const { license, attributions } = extractDocumentAttributions(parsed);
  const unsupportedCategories: Array<{ key: string; count: number }> = [];

  if (isMetaOnlyDocument(parsed)) {
    return { unsupportedCategories, license, attributions };
  }

  if (isSpellSourcesDocument(filePath, parsed)) {
    ingestSpellSources(parsed, spellClassMap, spellVariantClassMap, options?.sourceFilter);
    return { unsupportedCategories, license, attributions };
  }

  bundle.spells.push(...asRecordArray(parsed.spell));
  bundle.classes.push(...asRecordArray(parsed.class));
  bundle.classFeatures.push(...asRecordArray(parsed.classFeature));
  bundle.subclasses.push(...asRecordArray(parsed.subclass));
  bundle.subclassFeatures.push(...asRecordArray(parsed.subclassFeature));
  bundle.species.push(...asRecordArray(parsed.race));
  bundle.species.push(...asRecordArray(parsed.species));
  bundle.subraces.push(...asRecordArray(parsed.subrace));
  bundle.backgrounds.push(...asRecordArray(parsed.background));
  bundle.feats.push(...asRecordArray(parsed.feat));
  bundle.optionalFeatures.push(...asRecordArray(parsed.optionalfeature));
  bundle.items.push(...asRecordArray(parsed.baseitem));
  bundle.items.push(...asRecordArray(parsed.item));

  appendRuleRecords(bundle.rules, asRecordArray(parsed.condition), 'condition');
  appendRuleRecords(bundle.rules, asRecordArray(parsed.status), 'condition');
  appendRuleRecords(bundle.rules, asRecordArray(parsed.action), 'action');
  appendRuleRecords(bundle.rules, asRecordArray(parsed.variantrule), 'core');
  appendRuleRecords(bundle.rules, asRecordArray(parsed.rule), 'core');

  for (const [key, value] of Object.entries(parsed)) {
    if (SUPPORTED_RAW_ENTITY_KEYS.has(key)) continue;
    if (Array.isArray(value) && value.length > 0) {
      unsupportedCategories.push({ key, count: value.length });
    }
  }

  return { unsupportedCategories, license, attributions };
}

function mergeAbilityArrays(parentAbility: unknown, subAbility: unknown): unknown {
  const pArr = Array.isArray(parentAbility) ? parentAbility : [];
  const sArr = Array.isArray(subAbility) ? subAbility : [];
  if (pArr.length === 0) return sArr.length > 0 ? sArr : undefined;
  if (sArr.length === 0) return pArr;

  const firstParent = isPlainRecord(pArr[0]) ? pArr[0] : {};
  const firstSub = isPlainRecord(sArr[0]) ? sArr[0] : {};
  const merged: Record<string, unknown> = { ...firstParent };
  for (const key of ABILITY_KEYS) {
    const pv = typeof firstParent[key] === 'number' ? firstParent[key] : 0;
    const sv = typeof firstSub[key] === 'number' ? firstSub[key] : 0;
    if (pv + sv !== 0) {
      merged[key] = pv + sv;
    }
  }
  if (firstSub.choose !== undefined) {
    merged.choose = firstSub.choose;
  }
  return [merged];
}

/**
 * Merges raw `subrace` records into parent `species` records so each playable
 * variant becomes a standalone species entry.
 */
export function mergeSubracesWithSpecies(
  speciesRecords: readonly JsonRecord[],
  subraceRecords: readonly JsonRecord[],
  omitIncompleteBaseParents = false,
): JsonRecord[] {
  const byKey = new Map<string, JsonRecord>();
  const byName = new Map<string, JsonRecord>();
  const parentsWithSameSourceNamedSubraces = new Set<string>();
  const parentsWithUnnamedDefault = new Set<string>();

  for (const sp of speciesRecords) {
    if (typeof sp.name === 'string' && typeof sp.source === 'string') {
      const key = `${sp.name.trim().toLowerCase()}|${sp.source.trim().toLowerCase()}`;
      byKey.set(key, sp);
      if (!byName.has(sp.name.trim().toLowerCase())) {
        byName.set(sp.name.trim().toLowerCase(), sp);
      }
    }
  }

  const mergedList: JsonRecord[] = speciesRecords.map((sp) => ({ ...sp }));
  const mergedIndexByKey = new Map<string, number>();
  for (let i = 0; i < mergedList.length; i += 1) {
    const sp = mergedList[i]!;
    if (typeof sp.name === 'string' && typeof sp.source === 'string') {
      mergedIndexByKey.set(
        `${sp.name.trim().toLowerCase()}|${sp.source.trim().toLowerCase()}`,
        i,
      );
    }
  }

  for (const sub of subraceRecords) {
    if (typeof sub.raceName !== 'string' || sub.raceName.trim().length === 0) {
      continue;
    }

    const raceName = sub.raceName.trim();
    const raceSource =
      typeof sub.raceSource === 'string' && sub.raceSource.trim().length > 0
        ? sub.raceSource.trim()
        : typeof sub.source === 'string'
          ? sub.source.trim()
          : 'HB';

    const parent =
      byKey.get(`${raceName.toLowerCase()}|${raceSource.toLowerCase()}`) ??
      byName.get(raceName.toLowerCase());

    if (typeof sub.name !== 'string' || sub.name.trim().length === 0) {
      parentsWithUnnamedDefault.add(`${raceName.toLowerCase()}|${raceSource.toLowerCase()}`);
      const parentIdx = mergedIndexByKey.get(
        `${raceName.toLowerCase()}|${raceSource.toLowerCase()}`,
      );
      if (parentIdx !== undefined) {
        const base = mergedList[parentIdx]!;
        const overwrite = isPlainRecord(sub.overwrite) ? sub.overwrite : {};
        const nextAbility =
          overwrite.ability === true
            ? sub.ability
            : mergeAbilityArrays(base.ability, sub.ability);
        const baseEntries = Array.isArray(base.entries) ? base.entries : [];
        const subEntries = Array.isArray(sub.entries) ? sub.entries : [];
        const nextEntries =
          overwrite.entries === true ? subEntries : [...baseEntries, ...subEntries];
        mergedList[parentIdx] = {
          ...base,
          ...(nextAbility !== undefined ? { ability: nextAbility } : {}),
          ...(sub.speed !== undefined ? { speed: sub.speed } : {}),
          ...(sub.darkvision !== undefined ? { darkvision: sub.darkvision } : {}),
          entries: nextEntries,
        };
      }
      continue;
    }

    const subName = sub.name.trim();
    const source =
      typeof sub.source === 'string' && sub.source.trim().length > 0
        ? sub.source.trim()
        : raceSource;
    if (source.toLowerCase() === raceSource.toLowerCase()) {
      parentsWithSameSourceNamedSubraces.add(
        `${raceName.toLowerCase()}|${raceSource.toLowerCase()}`,
      );
    }

    const fullName = subName.toLowerCase().includes(raceName.toLowerCase())
      ? subName
      : `${subName} ${raceName}`;

    const overwrite = isPlainRecord(sub.overwrite) ? sub.overwrite : {};
    const size =
      overwrite.size === true || sub.size !== undefined ? sub.size : parent?.size;
    const speed =
      overwrite.speed === true || sub.speed !== undefined ? sub.speed : parent?.speed;
    const darkvision =
      overwrite.darkvision === true || sub.darkvision !== undefined
        ? sub.darkvision
        : parent?.darkvision;
    const ability =
      overwrite.ability === true
        ? sub.ability
        : mergeAbilityArrays(parent?.ability, sub.ability);

    const mergeList = (key: string): unknown[] => {
      const p = Array.isArray(parent?.[key]) ? (parent[key] as unknown[]) : [];
      const s = Array.isArray(sub[key]) ? (sub[key] as unknown[]) : [];
      return overwrite[key] === true ? s : [...p, ...s];
    };

    const languageProficiencies = mergeList('languageProficiencies');
    const skillProficiencies = mergeList('skillProficiencies');
    const weaponProficiencies = mergeList('weaponProficiencies');
    const armorProficiencies = mergeList('armorProficiencies');
    const entries = mergeList('entries');

    mergedList.push({
      ...parent,
      ...sub,
      name: fullName,
      source,
      size,
      speed,
      darkvision,
      ability,
      languageProficiencies:
        languageProficiencies.length > 0 ? languageProficiencies : undefined,
      skillProficiencies:
        skillProficiencies.length > 0 ? skillProficiencies : undefined,
      weaponProficiencies:
        weaponProficiencies.length > 0 ? weaponProficiencies : undefined,
      armorProficiencies:
        armorProficiencies.length > 0 ? armorProficiencies : undefined,
      entries,
    });
  }

  if (!omitIncompleteBaseParents || parentsWithSameSourceNamedSubraces.size === 0) {
    return mergedList;
  }

  return mergedList.filter((sp) => {
    if (typeof sp.raceName === 'string' && sp.raceName.trim().length > 0) {
      return true;
    }
    const nameLower = typeof sp.name === 'string' ? sp.name.trim().toLowerCase() : '';
    const srcLower = typeof sp.source === 'string' ? sp.source.trim().toLowerCase() : '';
    const key = `${nameLower}|${srcLower}`;
    if (parentsWithSameSourceNamedSubraces.has(key) && !parentsWithUnnamedDefault.has(key)) {
      return false;
    }
    return true;
  });
}

export function isStubOrTemplateRecord(record: JsonRecord): boolean {
  const name = typeof record.name === 'string' ? record.name.trim() : '';
  const source = typeof record.source === 'string' ? record.source.trim() : '';
  if (!name || !source) return true;
  if (name.startsWith('Generic ') || name.startsWith('_')) return true;
  if (record._isCopy === true && !Array.isArray(record.entries)) return true;
  return false;
}
