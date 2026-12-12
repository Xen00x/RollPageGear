import {
  ABILITY_KEYS,
  type AbilityKey,
  type CharacterRecord,
  type ChoiceKind,
  type FeatureEntry,
} from '@/db/schemas';
import type { CompendiumContext } from '@/engine/compendiumContext';
import { validateOriginAbilityAllocation } from '@/engine/abilityValidation';

export type PendingChoiceCategory =
  | 'species'
  | 'background'
  | 'class'
  | 'subclass'
  | 'ability'
  | 'skill'
  | 'feat'
  | 'featureChoice'
  | 'asi';

export interface PendingChoice {
  id: string;
  selectionKey: string;
  category: PendingChoiceCategory;
  label: string;
  sourceLabel: string;
  requiredCount: number;
  selectedCount: number;
  remainingCount: number;
  options?: string[];
  requiredLevel?: number;
  error?: string;
}

const ABILITY_KEY_SET = new Set<string>(ABILITY_KEYS);

function sumAbilityPoints(tokens: string[] | undefined): number {
  if (!tokens) return 0;
  let total = 0;
  for (const token of tokens) {
    const trimmed = token.trim();
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx === -1) {
      if (ABILITY_KEY_SET.has(trimmed)) {
        total += 1;
      }
      continue;
    }
    const key = trimmed.slice(0, colonIdx).trim();
    const amount = Number(trimmed.slice(colonIdx + 1).trim());
    if (ABILITY_KEY_SET.has(key) && Number.isFinite(amount) && amount > 0) {
      total += amount;
    }
  }
  return total;
}

function mapChoiceKindToCategory(kind: ChoiceKind): PendingChoiceCategory {
  switch (kind) {
    case 'skill':
      return 'skill';
    case 'feat':
      return 'feat';
    case 'ability':
      return 'ability';
    case 'subclass':
      return 'subclass';
    default:
      return 'featureChoice';
  }
}

function checkFeatAbilityChoices(
  featId: string,
  character: CharacterRecord,
  ctx: CompendiumContext,
  pending: PendingChoice[],
  seenFeatAbilityKeys: Set<string>,
  slotKey?: string,
): void {
  const feat = ctx.feats[featId];
  if (!feat?.abilityChoices || feat.abilityChoices.length === 0) return;
  const scopedKey = slotKey ? `feat_ability:${slotKey}:${feat.id}` : `feat_ability:${feat.id}`;
  const legacyKey = `feat_ability:${feat.id}`;
  const selectionKey =
    feat.repeatable && slotKey
      ? scopedKey
      : character.choices.selections[scopedKey]
        ? scopedKey
        : legacyKey;
  if (seenFeatAbilityKeys.has(selectionKey)) return;
  seenFeatAbilityKeys.add(selectionKey);

  const requiredCount = feat.abilityChoices.reduce((sum, ch) => sum + ch.amount, 0);
  const rawTokens =
    character.choices.selections[scopedKey] ??
    (!feat.repeatable ? character.choices.selections[legacyKey] : undefined);
  const selectedPoints = sumAbilityPoints(rawTokens);
  const selectedCount = Math.min(requiredCount, selectedPoints);
  const remainingCount = Math.max(0, requiredCount - selectedCount);

  if (remainingCount > 0) {
    const optionsSet = new Set<AbilityKey>();
    for (const ch of feat.abilityChoices) {
      for (const ab of ch.from) {
        optionsSet.add(ab);
      }
    }
    pending.push({
      id: selectionKey,
      selectionKey,
      category: 'ability',
      label: `Ability Bonus (${feat.name})`,
      sourceLabel: feat.name,
      requiredCount,
      selectedCount,
      remainingCount,
      options: Array.from(optionsSet),
    });
  }
}

/**
 * Resolves all incomplete character creation, subclass, feature, and ASI choices.
 */
export function resolvePendingChoices(
  character: CharacterRecord,
  ctx: CompendiumContext,
): PendingChoice[] {
  const pending: PendingChoice[] = [];
  const selections = character.choices.selections;
  const seenFeatAbilityKeys = new Set<string>();
  for (const token of selections['import:feats'] ?? []) {
    checkFeatAbilityChoices(token.replace(/^feat:/, ''), character, ctx, pending, seenFeatAbilityKeys);
  }

  // 1. Core origin & class presence
  if (!character.choices.speciesId) {
    pending.push({
      id: 'species',
      selectionKey: 'speciesId',
      category: 'species',
      label: 'Choose Species',
      sourceLabel: 'Species',
      requiredCount: 1,
      selectedCount: 0,
      remainingCount: 1,
    });
  }

  if (!character.choices.backgroundId) {
    pending.push({
      id: 'background',
      selectionKey: 'backgroundId',
      category: 'background',
      label: 'Choose Background',
      sourceLabel: 'Background',
      requiredCount: 1,
      selectedCount: 0,
      remainingCount: 1,
    });
  }

  if (character.choices.classes.length === 0) {
    pending.push({
      id: 'class',
      selectionKey: 'classes',
      category: 'class',
      label: 'Choose Starting Class',
      sourceLabel: 'Class',
      requiredCount: 1,
      selectedCount: 0,
      remainingCount: 1,
    });
  }

  // 2. Edition-specific Ability Bonuses (2024 background vs 2014 flexible origin vs 2014 flexible species)
  if (character.edition === '2024') {
    if (character.choices.backgroundId) {
      const key = 'background:ability';
      const requiredCount = 3;
      const alloc = validateOriginAbilityAllocation(selections[key], {
        mode: '2024-background',
        allowedAbilities: ctx.background?.abilityBonusOptions,
      });
      if (!alloc.valid) {
        const selectedCount = Math.min(requiredCount, alloc.validPoints);
        const remainingCount = Math.max(1, requiredCount - selectedCount);
        pending.push({
          id: key,
          selectionKey: key,
          category: 'ability',
          label: 'Background Ability Bonuses (+2/+1 or +1/+1/+1)',
          sourceLabel: ctx.background?.name ?? 'Background (2024)',
          requiredCount,
          selectedCount,
          remainingCount,
          options: ctx.background?.abilityBonusOptions ?? [...ABILITY_KEYS],
          ...(alloc.error ? { error: alloc.error } : {}),
        });
      }
    }

    // Check origin feat ability choices from background if any
    if (ctx.background?.originFeatId) {
      checkFeatAbilityChoices(
        ctx.background.originFeatId,
        character,
        ctx,
        pending,
        seenFeatAbilityKeys,
      );
    }

    // 2024 Human Versatile: 1 Origin Feat
    if (ctx.species && ctx.species.name.trim().toLowerCase() === 'human') {
      const key = 'species:originFeat';
      const selected = (selections[key] ?? []).filter((v) => v.trim().length > 0);
      const selectedCount = Math.min(1, selected.length);
      const remainingCount = Math.max(0, 1 - selectedCount);
      if (remainingCount > 0) {
        pending.push({
          id: key,
          selectionKey: key,
          category: 'feat',
          label: 'Origin Feat (Versatile)',
          sourceLabel: ctx.species.name,
          requiredCount: 1,
          selectedCount,
          remainingCount,
        });
      } else if (selected[0]) {
        const featId = selected[0].startsWith('feat:') ? selected[0].slice(5) : selected[0];
        checkFeatAbilityChoices(featId, character, ctx, pending, seenFeatAbilityKeys);
      }
    }
  } else {
    // 2014 Edition
    if (character.rulesConfig.useTashaAbilityRules) {
      if (character.choices.speciesId) {
        const key = 'tasha:ability';
        const requiredCount = 3;
        const alloc = validateOriginAbilityAllocation(selections[key], {
          mode: 'tasha',
        });
        if (!alloc.valid) {
          const selectedCount = Math.min(requiredCount, alloc.validPoints);
          const remainingCount = Math.max(1, requiredCount - selectedCount);
          pending.push({
            id: key,
            selectionKey: key,
            category: 'ability',
            label: 'Flexible Origin Bonuses',
            sourceLabel: ctx.species?.name ?? 'Flexible Origin Bonuses',
            requiredCount,
            selectedCount,
            remainingCount,
            options: [...ABILITY_KEYS],
            ...(alloc.error ? { error: alloc.error } : {}),
          });
        }
      }
    } else if (ctx.species?.abilityBonusFlexible && ctx.species.abilityBonusFlexible.length > 0) {
      const key = 'species:ability';
      const requiredCount = ctx.species.abilityBonusFlexible.reduce(
        (sum, entry) => sum + entry.count * Math.abs(entry.amount),
        0,
      );
      const expectedPickCount = ctx.species.abilityBonusFlexible.reduce(
        (sum, entry) => sum + entry.count,
        0,
      );
      const maxPerAbility = Math.max(
        ...ctx.species.abilityBonusFlexible.map((e) => Math.abs(e.amount)),
      );
      const disallowedAbilities = ctx.species.abilityBonuses
        ? (ABILITY_KEYS.filter(
            (ab) => (ctx.species?.abilityBonuses?.[ab] ?? 0) > 0,
          ) as AbilityKey[])
        : undefined;
      const alloc = validateOriginAbilityAllocation(selections[key], {
        mode: 'flexible-2014',
        requiredPoints: requiredCount,
        expectedPickCount,
        maxPerAbility,
        disallowedAbilities,
      });
      if (!alloc.valid) {
        const selectedCount = Math.min(requiredCount, alloc.validPoints);
        const remainingCount = Math.max(1, requiredCount - selectedCount);
        pending.push({
          id: key,
          selectionKey: key,
          category: 'ability',
          label: 'Species Ability Bonuses',
          sourceLabel: ctx.species.name,
          requiredCount,
          selectedCount,
          remainingCount,
          options: disallowedAbilities
            ? ABILITY_KEYS.filter((ab) => !disallowedAbilities.includes(ab))
            : [...ABILITY_KEYS],
          ...(alloc.error ? { error: alloc.error } : {}),
        });
      }
    }
  }

  // 2b. Species skill choices (e.g. 2014 Half-Elf Skill Versatility, 2024 Human Skillful, 2024 Elf Keen Senses)
  if (ctx.species?.skillChoices && ctx.species.skillChoices.count > 0) {
    const key = 'species:skills';
    const selected = (selections[key] ?? []).filter((v) => v.trim().length > 0);
    const requiredCount = ctx.species.skillChoices.count;
    const selectedCount = Math.min(requiredCount, selected.length);
    const remainingCount = Math.max(0, requiredCount - selectedCount);
    if (remainingCount > 0) {
      pending.push({
        id: key,
        selectionKey: key,
        category: 'skill',
        label: `Species Skills (${ctx.species.name})`,
        sourceLabel: ctx.species.name,
        requiredCount,
        selectedCount,
        remainingCount,
        options: ctx.species.skillChoices.from,
      });
    }
  }

  // 3. Primary Class Starting Skills
  const primaryClassChoice = character.choices.classes[0];
  if (primaryClassChoice) {
    const primaryClassDef = ctx.classes[primaryClassChoice.classId];
    if (primaryClassDef && primaryClassDef.skillChoices.count > 0) {
      const key = `class:skills:${primaryClassChoice.classId}`;
      const selected = (selections[key] ?? []).filter((v) => v.trim().length > 0);
      const requiredCount = primaryClassDef.skillChoices.count;
      const selectedCount = Math.min(requiredCount, selected.length);
      const remainingCount = Math.max(0, requiredCount - selectedCount);
      if (remainingCount > 0) {
        pending.push({
          id: key,
          selectionKey: key,
          category: 'skill',
          label: `Class Skills (${primaryClassDef.name})`,
          sourceLabel: primaryClassDef.name,
          requiredCount,
          selectedCount,
          remainingCount,
          options: primaryClassDef.skillChoices.from,
          requiredLevel: 1,
        });
      }
    }
  }

  // 3b. Multiclass secondary class skill proficiency (RAW: Bard, Ranger, Rogue grant 1 skill)
  for (const secondaryClass of character.choices.classes.slice(1)) {
    const secDef = ctx.classes[secondaryClass.classId];
    const secNameLower = secDef?.name.trim().toLowerCase() ?? '';
    if (
      secDef &&
      (secNameLower === 'bard' || secNameLower === 'ranger' || secNameLower === 'rogue')
    ) {
      const key = `class:mc_skills:${secondaryClass.classId}`;
      const selected = (selections[key] ?? []).filter((v) => v.trim().length > 0);
      const selectedCount = Math.min(1, selected.length);
      const remainingCount = Math.max(0, 1 - selectedCount);
      if (remainingCount > 0) {
        pending.push({
          id: key,
          selectionKey: key,
          category: 'skill',
          label: `Multiclass Skill (${secDef.name})`,
          sourceLabel: secDef.name,
          requiredCount: 1,
          selectedCount,
          remainingCount,
          options:
            secNameLower === 'bard'
              ? undefined
              : secDef.skillChoices.from,
          requiredLevel: 1,
        });
      }
    }
  }

  const totalCharacterLevel = character.choices.classes.reduce((sum, c) => sum + c.level, 0);

  // 4. Per-class Subclass, Unlocked Feature ChoiceSpecs, and ASI/Feat Slots
  for (const clsChoice of character.choices.classes) {
    const classDef = ctx.classes[clsChoice.classId];
    if (!classDef) continue;

    // 4a. Subclass selection when level >= subclassLevel
    if (clsChoice.level >= classDef.subclassLevel && !clsChoice.subclassId) {
      pending.push({
        id: `subclass:${clsChoice.classId}`,
        selectionKey: `classes.${clsChoice.classId}.subclassId`,
        category: 'subclass',
        label: classDef.subclassTitle || 'Choose Subclass',
        sourceLabel: classDef.name,
        requiredCount: 1,
        selectedCount: 0,
        remainingCount: 1,
        requiredLevel: classDef.subclassLevel,
      });
    }

    // 4b. ChoiceSpecs on unlocked class & subclass features up to clsChoice.level
    const unlockedFeatures: FeatureEntry[] = [];
    const subDef = clsChoice.subclassId ? ctx.subclasses[clsChoice.subclassId] : undefined;

    for (let lvl = 1; lvl <= clsChoice.level; lvl += 1) {
      const lvlKey = String(lvl);
      const clsFeats = classDef.featuresByLevel[lvlKey];
      if (clsFeats) unlockedFeatures.push(...clsFeats);

      if (subDef && lvl >= classDef.subclassLevel) {
        const subFeats = subDef.featuresByLevel[lvlKey];
        if (subFeats) unlockedFeatures.push(...subFeats);
      }
    }

    for (const feature of unlockedFeatures) {
      const spec = feature.choiceSpec;
      if (!spec) continue;
      // Subclass selection is tracked via clsChoice.subclassId above
      if (spec.kind === 'subclass') continue;
      if ((spec.requiredLevel ?? feature.level) > clsChoice.level) continue;

      let rawSelected = selections[spec.id];
      if (!rawSelected || rawSelected.length === 0) {
        if (spec.kind === 'expertise' && (spec.requiredLevel ?? feature.level) <= 3) {
          rawSelected =
            selections[`expertise:${clsChoice.classId}`] ??
            selections[`${clsChoice.classId}_expertise_l3`] ??
            selections[`${clsChoice.classId}_expertise`];
        } else if (spec.kind === 'tool') {
          rawSelected = character.choices.toolProficiencies;
        } else if (spec.kind === 'language') {
          rawSelected = character.choices.languages;
        }
      }

      const selected = (rawSelected ?? []).filter((v) => v.trim().length > 0);
      let requiredCount = spec.count;
      if (spec.kind === 'weaponMastery' && character.edition === '2024') {
        const clsLower = classDef.name.trim().toLowerCase();
        if (clsLower === 'fighter') {
          requiredCount =
            clsChoice.level >= 16
              ? 6
              : clsChoice.level >= 10
                ? 5
                : clsChoice.level >= 4
                  ? 4
                  : 3;
        } else if (clsLower === 'barbarian') {
          requiredCount = clsChoice.level >= 10 ? 4 : clsChoice.level >= 4 ? 3 : 2;
        }
      }
      const selectedCount = Math.min(requiredCount, selected.length);
      const remainingCount = Math.max(0, requiredCount - selectedCount);

      if (remainingCount > 0) {
        pending.push({
          id: spec.id,
          selectionKey: spec.id,
          category: mapChoiceKindToCategory(spec.kind),
          label: spec.label,
          sourceLabel: `${classDef.name} — ${feature.name}`,
          requiredCount,
          selectedCount,
          remainingCount,
          options: spec.from,
          requiredLevel: spec.requiredLevel ?? feature.level,
        });
      }

      if (spec.kind === 'feat') {
        for (const token of selected) {
          const featId = token.startsWith('feat:') ? token.slice(5) : token;
          checkFeatAbilityChoices(featId, character, ctx, pending, seenFeatAbilityKeys);
        }
      }
    }

    // 4c. ASI / Feat slots for each asiLevel <= clsChoice.level
    for (const asiLvl of classDef.asiLevels) {
      if (asiLvl > clsChoice.level) continue;
      const key = `asi:${clsChoice.classId}:${asiLvl}`;
      const sel = (selections[key] ?? []).filter((v) => v.trim().length > 0);
      const featTokens = sel.filter((token) => token.startsWith('feat:'));

      if (featTokens.length > 0) {
        for (const token of featTokens) {
          const featId = token.slice(5);
          checkFeatAbilityChoices(featId, character, ctx, pending, seenFeatAbilityKeys, key);
        }
        continue;
      }

      const requiredCount = 2;
      const alloc = validateOriginAbilityAllocation(sel, { mode: 'asi' });
      if (!alloc.valid) {
        const selectedCount = Math.min(requiredCount, alloc.validPoints);
        const remainingCount = Math.max(1, requiredCount - selectedCount);
        pending.push({
          id: key,
          selectionKey: key,
          category: 'asi',
          label:
            character.edition === '2024' && totalCharacterLevel >= 19
              ? 'Epic Boon or Ability Score Improvement'
              : 'Ability Score Improvement or Feat',
          sourceLabel: `${classDef.name} (Lv. ${asiLvl})`,
          requiredCount,
          selectedCount,
          remainingCount,
          options: [...ABILITY_KEYS],
          requiredLevel: asiLvl,
          ...(alloc.error ? { error: alloc.error } : {}),
        });
      }
    }
  }

  return pending;
}

/**
 * Returns the total number of remaining picks across all pending choices.
 */
export function countPendingChoices(pending: PendingChoice[]): number {
  return pending.reduce((sum, item) => sum + item.remainingCount, 0);
}
