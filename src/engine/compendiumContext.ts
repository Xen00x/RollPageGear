import { compendiumDb, type CompendiumDB } from '@/db/compendiumDb';
import {
  resolveAliasedItemById,
  resolveAliasedSpellById,
} from '@/engine/compendiumAliases';
import {
  buildSpellNameIndex,
  resolveBonusSpellRef,
} from '@/engine/spellLimits';
import type {
  CharacterRecord,
  CompendiumBackground,
  CompendiumClass,
  CompendiumFeat,
  CompendiumItem,
  CompendiumSpecies,
  CompendiumSpell,
  CompendiumSubclass,
} from '@/db/schemas';

export interface CompendiumContext {
  classes: Record<string, CompendiumClass>;
  subclasses: Record<string, CompendiumSubclass>;
  species: CompendiumSpecies | null;
  background: CompendiumBackground | null;
  feats: Record<string, CompendiumFeat>;
  items: Record<string, CompendiumItem>;
  spells: Record<string, CompendiumSpell>;
}

export const EMPTY_COMPENDIUM_CONTEXT: CompendiumContext = {
  classes: {},
  subclasses: {},
  species: null,
  background: null,
  feats: {},
  items: {},
  spells: {},
};

function toRecord<T extends { id: string }>(entries: (T | undefined)[]): Record<string, T> {
  const result: Record<string, T> = {};
  for (const entry of entries) {
    if (entry) {
      result[entry.id] = entry;
    }
  }
  return result;
}

/**
 * Loads all compendium entities referenced by a character record from `CompendiumDB`.
 * Strictly read-only against `dnd_compendium` and never touches `dnd_user_data`.
 */
export async function loadCompendiumContext(
  character: CharacterRecord,
  db: CompendiumDB = compendiumDb,
): Promise<CompendiumContext> {
  const classIds = Array.from(
    new Set(character.choices.classes.map((c) => c.classId).filter((id) => id.length > 0)),
  );
  const subclassIds = Array.from(
    new Set(
      character.choices.classes
        .map((c) => c.subclassId)
        .filter((id): id is string => typeof id === 'string' && id.length > 0),
    ),
  );
  const itemIds = Array.from(
    new Set(
      character.choices.inventory
        .map((entry) => entry.itemId)
        .filter((id): id is string => typeof id === 'string' && id.length > 0),
    ),
  );

  const [classRows, subclassRows, species, background, itemRows] = await Promise.all([
    classIds.length > 0 ? db.classes.bulkGet(classIds) : Promise.resolve([]),
    subclassIds.length > 0 ? db.subclasses.bulkGet(subclassIds) : Promise.resolve([]),
    character.choices.speciesId ? db.species.get(character.choices.speciesId) : Promise.resolve(undefined),
    character.choices.backgroundId
      ? db.backgrounds.get(character.choices.backgroundId)
      : Promise.resolve(undefined),
    itemIds.length > 0 ? db.items.bulkGet(itemIds) : Promise.resolve([]),
  ]);

  const classes = toRecord(classRows);
  const subclasses = toRecord(subclassRows);
  const items = toRecord(itemRows);

  // Resolve any SRD <-> Full-Compendium aliased item IDs (e.g. handy-haversack_dmg <-> named counterpart)
  const missingItemIds = itemIds.filter((id) => !items[id]);
  if (missingItemIds.length > 0) {
    const editionItemList = await db.items
      .where('edition')
      .equals(character.edition)
      .toArray();
    for (const missingId of missingItemIds) {
      const aliased = resolveAliasedItemById(missingId, editionItemList);
      if (aliased) {
        items[missingId] = aliased;
      }
    }
  }

  // Collect referenced feat IDs from background, species:originFeat, ASI/feat selections, and feat ChoiceSpecs
  const featIdSet = new Set<string>();
  if (background?.originFeatId) {
    featIdSet.add(background.originFeatId);
  }

  const originFeatSelection = character.choices.selections['species:originFeat'];
  if (originFeatSelection) {
    for (const id of originFeatSelection) {
      if (id.length > 0) {
        featIdSet.add(id.startsWith('feat:') ? id.slice(5) : id);
      }
    }
  }

  // Collect feat ChoiceSpec IDs from loaded classes and subclasses
  const featChoiceSpecIds = new Set<string>();
  for (const cls of Object.values(classes)) {
    for (const features of Object.values(cls.featuresByLevel)) {
      for (const feat of features) {
        if (feat.choiceSpec?.kind === 'feat') {
          featChoiceSpecIds.add(feat.choiceSpec.id);
        }
      }
    }
  }
  for (const sub of Object.values(subclasses)) {
    for (const features of Object.values(sub.featuresByLevel)) {
      for (const feat of features) {
        if (feat.choiceSpec?.kind === 'feat') {
          featChoiceSpecIds.add(feat.choiceSpec.id);
        }
      }
    }
  }

  for (const [key, values] of Object.entries(character.choices.selections)) {
    if (key.startsWith('feat_ability:')) {
      const featId = key.slice('feat_ability:'.length);
      if (featId.length > 0) featIdSet.add(featId);
    }
    const isFeatChoiceKey = featChoiceSpecIds.has(key);
    for (const val of values) {
      if (val.startsWith('feat:')) {
        const featId = val.slice(5);
        if (featId.length > 0) featIdSet.add(featId);
      } else if (isFeatChoiceKey && val.length > 0) {
        featIdSet.add(val);
      }
    }
  }

  // Collect spell IDs from prepared spells, known spells, bonus/item selections, and unlocked subclass bonusSpells
  const spellIdSet = new Set<string>(
    [
      ...character.choices.preparedSpellIds,
      ...(character.choices.knownSpellIds ?? []),
      ...(character.choices.selections['bonus:spells'] ?? []),
      ...(character.choices.selections['item:spells'] ?? []),
    ].filter((id) => id.length > 0),
  );
  const rawBonusSpellRefs: string[] = [];
  for (const clsChoice of character.choices.classes) {
    if (!clsChoice.subclassId) continue;
    const sub = subclasses[clsChoice.subclassId];
    if (!sub?.bonusSpells) continue;
    for (const [lvlStr, ids] of Object.entries(sub.bonusSpells)) {
      const lvl = Number(lvlStr);
      if (Number.isFinite(lvl) && lvl <= clsChoice.level) {
        for (const id of ids) {
          if (id.length > 0) {
            spellIdSet.add(id);
            rawBonusSpellRefs.push(id);
          }
        }
      }
    }
  }

  const featIds = Array.from(featIdSet);
  const spellIds = Array.from(spellIdSet);

  const [featRows, spellRows] = await Promise.all([
    featIds.length > 0 ? db.feats.bulkGet(featIds) : Promise.resolve([]),
    spellIds.length > 0 ? db.spells.bulkGet(spellIds) : Promise.resolve([]),
  ]);

  const resolvedSpellsRecord = toRecord(spellRows);

  // Resolve SRD <-> Full-Compendium aliased spell IDs (e.g. hideous-laughter_phb <-> <name>s-hideous-laughter_phb)
  // and any name-based subclass bonusSpells (e.g. "heroism", "branding smite")
  const missingDirectSpellIds = spellIds.filter(
    (id) => !resolvedSpellsRecord[id] && !rawBonusSpellRefs.includes(id),
  );
  const unresolvedBonusRefs = rawBonusSpellRefs.filter(
    (ref) => !resolvedSpellsRecord[ref],
  );
  if (missingDirectSpellIds.length > 0 || unresolvedBonusRefs.length > 0) {
    const editionSpellList = await db.spells
      .where('edition')
      .equals(character.edition)
      .toArray();
    for (const missingId of missingDirectSpellIds) {
      const aliased = resolveAliasedSpellById(missingId, editionSpellList);
      if (aliased) {
        resolvedSpellsRecord[missingId] = aliased;
      }
    }
    if (unresolvedBonusRefs.length > 0) {
      const byId = new Map<string, CompendiumSpell>();
      for (const [k, sp] of Object.entries(resolvedSpellsRecord)) {
        byId.set(k, sp);
        byId.set(sp.id, sp);
      }
      for (const sp of editionSpellList) byId.set(sp.id, sp);
      const byName = buildSpellNameIndex(byId.values());
      const allowCrossEdition =
        (character.rulesConfig.rulesMode ?? 'strict') !== 'strict';
      for (const ref of unresolvedBonusRefs) {
        const matched = resolveBonusSpellRef(ref, byId, byName, character.edition, {
          allowCrossEdition,
        });
        if (matched) {
          resolvedSpellsRecord[matched.id] = matched;
        }
      }
    }
  }

  return {
    classes,
    subclasses,
    species: species ?? null,
    background: background ?? null,
    feats: toRecord(featRows),
    items,
    spells: resolvedSpellsRecord,
  };
}
