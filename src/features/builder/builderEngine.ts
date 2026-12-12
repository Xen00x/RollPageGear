import { z } from 'zod';
import {
  ABILITY_KEYS,
  AbilityScoresRecordSchema,
  CharacterRecordSchema,
  EditionSchema,
  RulesModeSchema,
  type AbilityKey,
  type AbilityScoresRecord,
  type CharacterClassChoice,
  type CharacterRecord,
  type Edition,
  type InventoryEntry,
  type RulesMode,
} from '@/db/schemas';
import type { CompendiumContext } from '@/engine/compendiumContext';
import {
  checkFeatEligibility,
  checkMulticlassEligibility,
  getRulesMode,
  validateCharacter,
  type FeatSlotKind,
} from '@/engine/characterValidator';
import { computeCharacterSheet } from '@/engine/modifierPipeline';

export const POINT_BUY_BUDGET = 27;
export const POINT_BUY_MIN = 8;
export const POINT_BUY_MAX = 15;
export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8] as const;

const POINT_BUY_COSTS: Readonly<Record<number, number>> = {
  8: 0,
  9: 1,
  10: 2,
  11: 3,
  12: 4,
  13: 5,
  14: 7,
  15: 9,
};

const ABILITY_KEY_SET = new Set<string>(ABILITY_KEYS);

export interface DraftCurrency {
  cp: number;
  sp: number;
  ep: number;
  gp: number;
  pp: number;
}

export const DraftCurrencySchema: z.ZodType<DraftCurrency> = z.object({
  cp: z.number().int().min(0),
  sp: z.number().int().min(0),
  ep: z.number().int().min(0),
  gp: z.number().int().min(0),
  pp: z.number().int().min(0),
});

export interface WizardDraft {
  step: number; // 0..5
  name: string;
  edition: Edition;
  hpMode: 'fixed' | 'rolled';
  abilityGenMethod: 'standardArray' | 'pointBuy' | 'rolled' | 'manual';
  useTashaAbilityRules: boolean;
  rulesMode?: RulesMode;
  speciesId: string | null;
  backgroundId: string | null;
  classId: string | null;
  subclassId?: string;
  baseAbilities: AbilityScoresRecord;
  rolledPool: number[]; // for 'rolled' mode (6 rolls of 4d6kh3)
  selections: Record<string, string[]>;
  preparedSpellIds: string[];
  knownSpellIds?: string[];
  starterItemIds: string[];
  startingCurrency?: DraftCurrency;
  updatedAt: number;
}

export const WizardDraftSchema: z.ZodType<WizardDraft> = z.object({
  step: z.number().int().min(0).max(5),
  name: z.string(),
  edition: EditionSchema,
  hpMode: z.enum(['fixed', 'rolled']),
  abilityGenMethod: z.enum(['standardArray', 'pointBuy', 'rolled', 'manual']),
  useTashaAbilityRules: z.boolean(),
  rulesMode: RulesModeSchema.optional(),
  speciesId: z.string().nullable(),
  backgroundId: z.string().nullable(),
  classId: z.string().nullable(),
  subclassId: z.string().optional(),
  baseAbilities: AbilityScoresRecordSchema,
  rolledPool: z.array(z.number().int()),
  selections: z.record(z.string(), z.array(z.string())),
  preparedSpellIds: z.array(z.string()),
  knownSpellIds: z.array(z.string()).optional(),
  starterItemIds: z.array(z.string()),
  startingCurrency: DraftCurrencySchema.optional(),
  updatedAt: z.number().int(),
});

export interface LevelUpPlan {
  classId: string;
  isNewClass: boolean;
  hpGainRaw: number; // excluding CON mod (fixed avg or Hit Die roll result)
  subclassId?: string;
  asiChoice?:
    | { mode: 'asi'; deltas: { ability: AbilityKey; amount: number }[] }
    | {
        mode: 'feat';
        featId: string;
        featAbility?: AbilityKey;
        featAbilityDeltas?: { ability: AbilityKey; amount: number }[];
      };
  featureSelections: Record<string, string[]>;
  newlyPreparedSpellIds: string[];
  replacedSpellId?: string;
}

function generateId(prefix = 'id'): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function isAbilityKey(value: string): value is AbilityKey {
  return ABILITY_KEY_SET.has(value);
}

/**
 * Returns the D&D 5e Point Buy cost for a single ability score (8..15).
 */
export function getPointBuyCost(score: number): number {
  const mapped = POINT_BUY_COSTS[score];
  if (mapped !== undefined) return mapped;
  if (score < POINT_BUY_MIN) return 0;
  return 9 + (score - POINT_BUY_MAX) * 2;
}

/**
 * Sums the total Point Buy points spent across all six base ability scores.
 */
export function calculatePointBuySpent(abilities: AbilityScoresRecord): number {
  let total = 0;
  for (const key of ABILITY_KEYS) {
    total += getPointBuyCost(abilities[key]);
  }
  return total;
}

/**
 * Checks whether adjusting an ability score by +1 or -1 stays within 8..15 and the 27-point budget.
 */
export function canAdjustPointBuy(
  abilities: AbilityScoresRecord,
  key: AbilityKey,
  delta: 1 | -1,
): boolean {
  const nextScore = abilities[key] + delta;
  if (nextScore < POINT_BUY_MIN || nextScore > POINT_BUY_MAX) {
    return false;
  }
  const nextAbilities: AbilityScoresRecord = {
    ...abilities,
    [key]: nextScore,
  };
  return calculatePointBuySpent(nextAbilities) <= POINT_BUY_BUDGET;
}

/**
 * Returns a new AbilityScoresRecord with `key` adjusted by `delta` if valid, otherwise an unchanged copy.
 */
export function adjustPointBuy(
  abilities: AbilityScoresRecord,
  key: AbilityKey,
  delta: 1 | -1,
): AbilityScoresRecord {
  if (!canAdjustPointBuy(abilities, key, delta)) {
    return { ...abilities };
  }
  return {
    ...abilities,
    [key]: abilities[key] + delta,
  };
}

/**
 * Validates ability bonus allocation tokens (e.g. `['str:+2', 'con:+1']` or `['str:+1', 'dex:+1', 'con:+1']`).
 */
export function validateAbilityBonusAllocation(
  tokens: string[],
  allowedOptions?: AbilityKey[],
  requiredPoints = 3,
  maxPerAbility = 2,
): { valid: boolean; totalPoints: number; error?: string } {
  const allowedSet = allowedOptions ? new Set<AbilityKey>(allowedOptions) : null;
  const seen = new Set<AbilityKey>();
  let totalPoints = 0;
  let firstError: string | undefined;

  for (const rawToken of tokens) {
    const token = rawToken.trim();
    const colonIdx = token.indexOf(':');
    if (colonIdx === -1) {
      firstError ??= `Invalid token format "${rawToken}"`;
      continue;
    }

    const abilityRaw = token.slice(0, colonIdx).trim();
    const amountRaw = token.slice(colonIdx + 1).trim();

    if (!isAbilityKey(abilityRaw)) {
      firstError ??= `Unknown ability "${abilityRaw}"`;
      continue;
    }

    if (!/^\+?\d+$/.test(amountRaw)) {
      firstError ??= `Invalid bonus value "${amountRaw}"`;
      continue;
    }

    const amount = Number(amountRaw);
    if (!Number.isInteger(amount) || amount < 1) {
      firstError ??= 'Ability bonus must be a positive integer';
      continue;
    }

    totalPoints += amount;

    if (amount > maxPerAbility) {
      firstError ??= `Maximum +${maxPerAbility} to a single ability score`;
      continue;
    }

    if (seen.has(abilityRaw)) {
      firstError ??= 'Cannot select the same ability score twice';
      continue;
    }

    if (allowedSet && !allowedSet.has(abilityRaw)) {
      firstError ??= `Ability "${abilityRaw}" is not available for this choice`;
      continue;
    }

    seen.add(abilityRaw);
  }

  if (firstError) {
    return { valid: false, totalPoints, error: firstError };
  }

  if (totalPoints !== requiredPoints) {
    return {
      valid: false,
      totalPoints,
      error: `Must allocate exactly ${requiredPoints} points (currently ${totalPoints})`,
    };
  }

  return { valid: true, totalPoints };
}

/**
 * Creates a clean initial WizardDraft with Point Buy defaults (all 8s, 27 points remaining).
 */
export function createEmptyWizardDraft(edition: Edition = '2024'): WizardDraft {
  return {
    step: 0,
    name: '',
    edition,
    hpMode: 'fixed',
    abilityGenMethod: 'pointBuy',
    useTashaAbilityRules: false,
    rulesMode: 'strict',
    speciesId: null,
    backgroundId: null,
    classId: null,
    subclassId: undefined,
    baseAbilities: {
      str: POINT_BUY_MIN,
      dex: POINT_BUY_MIN,
      con: POINT_BUY_MIN,
      int: POINT_BUY_MIN,
      wis: POINT_BUY_MIN,
      cha: POINT_BUY_MIN,
    },
    rolledPool: [],
    selections: {},
    preparedSpellIds: [],
    knownSpellIds: [],
    starterItemIds: [],
    startingCurrency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
    updatedAt: Date.now(),
  };
}

function buildStarterInventory(
  starterItemIds: string[],
  ctx?: CompendiumContext,
  useUuid = false,
): InventoryEntry[] {
  const counts = new Map<string, number>();
  for (const itemId of starterItemIds) {
    const trimmed = itemId.trim();
    if (!trimmed) continue;
    counts.set(trimmed, (counts.get(trimmed) ?? 0) + 1);
  }

  const inventory: InventoryEntry[] = [];
  let index = 0;
  for (const [itemId, quantity] of counts.entries()) {
    const item = ctx?.items[itemId];
    const equipped = item
      ? item.type === 'weapon' || item.type === 'armor' || item.type === 'shield'
      : false;
    inventory.push({
      id: useUuid ? generateId('inv') : `preview_inv_${index}_${itemId}`,
      itemId,
      name: item?.name ?? itemId,
      quantity,
      equipped,
    });
    index += 1;
  }
  return inventory;
}

function cloneSelections(selections: Record<string, string[]>): Record<string, string[]> {
  const copy: Record<string, string[]> = {};
  for (const [key, values] of Object.entries(selections)) {
    copy[key] = [...values];
  }
  return copy;
}

/**
 * Converts a WizardDraft into a CharacterRecord suitable for live sheet preview
 * and `resolvePendingChoices` during Wizard Steps 4–6.
 */
export function draftToPreviewCharacter(
  draft: WizardDraft,
  ctx?: CompendiumContext,
): CharacterRecord {
  const classes: CharacterClassChoice[] = [];
  let initialHitDie = 0;

  if (draft.classId) {
    const classDef = ctx?.classes[draft.classId];
    const hitDie = classDef?.hitDie ?? 8;
    initialHitDie = hitDie;
    classes.push({
      classId: draft.classId,
      ...(draft.subclassId ? { subclassId: draft.subclassId } : {}),
      level: 1,
      hpPerLevel: [hitDie],
    });
  }

  return {
    id: 'wizard_preview',
    name: draft.name.trim() || 'New Hero',
    edition: draft.edition,
    updatedAt: draft.updatedAt || Date.now(),
    revision: 1,
    rulesConfig: {
      allowedSources: draft.edition === '2024' ? ['XPHB', 'XDMG'] : ['PHB', 'DMG'],
      hpMode: draft.hpMode,
      abilityGenMethod: draft.abilityGenMethod,
      useTashaAbilityRules: draft.edition === '2014' ? draft.useTashaAbilityRules : false,
      rulesMode: draft.rulesMode ?? 'strict',
    },
    choices: {
      baseAbilities: { ...draft.baseAbilities },
      speciesId: draft.speciesId,
      backgroundId: draft.backgroundId,
      classes,
      selections: cloneSelections(draft.selections),
      preparedSpellIds: Array.from(
        new Set(draft.preparedSpellIds.filter((s) => s.trim().length > 0)),
      ),
      knownSpellIds: Array.from(
        new Set([
          ...(draft.knownSpellIds ?? []).filter((s) => s.trim().length > 0),
          ...draft.preparedSpellIds.filter((s) => s.trim().length > 0),
        ]),
      ),
      inventory: buildStarterInventory(draft.starterItemIds, ctx, false),
    },
    state: {
      currentHp: initialHitDie,
      tempHp: 0,
      usedSpellSlots: {},
      hitDiceUsed: {},
      deathSaves: { successes: 0, failures: 0 },
      activeConditions: [],
      activeToggles: [],
      currency: draft.startingCurrency
        ? { ...draft.startingCurrency }
        : { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
      customOverrides: {},
    },
    custom: {
      features: [],
      items: [],
      spells: [],
      modifiers: [],
    },
  };
}

export interface FinalizeWizardOptions {
  isDraft?: boolean;
  enforceStrictValidation?: boolean;
}

/**
 * Builds and validates the final CharacterRecord from a completed WizardDraft,
 * setting initial `currentHp` equal to computed `maxHp`.
 */
export function finalizeWizardDraft(
  draft: WizardDraft,
  ctx: CompendiumContext,
  id?: string,
  options?: FinalizeWizardOptions,
): CharacterRecord {
  const preview = draftToPreviewCharacter(draft, ctx);
  const record: CharacterRecord = {
    ...preview,
    id: id && id.trim().length > 0 ? id : generateId('char'),
    updatedAt: Date.now(),
    ...(options?.isDraft ? { isDraft: true } : {}),
    choices: {
      ...preview.choices,
      inventory: buildStarterInventory(draft.starterItemIds, ctx, true),
    },
  };

  if (options?.enforceStrictValidation && !options?.isDraft) {
    const validation = validateCharacter(record, ctx);
    if (!validation.valid) {
      throw new Error(
        `Cannot create RAW-valid character: ${validation.errors.map((e) => e.message).join('; ')}`,
      );
    }
  }

  const sheet = computeCharacterSheet(record, ctx);
  record.state.currentHp = sheet.maxHp.value;

  return CharacterRecordSchema.parse(record);
}

/**
 * Pure function that applies a Level Up plan to a CharacterRecord, returning a new validated record
 * with updated class level/subclass/HP, feature selections, ASI/Feat, spells, and revision.
 */
export function applyLevelUp(
  character: CharacterRecord,
  plan: LevelUpPlan,
  ctx: CompendiumContext,
): CharacterRecord {
  const oldSheet = computeCharacterSheet(character, ctx);
  const oldMaxHp = oldSheet.maxHp.value;
  const rulesMode = getRulesMode(character);
  const currentAbilityScores: Record<AbilityKey, number> = {
    str: oldSheet.abilities.str.score,
    dex: oldSheet.abilities.dex.score,
    con: oldSheet.abilities.con.score,
    int: oldSheet.abilities.int.score,
    wis: oldSheet.abilities.wis.score,
    cha: oldSheet.abilities.cha.score,
  };

  const safeHpGain = Math.max(1, Math.floor(plan.hpGainRaw));
  const nextClasses: CharacterClassChoice[] = character.choices.classes.map((cls) => ({
    ...cls,
    hpPerLevel: [...cls.hpPerLevel],
  }));

  let newLevel: number;
  const existingIdx = nextClasses.findIndex((c) => c.classId === plan.classId);

  if (plan.isNewClass || existingIdx === -1) {
    if (rulesMode === 'strict' && character.choices.classes.length > 0) {
      const targetDef = ctx.classes[plan.classId] ?? plan.classId;
      const mcCheck = checkMulticlassEligibility(
        character,
        targetDef,
        currentAbilityScores,
        ctx,
      );
      if (!mcCheck.eligible) {
        throw new Error(
          `Multiclass prerequisites not met: ${mcCheck.unmetRequirements.join('; ')}`,
        );
      }
    }
    newLevel = 1;
    nextClasses.push({
      classId: plan.classId,
      ...(plan.subclassId ? { subclassId: plan.subclassId } : {}),
      level: 1,
      hpPerLevel: [safeHpGain],
    });
  } else {
    const targetClass = nextClasses[existingIdx]!;
    newLevel = targetClass.level + 1;
    targetClass.level = newLevel;
    targetClass.hpPerLevel.push(safeHpGain);
    if (plan.subclassId) {
      targetClass.subclassId = plan.subclassId;
    }
  }

  // Strict RAW validation of Feat prerequisites / category / repeatability on level-up
  if (rulesMode === 'strict' && plan.asiChoice?.mode === 'feat') {
    const featDef = ctx.feats[plan.asiChoice.featId];
    if (featDef) {
      const existingFeatIds = new Set<string>();
      if (ctx.background?.originFeatId) existingFeatIds.add(ctx.background.originFeatId);
      for (const [selKey, selVals] of Object.entries(character.choices.selections)) {
        if (selKey === 'species:originFeat' || selKey.startsWith('asi:')) {
          for (const v of selVals) {
            existingFeatIds.add(v.startsWith('feat:') ? v.slice(5) : v);
          }
        }
      }
      const nextTotalLevel = oldSheet.totalLevel + 1;
      const slotKind: FeatSlotKind =
        character.edition === '2024' && nextTotalLevel >= 19 ? 'epicBoon' : 'asi';
      const featCheck = checkFeatEligibility(featDef, {
        character: {
          ...character,
          choices: { ...character.choices, classes: nextClasses },
        },
        ctx,
        totalLevel: nextTotalLevel,
        slotKind,
        abilityScores: currentAbilityScores,
        existingFeatIds,
      });
      if (!featCheck.eligible) {
        throw new Error(
          `Feat "${featDef.name}" prerequisites not met: ${featCheck.reasons.join('; ')}`,
        );
      }
    }
  }

  const nextSelections = cloneSelections(character.choices.selections);
  for (const [key, values] of Object.entries(plan.featureSelections)) {
    nextSelections[key] = [...values];
  }

  if (plan.asiChoice) {
    const asiKey = `asi:${plan.classId}:${newLevel}`;
    if (plan.asiChoice.mode === 'asi') {
      nextSelections[asiKey] = plan.asiChoice.deltas
        .filter((d) => d.amount !== 0)
        .map((d) => `${d.ability}:${d.amount > 0 ? `+${d.amount}` : d.amount}`);
    } else {
      nextSelections[asiKey] = [`feat:${plan.asiChoice.featId}`];
      const featDef = ctx.feats[plan.asiChoice.featId];
      const featAbKey = featDef?.repeatable
        ? `feat_ability:${asiKey}:${plan.asiChoice.featId}`
        : `feat_ability:${plan.asiChoice.featId}`;
      if (
        plan.asiChoice.featAbilityDeltas &&
        plan.asiChoice.featAbilityDeltas.length > 0
      ) {
        nextSelections[featAbKey] = plan.asiChoice.featAbilityDeltas
          .filter((d) => d.amount !== 0)
          .map((d) => `${d.ability}:${d.amount > 0 ? `+${d.amount}` : d.amount}`);
      } else if (plan.asiChoice.featAbility) {
        const defaultAmt =
          featDef?.abilityChoices?.find((ch) =>
            ch.from.includes(plan.asiChoice!.mode === 'feat' ? plan.asiChoice!.featAbility! : 'str'),
          )?.amount ?? 1;
        nextSelections[featAbKey] = [
          `${plan.asiChoice.featAbility}:+${defaultAmt}`,
        ];
      }
    }
  }

  const addedSpells = plan.newlyPreparedSpellIds.filter((s) => s.trim().length > 0);
  const removedId = plan.replacedSpellId?.trim() || null;

  const basePrepared = removedId
    ? character.choices.preparedSpellIds.filter((id) => id !== removedId)
    : character.choices.preparedSpellIds;
  const nextPreparedSpellIds = Array.from(new Set([...basePrepared, ...addedSpells]));

  const existingKnown =
    character.choices.knownSpellIds ?? character.choices.preparedSpellIds;
  const baseKnown = removedId
    ? existingKnown.filter((id) => id !== removedId)
    : existingKnown;
  const nextKnownSpellIds = Array.from(new Set([...baseKnown, ...addedSpells]));

  const nextRecord: CharacterRecord = {
    ...character,
    updatedAt: Math.max(Date.now(), character.updatedAt + 1),
    revision: character.revision + 1,
    rulesConfig: {
      ...character.rulesConfig,
      allowedSources: [...character.rulesConfig.allowedSources],
    },
    choices: {
      ...character.choices,
      baseAbilities: { ...character.choices.baseAbilities },
      speciesId: character.choices.speciesId,
      backgroundId: character.choices.backgroundId,
      classes: nextClasses,
      selections: nextSelections,
      preparedSpellIds: nextPreparedSpellIds,
      knownSpellIds: nextKnownSpellIds,
      ...(character.choices.toolProficiencies
        ? { toolProficiencies: [...character.choices.toolProficiencies] }
        : {}),
      ...(character.choices.languages
        ? { languages: [...character.choices.languages] }
        : {}),
      inventory: character.choices.inventory.map((entry) => ({ ...entry })),
    },
    state: {
      ...character.state,
      usedSpellSlots: { ...character.state.usedSpellSlots },
      hitDiceUsed: { ...character.state.hitDiceUsed },
      deathSaves: { ...character.state.deathSaves },
      activeConditions: [...character.state.activeConditions],
      activeToggles: [...character.state.activeToggles],
      currency: { ...character.state.currency },
      customOverrides: { ...character.state.customOverrides },
    },
    custom: {
      features: character.custom.features.map((f) => ({
        ...f,
        entries: [...f.entries],
        ...(f.modifiers ? { modifiers: f.modifiers.map((m) => ({ ...m })) } : {}),
      })),
      items: character.custom.items.map((i) => ({
        ...i,
        entries: [...i.entries],
        ...(i.modifiers ? { modifiers: i.modifiers.map((m) => ({ ...m })) } : {}),
      })),
      spells: character.custom.spells.map((s) => ({
        ...s,
        entries: [...s.entries],
      })),
      modifiers: character.custom.modifiers.map((m) => ({ ...m })),
    },
  };

  const newSheet = computeCharacterSheet(nextRecord, ctx);
  const newMaxHp = newSheet.maxHp.value;
  const hpDelta = Math.max(1, newMaxHp - oldMaxHp);
  nextRecord.state.currentHp = Math.min(newMaxHp, Math.max(0, character.state.currentHp) + hpDelta);

  return CharacterRecordSchema.parse(nextRecord);
}
