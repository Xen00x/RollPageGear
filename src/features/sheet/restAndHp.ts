import type { CharacterRecord } from '@/db/schemas';
import type { ComputedCharacterSheet, ComputedResource } from '@/engine/modifierPipeline';
import { secureRandomDie, type DieRng } from '@/features/dice/diceEngine';

/**
 * Computes the next used/remaining count for a class resource after a Short Rest.
 * Respects partial Short Rest recovery (e.g. 2024 SRD 5.2 Fighter Second Wind regains 1 use).
 */
export function computeShortRestResourceRecovery(
  res: ComputedResource,
  currentUsedOverride?: number,
): { nextUsed: number; nextRemaining: number; recovered: number } {
  const currentUsed = clampNonNegativeInt(currentUsedOverride ?? res.used);
  const clampedUsed = Math.min(res.max, currentUsed);
  if (res.recharge !== 'short') {
    return {
      nextUsed: clampedUsed,
      nextRemaining: Math.max(0, res.max - clampedUsed),
      recovered: 0,
    };
  }
  const recoverCap =
    res.shortRestRecover !== undefined
      ? clampNonNegativeInt(res.shortRestRecover)
      : clampedUsed;
  const recovered = Math.min(clampedUsed, recoverCap);
  const nextUsed = Math.max(0, clampedUsed - recovered);
  return {
    nextUsed,
    nextRemaining: Math.max(0, res.max - nextUsed),
    recovered,
  };
}

export interface HitDieRollSummary {
  die: 6 | 8 | 10 | 12;
  rolled: number;
  conMod: number;
  healed: number;
}

export interface ShortRestResult {
  nextState: CharacterRecord['state'];
  totalHealed: number;
  rolls: HitDieRollSummary[];
  pactRestored: boolean;
}

export interface LongRestResult {
  nextState: CharacterRecord['state'];
  hpRestored: number;
  hitDiceRestored: number;
  exhaustionReduced: boolean;
}

const HIT_DIE_SIZES = [12, 10, 8, 6] as const;

function clampNonNegativeInt(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.floor(value));
}

function readUsedHitDiceCount(
  hitDiceUsed: Record<string, number>,
  die: 6 | 8 | 10 | 12,
): number {
  const prefixed = hitDiceUsed[`d${die}`];
  const numericKey = hitDiceUsed[String(die)];
  const raw = prefixed ?? numericKey ?? 0;
  return clampNonNegativeInt(raw);
}

function writeUsedHitDiceCount(
  hitDiceUsed: Record<string, number>,
  die: 6 | 8 | 10 | 12,
  usedCount: number,
): void {
  delete hitDiceUsed[`d${die}`];
  hitDiceUsed[String(die)] = clampNonNegativeInt(usedCount);
}

/**
 * Applies damage to character state: temporary HP absorbs damage first,
 * remaining damage reduces current HP (clamped at >= 0).
 */
export function applyDamageToState(
  state: CharacterRecord['state'],
  amount: number,
): CharacterRecord['state'] {
  const damage = clampNonNegativeInt(amount);
  if (damage === 0) {
    return { ...state };
  }

  const currentTemp = clampNonNegativeInt(state.tempHp);
  const absorbedByTemp = Math.min(currentTemp, damage);
  const nextTempHp = currentTemp - absorbedByTemp;
  const remainingDamage = damage - absorbedByTemp;
  const nextCurrentHp = Math.max(0, state.currentHp - remainingDamage);

  return {
    ...state,
    currentHp: nextCurrentHp,
    tempHp: nextTempHp,
  };
}

/**
 * Applies healing to character state, clamping current HP to maxHp
 * and resetting death saves when healed > 0.
 */
export function applyHealingToState(
  state: CharacterRecord['state'],
  amount: number,
  maxHp: number,
): CharacterRecord['state'] {
  const heal = clampNonNegativeInt(amount);
  const safeMaxHp = clampNonNegativeInt(maxHp);

  if (heal === 0) {
    return { ...state };
  }

  const baseHp = Math.max(0, state.currentHp);
  const nextCurrentHp = Math.min(safeMaxHp, baseHp + heal);

  return {
    ...state,
    currentHp: nextCurrentHp,
    deathSaves: { successes: 0, failures: 0 },
  };
}

/**
 * Sets temporary HP on character state (clamped at >= 0).
 */
export function setTempHpOnState(
  state: CharacterRecord['state'],
  tempHp: number,
): CharacterRecord['state'] {
  return {
    ...state,
    tempHp: clampNonNegativeInt(tempHp),
  };
}

/**
 * Resolves a Short Rest: spends requested Hit Dice (1d<die> + CON mod, min 1 per die),
 * clamps healed HP to maxHp, resets death saves if healed > 0, and restores Pact Magic slots.
 */
export function applyShortRestToState(
  state: CharacterRecord['state'],
  sheet: ComputedCharacterSheet,
  spendByDie: Partial<Record<6 | 8 | 10 | 12, number>>,
  rng: DieRng = secureRandomDie,
): ShortRestResult {
  const conMod = sheet.abilities.con.modifier;
  const nextHitDiceUsed: Record<string, number> = { ...state.hitDiceUsed };
  const rolls: HitDieRollSummary[] = [];
  let rawTotalHealed = 0;

  for (const die of HIT_DIE_SIZES) {
    const requested = clampNonNegativeInt(spendByDie[die] ?? 0);
    if (requested === 0) continue;

    const pool = sheet.hitDice.find((entry) => entry.die === die);
    if (!pool || pool.remaining <= 0) continue;

    const currentUsed = readUsedHitDiceCount(nextHitDiceUsed, die);
    const actualRemaining = Math.max(0, pool.total - currentUsed);
    const toSpend = Math.min(requested, actualRemaining);
    if (toSpend <= 0) continue;

    for (let i = 0; i < toSpend; i += 1) {
      const rolled = rng(die);
      const healed = Math.max(1, rolled + conMod);
      rolls.push({
        die,
        rolled,
        conMod,
        healed,
      });
      rawTotalHealed += healed;
    }

    writeUsedHitDiceCount(nextHitDiceUsed, die, currentUsed + toSpend);
  }

  const prevHp = state.currentHp;
  const healedState =
    rawTotalHealed > 0
      ? applyHealingToState(state, rawTotalHealed, sheet.maxHp.value)
      : { ...state };
  const totalHealed = Math.max(0, healedState.currentHp - prevHp);

  const nextUsedSpellSlots: Record<string, number> = { ...state.usedSpellSlots };
  const pactRestored = sheet.spellcasting.pactSlots !== null;
  if (pactRestored) {
    nextUsedSpellSlots['pact'] = 0;
  }

  const nextResourceUses: Record<string, number> = { ...(state.resourceUses ?? {}) };
  for (const res of sheet.resources) {
    if (res.recharge === 'short') {
      const currentUsed = nextResourceUses[res.id] ?? res.used;
      const { nextUsed } = computeShortRestResourceRecovery(res, currentUsed);
      nextResourceUses[res.id] = nextUsed;
    }
  }

  return {
    nextState: {
      ...healedState,
      hitDiceUsed: nextHitDiceUsed,
      usedSpellSlots: nextUsedSpellSlots,
      resourceUses: nextResourceUses,
    },
    totalHealed,
    rolls,
    pactRestored,
  };
}

function reduceExhaustionConditions(activeConditions: string[]): {
  nextConditions: string[];
  exhaustionReduced: boolean;
} {
  let exhaustionReduced = false;
  const nextConditions: string[] = [];

  for (const rawCondition of activeConditions) {
    const lower = rawCondition.trim().toLowerCase();
    if (!lower.startsWith('exhaustion')) {
      nextConditions.push(rawCondition);
      continue;
    }

    const match = lower.match(/^exhaustion(?:[:_\s()]*(\d+))?/);
    const level = match?.[1] ? Number.parseInt(match[1], 10) : 1;

    if (!Number.isFinite(level) || level <= 0) {
      continue;
    }

    exhaustionReduced = true;
    if (level > 1) {
      nextConditions.push(`exhaustion:${level - 1}`);
    }
  }

  return { nextConditions, exhaustionReduced };
}

/**
 * Resolves a Long Rest: restores full HP, clears tempHp and spell slots,
 * resets death saves, recovers half of total Hit Dice (min 1, largest dice first),
 * and reduces Exhaustion by 1 level.
 */
export function applyLongRestToState(
  state: CharacterRecord['state'],
  sheet: ComputedCharacterSheet,
): LongRestResult {
  const maxHp = clampNonNegativeInt(sheet.maxHp.value);
  const hpRestored = Math.max(0, maxHp - state.currentHp);

  const totalHitDice = sheet.hitDice.reduce((sum, pool) => sum + pool.total, 0);
  // 2024 (SRD 5.2): Long Rest restores ALL spent Hit Dice; 2014 (SRD 5.1): half total (min 1)
  let restoreBudget =
    totalHitDice > 0
      ? sheet.edition === '2024'
        ? totalHitDice
        : Math.max(1, Math.floor(totalHitDice / 2))
      : 0;
  let hitDiceRestored = 0;

  const nextHitDiceUsed: Record<string, number> = { ...state.hitDiceUsed };
  const poolsByLargest = [...sheet.hitDice].sort((a, b) => b.die - a.die);

  for (const pool of poolsByLargest) {
    const currentUsed = Math.min(pool.total, readUsedHitDiceCount(nextHitDiceUsed, pool.die));
    if (currentUsed <= 0 || restoreBudget <= 0) {
      writeUsedHitDiceCount(nextHitDiceUsed, pool.die, currentUsed);
      continue;
    }

    const restoredForPool = Math.min(currentUsed, restoreBudget);
    const nextUsed = currentUsed - restoredForPool;
    writeUsedHitDiceCount(nextHitDiceUsed, pool.die, nextUsed);
    restoreBudget -= restoredForPool;
    hitDiceRestored += restoredForPool;
  }

  const { nextConditions, exhaustionReduced } = reduceExhaustionConditions(
    state.activeConditions,
  );

  return {
    nextState: {
      ...state,
      currentHp: maxHp,
      tempHp: 0,
      usedSpellSlots: {},
      hitDiceUsed: nextHitDiceUsed,
      deathSaves: { successes: 0, failures: 0 },
      activeConditions: nextConditions,
      resourceUses: {},
    },
    hpRestored,
    hitDiceRestored,
    exhaustionReduced,
  };
}
