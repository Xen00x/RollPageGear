import { z } from 'zod';
import {
  CharacterRecordSchema,
  HomebrewRecordSchema,
  type CharacterRecord,
  type HomebrewRecord,
} from '@/db/schemas';
import { userDb, type UserDataDB } from '@/db/userDb';

export const BackupBundleSchema = z.object({
  format: z.literal('dnd-5e-pwa-backup'),
  schemaVersion: z.literal(1),
  exportedAt: z.string(),
  characters: z.array(CharacterRecordSchema),
  homebrew: z.array(HomebrewRecordSchema).optional(),
});
export type BackupBundle = z.infer<typeof BackupBundleSchema>;

export type ShareOutcome = 'shared' | 'downloaded' | 'copied';

export type ParseBackupResult =
  | { ok: true; characters: CharacterRecord[]; homebrew: HomebrewRecord[] }
  | { ok: false; errors: string[] };

/**
 * Builds a validated BackupBundle payload from the given characters and optional homebrew records.
 */
export function buildBackupBundle(
  characters: CharacterRecord[],
  homebrew?: HomebrewRecord[],
): BackupBundle {
  return {
    format: 'dnd-5e-pwa-backup',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    characters,
    ...(homebrew !== undefined ? { homebrew } : {}),
  };
}

/**
 * Serializes a BackupBundle into formatted UTF-8 JSON.
 */
export function serializeBackupBundle(bundle: BackupBundle): string {
  return JSON.stringify(bundle, null, 2);
}

function defaultBackupFilename(): string {
  const dateStamp = new Date().toISOString().slice(0, 10);
  return `dnd-5e-backup-${dateStamp}.json`;
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    error.name === 'AbortError'
  );
}

function isDesktopNonTouch(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  const hasFinePointer = window.matchMedia('(pointer: fine)').matches;
  const maxTouchPoints =
    typeof navigator !== 'undefined' && typeof navigator.maxTouchPoints === 'number'
      ? navigator.maxTouchPoints
      : 0;
  return hasFinePointer && maxTouchPoints === 0;
}

/**
 * Exports a BackupBundle via Web Share API on mobile/tablet (iOS Files / Android Share),
 * or direct file download on desktop browsers (falling back to clipboard copy).
 * Rethrows `AbortError` if the user explicitly cancelled the native share sheet.
 */
export async function shareOrDownloadBackup(
  bundle: BackupBundle,
  filename?: string,
): Promise<ShareOutcome> {
  const resolvedFilename =
    filename && filename.trim().length > 0
      ? filename.trim()
      : defaultBackupFilename();
  const json = serializeBackupBundle(bundle);

  if (
    !isDesktopNonTouch() &&
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof File === 'function'
  ) {
    const file = new File([json], resolvedFilename, {
      type: 'application/json',
    });
    try {
      const canShareFiles =
        typeof navigator.canShare === 'function'
          ? navigator.canShare({ files: [file] })
          : true;

      if (canShareFiles) {
        await navigator.share({
          files: [file],
          title: 'RollPageGear Backup',
          text: `Characters in backup: ${bundle.characters.length}`,
        });
        return 'shared';
      }
    } catch (error) {
      if (isAbortError(error)) {
        throw error;
      }
      // Non-AbortError: fall back to browser download or clipboard
    }
  }

  if (
    typeof document !== 'undefined' &&
    typeof document.createElement === 'function' &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function' &&
    typeof Blob === 'function'
  ) {
    let objectUrl: string | null = null;
    try {
      const blob = new Blob([json], {
        type: 'application/json;charset=utf-8',
      });
      objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = resolvedFilename;
      anchor.style.display = 'none';
      document.body?.appendChild(anchor);
      anchor.click();
      anchor.remove();
      return 'downloaded';
    } catch {
      // Fall through to clipboard fallback
    } finally {
      if (objectUrl !== null && typeof URL.revokeObjectURL === 'function') {
        const urlToRevoke = objectUrl;
        if (typeof setTimeout === 'function') {
          setTimeout(() => URL.revokeObjectURL(urlToRevoke), 1000);
        } else {
          URL.revokeObjectURL(urlToRevoke);
        }
      }
    }
  }

  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === 'function'
  ) {
    await navigator.clipboard.writeText(json);
    return 'copied';
  }

  throw new Error(
    'Failed to export backup: Web Share API, file download, and clipboard are unavailable.',
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function formatZodIssues(error: z.ZodError, contextLabel: string): string[] {
  const maxIssues = 8;
  const messages = error.issues.slice(0, maxIssues).map((issue) => {
    const path = issue.path.length > 0 ? issue.path.join('.') : 'root';
    return `${contextLabel} (${path}): ${issue.message}`;
  });
  if (error.issues.length > maxIssues) {
    messages.push(
      `And ${error.issues.length - maxIssues} more validation error(s).`,
    );
  }
  return messages;
}

const MAX_BACKUP_JSON_BYTES = 50 * 1024 * 1024;
const MAX_BACKUP_CHARACTERS = 500;
const MAX_BACKUP_HOMEBREW = 2000;

/**
 * Parses raw JSON text as either a full `BackupBundle` or a single `CharacterRecord`.
 */
export function parseBackupJson(rawText: string): ParseBackupResult {
  if (rawText.length > MAX_BACKUP_JSON_BYTES) {
    return {
      ok: false,
      errors: [
        `Backup file is too large (${Math.round(rawText.length / (1024 * 1024))} MB). Maximum supported size is 50 MB.`,
      ],
    };
  }

  const trimmed = rawText.trim();
  if (trimmed.length === 0) {
    return {
      ok: false,
      errors: ['Enter backup JSON or select a .json file.'],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (error) {
    const detail =
      error instanceof Error ? error.message : 'syntax error';
    return {
      ok: false,
      errors: [`Invalid JSON (${detail}). Please check the file contents.`],
    };
  }

  if (!isPlainObject(parsed)) {
    return {
      ok: false,
      errors: [
        'Invalid backup format: expected a JSON object (BackupBundle or CharacterRecord).',
      ],
    };
  }

  if (Array.isArray(parsed.characters) && parsed.characters.length > MAX_BACKUP_CHARACTERS) {
    return {
      ok: false,
      errors: [
        `Backup contains too many characters (${parsed.characters.length}; maximum ${MAX_BACKUP_CHARACTERS}).`,
      ],
    };
  }

  if (Array.isArray(parsed.homebrew) && parsed.homebrew.length > MAX_BACKUP_HOMEBREW) {
    return {
      ok: false,
      errors: [
        `Backup contains too many homebrew entries (${parsed.homebrew.length}; maximum ${MAX_BACKUP_HOMEBREW}).`,
      ],
    };
  }

  const bundleResult = BackupBundleSchema.safeParse(parsed);
  if (bundleResult.success) {
    return {
      ok: true,
      characters: bundleResult.data.characters,
      homebrew: bundleResult.data.homebrew ?? [],
    };
  }

  const looksLikeBundle = 'format' in parsed || 'characters' in parsed;
  if (!looksLikeBundle) {
    const singleResult = CharacterRecordSchema.safeParse(parsed);
    if (singleResult.success) {
      return {
        ok: true,
        characters: [singleResult.data],
        homebrew: [],
      };
    }
    return {
      ok: false,
      errors: formatZodIssues(
        singleResult.error,
        'Character validation error',
      ),
    };
  }

  return {
    ok: false,
    errors: formatZodIssues(
      bundleResult.error,
      'Backup validation error',
    ),
  };
}

function generateUniqueId(prefix: string): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID();
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function withCopySuffix(name: string): string {
  return name.endsWith(' (copy)') ? name : `${name} (copy)`;
}

/**
 * Imports validated characters and homebrew records into `dnd_user_data`
 * inside a single atomic read-write transaction. Never touches `dnd_compendium`.
 */
export async function importBackupToDatabase(
  characters: CharacterRecord[],
  homebrew: HomebrewRecord[],
  options: { conflictStrategy: 'copy' | 'overwrite'; db?: UserDataDB },
): Promise<{ importedIds: string[]; homebrewCount: number }> {
  const { conflictStrategy, db = userDb } = options;

  return db.transaction('rw', [db.characters, db.homebrew], async () => {
    const importedIds: string[] = [];
    const seenCharacterIds = new Set<string>();
    const seenHomebrewIds = new Set<string>();
    const now = Date.now();

    for (const character of characters) {
      if (conflictStrategy === 'overwrite') {
        await db.characters.put({
          ...character,
          updatedAt: now,
        });
        importedIds.push(character.id);
        seenCharacterIds.add(character.id);
        continue;
      }

      const existing = await db.characters.get(character.id);
      const hasConflict =
        existing !== undefined || seenCharacterIds.has(character.id);

      let targetId = character.id;
      let targetName = character.name;

      if (hasConflict) {
        do {
          targetId = generateUniqueId('char');
        } while (
          seenCharacterIds.has(targetId) ||
          (await db.characters.get(targetId)) !== undefined
        );
        targetName = withCopySuffix(character.name);
      }

      await db.characters.put({
        ...character,
        id: targetId,
        name: targetName,
        updatedAt: now,
      });
      importedIds.push(targetId);
      seenCharacterIds.add(targetId);
    }

    let homebrewCount = 0;
    for (const record of homebrew) {
      if (conflictStrategy === 'overwrite') {
        await db.homebrew.put({
          ...record,
          updatedAt: now,
        });
        seenHomebrewIds.add(record.id);
        homebrewCount += 1;
        continue;
      }

      const existing = await db.homebrew.get(record.id);
      const hasConflict =
        existing !== undefined || seenHomebrewIds.has(record.id);

      let targetId = record.id;
      let targetName = record.name;

      if (hasConflict) {
        do {
          targetId = generateUniqueId('hb');
        } while (
          seenHomebrewIds.has(targetId) ||
          (await db.homebrew.get(targetId)) !== undefined
        );
        targetName = withCopySuffix(record.name);
      }

      await db.homebrew.put({
        ...record,
        id: targetId,
        name: targetName,
        updatedAt: now,
      });
      seenHomebrewIds.add(targetId);
      homebrewCount += 1;
    }

    return { importedIds, homebrewCount };
  });
}
