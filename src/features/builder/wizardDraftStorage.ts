import { userDb, type UserDataDB } from '@/db/userDb';
import { WizardDraftSchema, type WizardDraft } from '@/features/builder/builderEngine';

export const WIZARD_DRAFT_KEY = 'wizardDraft';

/**
 * Loads the persisted WizardDraft from `userDb.settings`.
 * Returns `null` if missing or corrupted.
 */
export async function loadWizardDraft(db: UserDataDB = userDb): Promise<WizardDraft | null> {
  const record = await db.settings.get(WIZARD_DRAFT_KEY);
  if (!record || record.value === undefined || record.value === null) {
    return null;
  }

  const parsed = WizardDraftSchema.safeParse(record.value);
  return parsed.success ? parsed.data : null;
}

/**
 * Validates and persists a WizardDraft in `userDb.settings`.
 */
export async function saveWizardDraft(
  draft: WizardDraft,
  db: UserDataDB = userDb,
): Promise<void> {
  const validated = WizardDraftSchema.parse(draft);
  await db.settings.put({
    key: WIZARD_DRAFT_KEY,
    value: validated,
  });
}

/**
 * Removes the persisted WizardDraft from `userDb.settings`.
 */
export async function clearWizardDraft(db: UserDataDB = userDb): Promise<void> {
  await db.settings.delete(WIZARD_DRAFT_KEY);
}
