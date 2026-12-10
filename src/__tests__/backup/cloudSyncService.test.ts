import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFighter2024Preset } from '@/__tests__/fixtures/demoCharacters';
import { createUserDataDb } from '@/db/userDb';
import {
  DEFAULT_BACKUP_METADATA,
  computeDataFingerprint,
  detectCloudAheadOfLocal,
  evaluateBackupReminder,
  loadBackupMetadata,
  readBackupFromLinkedFile,
  recordManualBackup,
  snoozeBackupReminder,
  unlinkSyncFile,
  writeBackupToLinkedFile,
  type SyncFileHandle,
} from '@/features/backup/cloudSyncService';

function createMockSyncHandle(initialContent = ''): {
  handle: SyncFileHandle;
  getWritten: () => string;
} {
  let content = initialContent;
  const handle: SyncFileHandle = {
    kind: 'file',
    name: 'rollpagegear-sync.json',
    getFile: async () => new File([content], 'rollpagegear-sync.json', { type: 'application/json' }),
    createWritable: async () => {
      let buffer = '';
      return {
        write: async (data: string) => {
          buffer += data;
        },
        close: async () => {
          content = buffer;
        },
      };
    },
    queryPermission: vi.fn(async () => 'granted' as const),
    requestPermission: vi.fn(async () => 'granted' as const),
  };
  return { handle, getWritten: () => content };
}

describe('cloudSyncService', () => {
  const createdDbs: Array<{ delete: () => Promise<void> }> = [];

  afterEach(async () => {
    for (const db of createdDbs.splice(0)) {
      await db.delete();
    }
  });

  it('changes data fingerprint when character revision or updatedAt changes', () => {
    const hero = createFighter2024Preset();
    const fp1 = computeDataFingerprint([hero], []);
    const fp2 = computeDataFingerprint(
      [{ ...hero, revision: hero.revision + 1, updatedAt: hero.updatedAt + 1000 }],
      [],
    );
    expect(fp1).not.toBe(fp2);
  });

  it('evaluates reminder states accurately for manual vs Auto-Sync modes', () => {
    const now = 1_800_000_000_000;
    const hour = 60 * 60 * 1000;

    // 1. Empty roster -> never nag
    expect(
      evaluateBackupReminder({
        characterCount: 0,
        currentFingerprint: 'c(0)[]|h(0)[]',
        meta: DEFAULT_BACKUP_METADATA,
        hasLinkedHandle: false,
        handlePermission: null,
        now,
      }),
    ).toMatchObject({
      status: 'empty',
      shouldShowBanner: false,
      shouldShowHeaderDot: 'none',
    });

    // 2. Manual mode, never backed up -> remind immediately
    expect(
      evaluateBackupReminder({
        characterCount: 1,
        currentFingerprint: 'fp-1',
        meta: DEFAULT_BACKUP_METADATA,
        hasLinkedHandle: false,
        handlePermission: null,
        now,
      }),
    ).toMatchObject({
      status: 'never-backed-up',
      shouldShowBanner: true,
      shouldShowHeaderDot: 'amber',
    });

    // 3. Manual mode, freshly backed up with no changes -> quiet
    expect(
      evaluateBackupReminder({
        characterCount: 1,
        currentFingerprint: 'fp-1',
        meta: {
          ...DEFAULT_BACKUP_METADATA,
          lastBackupAt: now - 2 * hour,
          lastBackupFingerprint: 'fp-1',
        },
        hasLinkedHandle: false,
        handlePermission: null,
        now,
      }),
    ).toMatchObject({
      status: 'backed-up',
      shouldShowBanner: false,
      shouldShowHeaderDot: 'none',
    });

    // 4. Manual mode, unsaved changes after 24h default interval -> remind
    expect(
      evaluateBackupReminder({
        characterCount: 1,
        currentFingerprint: 'fp-2',
        meta: {
          ...DEFAULT_BACKUP_METADATA,
          lastBackupAt: now - 25 * hour,
          lastBackupFingerprint: 'fp-1',
          reminderIntervalHours: 24,
        },
        hasLinkedHandle: false,
        handlePermission: null,
        now,
      }),
    ).toMatchObject({
      status: 'unsaved-changes',
      shouldShowBanner: true,
      shouldShowHeaderDot: 'amber',
    });

    // 5. Snoozed reminder hides banner while keeping dot indicator
    expect(
      evaluateBackupReminder({
        characterCount: 1,
        currentFingerprint: 'fp-2',
        meta: {
          ...DEFAULT_BACKUP_METADATA,
          lastBackupAt: now - 25 * hour,
          lastBackupFingerprint: 'fp-1',
          reminderSnoozedUntil: now + 12 * hour,
        },
        hasLinkedHandle: false,
        handlePermission: null,
        now,
      }),
    ).toMatchObject({
      status: 'unsaved-changes',
      shouldShowBanner: false,
      shouldShowHeaderDot: 'amber',
    });

    // 6. Active Auto-Sync with granted permission -> emerald dot, no banner
    expect(
      evaluateBackupReminder({
        characterCount: 1,
        currentFingerprint: 'fp-2',
        meta: {
          ...DEFAULT_BACKUP_METADATA,
          autoSyncEnabled: true,
          syncFileName: 'rollpagegear-sync.json',
        },
        hasLinkedHandle: true,
        handlePermission: 'granted',
        now,
      }),
    ).toMatchObject({
      status: 'auto-synced',
      shouldShowBanner: false,
      shouldShowHeaderDot: 'emerald',
    });

    // 7. Auto-Sync after restart needing permission -> reconnect banner
    expect(
      evaluateBackupReminder({
        characterCount: 1,
        currentFingerprint: 'fp-2',
        meta: {
          ...DEFAULT_BACKUP_METADATA,
          autoSyncEnabled: true,
          syncFileName: 'rollpagegear-sync.json',
        },
        hasLinkedHandle: true,
        handlePermission: 'prompt',
        now,
      }),
    ).toMatchObject({
      status: 'needs-reconnect',
      shouldShowBanner: true,
      shouldShowHeaderDot: 'amber',
    });
  });

  it('writes and reads back a validated BackupBundle via linked SyncFileHandle and updates metadata', async () => {
    const db = createUserDataDb(`cloud_sync_test_${Date.now()}`);
    createdDbs.push(db);

    const hero = createFighter2024Preset();
    await db.characters.put(hero);

    const { handle, getWritten } = createMockSyncHandle();
    const res = await writeBackupToLinkedFile(handle, db);

    expect(res.characterCount).toBe(1);
    expect(getWritten()).toContain(hero.name);

    const metaAfterWrite = await loadBackupMetadata(db);
    expect(metaAfterWrite.lastBackupFingerprint).toBe(res.fingerprint);
    expect(metaAfterWrite.syncFileName).toBe('rollpagegear-sync.json');

    const pulled = await readBackupFromLinkedFile(handle);
    expect(pulled.parsed.ok).toBe(true);
    if (pulled.parsed.ok) {
      expect(pulled.parsed.characters).toHaveLength(1);
      expect(pulled.parsed.characters[0]?.id).toBe(hero.id);
    }

    await snoozeBackupReminder(24, db);
    const snoozed = await loadBackupMetadata(db);
    expect(snoozed.reminderSnoozedUntil).not.toBeNull();

    await recordManualBackup(db);
    const afterManual = await loadBackupMetadata(db);
    expect(afterManual.reminderSnoozedUntil).toBeNull();

    await unlinkSyncFile(db);
    const afterUnlink = await loadBackupMetadata(db);
    expect(afterUnlink.autoSyncEnabled).toBe(false);
    expect(afterUnlink.syncFileName).toBeNull();
  });

  it('detects when a linked cloud file has newer or additional heroes than local storage', () => {
    const localHero = createFighter2024Preset();
    const newerRemoteHero = {
      ...localHero,
      revision: localHero.revision + 2,
      updatedAt: localHero.updatedAt + 60_000,
    };
    const extraRemoteHero = {
      ...localHero,
      id: 'hero-from-laptop',
      name: 'Laptop Wizard',
    };

    expect(detectCloudAheadOfLocal([localHero], [localHero])).toEqual({
      isAhead: false,
      newerCount: 0,
      missingLocallyCount: 0,
    });
    expect(
      detectCloudAheadOfLocal([newerRemoteHero, extraRemoteHero], [localHero]),
    ).toEqual({
      isAhead: true,
      newerCount: 1,
      missingLocallyCount: 1,
    });
  });
});
