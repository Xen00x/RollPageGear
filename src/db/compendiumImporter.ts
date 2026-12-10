import { z } from 'zod';
import type { CompendiumDB } from '@/db/compendiumDb';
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
  type CompendiumBackground,
  type CompendiumClass,
  type CompendiumFeat,
  type CompendiumItem,
  type CompendiumManifest,
  type CompendiumRule,
  type CompendiumSpecies,
  type CompendiumSpell,
  type CompendiumSubclass,
} from '@/db/schemas';

export const CompendiumSourceMetaSchema = z.object({
  kind: z.enum(['builtin-srd', 'local-file', 'remote-url']),
  label: z.string(),
  url: z.string().optional(),
  importedAt: z.string(),
});
export type CompendiumSourceMeta = z.infer<typeof CompendiumSourceMetaSchema>;

export interface SyncCompendiumOptions {
  baseUrl?: string;
  fetcher?: typeof fetch;
  force?: boolean;
  sourceMetaOverride?: CompendiumSourceMeta;
  onProgress?: (stage: string, percent: number) => void;
}

export interface SyncCompendiumResult {
  manifest: CompendiumManifest;
  skipped: boolean;
}

const SpellsChunkSchema = z.array(CompendiumSpellSchema);
const SpeciesChunkSchema = z.array(CompendiumSpeciesSchema);
const BackgroundsChunkSchema = z.array(CompendiumBackgroundSchema);
const FeatsChunkSchema = z.array(CompendiumFeatSchema);
const ItemsChunkSchema = z.array(CompendiumItemSchema);
const RulesChunkSchema = z.array(CompendiumRuleSchema);

export const CompendiumPackFileSchema = z.object({
  format: z.literal('5e-compendium-pack'),
  schemaVersion: z.literal(1),
  label: z.string().optional(),
  manifest: CompendiumManifestSchema,
  spells: SpellsChunkSchema,
  classes: z.array(CompendiumClassSchema),
  subclasses: z.array(CompendiumSubclassSchema),
  species: SpeciesChunkSchema,
  backgrounds: BackgroundsChunkSchema,
  feats: FeatsChunkSchema,
  items: ItemsChunkSchema,
  rules: RulesChunkSchema,
});
export type CompendiumPackFile = z.infer<typeof CompendiumPackFileSchema>;

const BUILTIN_SRD_LABEL = 'Built-in Core SRD 5.1 / 5.2 (CC-BY-4.0)';

async function fetchValidatedJson<T>(
  url: string,
  fetcher: typeof fetch,
  schema: z.ZodType<T>,
  label: string,
): Promise<T> {
  const response = await fetcher(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch ${label} (${url}): HTTP ${response.status}`);
  }
  const raw: unknown = await response.json();
  return schema.parse(raw);
}

async function writeCompendiumTablesAtomically(
  db: CompendiumDB,
  payload: {
    manifest: CompendiumManifest;
    sourceMeta: CompendiumSourceMeta;
    spells: CompendiumSpell[];
    classes: CompendiumClass[];
    subclasses: CompendiumSubclass[];
    species: CompendiumSpecies[];
    backgrounds: CompendiumBackground[];
    feats: CompendiumFeat[];
    items: CompendiumItem[];
    rules: CompendiumRule[];
  },
): Promise<void> {
  await db.transaction(
    'rw',
    [
      db.meta,
      db.spells,
      db.classes,
      db.subclasses,
      db.species,
      db.backgrounds,
      db.feats,
      db.items,
      db.rules,
    ],
    async () => {
      await Promise.all([
        db.spells.clear(),
        db.classes.clear(),
        db.subclasses.clear(),
        db.species.clear(),
        db.backgrounds.clear(),
        db.feats.clear(),
        db.items.clear(),
        db.rules.clear(),
      ]);

      await Promise.all([
        db.spells.bulkPut(payload.spells),
        db.classes.bulkPut(payload.classes),
        db.subclasses.bulkPut(payload.subclasses),
        db.species.bulkPut(payload.species),
        db.backgrounds.bulkPut(payload.backgrounds),
        db.feats.bulkPut(payload.feats),
        db.items.bulkPut(payload.items),
        db.rules.bulkPut(payload.rules),
        db.meta.put({ key: 'manifest', value: payload.manifest }),
        db.meta.put({ key: 'source', value: payload.sourceMeta }),
      ]);
    },
  );
}

/**
 * Normalizes a remote compendium URL. Automatically converts GitHub `blob` or
 * `tree` web links into `raw.githubusercontent.com` URLs so users can paste
 * standard repository links directly.
 */
export function normalizeRemoteCompendiumUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('Please enter a valid HTTPS URL.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid URL format. Expected an https:// link.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http:// and https:// URLs are supported.');
  }

  if (parsed.hostname === 'github.com' || parsed.hostname === 'www.github.com') {
    const parts = parsed.pathname.split('/').filter(Boolean);
    // /<owner>/<repo>/blob/<branch>/<path...> or /<owner>/<repo>/tree/<branch>/<path...>
    if (parts.length >= 4 && (parts[2] === 'blob' || parts[2] === 'tree')) {
      const owner = parts[0]!;
      const repo = parts[1]!;
      const branch = parts[3]!;
      const rest = parts.slice(4).join('/');
      const suffix = rest.length > 0 ? `/${rest}` : '';
      return `https://raw.githubusercontent.com/${owner}/${repo}/${branch}${suffix}`;
    }
  }

  return trimmed;
}

/**
 * Reads the currently installed compendium source metadata from `compendiumDb.meta`.
 */
export async function getCompendiumSourceMeta(
  db: CompendiumDB,
): Promise<CompendiumSourceMeta | null> {
  const rec = await db.meta.get('source');
  const parsed = CompendiumSourceMetaSchema.safeParse(rec?.value);
  return parsed.success ? parsed.data : null;
}

async function countTotalCompendiumRecords(db: CompendiumDB): Promise<number> {
  const counts = await Promise.all([
    db.spells.count(),
    db.classes.count(),
    db.subclasses.count(),
    db.species.count(),
    db.backgrounds.count(),
    db.feats.count(),
    db.items.count(),
    db.rules.count(),
  ]);
  return counts.reduce((sum, n) => sum + n, 0);
}

const MAX_REMOTE_PACK_BYTES = 50 * 1024 * 1024; // 50 MB safety cap
const REMOTE_FETCH_TIMEOUT_MS = 30_000;

async function fetchWithTimeout(
  url: string,
  fetcher: typeof fetch,
): Promise<Response> {
  const signal =
    typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(REMOTE_FETCH_TIMEOUT_MS)
      : undefined;
  return signal ? fetcher(url, { signal }) : fetcher(url);
}

/**
 * Fetches compendium manifest and chunks, skipping download when contentHash
 * already matches local IndexedDB state (or when a custom user pack is installed
 * and `force` is false).
 * Writes all tables atomically in a single Dexie transaction and never touches `dnd_user_data`.
 */
export async function syncCompendiumDatabase(
  db: CompendiumDB,
  options: SyncCompendiumOptions = {},
): Promise<SyncCompendiumResult> {
  const baseUrl = (options.baseUrl ?? '/compendium').replace(/\/+$/, '');
  const fetcher: typeof fetch =
    options.fetcher ?? ((input, init) => globalThis.fetch(input, init));
  const { force = false, onProgress, sourceMetaOverride } = options;

  // Preserve custom user-loaded compendium across reloads unless explicitly forced
  if (!force && baseUrl === '/compendium') {
    const [existingSource, existingMeta, totalCount] = await Promise.all([
      getCompendiumSourceMeta(db),
      db.meta.get('manifest'),
      countTotalCompendiumRecords(db),
    ]);
    const parsedExisting = CompendiumManifestSchema.safeParse(existingMeta?.value);
    if (
      existingSource &&
      existingSource.kind !== 'builtin-srd' &&
      parsedExisting.success &&
      totalCount > 0
    ) {
      onProgress?.(`Using custom pack: ${existingSource.label}`, 100);
      return { manifest: parsedExisting.data, skipped: true };
    }
  }

  onProgress?.('Checking compendium manifest', 5);
  let manifest: CompendiumManifest;
  try {
    manifest = await fetchValidatedJson(
      `${baseUrl}/manifest.json`,
      fetcher,
      CompendiumManifestSchema,
      'manifest.json',
    );
  } catch (error) {
    if (!force) {
      const [existingMeta, totalCount] = await Promise.all([
        db.meta.get('manifest'),
        countTotalCompendiumRecords(db),
      ]);
      const parsedExisting = CompendiumManifestSchema.safeParse(existingMeta?.value);
      if (parsedExisting.success && totalCount > 0) {
        onProgress?.('Offline mode: using cached compendium', 100);
        return { manifest: parsedExisting.data, skipped: true };
      }
    }
    throw error;
  }

  if (!force) {
    const [existingMeta, totalCount] = await Promise.all([
      db.meta.get('manifest'),
      countTotalCompendiumRecords(db),
    ]);
    const parsedExisting = CompendiumManifestSchema.safeParse(existingMeta?.value);
    if (
      parsedExisting.success &&
      parsedExisting.data.contentHash === manifest.contentHash &&
      totalCount > 0
    ) {
      onProgress?.('Compendium up to date', 100);
      return { manifest, skipped: true };
    }
  }

  let completedChunks = 0;
  const totalChunks = 7;
  const reportChunkProgress = (label: string): void => {
    completedChunks += 1;
    const percent = 10 + Math.round((completedChunks / totalChunks) * 75);
    onProgress?.(`Loading: ${label}`, percent);
  };

  onProgress?.('Loading compendium chunks', 10);

  const [spells, classesChunk, species, backgrounds, feats, items, rules] =
    await Promise.all([
      fetchValidatedJson(
        `${baseUrl}/spells.json`,
        fetcher,
        SpellsChunkSchema,
        'spells.json',
      ).then((data) => {
        reportChunkProgress('spells');
        return data;
      }),
      fetchValidatedJson(
        `${baseUrl}/classes.json`,
        fetcher,
        ClassesChunkSchema,
        'classes.json',
      ).then((data) => {
        reportChunkProgress('classes');
        return data;
      }),
      fetchValidatedJson(
        `${baseUrl}/species.json`,
        fetcher,
        SpeciesChunkSchema,
        'species.json',
      ).then((data) => {
        reportChunkProgress('species');
        return data;
      }),
      fetchValidatedJson(
        `${baseUrl}/backgrounds.json`,
        fetcher,
        BackgroundsChunkSchema,
        'backgrounds.json',
      ).then((data) => {
        reportChunkProgress('backgrounds');
        return data;
      }),
      fetchValidatedJson(
        `${baseUrl}/feats.json`,
        fetcher,
        FeatsChunkSchema,
        'feats.json',
      ).then((data) => {
        reportChunkProgress('feats');
        return data;
      }),
      fetchValidatedJson(
        `${baseUrl}/items.json`,
        fetcher,
        ItemsChunkSchema,
        'items.json',
      ).then((data) => {
        reportChunkProgress('items');
        return data;
      }),
      fetchValidatedJson(
        `${baseUrl}/rules.json`,
        fetcher,
        RulesChunkSchema,
        'rules.json',
      ).then((data) => {
        reportChunkProgress('rules');
        return data;
      }),
    ]);

  onProgress?.('Saving to local database', 90);

  const sourceMeta: CompendiumSourceMeta = sourceMetaOverride ?? {
    kind: 'builtin-srd',
    label: BUILTIN_SRD_LABEL,
    importedAt: new Date().toISOString(),
  };

  await writeCompendiumTablesAtomically(db, {
    manifest,
    sourceMeta,
    spells,
    classes: classesChunk.classes,
    subclasses: classesChunk.subclasses,
    species,
    backgrounds,
    feats,
    items,
    rules,
  });

  onProgress?.('Compendium updated', 100);
  return { manifest, skipped: false };
}

/**
 * Validates and imports a single-file compiled compendium pack JSON into
 * `dnd_compendium`, never touching `dnd_user_data`.
 */
export async function importCompendiumPackJson(
  db: CompendiumDB,
  rawText: string,
  options?: {
    sourceMeta?: Partial<CompendiumSourceMeta>;
    onProgress?: (stage: string, percent: number) => void;
  },
): Promise<SyncCompendiumResult> {
  const onProgress = options?.onProgress;
  onProgress?.('Parsing pack JSON', 15);

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch (err) {
    throw new Error(
      `Invalid JSON file: ${err instanceof Error ? err.message : 'syntax error'}`,
    );
  }

  onProgress?.('Validating compendium schema', 45);
  const validated = CompendiumPackFileSchema.safeParse(parsedJson);
  if (!validated.success) {
    const firstIssue = validated.error.issues[0];
    const pathStr = firstIssue ? firstIssue.path.join('.') : 'root';
    throw new Error(
      `Invalid compendium pack format (${pathStr}: ${firstIssue?.message ?? 'schema mismatch'}).`,
    );
  }

  const pack = validated.data;
  const sourceMeta: CompendiumSourceMeta = {
    kind: options?.sourceMeta?.kind ?? 'local-file',
    label:
      options?.sourceMeta?.label ??
      pack.label ??
      'Custom Local Compendium Pack',
    url: options?.sourceMeta?.url,
    importedAt: new Date().toISOString(),
  };

  onProgress?.('Saving pack to local database', 80);
  await writeCompendiumTablesAtomically(db, {
    manifest: pack.manifest,
    sourceMeta,
    spells: pack.spells,
    classes: pack.classes,
    subclasses: pack.subclasses,
    species: pack.species,
    backgrounds: pack.backgrounds,
    feats: pack.feats,
    items: pack.items,
    rules: pack.rules,
  });

  onProgress?.('Compendium pack ready', 100);
  return { manifest: pack.manifest, skipped: false };
}

/**
 * Loads a custom compendium from a remote HTTPS URL (e.g., GitHub Raw link).
 * Supports both:
 * 1) A direct single-file pack JSON URL (`.../full-compendium-pack.json`)
 * 2) A directory or `manifest.json` URL hosting the 7 shard JSON files.
 */
export async function importCompendiumFromRemoteUrl(
  db: CompendiumDB,
  rawUrl: string,
  options?: {
    fetcher?: typeof fetch;
    onProgress?: (stage: string, percent: number) => void;
  },
): Promise<SyncCompendiumResult> {
  const normalizedUrl = normalizeRemoteCompendiumUrl(rawUrl);
  const fetcher: typeof fetch =
    options?.fetcher ?? ((input, init) => globalThis.fetch(input, init));
  const onProgress = options?.onProgress;

  const lower = normalizedUrl.toLowerCase();
  const isSinglePackFile =
    lower.endsWith('.json') && !lower.endsWith('/manifest.json');

  if (isSinglePackFile) {
    onProgress?.('Downloading compendium pack', 10);
    const response = await fetchWithTimeout(normalizedUrl, fetcher);
    if (!response.ok) {
      throw new Error(
        `Failed to download compendium pack (HTTP ${response.status}). Check that the URL is public and CORS-accessible (e.g. raw.githubusercontent.com).`,
      );
    }
    const contentLengthHeader = response.headers?.get('content-length');
    if (contentLengthHeader) {
      const declaredBytes = Number.parseInt(contentLengthHeader, 10);
      if (Number.isFinite(declaredBytes) && declaredBytes > MAX_REMOTE_PACK_BYTES) {
        throw new Error(
          `Remote compendium pack exceeds the 50 MB safety limit (${Math.round(declaredBytes / (1024 * 1024))} MB).`,
        );
      }
    }
    const text = await response.text();
    if (text.length > MAX_REMOTE_PACK_BYTES) {
      throw new Error('Remote compendium pack exceeds the 50 MB safety limit.');
    }
    const urlObj = new URL(normalizedUrl);
    const filename = urlObj.pathname.split('/').filter(Boolean).pop() ?? urlObj.hostname;
    return importCompendiumPackJson(db, text, {
      sourceMeta: {
        kind: 'remote-url',
        label: `Remote Pack (${filename})`,
        url: normalizedUrl,
      },
      onProgress,
    });
  }

  const baseUrl = lower.endsWith('/manifest.json')
    ? normalizedUrl.slice(0, -'/manifest.json'.length)
    : normalizedUrl.replace(/\/+$/, '');

  const urlObj = new URL(baseUrl);
  return syncCompendiumDatabase(db, {
    baseUrl,
    fetcher,
    force: true,
    sourceMetaOverride: {
      kind: 'remote-url',
      label: `Remote Source (${urlObj.hostname})`,
      url: normalizedUrl,
      importedAt: new Date().toISOString(),
    },
    onProgress,
  });
}
