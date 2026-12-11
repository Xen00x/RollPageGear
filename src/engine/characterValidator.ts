import {
  ABILITY_KEYS,
  type AbilityKey,
  type CharacterRecord,
  type CompendiumClass,
  type CompendiumFeat,
  type CompendiumSpell,
  type RulesMode,
} from '@/db/schemas';
import type { CompendiumContext } from '@/engine/compendiumContext';
import {
  validateOriginAbilityAllocation,
  type AbilityAllocationResult,
} from '@/engine/abilityValidation';
import { resolvePendingChoices } from '@/engine/choiceResolver';

export { validateOriginAbilityAllocation, type AbilityAllocationResult };
import {
  canonicalSpellKey,
  computeCharacterSpellQuota,
  getEffectiveSubclassExpandedSpellNames,
  getMaxSpellLevelForClass,
  hasClassSpellcastingAtLevel,
} from '@/engine/spellLimits';

export interface ValidationIssue {
  code: string;
  severity: 'error' | 'warning';
  field?: string;
  message: string;
}

export interface CharacterValidationResult {
  valid: boolean;
  rulesMode: RulesMode;
  isDraft: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

const ABILITY_KEY_SET = new Set<string>(ABILITY_KEYS);

function isAbilityKey(value: string): value is AbilityKey {
  return ABILITY_KEY_SET.has(value);
}

export function getRulesMode(character: Pick<CharacterRecord, 'rulesConfig'>): RulesMode {
  return character.rulesConfig.rulesMode ?? 'strict';
}

export interface MulticlassRequirement {
  /** Each group is an AND condition; abilities inside a group are OR alternatives (e.g. Fighter: STR 13 OR DEX 13). */
  allOf: { anyOf: AbilityKey[]; minScore: number }[];
  label: string;
}

export const MULTICLASS_PREREQUISITES: Readonly<Record<string, MulticlassRequirement>> = {
  barbarian: { allOf: [{ anyOf: ['str'], minScore: 13 }], label: 'STR 13+' },
  bard: { allOf: [{ anyOf: ['cha'], minScore: 13 }], label: 'CHA 13+' },
  cleric: { allOf: [{ anyOf: ['wis'], minScore: 13 }], label: 'WIS 13+' },
  druid: { allOf: [{ anyOf: ['wis'], minScore: 13 }], label: 'WIS 13+' },
  fighter: { allOf: [{ anyOf: ['str', 'dex'], minScore: 13 }], label: 'STR 13+ or DEX 13+' },
  monk: {
    allOf: [
      { anyOf: ['dex'], minScore: 13 },
      { anyOf: ['wis'], minScore: 13 },
    ],
    label: 'DEX 13+ and WIS 13+',
  },
  paladin: {
    allOf: [
      { anyOf: ['str'], minScore: 13 },
      { anyOf: ['cha'], minScore: 13 },
    ],
    label: 'STR 13+ and CHA 13+',
  },
  ranger: {
    allOf: [
      { anyOf: ['dex'], minScore: 13 },
      { anyOf: ['wis'], minScore: 13 },
    ],
    label: 'DEX 13+ and WIS 13+',
  },
  rogue: { allOf: [{ anyOf: ['dex'], minScore: 13 }], label: 'DEX 13+' },
  sorcerer: { allOf: [{ anyOf: ['cha'], minScore: 13 }], label: 'CHA 13+' },
  warlock: { allOf: [{ anyOf: ['cha'], minScore: 13 }], label: 'CHA 13+' },
  wizard: { allOf: [{ anyOf: ['int'], minScore: 13 }], label: 'INT 13+' },
  artificer: { allOf: [{ anyOf: ['int'], minScore: 13 }], label: 'INT 13+' },
};

function classBaseName(classDef: CompendiumClass | undefined, classId: string): string {
  if (classDef?.name) return classDef.name.trim().toLowerCase();
  return classId.split('_')[0]?.replace(/-/g, ' ').trim().toLowerCase() ?? '';
}

export function meetsClassMulticlassPrereq(
  classNameOrId: string,
  abilityScores: Record<AbilityKey, number>,
): { met: boolean; label: string } {
  const key = classNameOrId.split('_')[0]?.replace(/-/g, ' ').trim().toLowerCase() ?? '';
  const req = MULTICLASS_PREREQUISITES[key];
  if (!req) return { met: true, label: '' };
  const met = req.allOf.every((group) =>
    group.anyOf.some((ab) => (abilityScores[ab] ?? 0) >= group.minScore),
  );
  return { met, label: req.label };
}

/**
 * Checks SRD 5.1 / 5.2.1 multiclassing ability score prerequisites:
 * Character must meet the prerequisites for BOTH all existing classes AND the target new class.
 */
export function checkMulticlassEligibility(
  character: CharacterRecord,
  targetClass: CompendiumClass | string,
  abilityScores: Record<AbilityKey, number>,
  ctx?: CompendiumContext,
): { eligible: boolean; unmetRequirements: string[] } {
  const unmetRequirements: string[] = [];

  for (const existing of character.choices.classes) {
    const def = ctx?.classes[existing.classId];
    const name = def?.name ?? existing.classId;
    const check = meetsClassMulticlassPrereq(classBaseName(def, existing.classId), abilityScores);
    if (!check.met) {
      unmetRequirements.push(`Current class ${name} requires ${check.label}`);
    }
  }

  const targetName = typeof targetClass === 'string' ? targetClass : targetClass.name;
  const targetKey =
    typeof targetClass === 'string'
      ? targetClass
      : classBaseName(targetClass, targetClass.id);
  const targetCheck = meetsClassMulticlassPrereq(targetKey, abilityScores);
  if (!targetCheck.met) {
    unmetRequirements.push(`${targetName} requires ${targetCheck.label}`);
  }

  return {
    eligible: unmetRequirements.length === 0,
    unmetRequirements,
  };
}

export type FeatSlotKind = 'origin' | 'asi' | 'epicBoon' | 'fightingStyle' | 'feature';

export function checkFeatEligibility(
  feat: CompendiumFeat,
  params: {
    character: CharacterRecord;
    ctx: CompendiumContext;
    totalLevel: number;
    slotKind: FeatSlotKind;
    abilityScores: Record<AbilityKey, number>;
    existingFeatIds: ReadonlySet<string>;
  },
): { eligible: boolean; reasons: string[] } {
  const { character, ctx, totalLevel, slotKind, abilityScores, existingFeatIds } = params;
  const reasons: string[] = [];

  if (feat.edition !== character.edition) {
    reasons.push(`Requires ${feat.edition} edition rules`);
  }

  if (!feat.repeatable && existingFeatIds.has(feat.id)) {
    reasons.push('Already taken (not repeatable)');
  }

  // Category checks for 2024 feat slots
  if (character.edition === '2024') {
    if (slotKind === 'origin' && feat.category !== 'origin') {
      reasons.push('Must be an Origin feat');
    }
    if (slotKind === 'fightingStyle' && feat.category !== 'fightingStyle') {
      reasons.push('Must be a Fighting Style feat');
    }
    if (feat.category === 'epicBoon' && totalLevel < 19) {
      reasons.push('Requires character level 19+ (Epic Boon)');
    }
    if (feat.category === 'general' && totalLevel < 4) {
      reasons.push('Requires character level 4+ (General Feat)');
    }
    if (feat.category === 'fightingStyle' && slotKind !== 'fightingStyle') {
      const hasFightingStyleFeature = character.choices.classes.some((c) => {
        const clsDef = ctx.classes[c.classId];
        if (!clsDef) return false;
        for (let l = 1; l <= c.level; l += 1) {
          if (
            (clsDef.featuresByLevel[String(l)] ?? []).some(
              (f) => f.name.trim().toLowerCase() === 'fighting style',
            )
          ) {
            return true;
          }
        }
        return false;
      });
      if (!hasFightingStyleFeature) {
        reasons.push('Requires the Fighting Style class feature');
      }
    }
  }

  // Parse prerequisite text (Level N+, Ability N+, Spellcasting / Pact Magic)
  const prereq = feat.prerequisite?.trim();
  if (prereq) {
    const levelMatch = prereq.match(/level\s+(\d+)\+/i);
    if (levelMatch?.[1]) {
      const reqLvl = Number.parseInt(levelMatch[1], 10);
      if (Number.isFinite(reqLvl) && totalLevel < reqLvl) {
        reasons.push(`Requires Level ${reqLvl}+ (current Lv. ${totalLevel})`);
      }
    }

    if (/spellcasting|pact magic/i.test(prereq)) {
      const hasSpellcasting = character.choices.classes.some((c) => {
        const clsDef = ctx.classes[c.classId];
        const subDef = c.subclassId ? ctx.subclasses[c.subclassId] : undefined;
        return hasClassSpellcastingAtLevel(
          clsDef,
          subDef,
          c.level,
          character.edition,
          c.classId,
          c.subclassId,
        );
      });
      if (!hasSpellcasting) {
        reasons.push('Requires Spellcasting or Pact Magic feature');
      }
    }

    if (/fighting style\s+feature/i.test(prereq) && slotKind !== 'fightingStyle') {
      const hasFs = character.choices.classes.some((c) => {
        const clsDef = ctx.classes[c.classId];
        if (!clsDef) return false;
        for (let l = 1; l <= c.level; l += 1) {
          if (
            (clsDef.featuresByLevel[String(l)] ?? []).some(
              (f) => f.name.trim().toLowerCase() === 'fighting style',
            )
          ) {
            return true;
          }
        }
        return false;
      });
      if (!hasFs && !reasons.includes('Requires the Fighting Style class feature')) {
        reasons.push('Requires the Fighting Style class feature');
      }
    }

    // Check ability score thresholds like "STR 13+" or "DEX 13+ or STR 13+"
    const segments = prereq.split(',');
    for (const seg of segments) {
      const abMatches = Array.from(
        seg.matchAll(/\b(STR|DEX|CON|INT|WIS|CHA)\s+(\d+)\+?/gi),
      );
      if (abMatches.length === 0) continue;
      const isOr = /\bor\b/i.test(seg);
      if (isOr) {
        const anyMet = abMatches.some((m) => {
          const ab = m[1]?.toLowerCase() as AbilityKey;
          const req = Number.parseInt(m[2] ?? '0', 10);
          return (abilityScores[ab] ?? 0) >= req;
        });
        if (!anyMet) {
          reasons.push(`Requires ${seg.trim()}`);
        }
      } else {
        for (const m of abMatches) {
          const ab = m[1]?.toLowerCase() as AbilityKey;
          const req = Number.parseInt(m[2] ?? '0', 10);
          if ((abilityScores[ab] ?? 0) < req) {
            reasons.push(`Requires ${m[1]?.toUpperCase()} ${req}+ (current ${abilityScores[ab] ?? 0})`);
          }
        }
      }
    }
  }

  return {
    eligible: reasons.length === 0,
    reasons,
  };
}

/**
 * Estimates character ability scores from base + origin + ASIs + feat choices
 * for validator prerequisite checks without creating a circular dependency on modifierPipeline.
 */
function estimateAbilityScoresForValidation(
  character: CharacterRecord,
  ctx: CompendiumContext,
): Record<AbilityKey, number> {
  const scores: Record<AbilityKey, number> = { ...character.choices.baseAbilities };

  const applyTokens = (tokens: string[] | undefined, cap = 20): void => {
    if (!tokens) return;
    for (const raw of tokens) {
      const trimmed = raw.trim();
      if (!trimmed || trimmed.startsWith('feat:')) continue;
      const colonIdx = trimmed.indexOf(':');
      const ab = (colonIdx === -1 ? trimmed : trimmed.slice(0, colonIdx)).trim();
      const amt = colonIdx === -1 ? 1 : Number(trimmed.slice(colonIdx + 1).trim());
      if (isAbilityKey(ab) && Number.isFinite(amt) && amt !== 0) {
        scores[ab] = Math.min(cap, scores[ab] + amt);
      }
    }
  };

  if (character.edition === '2024') {
    const bgRes = validateOriginAbilityAllocation(
      character.choices.selections['background:ability'],
      {
        mode: '2024-background',
        allowedAbilities: ctx.background?.abilityBonusOptions,
      },
    );
    if (bgRes.valid) {
      for (const d of bgRes.deltas) {
        scores[d.ability] = Math.min(20, scores[d.ability] + d.amount);
      }
    }
  } else if (character.rulesConfig.useTashaAbilityRules) {
    const tashaRes = validateOriginAbilityAllocation(
      character.choices.selections['tasha:ability'],
      { mode: 'tasha' },
    );
    if (tashaRes.valid) {
      for (const d of tashaRes.deltas) {
        scores[d.ability] = Math.min(20, scores[d.ability] + d.amount);
      }
    }
  } else {
    if (ctx.species?.abilityBonuses) {
      for (const ab of ABILITY_KEYS) {
        const val = ctx.species.abilityBonuses[ab];
        if (typeof val === 'number') scores[ab] += val;
      }
    }
    applyTokens(character.choices.selections['species:ability'], 20);
  }

  for (const cls of character.choices.classes) {
    const clsDef = ctx.classes[cls.classId];
    for (const asiLvl of clsDef?.asiLevels ?? []) {
      if (asiLvl > cls.level) continue;
      const asiKey = `asi:${cls.classId}:${asiLvl}`;
      const sel = character.choices.selections[asiKey] ?? [];
      for (const tok of sel) {
        if (tok.startsWith('feat:')) {
          const featId = tok.slice(5);
          const feat = ctx.feats[featId];
          const cap = feat?.category === 'epicBoon' ? 30 : 20;
          const scopedTokens =
            character.choices.selections[`feat_ability:${asiKey}:${featId}`] ??
            character.choices.selections[`feat_ability:${featId}`];
          applyTokens(scopedTokens, cap);
        }
      }
      applyTokens(sel, 20);
    }
  }

  return scores;
}

/**
 * Unified central RAW validator invoked across Wizard, Level Up, Quick Edit, Import, and Sheet.
 */
export function validateCharacter(
  character: CharacterRecord,
  ctx: CompendiumContext,
  options?: { spellsById?: ReadonlyMap<string, CompendiumSpell> },
): CharacterValidationResult {
  const rulesMode = getRulesMode(character);
  const isDraft = character.isDraft === true;
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  const pushIssue = (
    code: string,
    message: string,
    field?: string,
    strictOnly = true,
  ): void => {
    const severity: 'error' | 'warning' =
      strictOnly && rulesMode !== 'strict' ? 'warning' : 'error';
    const issue: ValidationIssue = { code, severity, field, message };
    if (severity === 'error') errors.push(issue);
    else warnings.push(issue);
  };

  // 1. Edition isolation checks
  if (ctx.species && ctx.species.edition !== character.edition) {
    pushIssue(
      'EDITION_MISMATCH_SPECIES',
      `Species "${ctx.species.name}" is ${ctx.species.edition}, but character edition is ${character.edition}`,
      'choices.speciesId',
    );
  }
  if (ctx.background && ctx.background.edition !== character.edition) {
    pushIssue(
      'EDITION_MISMATCH_BACKGROUND',
      `Background "${ctx.background.name}" is ${ctx.background.edition}, but character edition is ${character.edition}`,
      'choices.backgroundId',
    );
  }
  for (const cls of character.choices.classes) {
    const clsDef = ctx.classes[cls.classId];
    if (clsDef && clsDef.edition !== character.edition) {
      pushIssue(
        'EDITION_MISMATCH_CLASS',
        `Class "${clsDef.name}" is ${clsDef.edition}, but character edition is ${character.edition}`,
        `choices.classes.${cls.classId}`,
      );
    }
    if (cls.subclassId) {
      const subDef = ctx.subclasses[cls.subclassId];
      if (subDef && subDef.edition !== character.edition) {
        pushIssue(
          'EDITION_MISMATCH_SUBCLASS',
          `Subclass "${subDef.name}" is ${subDef.edition}, but character edition is ${character.edition}`,
          `choices.classes.${cls.classId}.subclassId`,
        );
      }
    }
  }

  // 2a. Point Buy budget verification (Strict RAW: 27 points, base scores 8..15)
  if (character.rulesConfig.abilityGenMethod === 'pointBuy') {
    const PB_COST: Readonly<Record<number, number>> = {
      8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9,
    };
    let spent = 0;
    let outOfRange = false;
    for (const ab of ABILITY_KEYS) {
      const score = character.choices.baseAbilities[ab];
      const cost = PB_COST[score];
      if (cost === undefined) {
        outOfRange = true;
      } else {
        spent += cost;
      }
    }
    if (outOfRange) {
      pushIssue(
        'INVALID_POINT_BUY',
        'Point Buy base ability scores must each be between 8 and 15',
        'choices.baseAbilities',
      );
    } else if (spent !== 27) {
      pushIssue(
        'INVALID_POINT_BUY',
        `Point Buy requires spending 27 points (currently ${spent} spent)`,
        'choices.baseAbilities',
      );
    }
  }

  // 2. Origin ability bonus allocation shape (C-02)
  if (character.edition === '2024' && character.choices.backgroundId) {
    const bgRes = validateOriginAbilityAllocation(
      character.choices.selections['background:ability'],
      {
        mode: '2024-background',
        allowedAbilities: ctx.background?.abilityBonusOptions,
      },
    );
    if (!bgRes.valid) {
      pushIssue(
        'INVALID_BACKGROUND_ABILITIES',
        bgRes.error ?? 'Invalid 2024 Background ability bonus allocation',
        'selections.background:ability',
      );
    }
  } else if (
    character.edition === '2014' &&
    character.rulesConfig.useTashaAbilityRules &&
    character.choices.speciesId
  ) {
    const tashaRes = validateOriginAbilityAllocation(
      character.choices.selections['tasha:ability'],
      { mode: 'tasha' },
    );
    if (!tashaRes.valid) {
      pushIssue(
        'INVALID_TASHA_ABILITIES',
        tashaRes.error ?? 'Invalid flexible origin ability bonus allocation',
        'selections.tasha:ability',
      );
    }
  } else if (
    character.edition === '2014' &&
    ctx.species?.abilityBonusFlexible &&
    ctx.species.abilityBonusFlexible.length > 0
  ) {
    const expectedCount = ctx.species.abilityBonusFlexible.reduce((s, e) => s + e.count, 0);
    const requiredPoints = ctx.species.abilityBonusFlexible.reduce(
      (s, e) => s + e.count * Math.abs(e.amount),
      0,
    );
    const disallowed = ctx.species.abilityBonuses
      ? (ABILITY_KEYS.filter((ab) => (ctx.species?.abilityBonuses?.[ab] ?? 0) > 0) as AbilityKey[])
      : undefined;
    const flexRes = validateOriginAbilityAllocation(
      character.choices.selections['species:ability'],
      {
        mode: 'flexible-2014',
        requiredPoints,
        expectedPickCount: expectedCount,
        maxPerAbility: Math.max(...ctx.species.abilityBonusFlexible.map((e) => Math.abs(e.amount))),
        disallowedAbilities: disallowed,
      },
    );
    if (!flexRes.valid) {
      pushIssue(
        'INVALID_SPECIES_ABILITIES',
        flexRes.error ?? 'Invalid species flexible ability bonus allocation',
        'selections.species:ability',
      );
    }
  }

  // 3. Pending mandatory choices (C-01)
  const pending = resolvePendingChoices(character, ctx);
  for (const item of pending) {
    pushIssue(
      'PENDING_CHOICE',
      `${item.label} (${item.sourceLabel}): ${item.remainingCount} remaining`,
      item.selectionKey,
    );
  }

  // 4. Multiclass ability score prerequisites (C-04)
  const totalLevel = character.choices.classes.reduce((sum, c) => sum + c.level, 0);
  const estimatedScores = estimateAbilityScoresForValidation(character, ctx);
  if (character.choices.classes.length > 1) {
    for (const cls of character.choices.classes) {
      const def = ctx.classes[cls.classId];
      const check = meetsClassMulticlassPrereq(
        classBaseName(def, cls.classId),
        estimatedScores,
      );
      if (!check.met) {
        pushIssue(
          'MULTICLASS_PREREQUISITE',
          `Multiclassing with ${def?.name ?? cls.classId} requires ${check.label}`,
          `choices.classes.${cls.classId}`,
        );
      }
    }
  }

  // 5. ASI, Feat prerequisites, category, repeatability (C-03)
  const seenFeats = new Set<string>();
  const validateFeatToken = (
    featId: string,
    slotKind: FeatSlotKind,
    field: string,
    levelForCheck: number,
  ): void => {
    const feat = ctx.feats[featId];
    if (!feat) return;
    const elig = checkFeatEligibility(feat, {
      character,
      ctx,
      totalLevel: levelForCheck,
      slotKind,
      abilityScores: estimatedScores,
      existingFeatIds: seenFeats,
    });
    if (!elig.eligible) {
      pushIssue(
        'FEAT_PREREQUISITE',
        `Feat "${feat.name}" is not eligible: ${elig.reasons.join('; ')}`,
        field,
      );
    }
    seenFeats.add(feat.id);
  };

  if (ctx.background?.originFeatId) {
    validateFeatToken(ctx.background.originFeatId, 'origin', 'background.originFeatId', totalLevel);
  }
  for (const raw of character.choices.selections['species:originFeat'] ?? []) {
    const featId = raw.startsWith('feat:') ? raw.slice(5) : raw;
    if (featId) {
      validateFeatToken(featId, 'origin', 'selections.species:originFeat', totalLevel);
    }
  }

  for (const cls of character.choices.classes) {
    const clsDef = ctx.classes[cls.classId];
    for (const asiLvl of clsDef?.asiLevels ?? []) {
      if (asiLvl > cls.level) continue;
      const key = `asi:${cls.classId}:${asiLvl}`;
      const sel = (character.choices.selections[key] ?? []).filter((v) => v.trim().length > 0);
      if (sel.length === 0) continue;
      const featTokens = sel.filter((t) => t.startsWith('feat:'));
      if (featTokens.length > 0) {
        if (featTokens.length > 1) {
          pushIssue(
            'INVALID_ASI_SELECTION',
            `Only one feat may be chosen per ASI slot (${key})`,
            key,
          );
        }
        const slotKind: FeatSlotKind =
          character.edition === '2024' && totalLevel >= 19 ? 'epicBoon' : 'asi';
        validateFeatToken(featTokens[0]!.slice(5), slotKind, key, totalLevel);
      } else {
        const asiRes = validateOriginAbilityAllocation(sel, { mode: 'asi' });
        if (!asiRes.valid) {
          pushIssue(
            'INVALID_ASI_ALLOCATION',
            `${clsDef?.name ?? cls.classId} Lv. ${asiLvl}: ${asiRes.error}`,
            key,
          );
        }
      }
    }
  }

  // 6. Spellcasting completeness, per-class spell level limits, and edition isolation (M-01, M-03, C-05)
  const spellsById =
    options?.spellsById ?? new Map<string, CompendiumSpell>(Object.entries(ctx.spells));
  const abMods: Partial<Record<AbilityKey, number>> = {};
  for (const ab of ABILITY_KEYS) {
    abMods[ab] = Math.floor((estimatedScores[ab] - 10) / 2);
  }
  const quota = computeCharacterSpellQuota(character, ctx, spellsById, abMods);

  for (const unresolved of quota.unresolvedBonusRefs) {
    pushIssue(
      unresolved.editionMismatch ? 'EDITION_MISMATCH_BONUS_SPELL' : 'UNRESOLVED_BONUS_SPELL',
      unresolved.error ?? `Unresolved bonus spell "${unresolved.rawRef}"`,
      'subclasses.bonusSpells',
    );
  }

  // Check edition mismatch on prepared / known spells
  const allChosenSpellIds = new Set<string>([
    ...character.choices.preparedSpellIds,
    ...(character.choices.knownSpellIds ?? []),
  ]);
  for (const spId of allChosenSpellIds) {
    const sp = spellsById.get(spId);
    if (sp && sp.edition !== character.edition) {
      pushIssue(
        'EDITION_MISMATCH_SPELL',
        `Spell "${sp.name}" (${sp.id}) belongs to ${sp.edition}, not ${character.edition}`,
        'choices.preparedSpellIds',
      );
    }
  }

  // Check 2014 Lv 1 Paladin / Ranger shouldn't have class leveled spells when no caster class grants them
  if (quota.perClass.length === 0 && character.choices.preparedSpellIds.length > 0) {
    const hasNonBonusLeveled = character.choices.preparedSpellIds.some((id) => {
      const sp = spellsById.get(id);
      return sp ? sp.level > 0 : true;
    });
    if (hasNonBonusLeveled) {
      pushIssue(
        'UNAVAILABLE_SPELLCASTING',
        'Character does not have Spellcasting unlocked at this class level and edition',
        'choices.preparedSpellIds',
      );
    }
  }

  // Check max spell level per class (strict per-class multiclass enforcement) & Wizard spellbook / starting spell requirements
  if (quota.perClass.length > 0) {
    const classExpandedMap = new Map<string, Set<string>>();
    for (const cls of character.choices.classes) {
      const subDef = cls.subclassId ? ctx.subclasses[cls.subclassId] : undefined;
      const q = quota.perClass.find((entry) => entry.classId === cls.classId);
      if (subDef && q) {
        classExpandedMap.set(
          cls.classId,
          getEffectiveSubclassExpandedSpellNames(subDef, q.maxSpellLevel),
        );
      }
    }

    const maxAllowedLevelAcrossClasses = Math.max(
      ...quota.perClass.map((q) => q.maxSpellLevel),
    );
    for (const spId of allChosenSpellIds) {
      const sp = spellsById.get(spId);
      if (!sp || sp.level === 0) continue;
      const spCanon = canonicalSpellKey(sp.name);
      if (quota.bonusGrantedSpellNames.has(spCanon)) continue;

      if (sp.level > maxAllowedLevelAcrossClasses) {
        pushIssue(
          'SPELL_LEVEL_TOO_HIGH',
          `Spell "${sp.name}" (level ${sp.level}) exceeds maximum castable spell level (${maxAllowedLevelAcrossClasses})`,
          'choices.preparedSpellIds',
        );
        continue;
      }

      // Multiclass RAW check: a prepared/known leveled spell must be castable by at least one class
      // whose own class spell list (or subclass expanded list) includes the spell at that class's own max spell level.
      if (quota.perClass.length > 1 && sp.classes.length > 0) {
        const spClassesLower = new Set(sp.classes.map((c) => c.trim().toLowerCase()));
        const eligibleForSomeClass = quota.perClass.some((q) => {
          const clsLower = q.className.trim().toLowerCase();
          const inList =
            spClassesLower.has(clsLower) ||
            (classExpandedMap.get(q.classId)?.has(spCanon) ?? false);
          return inList && sp.level <= q.maxSpellLevel;
        });
        if (!eligibleForSomeClass) {
          pushIssue(
            'SPELL_LEVEL_TOO_HIGH',
            `Spell "${sp.name}" (level ${sp.level}) exceeds the maximum spell level for any class that can learn/prepare it`,
            'choices.preparedSpellIds',
          );
        }
      }
    }

    // Check required minimum starting cantrips/spells/spellbook for completed characters
    const totalExpectedCantrips = quota.perClass.reduce((s, q) => s + q.maxCantrips, 0);
    if (totalExpectedCantrips > 0 && quota.currentCantrips < totalExpectedCantrips) {
      pushIssue(
        'INCOMPLETE_CANTRIPS',
        `Expected ${totalExpectedCantrips} cantrip(s), currently ${quota.currentCantrips} selected`,
        'choices.preparedSpellIds',
      );
    }

    const wizardQuota = quota.perClass.find((q) => q.model === 'spellbook');
    if (wizardQuota && wizardQuota.spellbookExpectedSize !== null) {
      const knownIds = character.choices.knownSpellIds ?? character.choices.preparedSpellIds;
      const leveledInBook = knownIds.filter((id) => {
        const sp = spellsById.get(id);
        return !sp || sp.level > 0;
      }).length;
      if (leveledInBook < wizardQuota.spellbookExpectedSize) {
        pushIssue(
          'INCOMPLETE_SPELLBOOK',
          `Wizard spellbook requires at least ${wizardQuota.spellbookExpectedSize} leveled spell(s), currently ${leveledInBook}`,
          'choices.knownSpellIds',
        );
      }
    } else {
      const totalExpectedLeveled = quota.perClass.reduce(
        (s, q) => s + (q.maxPreparedOrKnown ?? 0),
        0,
      );
      if (totalExpectedLeveled > 0 && quota.currentNonBonusLeveled === 0) {
        pushIssue(
          'INCOMPLETE_SPELLS',
          `Expected ${totalExpectedLeveled} prepared/known leveled spell(s), currently 0 selected`,
          'choices.preparedSpellIds',
        );
      }
    }

    // Prepared/known over-quota check (single-class AND multiclass aggregate)
    if (quota.perClass.length === 1) {
      const only = quota.perClass[0]!;
      const maxSpellLvl = getMaxSpellLevelForClass(
        ctx.classes[only.classId],
        character.choices.classes[0]?.subclassId
          ? ctx.subclasses[character.choices.classes[0].subclassId]
          : undefined,
        only.level,
        character.edition,
        only.classId,
        character.choices.classes[0]?.subclassId,
      );
      if (maxSpellLvl > 0 && only.maxPreparedOrKnown !== null) {
        const preparedNonBonusLeveled = character.choices.preparedSpellIds.filter((id) => {
          const sp = spellsById.get(id);
          if (!sp) return true;
          if (sp.level === 0) return false;
          return !quota.bonusGrantedSpellNames.has(canonicalSpellKey(sp.name));
        }).length;
        if (preparedNonBonusLeveled > only.maxPreparedOrKnown) {
          pushIssue(
            'SPELL_QUOTA_EXCEEDED',
            `${only.className} can prepare/know at most ${only.maxPreparedOrKnown} leveled spell(s), currently ${preparedNonBonusLeveled}`,
            'choices.preparedSpellIds',
          );
        }
      }
    } else if (quota.perClass.length > 1) {
      const allNumeric = quota.perClass.every((q) => q.maxPreparedOrKnown !== null);
      if (allNumeric) {
        const totalMaxPrepared = quota.perClass.reduce(
          (sum, q) => sum + (q.maxPreparedOrKnown ?? 0),
          0,
        );
        if (quota.currentPreparedNonBonusLeveled > totalMaxPrepared) {
          pushIssue(
            'SPELL_QUOTA_EXCEEDED',
            `Prepared leveled spells (${quota.currentPreparedNonBonusLeveled}) exceed combined class limit (${totalMaxPrepared})`,
            'choices.preparedSpellIds',
          );
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    rulesMode,
    isDraft,
    errors,
    warnings,
  };
}
