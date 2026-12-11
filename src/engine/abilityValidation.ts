import { ABILITY_KEYS, type AbilityKey } from '@/db/schemas';

export interface AbilityAllocationResult {
  valid: boolean;
  totalPoints: number;
  validPoints: number;
  deltas: { ability: AbilityKey; amount: number }[];
  error?: string;
}

const ABILITY_KEY_SET = new Set<string>(ABILITY_KEYS);

function isAbilityKey(value: string): value is AbilityKey {
  return ABILITY_KEY_SET.has(value);
}

/**
 * Strictly validates ability bonus allocation tokens for:
 * - `'2024-background'` / `'tasha'`: ONLY `+2/+1` across 2 distinct eligible abilities
 *   OR `+1/+1/+1` across 3 distinct eligible abilities. Rejects `+3`, `+2/+2`, duplicates,
 *   negative values, and ineligible abilities.
 * - `'flexible-2014'`: exact count & amount across distinct eligible abilities
 *   (e.g. Half-Elf +1/+1 to two distinct non-CHA abilities).
 * - `'asi'`: exactly 2 points (`+2` to one ability or `+1/+1` to two distinct abilities).
 */
export function validateOriginAbilityAllocation(
  tokens: string[] | undefined,
  options: {
    mode: '2024-background' | 'tasha' | 'flexible-2014' | 'asi';
    allowedAbilities?: AbilityKey[];
    disallowedAbilities?: AbilityKey[];
    requiredPoints?: number;
    maxPerAbility?: number;
    expectedPickCount?: number;
  },
): AbilityAllocationResult {
  const list = tokens ?? [];
  const allowedSet =
    options.allowedAbilities && options.allowedAbilities.length > 0
      ? new Set<AbilityKey>(options.allowedAbilities)
      : null;
  const disallowedSet =
    options.disallowedAbilities && options.disallowedAbilities.length > 0
      ? new Set<AbilityKey>(options.disallowedAbilities)
      : null;

  const requiredPoints =
    options.requiredPoints ?? (options.mode === 'asi' ? 2 : 3);
  const maxPerAbility =
    options.maxPerAbility ?? (options.mode === 'flexible-2014' ? 1 : 2);

  const seen = new Set<AbilityKey>();
  const deltas: { ability: AbilityKey; amount: number }[] = [];
  let totalPoints = 0;
  let validPoints = 0;
  let firstError: string | undefined;

  for (const rawToken of list) {
    const token = rawToken.trim();
    if (!token) continue;
    const colonIdx = token.indexOf(':');

    let abilityRaw: string;
    let amount: number;
    if (colonIdx === -1) {
      abilityRaw = token;
      amount = 1;
    } else {
      abilityRaw = token.slice(0, colonIdx).trim();
      const amountRaw = token.slice(colonIdx + 1).trim();
      if (!/^\+?\d+$/.test(amountRaw)) {
        firstError ??= `Invalid ability bonus value "${amountRaw}"`;
        continue;
      }
      amount = Number(amountRaw);
    }

    if (!isAbilityKey(abilityRaw)) {
      firstError ??= `Unknown ability "${abilityRaw}"`;
      continue;
    }

    if (!Number.isInteger(amount) || amount < 1) {
      firstError ??= 'Ability bonus must be a positive integer';
      continue;
    }

    totalPoints += amount;

    if (amount > maxPerAbility) {
      firstError ??= `Maximum +${maxPerAbility} to a single ability score (got +${amount} on ${abilityRaw.toUpperCase()})`;
      continue;
    }

    if (seen.has(abilityRaw)) {
      firstError ??= `Duplicate ability score "${abilityRaw.toUpperCase()}"`;
      continue;
    }

    if (allowedSet && !allowedSet.has(abilityRaw)) {
      firstError ??= `Ability "${abilityRaw.toUpperCase()}" is not eligible for this selection`;
      continue;
    }

    if (disallowedSet && disallowedSet.has(abilityRaw)) {
      firstError ??= `Ability "${abilityRaw.toUpperCase()}" cannot be selected for this bonus`;
      continue;
    }

    seen.add(abilityRaw);
    deltas.push({ ability: abilityRaw, amount });
    validPoints += amount;
  }

  if (firstError) {
    return { valid: false, totalPoints, validPoints, deltas, error: firstError };
  }

  if (totalPoints !== requiredPoints) {
    return {
      valid: false,
      totalPoints,
      validPoints,
      deltas,
      error: `Must allocate exactly ${requiredPoints} points (got ${totalPoints})`,
    };
  }

  if (options.mode === '2024-background' || options.mode === 'tasha') {
    const sorted = deltas.map((d) => d.amount).sort((a, b) => b - a);
    const isTwoOne = sorted.length === 2 && sorted[0] === 2 && sorted[1] === 1;
    const isOneOneOne =
      sorted.length === 3 && sorted[0] === 1 && sorted[1] === 1 && sorted[2] === 1;
    if (!isTwoOne && !isOneOneOne) {
      return {
        valid: false,
        totalPoints,
        validPoints,
        deltas,
        error: 'Distribution must be +2/+1 on two distinct abilities or +1/+1/+1 on three distinct abilities',
      };
    }
  } else if (options.mode === 'asi') {
    const sorted = deltas.map((d) => d.amount).sort((a, b) => b - a);
    const isPlusTwo = sorted.length === 1 && sorted[0] === 2;
    const isPlusOneOne = sorted.length === 2 && sorted[0] === 1 && sorted[1] === 1;
    if (!isPlusTwo && !isPlusOneOne) {
      return {
        valid: false,
        totalPoints,
        validPoints,
        deltas,
        error: 'ASI must be +2 to one ability or +1/+1 to two distinct abilities',
      };
    }
  } else if (
    options.expectedPickCount !== undefined &&
    deltas.length !== options.expectedPickCount
  ) {
    return {
      valid: false,
      totalPoints,
      validPoints,
      deltas,
      error: `Must choose ${options.expectedPickCount} distinct abilities`,
    };
  }

  return { valid: true, totalPoints, validPoints, deltas };
}
