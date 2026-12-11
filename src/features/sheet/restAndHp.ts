import type { CharacterRecord, LifeStatus } from '@/db/schemas';
import type { ComputedCharacterSheet, ComputedResource } from '@/engine/modifierPipeline';
import { secureRandomDie, type DieRng } from '@/features/dice/diceEngine';

/**
 * Computes the next used/remaining count for a class resource after a Short Rest.
 * Respects partial Short Rest recovery (e.g. 2024 SRD 5.2.1 Fighter Second Wind regains 1 use)
 * and unlimited resources (e.g. 2014 Barbarian Lv. 20 Rage, Druid Lv. 20 Archdruid).
 */
export function computeShortRestResourceRecovery(
  res: ComputedResource,
  currentUsedOverride?: number,
): { nextUsed: number; nextRemaining: number; recovered: number } {
  if (res.unlimited || !Number.isFinite(res.max)) {
    return {
      nextUsed: 0,
      nextRemaining: Number.POSITIVE_INFINITY,
      recovered: 0,
    };
  }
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
  blockedReason?: string;
}

export interface LongRestOptions {
  /**
   * Optional player choice of which Hit Die types to recover during a 2014 Long Rest
   * (up to max(1, floor(totalHitDice / 2))). Defaults to largest-first when omitted.
   */
  recoverByDie?: Partial<Record<6 | 8 | 10 | 12, number>>;
  /** Override to allow Long Rest at 0 HP under 2014 rules (Campaign/Homebrew). */
  forceAllowAtZeroHp?: boolean;
}

export interface LongRestResult {
  nextState: CharacterRecord['state'];
  hpRestored: number;
  hitDiceRestored: number;
  exhaustionReduced: boolean;
  heroicInspirationGranted?: boolean;
  blockedReason?: string;
}

export interface ApplyDamageOptions {
  /** Character's current Max HP (enables Massive Damage Instant Death check when excess >= maxHp). */
  maxHp?: number;
  /** True when the damage comes from a critical hit (inflicts 2 Death Save failures at 0 HP). */
  isCriticalHit?: boolean;
}

export interface DamageOutcome {
  nextState: CharacterRecord['state'];
  absorbedByTemp: number;
  hpLost: number;
  overflowDamage: number;
  instantDeath: boolean;
  deathSaveFailuresAdded: number;
  lifeStatus: LifeStatus;
  /** Non-null when the character took damage while concentrating and remains conscious (DC = max(10, floor(damage / 2))). */
  concentrationCheckDc?: number | null;
  /** True when dropping to 0 HP / Unconscious automatically broke Concentration. */
  concentrationBroken?: boolean;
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

function addConditionUnique(conditions: string[], key: string): string[] {
  const lower = key.trim().toLowerCase();
  if (conditions.some((c) => c.trim().toLowerCase() === lower)) {
    return [...conditions];
  }
  return [...conditions, lower];
}

function removeCondition(conditions: string[], key: string): string[] {
  const lower = key.trim().toLowerCase();
  return conditions.filter((c) => c.trim().toLowerCase() !== lower);
}

export function deriveLifeStatus(state: CharacterRecord['state']): LifeStatus {
  if (state.lifeStatus === 'dead' || state.deathSaves.failures >= 3) {
    return 'dead';
  }
  const hasExhaustion6 = state.activeConditions.some((c) => {
    const m = c.trim().toLowerCase().match(/^exhaustion[:_\s()]*(\d+)/);
    return m?.[1] ? Number.parseInt(m[1], 10) >= 6 : false;
  });
  if (hasExhaustion6) {
    return 'dead';
  }
  if (state.currentHp <= 0) {
    if (state.lifeStatus === 'stable' || state.deathSaves.successes >= 3) {
      return 'stable';
    }
    return 'dying';
  }
  return 'alive';
}

/**
 * Applies damage with full D&D 5e (2014 & 2024) RAW rules:
 * - Temporary HP absorbs damage first.
 * - Massive Damage Instant Death: if remaining damage after dropping to 0 HP >= maxHp, character dies instantly.
 * - Damage at 0 HP: adds 1 Death Save failure (or 2 on a critical hit), destabilizes Stable creatures,
 *   and kills immediately if damage >= maxHp or failures reach 3.
 */
export function applyDamageWithOutcome(
  state: CharacterRecord['state'],
  amount: number,
  options: ApplyDamageOptions = {},
): DamageOutcome {
  const damage = clampNonNegativeInt(amount);
  const currentLife = deriveLifeStatus(state);

  if (damage === 0) {
    return {
      nextState: { ...state },
      absorbedByTemp: 0,
      hpLost: 0,
      overflowDamage: 0,
      instantDeath: false,
      deathSaveFailuresAdded: 0,
      lifeStatus: currentLife,
    };
  }

  if (currentLife === 'dead') {
    return {
      nextState: {
        ...state,
        currentHp: 0,
        deathSaves: { ...state.deathSaves, failures: 3 },
        lifeStatus: 'dead',
      },
      absorbedByTemp: 0,
      hpLost: 0,
      overflowDamage: damage,
      instantDeath: false,
      deathSaveFailuresAdded: 0,
      lifeStatus: 'dead',
    };
  }

  const currentTemp = clampNonNegativeInt(state.tempHp);
  const absorbedByTemp = Math.min(currentTemp, damage);
  const nextTempHp = currentTemp - absorbedByTemp;
  const remainingDamage = damage - absorbedByTemp;
  const maxHp =
    options.maxHp !== undefined && Number.isFinite(options.maxHp) && options.maxHp > 0
      ? Math.floor(options.maxHp)
      : null;

  const wasConcentrating = Boolean(state.turnState?.concentratingSpell);
  const clearConcentrationTurnState = wasConcentrating
    ? {
        turnState: {
          ...state.turnState,
          concentratingSpell: null,
        },
      }
    : {};

  if (remainingDamage === 0) {
    const concDc = wasConcentrating ? Math.max(10, Math.floor(damage / 2)) : null;
    return {
      nextState: {
        ...state,
        tempHp: nextTempHp,
      },
      absorbedByTemp,
      hpLost: 0,
      overflowDamage: 0,
      instantDeath: false,
      deathSaveFailuresAdded: 0,
      lifeStatus: currentLife,
      ...(concDc !== null ? { concentrationCheckDc: concDc } : {}),
    };
  }

  // Case A: Character is ALREADY at 0 HP (Dying or Stable)
  if (state.currentHp <= 0) {
    if (maxHp !== null && remainingDamage >= maxHp) {
      return {
        nextState: {
          ...state,
          currentHp: 0,
          tempHp: nextTempHp,
          deathSaves: { successes: 0, failures: 3 },
          lifeStatus: 'dead',
          activeConditions: addConditionUnique(state.activeConditions, 'unconscious'),
          ...clearConcentrationTurnState,
        },
        absorbedByTemp,
        hpLost: 0,
        overflowDamage: remainingDamage,
        instantDeath: true,
        deathSaveFailuresAdded: Math.max(0, 3 - state.deathSaves.failures),
        lifeStatus: 'dead',
        ...(wasConcentrating ? { concentrationBroken: true } : {}),
      };
    }

    const failuresToAdd = options.isCriticalHit ? 2 : 1;
    const nextFailures = Math.min(3, state.deathSaves.failures + failuresToAdd);
    const nextSuccesses = currentLife === 'stable' ? 0 : state.deathSaves.successes;
    const nextLife: LifeStatus = nextFailures >= 3 ? 'dead' : 'dying';

    return {
      nextState: {
        ...state,
        currentHp: 0,
        tempHp: nextTempHp,
        deathSaves: {
          successes: nextLife === 'dead' ? 0 : nextSuccesses,
          failures: nextFailures,
        },
        lifeStatus: nextLife,
        activeConditions: addConditionUnique(state.activeConditions, 'unconscious'),
        ...clearConcentrationTurnState,
      },
      absorbedByTemp,
      hpLost: 0,
      overflowDamage: remainingDamage,
      instantDeath: false,
      deathSaveFailuresAdded: nextFailures - state.deathSaves.failures,
      lifeStatus: nextLife,
      ...(wasConcentrating ? { concentrationBroken: true } : {}),
    };
  }

  // Case B: Character has > 0 HP
  const hpLost = Math.min(state.currentHp, remainingDamage);
  const nextCurrentHp = Math.max(0, state.currentHp - remainingDamage);
  const overflowDamage = Math.max(0, remainingDamage - state.currentHp);

  if (nextCurrentHp > 0) {
    const concDc = wasConcentrating ? Math.max(10, Math.floor(damage / 2)) : null;
    return {
      nextState: {
        ...state,
        currentHp: nextCurrentHp,
        tempHp: nextTempHp,
        lifeStatus: 'alive',
      },
      absorbedByTemp,
      hpLost,
      overflowDamage: 0,
      instantDeath: false,
      deathSaveFailuresAdded: 0,
      lifeStatus: 'alive',
      ...(concDc !== null ? { concentrationCheckDc: concDc } : {}),
    };
  }

  // Dropped to 0 HP: check Massive Damage Instant Death (excess >= maxHp)
  if (maxHp !== null && overflowDamage >= maxHp) {
    return {
      nextState: {
        ...state,
        currentHp: 0,
        tempHp: nextTempHp,
        deathSaves: { successes: 0, failures: 3 },
        lifeStatus: 'dead',
        activeConditions: addConditionUnique(state.activeConditions, 'unconscious'),
        ...clearConcentrationTurnState,
      },
      absorbedByTemp,
      hpLost,
      overflowDamage,
      instantDeath: true,
      deathSaveFailuresAdded: Math.max(0, 3 - state.deathSaves.failures),
      lifeStatus: 'dead',
      ...(wasConcentrating ? { concentrationBroken: true } : {}),
    };
  }

  return {
    nextState: {
      ...state,
      currentHp: 0,
      tempHp: nextTempHp,
      lifeStatus: 'dying',
      activeConditions: addConditionUnique(state.activeConditions, 'unconscious'),
      ...clearConcentrationTurnState,
    },
    absorbedByTemp,
    hpLost,
    overflowDamage,
    instantDeath: false,
    deathSaveFailuresAdded: 0,
    lifeStatus: 'dying',
    ...(wasConcentrating ? { concentrationBroken: true } : {}),
  };
}

/**
 * Applies damage to character state: temporary HP absorbs damage first,
 * remaining damage reduces current HP, handles Massive Damage Instant Death
 * (when `options.maxHp` is supplied), and adds Death Save failures when taking damage at 0 HP.
 */
export function applyDamageToState(
  state: CharacterRecord['state'],
  amount: number,
  options?: ApplyDamageOptions,
): CharacterRecord['state'] {
  return applyDamageWithOutcome(state, amount, options).nextState;
}

/**
 * Applies healing to character state, clamping current HP to maxHp,
 * resetting death saves and clearing Unconscious when healed > 0.
 * Dead characters are not healed unless `options.revive` is explicitly true.
 */
export function applyHealingToState(
  state: CharacterRecord['state'],
  amount: number,
  maxHp: number,
  options?: { revive?: boolean },
): CharacterRecord['state'] {
  const heal = clampNonNegativeInt(amount);
  const safeMaxHp = clampNonNegativeInt(maxHp);

  if (heal === 0) {
    return { ...state };
  }

  if (deriveLifeStatus(state) === 'dead' && !options?.revive) {
    return { ...state };
  }

  const baseHp = Math.max(0, state.currentHp);
  const nextCurrentHp = Math.min(safeMaxHp, baseHp + heal);

  return {
    ...state,
    currentHp: nextCurrentHp,
    deathSaves: { successes: 0, failures: 0 },
    lifeStatus: nextCurrentHp > 0 ? 'alive' : state.lifeStatus,
    activeConditions:
      nextCurrentHp > 0
        ? removeCondition(state.activeConditions, 'unconscious')
        : [...state.activeConditions],
  };
}

/**
 * Sets temporary HP on character state (clamped at >= 0).
 * RAW non-stacking rule: when granting positive temp HP while the character already has
 * temp HP, retains the higher value unless `options.forceReplace` is true (setting `0` always clears).
 */
export function setTempHpOnState(
  state: CharacterRecord['state'],
  tempHp: number,
  options?: { forceReplace?: boolean },
): CharacterRecord['state'] {
  const incoming = clampNonNegativeInt(tempHp);
  const nextTemp =
    incoming === 0 || options?.forceReplace
      ? incoming
      : Math.max(clampNonNegativeInt(state.tempHp), incoming);
  return {
    ...state,
    tempHp: nextTemp,
  };
}

/**
 * Updates Death Save successes/failures and automatically syncs lifeStatus
 * (`stable` at 3 successes, `dead` at 3 failures, `dying` otherwise when at 0 HP).
 */
export function setDeathSavesOnState(
  state: CharacterRecord['state'],
  successes: number,
  failures: number,
): CharacterRecord['state'] {
  const nextSucc = Math.max(0, Math.min(3, Math.floor(successes)));
  const nextFail = Math.max(0, Math.min(3, Math.floor(failures)));
  const nextLife: LifeStatus =
    nextFail >= 3
      ? 'dead'
      : state.currentHp > 0
        ? 'alive'
        : nextSucc >= 3
          ? 'stable'
          : 'dying';
  return {
    ...state,
    deathSaves: { successes: nextSucc, failures: nextFail },
    lifeStatus: nextLife,
  };
}

/**
 * Resolves a Short Rest: spends requested Hit Dice:
 * - 2014 (SRD 5.1 p. 67): `Math.max(0, rolled + CON mod)` (can heal 0 on low roll + negative CON).
 * - 2024 (SRD 5.2.1): `Math.max(1, rolled + CON mod)` (minimum 1 HP per Hit Die).
 * Clamps healed HP to maxHp, resets death saves if healed > 0, and restores Pact Magic & short-rest resources.
 */
export function applyShortRestToState(
  state: CharacterRecord['state'],
  sheet: ComputedCharacterSheet,
  spendByDie: Partial<Record<6 | 8 | 10 | 12, number>>,
  rng: DieRng = secureRandomDie,
): ShortRestResult {
  if (deriveLifeStatus(state) === 'dead') {
    return {
      nextState: { ...state },
      totalHealed: 0,
      rolls: [],
      pactRestored: false,
      blockedReason: 'A dead character cannot benefit from a Short Rest.',
    };
  }

  const conMod = sheet.abilities.con.modifier;
  const minHealPerDie = sheet.edition === '2024' ? 1 : 0;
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
      const healed = Math.max(minHealPerDie, rolled + conMod);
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
    if (res.recharge === 'short' && !res.unlimited) {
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
 * Resolves a Long Rest:
 * - 2014 (SRD 5.1 p. 67): requires >= 1 HP at start of rest in Strict RAW; recovers up to
 *   half total Hit Dice (min 1), honoring player-selected `options.recoverByDie` (or largest-first fallback).
 * - 2024 (SRD 5.2.1): restores ALL spent Hit Dice and triggers Human Resourceful (grants Heroic Inspiration).
 * - Restores full HP, clears tempHp/spell slots/death saves, recharges all class resources,
 *   and reduces Exhaustion by 1 level.
 */
export function applyLongRestToState(
  state: CharacterRecord['state'],
  sheet: ComputedCharacterSheet,
  options: LongRestOptions = {},
): LongRestResult {
  if (deriveLifeStatus(state) === 'dead') {
    return {
      nextState: { ...state },
      hpRestored: 0,
      hitDiceRestored: 0,
      exhaustionReduced: false,
      blockedReason: 'A dead character cannot benefit from a Long Rest.',
    };
  }

  if (
    sheet.edition === '2014' &&
    state.currentHp < 1 &&
    sheet.rulesMode === 'strict' &&
    !options.forceAllowAtZeroHp
  ) {
    return {
      nextState: { ...state },
      hpRestored: 0,
      hitDiceRestored: 0,
      exhaustionReduced: false,
      blockedReason:
        'Under 2014 rules (SRD 5.1), a character must have at least 1 HP at the start of a Long Rest to gain its benefits.',
    };
  }

  const maxHp = clampNonNegativeInt(sheet.maxHp.value);
  const hpRestored = Math.max(0, maxHp - state.currentHp);

  const totalHitDice = sheet.hitDice.reduce((sum, pool) => sum + pool.total, 0);
  // 2024 (SRD 5.2.1): Long Rest restores ALL spent Hit Dice; 2014 (SRD 5.1): half total (min 1)
  let restoreBudget =
    totalHitDice > 0
      ? sheet.edition === '2024'
        ? totalHitDice
        : Math.max(1, Math.floor(totalHitDice / 2))
      : 0;
  let hitDiceRestored = 0;

  const nextHitDiceUsed: Record<string, number> = { ...state.hitDiceUsed };
  const hasExplicitSelection =
    sheet.edition === '2014' &&
    options.recoverByDie !== undefined &&
    Object.values(options.recoverByDie).some((v) => typeof v === 'number' && v > 0);

  if (hasExplicitSelection && options.recoverByDie) {
    for (const pool of sheet.hitDice) {
      const currentUsed = Math.min(pool.total, readUsedHitDiceCount(nextHitDiceUsed, pool.die));
      const requested = clampNonNegativeInt(options.recoverByDie[pool.die] ?? 0);
      const restoredForPool = Math.min(currentUsed, requested, restoreBudget);
      writeUsedHitDiceCount(nextHitDiceUsed, pool.die, currentUsed - restoredForPool);
      restoreBudget -= restoredForPool;
      hitDiceRestored += restoredForPool;
    }
  } else {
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
  }

  const { nextConditions, exhaustionReduced } = reduceExhaustionConditions(
    removeCondition(state.activeConditions, 'unconscious'),
  );

  // 2024 Human Resourceful: gain Heroic Inspiration whenever you finish a Long Rest.
  const heroicInspirationGranted = Boolean(sheet.hasResourceful && !state.heroicInspiration);
  const nextHeroicInspiration = sheet.hasResourceful ? true : state.heroicInspiration;

  return {
    nextState: {
      ...state,
      currentHp: maxHp,
      tempHp: 0,
      usedSpellSlots: {},
      hitDiceUsed: nextHitDiceUsed,
      deathSaves: { successes: 0, failures: 0 },
      lifeStatus: 'alive',
      activeConditions: nextConditions,
      resourceUses: {},
      ...(nextHeroicInspiration !== undefined
        ? { heroicInspiration: nextHeroicInspiration }
        : {}),
    },
    hpRestored,
    hitDiceRestored,
    exhaustionReduced,
    ...(heroicInspirationGranted ? { heroicInspirationGranted: true } : {}),
  };
}
