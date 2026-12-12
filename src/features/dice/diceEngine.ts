export type AdvantageMode = 'normal' | 'advantage' | 'disadvantage';

export type DieRng = (sides: number) => number;

export interface DieTermResult {
  count: number;
  sides: number;
  sign: 1 | -1;
  rolls: number[];
  keptRolls: number[];
  droppedRolls: number[];
  subtotal: number;
}

export interface DiceRollResult {
  label: string;
  formula: string;
  total: number;
  rolls: number[];
  modifier: number;
  terms: DieTermResult[];
  isCrit: boolean;
  isFumble: boolean;
  advantageMode: AdvantageMode;
  minRollApplied?: boolean;
  rawD20?: number;
  timestamp: number;
}

type KeepMode = 'highest' | 'lowest' | null;

interface ParsedDieTerm {
  kind: 'die';
  sign: 1 | -1;
  count: number;
  sides: number;
  keepMode: KeepMode;
  keepCount: number | null;
}

interface ParsedModifierTerm {
  kind: 'modifier';
  value: number;
}

type ParsedTerm = ParsedDieTerm | ParsedModifierTerm;

const MAX_DICE_PER_TERM = 1000;
const MAX_TOTAL_DICE = 1000;
const MAX_FORMULA_TERMS = 32;
const MAX_MODIFIER_ABS = 1_000_000;
const MAX_DIE_SIDES = 10000;
const UINT32_RANGE = 0x1_0000_0000;

/**
 * Cryptographically uniform integer in [1, sides] using Web Crypto API
 * with rejection sampling to eliminate modulo bias.
 */
export function secureRandomDie(sides: number): number {
  if (!Number.isInteger(sides) || sides < 1) {
    throw new Error(`Invalid die sides: ${String(sides)}. Expected integer >= 1.`);
  }
  if (sides === 1) {
    return 1;
  }

  const cryptoObj = globalThis.crypto;
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') {
    throw new Error('Web Crypto API (crypto.getRandomValues) is not available.');
  }

  const limit = Math.floor(UINT32_RANGE / sides) * sides;
  const buffer = new Uint32Array(1);

  for (;;) {
    cryptoObj.getRandomValues(buffer);
    const raw = buffer[0];
    if (raw !== undefined && raw < limit) {
      return (raw % sides) + 1;
    }
  }
}

function parseFormulaTerms(formula: string): ParsedTerm[] {
  const trimmed = formula.trim();
  if (!trimmed) {
    throw new Error('Dice formula cannot be empty.');
  }

  const normalized = trimmed.replace(/\s*([+-])\s*/g, '$1');
  if (/\s/.test(normalized)) {
    throw new Error(`Invalid dice formula: "${formula}".`);
  }
  if (normalized.endsWith('+') || normalized.endsWith('-')) {
    throw new Error(`Incomplete dice formula: "${formula}".`);
  }

  const termPattern = /([+-]?)((?:\d+)?[dD]\d+(?:[kK][hlHL]\d+)?|\d+)/y;
  const terms: ParsedTerm[] = [];
  let cursor = 0;
  let totalDiceCount = 0;

  while (cursor < normalized.length) {
    if (terms.length >= MAX_FORMULA_TERMS) {
      throw new Error(
        `Formula exceeds maximum term limit (${MAX_FORMULA_TERMS}): "${formula}".`,
      );
    }
    termPattern.lastIndex = cursor;
    const match = termPattern.exec(normalized);
    if (!match) {
      throw new Error(`Invalid formula syntax: "${formula}".`);
    }

    const signSymbol = match[1] ?? '';
    const body = match[2] ?? '';

    if (cursor > 0 && signSymbol === '') {
      throw new Error(`Missing +/- operator in formula: "${formula}".`);
    }

    const sign: 1 | -1 = signSymbol === '-' ? -1 : 1;
    cursor = termPattern.lastIndex;

    const dieMatch = /^(\d+)?[dD](\d+)(?:[kK]([hlHL])(\d+))?$/.exec(body);
    if (dieMatch) {
      const rawCount = dieMatch[1];
      const rawSides = dieMatch[2];
      const rawKeepDir = dieMatch[3];
      const rawKeepCount = dieMatch[4];

      const count = rawCount !== undefined ? Number.parseInt(rawCount, 10) : 1;
      const sides = rawSides !== undefined ? Number.parseInt(rawSides, 10) : 0;

      if (!Number.isInteger(count) || count < 1 || count > MAX_DICE_PER_TERM) {
        throw new Error(
          `Invalid dice count (${String(count)}) in formula: "${formula}".`,
        );
      }
      totalDiceCount += count;
      if (totalDiceCount > MAX_TOTAL_DICE) {
        throw new Error(
          `Formula exceeds maximum total dice limit (${MAX_TOTAL_DICE}): "${formula}".`,
        );
      }
      if (!Number.isInteger(sides) || sides < 1 || sides > MAX_DIE_SIDES) {
        throw new Error(
          `Invalid die sides d${String(sides)} in formula: "${formula}".`,
        );
      }

      let keepMode: KeepMode = null;
      let keepCount: number | null = null;

      if (rawKeepDir !== undefined && rawKeepCount !== undefined) {
        const parsedKeepCount = Number.parseInt(rawKeepCount, 10);
        if (!Number.isInteger(parsedKeepCount) || parsedKeepCount < 1 || parsedKeepCount > count) {
          throw new Error(
            `Invalid keep modifier (k${rawKeepDir.toLowerCase()}${rawKeepCount}) in formula: "${formula}".`,
          );
        }
        keepMode = rawKeepDir.toLowerCase() === 'l' ? 'lowest' : 'highest';
        keepCount = parsedKeepCount;
      }

      terms.push({
        kind: 'die',
        sign,
        count,
        sides,
        keepMode,
        keepCount,
      });
    } else {
      const value = Number.parseInt(body, 10);
      if (!Number.isSafeInteger(value) || Math.abs(value) > MAX_MODIFIER_ABS) {
        throw new Error(`Invalid modifier "${body}" in formula: "${formula}".`);
      }
      terms.push({
        kind: 'modifier',
        value: sign * value,
      });
    }
  }

  if (terms.length === 0) {
    throw new Error(`Formula contains no terms: "${formula}".`);
  }

  return terms;
}

function selectKeptIndices(
  rolls: number[],
  keepMode: KeepMode,
  keepCount: number | null,
): Set<number> {
  if (!keepMode || keepCount === null || keepCount >= rolls.length) {
    return new Set(rolls.map((_, idx) => idx));
  }

  const indexed = rolls.map((value, idx) => ({ value, idx }));
  indexed.sort((a, b) => {
    if (keepMode === 'highest') {
      return b.value - a.value || a.idx - b.idx;
    }
    return a.value - b.value || a.idx - b.idx;
  });

  return new Set(indexed.slice(0, keepCount).map((entry) => entry.idx));
}

function formatDieTerm(
  term: ParsedDieTerm,
  effectiveCount: number,
  effectiveKeepCount: number | null,
  isFirst: boolean,
): string {
  const prefix = term.sign === -1 ? '-' : isFirst ? '' : '+';
  const keepSuffix =
    term.keepMode === 'highest' && effectiveKeepCount !== null
      ? `kh${effectiveKeepCount}`
      : term.keepMode === 'lowest' && effectiveKeepCount !== null
        ? `kl${effectiveKeepCount}`
        : '';
  return `${prefix}${effectiveCount}d${term.sides}${keepSuffix}`;
}

function formatSignedModifier(modifier: number, hasLeadingTerms: boolean): string {
  if (modifier === 0) {
    return hasLeadingTerms ? '' : '0';
  }
  if (modifier > 0) {
    return hasLeadingTerms ? `+${modifier}` : `${modifier}`;
  }
  return `-${Math.abs(modifier)}`;
}

function rollSingleValue(rng: DieRng, sides: number): number {
  const rolled = rng(sides);
  if (!Number.isInteger(rolled) || rolled < 1 || rolled > sides) {
    throw new Error(
      `RNG returned out-of-range value ${String(rolled)} for d${String(sides)}.`,
    );
  }
  return rolled;
}

/**
 * Parses and rolls a D&D 5e dice formula (e.g. "1d20+5", "4d6kh3", "1d8+1d6+4").
 * When `critical` is true, doubles the dice count of positive die terms while
 * keeping flat modifiers unchanged per 5e critical hit rules.
 */
export function rollFormula(options: {
  label: string;
  formula: string;
  critical?: boolean;
  rng?: DieRng;
}): DiceRollResult {
  const { label, formula, critical = false, rng = secureRandomDie } = options;
  const parsedTerms = parseFormulaTerms(formula);

  const termResults: DieTermResult[] = [];
  const formattedParts: string[] = [];
  const allRolls: number[] = [];
  let flatModifier = 0;

  for (const term of parsedTerms) {
    if (term.kind === 'modifier') {
      flatModifier += term.value;
      continue;
    }

    const effectiveCount = critical && term.sign === 1 ? term.count * 2 : term.count;
    const effectiveKeepCount =
      term.keepCount !== null && critical && term.sign === 1
        ? term.keepCount * 2
        : term.keepCount;
    const rolls: number[] = [];
    for (let i = 0; i < effectiveCount; i += 1) {
      rolls.push(rollSingleValue(rng, term.sides));
    }

    const keptIndices = selectKeptIndices(rolls, term.keepMode, effectiveKeepCount);
    const keptRolls: number[] = [];
    const droppedRolls: number[] = [];

    for (let idx = 0; idx < rolls.length; idx += 1) {
      const value = rolls[idx];
      if (value === undefined) continue;
      if (keptIndices.has(idx)) {
        keptRolls.push(value);
      } else {
        droppedRolls.push(value);
      }
    }

    const rawSum = keptRolls.reduce((sum, val) => sum + val, 0);
    const subtotal = term.sign * rawSum;

    termResults.push({
      count: effectiveCount,
      sides: term.sides,
      sign: term.sign,
      rolls,
      keptRolls,
      droppedRolls,
      subtotal,
    });
    allRolls.push(...rolls);
    formattedParts.push(
      formatDieTerm(term, effectiveCount, effectiveKeepCount, formattedParts.length === 0),
    );
  }

  const modString = formatSignedModifier(flatModifier, formattedParts.length > 0);
  if (modString) {
    formattedParts.push(modString);
  }

  const total =
    termResults.reduce((sum, term) => sum + term.subtotal, 0) + flatModifier;

  const singleTerm = termResults.length === 1 ? termResults[0] : undefined;
  const singleKept =
    !critical &&
    singleTerm !== undefined &&
    singleTerm.sign === 1 &&
    singleTerm.sides === 20 &&
    singleTerm.keptRolls.length === 1
      ? singleTerm.keptRolls[0]
      : undefined;

  return {
    label,
    formula: formattedParts.join(''),
    total,
    rolls: allRolls,
    modifier: flatModifier,
    terms: termResults,
    isCrit: singleKept === 20,
    isFumble: singleKept === 1,
    advantageMode: 'normal',
    timestamp: Date.now(),
  };
}

export const parseAndRollFormula = rollFormula;

/**
 * Rolls a d20 check with optional advantage/disadvantage, flat bonus, and minimum d20 floor (e.g. Silver Tongue).
 */
export function rollD20Check(options: {
  label: string;
  bonus: number;
  advantageMode?: AdvantageMode;
  minRoll?: number;
  critThreshold?: number;
  rng?: DieRng;
}): DiceRollResult {
  const {
    label,
    bonus,
    advantageMode = 'normal',
    minRoll,
    critThreshold = 20,
    rng = secureRandomDie,
  } = options;

  if (!Number.isInteger(bonus)) {
    throw new Error(`Invalid check bonus: ${String(bonus)}. Expected integer.`);
  }
  if (minRoll !== undefined && (!Number.isInteger(minRoll) || minRoll < 1 || minRoll > 20)) {
    throw new Error(`Invalid minRoll: ${String(minRoll)}. Expected integer in [1, 20].`);
  }
  const effectiveCritThreshold = Number.isInteger(critThreshold)
    ? Math.max(2, Math.min(20, critThreshold))
    : 20;

  const count = advantageMode === 'normal' ? 1 : 2;
  const rolls: number[] = [];
  for (let i = 0; i < count; i += 1) {
    rolls.push(rollSingleValue(rng, 20));
  }

  const keepMode: KeepMode =
    advantageMode === 'advantage'
      ? 'highest'
      : advantageMode === 'disadvantage'
        ? 'lowest'
        : null;

  const keptIndices = selectKeptIndices(rolls, keepMode, count === 2 ? 1 : null);
  const keptRolls: number[] = [];
  const droppedRolls: number[] = [];

  for (let idx = 0; idx < rolls.length; idx += 1) {
    const value = rolls[idx];
    if (value === undefined) continue;
    if (keptIndices.has(idx)) {
      keptRolls.push(value);
    } else {
      droppedRolls.push(value);
    }
  }

  const keptValue = keptRolls[0] ?? 0;
  const minRollApplied = minRoll !== undefined && keptValue < minRoll;
  const effectiveD20 = minRollApplied && minRoll !== undefined ? minRoll : keptValue;
  const baseFormula =
    advantageMode === 'advantage'
      ? '2d20kh1'
      : advantageMode === 'disadvantage'
        ? '2d20kl1'
        : '1d20';
  const bonusSuffix = bonus === 0 ? '' : bonus > 0 ? `+${bonus}` : `${bonus}`;

  const term: DieTermResult = {
    count,
    sides: 20,
    sign: 1,
    rolls,
    keptRolls,
    droppedRolls,
    subtotal: effectiveD20,
  };

  return {
    label,
    formula: `${baseFormula}${bonusSuffix}`,
    total: effectiveD20 + bonus,
    rolls,
    modifier: bonus,
    terms: [term],
    isCrit: keptValue >= effectiveCritThreshold,
    isFumble: effectiveD20 === 1,
    advantageMode,
    minRollApplied,
    rawD20: keptValue,
    timestamp: Date.now(),
  };
}
