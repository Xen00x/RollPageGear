import Dexie, { type Table } from 'dexie';
import type {
  CompendiumBackground,
  CompendiumClass,
  CompendiumFeat,
  CompendiumItem,
  CompendiumMetaRecord,
  CompendiumRule,
  CompendiumSpecies,
  CompendiumSpell,
  CompendiumSubclass,
} from '@/db/schemas';

export const COMPENDIUM_DB_NAME = 'dnd_compendium';

/**
 * Read-only local compendium database rebuilt atomically by the Web Worker
 * from pre-processed 5e.tools JSON chunks.
 */
export class CompendiumDB extends Dexie {
  meta!: Table<CompendiumMetaRecord, string>;
  spells!: Table<CompendiumSpell, string>;
  classes!: Table<CompendiumClass, string>;
  subclasses!: Table<CompendiumSubclass, string>;
  species!: Table<CompendiumSpecies, string>;
  backgrounds!: Table<CompendiumBackground, string>;
  feats!: Table<CompendiumFeat, string>;
  items!: Table<CompendiumItem, string>;
  rules!: Table<CompendiumRule, string>;

  constructor(name: string = COMPENDIUM_DB_NAME) {
    super(name);
    this.version(1).stores({
      meta: 'key',
      spells: 'id, name, level, school, source, edition, *classes, *tags',
      classes: 'id, name, source, edition',
      subclasses: 'id, classId, name, source, edition',
      species: 'id, name, source, edition',
      backgrounds: 'id, name, source, edition',
      feats: 'id, name, category, source, edition',
      items: 'id, name, type, rarity, source, edition',
      rules: 'id, name, category, source, edition',
    });
  }
}

/**
 * Factory creating a CompendiumDB instance (allows isolated DB names in tests).
 */
export function createCompendiumDb(name: string = COMPENDIUM_DB_NAME): CompendiumDB {
  return new CompendiumDB(name);
}

export const compendiumDb = createCompendiumDb();
