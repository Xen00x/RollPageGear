import type { CharacterRecord, HomebrewRecord } from '@/db/schemas';
import { userDb, type UserDataDB } from '@/db/userDb';
import {
  buildBackupBundle,
  parseBackupJson,
  serializeBackupBundle,
  type ParseBackupResult,
} from '@/features/backup/backupService';

export const BACKUP_META_SETTINGS_KEY = 'backup_meta';
export const CLOUD_SYNC_HANDLE_SETTINGS_KEY = 'cloud_sync_file_handle';

export type SyncPermissionState = 'granted' | 'prompt' | 'denied';

export interface SyncWritableStream {
  write: (data: string) => Promise<void>;
  close: () => Promise<void>;
  abort?: () => Promise<void>;
}

/**
 * Minimal strictly-typed subset of the standard File System Access API
 * FileSystemFileHandle needed for BYO Cloud folder sync (Google Drive,
 * iCloud Drive, OneDrive, Dropbox, Syncthing, or local folders).
 */
export interface SyncFileHandle {
  readonly kind: 'file';
  readonly name: string;
  getFile: () => Promise<File>;
  createWritable: () => Promise<SyncWritableStream>;
  queryPermission?: (descriptor?: {
    mode?: 'read' | 'readwrite';
  }) => Promise<SyncPermissionState>;
  requestPermission?: (descriptor?: {
    mode?: 'read' | 'readwrite';
  }) => Promise<SyncPermissionState>;
}

interface PickerWindow {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{
      description?: string;
      accept: Record<string, string[]>;
    }>;
  }) => Promise<SyncFileHandle>;
  showOpenFilePicker?: (options?: {
    multiple?: boolean;
    types?: Array<{
      description?: string;
      accept: Record<string, string[]>;
    }>;
  }) => Promise<SyncFileHandle[]>;
}

export type ReminderIntervalHours = 0 | 6 | 24 | 72 | 168;

export interface BackupMetadata {
  lastBackupAt: number | null;
  lastBackupFingerprint: string | null;
  /** Fingerprint of the linked sync file as last read or written by this browser. */
  lastKnownCloudFingerprint: string | null;
  reminderSnoozedUntil: number | null;
  /** 0 = reminders disabled. Default 24h (daily) when auto-sync is not active. */
  reminderIntervalHours: ReminderIntervalHours;
  autoSyncEnabled: boolean;
  syncFileName: string | null;
  lastSyncAt: number | null;
  lastSyncError: string | null;
}

export const DEFAULT_BACKUP_METADATA: BackupMetadata = {
  lastBackupAt: null,
  lastBackupFingerprint: null,
  lastKnownCloudFingerprint: null,
  reminderSnoozedUntil: null,
  reminderIntervalHours: 24,
  autoSyncEnabled: false,
  syncFileName: null,
  lastSyncAt: null,
  lastSyncError: null,
};

export type BackupReminderStatus =
  | 'empty'
  | 'auto-synced'
  | 'needs-reconnect'
  | 'backed-up'
  | 'unsaved-changes'
  | 'never-backed-up';

export interface BackupReminderEvaluation {
  status: BackupReminderStatus;
  hasUnsavedChanges: boolean;
  shouldShowBanner: boolean;
  shouldShowHeaderDot: 'none' | 'emerald' | 'amber';
  hoursSinceLastBackup: number | null;
}

const VALID_INTERVALS = new Set<number>([0, 6, 24, 72, 168]);

export function normalizeBackupMetadata(raw: unknown): BackupMetadata {
  if (typeof raw !== 'object' || raw === null) {
    return { ...DEFAULT_BACKUP_METADATA };
  }
  const obj = raw as Record<string, unknown>;
  const rawInterval = obj.reminderIntervalHours;
  const reminderIntervalHours: ReminderIntervalHours =
    typeof rawInterval === 'number' && VALID_INTERVALS.has(rawInterval)
      ? (rawInterval as ReminderIntervalHours)
      : DEFAULT_BACKUP_METADATA.reminderIntervalHours;

  return {
    lastBackupAt:
      typeof obj.lastBackupAt === 'number' && Number.isFinite(obj.lastBackupAt)
        ? obj.lastBackupAt
        : null,
    lastBackupFingerprint:
      typeof obj.lastBackupFingerprint === 'string'
        ? obj.lastBackupFingerprint
        : null,
    lastKnownCloudFingerprint:
      typeof obj.lastKnownCloudFingerprint === 'string'
        ? obj.lastKnownCloudFingerprint
        : null,
    reminderSnoozedUntil:
      typeof obj.reminderSnoozedUntil === 'number' &&
      Number.isFinite(obj.reminderSnoozedUntil)
        ? obj.reminderSnoozedUntil
        : null,
    reminderIntervalHours,
    autoSyncEnabled: obj.autoSyncEnabled === true,
    syncFileName:
      typeof obj.syncFileName === 'string' && obj.syncFileName.trim().length > 0
        ? obj.syncFileName
        : null,
    lastSyncAt:
      typeof obj.lastSyncAt === 'number' && Number.isFinite(obj.lastSyncAt)
        ? obj.lastSyncAt
        : null,
    lastSyncError:
      typeof obj.lastSyncError === 'string' ? obj.lastSyncError : null,
  };
}

export function isSyncFileHandle(value: unknown): value is SyncFileHandle {
  if (typeof value !== 'object' || value === null) return false;
  const obj = value as Record<string, unknown>;
  return (
    obj.kind === 'file' &&
    typeof obj.name === 'string' &&
    typeof obj.getFile === 'function' &&
    typeof obj.createWritable === 'function'
  );
}

/**
 * Checks whether the current browser supports the File System Access API
 * for persistent background writing to a user-chosen local/cloud folder file.
 */
export function isFileSystemSyncSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as PickerWindow;
  return (
    typeof w.showSaveFilePicker === 'function' &&
    typeof w.showOpenFilePicker === 'function'
  );
}

/**
 * Detects non-PWA iOS Safari tabs (subject to WebKit 7-day script-writable storage eviction).
 */
export function isIosNonStandaloneBrowser(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }
  const ua = navigator.userAgent;
  const isIos =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!isIos) return false;

  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true;
  return !isStandalone;
}

/**
 * Produces a lightweight deterministic fingerprint of all player characters and
 * homebrew records so we know accurately whether changes occurred since the last backup.
 */
export function computeDataFingerprint(
  characters: readonly CharacterRecord[],
  homebrew: readonly HomebrewRecord[],
): string {
  const charTokens = characters
    .map((c) => `${c.id}:${c.revision}:${c.updatedAt}`)
    .sort()
    .join(',');
  const hbTokens = homebrew
    .map((h) => `${h.id}:${h.updatedAt}`)
    .sort()
    .join(',');
  return `c(${characters.length})[${charTokens}]|h(${homebrew.length})[${hbTokens}]`;
}

export function evaluateBackupReminder(params: {
  characterCount: number;
  currentFingerprint: string;
  meta: BackupMetadata;
  hasLinkedHandle: boolean;
  handlePermission: SyncPermissionState | null;
  now?: number;
}): BackupReminderEvaluation {
  const {
    characterCount,
    currentFingerprint,
    meta,
    hasLinkedHandle,
    handlePermission,
    now = Date.now(),
  } = params;

  if (characterCount === 0) {
    return {
      status: 'empty',
      hasUnsavedChanges: false,
      shouldShowBanner: false,
      shouldShowHeaderDot: 'none',
      hoursSinceLastBackup: null,
    };
  }

  const hasUnsavedChanges =
    meta.lastBackupFingerprint === null ||
    meta.lastBackupFingerprint !== currentFingerprint;

  const hoursSinceLastBackup =
    meta.lastBackupAt !== null
      ? Math.max(0, (now - meta.lastBackupAt) / (1000 * 60 * 60))
      : null;

  const isSnoozed =
    meta.reminderSnoozedUntil !== null && now < meta.reminderSnoozedUntil;

  // Case 1: Auto-Sync is configured with a linked file handle
  if (meta.autoSyncEnabled && hasLinkedHandle) {
    if (handlePermission === 'granted') {
      return {
        status: 'auto-synced',
        hasUnsavedChanges,
        shouldShowBanner: false,
        shouldShowHeaderDot: 'emerald',
        hoursSinceLastBackup,
      };
    }
    return {
      status: 'needs-reconnect',
      hasUnsavedChanges,
      shouldShowBanner: !isSnoozed,
      shouldShowHeaderDot: 'amber',
      hoursSinceLastBackup,
    };
  }

  // Case 2: Manual backup mode (no active Auto-Sync)
  if (meta.lastBackupAt === null) {
    const remindersEnabled = meta.reminderIntervalHours > 0;
    return {
      status: 'never-backed-up',
      hasUnsavedChanges: true,
      shouldShowBanner: remindersEnabled && !isSnoozed,
      shouldShowHeaderDot: remindersEnabled ? 'amber' : 'none',
      hoursSinceLastBackup: null,
    };
  }

  if (!hasUnsavedChanges) {
    return {
      status: 'backed-up',
      hasUnsavedChanges: false,
      shouldShowBanner: false,
      shouldShowHeaderDot: 'none',
      hoursSinceLastBackup,
    };
  }

  const overdue =
    meta.reminderIntervalHours > 0 &&
    hoursSinceLastBackup !== null &&
    hoursSinceLastBackup >= meta.reminderIntervalHours;

  return {
    status: 'unsaved-changes',
    hasUnsavedChanges: true,
    shouldShowBanner: overdue && !isSnoozed,
    shouldShowHeaderDot: overdue ? 'amber' : 'none',
    hoursSinceLastBackup,
  };
}

export async function loadBackupMetadata(
  db: UserDataDB = userDb,
): Promise<BackupMetadata> {
  const row = await db.settings.get(BACKUP_META_SETTINGS_KEY);
  return normalizeBackupMetadata(row?.value);
}

export async function updateBackupMetadata(
  patch: Partial<BackupMetadata>,
  db: UserDataDB = userDb,
): Promise<BackupMetadata> {
  return db.transaction('rw', db.settings, async () => {
    const current = await loadBackupMetadata(db);
    const next: BackupMetadata = normalizeBackupMetadata({ ...current, ...patch });
    await db.settings.put({ key: BACKUP_META_SETTINGS_KEY, value: next });
    return next;
  });
}

/**
 * Serializes file sync writes across tabs and concurrent triggers via Web Locks API
 * when available, falling back to an in-process promise queue.
 */
let fallbackSyncChain: Promise<unknown> = Promise.resolve();

export async function withCloudSyncLock<T>(task: () => Promise<T>): Promise<T> {
  const nav =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & {
          locks?: {
            request: <R>(name: string, cb: () => Promise<R>) => Promise<R>;
          };
        })
      : undefined;

  if (nav?.locks && typeof nav.locks.request === 'function') {
    return nav.locks.request('rpg-cloud-sync', task);
  }

  const next = fallbackSyncChain.then(task, task);
  fallbackSyncChain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export interface CloudSyncConflictDetails {
  fileName: string;
  rawJson: string;
  newerCount: number;
  missingLocallyCount: number;
  homebrewDiffCount: number;
  reason: 'external-edit' | 'cloud-ahead' | 'unparseable-remote';
}

export class CloudSyncConflictError extends Error {
  readonly details: CloudSyncConflictDetails;

  constructor(message: string, details: CloudSyncConflictDetails) {
    super(message);
    this.name = 'CloudSyncConflictError';
    this.details = details;
  }
}

/**
 * Checks whether a linked cloud backup file contains characters or homebrew entries
 * that are missing locally or have a higher revision / newer updatedAt than the local copy.
 * Used before overwriting a cloud file on Reconnect or Auto-Sync to prevent data loss.
 */
export function detectCloudAheadOfLocal(
  remoteCharacters: readonly CharacterRecord[],
  localCharacters: readonly CharacterRecord[],
  remoteHomebrew: readonly HomebrewRecord[] = [],
  localHomebrew: readonly HomebrewRecord[] = [],
): {
  isAhead: boolean;
  newerCount: number;
  missingLocallyCount: number;
  homebrewDiffCount: number;
} {
  const localById = new Map(localCharacters.map((c) => [c.id, c]));
  let newerCount = 0;
  let missingLocallyCount = 0;

  for (const remote of remoteCharacters) {
    const local = localById.get(remote.id);
    if (!local) {
      missingLocallyCount += 1;
    } else if (
      remote.revision > local.revision ||
      remote.updatedAt > local.updatedAt
    ) {
      newerCount += 1;
    }
  }

  const localHbById = new Map(localHomebrew.map((h) => [h.id, h]));
  let homebrewDiffCount = 0;
  for (const remoteHb of remoteHomebrew) {
    const localHb = localHbById.get(remoteHb.id);
    if (!localHb || remoteHb.updatedAt > localHb.updatedAt) {
      homebrewDiffCount += 1;
    }
  }

  return {
    isAhead: newerCount > 0 || missingLocallyCount > 0 || homebrewDiffCount > 0,
    newerCount,
    missingLocallyCount,
    homebrewDiffCount,
  };
}

export async function loadLinkedSyncHandle(
  db: UserDataDB = userDb,
): Promise<SyncFileHandle | null> {
  const row = await db.settings.get(CLOUD_SYNC_HANDLE_SETTINGS_KEY);
  return isSyncFileHandle(row?.value) ? row.value : null;
}

export async function saveLinkedSyncHandle(
  handle: SyncFileHandle,
  db: UserDataDB = userDb,
): Promise<void> {
  await db.settings.put({ key: CLOUD_SYNC_HANDLE_SETTINGS_KEY, value: handle });
}

export async function querySyncHandlePermission(
  handle: SyncFileHandle,
): Promise<SyncPermissionState> {
  if (typeof handle.queryPermission !== 'function') {
    return 'granted';
  }
  try {
    return await handle.queryPermission({ mode: 'readwrite' });
  } catch {
    return 'prompt';
  }
}

export async function requestSyncHandlePermission(
  handle: SyncFileHandle,
): Promise<SyncPermissionState> {
  if (typeof handle.requestPermission !== 'function') {
    return 'granted';
  }
  try {
    return await handle.requestPermission({ mode: 'readwrite' });
  } catch {
    return 'denied';
  }
}

export async function pickSyncFile(
  mode: 'create' | 'open',
): Promise<SyncFileHandle> {
  if (!isFileSystemSyncSupported()) {
    throw new Error('File System Access API is not supported in this browser.');
  }
  const w = window as unknown as PickerWindow;
  const types = [
    {
      description: 'RollPageGear Backup JSON',
      accept: { 'application/json': ['.json'] },
    },
  ];

  if (mode === 'create') {
    if (!w.showSaveFilePicker) {
      throw new Error('Save file picker unavailable.');
    }
    return w.showSaveFilePicker({
      suggestedName: 'rollpagegear-sync.json',
      types,
    });
  }

  if (!w.showOpenFilePicker) {
    throw new Error('Open file picker unavailable.');
  }
  const handles = await w.showOpenFilePicker({ multiple: false, types });
  const handle = handles[0];
  if (!handle) {
    throw new Error('No file selected.');
  }
  return handle;
}

const MAX_SYNC_FILE_BYTES = 50 * 1024 * 1024;

function isNotFoundError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    error.name === 'NotFoundError'
  );
}

export async function writeBackupToLinkedFile(
  handle: SyncFileHandle,
  db: UserDataDB = userDb,
  options?: { forceOverwrite?: boolean },
): Promise<{ characterCount: number; syncedAt: number; fingerprint: string }> {
  return withCloudSyncLock(async () => {
    const [characters, homebrew, meta] = await Promise.all([
      db.characters.toArray(),
      db.homebrew.toArray(),
      loadBackupMetadata(db),
    ]);

    if (!options?.forceOverwrite) {
      let existingFile: { fileName: string; rawJson: string; parsed: ParseBackupResult } | null =
        null;
      try {
        existingFile = await readBackupFromLinkedFile(handle);
      } catch (readError: unknown) {
        if (!isNotFoundError(readError)) {
          const detail =
            readError instanceof Error ? readError.message : 'file could not be read';
          const message = `Could not inspect linked file "${handle.name}" before writing (${detail}). Auto-Sync was paused so your file is not overwritten blindly.`;
          await updateBackupMetadata(
            { autoSyncEnabled: false, lastSyncError: message },
            db,
          );
          throw new Error(message, { cause: readError });
        }
        // Brand-new file (NotFoundError) — safe to initialize
      }

      if (existingFile && existingFile.rawJson.trim().length > 0) {
        if (!existingFile.parsed.ok) {
          const message = `Linked file "${existingFile.fileName}" was modified outside RollPageGear and could not be parsed safely. Auto-Sync was paused so your file is not overwritten.`;
          await updateBackupMetadata(
            { autoSyncEnabled: false, lastSyncError: message },
            db,
          );
          throw new CloudSyncConflictError(message, {
            fileName: existingFile.fileName,
            rawJson: existingFile.rawJson,
            newerCount: 0,
            missingLocallyCount: 0,
            homebrewDiffCount: 0,
            reason: 'unparseable-remote',
          });
        }

        const remoteFingerprint = computeDataFingerprint(
          existingFile.parsed.characters,
          existingFile.parsed.homebrew,
        );
        const diff = detectCloudAheadOfLocal(
          existingFile.parsed.characters,
          characters,
          existingFile.parsed.homebrew,
          homebrew,
        );
        const changedExternally =
          meta.lastKnownCloudFingerprint !== null &&
          remoteFingerprint !== meta.lastKnownCloudFingerprint;
        const unknownFileHasChanges =
          meta.lastKnownCloudFingerprint === null && diff.isAhead;

        if (changedExternally || unknownFileHasChanges) {
          const parts: string[] = [];
          if (diff.newerCount > 0) parts.push(`${diff.newerCount} newer character(s)`);
          if (diff.missingLocallyCount > 0) {
            parts.push(`${diff.missingLocallyCount} additional character(s)`);
          }
          if (diff.homebrewDiffCount > 0) {
            parts.push(`${diff.homebrewDiffCount} homebrew entry/entries`);
          }
          const detail =
            parts.length > 0
              ? `has ${parts.join(' and ')} from another device or external edit`
              : 'was modified outside this browser session';
          const message = `Linked file "${existingFile.fileName}" ${detail}. Auto-Sync was paused — review and import below first, or click Overwrite Cloud File to replace it with local data.`;

          await updateBackupMetadata(
            { autoSyncEnabled: false, lastSyncError: message },
            db,
          );
          throw new CloudSyncConflictError(message, {
            fileName: existingFile.fileName,
            rawJson: existingFile.rawJson,
            newerCount: diff.newerCount,
            missingLocallyCount: diff.missingLocallyCount,
            homebrewDiffCount: diff.homebrewDiffCount,
            reason: changedExternally ? 'external-edit' : 'cloud-ahead',
          });
        }
      }
    }

    const bundle = buildBackupBundle(characters, homebrew);
    const json = serializeBackupBundle(bundle);
    const fingerprint = computeDataFingerprint(characters, homebrew);

    const writable = await handle.createWritable();
    try {
      await writable.write(json);
      await writable.close();
    } catch (error) {
      await writable.abort?.().catch(() => undefined);
      throw error;
    }

    const syncedAt = Date.now();
    await updateBackupMetadata(
      {
        lastBackupAt: syncedAt,
        lastBackupFingerprint: fingerprint,
        lastKnownCloudFingerprint: fingerprint,
        lastSyncAt: syncedAt,
        lastSyncError: null,
        reminderSnoozedUntil: null,
        syncFileName: handle.name,
      },
      db,
    );

    return {
      characterCount: characters.length,
      syncedAt,
      fingerprint,
    };
  });
}

async function readFileAsText(file: File): Promise<string> {
  if (typeof file.text === 'function') {
    return file.text();
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read file.'));
    reader.readAsText(file);
  });
}

export async function readBackupFromLinkedFile(
  handle: SyncFileHandle,
): Promise<{ fileName: string; rawJson: string; parsed: ParseBackupResult }> {
  const file = await handle.getFile();
  if (file.size > MAX_SYNC_FILE_BYTES) {
    throw new Error(
      `Linked backup file "${file.name || handle.name}" exceeds the 50 MB safety limit.`,
    );
  }
  const rawJson = await readFileAsText(file);
  const parsed = parseBackupJson(rawJson);
  return {
    fileName: file.name || handle.name,
    rawJson,
    parsed,
  };
}

export async function unlinkSyncFile(
  db: UserDataDB = userDb,
): Promise<BackupMetadata> {
  await db.settings.delete(CLOUD_SYNC_HANDLE_SETTINGS_KEY);
  return updateBackupMetadata(
    {
      autoSyncEnabled: false,
      syncFileName: null,
      lastKnownCloudFingerprint: null,
      lastSyncError: null,
    },
    db,
  );
}

/**
 * Records a completed manual full backup so reminder indicators clear immediately.
 */
export async function recordManualBackup(
  db: UserDataDB = userDb,
): Promise<BackupMetadata> {
  const [characters, homebrew] = await Promise.all([
    db.characters.toArray(),
    db.homebrew.toArray(),
  ]);
  const fingerprint = computeDataFingerprint(characters, homebrew);
  return updateBackupMetadata(
    {
      lastBackupAt: Date.now(),
      lastBackupFingerprint: fingerprint,
      reminderSnoozedUntil: null,
    },
    db,
  );
}

export async function snoozeBackupReminder(
  hours = 24,
  db: UserDataDB = userDb,
): Promise<BackupMetadata> {
  return updateBackupMetadata(
    {
      reminderSnoozedUntil: Date.now() + hours * 60 * 60 * 1000,
    },
    db,
  );
}

export function formatRelativeTime(timestamp: number | null): string {
  if (timestamp === null) return 'Never';
  const diffMs = Math.max(0, Date.now() - timestamp);
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}
