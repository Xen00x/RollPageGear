import type {
  CharacterRecord,
  CompendiumClass,
  CompendiumItem,
  CompendiumSpell,
  CompendiumSubclass,
  Edition,
} from '@/db/schemas';
import type { CompendiumContext } from '@/engine/compendiumContext';
import type { EntryNode } from '@/types/entries';

export type ClassSpellModel = 'known' | 'spellbook' | 'prepared-all' | 'none';

// Index 0 = level 0, indices 1..20 = class level 1..20
const CANTRIPS_BARD_DRUID_WARLOCK = [
  0, 2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4,
] as const;
const CANTRIPS_CLERIC_WIZARD = [
  0, 3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5,
] as const;
const CANTRIPS_SORCERER = [
  0, 4, 4, 4, 5, 5, 5, 5, 5, 5, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6,
] as const;
const CANTRIPS_ARTIFICER = [
  0, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4,
] as const;
const CANTRIPS_ELDRITCH_KNIGHT = [
  0, 0, 0, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3,
] as const;
const CANTRIPS_ARCANE_TRICKSTER = [
  0, 0, 0, 3, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4,
] as const;

const KNOWN_BARD_2014 = [
  0, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 15, 16, 18, 19, 19, 20, 22, 22, 22,
] as const;
const KNOWN_BARD_2024 = [
  0, 4, 5, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 17, 18, 18, 19, 20, 21, 22,
] as const;
const KNOWN_SORCERER_2014 = [
  0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 12, 13, 13, 14, 14, 15, 15, 15, 15,
] as const;
const KNOWN_SORCERER_2024 = [
  0, 2, 4, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 17, 18, 18, 19, 20, 21, 22,
] as const;
const KNOWN_WARLOCK = [
  0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15,
] as const;
const KNOWN_RANGER_2014 = [
  0, 0, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11,
] as const;
const KNOWN_RANGER_2024 = [
  0, 2, 3, 4, 5, 6, 6, 7, 7, 9, 9, 10, 10, 11, 11, 12, 12, 14, 14, 15, 15,
] as const;
const KNOWN_THIRD_CASTER = [
  0, 0, 0, 3, 4, 4, 4, 5, 6, 6, 7, 8, 8, 9, 10, 10, 11, 11, 11, 12, 13,
] as const;

export function canonicalSpellKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Parses a subclass bonus spell reference, which may be either an exact entity ID
 * (e.g. `shield_phb`), a bare lowercase name (e.g. `branding smite`), or a 5e.tools
 * reference string with optional source/tag suffixes (e.g. `heroism|phb#c`).
 */
export function parseBonusSpellRef(rawRef: string): {
  raw: string;
  nameKey: string;
  sourceHint: string | null;
} {
  const withoutHash = rawRef.split('#')[0] ?? rawRef;
  const [rawNamePart, rawSourcePart] = withoutHash.split('|');
  const trimmedName = (rawNamePart ?? rawRef).trim();
  const sourceHint = rawSourcePart?.trim().toLowerCase() || null;
  // Also handle slug-style IDs like `branding-smite_phb`
  const slugName = trimmedName.includes('_')
    ? trimmedName.split('_').slice(0, -1).join(' ').replace(/-/g, ' ')
    : trimmedName.replace(/-/g, ' ');
  return {
    raw: rawRef.trim(),
    nameKey: canonicalSpellKey(slugName || trimmedName),
    sourceHint,
  };
}

export function buildSpellNameIndex(
  spells: Iterable<CompendiumSpell>,
): Map<string, CompendiumSpell[]> {
  const byName = new Map<string, CompendiumSpell[]>();
  for (const sp of spells) {
    const key = canonicalSpellKey(sp.name);
    const bucket = byName.get(key);
    if (bucket) {
      bucket.push(sp);
    } else {
      byName.set(key, [sp]);
    }
  }
  return byName;
}

export function resolveBonusSpellRef(
  rawRef: string,
  spellsById: ReadonlyMap<string, CompendiumSpell>,
  spellsByName: ReadonlyMap<string, CompendiumSpell[]>,
  preferredEdition?: Edition,
): CompendiumSpell | null {
  const trimmed = rawRef.trim();
  if (!trimmed) return null;

  const exact = spellsById.get(trimmed);
  if (exact) return exact;

  const { nameKey, sourceHint } = parseBonusSpellRef(trimmed);
  const candidates = spellsByName.get(nameKey);
  if (!candidates || candidates.length === 0) return null;

  if (sourceHint) {
    const bySource = candidates.find(
      (sp) => sp.source.trim().toLowerCase() === sourceHint,
    );
    if (bySource) return bySource;
  }

  if (preferredEdition) {
    const editionMatches = candidates.filter((sp) => sp.edition === preferredEdition);
    if (editionMatches.length > 0) {
      const coreSource = preferredEdition === '2024' ? 'xphb' : 'phb';
      return (
        editionMatches.find(
          (sp) => sp.source.trim().toLowerCase() === coreSource,
        ) ??
        editionMatches[0] ??
        null
      );
    }
  }

  return candidates[0] ?? null;
}

function normalizeClassBaseName(
  classDef: CompendiumClass | undefined,
  classId?: string,
): string {
  if (classDef?.name) {
    return classDef.name.trim().toLowerCase();
  }
  if (!classId) return '';
  return (
    classId
      .split('_')[0]
      ?.replace(/-/g, ' ')
      .trim()
      .toLowerCase() ?? ''
  );
}

function isThirdCasterSub(
  subclassDef: CompendiumSubclass | undefined,
  subclassId?: string,
): 'eldritch knight' | 'arcane trickster' | 'other-third' | null {
  const name = (subclassDef?.name ?? subclassId ?? '').toLowerCase();
  if (name.includes('eldritch knight') || name.includes('eldritch-knight')) {
    return 'eldritch knight';
  }
  if (name.includes('arcane trickster') || name.includes('arcane-trickster')) {
    return 'arcane trickster';
  }
  if (subclassDef) {
    for (const feats of Object.values(subclassDef.featuresByLevel)) {
      if (feats.some((f) => f.name.toLowerCase() === 'spellcasting')) {
        return 'other-third';
      }
    }
  }
  return null;
}

export function getClassSpellModel(
  classDef: CompendiumClass | undefined,
  subclassDef: CompendiumSubclass | undefined,
  classId?: string,
  subclassId?: string,
): ClassSpellModel {
  const clsName = normalizeClassBaseName(classDef, classId);
  if (clsName === 'wizard') return 'spellbook';
  if (
    clsName === 'bard' ||
    clsName === 'sorcerer' ||
    clsName === 'warlock' ||
    clsName === 'ranger'
  ) {
    return 'known';
  }
  if (
    clsName === 'cleric' ||
    clsName === 'druid' ||
    clsName === 'paladin' ||
    clsName === 'artificer'
  ) {
    return 'prepared-all';
  }
  if (isThirdCasterSub(subclassDef, subclassId) !== null) {
    return 'known';
  }
  if (classDef?.casterProgression && classDef.casterProgression !== 'none') {
    return 'prepared-all';
  }
  return 'none';
}

export function getClassCantripsAtLevel(
  classDef: CompendiumClass | undefined,
  subclassDef: CompendiumSubclass | undefined,
  level: number,
  classId?: string,
  subclassId?: string,
): number {
  const clamped = Math.max(0, Math.min(20, Math.floor(level)));
  if (clamped <= 0) return 0;

  const clsName = normalizeClassBaseName(classDef, classId);
  switch (clsName) {
    case 'bard':
    case 'druid':
    case 'warlock':
      return CANTRIPS_BARD_DRUID_WARLOCK[clamped] ?? 0;
    case 'cleric':
    case 'wizard':
      return CANTRIPS_CLERIC_WIZARD[clamped] ?? 0;
    case 'sorcerer':
      return CANTRIPS_SORCERER[clamped] ?? 0;
    case 'artificer':
      return CANTRIPS_ARTIFICER[clamped] ?? 0;
    case 'paladin':
    case 'ranger':
      return 0;
    default: {
      const third = isThirdCasterSub(subclassDef, subclassId);
      if (third === 'arcane trickster') {
        return CANTRIPS_ARCANE_TRICKSTER[clamped] ?? 0;
      }
      if (third === 'eldritch knight' || third === 'other-third') {
        return CANTRIPS_ELDRITCH_KNIGHT[clamped] ?? 0;
      }
      return 0;
    }
  }
}

export function getClassKnownLeveledAtLevel(
  classDef: CompendiumClass | undefined,
  subclassDef: CompendiumSubclass | undefined,
  level: number,
  edition: Edition,
  classId?: string,
  subclassId?: string,
): number | null {
  const clamped = Math.max(0, Math.min(20, Math.floor(level)));
  if (clamped <= 0) return 0;

  const clsName = normalizeClassBaseName(classDef, classId);
  switch (clsName) {
    case 'bard':
      return (edition === '2024' ? KNOWN_BARD_2024 : KNOWN_BARD_2014)[clamped] ?? 0;
    case 'sorcerer':
      return (edition === '2024' ? KNOWN_SORCERER_2024 : KNOWN_SORCERER_2014)[clamped] ?? 0;
    case 'warlock':
      return KNOWN_WARLOCK[clamped] ?? 0;
    case 'ranger':
      return (edition === '2024' ? KNOWN_RANGER_2024 : KNOWN_RANGER_2014)[clamped] ?? 0;
    default: {
      const third = isThirdCasterSub(subclassDef, subclassId);
      if (third !== null) {
        return KNOWN_THIRD_CASTER[clamped] ?? 0;
      }
      return null;
    }
  }
}

export interface LevelUpSpellDelta {
  model: ClassSpellModel;
  newCantripsAllowed: number;
  /**
   * Exact number of new leveled spells (1st+) granted by this level-up,
   * or `null` for `prepared-all` casters (Cleric/Druid/Paladin/Artificer)
   * who prepare from their entire class list freely.
   */
  newLeveledSpellsAllowed: number | null;
  canReplaceKnownSpell: boolean;
}

export function computeLevelUpSpellDelta(params: {
  classDef: CompendiumClass | undefined;
  subclassDef: CompendiumSubclass | undefined;
  prevLevel: number;
  nextLevel: number;
  edition: Edition;
  classId?: string;
  subclassId?: string;
}): LevelUpSpellDelta {
  const { classDef, subclassDef, prevLevel, nextLevel, edition, classId, subclassId } = params;
  const model = getClassSpellModel(classDef, subclassDef, classId, subclassId);

  if (model === 'none') {
    return {
      model,
      newCantripsAllowed: 0,
      newLeveledSpellsAllowed: 0,
      canReplaceKnownSpell: false,
    };
  }

  const prevCantrips = getClassCantripsAtLevel(
    classDef,
    prevLevel >= (classDef?.subclassLevel ?? 3) ? subclassDef : undefined,
    prevLevel,
    classId,
    prevLevel >= (classDef?.subclassLevel ?? 3) ? subclassId : undefined,
  );
  const nextCantrips = getClassCantripsAtLevel(
    classDef,
    nextLevel >= (classDef?.subclassLevel ?? 3) ? subclassDef : undefined,
    nextLevel,
    classId,
    nextLevel >= (classDef?.subclassLevel ?? 3) ? subclassId : undefined,
  );
  const newCantripsAllowed = Math.max(0, nextCantrips - prevCantrips);

  if (model === 'spellbook') {
    const newLeveledSpellsAllowed = prevLevel <= 0 ? 6 : Math.max(0, (nextLevel - prevLevel) * 2);
    return {
      model,
      newCantripsAllowed,
      newLeveledSpellsAllowed,
      canReplaceKnownSpell: false,
    };
  }

  if (model === 'known') {
    const prevKnown =
      getClassKnownLeveledAtLevel(
        classDef,
        prevLevel >= (classDef?.subclassLevel ?? 3) ? subclassDef : undefined,
        prevLevel,
        edition,
        classId,
        prevLevel >= (classDef?.subclassLevel ?? 3) ? subclassId : undefined,
      ) ?? 0;
    const nextKnown =
      getClassKnownLeveledAtLevel(
        classDef,
        nextLevel >= (classDef?.subclassLevel ?? 3) ? subclassDef : undefined,
        nextLevel,
        edition,
        classId,
        nextLevel >= (classDef?.subclassLevel ?? 3) ? subclassId : undefined,
      ) ?? 0;
    return {
      model,
      newCantripsAllowed,
      newLeveledSpellsAllowed: Math.max(0, nextKnown - prevKnown),
      canReplaceKnownSpell: prevLevel >= 1 && nextKnown > 0,
    };
  }

  return {
    model,
    newCantripsAllowed,
    newLeveledSpellsAllowed: null,
    canReplaceKnownSpell: false,
  };
}

function collectSpellMentionsFromEntries(entries: readonly EntryNode[], out: Set<string>): void {
  const tagRegex = /\{@spell\s+([^|}]+)(?:\|[^}]*)?\}/gi;
  const walk = (node: unknown): void => {
    if (typeof node === 'string') {
      let m: RegExpExecArray | null = tagRegex.exec(node);
      while (m !== null) {
        if (m[1]) {
          out.add(canonicalSpellKey(m[1]));
        }
        m = tagRegex.exec(node);
      }
      return;
    }
    if (Array.isArray(node)) {
      for (const child of node) walk(child);
      return;
    }
    if (typeof node === 'object' && node !== null) {
      for (const val of Object.values(node)) walk(val);
    }
  };
  walk(entries);
}

function collectItemGrantedSpellNames(
  character: CharacterRecord,
  ctx: CompendiumContext,
): Set<string> {
  const granted = new Set<string>();
  for (const inv of character.choices.inventory) {
    if (!inv.equipped && !inv.attuned) continue;
    const itemDef: CompendiumItem | undefined = inv.itemId ? ctx.items[inv.itemId] : undefined;
    if (itemDef) {
      if (itemDef.attunement && !inv.attuned) continue;
      collectSpellMentionsFromEntries(itemDef.entries, granted);
    }
    const lowerItemName = inv.name.trim().toLowerCase();
    if (lowerItemName.includes('hat of disguise')) {
      granted.add('disguise self');
    }
  }
  for (const customItem of character.custom.items) {
    collectSpellMentionsFromEntries(customItem.entries, granted);
  }
  return granted;
}

export interface CharacterSpellQuota {
  hasKnownLimit: boolean;
  maxCantrips: number | null;
  maxKnownLeveled: number | null;
  currentCantrips: number;
  currentKnownLeveled: number;
  bonusGrantedSpellNames: Set<string>;
}

/**
 * Computes the character's current and maximum allowed Cantrips and Known Leveled Spells
 * across all classes, accounting for subclass bonus spells and equipped/attuned item-granted spells.
 */
export function computeCharacterSpellQuota(
  character: CharacterRecord,
  ctx: CompendiumContext,
  spellsById: ReadonlyMap<string, CompendiumSpell>,
): CharacterSpellQuota {
  let totalMaxCantrips = 0;
  let totalMaxKnownLeveled = 0;
  let anyCaster = false;
  let anyUncappedLeveled = false;

  const bonusSpellIds = new Set<string>();

  for (const clsChoice of character.choices.classes) {
    const clsDef = ctx.classes[clsChoice.classId];
    const subDef = clsChoice.subclassId ? ctx.subclasses[clsChoice.subclassId] : undefined;
    const model = getClassSpellModel(clsDef, subDef, clsChoice.classId, clsChoice.subclassId);
    if (model === 'none') continue;

    anyCaster = true;
    totalMaxCantrips += getClassCantripsAtLevel(
      clsDef,
      subDef,
      clsChoice.level,
      clsChoice.classId,
      clsChoice.subclassId,
    );

    if (model === 'known') {
      totalMaxKnownLeveled +=
        getClassKnownLeveledAtLevel(
          clsDef,
          subDef,
          clsChoice.level,
          character.edition,
          clsChoice.classId,
          clsChoice.subclassId,
        ) ?? 0;
    } else {
      anyUncappedLeveled = true;
    }

    if (subDef?.bonusSpells) {
      for (const [lvlStr, ids] of Object.entries(subDef.bonusSpells)) {
        const reqLvl = Number(lvlStr);
        if (Number.isFinite(reqLvl) && reqLvl <= clsChoice.level) {
          for (const id of ids) bonusSpellIds.add(id);
        }
      }
    }
  }

  const bonusGrantedSpellNames = collectItemGrantedSpellNames(character, ctx);
  for (const bId of bonusSpellIds) {
    const sp = spellsById.get(bId) ?? ctx.spells[bId];
    if (sp) {
      bonusGrantedSpellNames.add(canonicalSpellKey(sp.name));
    } else {
      const parsed = parseBonusSpellRef(bId);
      if (parsed.nameKey) {
        bonusGrantedSpellNames.add(parsed.nameKey);
      }
    }
  }

  const activeKnownIds =
    character.choices.knownSpellIds ?? character.choices.preparedSpellIds;

  const seenCantripNames = new Set<string>();
  const seenLeveledNames = new Set<string>();
  let activeBonusCantrips = 0;
  let activeBonusLeveled = 0;

  for (const id of activeKnownIds) {
    const sp = spellsById.get(id) ?? ctx.spells[id];
    if (!sp) {
      // Unresolved spell ID (e.g. non-SRD spell before full pack is loaded):
      // still count toward known leveled spells so quotas are never undercounted.
      const fallbackKey = canonicalSpellKey(
        id.replace(/_[a-z0-9]+$/i, '').replace(/-/g, ' '),
      );
      if (!seenLeveledNames.has(fallbackKey)) {
        seenLeveledNames.add(fallbackKey);
        if (bonusGrantedSpellNames.has(fallbackKey) || bonusSpellIds.has(id)) {
          activeBonusLeveled += 1;
        }
      }
      continue;
    }
    const key = canonicalSpellKey(sp.name);
    if (sp.level === 0) {
      if (!seenCantripNames.has(key)) {
        seenCantripNames.add(key);
        if (bonusGrantedSpellNames.has(key) || bonusSpellIds.has(id)) {
          activeBonusCantrips += 1;
        }
      }
    } else {
      if (!seenLeveledNames.has(key)) {
        seenLeveledNames.add(key);
        if (bonusGrantedSpellNames.has(key) || bonusSpellIds.has(id)) {
          activeBonusLeveled += 1;
        }
      }
    }
  }

  if (!anyCaster) {
    return {
      hasKnownLimit: false,
      maxCantrips: null,
      maxKnownLeveled: null,
      currentCantrips: seenCantripNames.size,
      currentKnownLeveled: seenLeveledNames.size,
      bonusGrantedSpellNames,
    };
  }

  return {
    hasKnownLimit: !anyUncappedLeveled,
    maxCantrips: totalMaxCantrips + activeBonusCantrips,
    maxKnownLeveled: anyUncappedLeveled
      ? null
      : totalMaxKnownLeveled + activeBonusLeveled,
    currentCantrips: seenCantripNames.size,
    currentKnownLeveled: seenLeveledNames.size,
    bonusGrantedSpellNames,
  };
}
