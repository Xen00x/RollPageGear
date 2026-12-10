import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { createUserDataDb } from '@/db/userDb';
import { createEmptyWizardDraft } from '@/features/builder/builderEngine';
import {
  clearWizardDraft,
  loadWizardDraft,
  saveWizardDraft,
  WIZARD_DRAFT_KEY,
} from '@/features/builder/wizardDraftStorage';

let dbCounter = 0;
function makeTestUserDb() {
  dbCounter += 1;
  return createUserDataDb(`test_wizard_draft_${Date.now()}_${dbCounter}`);
}

describe('wizardDraftStorage', () => {
  it('returns null when no draft is saved', async () => {
    const db = makeTestUserDb();
    try {
      const loaded = await loadWizardDraft(db);
      expect(loaded).toBeNull();
    } finally {
      await db.delete();
    }
  });

  it('saves and loads a WizardDraft cleanly', async () => {
    const db = makeTestUserDb();
    try {
      const draft = createEmptyWizardDraft('2024');
      draft.step = 3;
      draft.name = 'Тестовый Герой';
      draft.speciesId = 'human_xphb';
      draft.backgroundId = 'soldier_xphb';
      draft.classId = 'fighter_xphb';
      draft.baseAbilities = { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 };
      draft.selections = { 'background:ability': ['str:+2', 'con:+1'] };
      draft.starterItemIds = ['longsword_xphb'];
      draft.updatedAt = 1234567890;

      await saveWizardDraft(draft, db);
      const loaded = await loadWizardDraft(db);
      expect(loaded).toEqual(draft);
    } finally {
      await db.delete();
    }
  });

  it('overwrites an existing draft on subsequent saves', async () => {
    const db = makeTestUserDb();
    try {
      const first = createEmptyWizardDraft('2024');
      first.name = 'Первый';
      first.step = 1;
      await saveWizardDraft(first, db);

      const second = createEmptyWizardDraft('2014');
      second.name = 'Второй';
      second.step = 4;
      second.useTashaAbilityRules = true;
      await saveWizardDraft(second, db);

      const loaded = await loadWizardDraft(db);
      expect(loaded).toEqual(second);
    } finally {
      await db.delete();
    }
  });

  it('clears the saved draft', async () => {
    const db = makeTestUserDb();
    try {
      const draft = createEmptyWizardDraft('2024');
      draft.name = 'Удаляемый';
      await saveWizardDraft(draft, db);
      expect(await loadWizardDraft(db)).not.toBeNull();

      await clearWizardDraft(db);
      expect(await loadWizardDraft(db)).toBeNull();
    } finally {
      await db.delete();
    }
  });

  it('returns null instead of throwing if the stored draft is corrupted', async () => {
    const db = makeTestUserDb();
    try {
      await db.settings.put({
        key: WIZARD_DRAFT_KEY,
        value: {
          step: 99, // invalid (max 5)
          name: 12345, // invalid type
          edition: '3.5e', // invalid edition
        },
      });

      const loaded = await loadWizardDraft(db);
      expect(loaded).toBeNull();
    } finally {
      await db.delete();
    }
  });
});
