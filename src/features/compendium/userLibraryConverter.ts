import { z } from 'zod';
import {
  CompendiumPackFileSchema,
  type CompendiumPackFile,
} from '@/db/compendiumImporter';
import {
  ClassesChunkSchema,
  CompendiumBackgroundSchema,
  CompendiumClassSchema,
  CompendiumFeatSchema,
  CompendiumItemSchema,
  CompendiumManifestSchema,
  CompendiumRuleSchema,
  CompendiumSpeciesSchema,
  CompendiumSpellSchema,
  CompendiumSubclassSchema,
  type CharacterRecord,
  type CompendiumBackground,
  type CompendiumClass,
  type CompendiumFeat,
  type CompendiumItem,
  type CompendiumLicenseMeta,
  type CompendiumManifest,
  type CompendiumRule,
  type CompendiumSourceAttribution,
  type CompendiumSpecies,
  type CompendiumSpell,
  type CompendiumSubclass,
  type Edition,
} from '@/db/schemas';
import { resolveAliasedItemById, resolveAliasedSpellById } from '@/engine/compendiumAliases';
import { resolveCopies, type JsonRecord } from '@/etl/copyResolver';
import {
  normalizeBackground,
  normalizeClass,
  normalizeFeat,
  normalizeItem,
  normalizeRule,
  normalizeSpecies,
  normalizeSpell,
  normalizeSubclass,
} from '@/etl/normalizer';
import {
  createEmptyRawBundle,
  enrichSpellsWithSources,
  getBaseFileName,
  ingestRawDocumentIntoBundle,
  isPlainRecord,
  isStubOrTemplateRecord,
  mergeSubracesWithSpecies,
  shouldSkipRawFilename,
} from '@/etl/rawIngest';
import {
  isZipBuffer,
  readZipEntriesSafely,
  USER_LIBRARY_LIMITS,
  type ZipSafetyLimits,
} from '@/features/compendium/safeZipReader';

export interface UserLibraryInputFile {
  name: string;
  bytes: Uint8Array;
}

export interface UnsupportedCategorySummary {
  key: string;
  count: number;
}

export interface CharacterMissingRefsSummary {
  characterId: string;
  characterName: string;
  missingSpells: number;
  missingItems: number;
  missingOther: number;
}

export interface UserLibraryPreview {
  label: string;
  pack: CompendiumPackFile;
  counts: CompendiumManifest['counts'];
  totalEntries: number;
  editions: { y2014: number; y2024: number };
  sources: string[];
  license: CompendiumLicenseMeta;
  sourceAttributions: CompendiumSourceAttribution[];
  unsupportedCategories: UnsupportedCategorySummary[];
  processedFiles: number;
  skippedFiles: string[];
  warnings: string[];
  detectedFormat: 'rollpagegear-pack' | 'rollpagegear-shards' | 'structured-json' | 'mixed';
}

export interface ConvertUserLibraryOptions {
  label?: string;
  limits?: Partial<ZipSafetyLimits>;
  signal?: AbortSignal;
  onProgress?: (stage: string, percent: number) => void;
}

const SHARD_FILENAMES = new Set([
  'manifest.json',
  'spells.json',
  'classes.json',
  'species.json',
  'backgrounds.json',
  'feats.json',
  'items.json',
  'rules.json',
]);

function checkAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new Error('Import cancelled.');
  }
}

function dedupeById<T extends { id: string }>(items: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of items) {
    map.set(item.id, item);
  }
  return Array.from(map.values()).sort((a, b) => a.id.localeCompare(b.id));
}

async function computeSha256Hex(payload: string): Promise<string> {
  const bytes = new TextEncoder().encode(payload);
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Deterministic non-crypto fallback for environments without SubtleCrypto
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i]!;
    h1 = Math.imul(h1 ^ b, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (b + i), 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

function mergeAttributions(
  list: CompendiumSourceAttribution[],
): CompendiumSourceAttribution[] {
  const bySource = new Map<string, CompendiumSourceAttribution>();
  for (const attr of list) {
    const key = attr.source.trim().toLowerCase();
    const existing = bySource.get(key);
    if (!existing) {
      bySource.set(key, { ...attr });
    } else {
      bySource.set(key, {
        source: existing.source,
        title: existing.title ?? attr.title,
        author: existing.author ?? attr.author,
        publisher: existing.publisher ?? attr.publisher,
        licenseBasis:
          existing.licenseBasis !== 'unspecified'
            ? existing.licenseBasis
            : attr.licenseBasis,
        licenseName: existing.licenseName ?? attr.licenseName,
        licenseUrl: existing.licenseUrl ?? attr.licenseUrl,
        attribution:
          existing.attribution && attr.attribution && existing.attribution !== attr.attribution
            ? `${existing.attribution} | ${attr.attribution}`
            : existing.attribution ?? attr.attribution,
        modifications: existing.modifications ?? attr.modifications,
      });
    }
  }
  return Array.from(bySource.values()).sort((a, b) => a.source.localeCompare(b.source));
}

function deriveOverallLicense(
  explicitLicenses: CompendiumLicenseMeta[],
  attributions: CompendiumSourceAttribution[],
): CompendiumLicenseMeta {
  const meaningful = explicitLicenses.filter(
    (l) =>
      l.licenseBasis !== 'unspecified' ||
      Boolean(l.author || l.publisher || l.licenseName || l.licenseUrl || l.attribution),
  );

  if (meaningful.length === 1) {
    return meaningful[0]!;
  }

  if (meaningful.length > 1) {
    const bases = new Set(meaningful.map((m) => m.licenseBasis));
    const singleBasis = bases.size === 1 ? meaningful[0]!.licenseBasis : 'unspecified';
    const authors = Array.from(
      new Set(meaningful.map((m) => m.author).filter((x): x is string => Boolean(x))),
    );
    const publishers = Array.from(
      new Set(meaningful.map((m) => m.publisher).filter((x): x is string => Boolean(x))),
    );
    const attributionParts = Array.from(
      new Set(meaningful.map((m) => m.attribution).filter((x): x is string => Boolean(x))),
    );
    const mods = Array.from(
      new Set(meaningful.map((m) => m.modifications).filter((x): x is string => Boolean(x))),
    );

    return {
      licenseBasis: singleBasis,
      licenseName:
        bases.size === 1
          ? meaningful[0]!.licenseName
          : 'Multiple / Mixed (see source attributions)',
      licenseUrl: bases.size === 1 ? meaningful[0]!.licenseUrl : undefined,
      author: authors.length > 0 ? authors.join('; ') : undefined,
      publisher: publishers.length > 0 ? publishers.join('; ') : undefined,
      attribution: attributionParts.length > 0 ? attributionParts.join(' | ') : undefined,
      modifications: mods.length > 0 ? mods.join(' | ') : undefined,
    };
  }

  if (attributions.length === 1) {
    const a = attributions[0]!;
    return {
      author: a.author,
      publisher: a.publisher,
      licenseBasis: a.licenseBasis,
      licenseName: a.licenseName,
      licenseUrl: a.licenseUrl,
      attribution: a.attribution,
      modifications: a.modifications,
    };
  }

  if (attributions.length > 1) {
    const bases = new Set(attributions.map((a) => a.licenseBasis));
    return {
      licenseBasis: bases.size === 1 ? attributions[0]!.licenseBasis : 'unspecified',
      licenseName:
        bases.size === 1
          ? attributions[0]!.licenseName
          : 'Multiple / Mixed (see source attributions)',
      attribution: attributions
        .map((a) => a.attribution)
        .filter((x): x is string => Boolean(x))
        .join(' | ') || undefined,
    };
  }

  return { licenseBasis: 'unspecified' };
}

function normalizeSafelyWithReport<T>(
  records: readonly JsonRecord[],
  label: string,
  normalizeFn: (record: JsonRecord) => T,
  warnings: string[],
): T[] {
  const out: T[] = [];
  let skipped = 0;
  for (const record of records) {
    if (isStubOrTemplateRecord(record)) {
      skipped += 1;
      continue;
    }
    try {
      out.push(normalizeFn(record));
    } catch {
      skipped += 1;
    }
  }
  if (skipped > 0) {
    warnings.push(`Skipped ${skipped} incomplete or incompatible ${label} record(s).`);
  }
  return out;
}

/**
 * Converts one or more local user files (`.json`, multi-file `.json`, or `.zip`)
 * completely offline into a validated `UserLibraryPreview` + `CompendiumPackFile`.
 *
 * Enforces strict size/file/zip-bomb/cancellation guards, preserves license and
 * attribution metadata across merged sources, explicitly reports unsupported
 * categories, and never writes to IndexedDB until the user confirms install.
 */
export async function convertUserLibraryFiles(
  inputs: ReadonlyArray<UserLibraryInputFile>,
  options: ConvertUserLibraryOptions = {},
): Promise<UserLibraryPreview> {
  const limits: ZipSafetyLimits = {
    ...USER_LIBRARY_LIMITS,
    ...options.limits,
  };
  const { signal, onProgress } = options;

  checkAborted(signal);
  if (inputs.length === 0) {
    throw new Error('Select at least one .json or .zip file to import.');
  }
  if (inputs.length > limits.maxFileCount) {
    throw new Error(
      `Selected ${inputs.length} files, exceeding the safety limit of ${limits.maxFileCount} files.`,
    );
  }

  onProgress?.('Inspecting selected files', 5);

  // Step 1: Expand ZIP archives and enforce cumulative byte & file-count limits
  const jsonEntries: Array<{ path: string; bytes: Uint8Array }> = [];
  const skippedFiles: string[] = [];
  let cumulativeBytes = 0;

  for (let i = 0; i < inputs.length; i += 1) {
    checkAborted(signal);
    const input = inputs[i]!;
    const lowerName = input.name.toLowerCase();

    if (input.bytes.byteLength > limits.maxArchiveBytes) {
      throw new Error(
        `File "${input.name}" (${(input.bytes.byteLength / (1024 * 1024)).toFixed(1)} MB) exceeds the ${Math.round(limits.maxArchiveBytes / (1024 * 1024))} MB size limit.`,
      );
    }

    if (lowerName.endsWith('.zip') || isZipBuffer(input.bytes)) {
      onProgress?.(`Extracting ${input.name}`, 10);
      const remainingUncompressedBytes = Math.max(
        0,
        limits.maxTotalUncompressedBytes - cumulativeBytes,
      );
      const extracted = await readZipEntriesSafely(input.bytes, {
        limits: {
          ...limits,
          maxTotalUncompressedBytes: remainingUncompressedBytes,
          maxSingleFileBytes: Math.min(limits.maxSingleFileBytes, remainingUncompressedBytes),
        },
        signal,
        shouldExtract: (entryPath) => {
          const isJson = entryPath.toLowerCase().endsWith('.json');
          if (!isJson) {
            skippedFiles.push(entryPath);
            return false;
          }
          if (shouldSkipRawFilename(entryPath)) {
            skippedFiles.push(entryPath);
            return false;
          }
          return true;
        },
        onProgress: (done, total) => {
          const pct = 10 + Math.round((done / Math.max(total, 1)) * 20);
          onProgress?.(`Extracting ${input.name} (${done}/${total})`, pct);
        },
      });
      for (const item of extracted) {
        cumulativeBytes += item.bytes.byteLength;
        if (cumulativeBytes > limits.maxTotalUncompressedBytes) {
          throw new Error(
            `Total uncompressed data exceeds the ${Math.round(limits.maxTotalUncompressedBytes / (1024 * 1024))} MB safety limit.`,
          );
        }
        jsonEntries.push(item);
      }
    } else if (lowerName.endsWith('.json')) {
      if (shouldSkipRawFilename(input.name)) {
        skippedFiles.push(input.name);
        continue;
      }
      cumulativeBytes += input.bytes.byteLength;
      if (cumulativeBytes > limits.maxTotalUncompressedBytes) {
        throw new Error(
          `Total input size exceeds the ${Math.round(limits.maxTotalUncompressedBytes / (1024 * 1024))} MB safety limit.`,
        );
      }
      jsonEntries.push({ path: input.name, bytes: input.bytes });
    } else {
      skippedFiles.push(input.name);
    }

    if (jsonEntries.length > limits.maxFileCount) {
      throw new Error(
        `Input contains more than ${limits.maxFileCount} JSON files, exceeding the safety limit.`,
      );
    }
  }

  if (jsonEntries.length === 0) {
    throw new Error(
      'No supported .json files were found in the selection. Provide a RollPageGear pack, shard files, structured entity JSON, or a ZIP archive containing them.',
    );
  }

  // Step 2: Parse and classify every JSON document
  const decoder = new TextDecoder('utf-8');
  const warnings: string[] = [];
  const unsupportedMap = new Map<string, number>();
  const explicitLicenses: CompendiumLicenseMeta[] = [];
  const collectedAttributions: CompendiumSourceAttribution[] = [];
  const detectedFormats = new Set<
    'rollpagegear-pack' | 'rollpagegear-shards' | 'structured-json'
  >();

  let mergedSpells: CompendiumSpell[] = [];
  let mergedClasses: CompendiumClass[] = [];
  let mergedSubclasses: CompendiumSubclass[] = [];
  let mergedSpecies: CompendiumSpecies[] = [];
  let mergedBackgrounds: CompendiumBackground[] = [];
  let mergedFeats: CompendiumFeat[] = [];
  let mergedItems: CompendiumItem[] = [];
  let mergedRules: CompendiumRule[] = [];

  const rawBundle = createEmptyRawBundle();
  const spellClassMap = new Map<string, Set<string>>();
  const spellVariantClassMap = new Map<string, Set<string>>();
  let derivedLabel: string | null = options.label?.trim() || null;

  for (let i = 0; i < jsonEntries.length; i += 1) {
    checkAborted(signal);
    const entry = jsonEntries[i]!;
    const pct = 30 + Math.round(((i + 1) / jsonEntries.length) * 30);
    onProgress?.(`Parsing JSON (${i + 1}/${jsonEntries.length})`, pct);

    let parsed: unknown;
    try {
      const text = decoder.decode(entry.bytes);
      parsed = JSON.parse(text);
    } catch (err) {
      throw new Error(
        `Invalid JSON syntax in "${entry.path}": ${err instanceof Error ? err.message : 'parse error'}.`,
        { cause: err },
      );
    }

    const baseName = getBaseFileName(entry.path);

    // Case A: Pre-compiled RollPageGear pack
    if (isPlainRecord(parsed) && parsed.format === '5e-compendium-pack') {
      const validPack = CompendiumPackFileSchema.safeParse(parsed);
      if (!validPack.success) {
        const issue = validPack.error.issues[0];
        const issuePath = issue ? issue.path.join('.') : 'root';
        throw new Error(
          `Invalid RollPageGear pack "${entry.path}" (${issuePath}: ${issue?.message ?? 'schema mismatch'}).`,
        );
      }
      const p = validPack.data;
      detectedFormats.add('rollpagegear-pack');
      if (!derivedLabel && p.label) derivedLabel = p.label;
      if (p.license) explicitLicenses.push(p.license);
      else if (p.manifest.license) explicitLicenses.push(p.manifest.license);
      if (p.sourceAttributions) collectedAttributions.push(...p.sourceAttributions);
      if (p.manifest.sourceAttributions) {
        collectedAttributions.push(...p.manifest.sourceAttributions);
      }

      mergedSpells.push(...p.spells);
      mergedClasses.push(...p.classes);
      mergedSubclasses.push(...p.subclasses);
      mergedSpecies.push(...p.species);
      mergedBackgrounds.push(...p.backgrounds);
      mergedFeats.push(...p.feats);
      mergedItems.push(...p.items);
      mergedRules.push(...p.rules);
      continue;
    }

    // Case B: RollPageGear shard files (`manifest.json`, `spells.json`, `classes.json`, ...)
    if (SHARD_FILENAMES.has(baseName)) {
      if (baseName === 'manifest.json' && isPlainRecord(parsed)) {
        const m = CompendiumManifestSchema.safeParse(parsed);
        if (m.success) {
          detectedFormats.add('rollpagegear-shards');
          if (m.data.license) explicitLicenses.push(m.data.license);
          if (m.data.sourceAttributions) {
            collectedAttributions.push(...m.data.sourceAttributions);
          }
          continue;
        }
      } else if (baseName === 'classes.json' && isPlainRecord(parsed) && Array.isArray(parsed.classes)) {
        const chunk = ClassesChunkSchema.safeParse(parsed);
        if (chunk.success) {
          detectedFormats.add('rollpagegear-shards');
          mergedClasses.push(...chunk.data.classes);
          mergedSubclasses.push(...chunk.data.subclasses);
          continue;
        }
      } else if (Array.isArray(parsed)) {
        let matchedShard = true;
        if (baseName === 'spells.json') {
          const res = z.array(CompendiumSpellSchema).safeParse(parsed);
          if (res.success) mergedSpells.push(...res.data);
          else matchedShard = false;
        } else if (baseName === 'species.json') {
          const res = z.array(CompendiumSpeciesSchema).safeParse(parsed);
          if (res.success) mergedSpecies.push(...res.data);
          else matchedShard = false;
        } else if (baseName === 'backgrounds.json') {
          const res = z.array(CompendiumBackgroundSchema).safeParse(parsed);
          if (res.success) mergedBackgrounds.push(...res.data);
          else matchedShard = false;
        } else if (baseName === 'feats.json') {
          const res = z.array(CompendiumFeatSchema).safeParse(parsed);
          if (res.success) mergedFeats.push(...res.data);
          else matchedShard = false;
        } else if (baseName === 'items.json') {
          const res = z.array(CompendiumItemSchema).safeParse(parsed);
          if (res.success) mergedItems.push(...res.data);
          else matchedShard = false;
        } else if (baseName === 'rules.json') {
          const res = z.array(CompendiumRuleSchema).safeParse(parsed);
          if (res.success) mergedRules.push(...res.data);
          else matchedShard = false;
        } else {
          matchedShard = false;
        }
        if (matchedShard) {
          detectedFormats.add('rollpagegear-shards');
          continue;
        }
      }
    }

    // Case C: Structured raw entity JSON (custom homebrew or compatible ETL schema)
    if (!isPlainRecord(parsed)) {
      warnings.push(`Skipped "${entry.path}": expected a JSON object or RollPageGear shard.`);
      continue;
    }

    if (!derivedLabel && typeof parsed.label === 'string' && parsed.label.trim().length > 0) {
      derivedLabel = parsed.label.trim();
    }

    detectedFormats.add('structured-json');
    const ingested = ingestRawDocumentIntoBundle(
      entry.path,
      parsed,
      rawBundle,
      spellClassMap,
      spellVariantClassMap,
    );
    if (ingested.license) explicitLicenses.push(ingested.license);
    if (ingested.attributions.length > 0) {
      collectedAttributions.push(...ingested.attributions);
    }
    for (const u of ingested.unsupportedCategories) {
      unsupportedMap.set(u.key, (unsupportedMap.get(u.key) ?? 0) + u.count);
    }
  }

  // Step 3: Normalize any raw structured records through the shared ETL normalizers
  const hasRawRecords =
    rawBundle.spells.length +
      rawBundle.classes.length +
      rawBundle.subclasses.length +
      rawBundle.species.length +
      rawBundle.subraces.length +
      rawBundle.backgrounds.length +
      rawBundle.feats.length +
      rawBundle.items.length +
      rawBundle.rules.length >
    0;

  if (hasRawRecords) {
    checkAborted(signal);
    onProgress?.('Resolving copies and normalizing entries', 68);

    enrichSpellsWithSources(rawBundle.spells, spellClassMap, spellVariantClassMap);

    const resolvedSpells = resolveCopies(rawBundle.spells, { allowMissingTarget: true });
    const resolvedClasses = resolveCopies(rawBundle.classes, { allowMissingTarget: true });
    const resolvedSubclasses = resolveCopies(rawBundle.subclasses, {
      allowMissingTarget: true,
    });
    const resolvedBaseSpecies = resolveCopies(rawBundle.species, {
      allowMissingTarget: true,
    });
    const resolvedSubraces = resolveCopies(rawBundle.subraces, {
      allowMissingTarget: true,
    });
    const resolvedSpecies = mergeSubracesWithSpecies(
      resolvedBaseSpecies,
      resolvedSubraces,
      true,
    );
    const resolvedBackgrounds = resolveCopies(rawBundle.backgrounds, {
      allowMissingTarget: true,
    });
    const resolvedFeats = resolveCopies(rawBundle.feats, { allowMissingTarget: true });
    const resolvedItems = resolveCopies(rawBundle.items, { allowMissingTarget: true });
    const resolvedRules = resolveCopies(rawBundle.rules, { allowMissingTarget: true });

    const normalizedFeats = normalizeSafelyWithReport(
      resolvedFeats,
      'feat',
      (r) => normalizeFeat(r),
      warnings,
    );
    const featLookup = new Map<string, string>();
    for (const f of normalizedFeats) {
      featLookup.set(`${f.name.toLowerCase()}|${f.edition}`, f.id);
    }
    const featIdResolver = (featName: string, edition: Edition): string | undefined =>
      featLookup.get(`${featName.toLowerCase()}|${edition}`);

    const rawFeatsByKey = new Map<string, JsonRecord>();
    for (const f of resolvedFeats) {
      const n = typeof f.name === 'string' ? f.name.trim().toLowerCase() : '';
      const s = typeof f.source === 'string' ? f.source.trim().toLowerCase() : '';
      if (n && s) rawFeatsByKey.set(`${n}|${s}`, f);
    }

    const rawOptionalByKey = new Map<string, JsonRecord>();
    const resolvedOpt = resolveCopies(rawBundle.optionalFeatures, {
      allowMissingTarget: true,
    });
    for (const opt of resolvedOpt) {
      const n = typeof opt.name === 'string' ? opt.name.trim().toLowerCase() : '';
      const s = typeof opt.source === 'string' ? opt.source.trim().toLowerCase() : '';
      if (!n || !s) continue;
      rawOptionalByKey.set(`${n}|${s}`, opt);
      const ed = s.startsWith('x') ? '2024' : '2014';
      if (!rawOptionalByKey.has(`${n}|${ed}`)) rawOptionalByKey.set(`${n}|${ed}`, opt);
      if (!rawOptionalByKey.has(`${n}|*`)) rawOptionalByKey.set(`${n}|*`, opt);
    }

    checkAborted(signal);
    onProgress?.('Converting spells, classes, species, and items', 80);

    mergedSpells.push(
      ...normalizeSafelyWithReport(
        resolvedSpells,
        'spell',
        (r) => normalizeSpell(r, undefined, true),
        warnings,
      ),
    );
    mergedClasses.push(
      ...normalizeSafelyWithReport(
        resolvedClasses,
        'class',
        (r) =>
          normalizeClass(r, rawBundle.classFeatures, {
            rawFeatsByKey,
            rawOptionalFeaturesByKey: rawOptionalByKey,
            srdOnly: false,
            filterOfficialOnly: false,
          }),
        warnings,
      ),
    );
    mergedSubclasses.push(
      ...normalizeSafelyWithReport(
        resolvedSubclasses,
        'subclass',
        (r) =>
          normalizeSubclass(r, rawBundle.subclassFeatures, {
            rawFeatsByKey,
            rawOptionalFeaturesByKey: rawOptionalByKey,
            srdOnly: false,
            filterOfficialOnly: false,
          }),
        warnings,
      ),
    );
    mergedSpecies.push(
      ...normalizeSafelyWithReport(
        resolvedSpecies,
        'species',
        (r) => normalizeSpecies(r),
        warnings,
      ),
    );
    mergedBackgrounds.push(
      ...normalizeSafelyWithReport(
        resolvedBackgrounds,
        'background',
        (r) => normalizeBackground(r, featIdResolver),
        warnings,
      ),
    );
    mergedFeats.push(...normalizedFeats);
    mergedItems.push(
      ...normalizeSafelyWithReport(
        resolvedItems,
        'item',
        (r) => normalizeItem(r),
        warnings,
      ),
    );
    mergedRules.push(
      ...normalizeSafelyWithReport(
        resolvedRules,
        'rule',
        (r) => normalizeRule(r),
        warnings,
      ),
    );
  }

  checkAborted(signal);
  onProgress?.('Validating converted library', 90);

  // Step 4: Deduplicate, sort, and Zod-validate every output table
  mergedSpells = z.array(CompendiumSpellSchema).parse(dedupeById(mergedSpells));
  mergedClasses = z.array(CompendiumClassSchema).parse(dedupeById(mergedClasses));
  mergedSubclasses = z.array(CompendiumSubclassSchema).parse(dedupeById(mergedSubclasses));
  mergedSpecies = z.array(CompendiumSpeciesSchema).parse(dedupeById(mergedSpecies));
  mergedBackgrounds = z.array(CompendiumBackgroundSchema).parse(dedupeById(mergedBackgrounds));
  mergedFeats = z.array(CompendiumFeatSchema).parse(dedupeById(mergedFeats));
  mergedItems = z.array(CompendiumItemSchema).parse(dedupeById(mergedItems));
  mergedRules = z.array(CompendiumRuleSchema).parse(dedupeById(mergedRules));

  const counts: CompendiumManifest['counts'] = {
    spell: mergedSpells.length,
    class: mergedClasses.length,
    subclass: mergedSubclasses.length,
    species: mergedSpecies.length,
    background: mergedBackgrounds.length,
    feat: mergedFeats.length,
    item: mergedItems.length,
    rule: mergedRules.length,
  };
  const totalEntries =
    counts.spell +
    counts.class +
    counts.subclass +
    counts.species +
    counts.background +
    counts.feat +
    counts.item +
    counts.rule;

  if (totalEntries === 0) {
    const unsupportedList = Array.from(unsupportedMap.entries())
      .map(([k, c]) => `${k} (${c})`)
      .join(', ');
    throw new Error(
      unsupportedList
        ? `No supported character-sheet entries found. Only unsupported categories were present: ${unsupportedList}.`
        : 'No supported entries (spells, classes, subclasses, species, backgrounds, feats, items, or rules) were found in the selected files.',
    );
  }

  // Compute edition split & distinct sources
  let y2014 = 0;
  let y2024 = 0;
  const sourceSet = new Set<string>();
  const allEntities = [
    ...mergedSpells,
    ...mergedClasses,
    ...mergedSubclasses,
    ...mergedSpecies,
    ...mergedBackgrounds,
    ...mergedFeats,
    ...mergedItems,
    ...mergedRules,
  ];
  for (const e of allEntities) {
    if (e.edition === '2024') y2024 += 1;
    else y2014 += 1;
    if (e.source) sourceSet.add(e.source);
  }
  const sources = Array.from(sourceSet).sort();

  const sourceAttributions = mergeAttributions(collectedAttributions);
  const license = deriveOverallLicense(explicitLicenses, sourceAttributions);

  const label =
    derivedLabel ||
    (inputs.length === 1
      ? `Custom Library (${inputs[0]!.name})`
      : `Custom Library (${inputs.length} files)`);

  const hashPayload = JSON.stringify({
    spells: mergedSpells.map((s) => s.id),
    classes: mergedClasses.map((c) => c.id),
    subclasses: mergedSubclasses.map((s) => s.id),
    species: mergedSpecies.map((s) => s.id),
    backgrounds: mergedBackgrounds.map((b) => b.id),
    feats: mergedFeats.map((f) => f.id),
    items: mergedItems.map((i) => i.id),
    rules: mergedRules.map((r) => r.id),
    license,
    sourceAttributions,
  });
  const contentHash = await computeSha256Hex(hashPayload);

  const manifest: CompendiumManifest = CompendiumManifestSchema.parse({
    schemaVersion: 1,
    contentHash,
    generatedAt: new Date().toISOString(),
    isDemoDataset: false,
    counts,
    files: [
      'spells.json',
      'classes.json',
      'species.json',
      'backgrounds.json',
      'feats.json',
      'items.json',
      'rules.json',
    ],
    license,
    ...(sourceAttributions.length > 0 ? { sourceAttributions } : {}),
  });

  const pack: CompendiumPackFile = CompendiumPackFileSchema.parse({
    format: '5e-compendium-pack',
    schemaVersion: 1,
    label,
    license,
    ...(sourceAttributions.length > 0 ? { sourceAttributions } : {}),
    manifest,
    spells: mergedSpells,
    classes: mergedClasses,
    subclasses: mergedSubclasses,
    species: mergedSpecies,
    backgrounds: mergedBackgrounds,
    feats: mergedFeats,
    items: mergedItems,
    rules: mergedRules,
  });

  const unsupportedCategories: UnsupportedCategorySummary[] = Array.from(
    unsupportedMap.entries(),
  )
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));

  const detectedFormat =
    detectedFormats.size > 1
      ? 'mixed'
      : Array.from(detectedFormats)[0] ?? 'structured-json';

  onProgress?.('Preview ready', 100);

  return {
    label,
    pack,
    counts,
    totalEntries,
    editions: { y2014, y2024 },
    sources,
    license,
    sourceAttributions,
    unsupportedCategories,
    processedFiles: jsonEntries.length,
    skippedFiles,
    warnings,
    detectedFormat,
  };
}

/**
 * Checks existing saved characters against a candidate compendium pack so the UI
 * can warn about any broken references before replacing the active library.
 * Characters in `dnd_user_data` are never mutated.
 */
export function checkCharactersAgainstPack(
  characters: readonly CharacterRecord[],
  pack: CompendiumPackFile,
): CharacterMissingRefsSummary[] {
  const spellIdSet = new Set(pack.spells.map((s) => s.id));
  const classIdSet = new Set(pack.classes.map((c) => c.id));
  const subclassIdSet = new Set(pack.subclasses.map((s) => s.id));
  const speciesIdSet = new Set(pack.species.map((s) => s.id));
  const backgroundIdSet = new Set(pack.backgrounds.map((b) => b.id));
  const featIdSet = new Set(pack.feats.map((f) => f.id));
  const itemIdSet = new Set(pack.items.map((i) => i.id));

  const summaries: CharacterMissingRefsSummary[] = [];

  for (const ch of characters) {
    let missingSpells = 0;
    let missingItems = 0;
    let missingOther = 0;

    const spellIds = new Set([
      ...ch.choices.preparedSpellIds,
      ...(ch.choices.knownSpellIds ?? []),
    ]);
    for (const sid of spellIds) {
      if (!spellIdSet.has(sid) && !resolveAliasedSpellById(sid, pack.spells)) {
        missingSpells += 1;
      }
    }

    for (const inv of ch.choices.inventory) {
      if (
        inv.itemId &&
        !itemIdSet.has(inv.itemId) &&
        !resolveAliasedItemById(inv.itemId, pack.items)
      ) {
        missingItems += 1;
      }
    }

    if (ch.choices.speciesId && !speciesIdSet.has(ch.choices.speciesId)) {
      missingOther += 1;
    }
    if (ch.choices.backgroundId && !backgroundIdSet.has(ch.choices.backgroundId)) {
      missingOther += 1;
    }
    for (const cls of ch.choices.classes) {
      if (!classIdSet.has(cls.classId)) missingOther += 1;
      if (cls.subclassId && !subclassIdSet.has(cls.subclassId)) missingOther += 1;
    }
    for (const vals of Object.values(ch.choices.selections)) {
      for (const v of vals) {
        if (v.startsWith('feat:') && !featIdSet.has(v.slice(5))) {
          missingOther += 1;
        }
      }
    }

    if (missingSpells + missingItems + missingOther > 0) {
      summaries.push({
        characterId: ch.id,
        characterName: ch.name,
        missingSpells,
        missingItems,
        missingOther,
      });
    }
  }

  return summaries;
}
