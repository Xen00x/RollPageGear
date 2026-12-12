import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCompendiumDb, type CompendiumDB } from '@/db/compendiumDb';
import {
  CharacterRecordSchema,
  type CharacterRecord,
  type CompendiumSpell,
  type HomebrewRecord,
} from '@/db/schemas';
import { createUserDataDb, type UserDataDB } from '@/db/userDb';
import {
  BackupBundleSchema,
  buildBackupBundle,
  importBackupToDatabase,
  parseBackupJson,
  serializeBackupBundle,
  shareOrDownloadBackup,
} from '@/features/backup/backupService';
import {
  getStorageStatus,
  requestPersistentStorage,
} from '@/features/backup/storagePersistence';

function makeCharacter(overrides: Partial<CharacterRecord> = {}): CharacterRecord {
  return {
    id: overrides.id ?? 'char-1',
    name: overrides.name ?? 'Aragorn',
    edition: overrides.edition ?? '2024',
    updatedAt: overrides.updatedAt ?? 1700000000000,
    revision: overrides.revision ?? 1,
    rulesConfig: overrides.rulesConfig ?? {
      allowedSources: ['PHB'],
      hpMode: 'fixed',
      abilityGenMethod: 'standardArray',
      useTashaAbilityRules: true,
    },
    choices: overrides.choices ?? {
      baseAbilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 10 },
      speciesId: 'human_phb',
      backgroundId: 'soldier_phb',
      classes: [
        {
          classId: 'fighter_phb',
          level: 3,
          hpPerLevel: [10, 6, 6],
        },
      ],
      selections: { 'skill:class': ['athletics', 'perception'] },
      preparedSpellIds: [],
      inventory: [
        {
          id: 'inv-1',
          itemId: 'longsword_phb',
          name: 'Longsword',
          quantity: 1,
          equipped: true,
        },
      ],
    },
    state: overrides.state ?? {
      currentHp: 28,
      tempHp: 0,
      usedSpellSlots: {},
      hitDiceUsed: {},
      deathSaves: { successes: 0, failures: 0 },
      activeConditions: [],
      activeToggles: [],
      currency: { cp: 0, sp: 5, ep: 0, gp: 25, pp: 0 },
      customOverrides: {},
    },
    custom: overrides.custom ?? {
      features: [],
      items: [],
      spells: [],
      modifiers: [],
    },
  };
}

function makeHomebrew(overrides: Partial<HomebrewRecord> = {}): HomebrewRecord {
  return {
    id: overrides.id ?? 'hb-1',
    entityType: overrides.entityType ?? 'spell',
    name: overrides.name ?? 'Dawnblade',
    edition: overrides.edition ?? '2024',
    data: overrides.data ?? { level: 2, school: 'evocation' },
    updatedAt: overrides.updatedAt ?? 1700000000000,
  };
}

function makeSpell(): CompendiumSpell {
  return {
    id: 'fireball_phb',
    name: 'Fireball',
    source: 'PHB',
    edition: '2014',
    entries: ['A bright streak flashes from your pointing finger.'],
    level: 3,
    school: 'evocation',
    castingTime: '1 action',
    range: '150 feet',
    components: { verbal: true, somatic: true, material: 'bat guano' },
    duration: 'Instantaneous',
    concentration: false,
    ritual: false,
    classes: ['Wizard'],
    tags: ['fire'],
  };
}

describe('backupService & storagePersistence', () => {
  let userDb: UserDataDB;
  let compendiumDb: CompendiumDB;
  let dbCounter = 0;

  const originalStorageDescriptor = Object.getOwnPropertyDescriptor(
    navigator,
    'storage',
  );
  const originalShareDescriptor = Object.getOwnPropertyDescriptor(
    navigator,
    'share',
  );
  const originalCanShareDescriptor = Object.getOwnPropertyDescriptor(
    navigator,
    'canShare',
  );
  const originalClipboardDescriptor = Object.getOwnPropertyDescriptor(
    navigator,
    'clipboard',
  );
  const originalCreateObjectUrlDescriptor = Object.getOwnPropertyDescriptor(
    URL,
    'createObjectURL',
  );
  const originalRevokeObjectUrlDescriptor = Object.getOwnPropertyDescriptor(
    URL,
    'revokeObjectURL',
  );

  function restoreProp(
    target: object,
    key: string,
    descriptor: PropertyDescriptor | undefined,
  ): void {
    if (descriptor) {
      Object.defineProperty(target, key, descriptor);
    } else {
      Reflect.deleteProperty(target, key);
    }
  }

  beforeEach(async () => {
    dbCounter += 1;
    userDb = createUserDataDb(`test_user_backup_${Date.now()}_${dbCounter}`);
    compendiumDb = createCompendiumDb(
      `test_compendium_backup_${Date.now()}_${dbCounter}`,
    );
    await Promise.all([userDb.open(), compendiumDb.open()]);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    restoreProp(navigator, 'storage', originalStorageDescriptor);
    restoreProp(navigator, 'share', originalShareDescriptor);
    restoreProp(navigator, 'canShare', originalCanShareDescriptor);
    restoreProp(navigator, 'clipboard', originalClipboardDescriptor);
    restoreProp(URL, 'createObjectURL', originalCreateObjectUrlDescriptor);
    restoreProp(URL, 'revokeObjectURL', originalRevokeObjectUrlDescriptor);

    await userDb.delete();
    await compendiumDb.delete();
  });

  describe('storagePersistence', () => {
    it('returns unsupported status safely when navigator.storage is missing', async () => {
      Object.defineProperty(navigator, 'storage', {
        configurable: true,
        value: undefined,
      });

      const status = await getStorageStatus();
      expect(status).toEqual({
        supported: false,
        persisted: false,
        usageBytes: null,
        quotaBytes: null,
      });

      const requested = await requestPersistentStorage();
      expect(requested).toEqual({
        supported: false,
        persisted: false,
        usageBytes: null,
        quotaBytes: null,
      });
    });

    it('requests persistent storage and reads quota estimates cleanly', async () => {
      const persistMock = vi.fn<() => Promise<boolean>>().mockResolvedValue(true);
      const persistedMock = vi
        .fn<() => Promise<boolean>>()
        .mockResolvedValueOnce(false)
        .mockResolvedValueOnce(true);
      const estimateMock = vi
        .fn<() => Promise<StorageEstimate>>()
        .mockResolvedValue({ usage: 2048, quota: 1048576 });

      Object.defineProperty(navigator, 'storage', {
        configurable: true,
        value: {
          persist: persistMock,
          persisted: persistedMock,
          estimate: estimateMock,
        },
      });

      const requested = await requestPersistentStorage();
      expect(persistMock).toHaveBeenCalledTimes(1);
      expect(requested).toEqual({
        supported: true,
        persisted: true,
        usageBytes: 2048,
        quotaBytes: 1048576,
      });

      const current = await getStorageStatus();
      expect(current).toEqual({
        supported: true,
        persisted: true,
        usageBytes: 2048,
        quotaBytes: 1048576,
      });
    });

    it('never throws when StorageManager methods reject', async () => {
      Object.defineProperty(navigator, 'storage', {
        configurable: true,
        value: {
          persist: vi.fn().mockRejectedValue(new Error('SecurityError')),
          persisted: vi.fn().mockRejectedValue(new Error('SecurityError')),
          estimate: vi.fn().mockRejectedValue(new Error('NotAllowedError')),
        },
      });

      const result = await requestPersistentStorage();
      expect(result).toEqual({
        supported: true,
        persisted: false,
        usageBytes: null,
        quotaBytes: null,
      });
    });
  });

  describe('buildBackupBundle & serializeBackupBundle', () => {
    it('builds and serializes a valid BackupBundle with characters and homebrew', () => {
      const char = makeCharacter();
      const hb = makeHomebrew();
      const bundle = buildBackupBundle([char], [hb]);

      expect(BackupBundleSchema.safeParse(bundle).success).toBe(true);
      expect(bundle.format).toBe('dnd-5e-pwa-backup');
      expect(bundle.schemaVersion).toBe(1);
      expect(bundle.characters).toHaveLength(1);
      expect(bundle.homebrew).toHaveLength(1);

      const json = serializeBackupBundle(bundle);
      const reparsed = BackupBundleSchema.parse(JSON.parse(json));
      expect(reparsed.characters[0]?.name).toBe('Aragorn');
      expect(reparsed.homebrew?.[0]?.name).toBe('Dawnblade');
    });
  });

  describe('parseBackupJson', () => {
    it('parses a full BackupBundle JSON', () => {
      const char = makeCharacter();
      const hb = makeHomebrew();
      const json = serializeBackupBundle(buildBackupBundle([char], [hb]));

      const result = parseBackupJson(json);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.characters).toHaveLength(1);
        expect(result.characters[0]?.id).toBe('char-1');
        expect(result.homebrew).toHaveLength(1);
        expect(result.homebrew[0]?.id).toBe('hb-1');
      }
    });

    it('parses a single CharacterRecord JSON and wraps it into an array', () => {
      const char = makeCharacter({ id: 'solo-hero', name: 'Gandalf' });
      expect(CharacterRecordSchema.safeParse(char).success).toBe(true);

      const result = parseBackupJson(JSON.stringify(char));
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.characters).toHaveLength(1);
        expect(result.characters[0]?.id).toBe('solo-hero');
        expect(result.characters[0]?.name).toBe('Gandalf');
        expect(result.homebrew).toEqual([]);
      }
    });

    it('returns clear English error messages on empty or invalid JSON', () => {
      const emptyResult = parseBackupJson('   ');
      expect(emptyResult.ok).toBe(false);
      if (!emptyResult.ok) {
        expect(emptyResult.errors[0]).toMatch(/JSON/i);
      }

      const syntaxError = parseBackupJson('{ bad json');
      expect(syntaxError.ok).toBe(false);
      if (!syntaxError.ok) {
        expect(syntaxError.errors[0]).toContain('Invalid JSON');
      }
    });

    it('returns Zod validation errors for malformed BackupBundle or CharacterRecord', () => {
      const badBundle = parseBackupJson(
        JSON.stringify({
          format: 'dnd-5e-pwa-backup',
          schemaVersion: 99,
          exportedAt: '2026-01-01T00:00:00.000Z',
          characters: [{ id: '', name: '' }],
        }),
      );
      expect(badBundle.ok).toBe(false);
      if (!badBundle.ok) {
        expect(badBundle.errors.length).toBeGreaterThan(0);
        expect(badBundle.errors[0]).toContain('Backup validation error');
      }

      const badCharacter = parseBackupJson(
        JSON.stringify({
          id: 'char-bad',
          name: 'Broken',
          edition: '5.5e',
        }),
      );
      expect(badCharacter.ok).toBe(false);
      if (!badCharacter.ok) {
        expect(badCharacter.errors.length).toBeGreaterThan(0);
        expect(badCharacter.errors[0]).toContain('Character validation error');
      }
    });
  });

  describe('shareOrDownloadBackup', () => {
    it('uses Web Share API when available and canShare accepts files', async () => {
      const shareMock = vi.fn().mockResolvedValue(undefined);
      const canShareMock = vi.fn().mockReturnValue(true);

      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: shareMock,
      });
      Object.defineProperty(navigator, 'canShare', {
        configurable: true,
        value: canShareMock,
      });

      const bundle = buildBackupBundle([makeCharacter()]);
      const outcome = await shareOrDownloadBackup(bundle, 'test-backup.json');

      expect(outcome).toBe('shared');
      expect(canShareMock).toHaveBeenCalledTimes(1);
      expect(shareMock).toHaveBeenCalledTimes(1);
    });

    it('rethrows AbortError when user cancels native share sheet', async () => {
      const abortError = new DOMException('Share cancelled', 'AbortError');
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: vi.fn().mockRejectedValue(abortError),
      });
      Object.defineProperty(navigator, 'canShare', {
        configurable: true,
        value: vi.fn().mockReturnValue(true),
      });

      const bundle = buildBackupBundle([makeCharacter()]);
      await expect(shareOrDownloadBackup(bundle)).rejects.toThrow();
    });

    it('falls back to browser download when share fails with non-AbortError', async () => {
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: vi.fn().mockRejectedValue(new Error('NotAllowedError')),
      });
      Object.defineProperty(navigator, 'canShare', {
        configurable: true,
        value: vi.fn().mockReturnValue(true),
      });

      const createObjectUrlMock = vi.fn().mockReturnValue('blob:mock-url');
      const revokeObjectUrlMock = vi.fn();
      Object.defineProperty(URL, 'createObjectURL', {
        configurable: true,
        value: createObjectUrlMock,
      });
      Object.defineProperty(URL, 'revokeObjectURL', {
        configurable: true,
        value: revokeObjectUrlMock,
      });

      const clickSpy = vi
        .spyOn(HTMLAnchorElement.prototype, 'click')
        .mockImplementation(() => {});

      vi.useFakeTimers();
      try {
        const bundle = buildBackupBundle([makeCharacter()]);
        const outcome = await shareOrDownloadBackup(bundle, 'my-hero.json');

        expect(outcome).toBe('downloaded');
        expect(createObjectUrlMock).toHaveBeenCalledTimes(1);
        expect(clickSpy).toHaveBeenCalledTimes(1);
        expect(revokeObjectUrlMock).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1000);
        expect(revokeObjectUrlMock).toHaveBeenCalledWith('blob:mock-url');
      } finally {
        vi.useRealTimers();
      }
    });

    it('falls back to clipboard copy when share and DOM download are unavailable', async () => {
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: undefined,
      });
      Object.defineProperty(URL, 'createObjectURL', {
        configurable: true,
        value: undefined,
      });
      const writeTextMock = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: writeTextMock },
      });

      const bundle = buildBackupBundle([makeCharacter()]);
      const outcome = await shareOrDownloadBackup(bundle);

      expect(outcome).toBe('copied');
      expect(writeTextMock).toHaveBeenCalledTimes(1);
      const copiedText = writeTextMock.mock.calls[0]?.[0];
      expect(typeof copiedText).toBe('string');
      expect(BackupBundleSchema.safeParse(JSON.parse(String(copiedText))).success).toBe(
        true,
      );
    });
  });

  describe('importBackupToDatabase', () => {
    it('preserves existing character and creates a new copy ID on copy strategy', async () => {
      const existing = makeCharacter({
        id: 'char-1',
        name: 'Original',
        updatedAt: 1000,
      });
      await userDb.characters.put(existing);

      const incoming = makeCharacter({
        id: 'char-1',
        name: 'Imported',
        updatedAt: 2000,
      });
      const brandNew = makeCharacter({
        id: 'char-2',
        name: 'Legolas',
        updatedAt: 2000,
      });

      const result = await importBackupToDatabase([incoming, brandNew], [], {
        conflictStrategy: 'copy',
        db: userDb,
      });

      expect(result.importedIds).toHaveLength(2);
      expect(result.homebrewCount).toBe(0);

      const copiedId = result.importedIds[0];
      expect(copiedId).toBeDefined();
      expect(copiedId).not.toBe('char-1');
      expect(result.importedIds[1]).toBe('char-2');

      const originalInDb = await userDb.characters.get('char-1');
      expect(originalInDb?.name).toBe('Original');
      expect(originalInDb?.updatedAt).toBe(1000);

      const copiedInDb = copiedId ? await userDb.characters.get(copiedId) : undefined;
      expect(copiedInDb?.name).toBe('Imported (copy)');
      expect(copiedInDb?.updatedAt).toBeGreaterThan(2000);

      const newInDb = await userDb.characters.get('char-2');
      expect(newInDb?.name).toBe('Legolas');
    });

    it('overwrites matching character in place on overwrite strategy', async () => {
      const existing = makeCharacter({
        id: 'char-1',
        name: 'Old Name',
        updatedAt: 1000,
      });
      await userDb.characters.put(existing);

      const incoming = makeCharacter({
        id: 'char-1',
        name: 'New Name',
        updatedAt: 1500,
      });
      const hb = makeHomebrew({ id: 'hb-1', name: 'Homebrew Spell' });

      const result = await importBackupToDatabase([incoming], [hb], {
        conflictStrategy: 'overwrite',
        db: userDb,
      });

      expect(result.importedIds).toEqual(['char-1']);
      expect(result.homebrewCount).toBe(1);

      const allChars = await userDb.characters.toArray();
      expect(allChars).toHaveLength(1);
      expect(allChars[0]?.name).toBe('New Name');
      expect(allChars[0]?.updatedAt).toBeGreaterThan(1500);

      const savedHb = await userDb.homebrew.get('hb-1');
      expect(savedHb?.name).toBe('Homebrew Spell');
    });

    it('never modifies dnd_compendium during backup import', async () => {
      const spell = makeSpell();
      await compendiumDb.spells.put(spell);
      await compendiumDb.meta.put({ key: 'version', value: '1.0.0' });

      const incoming = makeCharacter({ id: 'char-safe', name: 'Gimli' });
      const hb = makeHomebrew({ id: 'hb-safe' });

      await importBackupToDatabase([incoming], [hb], {
        conflictStrategy: 'copy',
        db: userDb,
      });

      const spellsAfter = await compendiumDb.spells.toArray();
      const metaAfter = await compendiumDb.meta.toArray();
      expect(spellsAfter).toEqual([spell]);
      expect(metaAfter).toEqual([{ key: 'version', value: '1.0.0' }]);
    });
  });
});
