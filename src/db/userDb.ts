import Dexie, { type EntityTable, type Table } from 'dexie';
import type {
  AppSettingsRecord,
  CharacterRecord,
  HomebrewRecord,
  RollHistoryRecord,
} from '@/db/schemas';

export const USER_DB_NAME = 'dnd_user_data';

/**
 * Player-owned database storing characters, homebrew, dice roll history,
 * and application settings. Strictly isolated from `dnd_compendium`.
 */
export class UserDataDB extends Dexie {
  characters!: Table<CharacterRecord, string>;
  homebrew!: Table<HomebrewRecord, string>;
  rollHistory!: EntityTable<RollHistoryRecord, 'id'>;
  settings!: Table<AppSettingsRecord, string>;

  constructor(name: string = USER_DB_NAME) {
    super(name);
    this.version(1).stores({
      characters: 'id, name, edition, updatedAt',
      homebrew: 'id, entityType, name, updatedAt',
      rollHistory: '++id, characterId, timestamp',
      settings: 'key',
    });
  }
}

/**
 * Factory creating a UserDataDB instance (allows isolated DB names in tests).
 */
export function createUserDataDb(name: string = USER_DB_NAME): UserDataDB {
  return new UserDataDB(name);
}

export const userDb = createUserDataDb();
