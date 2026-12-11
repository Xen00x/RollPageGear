import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { isOfficialWotcSource } from '@/etl/normalizer';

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
  optionalFeatures?: Record<string, unknown>[];
  items: Record<string, unknown>[];
  rules: Record<string, unknown>[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asRecordArray(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter(isRecord);
}

function shouldSkipFilename(filePath: string): boolean {
  const baseName = path.basename(filePath).toLowerCase();
  return (
    baseName === 'index.json' ||
    baseName.startsWith('fluff-') ||
    baseName.startsWith('foundry')
  );
}

function isMetaOnlyDocument(parsed: Record<string, unknown>): boolean {
  const keys = Object.keys(parsed);
  return keys.length > 0 && keys.every((k) => k === '_meta' || k === 'meta');
}

function hasSpellSourceEntryShape(entry: unknown): boolean {
  return (
    isRecord(entry) &&
    (Array.isArray(entry.class) || Array.isArray(entry.classVariant))
  );
}

function isSpellSourcesDocument(
  filePath: string,
  parsed: Record<string, unknown>,
): boolean {
  if (path.basename(filePath).toLowerCase() === 'sources.json') {
    return true;
  }
  for (const [key, value] of Object.entries(parsed)) {
    if (key === '_meta' || key === 'meta' || !isRecord(value)) {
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

function extractClassNamesFromSourceMeta(
  meta: Record<string, unknown>,
  baseTarget: Set<string>,
  variantTarget: Set<string>,
): void {
  const pushFromList = (list: unknown, target: Set<string>): void => {
    if (!Array.isArray(list)) {
      return;
    }
    for (const entry of list) {
      if (isRecord(entry) && typeof entry.name === 'string' && entry.name.trim().length > 0) {
        // Ignore homebrew / third-party class mappings (e.g. non-official sources in sources.json)
        if (typeof entry.source === 'string' && !isOfficialWotcSource(entry.source)) {
          continue;
        }
        target.add(entry.name.trim());
      } else if (typeof entry === 'string' && entry.trim().length > 0) {
        target.add(entry.trim());
      }
    }
  };
  pushFromList(meta.class, baseTarget);
  pushFromList(meta.classVariant, variantTarget);
}

function ingestSpellSources(
  parsed: Record<string, unknown>,
  spellClassMap: Map<string, Set<string>>,
  spellVariantClassMap: Map<string, Set<string>>,
): void {
  const addClassSet = (key: string, meta: Record<string, unknown>): void => {
    const existingBase = spellClassMap.get(key) ?? new Set<string>();
    const existingVariant = spellVariantClassMap.get(key) ?? new Set<string>();
    extractClassNamesFromSourceMeta(meta, existingBase, existingVariant);
    if (existingBase.size > 0) {
      spellClassMap.set(key, existingBase);
    }
    if (existingVariant.size > 0) {
      spellVariantClassMap.set(key, existingVariant);
    }
  };

  for (const [topKey, topVal] of Object.entries(parsed)) {
    if (topKey === '_meta' || topKey === 'meta' || !isRecord(topVal)) {
      continue;
    }

    if (hasSpellSourceEntryShape(topVal)) {
      addClassSet(`${topKey.trim().toLowerCase()}|*`, topVal);
      continue;
    }

    const sourceLower = topKey.trim().toLowerCase();
    for (const [spellName, meta] of Object.entries(topVal)) {
      if (isRecord(meta)) {
        addClassSet(`${spellName.trim().toLowerCase()}|${sourceLower}`, meta);
      }
    }
  }
}

function enrichSpellsWithSources(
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

async function collectJsonFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectJsonFiles(fullPath)));
    } else if (
      entry.isFile() &&
      entry.name.toLowerCase().endsWith('.json') &&
      !shouldSkipFilename(fullPath)
    ) {
      files.push(fullPath);
    }
  }
  return files.sort();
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
 * Loads raw 5e.tools JSON files from `rawDir` (defaults to `./data/5etools-raw`).
 * Returns `null` if the directory does not exist or contains no `.json` files.
 */
export async function loadRawCompendium(
  rawDir = path.resolve(process.cwd(), 'data', '5etools-raw'),
): Promise<RawCompendiumBundle | null> {
  try {
    const stats = await stat(rawDir);
    if (!stats.isDirectory()) {
      return null;
    }
  } catch {
    return null;
  }

  const jsonFiles = await collectJsonFiles(rawDir);
  if (jsonFiles.length === 0) {
    return null;
  }

  const bundle: RawCompendiumBundle = {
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

  const spellClassMap = new Map<string, Set<string>>();
  const spellVariantClassMap = new Map<string, Set<string>>();

  for (const filePath of jsonFiles) {
    const content = await readFile(filePath, 'utf8');
    const parsed: unknown = JSON.parse(content);
    if (!isRecord(parsed) || isMetaOnlyDocument(parsed)) {
      continue;
    }

    if (isSpellSourcesDocument(filePath, parsed)) {
      ingestSpellSources(parsed, spellClassMap, spellVariantClassMap);
      continue;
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
    bundle.optionalFeatures!.push(...asRecordArray(parsed.optionalfeature));
    bundle.items.push(...asRecordArray(parsed.baseitem));
    bundle.items.push(...asRecordArray(parsed.item));

    appendRuleRecords(bundle.rules, asRecordArray(parsed.condition), 'condition');
    appendRuleRecords(bundle.rules, asRecordArray(parsed.status), 'condition');
    appendRuleRecords(bundle.rules, asRecordArray(parsed.action), 'action');
    appendRuleRecords(bundle.rules, asRecordArray(parsed.variantrule), 'core');
    appendRuleRecords(bundle.rules, asRecordArray(parsed.rule), 'core');
  }

  enrichSpellsWithSources(bundle.spells, spellClassMap, spellVariantClassMap);

  return bundle;
}
