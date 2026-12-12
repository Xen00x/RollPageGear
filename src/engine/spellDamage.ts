import type { EntryNode } from '@/types/entries';

/**
 * Pure RAW 5e (2014 + 2024) spell damage & upcast dice calculator.
 *
 * Extracts offensive damage formulas from compendium or custom spells,
 * resolves cantrip tier scaling by total character level (1/5/11/17), and
 * computes exact upcast dice totals for every castable slot level (including
 * per-level, every-two-levels, dual-component, and multi-projectile spells).
 */

export interface SpellDamageSourceInput {
  name?: string;
  level: number;
  entries: readonly EntryNode[];
  higherLevel?: readonly EntryNode[];
  damageInflict?: readonly string[];
  spellAttack?: readonly ('M' | 'R')[];
}

export interface SpellDamageScalingRule {
  kind: 'scaledamage' | 'projectile' | 'cantrip-tiers' | 'cantrip-beams';
  /** For `scaledamage`: discrete slot levels that grant a step (e.g. [2,4,6,8]) or null for +1 per level. */
  stepLevels?: number[];
  /** Base level from which steps begin. */
  startLevel: number;
  /** Dice increment per step (e.g. `1d6`, `2d8`, `3d6`). */
  stepDice?: string;
  /** Secondary base dice for dual-damage spells (e.g. Acid Arrow `2d4` later). */
  secondaryBase?: string;
  /** For projectile spells (Magic Missile, Scorching Ray): base projectile count & unit label. */
  baseCount?: number;
  unitLabel?: string;
  perLevelCount?: number;
  /** For cantrip tiers: explicit dice at character levels 1, 5, 11, 17. */
  cantripTiers?: {
    l1: string;
    l5: string;
    l11: string;
    l17: string;
  };
}

export interface ParsedSpellDamage {
  /** Base dice expression at the spell's base level (e.g. `8d6`, `1d4 + 1`, `10d6 + 40`). */
  baseFormula: string;
  /** Optional secondary damage formula (e.g. Acid Arrow delayed `2d4`). */
  secondaryFormula?: string;
  /** Primary damage type lowercase (e.g. `fire`, `force`, `necrotic`). */
  damageType?: string;
  /** True when the spell explicitly adds the caster's spellcasting ability modifier to damage. */
  addsSpellMod: boolean;
  /** Base spell level (0 for cantrips, 1–9 for leveled spells). */
  baseLevel: number;
  /** Optional scaling rule for cantrip tiers or higher-level spell slots. */
  scaling?: SpellDamageScalingRule;
}

export interface ComputedSpellDamage {
  /** Compact display string, e.g. `8d6 fire`, `4d10 fire`, `5×(1d4+1) force`, `2d8+5 force`. */
  displayText: string;
  /** Short dice-only display without damage type, e.g. `10d6`, `5×2d6`, `10d6+40`. */
  diceText: string;
  /** Rollable formula passed directly into `rollFormulaAction`, e.g. `10d6`, `5d4 + 5`, `2d8 + 5`. */
  rollFormula: string;
  /** Primary damage type if known. */
  damageType?: string;
  /** True when this cast level actually increases damage/projectiles over the base level. */
  isScaledUp: boolean;
  /** Optional secondary damage text (e.g. `+ 3d4 later`). */
  secondaryText?: string;
}

const KNOWN_DAMAGE_TYPES = new Set([
  'acid',
  'bludgeoning',
  'cold',
  'fire',
  'force',
  'lightning',
  'necrotic',
  'piercing',
  'poison',
  'psychic',
  'radiant',
  'slashing',
  'thunder',
]);

const WORD_NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

const MAX_ENTRY_DEPTH = 24;

function flattenEntryNodes(nodes?: readonly EntryNode[]): string {
  if (!nodes || nodes.length === 0) return '';
  const parts: string[] = [];

  const visit = (node: unknown, depth: number): void => {
    if (depth >= MAX_ENTRY_DEPTH) return;
    if (typeof node === 'string') {
      parts.push(node);
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) visit(item, depth + 1);
      return;
    }
    if (node && typeof node === 'object') {
      const rec = node as Record<string, unknown>;
      if (typeof rec.entry === 'string') parts.push(rec.entry);
      if (Array.isArray(rec.entries)) visit(rec.entries, depth + 1);
      if (Array.isArray(rec.items)) visit(rec.items, depth + 1);
      if (Array.isArray(rec.rows)) visit(rec.rows, depth + 1);
    }
  };

  visit(nodes, 0);
  return parts.join(' ');
}

function normalizeDiceExpr(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  // Normalize bare die like "d8" -> "1d8"
  return cleaned.replace(/^d(\d+)\b/i, '1d$1');
}

interface ParsedDiceParts {
  count: number;
  sides: number;
  flat: number;
}

function parseSimpleDiceExpr(expr: string): ParsedDiceParts | null {
  const match = normalizeDiceExpr(expr).match(
    /^(\d+)d(\d+)(?:\s*([+-])\s*(\d+))?$/i,
  );
  if (!match) return null;
  const count = Number.parseInt(match[1]!, 10);
  const sides = Number.parseInt(match[2]!, 10);
  const sign = match[3] === '-' ? -1 : 1;
  const flat = match[4] ? sign * Number.parseInt(match[4], 10) : 0;
  if (!Number.isFinite(count) || !Number.isFinite(sides) || count <= 0 || sides <= 0) {
    return null;
  }
  return { count, sides, flat };
}

function formatDiceParts(parts: ParsedDiceParts, compact = false): string {
  const base = `${parts.count}d${parts.sides}`;
  if (parts.flat === 0) return base;
  const sign = parts.flat > 0 ? '+' : '-';
  const abs = Math.abs(parts.flat);
  return compact ? `${base}${sign}${abs}` : `${base} ${sign} ${abs}`;
}

function addDiceFormula(baseExpr: string, stepExpr: string, steps: number): string {
  if (steps <= 0) return normalizeDiceExpr(baseExpr);
  const base = parseSimpleDiceExpr(baseExpr);
  const step = parseSimpleDiceExpr(stepExpr);
  if (base && step && base.sides === step.sides) {
    return formatDiceParts({
      count: base.count + step.count * steps,
      sides: base.sides,
      flat: base.flat + step.flat * steps,
    });
  }
  if (step) {
    const added = formatDiceParts({
      count: step.count * steps,
      sides: step.sides,
      flat: step.flat * steps,
    });
    return `${normalizeDiceExpr(baseExpr)} + ${added}`;
  }
  return normalizeDiceExpr(baseExpr);
}

function appendFlatMod(expr: string, mod: number): string {
  if (mod === 0) return normalizeDiceExpr(expr);
  const parsed = parseSimpleDiceExpr(expr);
  if (parsed) {
    return formatDiceParts({ ...parsed, flat: parsed.flat + mod });
  }
  const sign = mod > 0 ? '+' : '-';
  return `${normalizeDiceExpr(expr)} ${sign} ${Math.abs(mod)}`;
}

function compactFormula(expr: string): string {
  return normalizeDiceExpr(expr).replace(/\s*([+-])\s*/g, '$1');
}

function detectDamageTypeFromText(text: string): string | undefined {
  const m = text.match(
    /\b(acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder)\s+damage\b/i,
  );
  if (m?.[1]) {
    const lower = m[1].toLowerCase();
    if (KNOWN_DAMAGE_TYPES.has(lower)) return lower;
  }
  return undefined;
}

function parseNumberWord(raw: string): number | null {
  const lower = raw.trim().toLowerCase();
  if (lower in WORD_NUMBERS) return WORD_NUMBERS[lower]!;
  const n = Number.parseInt(lower, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function parseCantripTierUpgrades(
  baseFormula: string,
  combinedText: string,
): SpellDamageScalingRule | undefined {
  // Multi-beam cantrip (e.g. Eldritch Blast: two beams at 5th/level 5, three at 11, four at 17)
  if (
    /\b(?:two|2)\s+beams?\b/i.test(combinedText) &&
    /\b(?:three|3)\s+beams?\b/i.test(combinedText) &&
    /\b(?:four|4)\s+beams?\b/i.test(combinedText)
  ) {
    return {
      kind: 'cantrip-beams',
      startLevel: 0,
      baseCount: 1,
      unitLabel: 'beams',
    };
  }

  // Explicit tier dice in parentheses: 5th level ({@damage 2d10}), 11th level ({@damage 3d10}), 17th level ({@damage 4d10})
  // Also handles 2024 Shillelagh: levels 5 ({@damage d10}), 11 ({@damage d12}), and 17 ({@damage 2d6})
  const tierMatch = combinedText.match(
    /(?:5th\s+level|levels?\s+5)\s*\(\s*(?:\{@(?:damage|dice)\s+)?([^}|)]+)\}?\s*\).*?(?:11th\s+level|11)\s*\(\s*(?:\{@(?:damage|dice)\s+)?([^}|)]+)\}?\s*\).*?(?:17th\s+level|17)\s*\(\s*(?:\{@(?:damage|dice)\s+)?([^}|)]+)\}?\s*\)/i,
  );
  if (tierMatch?.[1] && tierMatch[2] && tierMatch[3]) {
    return {
      kind: 'cantrip-tiers',
      startLevel: 0,
      cantripTiers: {
        l1: normalizeDiceExpr(baseFormula),
        l5: normalizeDiceExpr(tierMatch[1]),
        l11: normalizeDiceExpr(tierMatch[2]),
        l17: normalizeDiceExpr(tierMatch[3]),
      },
    };
  }

  // Generic cantrip scaling sentence ("increases by 1d8 when you reach 5th level ... 11th ... 17th")
  const incMatch = combinedText.match(
    /damage\s+increases\s+by\s+(?:\{@damage\s+)?(\d*d\d+)\}?\s+when\s+you\s+reach\s+(?:5th\s+level|levels?\s+5)/i,
  );
  if (incMatch?.[1]) {
    const step = normalizeDiceExpr(incMatch[1]);
    return {
      kind: 'cantrip-tiers',
      startLevel: 0,
      cantripTiers: {
        l1: normalizeDiceExpr(baseFormula),
        l5: addDiceFormula(baseFormula, step, 1),
        l11: addDiceFormula(baseFormula, step, 2),
        l17: addDiceFormula(baseFormula, step, 3),
      },
    };
  }

  return undefined;
}

function parseHigherLevelScaling(
  baseLevel: number,
  baseFormula: string,
  entriesText: string,
  higherText: string,
): SpellDamageScalingRule | undefined {
  if (!higherText) return undefined;

  // 1. Structured 5e tag: `{@scaledamage base[;secondary]|levels|step}`
  const scaleTagMatch = higherText.match(/\{@scaled(?:amage|ice)\s+([^}]+)\}/i);
  if (scaleTagMatch?.[1]) {
    const parts = scaleTagMatch[1].split('|').map((s) => s.trim());
    const basePart = parts[0] ?? '';
    const levelPart = parts[1] ?? '';
    const stepDice = normalizeDiceExpr(parts[2] ?? '');

    if (stepDice && /\d+d\d+/i.test(stepDice)) {
      const baseSegments = basePart
        .split(';')
        .map((s) => normalizeDiceExpr(s))
        .filter(Boolean);
      const secondaryBase = baseSegments.length > 1 ? baseSegments[1] : undefined;

      if (levelPart.includes(',')) {
        const stepLevels = levelPart
          .split(',')
          .map((n) => Number.parseInt(n.trim(), 10))
          .filter((n) => Number.isFinite(n));
        if (stepLevels.length > 0) {
          return {
            kind: 'scaledamage',
            startLevel: stepLevels[0] ?? baseLevel,
            stepLevels,
            stepDice,
            secondaryBase,
          };
        }
      }

      const rangeMatch = levelPart.match(/^(\d+)\s*-\s*(\d+)$/);
      const startLevel = rangeMatch?.[1]
        ? Number.parseInt(rangeMatch[1], 10)
        : baseLevel;
      return {
        kind: 'scaledamage',
        startLevel,
        stepDice,
        secondaryBase,
      };
    }
  }

  // 2. Projectile-count upcast (Magic Missile: one more dart, Scorching Ray: one additional ray)
  const projHigherMatch = higherText.match(
    /(?:creates?|hurl|fire|shoot|add)s?\s+(one|\d+)\s+(?:more|additional)\s+(dart|ray|beam|missile|bolt|orb|meteor)s?\s+for\s+each\s+(?:spell\s+)?slot\s+level\s+above\s+(\d+)/i,
  );
  if (projHigherMatch?.[1] && projHigherMatch[2] && projHigherMatch[3]) {
    const perLevel = parseNumberWord(projHigherMatch[1]) ?? 1;
    const unitSingular = projHigherMatch[2].toLowerCase();
    const startLevel = Number.parseInt(projHigherMatch[3], 10) || baseLevel;
    const baseCountRegex = new RegExp(
      `\\b(one|two|three|four|five|six|seven|eight|nine|ten|\\d+)\\s+(?:[a-z-]+\\s+){0,2}${unitSingular}s?\\b`,
      'i',
    );
    const baseCountMatch = entriesText.match(baseCountRegex);
    const baseCount = baseCountMatch?.[1] ? parseNumberWord(baseCountMatch[1]) : null;
    if (baseCount && baseCount >= 1) {
      return {
        kind: 'projectile',
        startLevel,
        baseCount,
        perLevelCount: perLevel,
        unitLabel: `${unitSingular}s`,
      };
    }
  }

  // 3. Plain-text fallback for custom/homebrew spells
  const textScaleMatch = higherText.match(
    /damage\s+(?:\([^)]*\)\s+)?increases\s+by\s+(\d+d\d+(?:\s*[+-]\s*\d+)?)\s+for\s+(each|every\s+two)\s+(?:spell\s+)?slot\s+levels?\s+above\s+(\d+)/i,
  );
  if (textScaleMatch?.[1] && textScaleMatch[2] && textScaleMatch[3]) {
    const stepDice = normalizeDiceExpr(textScaleMatch[1]);
    const isEveryTwo = /every\s+two/i.test(textScaleMatch[2]);
    const startLevel = Number.parseInt(textScaleMatch[3], 10) || baseLevel;
    if (isEveryTwo) {
      const stepLevels: number[] = [];
      for (let lvl = startLevel; lvl <= 9; lvl += 2) stepLevels.push(lvl);
      return {
        kind: 'scaledamage',
        startLevel,
        stepLevels,
        stepDice,
      };
    }
    return {
      kind: 'scaledamage',
      startLevel,
      stepDice,
    };
  }

  // Validate baseFormula isn't unused
  void baseFormula;
  return undefined;
}

/**
 * Extracts offensive damage metadata from a compendium or custom spell.
 * Returns `null` for non-damaging / pure utility spells.
 */
export function extractSpellDamageInfo(
  spell: SpellDamageSourceInput,
): ParsedSpellDamage | null {
  const entriesText = flattenEntryNodes(spell.entries);
  const higherText = flattenEntryNodes(spell.higherLevel);
  const combinedText = higherText ? `${entriesText} ${higherText}` : entriesText;

  // Prefer explicit `{@damage ...}` tags from entries (most accurate across SRD 2014 & 2024)
  const damageTagMatches = [...entriesText.matchAll(/\{@damage\s+([^}]+)\}/gi)].map((m) =>
    normalizeDiceExpr(m[1]!.split('|')[0] ?? ''),
  );

  let baseFormula: string | null = null;
  let secondaryFormula: string | undefined;

  if (damageTagMatches.length > 0) {
    // Filter valid dice expressions
    const validTags = damageTagMatches.filter((t) => /\d+d\d+/i.test(t));
    if (validTags.length > 0) {
      baseFormula = validTags[0]!;
      // Check if spell has a secondary damage tag in the primary paragraph (like Acid Arrow 4d4 + 2d4)
      // while avoiding cantrip tier mentions like "5th level (2d10)"
      if (spell.level > 0 && validTags.length > 1 && higherText.includes(';')) {
        secondaryFormula = validTags[1];
      }
    }
  }

  // Fallback for custom spells written in plain text: e.g. "takes 3d8 radiant damage" or "deals 2d6 + 3 fire damage"
  if (!baseFormula) {
    const plainMatch = entriesText.match(
      /\b(\d+d\d+(?:\s*[+-]\s*\d+)?)\s+(acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder)\s+damage\b/i,
    );
    if (plainMatch?.[1]) {
      baseFormula = normalizeDiceExpr(plainMatch[1]);
    }
  }

  if (!baseFormula) return null;

  // Exclude spells whose only `{@damage}` mention is clearly not offensive (no damageInflict and no "damage" word)
  const explicitDamageType = spell.damageInflict?.[0]?.toLowerCase();
  const detectedType = detectDamageTypeFromText(entriesText);
  const damageType = explicitDamageType || detectedType;
  if (!damageType && !/\bdamage\b/i.test(entriesText)) {
    return null;
  }

  const addsSpellMod =
    /(?:\+|plus)\s+your\s+spellcasting\s+ability\s+modifier/i.test(entriesText);

  const scaling =
    spell.level === 0
      ? parseCantripTierUpgrades(baseFormula, combinedText)
      : parseHigherLevelScaling(spell.level, baseFormula, entriesText, higherText);

  // If scaling has explicit secondaryBase from `{@scaledamage 4d4;2d4|...}`, preserve it
  if (scaling?.secondaryBase && !secondaryFormula) {
    secondaryFormula = scaling.secondaryBase;
  }

  return {
    baseFormula,
    secondaryFormula,
    damageType,
    addsSpellMod,
    baseLevel: spell.level,
    scaling,
  };
}

/**
 * Computes the exact dice expression, rollable formula, and display label for a
 * spell cast at `castLevel` (for cantrips, scales automatically by `characterLevel`).
 */
export function computeSpellDamageAtLevel(
  parsed: ParsedSpellDamage,
  castLevel: number,
  options?: {
    characterLevel?: number;
    spellcastingMod?: number;
  },
): ComputedSpellDamage {
  const charLevel = Math.max(1, options?.characterLevel ?? 1);
  const spellMod = parsed.addsSpellMod ? (options?.spellcastingMod ?? 0) : 0;
  const typeSuffix = parsed.damageType ? ` ${parsed.damageType}` : '';

  // 1. Cantrip scaling by total character level (RAW 5e: 1 / 5 / 11 / 17)
  if (parsed.baseLevel === 0) {
    if (parsed.scaling?.kind === 'cantrip-beams') {
      const beams =
        charLevel >= 17 ? 4 : charLevel >= 11 ? 3 : charLevel >= 5 ? 2 : 1;
      const perBeam = appendFlatMod(parsed.baseFormula, spellMod);
      const compactPerBeam = compactFormula(perBeam);
      const diceText = beams > 1 ? `${beams}×${compactPerBeam}` : compactPerBeam;
      return {
        displayText: `${diceText}${typeSuffix}`,
        diceText,
        rollFormula: perBeam,
        damageType: parsed.damageType,
        isScaledUp: beams > 1,
      };
    }

    if (parsed.scaling?.kind === 'cantrip-tiers' && parsed.scaling.cantripTiers) {
      const tiers = parsed.scaling.cantripTiers;
      const tiered =
        charLevel >= 17
          ? tiers.l17
          : charLevel >= 11
            ? tiers.l11
            : charLevel >= 5
              ? tiers.l5
              : tiers.l1;
      const rollFormula = appendFlatMod(tiered, spellMod);
      const diceText = compactFormula(rollFormula);
      return {
        displayText: `${diceText}${typeSuffix}`,
        diceText,
        rollFormula,
        damageType: parsed.damageType,
        isScaledUp: charLevel >= 5,
      };
    }

    const rollFormula = appendFlatMod(parsed.baseFormula, spellMod);
    const diceText = compactFormula(rollFormula);
    return {
      displayText: `${diceText}${typeSuffix}`,
      diceText,
      rollFormula,
      damageType: parsed.damageType,
      isScaledUp: false,
    };
  }

  // 2. Leveled spells (base cast or upcast)
  const effectiveCast = Math.max(parsed.baseLevel, castLevel);

  if (parsed.scaling?.kind === 'projectile' && parsed.scaling.baseCount) {
    const extraLevels = Math.max(0, effectiveCast - parsed.scaling.startLevel);
    const totalCount =
      parsed.scaling.baseCount + extraLevels * (parsed.scaling.perLevelCount ?? 1);
    const perUnit = appendFlatMod(parsed.baseFormula, spellMod);
    const compactUnit = compactFormula(perUnit);
    const needsParens = /[+-]/.test(compactUnit);
    const diceText = needsParens
      ? `${totalCount}×(${compactUnit})`
      : `${totalCount}×${compactUnit}`;

    // For auto-hit darts (e.g. Magic Missile 1d4+1), rolling all darts at once is super convenient;
    // for attack-roll rays (Scorching Ray 2d6 per ray), roll one ray's dice (2d6) or total.
    const perUnitParts = parseSimpleDiceExpr(perUnit);
    const isAutoHitDart = parsed.scaling.unitLabel === 'darts' || parsed.scaling.unitLabel === 'missiles';
    const rollFormula =
      isAutoHitDart && perUnitParts
        ? formatDiceParts({
            count: perUnitParts.count * totalCount,
            sides: perUnitParts.sides,
            flat: perUnitParts.flat * totalCount,
          })
        : perUnit;

    return {
      displayText: `${diceText}${typeSuffix}`,
      diceText,
      rollFormula,
      damageType: parsed.damageType,
      isScaledUp: extraLevels > 0,
    };
  }

  if (parsed.scaling?.kind === 'scaledamage' && parsed.scaling.stepDice) {
    let steps: number;
    if (parsed.scaling.stepLevels && parsed.scaling.stepLevels.length > 0) {
      // Count discrete upgrade thresholds strictly above the first tier and <= effectiveCast
      const first = parsed.scaling.stepLevels[0]!;
      steps = parsed.scaling.stepLevels.filter(
        (lvl) => lvl > first && lvl <= effectiveCast,
      ).length;
    } else {
      steps = Math.max(0, effectiveCast - parsed.scaling.startLevel);
    }

    const scaledBase = addDiceFormula(parsed.baseFormula, parsed.scaling.stepDice, steps);
    const rollFormula = appendFlatMod(scaledBase, spellMod);
    const diceText = compactFormula(rollFormula);

    let secondaryText: string | undefined;
    if (parsed.secondaryFormula) {
      const scaledSec = addDiceFormula(
        parsed.secondaryFormula,
        parsed.scaling.stepDice,
        steps,
      );
      secondaryText = `+${compactFormula(scaledSec)} later`;
    }

    return {
      displayText: secondaryText
        ? `${diceText} (${secondaryText})${typeSuffix}`
        : `${diceText}${typeSuffix}`,
      diceText: secondaryText ? `${diceText} (${secondaryText})` : diceText,
      rollFormula,
      damageType: parsed.damageType,
      isScaledUp: steps > 0,
      secondaryText,
    };
  }

  // Non-scaling leveled offensive spell
  const rollFormula = appendFlatMod(parsed.baseFormula, spellMod);
  const diceText = compactFormula(rollFormula);
  return {
    displayText: `${diceText}${typeSuffix}`,
    diceText,
    rollFormula,
    damageType: parsed.damageType,
    isScaledUp: false,
  };
}
