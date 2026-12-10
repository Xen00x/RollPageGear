import * as React from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { userDb } from '@/db/userDb';
import {
  BACKUP_META_SETTINGS_KEY,
  CLOUD_SYNC_HANDLE_SETTINGS_KEY,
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

export interface CloudBackupSyncState {
  supported: boolean;
  meta: BackupMetadata;
  linkedHandle: SyncFileHandle | null;
  permission: SyncPermissionState | null;
  evaluation: BackupReminderEvaluation;
  isSyncing: boolean;
  linkAndSyncFile: (mode: 'create' | 'open') => Promise<{
    fileName: string;
    pulled?: { fileName: string; rawJson: string; parsed: ParseBackupResult };
  }>;
  reconnectAndSync: () => Promise<boolean>;
  syncNow: () => Promise<boolean>;
  pullFromLinkedFile: () => Promise<{
    fileName: string;
    rawJson: string;
    parsed: ParseBackupResult;
  } | null>;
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
      !evaluation.hasUnsavedChanges ||
      inFlightRef.current
    ) {
      return;
    }

    autoSyncTimerRef.current = window.setTimeout(() => {
      autoSyncTimerRef.current = null;
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      setIsSyncing(true);
      void writeBackupToLinkedFile(linkedHandle)
        .catch(async (error: unknown) => {
          const perm = await querySyncHandlePermission(linkedHandle);
          setPermission(perm);
          const msg =
            error instanceof Error ? error.message : 'Auto-sync write failed.';
          await updateBackupMetadata({ lastSyncError: msg });
        })
        .finally(() => {
          inFlightRef.current = false;
          setIsSyncing(false);
        });
    }, 1800);

    return () => {
      if (autoSyncTimerRef.current !== null) {
        window.clearTimeout(autoSyncTimerRef.current);
        autoSyncTimerRef.current = null;
      }
    };
  }, [
    characters.length,
    evaluation.hasUnsavedChanges,
    linkedHandle,
    meta.autoSyncEnabled,
    permission,
  ]);

  const linkAndSyncFile = React.useCallback(
    async (mode: 'create' | 'open') => {
      const handle = await pickSyncFile(mode);
      const perm = await requestSyncHandlePermission(handle);
      setPermission(perm);
      await saveLinkedSyncHandle(handle);

      if (mode === 'open') {
        await updateBackupMetadata({
          autoSyncEnabled: perm === 'granted',
          syncFileName: handle.name,
          lastSyncError: null,
        });
        const pulled = await readBackupFromLinkedFile(handle);
        return { fileName: handle.name, pulled };
      }

      await updateBackupMetadata({
        autoSyncEnabled: perm === 'granted',
        syncFileName: handle.name,
        lastSyncError: null,
      });

      if (perm === 'granted') {
        setIsSyncing(true);
        try {
          await writeBackupToLinkedFile(handle);
        } finally {
          setIsSyncing(false);
        }
      }
      return { fileName: handle.name };
    },
    [],
  );

  const reconnectAndSync = React.useCallback(async (): Promise<boolean> => {
    if (!linkedHandle) return false;
    const perm = await requestSyncHandlePermission(linkedHandle);
    setPermission(perm);
    if (perm !== 'granted') return false;

    setIsSyncing(true);
    try {
      await writeBackupToLinkedFile(linkedHandle);
      return true;
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : 'Failed to sync linked file.';
      await updateBackupMetadata({ lastSyncError: msg });
      return false;
    } finally {
      setIsSyncing(false);
    }
  }, [linkedHandle]);

  const syncNow = React.useCallback(async (): Promise<boolean> => {
    if (!linkedHandle) return false;
    let perm = await querySyncHandlePermission(linkedHandle);
    if (perm !== 'granted') {
      perm = await requestSyncHandlePermission(linkedHandle);
    }
    setPermission(perm);
    if (perm !== 'granted') return false;

    setIsSyncing(true);
    try {
      await writeBackupToLinkedFile(linkedHandle);
      return true;
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : 'Failed to write sync file.';
      await updateBackupMetadata({ lastSyncError: msg });
      return false;
    } finally {
      setIsSyncing(false);
    }
  }, [linkedHandle]);

  const pullFromLinkedFile = React.useCallback(async () => {
    if (!linkedHandle) return null;
    let perm = await querySyncHandlePermission(linkedHandle);
    if (perm !== 'granted') {
      perm = await requestSyncHandlePermission(linkedHandle);
    }
    setPermission(perm);
    if (perm !== 'granted') return null;

    return readBackupFromLinkedFile(linkedHandle);
  }, [linkedHandle]);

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
  }, []);

  return {
    supported,
    meta,
    linkedHandle,
    permission,
    evaluation,
    isSyncing,
    linkAndSyncFile,
    reconnectAndSync,
    syncNow,
    pullFromLinkedFile,
    setAutoSyncEnabled,
    setReminderInterval,
    snoozeReminder,
    unlinkFile,
  };
}
