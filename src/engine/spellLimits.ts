import type {
  AbilityKey,
  CharacterRecord,
  CompendiumClass,
  CompendiumItem,
  CompendiumSpell,
  CompendiumSubclass,
  Edition,
  ItemGrantedSpell,
} from '@/db/schemas';
import type { CompendiumContext } from '@/engine/compendiumContext';

export type ClassSpellModel =
  | 'known'
  | 'spellbook'
  | 'prepared-all'
  | 'prepared-table'
  | 'none';

export interface SpellSwapRule {
  trigger: 'levelUp' | 'longRest' | 'none';
  maxSwaps: number | 'all';
  cantripSwapOnLevelUp: boolean;
  cantripSwapOnLongRest: boolean;
}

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
const PREPARED_FULL_2024 = [
  0, 4, 5, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 17, 18, 18, 19, 20, 21, 22,
] as const;
const PREPARED_WIZARD_2024 = [
  0, 4, 5, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 18, 19, 21, 22, 23, 24, 25,
] as const;
const KNOWN_SORCERER_2014 = [
  0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 12, 13, 13, 14, 14, 15, 15, 15, 15,
] as const;
const PREPARED_SORCERER_2024 = [
  0, 2, 4, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 17, 18, 18, 19, 20, 21, 22,
] as const;
const KNOWN_WARLOCK = [
  0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15,
] as const;
const KNOWN_RANGER_2014 = [
  0, 0, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11,
] as const;
const PREPARED_HALF_2024 = [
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

export interface ResolveBonusSpellOptions {
  /**
   * When true, permits falling back across editions (Campaign / Homebrew compatibility).
   * Defaults to false (Strict RAW: never silently mix 2014 and 2024 spells).
   */
  allowCrossEdition?: boolean;
}

export interface BonusSpellResolutionResult {
  spell: CompendiumSpell | null;
  rawRef: string;
  editionMismatch: boolean;
  error?: string;
}

export function resolveBonusSpellRefDetailed(
  rawRef: string,
  spellsById: ReadonlyMap<string, CompendiumSpell>,
  spellsByName: ReadonlyMap<string, CompendiumSpell[]>,
  preferredEdition?: Edition,
  options: ResolveBonusSpellOptions = {},
): BonusSpellResolutionResult {
  const trimmed = rawRef.trim();
  const allowCrossEdition = options.allowCrossEdition === true;

  if (!trimmed) {
    return { spell: null, rawRef, editionMismatch: false, error: 'Empty spell reference' };
  }

  const exact = spellsById.get(trimmed);
  if (exact) {
    if (preferredEdition && !allowCrossEdition && exact.edition !== preferredEdition) {
      return {
        spell: null,
        rawRef: trimmed,
        editionMismatch: true,
        error: `Spell "${exact.name}" (${exact.id}) belongs to ${exact.edition}, not ${preferredEdition}`,
      };
    }
    return { spell: exact, rawRef: trimmed, editionMismatch: false };
  }

  const { nameKey, sourceHint } = parseBonusSpellRef(trimmed);
  const candidates = spellsByName.get(nameKey);
  if (!candidates || candidates.length === 0) {
    return {
      spell: null,
      rawRef: trimmed,
      editionMismatch: false,
      error: `Unresolved spell reference "${trimmed}"`,
    };
  }

  if (sourceHint) {
    const bySource = candidates.find(
      (sp) =>
        sp.source.trim().toLowerCase() === sourceHint ||
        sp.originId?.split(':')[0]?.trim().toLowerCase() === sourceHint ||
        sp.id.endsWith(`_${sourceHint}`),
    );
    if (bySource) {
      if (preferredEdition && !allowCrossEdition && bySource.edition !== preferredEdition) {
        return {
          spell: null,
          rawRef: trimmed,
          editionMismatch: true,
          error: `Referenced spell "${trimmed}" resolves to ${bySource.edition}, conflicting with ${preferredEdition}`,
        };
      }
      return { spell: bySource, rawRef: trimmed, editionMismatch: false };
    }
  }

  if (preferredEdition) {
    const editionMatches = candidates.filter((sp) => sp.edition === preferredEdition);
    if (editionMatches.length > 0) {
      const coreSource = preferredEdition === '2024' ? 'xphb' : 'phb';
      const preferred =
        editionMatches.find(
          (sp) =>
            sp.source.trim().toLowerCase() === coreSource ||
            sp.id.endsWith(`_${coreSource}`),
        ) ??
        editionMatches[0] ??
        null;
      return { spell: preferred, rawRef: trimmed, editionMismatch: false };
    }

    if (!allowCrossEdition) {
      return {
        spell: null,
        rawRef: trimmed,
        editionMismatch: true,
        error: `No ${preferredEdition} edition match for spell "${trimmed}" (found only in ${candidates.map((c) => c.edition).join('/')})`,
      };
    }
  }

  return { spell: candidates[0] ?? null, rawRef: trimmed, editionMismatch: false };
}

export function resolveBonusSpellRef(
  rawRef: string,
  spellsById: ReadonlyMap<string, CompendiumSpell>,
  spellsByName: ReadonlyMap<string, CompendiumSpell[]>,
  preferredEdition?: Edition,
  options: ResolveBonusSpellOptions = {},
): CompendiumSpell | null {
  return resolveBonusSpellRefDetailed(
    rawRef,
    spellsById,
    spellsByName,
    preferredEdition,
    options,
  ).spell;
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

/**
 * Returns whether a class has active Spellcasting / Pact Magic at the given class level and edition.
 * In 2014 (SRD 5.1), Paladin and Ranger do NOT have Spellcasting at level 1 (unlocks at level 2).
 * In 2024 (SRD 5.2.1), Paladin and Ranger have Spellcasting from level 1.
 */
export function hasClassSpellcastingAtLevel(
  classDef: CompendiumClass | undefined,
  subclassDef: CompendiumSubclass | undefined,
  level: number,
  edition: Edition,
  classId?: string,
  subclassId?: string,
): boolean {
  if (level <= 0) return false;
  const clsName = normalizeClassBaseName(classDef, classId);
  if (
    clsName === 'bard' ||
    clsName === 'cleric' ||
    clsName === 'druid' ||
    clsName === 'sorcerer' ||
    clsName === 'warlock' ||
    clsName === 'wizard' ||
    clsName === 'artificer'
  ) {
    return true;
  }
  if (clsName === 'paladin' || clsName === 'ranger') {
    return edition === '2024' ? level >= 1 : level >= 2;
  }
  if (isThirdCasterSub(subclassDef, subclassId) !== null) {
    return level >= (classDef?.subclassLevel ?? 3);
  }
  if (classDef?.casterProgression && classDef.casterProgression !== 'none') {
    if (classDef.casterProgression === 'half') {
      return edition === '2024' ? level >= 1 : level >= 2;
    }
    if (classDef.casterProgression === 'third') {
      return level >= 3;
    }
    return true;
  }
  return false;
}

/**
 * Returns the maximum spell level a specific class can prepare or learn at its own class level
 * (critical for multiclassing: a Wizard 3 / Paladin 5 can only prepare up to 2nd-level Wizard
 * spells and 2nd-level Paladin spells, even though combined slots reach 3rd level).
 */
export function getMaxSpellLevelForClass(
  classDef: CompendiumClass | undefined,
  subclassDef: CompendiumSubclass | undefined,
  classLevel: number,
  edition: Edition,
  classId?: string,
  subclassId?: string,
): number {
  const clamped = Math.max(0, Math.min(20, Math.floor(classLevel)));
  if (!hasClassSpellcastingAtLevel(classDef, subclassDef, clamped, edition, classId, subclassId)) {
    return 0;
  }
  const clsName = normalizeClassBaseName(classDef, classId);
  if (
    clsName === 'bard' ||
    clsName === 'cleric' ||
    clsName === 'druid' ||
    clsName === 'sorcerer' ||
    clsName === 'wizard' ||
    classDef?.casterProgression === 'full'
  ) {
    return Math.min(9, Math.ceil(clamped / 2));
  }
  if (clsName === 'warlock' || classDef?.casterProgression === 'pact') {
    // Pact Magic caps at 5th level slots (Mystic Arcanum grants 6th..9th separately at 11/13/15/17)
    if (clamped >= 17) return 9;
    if (clamped >= 15) return 8;
    if (clamped >= 13) return 7;
    if (clamped >= 11) return 6;
    return Math.min(5, Math.ceil(clamped / 2));
  }
  if (
    clsName === 'paladin' ||
    clsName === 'ranger' ||
    clsName === 'artificer' ||
    classDef?.casterProgression === 'half'
  ) {
    return Math.min(5, Math.ceil(clamped / 4));
  }
  if (isThirdCasterSub(subclassDef, subclassId) !== null || classDef?.casterProgression === 'third') {
    if (clamped >= 19) return 4;
    if (clamped >= 13) return 3;
    if (clamped >= 7) return 2;
    return clamped >= 3 ? 1 : 0;
  }
  return 0;
}

export function getClassSpellModel(
  classDef: CompendiumClass | undefined,
  subclassDef: CompendiumSubclass | undefined,
  edition: Edition = '2014',
  classId?: string,
  subclassId?: string,
): ClassSpellModel {
  const clsName = normalizeClassBaseName(classDef, classId);
  if (clsName === 'wizard') return 'spellbook';

  if (edition === '2024') {
    if (
      clsName === 'bard' ||
      clsName === 'sorcerer' ||
      clsName === 'warlock' ||
      clsName === 'ranger' ||
      clsName === 'cleric' ||
      clsName === 'druid' ||
      clsName === 'paladin'
    ) {
      return 'prepared-table';
    }
    if (clsName === 'artificer') return 'prepared-all';
    if (isThirdCasterSub(subclassDef, subclassId) !== null) {
      return 'prepared-table';
    }
  } else {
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
  }

  if (classDef?.casterProgression && classDef.casterProgression !== 'none') {
    return edition === '2024' ? 'prepared-table' : 'prepared-all';
  }
  return 'none';
}

export function getClassSpellSwapRule(
  classDef: CompendiumClass | undefined,
  subclassDef: CompendiumSubclass | undefined,
  edition: Edition,
  classId?: string,
  subclassId?: string,
): SpellSwapRule {
  const clsName = normalizeClassBaseName(classDef, classId);
  if (edition === '2024') {
    if (clsName === 'cleric' || clsName === 'druid') {
      return {
        trigger: 'longRest',
        maxSwaps: 'all',
        cantripSwapOnLevelUp: true,
        cantripSwapOnLongRest: false,
      };
    }
    if (clsName === 'wizard') {
      return {
        trigger: 'longRest',
        maxSwaps: 'all',
        cantripSwapOnLevelUp: false,
        cantripSwapOnLongRest: true,
      };
    }
    if (clsName === 'paladin' || clsName === 'ranger') {
      return {
        trigger: 'longRest',
        maxSwaps: 1,
        cantripSwapOnLevelUp: false,
        cantripSwapOnLongRest: false,
      };
    }
    if (
      clsName === 'bard' ||
      clsName === 'sorcerer' ||
      clsName === 'warlock' ||
      isThirdCasterSub(subclassDef, subclassId) !== null
    ) {
      return {
        trigger: 'levelUp',
        maxSwaps: 1,
        cantripSwapOnLevelUp: true,
        cantripSwapOnLongRest: false,
      };
    }
  } else {
    if (
      clsName === 'cleric' ||
      clsName === 'druid' ||
      clsName === 'paladin' ||
      clsName === 'wizard' ||
      clsName === 'artificer'
    ) {
      return {
        trigger: 'longRest',
        maxSwaps: 'all',
        cantripSwapOnLevelUp: false,
        cantripSwapOnLongRest: false,
      };
    }
    if (
      clsName === 'bard' ||
      clsName === 'sorcerer' ||
      clsName === 'warlock' ||
      clsName === 'ranger' ||
      isThirdCasterSub(subclassDef, subclassId) !== null
    ) {
      return {
        trigger: 'levelUp',
        maxSwaps: 1,
        cantripSwapOnLevelUp: false,
        cantripSwapOnLongRest: false,
      };
    }
  }

  return {
    trigger: 'none',
    maxSwaps: 0,
    cantripSwapOnLevelUp: false,
    cantripSwapOnLongRest: false,
  };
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

/**
 * Returns the class-specific prepared/known leveled spell quota for a single class at `level`,
 * accounting for edition (2014 formulas vs 2024 fixed class tables).
 */
export function getClassPreparedOrKnownLimit(
  classDef: CompendiumClass | undefined,
  subclassDef: CompendiumSubclass | undefined,
  level: number,
  edition: Edition,
  abilityMod = 0,
  classId?: string,
  subclassId?: string,
): number | null {
  const clamped = Math.max(0, Math.min(20, Math.floor(level)));
  if (clamped <= 0) return 0;
  if (!hasClassSpellcastingAtLevel(classDef, subclassDef, clamped, edition, classId, subclassId)) {
    return 0;
  }

  const clsName = normalizeClassBaseName(classDef, classId);
  if (edition === '2024') {
    switch (clsName) {
      case 'bard':
      case 'cleric':
      case 'druid':
        return PREPARED_FULL_2024[clamped] ?? 0;
      case 'wizard':
        return PREPARED_WIZARD_2024[clamped] ?? 0;
      case 'sorcerer':
        return PREPARED_SORCERER_2024[clamped] ?? 0;
      case 'warlock':
        return KNOWN_WARLOCK[clamped] ?? 0;
      case 'paladin':
      case 'ranger':
        return PREPARED_HALF_2024[clamped] ?? 0;
      case 'artificer':
        return Math.max(1, Math.floor(clamped / 2) + abilityMod);
      default: {
        const third = isThirdCasterSub(subclassDef, subclassId);
        if (third !== null) {
          return KNOWN_THIRD_CASTER[clamped] ?? 0;
        }
        return null;
      }
    }
  }

  // 2014 Edition (SRD 5.1)
  switch (clsName) {
    case 'bard':
      return KNOWN_BARD_2014[clamped] ?? 0;
    case 'sorcerer':
      return KNOWN_SORCERER_2014[clamped] ?? 0;
    case 'warlock':
      return KNOWN_WARLOCK[clamped] ?? 0;
    case 'ranger':
      return KNOWN_RANGER_2014[clamped] ?? 0;
    case 'cleric':
    case 'druid':
    case 'wizard':
      return Math.max(1, clamped + abilityMod);
    case 'paladin':
      return clamped >= 2 ? Math.max(1, Math.floor(clamped / 2) + abilityMod) : 0;
    case 'artificer':
      return Math.max(1, Math.floor(clamped / 2) + abilityMod);
    default: {
      const third = isThirdCasterSub(subclassDef, subclassId);
      if (third !== null) {
        return KNOWN_THIRD_CASTER[clamped] ?? 0;
      }
      return null;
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
  const clsName = normalizeClassBaseName(classDef, classId);
  if (edition === '2014') {
    if (clsName === 'cleric' || clsName === 'druid' || clsName === 'paladin' || clsName === 'wizard') {
      return null;
    }
  }
  return getClassPreparedOrKnownLimit(
    classDef,
    subclassDef,
    level,
    edition,
    0,
    classId,
    subclassId,
  );
}

export function getWizardSpellbookExpectedSize(wizardLevel: number): number {
  const clamped = Math.max(0, Math.min(20, Math.floor(wizardLevel)));
  if (clamped <= 0) return 0;
  return 6 + (clamped - 1) * 2;
}

/**
 * Resolves the active subclass always-prepared bonus spell map for a class choice.
 * For option-based subclasses like Circle of the Land (`bonusSpellsByOption`),
 * returns ONLY the spells for the character's selected terrain option.
 */
export function getEffectiveSubclassBonusSpells(
  subDef: CompendiumSubclass | undefined,
  character: Pick<CharacterRecord, 'choices'>,
): Record<string, string[]> | undefined {
  if (!subDef) return undefined;
  if (subDef.bonusSpellsByOption && Object.keys(subDef.bonusSpellsByOption).length > 0) {
    const selections = character.choices.selections;
    // Look up selected terrain option from any feature choiceSpec on this subclass or land selection keys
    let chosenOption: string | undefined;
    for (const feats of Object.values(subDef.featuresByLevel)) {
      for (const feat of feats) {
        if (!feat.choiceSpec) continue;
        const vals = selections[feat.choiceSpec.id];
        if (vals && vals.length > 0 && vals[0]) {
          if (subDef.bonusSpellsByOption[vals[0]]) {
            chosenOption = vals[0];
            break;
          }
          const lowerVal = vals[0].trim().toLowerCase();
          const matchedKey = Object.keys(subDef.bonusSpellsByOption).find(
            (k) => k.trim().toLowerCase() === lowerVal,
          );
          if (matchedKey) {
            chosenOption = matchedKey;
            break;
          }
        }
      }
      if (chosenOption) break;
    }
    if (!chosenOption) {
      for (const fallbackKey of [`${subDef.id}_land_l2`, `${subDef.id}_land_l3`]) {
        const val = selections[fallbackKey]?.[0];
        if (val && subDef.bonusSpellsByOption[val]) {
          chosenOption = val;
          break;
        }
      }
    }
    return chosenOption ? subDef.bonusSpellsByOption[chosenOption] : undefined;
  }
  return subDef.bonusSpells;
}

/**
 * Returns canonical lowercase spell names added to a class's selectable spell list
 * via subclass `expandedSpells` (e.g. 2014 The Fiend Warlock) up to `maxSpellLevel`.
 */
export function getEffectiveSubclassExpandedSpellNames(
  subDef: CompendiumSubclass | undefined,
  maxSpellLevel = 9,
): Set<string> {
  const names = new Set<string>();
  if (!subDef?.expandedSpells) return names;
  for (const [lvlStr, refs] of Object.entries(subDef.expandedSpells)) {
    const spellLvl = Number(lvlStr.replace(/^s/i, ''));
    if (Number.isFinite(spellLvl) && spellLvl <= maxSpellLevel) {
      for (const rawRef of refs) {
        const parsed = parseBonusSpellRef(rawRef);
        if (parsed.nameKey) {
          names.add(parsed.nameKey);
        }
      }
    }
  }
  return names;
}

/**
 * Returns SRD 5.2.1 (2024) class feature always-prepared spells by class name & level.
 */
export function getAlwaysPreparedClassFeatureSpellNames(
  classDef: CompendiumClass | undefined,
  classLevel: number,
  edition: Edition,
  classId?: string,
): string[] {
  if (edition !== '2024' || classLevel <= 0) return [];
  const clsName = normalizeClassBaseName(classDef, classId);
  const out: string[] = [];
  if (clsName === 'druid' && classLevel >= 1) {
    out.push('speak with animals');
  }
  if (clsName === 'ranger' && classLevel >= 1) {
    out.push("hunter's mark");
  }
  if (clsName === 'paladin') {
    if (classLevel >= 2) out.push('divine smite');
    if (classLevel >= 5) out.push('find steed');
  }
  if (clsName === 'warlock' && classLevel >= 9) {
    out.push('contact other plane');
  }
  return out;
}

/**
 * Checks RAW ritual casting eligibility for a character in 2014 (SRD 5.1) vs 2024 (SRD 5.2.1).
 * - `prepared`: 2024 allows any caster to ritual-cast any prepared ritual spell;
 *   2014 restricts ritual casting to Bard, Cleric, Druid, and Wizard.
 * - `unpreparedFromBook`: Wizard ONLY (Ritual Casting / Ritual Adept) in both editions.
 */
export function getCharacterRitualCapabilities(
  character: CharacterRecord,
  ctx: CompendiumContext,
): { canCastPreparedRitual: boolean; canCastUnpreparedRitual: boolean } {
  let hasWizard = false;
  let has2014RitualClass = false;
  let hasAnyCaster = false;

  for (const clsChoice of character.choices.classes) {
    const clsDef = ctx.classes[clsChoice.classId];
    const subDef = clsChoice.subclassId ? ctx.subclasses[clsChoice.subclassId] : undefined;
    if (
      !hasClassSpellcastingAtLevel(
        clsDef,
        subDef,
        clsChoice.level,
        character.edition,
        clsChoice.classId,
        clsChoice.subclassId,
      )
    ) {
      continue;
    }
    hasAnyCaster = true;
    const clsName = normalizeClassBaseName(clsDef, clsChoice.classId);
    if (clsName === 'wizard') {
      hasWizard = true;
      has2014RitualClass = true;
    } else if (clsName === 'bard' || clsName === 'cleric' || clsName === 'druid') {
      has2014RitualClass = true;
    }
  }

  return {
    canCastPreparedRitual:
      character.edition === '2024' ? hasAnyCaster : has2014RitualClass,
    canCastUnpreparedRitual: hasWizard,
  };
}

export interface LevelUpSpellDelta {
  model: ClassSpellModel;
  newCantripsAllowed: number;
  /**
   * Exact number of new leveled spells (1st+) granted by this level-up,
   * or `null` for 2014 `prepared-all` casters (Cleric/Druid/Paladin/Artificer)
   * who prepare freely from their full class list.
   */
  newLeveledSpellsAllowed: number | null;
  canReplaceKnownSpell: boolean;
  swapRule: SpellSwapRule;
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
  const model = getClassSpellModel(classDef, subclassDef, edition, classId, subclassId);
  const swapRule = getClassSpellSwapRule(classDef, subclassDef, edition, classId, subclassId);

  if (
    model === 'none' ||
    !hasClassSpellcastingAtLevel(classDef, subclassDef, nextLevel, edition, classId, subclassId)
  ) {
    return {
      model: 'none',
      newCantripsAllowed: 0,
      newLeveledSpellsAllowed: 0,
      canReplaceKnownSpell: false,
      swapRule,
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
      swapRule,
    };
  }

  if (model === 'known' || model === 'prepared-table') {
    const prevKnown =
      getClassPreparedOrKnownLimit(
        classDef,
        prevLevel >= (classDef?.subclassLevel ?? 3) ? subclassDef : undefined,
        prevLevel,
        edition,
        0,
        classId,
        prevLevel >= (classDef?.subclassLevel ?? 3) ? subclassId : undefined,
      ) ?? 0;
    const nextKnown =
      getClassPreparedOrKnownLimit(
        classDef,
        nextLevel >= (classDef?.subclassLevel ?? 3) ? subclassDef : undefined,
        nextLevel,
        edition,
        0,
        classId,
        nextLevel >= (classDef?.subclassLevel ?? 3) ? subclassId : undefined,
      ) ?? 0;
    return {
      model,
      newCantripsAllowed,
      newLeveledSpellsAllowed: Math.max(0, nextKnown - prevKnown),
      canReplaceKnownSpell:
        prevLevel >= 1 && nextKnown > 0 && swapRule.trigger === 'levelUp',
      swapRule,
    };
  }

  return {
    model,
    newCantripsAllowed,
    newLeveledSpellsAllowed: null,
    canReplaceKnownSpell: false,
    swapRule,
  };
}

export interface ActiveItemGrantedSpell extends ItemGrantedSpell {
  itemId: string;
  itemName: string;
  attuned: boolean;
}

/**
 * Collects structured item-granted spells from equipped/attuned items using
 * explicit `CompendiumItem.grantedSpells` metadata (never prose regex scanning).
 */
export function collectActiveItemGrantedSpells(
  character: CharacterRecord,
  ctx: CompendiumContext,
): ActiveItemGrantedSpell[] {
  const out: ActiveItemGrantedSpell[] = [];
  for (const inv of character.choices.inventory) {
    if ((!inv.equipped && !inv.attuned) || inv.quantity <= 0) continue;
    const itemDef: CompendiumItem | undefined = inv.itemId ? ctx.items[inv.itemId] : undefined;
    if (!itemDef?.grantedSpells || itemDef.grantedSpells.length === 0) continue;
    if (itemDef.attunement && !inv.attuned) continue;
    for (const gs of itemDef.grantedSpells) {
      if (gs.requiresAttunement && !inv.attuned) continue;
      out.push({
        ...gs,
        itemId: itemDef.id,
        itemName: inv.name || itemDef.name,
        attuned: Boolean(inv.attuned),
      });
    }
  }
  return out;
}

export interface ClassSpellQuota {
  classId: string;
  className: string;
  level: number;
  edition: Edition;
  model: ClassSpellModel;
  spellcastingAbility?: AbilityKey;
  maxSpellLevel: number;
  maxCantrips: number;
  maxPreparedOrKnown: number | null;
  spellbookExpectedSize: number | null;
  alwaysPreparedSpellNames: string[];
  swapRule: SpellSwapRule;
}

export interface CharacterSpellQuota {
  hasKnownLimit: boolean;
  maxCantrips: number | null;
  maxKnownLeveled: number | null;
  /** Maximum leveled spells that may be prepared (for spellbook / prepared casters). */
  maxPreparedLeveled: number | null;
  currentCantrips: number;
  currentKnownLeveled: number;
  currentPreparedLeveled: number;
  /** Number of non-bonus leveled spells counted against core class known/spellbook quotas. */
  currentNonBonusLeveled: number;
  /** Number of non-bonus leveled spells currently prepared. */
  currentPreparedNonBonusLeveled: number;
  bonusGrantedSpellNames: Set<string>;
  /** Independent per-class quotas (never collapsed across multiclasses). */
  perClass: ClassSpellQuota[];
  /** Structured item-granted spells (charges, attunement, recharge). */
  itemGrantedSpells: ActiveItemGrantedSpell[];
  /** Any unresolved or cross-edition bonus spell references detected. */
  unresolvedBonusRefs: BonusSpellResolutionResult[];
}

/**
 * Computes independent per-class and aggregate spell quotas across all classes,
 * strictly separating always-prepared bonus spells and item-granted spells from
 * core class preparation/known limits.
 */
export function computeCharacterSpellQuota(
  character: CharacterRecord,
  ctx: CompendiumContext,
  spellsById: ReadonlyMap<string, CompendiumSpell>,
  abilityModifiers?: Partial<Record<AbilityKey, number>>,
): CharacterSpellQuota {
  const allowCrossEdition = character.rulesConfig.rulesMode === 'homebrew' || character.rulesConfig.rulesMode === 'campaign';
  const spellsByName = buildSpellNameIndex(spellsById.values());

  let totalMaxCantrips = 0;
  let totalMaxKnownLeveled = 0;
  let totalMaxPreparedLeveled = 0;
  let anyCaster = false;
  let anyUncappedKnownLeveled = false;
  let anyPreparedCap = false;
  let anyUncappedPrepared = false;

  const bonusSpellIds = new Set<string>();
  const bonusGrantedSpellNames = new Set<string>();
  const perClass: ClassSpellQuota[] = [];
  const unresolvedBonusRefs: BonusSpellResolutionResult[] = [];

  for (const clsChoice of character.choices.classes) {
    const clsDef = ctx.classes[clsChoice.classId];
    const subDef = clsChoice.subclassId ? ctx.subclasses[clsChoice.subclassId] : undefined;
    const model = getClassSpellModel(
      clsDef,
      subDef,
      character.edition,
      clsChoice.classId,
      clsChoice.subclassId,
    );
    if (
      model === 'none' ||
      !hasClassSpellcastingAtLevel(
        clsDef,
        subDef,
        clsChoice.level,
        character.edition,
        clsChoice.classId,
        clsChoice.subclassId,
      )
    ) {
      continue;
    }

    anyCaster = true;

    const abilityKey =
      clsDef?.spellcastingAbility ??
      (isThirdCasterSub(subDef, clsChoice.subclassId) !== null ? 'int' : undefined);
    const abMod =
      abilityKey !== undefined
        ? (abilityModifiers?.[abilityKey] ??
          Math.floor((character.choices.baseAbilities[abilityKey] - 10) / 2))
        : 0;

    let classMaxCantrips = getClassCantripsAtLevel(
      clsDef,
      subDef,
      clsChoice.level,
      clsChoice.classId,
      clsChoice.subclassId,
    );

    // 2024 Cleric Thaumaturge & 2024 Druid Magician grant +1 extra cantrip
    if (character.edition === '2024') {
      const clsLower = normalizeClassBaseName(clsDef, clsChoice.classId);
      if (clsLower === 'cleric') {
        const divineOrder =
          character.choices.selections[`${clsChoice.classId}_divine_order_l1`] ?? [];
        if (divineOrder.some((v) => v.trim().toLowerCase() === 'thaumaturge')) {
          classMaxCantrips += 1;
        }
      } else if (clsLower === 'druid') {
        const primalOrder =
          character.choices.selections[`${clsChoice.classId}_primal_order_l1`] ?? [];
        if (primalOrder.some((v) => v.trim().toLowerCase() === 'magician')) {
          classMaxCantrips += 1;
        }
      }
    }

    const classMaxPreparedOrKnown = getClassPreparedOrKnownLimit(
      clsDef,
      subDef,
      clsChoice.level,
      character.edition,
      abMod,
      clsChoice.classId,
      clsChoice.subclassId,
    );
    const maxSpellLevel = getMaxSpellLevelForClass(
      clsDef,
      subDef,
      clsChoice.level,
      character.edition,
      clsChoice.classId,
      clsChoice.subclassId,
    );
    const swapRule = getClassSpellSwapRule(
      clsDef,
      subDef,
      character.edition,
      clsChoice.classId,
      clsChoice.subclassId,
    );

    const classAlwaysPrepared: string[] = [];

    // 2024 SRD 5.2.1 always-prepared class feature spells (Druid, Ranger, Paladin, Warlock)
    for (const alwaysName of getAlwaysPreparedClassFeatureSpellNames(
      clsDef,
      clsChoice.level,
      character.edition,
      clsChoice.classId,
    )) {
      bonusGrantedSpellNames.add(alwaysName);
      classAlwaysPrepared.push(alwaysName);
    }

    const effectiveSubBonus = getEffectiveSubclassBonusSpells(subDef, character);
    if (effectiveSubBonus) {
      for (const [lvlStr, refs] of Object.entries(effectiveSubBonus)) {
        const reqLvl = Number(lvlStr);
        if (Number.isFinite(reqLvl) && reqLvl <= clsChoice.level) {
          for (const rawRef of refs) {
            const res = resolveBonusSpellRefDetailed(
              rawRef,
              spellsById,
              spellsByName,
              character.edition,
              { allowCrossEdition },
            );
            if (res.spell) {
              bonusSpellIds.add(res.spell.id);
              const canon = canonicalSpellKey(res.spell.name);
              bonusGrantedSpellNames.add(canon);
              classAlwaysPrepared.push(canon);
            } else {
              unresolvedBonusRefs.push(res);
              if (allowCrossEdition) {
                const parsed = parseBonusSpellRef(rawRef);
                if (parsed.nameKey) {
                  bonusGrantedSpellNames.add(parsed.nameKey);
                  classAlwaysPrepared.push(parsed.nameKey);
                }
              }
            }
          }
        }
      }
    }

    totalMaxCantrips += classMaxCantrips;
    if (model === 'spellbook' || model === 'prepared-all') {
      // Wizard spellbook (can copy scrolls) and 2014 prepared-all casters have no upper "known" cap
      anyUncappedKnownLeveled = true;
    } else if (classMaxPreparedOrKnown !== null) {
      totalMaxKnownLeveled += classMaxPreparedOrKnown;
    } else {
      anyUncappedKnownLeveled = true;
    }

    if (classMaxPreparedOrKnown !== null) {
      anyPreparedCap = true;
      totalMaxPreparedLeveled += classMaxPreparedOrKnown;
    } else {
      anyUncappedPrepared = true;
    }

    perClass.push({
      classId: clsChoice.classId,
      className: clsDef?.name ?? clsChoice.classId,
      level: clsChoice.level,
      edition: character.edition,
      model,
      spellcastingAbility: abilityKey,
      maxSpellLevel,
      maxCantrips: classMaxCantrips,
      maxPreparedOrKnown: classMaxPreparedOrKnown,
      spellbookExpectedSize:
        model === 'spellbook' ? getWizardSpellbookExpectedSize(clsChoice.level) : null,
      alwaysPreparedSpellNames: Array.from(new Set(classAlwaysPrepared)),
      swapRule,
    });
  }

  const itemGrantedSpells = collectActiveItemGrantedSpells(character, ctx);
  const seenItemSpellKeys = new Set<string>();
  for (const gs of itemGrantedSpells) {
    const key = canonicalSpellKey(gs.spellName);
    seenItemSpellKeys.add(key);
    bonusGrantedSpellNames.add(key);
  }

  // Imported racial / feat bonus spells and item-granted spells never count against class quotas
  for (const id of character.choices.selections['bonus:spells'] ?? []) {
    bonusSpellIds.add(id);
    const sp = spellsById.get(id) ?? ctx.spells[id];
    bonusGrantedSpellNames.add(
      canonicalSpellKey(sp ? sp.name : id.replace(/_[a-z0-9]+$/i, '').replace(/-/g, ' ')),
    );
  }
  for (const id of character.choices.selections['item:spells'] ?? []) {
    bonusSpellIds.add(id);
    const sp = spellsById.get(id) ?? ctx.spells[id];
    const displayName = sp
      ? sp.name
      : id
          .replace(/_[a-z0-9]+$/i, '')
          .replace(/-/g, ' ')
          .replace(/\b\w/g, (c) => c.toUpperCase());
    const key = canonicalSpellKey(displayName);
    bonusGrantedSpellNames.add(key);
    if (!seenItemSpellKeys.has(key)) {
      seenItemSpellKeys.add(key);
      itemGrantedSpells.push({
        spellName: displayName,
        castMode: 'limited',
        itemId: id,
        itemName: 'Magic Item',
        attuned: true,
      });
    }
  }

  // Species innate cantrips (e.g. High Elf Cantrip, Forest Gnome, Tiefling, Drow) and Feat innate spells (Fey/Shadow Touched)
  let innateExtraCantrips = 0;
  if (
    ctx.species?.traits.some((t) =>
      /\bcantrip\b|natural illusionist|infernal legacy|drow magic|elven lineage|gnomish lineage|fiendish legacy/i.test(
        t.name,
      ),
    )
  ) {
    innateExtraCantrips += 1;
  }
  const activeFeatIds = new Set<string>();
  if (ctx.background?.originFeatId) activeFeatIds.add(ctx.background.originFeatId);
  for (const [selKey, selVals] of Object.entries(character.choices.selections)) {
    if (selKey === 'species:originFeat' || selKey === 'import:feats' || selKey.startsWith('asi:')) {
      for (const tok of selVals) {
        if (tok.startsWith('feat:')) activeFeatIds.add(tok.slice(5));
        else if (selKey === 'species:originFeat') activeFeatIds.add(tok);
      }
    }
  }
  for (const fid of activeFeatIds) {
    const featName = (ctx.feats[fid]?.name ?? fid).toLowerCase();
    if (featName.includes('fey touched') || featName.includes('fey-touched')) {
      bonusGrantedSpellNames.add('misty step');
    } else if (featName.includes('shadow touched') || featName.includes('shadow-touched')) {
      bonusGrantedSpellNames.add('invisibility');
    } else if (featName.includes('magic initiate') || featName.includes('magic-initiate')) {
      innateExtraCantrips += 2;
    } else if (featName.includes('telekinetic')) {
      bonusGrantedSpellNames.add('mage hand');
    } else if (featName.includes('telepathic')) {
      bonusGrantedSpellNames.add('detect thoughts');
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

  const seenPreparedLeveledNames = new Set<string>();
  let activePreparedBonusLeveled = 0;
  for (const id of character.choices.preparedSpellIds) {
    const sp = spellsById.get(id) ?? ctx.spells[id];
    if (!sp) {
      const fallbackKey = canonicalSpellKey(
        id.replace(/_[a-z0-9]+$/i, '').replace(/-/g, ' '),
      );
      if (!seenPreparedLeveledNames.has(fallbackKey)) {
        seenPreparedLeveledNames.add(fallbackKey);
        if (bonusGrantedSpellNames.has(fallbackKey) || bonusSpellIds.has(id)) {
          activePreparedBonusLeveled += 1;
        }
      }
      continue;
    }
    if (sp.level === 0) continue;
    const key = canonicalSpellKey(sp.name);
    if (!seenPreparedLeveledNames.has(key)) {
      seenPreparedLeveledNames.add(key);
      if (bonusGrantedSpellNames.has(key) || bonusSpellIds.has(id)) {
        activePreparedBonusLeveled += 1;
      }
    }
  }

  const currentNonBonusLeveled = Math.max(0, seenLeveledNames.size - activeBonusLeveled);
  const currentPreparedNonBonusLeveled = Math.max(
    0,
    seenPreparedLeveledNames.size - activePreparedBonusLeveled,
  );

  if (!anyCaster) {
    return {
      hasKnownLimit: false,
      maxCantrips: null,
      maxKnownLeveled: null,
      maxPreparedLeveled: null,
      currentCantrips: seenCantripNames.size,
      currentKnownLeveled: seenLeveledNames.size,
      currentPreparedLeveled: seenPreparedLeveledNames.size,
      currentNonBonusLeveled,
      currentPreparedNonBonusLeveled,
      bonusGrantedSpellNames,
      perClass,
      itemGrantedSpells,
      unresolvedBonusRefs,
    };
  }

  const effectiveExtraCantrips = Math.max(activeBonusCantrips, innateExtraCantrips);

  return {
    hasKnownLimit: !anyUncappedKnownLeveled,
    maxCantrips: totalMaxCantrips + effectiveExtraCantrips,
    maxKnownLeveled: anyUncappedKnownLeveled
      ? null
      : totalMaxKnownLeveled + activeBonusLeveled,
    maxPreparedLeveled:
      anyPreparedCap && !anyUncappedPrepared
        ? totalMaxPreparedLeveled + activePreparedBonusLeveled
        : null,
    currentCantrips: seenCantripNames.size,
    currentKnownLeveled: seenLeveledNames.size,
    currentPreparedLeveled: seenPreparedLeveledNames.size,
    currentNonBonusLeveled,
    currentPreparedNonBonusLeveled,
    bonusGrantedSpellNames,
    perClass,
    itemGrantedSpells,
    unresolvedBonusRefs,
  };
}
