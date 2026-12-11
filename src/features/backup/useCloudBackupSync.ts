import * as React from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { userDb } from '@/db/userDb';
import {
  BACKUP_META_SETTINGS_KEY,
  CLOUD_SYNC_HANDLE_SETTINGS_KEY,
  CloudSyncConflictError,
  DEFAULT_BACKUP_METADATA,
  computeDataFingerprint,
  evaluateBackupReminder,
  isFileSystemSyncSupported,
  isSyncFileHandle,
  normalizeBackupMetadata,
  pickSyncFile,
  querySyncHandlePermission,
  readBackupFromLinkedFile,
  requestSyncHandlePermission,
  saveLinkedSyncHandle,
  snoozeBackupReminder,
  unlinkSyncFile,
  updateBackupMetadata,
  writeBackupToLinkedFile,
  type BackupMetadata,
  type BackupReminderEvaluation,
  type ReminderIntervalHours,
  type SyncFileHandle,
  type SyncPermissionState,
} from '@/features/backup/cloudSyncService';
import type { ParseBackupResult } from '@/features/backup/backupService';

export interface SyncActionResult {
  ok: boolean;
  error?: string;
  conflict?: {
    fileName: string;
    rawJson: string;
    newerCount: number;
    missingLocallyCount: number;
  };
}

export interface PullActionResult {
  ok: boolean;
  error?: string;
  pulled?: {
    fileName: string;
    rawJson: string;
    parsed: ParseBackupResult;
  };
}

export interface CloudBackupSyncState {
  supported: boolean;
  meta: BackupMetadata;
  linkedHandle: SyncFileHandle | null;
  permission: SyncPermissionState | null;
  evaluation: BackupReminderEvaluation;
  isSyncing: boolean;
  pendingPull: {
    fileName: string;
    rawJson: string;
    notice: string;
  } | null;
  clearPendingPull: () => void;
  linkAndSyncFile: (mode: 'create' | 'open') => Promise<{
    ok: boolean;
    fileName?: string;
    error?: string;
    pulled?: { fileName: string; rawJson: string; parsed: ParseBackupResult };
  }>;
  reconnectAndSync: () => Promise<SyncActionResult>;
  syncNow: (forceOverwrite?: boolean) => Promise<SyncActionResult>;
  pullFromLinkedFile: () => Promise<PullActionResult>;
  setAutoSyncEnabled: (enabled: boolean) => Promise<void>;
  setReminderInterval: (hours: ReminderIntervalHours) => Promise<void>;
  snoozeReminder: (hours?: number) => Promise<void>;
  unlinkFile: () => Promise<void>;
}

/**
 * Watches `userDb.characters` and `userDb.homebrew` live:
 * 1. Computes reminder status when Auto-Sync is not active.
 * 2. Automatically writes debounced JSON backups to the user's linked cloud/local
 *    sync file (Google Drive, iCloud Drive, OneDrive, Dropbox, or local folder)
 *    whenever characters or homebrew change and write permission is granted.
 * 3. Serializes writes with Web Locks, flushes on visibilitychange, and checks for
 *    newer cloud data on Reconnect before overwriting.
 */
export function useCloudBackupSync(): CloudBackupSyncState {
  const supported = React.useMemo(() => isFileSystemSyncSupported(), []);

  const characters = useLiveQuery(() => userDb.characters.toArray(), [], []);
  const homebrew = useLiveQuery(() => userDb.homebrew.toArray(), [], []);
  const metaRow = useLiveQuery(
    () => userDb.settings.get(BACKUP_META_SETTINGS_KEY),
    [],
  );
  const handleRow = useLiveQuery(
    () => userDb.settings.get(CLOUD_SYNC_HANDLE_SETTINGS_KEY),
    [],
  );

  const meta = React.useMemo<BackupMetadata>(
    () => normalizeBackupMetadata(metaRow?.value ?? DEFAULT_BACKUP_METADATA),
    [metaRow?.value],
  );
  const linkedHandle = React.useMemo<SyncFileHandle | null>(
    () => (isSyncFileHandle(handleRow?.value) ? handleRow.value : null),
    [handleRow?.value],
  );

  const [permission, setPermission] = React.useState<SyncPermissionState | null>(
    null,
  );
  const [isSyncing, setIsSyncing] = React.useState(false);
  const [clockTick, setClockTick] = React.useState(() => Date.now());
  const [pendingPull, setPendingPull] = React.useState<{
    fileName: string;
    rawJson: string;
    notice: string;
  } | null>(null);

  const clearPendingPull = React.useCallback(() => {
    setPendingPull(null);
  }, []);

  // Re-evaluate time-based reminder thresholds periodically (every 15 min)
  React.useEffect(() => {
    const id = window.setInterval(() => setClockTick(Date.now()), 15 * 60_000);
    return () => window.clearInterval(id);
  }, []);

  React.useEffect(() => {
    if (!linkedHandle) {
      setPermission(null);
      return;
    }
    let cancelled = false;
    void querySyncHandlePermission(linkedHandle).then((perm) => {
      if (!cancelled) setPermission(perm);
    });
    return () => {
      cancelled = true;
    };
  }, [linkedHandle]);

  const currentFingerprint = React.useMemo(
    () => computeDataFingerprint(characters, homebrew),
    [characters, homebrew],
  );

  const evaluation = React.useMemo<BackupReminderEvaluation>(
    () =>
      evaluateBackupReminder({
        characterCount: characters.length,
        currentFingerprint,
        meta,
        hasLinkedHandle: linkedHandle !== null,
        handlePermission: permission,
        now: clockTick,
      }),
    [characters.length, clockTick, currentFingerprint, linkedHandle, meta, permission],
  );

  // Automatic debounced background write when Auto-Sync is active & permitted
  const autoSyncTimerRef = React.useRef<number | null>(null);
  const inFlightRef = React.useRef(false);
  const pendingResyncRef = React.useRef(false);
  const latestContextRef = React.useRef({
    autoSyncEnabled: meta.autoSyncEnabled,
    linkedHandle,
    permission,
    characterCount: characters.length,
    hasUnsavedChanges: evaluation.hasUnsavedChanges,
  });
  latestContextRef.current = {
    autoSyncEnabled: meta.autoSyncEnabled,
    linkedHandle,
    permission,
    characterCount: characters.length,
    hasUnsavedChanges: evaluation.hasUnsavedChanges,
  };

  const runBackgroundWrite = React.useCallback((handle: SyncFileHandle) => {
    if (inFlightRef.current) {
      pendingResyncRef.current = true;
      return;
    }
    inFlightRef.current = true;
    pendingResyncRef.current = false;
    setIsSyncing(true);

    void writeBackupToLinkedFile(handle)
      .catch(async (error: unknown) => {
        if (error instanceof CloudSyncConflictError) {
          pendingResyncRef.current = false;
          setPendingPull({
            fileName: error.details.fileName,
            rawJson: error.details.rawJson,
            notice: error.message,
          });
          return;
        }
        const perm = await querySyncHandlePermission(handle);
        setPermission(perm);
        const msg =
          error instanceof Error ? error.message : 'Auto-sync write failed.';
        await updateBackupMetadata({ lastSyncError: msg });
      })
      .finally(() => {
        inFlightRef.current = false;
        setIsSyncing(false);
        const ctx = latestContextRef.current;
        if (
          pendingResyncRef.current &&
          ctx.autoSyncEnabled &&
          ctx.linkedHandle &&
          ctx.permission === 'granted' &&
          ctx.characterCount > 0
        ) {
          pendingResyncRef.current = false;
          runBackgroundWrite(ctx.linkedHandle);
        }
      });
  }, []);

  React.useEffect(() => {
    if (autoSyncTimerRef.current !== null) {
      window.clearTimeout(autoSyncTimerRef.current);
      autoSyncTimerRef.current = null;
    }

    if (
      !meta.autoSyncEnabled ||
      !linkedHandle ||
      permission !== 'granted' ||
      characters.length === 0 ||
      !evaluation.hasUnsavedChanges
    ) {
      return;
    }

    if (inFlightRef.current) {
      pendingResyncRef.current = true;
      return;
    }

    autoSyncTimerRef.current = window.setTimeout(() => {
      autoSyncTimerRef.current = null;
      runBackgroundWrite(linkedHandle);
    }, 1800);

    return () => {
      if (autoSyncTimerRef.current !== null) {
        window.clearTimeout(autoSyncTimerRef.current);
        autoSyncTimerRef.current = null;
      }
    };
  }, [
    characters.length,
    currentFingerprint,
    evaluation.hasUnsavedChanges,
    linkedHandle,
    meta.autoSyncEnabled,
    permission,
    runBackgroundWrite,
  ]);

  // Flush pending debounced sync immediately when user backgrounds the tab
  React.useEffect(() => {
    const handleVisibilityChange = (): void => {
      if (document.visibilityState !== 'hidden') return;
      if (autoSyncTimerRef.current !== null) {
        window.clearTimeout(autoSyncTimerRef.current);
        autoSyncTimerRef.current = null;
        const ctx = latestContextRef.current;
        if (
          ctx.autoSyncEnabled &&
          ctx.linkedHandle &&
          ctx.permission === 'granted' &&
          ctx.characterCount > 0 &&
          ctx.hasUnsavedChanges
        ) {
          runBackgroundWrite(ctx.linkedHandle);
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [runBackgroundWrite]);

  const linkAndSyncFile = React.useCallback(async (mode: 'create' | 'open') => {
    const handle = await pickSyncFile(mode);
    const perm = await requestSyncHandlePermission(handle);
    setPermission(perm);

    if (perm !== 'granted') {
      return {
        ok: false,
        fileName: handle.name,
        error: 'File read/write permission was denied by your browser.',
      };
    }

    await saveLinkedSyncHandle(handle);

    if (mode === 'open') {
      // CRITICAL: Keep autoSyncEnabled OFF until the user reviews and imports/merges
      // the existing cloud file so local data can NEVER overwrite the cloud file first.
      const pulled = await readBackupFromLinkedFile(handle);
      const remoteFingerprint = pulled.parsed.ok
        ? computeDataFingerprint(pulled.parsed.characters, pulled.parsed.homebrew)
        : null;
      await updateBackupMetadata({
        autoSyncEnabled: false,
        syncFileName: handle.name,
        lastKnownCloudFingerprint: remoteFingerprint,
        lastSyncError: null,
      });
      return { ok: true, fileName: handle.name, pulled };
    }

    await updateBackupMetadata({
      autoSyncEnabled: true,
      syncFileName: handle.name,
      lastSyncError: null,
    });

    setIsSyncing(true);
    try {
      await writeBackupToLinkedFile(handle, userDb, { forceOverwrite: true });
      return { ok: true, fileName: handle.name };
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : 'Failed to write sync file.';
      await updateBackupMetadata({ lastSyncError: msg });
      return { ok: false, fileName: handle.name, error: msg };
    } finally {
      setIsSyncing(false);
    }
  }, []);

  const reconnectAndSync = React.useCallback(async (): Promise<SyncActionResult> => {
    if (!linkedHandle) {
      return { ok: false, error: 'No linked sync file found.' };
    }
    const perm = await requestSyncHandlePermission(linkedHandle);
    setPermission(perm);
    if (perm !== 'granted') {
      return { ok: false, error: 'Write permission was not granted.' };
    }

    setIsSyncing(true);
    try {
      await writeBackupToLinkedFile(linkedHandle);
      setPendingPull(null);
      return { ok: true };
    } catch (error) {
      if (error instanceof CloudSyncConflictError) {
        setPendingPull({
          fileName: error.details.fileName,
          rawJson: error.details.rawJson,
          notice: error.message,
        });
        return {
          ok: false,
          error: error.message,
          conflict: {
            fileName: error.details.fileName,
            rawJson: error.details.rawJson,
            newerCount: error.details.newerCount,
            missingLocallyCount: error.details.missingLocallyCount,
          },
        };
      }
      const msg =
        error instanceof Error ? error.message : 'Failed to sync linked file.';
      await updateBackupMetadata({ lastSyncError: msg });
      return { ok: false, error: msg };
    } finally {
      setIsSyncing(false);
    }
  }, [linkedHandle]);

  const syncNow = React.useCallback(
    async (forceOverwrite = false): Promise<SyncActionResult> => {
      if (!linkedHandle) {
        return { ok: false, error: 'No linked sync file found.' };
      }
      let perm = await querySyncHandlePermission(linkedHandle);
      if (perm !== 'granted') {
        perm = await requestSyncHandlePermission(linkedHandle);
      }
      setPermission(perm);
      if (perm !== 'granted') {
        return { ok: false, error: 'Write permission was not granted.' };
      }

      setIsSyncing(true);
      try {
        await writeBackupToLinkedFile(linkedHandle, userDb, { forceOverwrite });
        setPendingPull(null);
        return { ok: true };
      } catch (error) {
        if (error instanceof CloudSyncConflictError) {
          setPendingPull({
            fileName: error.details.fileName,
            rawJson: error.details.rawJson,
            notice: error.message,
          });
          return {
            ok: false,
            error: error.message,
            conflict: {
              fileName: error.details.fileName,
              rawJson: error.details.rawJson,
              newerCount: error.details.newerCount,
              missingLocallyCount: error.details.missingLocallyCount,
            },
          };
        }
        const msg =
          error instanceof Error ? error.message : 'Failed to write sync file.';
        await updateBackupMetadata({ lastSyncError: msg });
        return { ok: false, error: msg };
      } finally {
        setIsSyncing(false);
      }
    },
    [linkedHandle],
  );

  const pullFromLinkedFile = React.useCallback(async (): Promise<PullActionResult> => {
    if (!linkedHandle) {
      return { ok: false, error: 'No linked sync file found.' };
    }
    try {
      let perm = await querySyncHandlePermission(linkedHandle);
      if (perm !== 'granted') {
        perm = await requestSyncHandlePermission(linkedHandle);
      }
      setPermission(perm);
      if (perm !== 'granted') {
        return { ok: false, error: 'Read permission was not granted.' };
      }

      // Pause auto-sync while reviewing the pulled file so local edits don't overwrite it before import
      const pulled = await readBackupFromLinkedFile(linkedHandle);
      const remoteFingerprint = pulled.parsed.ok
        ? computeDataFingerprint(pulled.parsed.characters, pulled.parsed.homebrew)
        : null;
      await updateBackupMetadata({
        ...(meta.autoSyncEnabled ? { autoSyncEnabled: false } : {}),
        ...(remoteFingerprint !== null
          ? { lastKnownCloudFingerprint: remoteFingerprint }
          : {}),
      });
      return { ok: true, pulled };
    } catch (error) {
      const msg =
        error instanceof Error
          ? error.message
          : 'Failed to read linked file (it may have been moved or deleted).';
      await updateBackupMetadata({ lastSyncError: msg });
      return { ok: false, error: msg };
    }
  }, [linkedHandle, meta.autoSyncEnabled]);

  const setAutoSyncEnabled = React.useCallback(
    async (enabled: boolean) => {
      await updateBackupMetadata({ autoSyncEnabled: enabled });
    },
    [],
  );

  const setReminderInterval = React.useCallback(
    async (hours: ReminderIntervalHours) => {
      await updateBackupMetadata({
        reminderIntervalHours: hours,
        reminderSnoozedUntil: null,
      });
    },
    [],
  );

  const snoozeReminder = React.useCallback(async (hours = 24) => {
    await snoozeBackupReminder(hours);
  }, []);

  const unlinkFile = React.useCallback(async () => {
    await unlinkSyncFile();
    setPermission(null);
    setPendingPull(null);
  }, []);

  return React.useMemo(
    () => ({
      supported,
      meta,
      linkedHandle,
      permission,
      evaluation,
      isSyncing,
      pendingPull,
      clearPendingPull,
      linkAndSyncFile,
      reconnectAndSync,
      syncNow,
      pullFromLinkedFile,
      setAutoSyncEnabled,
      setReminderInterval,
      snoozeReminder,
      unlinkFile,
    }),
    [
      clearPendingPull,
      evaluation,
      isSyncing,
      linkAndSyncFile,
      linkedHandle,
      meta,
      pendingPull,
      permission,
      pullFromLinkedFile,
      reconnectAndSync,
      setAutoSyncEnabled,
      setReminderInterval,
      snoozeReminder,
      supported,
      syncNow,
      unlinkFile,
    ],
  );
}
