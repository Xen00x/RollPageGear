import {
  ABILITY_KEYS,
  SKILL_KEYS,
  type AbilityKey,
  type CharacterRecord,
  type CompendiumClass,
  type CompendiumFeat,
  type CompendiumItem,
  type CompendiumSubclass,
  type Edition,
  type FeatureEntry,
  type LifeStatus,
  type RulesMode,
  type SkillKey,
  type StatModifier,
} from '@/db/schemas';
import type { CompendiumContext } from '@/engine/compendiumContext';
import { validateOriginAbilityAllocation } from '@/engine/abilityValidation';
import {
  ABILITY_LABELS,
  MULTICLASS_SLOT_TABLE,
  PACT_MAGIC_TABLE,
  SKILL_ABILITY_MAP,
} from '@/engine/constants';
import { hasClassSpellcastingAtLevel } from '@/engine/spellLimits';

export interface BreakdownItem {
  label: string;
  value: number | string;
}

export interface ComputedAbility {
  key: AbilityKey;
  score: number;
  modifier: number;
  base: number;
  /** Bonus for a raw ability check (modifier + 2024 Exhaustion penalty + 2014 Bard Jack of All Trades / check.all). */
  checkBonus: number;
  /** Whether raw ability checks currently gain Advantage (e.g. Barbarian Rage on STR checks). */
  checkAdvantage?: boolean;
  /** Whether raw ability checks currently suffer Disadvantage (2014 Exhaustion 1+, Poisoned, Frightened, Non-Proficient Armor on STR/DEX). */
  checkDisadvantage: boolean;
  sources: BreakdownItem[];
}

export interface ComputedSave {
  ability: AbilityKey;
  bonus: number;
  proficient: boolean;
  advantage: boolean;
  disadvantage: boolean;
  notes: string[];
  sources: BreakdownItem[];
}

export interface ComputedSkill {
  skill: SkillKey;
  ability: AbilityKey;
  bonus: number;
  proficiencyLevel: 'none' | 'half' | 'proficient' | 'expertise';
  passive: number;
  advantage: boolean;
  disadvantage: boolean;
  minRoll?: number;
  sources: BreakdownItem[];
}

export interface ComputedResource {
  id: string;
  name: string;
  max: number;
  used: number;
  remaining: number;
  recharge: 'short' | 'long';
  /**
   * Optional cap on how many expended uses are recovered on a Short Rest
   * (e.g. 2024 SRD 5.2 Fighter Second Wind, Cleric/Paladin Channel Divinity,
   * Druid Wild Shape, and Barbarian Rage regain 1 expended use on Short Rest,
   * and all uses on Long Rest). When omitted, Short Rest restores all uses.
   */
  shortRestRecover?: number;
  die?: string;
  unlimited?: boolean;
  sourceLabel: string;
}

export interface ComputedToolCheck {
  name: string;
  ability: AbilityKey;
  bonus: number;
  proficiencyLevel: 'proficient' | 'expertise';
  sources: BreakdownItem[];
}

export interface ComputedAttack {
  id: string;
  name: string;
  itemId: string | null;
  ability: AbilityKey;
  /** True when the player can legally choose between multiple attack abilities (Finesse / Monk Martial Arts / Battle Ready). */
  canChooseAbility?: boolean;
  /** Explicit selectable abilities when `canChooseAbility` is true (defaults to `['str', 'dex']`). */
  allowedAbilities?: AbilityKey[];
  proficient: boolean;
  attackBonus: number;
  /** Minimum d20 roll for a critical hit (20 by default; 19 Improved Critical; 18 Superior Critical). */
  critThreshold?: number;
  /** True when attack suffers inherent disadvantage (Heavy weapon req unmet, non-proficient armor on STR/DEX). */
  attackDisadvantage?: boolean;
  damageFormula: string;
  damageType: string;
  range: string;
  properties: string[];
  mastery?: string;
  isRanged: boolean;
}

export interface ComputedSpellSlotLevel {
  level: number; // 1..9
  max: number;
  used: number;
  remaining: number;
}

export interface ComputedSpellcastingClass {
  classId: string;
  className: string;
  ability: AbilityKey;
  spellSaveDc: number;
  spellAttackBonus: number;
}

export interface ComputedHitDicePool {
  die: 6 | 8 | 10 | 12;
  total: number;
  used: number;
  remaining: number;
}

export interface ComputedCharacterSheet {
  edition: Edition;
  rulesMode: RulesMode;
  isDraft: boolean;
  lifeStatus: LifeStatus;
  hasResourceful?: boolean;
  totalLevel: number;
  proficiencyBonus: number;
  abilities: Record<AbilityKey, ComputedAbility>;
  saves: Record<AbilityKey, ComputedSave>;
  skills: Record<SkillKey, ComputedSkill>;
  toolChecks?: ComputedToolCheck[];
  hasToolExpertise?: boolean;
  passivePerception: number;
  passiveInvestigation: number;
  passiveInsight: number;
  armorClass: {
    value: number;
    stealthDisadvantage: boolean;
    wearingNonProficientArmor?: boolean;
    sources: BreakdownItem[];
  };
  maxHp: {
    value: number;
    sources: BreakdownItem[];
  };
  hitDice: ComputedHitDicePool[];
  initiative: {
    bonus: number;
    advantage: boolean;
    disadvantage?: boolean;
    sources: BreakdownItem[];
  };
  speed: {
    walk: number;
    sources: BreakdownItem[];
  };
  attacks: ComputedAttack[];
  spellcasting: {
    casterLevel: number;
    slots: ComputedSpellSlotLevel[];
    pactSlots: { count: number; slotLevel: number; used: number; remaining: number } | null;
    classes: ComputedSpellcastingClass[];
    primarySaveDc: number | null;
    primaryAttackBonus: number | null;
  };
  resistances: string[];
  immunities: string[];
  resources: ComputedResource[];
  proficiencies: {
    armor: string[];
    weapons: string[];
    tools: string[];
    languages: string[];
  };
  activeConditions: string[];
  exhaustionLevel: number;
  exhaustionPenalty: number; // 2024: -2 * level; 2014: 0 (uses tier rules)
  encumbrance: {
    totalWeight: number;
    carryCapacity: number;
    ignored?: boolean;
  };
  attunement: {
    used: number;
    max: number;
  };
}

interface ActiveFeatEntry {
  feat: CompendiumFeat;
  sourceLabel: string;
  slotKey?: string;
}

interface UnlockedClassInfo {
  classId: string;
  level: number;
  hpPerLevel: number[];
  subclassId?: string;
  classDef?: CompendiumClass;
  subclassDef?: CompendiumSubclass;
  features: FeatureEntry[];
}

const ABILITY_KEY_SET = new Set<string>(ABILITY_KEYS);
const SKILL_KEY_SET = new Set<string>(SKILL_KEYS);
const SKILL_KEY_BY_LOWER = new Map<string, SkillKey>(
  SKILL_KEYS.map((sk) => [sk.toLowerCase(), sk]),
);

function isAbilityKey(value: string): value is AbilityKey {
  return ABILITY_KEY_SET.has(value);
}

function isSkillKey(value: string): value is SkillKey {
  return SKILL_KEY_SET.has(value);
}

function resolveSkillKey(value: string): SkillKey | undefined {
  return SKILL_KEY_BY_LOWER.get(value.trim().toLowerCase());
}

function parseAbilityDelta(token: string): { ability: AbilityKey; amount: number } | null {
  const trimmed = token.trim();
  const colonIdx = trimmed.indexOf(':');
  if (colonIdx === -1) {
    if (isAbilityKey(trimmed)) {
      return { ability: trimmed, amount: 1 };
    }
    return null;
  }
  const key = trimmed.slice(0, colonIdx).trim();
  const rawAmount = trimmed.slice(colonIdx + 1).trim();
  if (!isAbilityKey(key)) return null;
  const amount = Number(rawAmount);
  if (!Number.isFinite(amount)) return null;
  return { ability: key, amount };
}

function parseNumericOverride(value: number | string | undefined): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function resolveModifierValue(
  value: number | string | undefined,
  proficiencyBonus: number,
): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === 'proficiencyBonus' || trimmed === 'pb') {
      return proficiencyBonus;
    }
    if (trimmed === '-proficiencyBonus' || trimmed === '-pb') {
      return -proficiencyBonus;
    }
    if (trimmed.length > 0) {
      const parsed = Number(trimmed);
      return Number.isFinite(parsed) ? parsed : null;
    }
  }
  return null;
}

function parseExhaustionLevel(activeConditions: string[]): number {
  let maxLevel = 0;
  for (const cond of activeConditions) {
    const lower = cond.trim().toLowerCase();
    if (!lower.includes('exhaustion')) continue;
    const match = lower.match(/exhaustion[:_\s()]*(\d+)/);
    if (match?.[1]) {
      const lvl = Number(match[1]);
      if (Number.isFinite(lvl)) {
        maxLevel = Math.max(maxLevel, Math.min(6, Math.max(0, Math.floor(lvl))));
      }
    } else if (lower === 'exhaustion') {
      maxLevel = Math.max(maxLevel, 1);
    }
  }
  return maxLevel;
}

function normalizeConditionNames(activeConditions: string[]): Set<string> {
  const out = new Set<string>();
  for (const raw of activeConditions) {
    const lower = raw.trim().toLowerCase();
    if (lower.startsWith('exhaustion')) {
      out.add('exhaustion');
    } else if (lower.length > 0) {
      out.add(lower);
    }
  }
  return out;
}

function getUnlockedClasses(
  character: CharacterRecord,
  ctx: CompendiumContext,
): UnlockedClassInfo[] {
  return character.choices.classes.map((clsChoice) => {
    const classDef = ctx.classes[clsChoice.classId];
    const subclassDef = clsChoice.subclassId ? ctx.subclasses[clsChoice.subclassId] : undefined;
    const features: FeatureEntry[] = [];
    const subclassLevel = classDef?.subclassLevel ?? 3;

    for (let lvl = 1; lvl <= clsChoice.level; lvl += 1) {
      const lvlKey = String(lvl);
      const classFeatures = classDef?.featuresByLevel[lvlKey];
      if (classFeatures) {
        features.push(...classFeatures);
      }
      if (subclassDef && lvl >= subclassLevel) {
        const subFeatures = subclassDef.featuresByLevel[lvlKey];
        if (subFeatures) {
          features.push(...subFeatures);
        }
      }
    }

    return {
      classId: clsChoice.classId,
      level: clsChoice.level,
      hpPerLevel: clsChoice.hpPerLevel,
      subclassId: clsChoice.subclassId,
      classDef,
      subclassDef,
      features,
    };
  });
}

function resolveClassAsiLevels(
  cls: UnlockedClassInfo,
  selections: Record<string, string[]>,
): number[] {
  if (cls.classDef?.asiLevels && cls.classDef.asiLevels.length > 0) {
    return cls.classDef.asiLevels;
  }
  const prefix = `asi:${cls.classId}:`;
  const levels = new Set<number>();
  for (const key of Object.keys(selections)) {
    if (!key.startsWith(prefix)) continue;
    const lvl = Number(key.slice(prefix.length));
    if (Number.isInteger(lvl) && lvl >= 1 && lvl <= cls.level) {
      levels.add(lvl);
    }
  }
  return Array.from(levels).sort((a, b) => a - b);
}

function collectActiveFeats(
  character: CharacterRecord,
  ctx: CompendiumContext,
  unlockedClasses: UnlockedClassInfo[],
): ActiveFeatEntry[] {
  const entries: ActiveFeatEntry[] = [];
  const seenNonRepeatable = new Set<string>();

  const pushFeat = (featId: string, sourceLabel: string, slotKey?: string): void => {
    const feat = ctx.feats[featId];
    if (!feat) return;
    if (!feat.repeatable && seenNonRepeatable.has(feat.id)) return;
    if (!feat.repeatable) seenNonRepeatable.add(feat.id);
    entries.push({ feat, sourceLabel, ...(slotKey ? { slotKey } : {}) });
  };

  if (ctx.background?.originFeatId) {
    pushFeat(ctx.background.originFeatId, ctx.background.name);
  }

  for (const token of character.choices.selections['import:feats'] ?? []) {
    pushFeat(token.replace(/^feat:/, ''), 'Imported feat');
  }
  const originFeatSel = character.choices.selections['species:originFeat'];
  if (originFeatSel) {
    for (const rawId of originFeatSel) {
      const featId = rawId.startsWith('feat:') ? rawId.slice(5) : rawId;
      pushFeat(featId, ctx.species?.name ?? 'Species');
    }
  }

  for (const cls of unlockedClasses) {
    const asiLevels = resolveClassAsiLevels(cls, character.choices.selections);
    for (const asiLvl of asiLevels) {
      if (asiLvl > cls.level) continue;
      const asiKey = `asi:${cls.classId}:${asiLvl}`;
      const sel = character.choices.selections[asiKey];
      if (!sel) continue;
      for (const token of sel) {
        if (token.startsWith('feat:')) {
          pushFeat(token.slice(5), `${cls.classDef?.name ?? cls.classId} (Lv. ${asiLvl})`, asiKey);
        }
      }
    }

    for (const feature of cls.features) {
      if (feature.choiceSpec?.kind === 'feat') {
        const sel = character.choices.selections[feature.choiceSpec.id];
        if (!sel) continue;
        for (const token of sel) {
          const featId = token.startsWith('feat:') ? token.slice(5) : token;
          pushFeat(featId, feature.name);
        }
      }
    }
  }

  return entries;
}

function deriveFallbackItemModifiers(item: CompendiumItem): StatModifier[] {
  const existing = item.modifiers ?? [];
  const hasTargetOp = (targetLower: string, op: StatModifier['operation']): boolean =>
    existing.some((m) => m.target.trim().toLowerCase() === targetLower && m.operation === op);
  const nameLower = item.name.trim().toLowerCase();
  const out: StatModifier[] = [];

  const pushIfMissing = (mod: StatModifier): void => {
    if (!hasTargetOp(mod.target.trim().toLowerCase(), mod.operation)) {
      out.push(mod);
    }
  };

  if (nameLower === 'stone of good luck' || nameLower === 'stone of good luck (luckstone)') {
    pushIfMissing({
      id: `${item.id}_fb_save`,
      target: 'save.all',
      operation: 'add',
      value: 1,
      sourceLabel: item.name,
    });
    pushIfMissing({
      id: `${item.id}_fb_check`,
      target: 'check.all',
      operation: 'add',
      value: 1,
      sourceLabel: item.name,
    });
  } else if (nameLower === 'ioun stone, mastery' || nameLower === 'ioun stone of mastery') {
    pushIfMissing({
      id: `${item.id}_fb_pb`,
      target: 'proficiencyBonus',
      operation: 'add',
      value: 1,
      sourceLabel: item.name,
    });
  } else if (nameLower === 'ioun stone, agility' || nameLower === 'ioun stone of agility') {
    pushIfMissing({
      id: `${item.id}_fb_dex`,
      target: 'ability.dex',
      operation: 'add',
      value: 2,
      condition: 'max_20',
      sourceLabel: item.name,
    });
  } else if (nameLower === 'ioun stone, fortitude' || nameLower === 'ioun stone of fortitude') {
    pushIfMissing({
      id: `${item.id}_fb_con`,
      target: 'ability.con',
      operation: 'add',
      value: 2,
      condition: 'max_20',
      sourceLabel: item.name,
    });
  } else if (nameLower === 'ioun stone, insight' || nameLower === 'ioun stone of insight') {
    pushIfMissing({
      id: `${item.id}_fb_wis`,
      target: 'ability.wis',
      operation: 'add',
      value: 2,
      condition: 'max_20',
      sourceLabel: item.name,
    });
  } else if (nameLower === 'ioun stone, intellect' || nameLower === 'ioun stone of intellect') {
    pushIfMissing({
      id: `${item.id}_fb_int`,
      target: 'ability.int',
      operation: 'add',
      value: 2,
      condition: 'max_20',
      sourceLabel: item.name,
    });
  } else if (nameLower === 'ioun stone, leadership' || nameLower === 'ioun stone of leadership') {
    pushIfMissing({
      id: `${item.id}_fb_cha`,
      target: 'ability.cha',
      operation: 'add',
      value: 2,
      condition: 'max_20',
      sourceLabel: item.name,
    });
  } else if (nameLower === 'ioun stone, strength' || nameLower === 'ioun stone of strength') {
    pushIfMissing({
      id: `${item.id}_fb_str`,
      target: 'ability.str',
      operation: 'add',
      value: 2,
      condition: 'max_20',
      sourceLabel: item.name,
    });
  } else if (nameLower === 'belt of dwarvenkind') {
    pushIfMissing({
      id: `${item.id}_fb_con`,
      target: 'ability.con',
      operation: 'add',
      value: 2,
      condition: 'max_20',
      sourceLabel: item.name,
    });
    pushIfMissing({
      id: `${item.id}_fb_res`,
      target: 'poison',
      operation: 'resistance',
      value: 'poison',
      sourceLabel: item.name,
    });
  } else if (nameLower === 'periapt of proof against poison') {
    pushIfMissing({
      id: `${item.id}_fb_imm_p`,
      target: 'poison',
      operation: 'immunity',
      value: 'poison',
      sourceLabel: item.name,
    });
    pushIfMissing({
      id: `${item.id}_fb_imm_pd`,
      target: 'poisoned',
      operation: 'immunity',
      value: 'poisoned',
      sourceLabel: item.name,
    });
  } else if (nameLower === 'boots of striding and springing') {
    pushIfMissing({
      id: `${item.id}_fb_spd`,
      target: 'speed',
      operation: 'min',
      value: 30,
      sourceLabel: item.name,
    });
  } else if (nameLower === 'boots of elvenkind' || nameLower === 'cloak of elvenkind') {
    pushIfMissing({
      id: `${item.id}_fb_stealth`,
      target: 'skill.stealth',
      operation: 'advantage',
      sourceLabel: item.name,
    });
  } else if (nameLower === 'gloves of thievery') {
    pushIfMissing({
      id: `${item.id}_fb_soh`,
      target: 'skill.sleightOfHand',
      operation: 'add',
      value: 5,
      sourceLabel: item.name,
    });
    pushIfMissing({
      id: `${item.id}_fb_tt`,
      target: "tool.thieves' tools",
      operation: 'add',
      value: 5,
      sourceLabel: item.name,
    });
  } else if (nameLower === 'gloves of swimming and climbing') {
    pushIfMissing({
      id: `${item.id}_fb_ath`,
      target: 'skill.athletics',
      operation: 'add',
      value: 5,
      sourceLabel: item.name,
    });
  } else if (nameLower === 'eyes of the eagle') {
    pushIfMissing({
      id: `${item.id}_fb_perc`,
      target: 'skill.perception',
      operation: 'advantage',
      sourceLabel: item.name,
    });
  } else if (nameLower === 'sentinel shield') {
    pushIfMissing({
      id: `${item.id}_fb_init`,
      target: 'initiative',
      operation: 'advantage',
      sourceLabel: item.name,
    });
    pushIfMissing({
      id: `${item.id}_fb_perc`,
      target: 'skill.perception',
      operation: 'advantage',
      sourceLabel: item.name,
    });
  } else if (nameLower === 'weapon of warning' || nameLower.includes('of warning')) {
    pushIfMissing({
      id: `${item.id}_fb_init`,
      target: 'initiative',
      operation: 'advantage',
      sourceLabel: item.name,
    });
  } else {
    const ringResMatch = nameLower.match(
      /^ring of (acid|cold|fire|force|lightning|necrotic|poison|psychic|radiant|thunder) resistance$/,
    );
    if (ringResMatch?.[1]) {
      pushIfMissing({
        id: `${item.id}_fb_res`,
        target: ringResMatch[1],
        operation: 'resistance',
        value: ringResMatch[1],
        sourceLabel: item.name,
      });
    }
  }

  return out;
}

function collectStatModifiers(
  character: CharacterRecord,
  ctx: CompendiumContext,
  activeFeats: ActiveFeatEntry[],
): StatModifier[] {
  const modifiers: StatModifier[] = [];

  for (const entry of activeFeats) {
    if (entry.feat.modifiers) {
      modifiers.push(...entry.feat.modifiers);
    }
  }

  for (const inv of character.choices.inventory) {
    if (!inv.equipped || inv.quantity <= 0 || !inv.itemId) continue;
    const item = ctx.items[inv.itemId];
    if (!item) continue;
    if (item.attunement && !inv.attuned) continue;
    if (item.modifiers) {
      modifiers.push(...item.modifiers);
    }
    const fallbackMods = deriveFallbackItemModifiers(item);
    if (fallbackMods.length > 0) {
      modifiers.push(...fallbackMods);
    }
  }

  for (const customItem of character.custom.items) {
    if (!customItem.equipped || customItem.quantity <= 0) continue;
    if (customItem.modifiers) {
      modifiers.push(...customItem.modifiers);
    }
  }

  for (const customFeature of character.custom.features) {
    if (customFeature.modifiers) {
      modifiers.push(...customFeature.modifiers);
    }
  }

  modifiers.push(...character.custom.modifiers);

  return modifiers;
}

function collectFightingStyles(
  character: CharacterRecord,
  unlockedClasses: UnlockedClassInfo[],
  activeFeats: ActiveFeatEntry[],
): Set<string> {
  const styles = new Set<string>();
  for (const cls of unlockedClasses) {
    for (const feature of cls.features) {
      if (feature.choiceSpec?.kind === 'fightingStyle') {
        const sel =
          character.choices.selections[feature.choiceSpec.id] ??
          character.choices.selections[`${cls.classId}_fighting_style`];
        if (sel) {
          for (const item of sel) {
            styles.add(item.trim().toLowerCase());
          }
        }
      }
    }
  }
  for (const { feat } of activeFeats) {
    if (feat.category === 'fightingStyle' || feat.name.toLowerCase().startsWith('fighting style:')) {
      const cleaned = feat.name.toLowerCase().replace(/^fighting style:\s*/, '').trim();
      styles.add(cleaned);
    }
  }
  return styles;
}

interface MulticlassProficiencies {
  armor: string[];
  weapons: string[];
  tools: string[];
}

const MULTICLASS_PROFICIENCIES_2014: Readonly<Record<string, MulticlassProficiencies>> = {
  barbarian: { armor: ['Shield'], weapons: ['Simple', 'Martial'], tools: [] },
  bard: { armor: ['Light'], weapons: [], tools: ['One musical instrument of your choice'] },
  cleric: { armor: ['Light', 'Medium', 'Shield'], weapons: [], tools: [] },
  druid: { armor: ['Light', 'Medium', 'Shield'], weapons: [], tools: [] },
  fighter: { armor: ['Light', 'Medium', 'Shield'], weapons: ['Simple', 'Martial'], tools: [] },
  monk: { armor: [], weapons: ['Simple', 'Shortswords'], tools: [] },
  paladin: { armor: ['Light', 'Medium', 'Shield'], weapons: ['Simple', 'Martial'], tools: [] },
  ranger: { armor: ['Light', 'Medium', 'Shield'], weapons: ['Simple', 'Martial'], tools: [] },
  rogue: { armor: ['Light'], weapons: [], tools: ["Thieves' Tools"] },
  sorcerer: { armor: [], weapons: [], tools: [] },
  warlock: { armor: ['Light'], weapons: ['Simple'], tools: [] },
  wizard: { armor: [], weapons: [], tools: [] },
  artificer: { armor: ['Light', 'Medium', 'Shield'], weapons: [], tools: ["Thieves' Tools", "Tinker's Tools"] },
};

const MULTICLASS_PROFICIENCIES_2024: Readonly<Record<string, MulticlassProficiencies>> = {
  barbarian: { armor: ['Shield'], weapons: ['Martial'], tools: [] },
  bard: { armor: ['Light'], weapons: [], tools: ['One musical instrument of your choice'] },
  cleric: { armor: ['Light', 'Medium', 'Shield'], weapons: [], tools: [] },
  druid: { armor: ['Light', 'Shield'], weapons: [], tools: [] },
  fighter: { armor: ['Light', 'Medium', 'Shield'], weapons: ['Martial'], tools: [] },
  monk: { armor: [], weapons: [], tools: [] },
  paladin: { armor: ['Light', 'Medium', 'Shield'], weapons: ['Martial'], tools: [] },
  ranger: { armor: ['Light', 'Medium', 'Shield'], weapons: ['Martial'], tools: [] },
  rogue: { armor: ['Light'], weapons: [], tools: ["Thieves' Tools"] },
  sorcerer: { armor: [], weapons: [], tools: [] },
  warlock: { armor: ['Light'], weapons: [], tools: [] },
  wizard: { armor: [], weapons: [], tools: [] },
  artificer: { armor: ['Light', 'Medium', 'Shield'], weapons: [], tools: ["Thieves' Tools", "Tinker's Tools"] },
};

function getClassNameLower(cls: UnlockedClassInfo): string {
  return (
    cls.classDef?.name.trim().toLowerCase() ||
    cls.classId.split('_')[0]?.replace(/-/g, ' ').trim().toLowerCase() ||
    ''
  );
}

function getSelectedFeatureOptions(
  character: CharacterRecord,
  cls: UnlockedClassInfo,
  featureNameLower: string,
  fallbackKeys: string[] = [],
): string[] {
  const values: string[] = [];
  for (const feature of cls.features) {
    if (
      feature.name.trim().toLowerCase() === featureNameLower &&
      feature.choiceSpec
    ) {
      const sel = character.choices.selections[feature.choiceSpec.id];
      if (sel) values.push(...sel);
    }
  }
  for (const key of fallbackKeys) {
    const sel = character.choices.selections[key];
    if (sel) values.push(...sel);
  }
  return values.map((v) => v.trim().toLowerCase()).filter((v) => v.length > 0);
}

function collectEffectiveWeaponAndArmorProficiencies(
  character: CharacterRecord,
  ctx: CompendiumContext,
  unlockedClasses: UnlockedClassInfo[],
  modifiers: StatModifier[],
): { armor: string[]; weapons: string[]; tools: string[] } {
  const armor: string[] = [];
  const armorSeen = new Set<string>();
  const weapons: string[] = [];
  const weaponSeen = new Set<string>();
  const tools: string[] = [];
  const toolSeen = new Set<string>();

  const pushUnique = (target: string[], seen: Set<string>, list: string[] | undefined): void => {
    if (!list) return;
    for (const raw of list) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      target.push(trimmed);
    }
  };

  const mcTable =
    character.edition === '2024'
      ? MULTICLASS_PROFICIENCIES_2024
      : MULTICLASS_PROFICIENCIES_2014;

  for (let idx = 0; idx < unlockedClasses.length; idx += 1) {
    const cls = unlockedClasses[idx]!;
    const clsName = getClassNameLower(cls);

    if (idx === 0) {
      pushUnique(armor, armorSeen, cls.classDef?.armorProficiencies);
      pushUnique(weapons, weaponSeen, cls.classDef?.weaponProficiencies);
    } else {
      const mcProfs = mcTable[clsName];
      if (mcProfs) {
        pushUnique(armor, armorSeen, mcProfs.armor);
        pushUnique(weapons, weaponSeen, mcProfs.weapons);
        pushUnique(tools, toolSeen, mcProfs.tools);
      } else {
        pushUnique(armor, armorSeen, cls.classDef?.armorProficiencies);
        pushUnique(weapons, weaponSeen, cls.classDef?.weaponProficiencies);
      }
    }

    // 2024 Cleric Divine Order: Protector -> Heavy armor + Martial weapons
    if (character.edition === '2024' && clsName === 'cleric') {
      const divineOrder = getSelectedFeatureOptions(character, cls, 'divine order', [
        `${cls.classId}_divine_order_l1`,
        'divine_order',
      ]);
      if (divineOrder.includes('protector')) {
        pushUnique(armor, armorSeen, ['Heavy']);
        pushUnique(weapons, weaponSeen, ['Martial']);
      }
    }

    // 2014 Cleric Life Domain Lv 1 Bonus Proficiency -> Heavy armor
    if (
      character.edition === '2014' &&
      clsName === 'cleric' &&
      (cls.subclassDef?.name.toLowerCase().includes('life') ||
        (cls.subclassId?.toLowerCase().includes('life') ?? false))
    ) {
      pushUnique(armor, armorSeen, ['Heavy']);
    }

    // 2024 Druid Primal Order: Warden -> Medium armor + Martial weapons
    if (character.edition === '2024' && clsName === 'druid') {
      const primalOrder = getSelectedFeatureOptions(character, cls, 'primal order', [
        `${cls.classId}_primal_order_l1`,
        'primal_order',
      ]);
      if (primalOrder.includes('warden')) {
        pushUnique(armor, armorSeen, ['Medium']);
        pushUnique(weapons, weaponSeen, ['Martial']);
      }
    }

    // Artificer Battle Smith Lv 3+ (Battle Ready -> Martial weapons; Tool Proficiency -> Smith's Tools)
    if (
      clsName === 'artificer' &&
      cls.level >= 3 &&
      (cls.subclassDef?.name.toLowerCase().includes('battle smith') ||
        (cls.subclassId?.toLowerCase().includes('battle-smith') ?? false) ||
        cls.features.some((f) => f.name.trim().toLowerCase() === 'battle ready'))
    ) {
      pushUnique(weapons, weaponSeen, ['Martial']);
      pushUnique(tools, toolSeen, ["Smith's Tools"]);
    }
  }

  // Species weapon & armor proficiencies (e.g. 2014 Dwarf Combat Training, High Elf Weapon Training)
  pushUnique(weapons, weaponSeen, ctx.species?.weaponProficiencies);
  pushUnique(armor, armorSeen, ctx.species?.armorProficiencies);

  // StatModifiers granting weapon or armor proficiencies
  for (const mod of modifiers) {
    if (mod.operation !== 'proficiency') continue;
    const target = mod.target.trim().toLowerCase();
    if (target.startsWith('weapon.')) {
      const val = target.slice('weapon.'.length).trim();
      if (val) pushUnique(weapons, weaponSeen, [val]);
    } else if (target.startsWith('armor.')) {
      const val = target.slice('armor.'.length).trim();
      if (val) pushUnique(armor, armorSeen, [val]);
    }
  }

  return { armor, weapons, tools };
}

function isProficientWithArmor(
  item: CompendiumItem,
  effectiveArmorProfs: readonly string[],
): boolean {
  const category = item.armor?.category ?? (item.type === 'shield' ? 'shield' : null);
  if (!category) return true;
  const target = category.toLowerCase();
  for (const rawProf of effectiveArmorProfs) {
    const prof = rawProf.trim().toLowerCase();
    if (prof === 'all' || prof === 'all armor') {
      if (target !== 'shield') return true;
    }
    if (target === 'shield' && prof.includes('shield')) return true;
    if (target === 'light' && prof.includes('light')) return true;
    if (target === 'medium' && prof.includes('medium')) return true;
    if (target === 'heavy' && prof.includes('heavy')) return true;
  }
  return false;
}

function isProficientWithWeapon(
  item: CompendiumItem,
  effectiveWeaponProfs: readonly string[],
): boolean {
  const weapon = item.weapon;
  if (!weapon) return false;
  const propsLower = weapon.properties.map((p) => p.toLowerCase());
  const itemNameLower = item.name.replace(/^\+\d+\s+/, '').trim().toLowerCase();

  for (const rawProf of effectiveWeaponProfs) {
    const prof = rawProf.trim().toLowerCase();
    if (
      weapon.category === 'simple' &&
      (prof === 'simple' || prof.includes('simple weapons'))
    ) {
      return true;
    }
    if (weapon.category === 'martial') {
      if (
        prof.includes('finesse or light') &&
        (propsLower.includes('finesse') || propsLower.includes('light'))
      ) {
        return true;
      }
      if (
        prof.includes('martial') &&
        prof.includes('light') &&
        !prof.includes('finesse') &&
        propsLower.includes('light')
      ) {
        return true;
      }
      if (
        prof.includes('martial') &&
        prof.includes('finesse') &&
        !prof.includes('light') &&
        propsLower.includes('finesse')
      ) {
        return true;
      }
      if (prof === 'martial' || prof === 'martial weapons') {
        return true;
      }
    }
    const singularProf = prof.endsWith('s') ? prof.slice(0, -1) : prof;
    if (
      prof === itemNameLower ||
      singularProf === itemNameLower ||
      (singularProf.length >= 4 && itemNameLower.includes(singularProf))
    ) {
      return true;
    }
  }

  return false;
}

function getMartialArtsDie(monkLevel: number, edition: Edition): string {
  if (edition === '2024') {
    if (monkLevel >= 17) return '1d12';
    if (monkLevel >= 11) return '1d10';
    if (monkLevel >= 5) return '1d8';
    return '1d6';
  }
  // 2014 (SRD 5.1 p. 26)
  if (monkLevel >= 17) return '1d10';
  if (monkLevel >= 11) return '1d8';
  if (monkLevel >= 5) return '1d6';
  return '1d4';
}

function getDieMaxFaces(diceFormula: string): number {
  const m = diceFormula.trim().match(/^(\d+)d(\d+)$/i);
  if (!m) return 0;
  return Number(m[1]) * Number(m[2]);
}

function isMonkWeapon(item: CompendiumItem, edition: Edition): boolean {
  const w = item.weapon;
  if (!w || w.rangeType !== 'melee') return false;
  const propsLower = w.properties.map((p) => p.toLowerCase());
  const itemNameLower = item.name.replace(/^\+\d+\s+/, '').trim().toLowerCase();

  if (edition === '2024') {
    // SRD 5.2.1: Simple Melee weapons and Martial Melee weapons that have the Light property
    return w.category === 'simple' || (w.category === 'martial' && propsLower.includes('light'));
  }
  // SRD 5.1: Shortswords and any Simple Melee weapons that don't have the Two-Handed or Heavy property
  if (itemNameLower === 'shortsword' || itemNameLower.includes('shortsword')) {
    return true;
  }
  return (
    w.category === 'simple' &&
    !propsLower.includes('two-handed') &&
    !propsLower.includes('heavy')
  );
}

function getMonkUnarmoredMovementBonus(monkLevel: number): number {
  if (monkLevel >= 18) return 30;
  if (monkLevel >= 14) return 25;
  if (monkLevel >= 10) return 20;
  if (monkLevel >= 6) return 15;
  if (monkLevel >= 2) return 10;
  return 0;
}

function formatDamageFormula(baseDice: string, bonus: number): string {
  if (bonus > 0) return `${baseDice} + ${bonus}`;
  if (bonus < 0) return `${baseDice} - ${Math.abs(bonus)}`;
  return baseDice;
}

function getRageDamageBonus(level: number): number {
  if (level >= 16) return 4;
  if (level >= 9) return 3;
  return 2;
}

/**
 * Pure deterministic D&D 5e (2014 PHB & 2024 XPHB) character calculation pipeline.
 */
export function computeCharacterSheet(
  character: CharacterRecord,
  ctx: CompendiumContext,
): ComputedCharacterSheet {
  const edition = character.edition;
  const rulesMode: RulesMode = character.rulesConfig.rulesMode ?? 'strict';
  const isStrict = rulesMode === 'strict';
  const isDraft = character.isDraft === true;
  const unlockedClasses = getUnlockedClasses(character, ctx);
  const totalLevel = unlockedClasses.reduce((sum, cls) => sum + cls.level, 0);

  const activeToggles = new Set(character.state.activeToggles);
  const conditionNames = normalizeConditionNames(character.state.activeConditions);
  const exhaustionLevel = parseExhaustionLevel(character.state.activeConditions);
  const exhaustionPenalty = edition === '2024' && exhaustionLevel > 0 ? -2 * exhaustionLevel : 0;

  const lifeStatus: LifeStatus =
    character.state.lifeStatus === 'dead' ||
    character.state.deathSaves.failures >= 3 ||
    exhaustionLevel >= 6
      ? 'dead'
      : character.state.currentHp <= 0
        ? character.state.lifeStatus === 'stable' || character.state.deathSaves.successes >= 3
          ? 'stable'
          : 'dying'
        : 'alive';

  const activeFeats = collectActiveFeats(character, ctx, unlockedClasses);
  const modifiers = collectStatModifiers(character, ctx, activeFeats);
  let proficiencyBonus = Math.ceil(Math.max(1, totalLevel) / 4) + 1;
  for (const mod of modifiers) {
    const t = mod.target.trim().toLowerCase();
    if ((t === 'proficiencybonus' || t === 'pb') && mod.operation === 'add') {
      const val = typeof mod.value === 'number' ? mod.value : Number(mod.value);
      if (Number.isFinite(val)) {
        proficiencyBonus += Math.trunc(val);
      }
    }
  }
  const fightingStyles = collectFightingStyles(character, unlockedClasses, activeFeats);
  const effectiveProfs = collectEffectiveWeaponAndArmorProficiencies(
    character,
    ctx,
    unlockedClasses,
    modifiers,
  );

  const barbarianClass = unlockedClasses.find((c) => getClassNameLower(c) === 'barbarian');
  const monkClass = unlockedClasses.find((c) => getClassNameLower(c) === 'monk');
  const paladinClass = unlockedClasses.find((c) => getClassNameLower(c) === 'paladin');
  const rangerClass = unlockedClasses.find((c) => getClassNameLower(c) === 'ranger');
  const rogueClass = unlockedClasses.find((c) => getClassNameLower(c) === 'rogue');
  const sorcererClass = unlockedClasses.find((c) => getClassNameLower(c) === 'sorcerer');
  const artificerClass = unlockedClasses.find((c) => getClassNameLower(c) === 'artificer');
  const hasBattleReady = Boolean(
    artificerClass &&
      artificerClass.level >= 3 &&
      (artificerClass.subclassDef?.name.toLowerCase().includes('battle smith') ||
        (artificerClass.subclassId?.toLowerCase().includes('battle-smith') ?? false) ||
        artificerClass.features.some((f) => f.name.trim().toLowerCase() === 'battle ready')),
  );
  const hasToolExpertise = Boolean(
    (artificerClass && artificerClass.level >= 6) ||
      unlockedClasses.some((c) =>
        c.features.some((f) => f.name.trim().toLowerCase() === 'tool expertise'),
      ),
  );
  const championClass = unlockedClasses.find(
    (c) =>
      (c.subclassDef?.name.trim().toLowerCase() === 'champion' ||
        (c.subclassId?.toLowerCase().includes('champion') ?? false)) &&
      c.level >= 3,
  );
  const isChampionRemarkableAthlete2014 =
    edition === '2014' && Boolean(championClass && championClass.level >= 7);
  const championCritThreshold =
    championClass && championClass.level >= 15
      ? 18
      : championClass && championClass.level >= 3
        ? 19
        : 20;
  const hasDraconicResilience = Boolean(
    sorcererClass &&
      (sorcererClass.subclassDef?.name.toLowerCase().includes('draconic') ||
        (sorcererClass.subclassId?.toLowerCase().includes('draconic') ?? false)) &&
      ((edition === '2014' && sorcererClass.level >= 1) ||
        (edition === '2024' && sorcererClass.level >= 3)),
  );
  const warMagicClass = unlockedClasses.find(
    (c) =>
      (c.subclassDef?.name.toLowerCase().includes('war magic') ||
        (c.subclassId?.toLowerCase().includes('war-magic') ?? false)) &&
      c.level >= 2,
  );
  const hasDurableMagicFeature = Boolean(warMagicClass && warMagicClass.level >= 10);
  const durableMagicActive =
    activeToggles.has('durable_magic') && (!isStrict || hasDurableMagicFeature);

  // -------------------------------------------------------------------------
  // 1. Ability Scores (with per-source caps & capstone features)
  // -------------------------------------------------------------------------
  interface CappedAbilityAdd {
    label: string;
    value: number;
    cap?: number;
  }
  const abilityAddMap: Record<AbilityKey, CappedAbilityAdd[]> = {
    str: [],
    dex: [],
    con: [],
    int: [],
    wis: [],
    cha: [],
  };
  const abilitySetMap: Record<AbilityKey, { value: number; label: string }[]> = {
    str: [],
    dex: [],
    con: [],
    int: [],
    wis: [],
    cha: [],
  };
  const abilityMinMap: Record<AbilityKey, { value: number; label: string }[]> = {
    str: [],
    dex: [],
    con: [],
    int: [],
    wis: [],
    cha: [],
  };

  if (edition === '2024') {
    const bgAbilitySel = character.choices.selections['background:ability'] ?? [];
    const bgAlloc = validateOriginAbilityAllocation(bgAbilitySel, {
      mode: '2024-background',
      allowedAbilities: ctx.background?.abilityBonusOptions,
    });
    if (!isStrict) {
      for (const token of bgAbilitySel) {
        const parsed = parseAbilityDelta(token);
        if (parsed && parsed.amount !== 0) {
          abilityAddMap[parsed.ability].push({
            label: ctx.background?.name ?? 'Background (2024)',
            value: parsed.amount,
            cap: 20,
          });
        }
      }
    } else if (bgAlloc.valid) {
      for (const delta of bgAlloc.deltas) {
        abilityAddMap[delta.ability].push({
          label: ctx.background?.name ?? 'Background (2024)',
          value: delta.amount,
          cap: 20,
        });
      }
    }
  } else if (character.rulesConfig.useTashaAbilityRules) {
    const tashaSel = character.choices.selections['tasha:ability'] ?? [];
    const tashaAlloc = validateOriginAbilityAllocation(tashaSel, { mode: 'tasha' });
    if (!isStrict) {
      for (const token of tashaSel) {
        const parsed = parseAbilityDelta(token);
        if (parsed && parsed.amount !== 0) {
          abilityAddMap[parsed.ability].push({
            label: 'Flexible Origin Bonuses',
            value: parsed.amount,
            cap: 20,
          });
        }
      }
    } else if (tashaAlloc.valid) {
      for (const delta of tashaAlloc.deltas) {
        abilityAddMap[delta.ability].push({
          label: 'Flexible Origin Bonuses',
          value: delta.amount,
          cap: 20,
        });
      }
    }
  } else {
    if (ctx.species?.abilityBonuses) {
      for (const ab of ABILITY_KEYS) {
        const bonus = ctx.species.abilityBonuses[ab];
        if (typeof bonus === 'number' && bonus !== 0) {
          abilityAddMap[ab].push({
            label: ctx.species.name,
            value: bonus,
            cap: 20,
          });
        }
      }
    }
    const speciesFlexSel = character.choices.selections['species:ability'] ?? [];
    if (speciesFlexSel.length > 0) {
      const flexSpec = ctx.species?.abilityBonusFlexible ?? [];
      const flexRequired = flexSpec.reduce((s, f) => s + f.count * Math.abs(f.amount), 0);
      const flexPickCount = flexSpec.reduce((s, f) => s + f.count, 0);
      const flexMaxPer =
        flexSpec.length > 0 ? Math.max(1, ...flexSpec.map((f) => Math.abs(f.amount))) : 2;
      const disallowedAbilities = ctx.species?.abilityBonuses
        ? ABILITY_KEYS.filter((ab) => (ctx.species?.abilityBonuses?.[ab] ?? 0) > 0)
        : undefined;
      const flexAlloc = validateOriginAbilityAllocation(speciesFlexSel, {
        mode: 'flexible-2014',
        ...(flexRequired > 0 ? { requiredPoints: flexRequired } : {}),
        ...(flexPickCount > 0 ? { expectedPickCount: flexPickCount } : {}),
        maxPerAbility: flexMaxPer,
        ...(disallowedAbilities && disallowedAbilities.length > 0
          ? { disallowedAbilities }
          : {}),
      });
      if (!isStrict) {
        for (const token of speciesFlexSel) {
          const parsed = parseAbilityDelta(token);
          if (parsed && parsed.amount !== 0) {
            abilityAddMap[parsed.ability].push({
              label: ctx.species?.name ?? 'Species',
              value: parsed.amount,
              cap: 20,
            });
          }
        }
      } else if (flexAlloc.valid) {
        for (const delta of flexAlloc.deltas) {
          abilityAddMap[delta.ability].push({
            label: ctx.species?.name ?? 'Species',
            value: delta.amount,
            cap: 20,
          });
        }
      }
    }
  }

  // ASIs from unlocked class levels (standard ASI cap: 20)
  for (const cls of unlockedClasses) {
    const asiLevels = resolveClassAsiLevels(cls, character.choices.selections);
    for (const asiLvl of asiLevels) {
      if (asiLvl > cls.level) continue;
      const asiSel = character.choices.selections[`asi:${cls.classId}:${asiLvl}`] ?? [];
      for (const token of asiSel) {
        if (token.startsWith('feat:')) continue;
        const parsed = parseAbilityDelta(token);
        if (parsed && parsed.amount !== 0) {
          abilityAddMap[parsed.ability].push({
            label: `ASI (${cls.classDef?.name ?? cls.classId} ${asiLvl})`,
            value: parsed.amount,
            cap: 20,
          });
        }
      }
    }
  }

  // Feat ability choices (`feat_ability:<slotKey>:<featId>` or legacy `feat_ability:<featId>`)
  // Epic Boons cap at 30, General/Standard feats cap at 20
  const appliedLegacyFeatAbilityIds = new Set<string>();
  for (const { feat, slotKey } of activeFeats) {
    const scopedKey = slotKey ? `feat_ability:${slotKey}:${feat.id}` : undefined;
    let featAbilitySel: string[] = [];
    if (scopedKey && character.choices.selections[scopedKey]) {
      featAbilitySel = character.choices.selections[scopedKey]!;
    } else if (!appliedLegacyFeatAbilityIds.has(feat.id)) {
      featAbilitySel = character.choices.selections[`feat_ability:${feat.id}`] ?? [];
      appliedLegacyFeatAbilityIds.add(feat.id);
    }
    const featCap = feat.category === 'epicBoon' ? 30 : 20;
    for (const token of featAbilitySel) {
      const parsed = parseAbilityDelta(token);
      if (parsed && parsed.amount !== 0) {
        abilityAddMap[parsed.ability].push({
          label: feat.name,
          value: parsed.amount,
          cap: featCap,
        });
      }
    }
  }

  // Barbarian Lv. 20 Primal Champion: +4 STR, +4 CON (max 24 in 2014, max 25 in 2024)
  if (barbarianClass && barbarianClass.level >= 20) {
    const primalCap = edition === '2024' ? 25 : 24;
    abilityAddMap.str.push({ label: 'Primal Champion', value: 4, cap: primalCap });
    abilityAddMap.con.push({ label: 'Primal Champion', value: 4, cap: primalCap });
  }

  // Monk 2024 Lv. 20 Body and Mind: +4 DEX, +4 WIS (max 25)
  if (edition === '2024' && monkClass && monkClass.level >= 20) {
    abilityAddMap.dex.push({ label: 'Body and Mind', value: 4, cap: 25 });
    abilityAddMap.wis.push({ label: 'Body and Mind', value: 4, cap: 25 });
  }

  // StatModifiers targeting abilities
  for (const mod of modifiers) {
    const targetLower = mod.target.trim().toLowerCase();
    const abKey = targetLower.startsWith('ability.')
      ? targetLower.slice('ability.'.length)
      : targetLower;
    if (!isAbilityKey(abKey)) continue;
    const numeric = resolveModifierValue(mod.value, proficiencyBonus);
    if (numeric === null) continue;
    if (mod.operation === 'add') {
      abilityAddMap[abKey].push({
        label: mod.sourceLabel,
        value: numeric,
        ...(mod.condition === 'max_20' ? { cap: 20 } : {}),
      });
    } else if (mod.operation === 'set') {
      abilitySetMap[abKey].push({ label: mod.sourceLabel, value: numeric });
    } else if (mod.operation === 'min') {
      abilityMinMap[abKey].push({ label: mod.sourceLabel, value: numeric });
    }
  }

  // Collect global ability check bonus modifiers (e.g. Stone of Good Luck: check.all +1)
  const checkAllModifiers: { label: string; value: number }[] = [];
  for (const mod of modifiers) {
    if (mod.operation !== 'add') continue;
    const t = mod.target.trim().toLowerCase();
    if (t === 'check.all' || t === 'abilitycheck.all' || t === 'checks') {
      const val = resolveModifierValue(mod.value, proficiencyBonus);
      if (val !== null && val !== 0) {
        checkAllModifiers.push({ label: mod.sourceLabel, value: val });
      }
    }
  }
  const checkAllBonusTotal = checkAllModifiers.reduce((sum, m) => sum + m.value, 0);

  const isJackOfAllTrades = unlockedClasses.some(
    (c) => (c.classDef?.name.toLowerCase() === 'bard' || c.classId.startsWith('bard_')) && c.level >= 2,
  );
  const rawAbilityCheckDisadvantage =
    (edition === '2014' && exhaustionLevel >= 1) ||
    conditionNames.has('poisoned') ||
    conditionNames.has('frightened');

  const abilities = {} as Record<AbilityKey, ComputedAbility>;
  for (const ab of ABILITY_KEYS) {
    const base = character.choices.baseAbilities[ab];
    const sources: BreakdownItem[] = [{ label: `Base (${ABILITY_LABELS[ab]})`, value: base }];
    let score = base;

    for (const item of abilityAddMap[ab]) {
      if (item.cap !== undefined && item.value > 0) {
        const applied = Math.max(0, Math.min(item.value, item.cap - score));
        if (applied !== 0) {
          score += applied;
          sources.push({ label: item.label, value: applied });
        }
      } else {
        score += item.value;
        sources.push({ label: item.label, value: item.value });
      }
    }
    for (const setOp of abilitySetMap[ab]) {
      score = setOp.value;
      sources.push({ label: `${setOp.label} (Set)`, value: setOp.value });
    }
    for (const minOp of abilityMinMap[ab]) {
      if (minOp.value > score) {
        score = minOp.value;
        sources.push({ label: `${minOp.label} (Min)`, value: minOp.value });
      }
    }

    const overrideVal = parseNumericOverride(character.state.customOverrides[`ability.${ab}`]);
    if (overrideVal !== null) {
      score = overrideVal;
      sources.push({ label: 'Override', value: overrideVal });
    }

    const modifier = Math.floor((score - 10) / 2);
    // 2014 Bard Jack of All Trades applies to all non-proficient ability checks;
    // 2024 Bard Jack of All Trades applies to non-proficient SKILL checks ONLY (SRD 5.2.1).
    const joatBonus =
      edition === '2014' && isJackOfAllTrades ? Math.floor(proficiencyBonus / 2) : 0;
    const remarkableAthleteBonus =
      isChampionRemarkableAthlete2014 && (ab === 'str' || ab === 'dex' || ab === 'con')
        ? Math.ceil(proficiencyBonus / 2)
        : 0;
    const halfProfCheckBonus = Math.max(joatBonus, remarkableAthleteBonus);
    for (const cm of checkAllModifiers) {
      sources.push({
        label: `${cm.label} (Ability Checks)`,
        value: cm.value >= 0 ? `+${cm.value}` : String(cm.value),
      });
    }

    abilities[ab] = {
      key: ab,
      score,
      modifier,
      base,
      checkBonus: modifier + halfProfCheckBonus + checkAllBonusTotal + exhaustionPenalty,
      checkDisadvantage: rawAbilityCheckDisadvantage,
      sources,
    };
  }

  // -------------------------------------------------------------------------
  // 2. Max HP & Hit Dice
  // -------------------------------------------------------------------------
  const conMod = abilities.con.modifier;
  const hpSources: BreakdownItem[] = [];
  let maxHpValue = 0;

  const hitDiceCounts: Record<6 | 8 | 10 | 12, number> = { 6: 0, 8: 0, 10: 0, 12: 0 };

  for (let classIdx = 0; classIdx < unlockedClasses.length; classIdx += 1) {
    const cls = unlockedClasses[classIdx];
    if (!cls) continue;
    const die: 6 | 8 | 10 | 12 = cls.classDef?.hitDie ?? 8;
    hitDiceCounts[die] += cls.level;
    const fixedGain = Math.floor(die / 2) + 1;
    let classHp = 0;

    for (let lvlIdx = 0; lvlIdx < cls.level; lvlIdx += 1) {
      const isPrimaryLevel1 = classIdx === 0 && lvlIdx === 0;
      let dieGain: number;
      if (isPrimaryLevel1) {
        dieGain = die;
      } else if (character.rulesConfig.hpMode === 'rolled') {
        const rolledVal = cls.hpPerLevel[lvlIdx];
        dieGain = typeof rolledVal === 'number' && rolledVal >= 1 ? rolledVal : fixedGain;
      } else {
        dieGain = fixedGain;
      }
      classHp += Math.max(1, dieGain + conMod);
    }

    maxHpValue += classHp;
    hpSources.push({
      label: `${cls.classDef?.name ?? cls.classId} (${cls.level} × d${die})`,
      value: classHp,
    });
  }

  // hpPerLevel modifiers (e.g., Tough feat = +2/level)
  let hasToughModifier = false;
  for (const mod of modifiers) {
    if (mod.target === 'hpPerLevel' && mod.operation === 'add') {
      const perLvl = resolveModifierValue(mod.value, proficiencyBonus);
      if (perLvl !== null && totalLevel > 0) {
        const bonus = perLvl * totalLevel;
        maxHpValue += bonus;
        hpSources.push({ label: mod.sourceLabel, value: bonus });
        if (mod.sourceLabel.toLowerCase().includes('tough')) {
          hasToughModifier = true;
        }
      }
    }
  }

  // Fallback for Tough feat if defined without modifiers
  if (
    !hasToughModifier &&
    totalLevel > 0 &&
    activeFeats.some(({ feat }) => feat.name.toLowerCase() === 'tough')
  ) {
    const bonus = 2 * totalLevel;
    maxHpValue += bonus;
    hpSources.push({ label: 'Tough', value: bonus });
  }

  // Hill Dwarf / 2024 Dwarf Dwarven Toughness trait (+1/level)
  if (
    totalLevel > 0 &&
    ctx.species?.traits.some((t) => t.name.toLowerCase().includes('dwarven toughness'))
  ) {
    maxHpValue += totalLevel;
    hpSources.push({ label: 'Dwarven Toughness', value: totalLevel });
  }

  // Draconic Sorcerer: Draconic Resilience (+1 Max HP per Sorcerer level)
  if (hasDraconicResilience && sorcererClass && sorcererClass.level > 0) {
    maxHpValue += sorcererClass.level;
    hpSources.push({ label: 'Draconic Resilience', value: sorcererClass.level });
  }

  // Flat maxHp modifiers
  for (const mod of modifiers) {
    if (mod.target !== 'maxHp') continue;
    const val = resolveModifierValue(mod.value, proficiencyBonus);
    if (val === null) continue;
    if (mod.operation === 'add') {
      maxHpValue += val;
      hpSources.push({ label: mod.sourceLabel, value: val });
    } else if (mod.operation === 'set') {
      maxHpValue = val;
      hpSources.push({ label: `${mod.sourceLabel} (Set)`, value: val });
    } else if (mod.operation === 'min' && val > maxHpValue) {
      maxHpValue = val;
      hpSources.push({ label: `${mod.sourceLabel} (Min)`, value: val });
    }
  }

  if (edition === '2014' && exhaustionLevel >= 4 && maxHpValue > 0) {
    maxHpValue = Math.max(1, Math.floor(maxHpValue / 2));
    hpSources.push({ label: 'Exhaustion Lv. 4+ (2014)', value: '×0.5' });
  }

  if (totalLevel > 0) {
    maxHpValue = Math.max(1, maxHpValue);
  }

  const maxHpOverride = parseNumericOverride(character.state.customOverrides['maxHp']);
  if (maxHpOverride !== null) {
    maxHpValue = maxHpOverride;
    hpSources.push({ label: 'Override', value: maxHpOverride });
  }

  const hitDice: ComputedHitDicePool[] = [];
  for (const die of [6, 8, 10, 12] as const) {
    const total = hitDiceCounts[die];
    if (total <= 0) continue;
    const used =
      character.state.hitDiceUsed[`d${die}`] ??
      character.state.hitDiceUsed[String(die)] ??
      0;
    hitDice.push({
      die,
      total,
      used,
      remaining: Math.max(0, total - used),
    });
  }

  // -------------------------------------------------------------------------
  // 3. Armor Class (AC)
  // -------------------------------------------------------------------------
  const dexMod = abilities.dex.modifier;
  const acSources: BreakdownItem[] = [];
  let equippedArmor: CompendiumItem | null = null;
  let equippedArmorEntry: (typeof character.choices.inventory)[number] | null = null;
  let equippedShield: CompendiumItem | null = null;
  let equippedShieldEntry: (typeof character.choices.inventory)[number] | null = null;

  const hasMantleOfSpellResistance =
    character.choices.inventory.some((inv) => {
      if (!inv.equipped || inv.quantity <= 0) return false;
      const item = inv.itemId ? ctx.items[inv.itemId] : undefined;
      const itemName = item?.name ?? inv.name;
      if (!/mantle of spell resistance/i.test(itemName)) return false;
      if (item?.attunement && !inv.attuned) return false;
      return true;
    }) ||
    character.custom.items.some(
      (ci) => ci.equipped && ci.quantity > 0 && /mantle of spell resistance/i.test(ci.name),
    );

  const hasRobeOfTheArchmagi =
    character.choices.inventory.some((inv) => {
      if (!inv.equipped || inv.quantity <= 0) return false;
      const item = inv.itemId ? ctx.items[inv.itemId] : undefined;
      const itemName = item?.name ?? inv.name;
      if (!/robe of the archmagi/i.test(itemName)) return false;
      if (item?.attunement && !inv.attuned) return false;
      return true;
    }) ||
    character.custom.items.some(
      (ci) => ci.equipped && ci.quantity > 0 && /robe of the archmagi/i.test(ci.name),
    );

  for (const inv of character.choices.inventory) {
    if (!inv.equipped || inv.quantity <= 0 || !inv.itemId) continue;
    const item = ctx.items[inv.itemId];
    if (!item?.armor) continue;
    if (item.attunement && !inv.attuned) continue;
    if (item.type === 'shield' || item.armor.category === 'shield') {
      if (!equippedShield) {
        equippedShield = item;
        equippedShieldEntry = inv;
      }
    } else if (item.type === 'armor') {
      if (!equippedArmor) {
        equippedArmor = item;
        equippedArmorEntry = inv;
      }
    }
  }

  let acValue: number;
  let stealthDisadvantage = false;

  const isEquippedArmorMithral = Boolean(
    equippedArmor &&
      /\bmithral\b/i.test(equippedArmorEntry?.name || equippedArmor.name),
  );

  if (equippedArmor?.armor) {
    const armor = equippedArmor.armor;
    const magicBonus = equippedArmorEntry?.magicBonus ?? equippedArmor.magicBonus ?? 0;
    acValue = armor.baseAc + magicBonus;
    acSources.push({
      label: equippedArmorEntry?.name || equippedArmor.name,
      value: armor.baseAc + magicBonus,
    });

    if (armor.category !== 'heavy' && armor.dexCap !== 0) {
      const dexPart =
        armor.dexCap === null || armor.dexCap === undefined
          ? dexMod
          : Math.min(dexMod, armor.dexCap);
      if (dexPart !== 0) {
        acValue += dexPart;
        acSources.push({ label: 'Dexterity', value: dexPart });
      }
    }
    stealthDisadvantage = isEquippedArmorMithral ? false : Boolean(armor.stealthDisadvantage);

    if (fightingStyles.has('defense')) {
      acValue += 1;
      acSources.push({ label: 'Fighting Style: Defense', value: 1 });
    }
  } else {
    // Unarmored options: standard 10+DEX, Mage Armor 13+DEX, Unarmored Defense
    const candidates: { value: number; sources: BreakdownItem[] }[] = [
      {
        value: 10 + dexMod,
        sources: [
          { label: 'Unarmored', value: 10 },
          ...(dexMod !== 0 ? [{ label: 'Dexterity', value: dexMod }] : []),
        ],
      },
    ];

    if (activeToggles.has('mage_armor')) {
      candidates.push({
        value: 13 + dexMod,
        sources: [
          { label: 'Mage Armor', value: 13 },
          ...(dexMod !== 0 ? [{ label: 'Dexterity', value: dexMod }] : []),
        ],
      });
    }

    if (hasRobeOfTheArchmagi) {
      candidates.push({
        value: 15 + dexMod,
        sources: [
          { label: 'Robe of the Archmagi', value: 15 },
          ...(dexMod !== 0 ? [{ label: 'Dexterity', value: dexMod }] : []),
        ],
      });
    }

    // Multiclass RAW: if you already have Unarmored Defense from one class, you cannot gain it from another.
    const firstUnarmoredClass = unlockedClasses.find((c) => {
      const n = getClassNameLower(c);
      return n === 'barbarian' || n === 'monk';
    });
    const firstUnarmoredName = firstUnarmoredClass ? getClassNameLower(firstUnarmoredClass) : null;

    if (firstUnarmoredName === 'barbarian') {
      candidates.push({
        value: 10 + dexMod + conMod,
        sources: [
          { label: 'Unarmored Defense (Barbarian)', value: 10 },
          ...(dexMod !== 0 ? [{ label: 'Dexterity', value: dexMod }] : []),
          ...(conMod !== 0 ? [{ label: 'Constitution', value: conMod }] : []),
        ],
      });
    }

    if (firstUnarmoredName === 'monk' && !equippedShield) {
      const wisMod = abilities.wis.modifier;
      candidates.push({
        value: 10 + dexMod + wisMod,
        sources: [
          { label: 'Unarmored Defense (Monk)', value: 10 },
          ...(dexMod !== 0 ? [{ label: 'Dexterity', value: dexMod }] : []),
          ...(wisMod !== 0 ? [{ label: 'Wisdom', value: wisMod }] : []),
        ],
      });
    }

    // Draconic Resilience unarmored AC: 2014 = 13 + DEX; 2024 = 10 + DEX + CHA
    if (hasDraconicResilience) {
      if (edition === '2024') {
        const chaMod = abilities.cha.modifier;
        candidates.push({
          value: 10 + dexMod + chaMod,
          sources: [
            { label: 'Draconic Resilience', value: 10 },
            ...(dexMod !== 0 ? [{ label: 'Dexterity', value: dexMod }] : []),
            ...(chaMod !== 0 ? [{ label: 'Charisma', value: chaMod }] : []),
          ],
        });
      } else {
        candidates.push({
          value: 13 + dexMod,
          sources: [
            { label: 'Draconic Resilience', value: 13 },
            ...(dexMod !== 0 ? [{ label: 'Dexterity', value: dexMod }] : []),
          ],
        });
      }
    }

    let best = candidates[0]!;
    for (const candidate of candidates) {
      if (candidate.value > best.value) {
        best = candidate;
      }
    }
    acValue = best.value;
    acSources.push(...best.sources);
  }

  if (equippedShield?.armor) {
    const shieldBonus =
      equippedShield.armor.baseAc +
      (equippedShieldEntry?.magicBonus ?? equippedShield.magicBonus ?? 0);
    acValue += shieldBonus;
    acSources.push({ label: equippedShieldEntry?.name || equippedShield.name, value: shieldBonus });
  }

  if (activeToggles.has('shield_spell')) {
    acValue += 5;
    acSources.push({ label: 'Shield Spell', value: 5 });
  }

  if (activeToggles.has('haste')) {
    acValue += 2;
    acSources.push({ label: 'Haste', value: 2 });
  }

  if (durableMagicActive) {
    acValue += 2;
    acSources.push({ label: 'Durable Magic', value: 2 });
  }

  const wearingNonProficientArmor = Boolean(
    (equippedArmor && !isProficientWithArmor(equippedArmor, effectiveProfs.armor)) ||
      (equippedShield && !isProficientWithArmor(equippedShield, effectiveProfs.armor)),
  );
  if (wearingNonProficientArmor) {
    abilities.str.checkDisadvantage = true;
    abilities.dex.checkDisadvantage = true;
  }

  const rageEligible =
    !isStrict ||
    (barbarianClass !== undefined && equippedArmor?.armor?.category !== 'heavy');
  const rageActive = activeToggles.has('rage') && rageEligible;
  if (rageActive) {
    abilities.str.checkAdvantage = true;
  }

  for (const mod of modifiers) {
    if (mod.target.toLowerCase() !== 'ac') continue;
    if (mod.condition === 'unarmored_no_shield' && (equippedArmor || equippedShield)) {
      continue;
    }
    const val = resolveModifierValue(mod.value, proficiencyBonus);
    if (val === null) continue;
    if (mod.operation === 'add') {
      acValue += val;
      acSources.push({ label: mod.sourceLabel, value: val });
    } else if (mod.operation === 'set') {
      acValue = val;
      acSources.push({ label: `${mod.sourceLabel} (Set)`, value: val });
    } else if (mod.operation === 'min' && val > acValue) {
      acValue = val;
      acSources.push({ label: `${mod.sourceLabel} (Min)`, value: val });
    }
  }

  const acOverride = parseNumericOverride(character.state.customOverrides['ac']);
  if (acOverride !== null) {
    acValue = acOverride;
    acSources.push({ label: 'Override', value: acOverride });
  }

  // -------------------------------------------------------------------------
  // 4. Saving Throws (ONLY primary class on multiclass + feats/modifiers)
  // -------------------------------------------------------------------------
  const primaryClass = unlockedClasses[0];
  const saveProficiencies = new Set<AbilityKey>(primaryClass?.classDef?.savingThrows ?? []);

  // Resilient feat grants saving throw proficiency in its chosen ability
  for (const { feat } of activeFeats) {
    if (feat.name.toLowerCase() === 'resilient') {
      const sel = character.choices.selections[`feat_ability:${feat.id}`] ?? [];
      for (const token of sel) {
        const parsed = parseAbilityDelta(token);
        if (parsed) {
          saveProficiencies.add(parsed.ability);
        }
      }
    }
  }

  // StatModifiers granting saving throw proficiencies
  for (const mod of modifiers) {
    if (mod.operation !== 'proficiency') continue;
    const target = mod.target.trim().toLowerCase();
    if (target.startsWith('save.') || target.startsWith('savingthrow.')) {
      const ab = target.split('.')[1];
      if (ab && isAbilityKey(ab)) {
        saveProficiencies.add(ab);
      }
    }
  }

  // Monk Lv. 14+ Diamond Soul (2014) / Disciplined Survivor (2024): proficiency in all 6 saves (+ death saves)
  if (monkClass && monkClass.level >= 14) {
    for (const ab of ABILITY_KEYS) {
      saveProficiencies.add(ab);
    }
  }

  // Rogue Lv. 15+ Slippery Mind: WIS save proficiency (2014 & 2024) + CHA save proficiency (2024 SRD 5.2.1)
  if (rogueClass && rogueClass.level >= 15) {
    saveProficiencies.add('wis');
    if (edition === '2024') {
      saveProficiencies.add('cha');
    }
  }

  // Paladin Lv. 6+ Aura of Protection: +CHA mod (min +1) to all saves while conscious / not Incapacitated
  const isIncapacitatedOrDown =
    lifeStatus !== 'alive' ||
    conditionNames.has('incapacitated') ||
    conditionNames.has('unconscious') ||
    conditionNames.has('paralyzed') ||
    conditionNames.has('petrified') ||
    conditionNames.has('stunned');
  const auraOfProtectionBonus =
    paladinClass && paladinClass.level >= 6 && !isIncapacitatedOrDown
      ? Math.max(1, abilities.cha.modifier)
      : 0;

  const saves = {} as Record<AbilityKey, ComputedSave>;
  for (const ab of ABILITY_KEYS) {
    const abMod = abilities[ab].modifier;
    const proficient = saveProficiencies.has(ab);
    const sources: BreakdownItem[] = [
      { label: `${ABILITY_LABELS[ab]} Modifier`, value: abMod },
    ];
    let bonus = abMod;

    if (proficient) {
      bonus += proficiencyBonus;
      sources.push({ label: 'Proficiency', value: proficiencyBonus });
    }

    if (auraOfProtectionBonus > 0) {
      bonus += auraOfProtectionBonus;
      sources.push({ label: 'Aura of Protection', value: auraOfProtectionBonus });
    }

    let advantage = false;
    let disadvantage = false;
    const notes: string[] = [];

    for (const mod of modifiers) {
      const target = mod.target.trim().toLowerCase();
      const matchesAll =
        target === 'savingthrows' || target === 'save.all' || target === 'saves';
      const matchesSpecific = target === `save.${ab}` || target === `savingthrow.${ab}`;
      if (!matchesAll && !matchesSpecific) continue;

      if (mod.operation === 'add') {
        const val = resolveModifierValue(mod.value, proficiencyBonus);
        if (val !== null) {
          bonus += val;
          sources.push({ label: mod.sourceLabel, value: val });
        }
      } else if (mod.operation === 'advantage') {
        advantage = true;
        notes.push(mod.sourceLabel);
      } else if (mod.operation === 'disadvantage') {
        disadvantage = true;
        notes.push(mod.sourceLabel);
      }
    }

    if (ab === 'str' && rageActive) {
      advantage = true;
      notes.push('Rage');
    }
    if (ab === 'dex' && activeToggles.has('haste')) {
      advantage = true;
      notes.push('Haste');
    }
    if (activeToggles.has('bless')) {
      notes.push('+1d4 (Bless)');
      sources.push({ label: 'Bless', value: '+1d4' });
    }
    if (durableMagicActive) {
      bonus += 2;
      sources.push({ label: 'Durable Magic', value: 2 });
    }
    if (
      ab === 'con' &&
      ctx.species?.traits.some((t) => /stout resilience|dwarven resilience/i.test(t.name))
    ) {
      notes.push('Advantage vs Poison');
    }
    if (ab === 'wis' && ctx.species?.traits.some((t) => /brave/i.test(t.name))) {
      notes.push('Advantage vs Frightened');
    }
    if (ab === 'wis' && ctx.species?.traits.some((t) => /fey ancestry/i.test(t.name))) {
      notes.push('Advantage vs Charmed');
    }
    if (
      (ab === 'int' || ab === 'wis' || ab === 'cha') &&
      ctx.species?.traits.some((t) => /gnom(?:e|ish) cunning/i.test(t.name))
    ) {
      if (edition === '2024') {
        advantage = true;
        notes.push('Gnomish Cunning');
      } else {
        notes.push('Advantage vs Magic (Gnome Cunning)');
      }
    }
    if (ab === 'dex' && barbarianClass && barbarianClass.level >= 2 && !isIncapacitatedOrDown) {
      notes.push('Advantage vs seen effects (Danger Sense)');
    }
    if (wearingNonProficientArmor && (ab === 'str' || ab === 'dex')) {
      disadvantage = true;
      notes.push('Non-Proficient Armor');
    }
    if (hasRobeOfTheArchmagi) {
      notes.push('Advantage vs Spells & Magical Effects');
    }
    if (hasMantleOfSpellResistance) {
      notes.push('Advantage vs Spells (Mantle of Spell Resistance)');
    }

    if (edition === '2014' && exhaustionLevel >= 3) {
      disadvantage = true;
      notes.push('Exhaustion Lv. 3+');
    }
    if (ab === 'dex' && conditionNames.has('restrained')) {
      disadvantage = true;
      notes.push('Restrained');
    }
    if (
      (ab === 'str' || ab === 'dex') &&
      (conditionNames.has('paralyzed') ||
        conditionNames.has('stunned') ||
        conditionNames.has('petrified') ||
        conditionNames.has('unconscious'))
    ) {
      notes.push('Auto-Fail');
    }

    if (exhaustionPenalty !== 0) {
      bonus += exhaustionPenalty;
      sources.push({ label: `Exhaustion Lv. ${exhaustionLevel}`, value: exhaustionPenalty });
    }

    const saveOverride = parseNumericOverride(character.state.customOverrides[`save.${ab}`]);
    if (saveOverride !== null) {
      bonus = saveOverride;
      sources.push({ label: 'Override', value: saveOverride });
    }

    saves[ab] = {
      ability: ab,
      bonus,
      proficient,
      advantage,
      disadvantage,
      notes,
      sources,
    };
  }

  // -------------------------------------------------------------------------
  // 5. Skills & Passive Scores
  // -------------------------------------------------------------------------
  const skillProfMap: Record<SkillKey, 'none' | 'half' | 'proficient' | 'expertise'> = {
    acrobatics: 'none',
    animalHandling: 'none',
    arcana: 'none',
    athletics: 'none',
    deception: 'none',
    history: 'none',
    insight: 'none',
    intimidation: 'none',
    investigation: 'none',
    medicine: 'none',
    nature: 'none',
    perception: 'none',
    performance: 'none',
    persuasion: 'none',
    religion: 'none',
    sleightOfHand: 'none',
    stealth: 'none',
    survival: 'none',
  };

  const promoteSkill = (
    sk: SkillKey,
    level: 'half' | 'proficient' | 'expertise',
  ): void => {
    const rank = { none: 0, half: 1, proficient: 2, expertise: 3 };
    if (rank[level] > rank[skillProfMap[sk]]) {
      skillProfMap[sk] = level;
    }
  };

  // Primary class skills
  if (primaryClass) {
    const primarySkills =
      character.choices.selections[`class:skills:${primaryClass.classId}`] ?? [];
    for (const sk of primarySkills) {
      if (isSkillKey(sk)) promoteSkill(sk, 'proficient');
    }
  }

  // Secondary multiclass skills (RAW: Bard, Ranger, Rogue grant 1 skill)
  for (const secClass of unlockedClasses.slice(1)) {
    const mcSkills = character.choices.selections[`class:mc_skills:${secClass.classId}`] ?? [];
    for (const sk of mcSkills) {
      if (isSkillKey(sk)) promoteSkill(sk, 'proficient');
    }
  }

  // Background skills
  if (ctx.background?.skillProficiencies) {
    for (const sk of ctx.background.skillProficiencies) {
      promoteSkill(sk, 'proficient');
    }
  }

  // Species fixed skill proficiencies (e.g. 2014 Elf Keen Senses -> Perception, Half-Orc Menacing -> Intimidation)
  if (ctx.species?.skillProficiencies) {
    for (const sk of ctx.species.skillProficiencies) {
      promoteSkill(sk, 'proficient');
    }
  }
  for (const sk of character.choices.selections['species:skills'] ?? []) {
    if (isSkillKey(sk)) promoteSkill(sk, 'proficient');
  }

  // Unlocked ChoiceSpecs for skills & expertise
  for (const cls of unlockedClasses) {
    for (const feature of cls.features) {
      const spec = feature.choiceSpec;
      if (!spec) continue;
      let sel = character.choices.selections[spec.id] ?? [];
      if (
        sel.length === 0 &&
        spec.kind === 'expertise' &&
        (spec.requiredLevel ?? feature.level) <= 3
      ) {
        sel =
          character.choices.selections[`expertise:${cls.classId}`] ??
          character.choices.selections[`${cls.classId}_expertise_l3`] ??
          character.choices.selections[`${cls.classId}_expertise`] ??
          [];
      }
      if (spec.kind === 'skill') {
        for (const sk of sel) {
          if (isSkillKey(sk)) promoteSkill(sk, 'proficient');
        }
      } else if (spec.kind === 'expertise') {
        for (const sk of sel) {
          if (isSkillKey(sk)) promoteSkill(sk, 'expertise');
        }
      }
    }
  }

  // Fallback Bard Lv 3+ expertise selection aliases (handles both expertise:bard_* and bard_*_expertise*)
  for (const cls of unlockedClasses) {
    const isBardClass =
      cls.classDef?.name.toLowerCase() === 'bard' || cls.classId.startsWith('bard_');
    if (isBardClass && cls.level >= 3) {
      const aliasKeys = [
        `expertise:${cls.classId}`,
        `${cls.classId}_expertise`,
        `${cls.classId}_expertise_l3`,
        `${cls.classId}_expertise_1`,
      ];
      for (const aliasKey of aliasKeys) {
        const sel = character.choices.selections[aliasKey];
        if (sel) {
          for (const sk of sel) {
            if (isSkillKey(sk)) promoteSkill(sk, 'expertise');
          }
        }
      }
    }
  }

  // Skilled feat / direct skill selection keys
  for (const { feat } of activeFeats) {
    const featSkills =
      character.choices.selections[`feat_skills:${feat.id}`] ??
      character.choices.selections[`feat:${feat.id}:skills`] ??
      [];
    for (const sk of featSkills) {
      if (isSkillKey(sk)) promoteSkill(sk, 'proficient');
    }
  }
  const skilledDirect = character.choices.selections['skilled'] ?? [];
  for (const sk of skilledDirect) {
    if (isSkillKey(sk)) promoteSkill(sk, 'proficient');
  }

  // Skill Expert feat (`skill_expert:skill` & `skill_expert:expertise`)
  if (activeFeats.some(({ feat }) => feat.name.toLowerCase() === 'skill expert')) {
    const expertSkills = character.choices.selections['skill_expert:skill'] ?? [];
    for (const sk of expertSkills) {
      if (isSkillKey(sk)) promoteSkill(sk, 'proficient');
    }
    const expertExpertise = character.choices.selections['skill_expert:expertise'] ?? [];
    for (const sk of expertExpertise) {
      if (isSkillKey(sk)) promoteSkill(sk, 'expertise');
    }
  }

  // Generic `expertise:*` selection keys (e.g., `expertise:import`, `expertise:bard_phb`)
  for (const [selKey, selValues] of Object.entries(character.choices.selections)) {
    if (!selKey.startsWith('expertise:')) continue;
    for (const sk of selValues) {
      if (isSkillKey(sk)) promoteSkill(sk, 'expertise');
    }
  }

  // Bard Jack of All Trades (half proficiency at Bard lvl 2+)
  const jackOfAllTradesSkills = new Set<SkillKey>();
  if (isJackOfAllTrades) {
    for (const sk of SKILL_KEYS) {
      if (skillProfMap[sk] === 'none') {
        jackOfAllTradesSkills.add(sk);
      }
      promoteSkill(sk, 'half');
    }
  }

  // 2024 Cleric Divine Order: Thaumaturge (+WIS mod min +1 to Arcana & Religion)
  const hasThaumaturgeBonus =
    edition === '2024' &&
    unlockedClasses.some(
      (c) =>
        getClassNameLower(c) === 'cleric' &&
        getSelectedFeatureOptions(character, c, 'divine order', [
          `${c.classId}_divine_order_l1`,
          'divine_order',
        ]).includes('thaumaturge'),
    );

  // 2024 Druid Primal Order: Magician (+WIS mod min +1 to Arcana & Nature)
  const hasMagicianBonus =
    edition === '2024' &&
    unlockedClasses.some(
      (c) =>
        getClassNameLower(c) === 'druid' &&
        getSelectedFeatureOptions(character, c, 'primal order', [
          `${c.classId}_primal_order_l1`,
          'primal_order',
        ]).includes('magician'),
    );

  // College of Eloquence Lv 3+: Silver Tongue (min 10 on Persuasion & Deception)
  const hasSilverTongue = unlockedClasses.some(
    (c) =>
      (c.subclassDef?.name.toLowerCase().includes('eloquence') ||
        (c.subclassId?.toLowerCase().includes('eloquence') ?? false)) &&
      c.level >= 3,
  );

  // Rogue Reliable Talent: min 10 on any proficient/expertise skill (2014 Lv. 11+, 2024 Lv. 7+)
  const hasReliableTalent = Boolean(
    rogueClass &&
      ((edition === '2014' && rogueClass.level >= 11) ||
        (edition === '2024' && rogueClass.level >= 7)),
  );

  // StatModifiers for skill proficiencies & expertise
  for (const mod of modifiers) {
    const target = mod.target.trim().toLowerCase();
    if (!target.startsWith('skill.')) continue;
    const rawSk = target.slice('skill.'.length);
    const resolvedSk = resolveSkillKey(rawSk);
    if (mod.operation === 'proficiency') {
      if (rawSk === 'all') {
        const isHalf = mod.value === 0.5 || mod.value === 'half';
        for (const key of SKILL_KEYS) {
          promoteSkill(key, isHalf ? 'half' : 'proficient');
        }
      } else if (resolvedSk) {
        promoteSkill(resolvedSk, 'proficient');
      }
    } else if (mod.operation === 'expertise' && resolvedSk) {
      promoteSkill(resolvedSk, 'expertise');
    }
  }

  const skills = {} as Record<SkillKey, ComputedSkill>;
  for (const sk of SKILL_KEYS) {
    const ability = SKILL_ABILITY_MAP[sk];
    const abMod = abilities[ability].modifier;
    const profLevel = skillProfMap[sk];
    const sources: BreakdownItem[] = [
      { label: ABILITY_LABELS[ability], value: abMod },
    ];
    let bonus = abMod;

    if (profLevel === 'expertise') {
      const val = proficiencyBonus * 2;
      bonus += val;
      sources.push({ label: 'Expertise (2×PB)', value: val });
    } else if (profLevel === 'proficient') {
      bonus += proficiencyBonus;
      sources.push({ label: 'Proficiency', value: proficiencyBonus });
    } else if (profLevel === 'half') {
      const val = Math.floor(proficiencyBonus / 2);
      bonus += val;
      sources.push({
        label: jackOfAllTradesSkills.has(sk) ? 'Jack of All Trades' : 'Half Proficiency',
        value: val,
      });
    }

    let advantage = false;
    let disadvantage = false;
    let minRoll: number | undefined;

    if (hasSilverTongue && (sk === 'persuasion' || sk === 'deception')) {
      minRoll = 10;
      sources.push({ label: 'Silver Tongue (Min 10)', value: 'Min 10' });
    }
    if (
      hasReliableTalent &&
      (profLevel === 'proficient' || profLevel === 'expertise')
    ) {
      minRoll = Math.max(minRoll ?? 0, 10);
      sources.push({ label: 'Reliable Talent (Min 10)', value: 'Min 10' });
    }
    // 2014 Champion Lv 7+ Remarkable Athlete: +ceil(PB/2) to non-proficient STR/DEX/CON checks
    if (
      isChampionRemarkableAthlete2014 &&
      (ability === 'str' || ability === 'dex' || ability === 'con') &&
      (profLevel === 'none' || jackOfAllTradesSkills.has(sk))
    ) {
      const raBonus = Math.ceil(proficiencyBonus / 2);
      const alreadyApplied = jackOfAllTradesSkills.has(sk) ? Math.floor(proficiencyBonus / 2) : 0;
      const netBonus = raBonus - alreadyApplied;
      if (netBonus > 0) {
        bonus += netBonus;
        sources.push({ label: 'Remarkable Athlete', value: netBonus });
      }
    }
    for (const cm of checkAllModifiers) {
      bonus += cm.value;
      sources.push({ label: cm.label, value: cm.value });
    }

    for (const mod of modifiers) {
      const target = mod.target.trim().toLowerCase();
      if (target !== `skill.${sk.toLowerCase()}` && target !== 'skill.all') continue;
      if (mod.operation === 'add') {
        const val = resolveModifierValue(mod.value, proficiencyBonus);
        if (val !== null) {
          bonus += val;
          sources.push({ label: mod.sourceLabel, value: val });
        }
      } else if (mod.operation === 'advantage') {
        advantage = true;
      } else if (mod.operation === 'disadvantage') {
        disadvantage = true;
      }
    }

    if (hasThaumaturgeBonus && (sk === 'arcana' || sk === 'religion')) {
      const wisBonus = Math.max(1, abilities.wis.modifier);
      bonus += wisBonus;
      sources.push({ label: 'Divine Order: Thaumaturge', value: wisBonus });
    }
    if (hasMagicianBonus && (sk === 'arcana' || sk === 'nature')) {
      const wisBonus = Math.max(1, abilities.wis.modifier);
      bonus += wisBonus;
      sources.push({ label: 'Primal Order: Magician', value: wisBonus });
    }

    if (sk === 'stealth' && stealthDisadvantage) {
      disadvantage = true;
      sources.push({ label: 'Armor Stealth Penalty', value: 'Disadv.' });
    }
    if (sk === 'athletics' && rageActive) {
      advantage = true;
      sources.push({ label: 'Rage', value: 'Adv.' });
    }
    if (
      sk === 'athletics' &&
      edition === '2024' &&
      unlockedClasses.some((c) => c.subclassDef?.name === 'Champion' && c.level >= 3)
    ) {
      advantage = true;
      sources.push({ label: 'Remarkable Athlete', value: 'Adv.' });
    }
    if (wearingNonProficientArmor && (ability === 'str' || ability === 'dex')) {
      disadvantage = true;
      sources.push({ label: 'Non-Proficient Armor', value: 'Disadv.' });
    }
    if (
      (edition === '2014' && exhaustionLevel >= 1) ||
      conditionNames.has('poisoned') ||
      conditionNames.has('frightened')
    ) {
      disadvantage = true;
    }
    if (activeToggles.has('guidance')) {
      sources.push({ label: 'Guidance', value: '+1d4' });
    }

    if (exhaustionPenalty !== 0) {
      bonus += exhaustionPenalty;
      sources.push({ label: `Exhaustion Lv. ${exhaustionLevel}`, value: exhaustionPenalty });
    }

    const skillOverride = parseNumericOverride(character.state.customOverrides[`skill.${sk}`]);
    if (skillOverride !== null) {
      bonus = skillOverride;
      sources.push({ label: 'Override', value: skillOverride });
    }

    const passive = 10 + bonus + (advantage ? 5 : 0) - (disadvantage ? 5 : 0);

    skills[sk] = {
      skill: sk,
      ability,
      bonus,
      proficiencyLevel: profLevel,
      passive,
      advantage,
      disadvantage,
      ...(minRoll !== undefined ? { minRoll } : {}),
      sources,
    };
  }

  // -------------------------------------------------------------------------
  // 6. Initiative (Alert 2014 +5 vs 2024 +PB, Jack of All Trades 2014)
  // -------------------------------------------------------------------------
  const initSources: BreakdownItem[] = [{ label: 'Dexterity', value: dexMod }];
  let initBonus = dexMod;
  let initAdvantage = false;
  let initDisadvantage = false;
  let hasAlertModifier = false;
  let hasInitiativeProficiency = false;

  for (const mod of modifiers) {
    if (mod.target.trim().toLowerCase() !== 'initiative') continue;
    if (mod.operation === 'proficiency') {
      hasInitiativeProficiency = true;
      initBonus += proficiencyBonus;
      initSources.push({ label: mod.sourceLabel, value: proficiencyBonus });
    } else if (mod.operation === 'add') {
      const val = resolveModifierValue(mod.value, proficiencyBonus);
      if (val !== null) {
        initBonus += val;
        initSources.push({ label: mod.sourceLabel, value: val });
        if (mod.sourceLabel.toLowerCase().includes('alert')) {
          hasAlertModifier = true;
        }
      }
    } else if (mod.operation === 'advantage') {
      initAdvantage = true;
    }
  }

  // Fallback for Alert feat if loaded without explicit StatModifier
  if (!hasAlertModifier && activeFeats.some(({ feat }) => feat.name.toLowerCase() === 'alert')) {
    const alertBonus = edition === '2024' ? proficiencyBonus : 5;
    initBonus += alertBonus;
    initSources.push({ label: `Alert (${edition})`, value: alertBonus });
  }

  // War Magic Wizard Lv 2+: Tactical Wit (+INT mod to Initiative)
  if (warMagicClass) {
    const intMod = abilities.int.modifier;
    initBonus += intMod;
    initSources.push({ label: 'Tactical Wit', value: intMod });
  }

  // Barbarian Lv. 7+ Feral Instinct: Advantage on Initiative rolls
  if (barbarianClass && barbarianClass.level >= 7) {
    initAdvantage = true;
    initSources.push({ label: 'Feral Instinct', value: 'Adv.' });
  }

  // 2024 Incapacitated (including Paralyzed/Petrified/Stunned/Unconscious) or Surprised imposes Disadvantage on Initiative
  if (
    edition === '2024' &&
    (isIncapacitatedOrDown || conditionNames.has('surprised'))
  ) {
    initDisadvantage = true;
    initSources.push({ label: 'Condition (Disadv.)', value: 'Disadv.' });
  }

  // 2014 Bard Lv 2+ Jack of All Trades & 2014 Champion Lv 7+ Remarkable Athlete apply to Initiative if not proficient
  if (edition === '2014' && !hasInitiativeProficiency) {
    const joatInit = isJackOfAllTrades ? Math.floor(proficiencyBonus / 2) : 0;
    const raInit = isChampionRemarkableAthlete2014 ? Math.ceil(proficiencyBonus / 2) : 0;
    if (raInit >= joatInit && raInit > 0) {
      initBonus += raInit;
      initSources.push({ label: 'Remarkable Athlete', value: raInit });
    } else if (joatInit > 0) {
      initBonus += joatInit;
      initSources.push({ label: 'Jack of All Trades', value: joatInit });
    }
  }

  for (const cm of checkAllModifiers) {
    initBonus += cm.value;
    initSources.push({ label: cm.label, value: cm.value });
  }

  if (
    edition === '2024' &&
    unlockedClasses.some((c) => c.subclassDef?.name === 'Champion' && c.level >= 3)
  ) {
    initAdvantage = true;
    initSources.push({ label: 'Remarkable Athlete', value: 'Adv.' });
  }

  if (exhaustionPenalty !== 0) {
    initBonus += exhaustionPenalty;
    initSources.push({ label: `Exhaustion Lv. ${exhaustionLevel}`, value: exhaustionPenalty });
  }

  const initOverride = parseNumericOverride(character.state.customOverrides['initiative']);
  if (initOverride !== null) {
    initBonus = initOverride;
    initSources.push({ label: 'Override', value: initOverride });
  }

  // -------------------------------------------------------------------------
  // 7. Speed (Haste, Conditions, Exhaustion 2014 vs 2024)
  // -------------------------------------------------------------------------
  const baseSpeed = ctx.species?.speed ?? 30;
  const speedSources: BreakdownItem[] = [
    { label: ctx.species?.name ?? 'Base Speed', value: baseSpeed },
  ];
  let walkSpeed = baseSpeed;

  for (const mod of modifiers) {
    if (mod.target.trim().toLowerCase() !== 'speed') continue;
    const val = resolveModifierValue(mod.value, proficiencyBonus);
    if (val === null) continue;
    if (mod.operation === 'add') {
      walkSpeed += val;
      speedSources.push({ label: mod.sourceLabel, value: val });
    } else if (mod.operation === 'set') {
      walkSpeed = val;
      speedSources.push({ label: `${mod.sourceLabel} (Set)`, value: val });
    } else if (mod.operation === 'min' && val > walkSpeed) {
      walkSpeed = val;
      speedSources.push({ label: `${mod.sourceLabel} (Min)`, value: val });
    }
  }

  // Monk Unarmored Movement (+10..+30 ft from Lv. 2 when not wearing armor or wielding a shield)
  if (monkClass && monkClass.level >= 2 && !equippedArmor && !equippedShield) {
    const unarmoredBonus = getMonkUnarmoredMovementBonus(monkClass.level);
    if (unarmoredBonus > 0) {
      walkSpeed += unarmoredBonus;
      speedSources.push({ label: 'Unarmored Movement', value: unarmoredBonus });
    }
  }

  // Barbarian Fast Movement (+10 ft from Lv. 5 when not wearing Heavy armor)
  if (
    barbarianClass &&
    barbarianClass.level >= 5 &&
    equippedArmor?.armor?.category !== 'heavy'
  ) {
    walkSpeed += 10;
    speedSources.push({ label: 'Fast Movement', value: 10 });
  }

  // 2024 Ranger Lv. 6+ Roving (+10 ft Speed while not wearing Heavy armor)
  if (
    edition === '2024' &&
    rangerClass &&
    rangerClass.level >= 6 &&
    equippedArmor?.armor?.category !== 'heavy'
  ) {
    walkSpeed += 10;
    speedSources.push({ label: 'Roving', value: 10 });
  }

  // Heavy Armor STR requirement penalty (-10 ft if STR < strRequirement; 2014 Dwarf is exempt)
  const isDwarf2014 =
    edition === '2014' && (ctx.species?.name.trim().toLowerCase().includes('dwarf') ?? false);
  if (
    equippedArmor?.armor?.category === 'heavy' &&
    equippedArmor.armor.strRequirement !== undefined &&
    abilities.str.score < equippedArmor.armor.strRequirement &&
    !isDwarf2014 &&
    !isEquippedArmorMithral
  ) {
    walkSpeed = Math.max(0, walkSpeed - 10);
    speedSources.push({
      label: `Heavy Armor STR ${equippedArmor.armor.strRequirement} Req.`,
      value: -10,
    });
  }

  if (activeToggles.has('haste')) {
    walkSpeed *= 2;
    speedSources.push({ label: 'Haste', value: '×2' });
  }

  if (edition === '2024') {
    if (exhaustionLevel > 0) {
      const reduction = 5 * exhaustionLevel;
      walkSpeed = Math.max(0, walkSpeed - reduction);
      speedSources.push({ label: `Exhaustion Lv. ${exhaustionLevel}`, value: -reduction });
    }
  } else {
    if (exhaustionLevel >= 5) {
      walkSpeed = 0;
      speedSources.push({ label: 'Exhaustion Lv. 5+ (2014)', value: 0 });
    } else if (exhaustionLevel >= 2) {
      walkSpeed = Math.floor(walkSpeed / 2);
      speedSources.push({ label: 'Exhaustion Lv. 2+ (2014)', value: '×0.5' });
    }
  }

  // Note: In 2024 (SRD 5.2.1 p. 189), Stunned does NOT reduce Speed to 0 (2014 SRD 5.1 does).
  const isStunnedImmobilized = edition === '2014' && conditionNames.has('stunned');
  if (
    conditionNames.has('grappled') ||
    conditionNames.has('restrained') ||
    conditionNames.has('paralyzed') ||
    isStunnedImmobilized ||
    conditionNames.has('unconscious') ||
    conditionNames.has('petrified')
  ) {
    walkSpeed = 0;
    speedSources.push({ label: 'Condition (Speed 0)', value: 0 });
  }

  const speedOverride = parseNumericOverride(character.state.customOverrides['speed']);
  if (speedOverride !== null) {
    walkSpeed = speedOverride;
    speedSources.push({ label: 'Override', value: speedOverride });
  }

  // -------------------------------------------------------------------------
  // 8. Spellcasting & Multiclass Spell Slots
  // -------------------------------------------------------------------------
  const castingEntries: {
    classId: string;
    className: string;
    level: number;
    progression: 'full' | 'half' | 'third' | 'pact';
    ability: AbilityKey;
  }[] = [];

  for (const cls of unlockedClasses) {
    const classDef = cls.classDef;
    if (!classDef) continue;

    let progression = classDef.casterProgression ?? 'none';
    let ability = classDef.spellcastingAbility;

    // Handle 1/3 caster subclasses (e.g., Arcane Trickster, Eldritch Knight)
    if (
      progression === 'none' &&
      cls.subclassDef &&
      cls.level >= classDef.subclassLevel &&
      (cls.subclassDef.name === 'Arcane Trickster' ||
        cls.subclassDef.name === 'Eldritch Knight' ||
        cls.features.some((f) => f.name.toLowerCase() === 'spellcasting' && f.level >= 3))
    ) {
      progression = 'third';
      ability = ability ?? 'int';
    }

    if (
      progression !== 'none' &&
      ability &&
      hasClassSpellcastingAtLevel(
        classDef,
        cls.subclassDef,
        cls.level,
        edition,
        cls.classId,
        cls.subclassId,
      )
    ) {
      castingEntries.push({
        classId: cls.classId,
        className: classDef.name,
        level: cls.level,
        progression,
        ability,
      });
    }
  }

  const nonPactCasters = castingEntries.filter((c) => c.progression !== 'pact');
  const pactCasters = castingEntries.filter((c) => c.progression === 'pact');

  let casterLevel = 0;
  if (nonPactCasters.length === 1) {
    const single = nonPactCasters[0]!;
    if (single.progression === 'full') {
      casterLevel = single.level;
    } else if (single.progression === 'half') {
      if (edition === '2024') {
        casterLevel = Math.ceil(single.level / 2);
      } else {
        casterLevel = single.level >= 2 ? Math.ceil(single.level / 2) : 0;
      }
    } else if (single.progression === 'third') {
      casterLevel = single.level >= 3 ? Math.ceil(single.level / 3) : 0;
    }
  } else if (nonPactCasters.length > 1) {
    for (const c of nonPactCasters) {
      if (c.progression === 'full') {
        casterLevel += c.level;
      } else if (c.progression === 'half') {
        casterLevel +=
          edition === '2024' ? Math.ceil(c.level / 2) : Math.floor(c.level / 2);
      } else if (c.progression === 'third') {
        casterLevel += Math.floor(c.level / 3);
      }
    }
  }

  const clampedCasterLevel = Math.min(20, Math.max(0, casterLevel));
  const slotRow = MULTICLASS_SLOT_TABLE[clampedCasterLevel] ?? [];
  const slots: ComputedSpellSlotLevel[] = [];

  for (let idx = 0; idx < slotRow.length; idx += 1) {
    const max = slotRow[idx] ?? 0;
    if (max <= 0) continue;
    const slotLevel = idx + 1;
    const used = character.state.usedSpellSlots[String(slotLevel)] ?? 0;
    slots.push({
      level: slotLevel,
      max,
      used,
      remaining: Math.max(0, max - used),
    });
  }

  let pactSlots: ComputedCharacterSheet['spellcasting']['pactSlots'] = null;
  if (pactCasters.length > 0) {
    const warlockLevel = pactCasters.reduce((sum, c) => sum + c.level, 0);
    const pactEntry = PACT_MAGIC_TABLE[Math.min(20, Math.max(0, warlockLevel))];
    if (pactEntry && pactEntry.count > 0) {
      const used = character.state.usedSpellSlots['pact'] ?? 0;
      pactSlots = {
        count: pactEntry.count,
        slotLevel: pactEntry.slotLevel,
        used,
        remaining: Math.max(0, pactEntry.count - used),
      };
    }
  }

  let spellSaveDcBonus = 0;
  let spellAttackBonusMod = 0;
  for (const mod of modifiers) {
    if (mod.operation !== 'add') continue;
    const targetLower = mod.target.trim().toLowerCase();
    const val = resolveModifierValue(mod.value, proficiencyBonus);
    if (val === null) continue;
    if (targetLower === 'spellsavedc' || targetLower === 'spell_save_dc') {
      spellSaveDcBonus += val;
    } else if (
      targetLower === 'spellattack' ||
      targetLower === 'spell_attack' ||
      targetLower === 'spellattackbonus'
    ) {
      spellAttackBonusMod += val;
    }
  }

  const spellDcOverride = parseNumericOverride(character.state.customOverrides['spellSaveDc']);
  const spellAtkOverride = parseNumericOverride(character.state.customOverrides['spellAttackBonus']);

  const spellcastingClasses: ComputedSpellcastingClass[] = castingEntries.map((entry) => {
    const mod = abilities[entry.ability].modifier;
    return {
      classId: entry.classId,
      className: entry.className,
      ability: entry.ability,
      spellSaveDc: spellDcOverride ?? 8 + proficiencyBonus + mod + spellSaveDcBonus,
      // 2024 Exhaustion penalty applies to all D20 Tests (including Spell Attacks), NEVER to Spell Save DC.
      spellAttackBonus:
        spellAtkOverride ?? proficiencyBonus + mod + spellAttackBonusMod + exhaustionPenalty,
    };
  });

  // -------------------------------------------------------------------------
  // 9. Attacks (Equipped Weapons + Unarmed Strike)
  // -------------------------------------------------------------------------
  const masteredWeapons = new Set<string>();
  for (const cls of unlockedClasses) {
    for (const feature of cls.features) {
      if (feature.choiceSpec?.kind === 'weaponMastery') {
        const sel = character.choices.selections[feature.choiceSpec.id] ?? [];
        for (const name of sel) {
          masteredWeapons.add(name.trim().toLowerCase());
        }
      }
    }
  }

  const hasGwmFeat = activeFeats.some(
    ({ feat }) => feat.name.toLowerCase() === 'great weapon master',
  );
  const hasSharpshooterFeat = activeFeats.some(
    ({ feat }) => feat.name.toLowerCase() === 'sharpshooter',
  );

  // Monk Martial Arts is active ONLY when Monk has no armor and no shield equipped.
  const martialArtsActive = Boolean(monkClass && !equippedArmor && !equippedShield);
  const martialArtsDie = martialArtsActive && monkClass
    ? getMartialArtsDie(monkClass.level, edition)
    : null;

  // Count total equipped weapon entries for Dueling single-weapon validation (shield does not count as a weapon).
  const equippedWeaponEntries = character.choices.inventory.filter((inv) => {
    if (!inv.equipped || inv.quantity <= 0 || !inv.itemId) return false;
    const item = ctx.items[inv.itemId];
    return Boolean(item && item.type === 'weapon' && item.weapon);
  });
  const equippedWeaponCount = equippedWeaponEntries.length;

  const sneakAttackEligible =
    activeToggles.has('sneak_attack') && (!isStrict || rogueClass !== undefined);
  const sneakAttackDice =
    rogueClass && rogueClass.level >= 1 ? Math.ceil(rogueClass.level / 2) : isStrict ? 0 : 1;

  const attacks: ComputedAttack[] = [];
  for (const inv of character.choices.inventory) {
    if (!inv.equipped || inv.quantity <= 0 || !inv.itemId) continue;
    const item = ctx.items[inv.itemId];
    if (!item || item.type !== 'weapon' || !item.weapon) continue;

    const w = item.weapon;
    const propsLower = w.properties.map((p) => p.toLowerCase());
    const isRanged = w.rangeType === 'ranged';
    const isFinesse = propsLower.includes('finesse');
    const isThrown = propsLower.includes('thrown');
    const isReach = propsLower.includes('reach');
    const isVersatile = propsLower.includes('versatile') && Boolean(w.versatileDamage);
    const isTwoHandedProp = propsLower.includes('two-handed');
    const isHeavy = propsLower.includes('heavy');
    const eligibleMonkWeapon = martialArtsActive && isMonkWeapon(item, edition);
    const magicBonus = inv.magicBonus ?? item.magicBonus ?? 0;
    const isMagicWeapon = magicBonus > 0 || item.rarity !== 'none';
    const battleReadyIntEligible = hasBattleReady && isMagicWeapon;

    // Finesse allows choosing STR or DEX; Battle Ready allows choosing INT on magic weapons.
    const allowedAbilitiesSet = new Set<AbilityKey>();
    if (isFinesse || (!isRanged && eligibleMonkWeapon)) {
      allowedAbilitiesSet.add('str');
      allowedAbilitiesSet.add('dex');
    } else {
      allowedAbilitiesSet.add(isRanged ? 'dex' : 'str');
    }
    if (battleReadyIntEligible) {
      allowedAbilitiesSet.add('int');
    }
    const allowedAbilities = Array.from(allowedAbilitiesSet);
    const canChooseAbility = allowedAbilities.length > 1;

    const abilityOverride = character.state.weaponAbilityOverrides?.[inv.id];
    let ability: AbilityKey;
    if (abilityOverride && allowedAbilitiesSet.has(abilityOverride)) {
      ability = abilityOverride;
    } else {
      let bestAb = allowedAbilities[0] ?? (isRanged ? 'dex' : 'str');
      let bestMod = abilities[bestAb].modifier;
      for (const candidateAb of allowedAbilities.slice(1)) {
        if (abilities[candidateAb].modifier > bestMod) {
          bestAb = candidateAb;
          bestMod = abilities[candidateAb].modifier;
        }
      }
      ability = bestAb;
    }

    const abilityMod = abilities[ability].modifier;
    const proficient = isProficientWithWeapon(item, effectiveProfs.weapons);

    let attackBonus = abilityMod + (proficient ? proficiencyBonus : 0) + magicBonus;
    let damageBonus = abilityMod + magicBonus;

    const isSmallSpecies =
      ctx.species?.size.length === 1 && ctx.species.size[0] === 'S';
    const heavyDisadvantage =
      isHeavy &&
      (edition === '2014'
        ? isSmallSpecies
        : isRanged
          ? abilities.dex.score < 13
          : abilities.str.score < 13);
    const nonProfArmorAttackDisadv =
      wearingNonProficientArmor && (ability === 'str' || ability === 'dex');
    const attackDisadvantage = heavyDisadvantage || nonProfArmorAttackDisadv;

    if (isRanged && fightingStyles.has('archery')) {
      attackBonus += 2;
    }

    const usingTwoHanded = isVersatile && activeToggles.has('two_handed') && !equippedShield;
    let baseDice = usingTwoHanded && w.versatileDamage ? w.versatileDamage : w.damage;
    if (
      eligibleMonkWeapon &&
      martialArtsDie &&
      getDieMaxFaces(martialArtsDie) > getDieMaxFaces(baseDice)
    ) {
      baseDice = martialArtsDie;
    }

    // Dueling: +2 damage when wielding a single melee weapon in one hand and no other weapons (shield is allowed).
    if (
      !isRanged &&
      !isTwoHandedProp &&
      !usingTwoHanded &&
      fightingStyles.has('dueling') &&
      (!isStrict || equippedWeaponCount === 1)
    ) {
      damageBonus += 2;
    }

    // Barbarian Rage damage: melee STR weapons (2014 & 2024) + thrown STR weapons (2024 SRD 5.2.1).
    if (
      ability === 'str' &&
      rageActive &&
      (!isRanged || (edition === '2024' && isThrown))
    ) {
      const barbLevel = barbarianClass?.level ?? totalLevel;
      damageBonus += getRageDamageBonus(Math.max(1, barbLevel));
    }

    if (activeToggles.has('sharpshooter_gwm')) {
      if (edition === '2014') {
        const eligible2014 = isStrict
          ? (isRanged && hasSharpshooterFeat) || (!isRanged && isHeavy && hasGwmFeat)
          : (isRanged && hasSharpshooterFeat) ||
            (!isRanged && isHeavy && hasGwmFeat) ||
            (!hasSharpshooterFeat && !hasGwmFeat && (isRanged || isHeavy));
        if (eligible2014) {
          attackBonus -= 5;
          damageBonus += 10;
        }
      } else if (!isRanged && isHeavy && hasGwmFeat) {
        damageBonus += proficiencyBonus;
      }
    } else if (edition === '2024' && !isRanged && isHeavy && hasGwmFeat) {
      damageBonus += proficiencyBonus;
    }

    if (exhaustionPenalty !== 0) {
      attackBonus += exhaustionPenalty;
    }

    // Weapon Mastery (2024): ONLY granted for explicitly selected, proficient weapons (no empty-selection fallback!).
    let mastery: string | undefined;
    if (edition === '2024' && w.mastery && proficient && masteredWeapons.size > 0) {
      const normalizedWeaponName = item.name.replace(/^\+\d+\s+/, '').trim().toLowerCase();
      if (masteredWeapons.has(normalizedWeaponName)) {
        mastery = w.mastery;
      }
    }

    let damageFormula = formatDamageFormula(baseDice, damageBonus);
    if (sneakAttackEligible && sneakAttackDice > 0 && (isRanged || isFinesse)) {
      damageFormula = `${damageFormula} + ${sneakAttackDice}d6`;
    }

    attacks.push({
      id: inv.id,
      name: inv.name || item.name,
      itemId: item.id,
      ability,
      ...(canChooseAbility ? { canChooseAbility: true, allowedAbilities } : {}),
      proficient,
      attackBonus,
      ...(championCritThreshold < 20 ? { critThreshold: championCritThreshold } : {}),
      ...(attackDisadvantage ? { attackDisadvantage: true } : {}),
      damageFormula,
      damageType: w.damageType,
      range: w.range ?? (isRanged ? '80/320' : isReach ? '10 ft.' : '5 ft.'),
      properties: w.properties,
      mastery,
      isRanged,
    });
  }

  // Always include Unarmed Strike
  const unarmedOverride = character.state.weaponAbilityOverrides?.['unarmed_strike'];
  const unarmedAbility: AbilityKey = martialArtsActive
    ? unarmedOverride === 'str' || unarmedOverride === 'dex'
      ? unarmedOverride
      : abilities.dex.modifier > abilities.str.modifier
        ? 'dex'
        : 'str'
    : 'str';
  const unarmedMod = abilities[unarmedAbility].modifier;
  let unarmedAttackBonus = unarmedMod + proficiencyBonus + exhaustionPenalty;
  // RAW: standard Unarmed Strike base damage is 1 + STR mod (minimum 0, NOT forced to 1; STR 8 -> 0).
  const unarmedDamage = Math.max(0, 1 + unarmedMod);
  let unarmedDamageFormula = String(unarmedDamage);

  if (martialArtsActive && martialArtsDie) {
    let bonus = unarmedMod;
    if (unarmedAbility === 'str' && rageActive) {
      const barbLevel = barbarianClass?.level ?? totalLevel;
      bonus += getRageDamageBonus(Math.max(1, barbLevel));
    }
    unarmedDamageFormula = formatDamageFormula(martialArtsDie, bonus);
  } else if (unarmedAbility === 'str' && rageActive) {
    const barbLevel = barbarianClass?.level ?? totalLevel;
    unarmedDamageFormula = String(
      Math.max(0, 1 + unarmedMod + getRageDamageBonus(Math.max(1, barbLevel))),
    );
  }

  if (Object.is(unarmedAttackBonus, -0)) unarmedAttackBonus = 0;

  attacks.push({
    id: 'unarmed_strike',
    name: 'Unarmed Strike',
    itemId: null,
    ability: unarmedAbility,
    ...(martialArtsActive ? { canChooseAbility: true } : {}),
    proficient: true,
    attackBonus: unarmedAttackBonus,
    ...(championCritThreshold < 20 ? { critThreshold: championCritThreshold } : {}),
    ...(wearingNonProficientArmor ? { attackDisadvantage: true } : {}),
    damageFormula: unarmedDamageFormula,
    damageType: 'bludgeoning',
    range: '5 ft.',
    properties: [],
    isRanged: false,
  });

  // -------------------------------------------------------------------------
  // 10. Resistances, Immunities & Encumbrance
  // -------------------------------------------------------------------------
  const resistanceMap = new Map<string, string>();
  const addResistance = (label: string, preferLabel = false): void => {
    const trimmed = label.trim();
    const key = trimmed.toLowerCase();
    if (!key) return;
    if (preferLabel || !resistanceMap.has(key)) {
      resistanceMap.set(key, trimmed);
    }
  };
  const immunitySet = new Set<string>();

  for (const mod of modifiers) {
    if (mod.operation === 'resistance') {
      const val = typeof mod.value === 'string' ? mod.value : mod.target;
      if (val) addResistance(val.toLowerCase());
    } else if (mod.operation === 'immunity') {
      const val = typeof mod.value === 'string' ? mod.value : mod.target;
      if (val) immunitySet.add(val.toLowerCase());
    }
  }

  if (rageActive) {
    addResistance('bludgeoning');
    addResistance('piercing');
    addResistance('slashing');
  }

  if (ctx.species?.traits) {
    for (const trait of ctx.species.traits) {
      const tName = trait.name.toLowerCase();
      if (/stout resilience|dwarven resilience/i.test(trait.name)) {
        addResistance('Poison', true);
      }
      if (tName.includes('hellish resistance')) addResistance('fire');
      if (/fey ancestry/i.test(trait.name)) {
        immunitySet.add('magical sleep');
      }
    }
  }

  if (paladinClass && paladinClass.level >= 10 && !isIncapacitatedOrDown) {
    immunitySet.add('frightened');
  }
  if (edition === '2014' && monkClass && monkClass.level >= 10) {
    immunitySet.add('poison');
    immunitySet.add('disease');
  }

  let extradimensionalCapacity = 0;
  let equippedWeight = 0;
  let unequippedWeight = 0;
  for (const inv of character.choices.inventory) {
    if (inv.quantity <= 0) continue;
    const compItem = inv.itemId ? ctx.items[inv.itemId] : undefined;
    const itemNameLower = (compItem?.name ?? inv.name).toLowerCase();
    if (itemNameLower.includes('bag of holding')) {
      extradimensionalCapacity += 500 * inv.quantity;
    } else if (itemNameLower.includes('handy haversack')) {
      extradimensionalCapacity += 120 * inv.quantity;
    } else if (itemNameLower.includes('portable hole')) {
      extradimensionalCapacity += 1000 * inv.quantity;
    }
    const itemWeight = inv.customWeight ?? compItem?.weight ?? 0;
    const lineWeight = itemWeight * inv.quantity;
    if (inv.equipped) {
      equippedWeight += lineWeight;
    } else {
      unequippedWeight += lineWeight;
    }
  }
  for (const customItem of character.custom.items) {
    if (customItem.quantity <= 0) continue;
    const itemNameLower = customItem.name.toLowerCase();
    if (itemNameLower.includes('bag of holding')) {
      extradimensionalCapacity += 500 * customItem.quantity;
    } else if (itemNameLower.includes('handy haversack')) {
      extradimensionalCapacity += 120 * customItem.quantity;
    } else if (itemNameLower.includes('portable hole')) {
      extradimensionalCapacity += 1000 * customItem.quantity;
    }
    const lineWeight = customItem.weight * customItem.quantity;
    if (customItem.equipped) {
      equippedWeight += lineWeight;
    } else {
      unequippedWeight += lineWeight;
    }
  }
  // RAW (SRD 5.1 & 5.2.1): 50 coins of any denomination weigh 1 pound
  const totalCoins =
    (character.state.currency.cp ?? 0) +
    (character.state.currency.sp ?? 0) +
    (character.state.currency.ep ?? 0) +
    (character.state.currency.gp ?? 0) +
    (character.state.currency.pp ?? 0);
  const ignoreCoinWeight = character.rulesConfig.ignoreCoinWeight === true;
  const ignoreEncumbrance = character.rulesConfig.ignoreEncumbrance === true;
  const coinWeight = !ignoreCoinWeight && totalCoins > 0 ? totalCoins / 50 : 0;
  const storableWeight = unequippedWeight + coinWeight;
  const totalWeight =
    extradimensionalCapacity > 0
      ? equippedWeight + Math.max(0, storableWeight - extradimensionalCapacity)
      : equippedWeight + storableWeight;

  let maxAttunement = 3;
  for (const cls of unlockedClasses) {
    const classNameLower = (cls.classDef?.name ?? '').trim().toLowerCase();
    const classIdLower = cls.classId.trim().toLowerCase();
    const isArtificer =
      classNameLower === 'artificer' ||
      classIdLower === 'artificer' ||
      classIdLower.startsWith('artificer_');
    if (isArtificer) {
      if (cls.level >= 18) {
        maxAttunement = Math.max(maxAttunement, 6);
      } else if (cls.level >= 14) {
        maxAttunement = Math.max(maxAttunement, 5);
      } else if (cls.level >= 10) {
        maxAttunement = Math.max(maxAttunement, 4);
      }
    }
    for (const feature of cls.features) {
      const fName = feature.name.trim().toLowerCase();
      if (fName === 'magic item master') {
        maxAttunement = Math.max(maxAttunement, 6);
      } else if (fName === 'magic item savant') {
        maxAttunement = Math.max(maxAttunement, 5);
      } else if (fName === 'magic item adept') {
        maxAttunement = Math.max(maxAttunement, 4);
      }
    }
  }
  for (const customFeat of character.custom.features) {
    const fName = customFeat.name.trim().toLowerCase();
    if (fName === 'magic item master') {
      maxAttunement = Math.max(maxAttunement, 6);
    } else if (fName === 'magic item savant') {
      maxAttunement = Math.max(maxAttunement, 5);
    } else if (fName === 'magic item adept') {
      maxAttunement = Math.max(maxAttunement, 4);
    }
  }
  const attunedUsed =
    character.choices.inventory.filter((entry) => entry.attuned === true).length +
    character.custom.items.filter((ci) => ci.attuned === true).length;

  // -------------------------------------------------------------------------
  // 11. Class & Subclass Resources
  // -------------------------------------------------------------------------
  const resources: ComputedResource[] = [];
  const seenResourceIds = new Set<string>();
  const pushResource = (
    id: string,
    name: string,
    max: number,
    recharge: 'short' | 'long',
    sourceLabel: string,
    die?: string,
    shortRestRecover?: number,
    unlimited?: boolean,
  ): void => {
    if (seenResourceIds.has(id) || (!unlimited && max <= 0)) return;
    seenResourceIds.add(id);
    if (unlimited) {
      resources.push({
        id,
        name,
        max: Number.POSITIVE_INFINITY,
        used: 0,
        remaining: Number.POSITIVE_INFINITY,
        recharge,
        unlimited: true,
        ...(die !== undefined ? { die } : {}),
        sourceLabel,
      });
      return;
    }
    const rawUsed = character.state.resourceUses?.[id] ?? 0;
    const used = Math.min(max, Math.max(0, Math.floor(rawUsed)));
    const remaining = Math.max(0, max - used);
    resources.push({
      id,
      name,
      max,
      used,
      remaining,
      recharge,
      ...(shortRestRecover !== undefined ? { shortRestRecover } : {}),
      ...(die !== undefined ? { die } : {}),
      sourceLabel,
    });
  };

  for (const cls of unlockedClasses) {
    const classNameLower = cls.classDef?.name.trim().toLowerCase() ?? '';
    const subNameLower = cls.subclassDef?.name.trim().toLowerCase() ?? '';
    const subIdLower = cls.subclassId?.trim().toLowerCase() ?? '';

    if (classNameLower === 'bard' || cls.classId.startsWith('bard_')) {
      const die =
        cls.level >= 15 ? 'd12' : cls.level >= 10 ? 'd10' : cls.level >= 5 ? 'd8' : 'd6';
      const recharge = cls.level >= 5 ? 'short' : 'long';
      const max = Math.max(1, abilities.cha.modifier);
      pushResource(
        'bardic_inspiration',
        'Bardic Inspiration',
        max,
        recharge,
        cls.level >= 5 ? 'Bard (Font of Inspiration)' : 'Bard',
        die,
      );

      if (
        (subNameLower.includes('eloquence') || subIdLower.includes('eloquence')) &&
        cls.level >= 6
      ) {
        pushResource(
          'universal_speech',
          'Universal Speech',
          1,
          'long',
          cls.subclassDef?.name ?? 'Bard Subclass',
        );
      }
    }

    if (classNameLower === 'fighter' || cls.classId.startsWith('fighter_')) {
      const swMax =
        edition === '2024'
          ? cls.level >= 10
            ? 4
            : cls.level >= 4
              ? 3
              : 2
          : 1;
      pushResource(
        'second_wind',
        'Second Wind',
        swMax,
        'short',
        'Fighter',
        undefined,
        edition === '2024' ? 1 : undefined,
      );

      if (cls.level >= 2) {
        pushResource(
          'action_surge',
          'Action Surge',
          cls.level >= 17 ? 2 : 1,
          'short',
          'Fighter',
        );
      }
    }

    if ((classNameLower === 'cleric' || cls.classId.startsWith('cleric_')) && cls.level >= 2) {
      const cdMax =
        edition === '2024'
          ? cls.level >= 18
            ? 4
            : cls.level >= 6
              ? 3
              : 2
          : cls.level >= 18
            ? 3
            : cls.level >= 6
              ? 2
              : 1;
      pushResource(
        'channel_divinity',
        'Channel Divinity',
        cdMax,
        'short',
        'Cleric',
        undefined,
        edition === '2024' ? 1 : undefined,
      );
    }

    if (classNameLower === 'barbarian' || cls.classId.startsWith('barbarian_')) {
      const unlimitedRage2014 = edition === '2014' && cls.level >= 20;
      const rageMax =
        cls.level >= 17
          ? 6
          : cls.level >= 12
            ? 5
            : cls.level >= 6
              ? 4
              : cls.level >= 3
                ? 3
                : 2;
      pushResource(
        'rage',
        'Rage',
        rageMax,
        edition === '2024' ? 'short' : 'long',
        'Barbarian',
        undefined,
        edition === '2024' ? 1 : undefined,
        unlimitedRage2014,
      );
    }

    if ((classNameLower === 'monk' || cls.classId.startsWith('monk_')) && cls.level >= 2) {
      pushResource(
        'focus_points',
        edition === '2024' ? 'Focus Points' : 'Ki Points',
        cls.level,
        'short',
        'Monk',
      );
    }

    if ((classNameLower === 'sorcerer' || cls.classId.startsWith('sorcerer_')) && cls.level >= 2) {
      pushResource('sorcery_points', 'Sorcery Points', cls.level, 'long', 'Sorcerer');
    }

    if ((classNameLower === 'druid' || cls.classId.startsWith('druid_')) && cls.level >= 2) {
      const unlimitedWildShape2014 = edition === '2014' && cls.level >= 20;
      const wsMax =
        edition === '2024'
          ? cls.level >= 17
            ? 4
            : cls.level >= 6
              ? 3
              : 2
          : 2;
      pushResource(
        'wild_shape',
        'Wild Shape',
        wsMax,
        'short',
        'Druid',
        undefined,
        edition === '2024' ? 1 : undefined,
        unlimitedWildShape2014,
      );
    }

    if (classNameLower === 'paladin' || cls.classId.startsWith('paladin_')) {
      pushResource('lay_on_hands', 'Lay on Hands Pool', cls.level * 5, 'long', 'Paladin');
      if (cls.level >= 3) {
        const cdMax = edition === '2024' ? (cls.level >= 11 ? 3 : 2) : 1;
        pushResource(
          'paladin_channel_divinity',
          'Channel Divinity',
          cdMax,
          'short',
          'Paladin',
          undefined,
          edition === '2024' ? 1 : undefined,
        );
      }
    }

    if (classNameLower === 'wizard' || cls.classId.startsWith('wizard_')) {
      pushResource('arcane_recovery', 'Arcane Recovery', 1, 'long', 'Wizard');

      if (
        (subNameLower.includes('war magic') || subIdLower.includes('war-magic')) &&
        cls.level >= 6
      ) {
        pushResource(
          'power_surge',
          'Power Surge',
          Math.max(1, abilities.int.modifier),
          'long',
          cls.subclassDef?.name ?? 'Wizard Subclass',
        );
      }
    }

    if (classNameLower === 'artificer' || cls.classId.startsWith('artificer_')) {
      if (cls.level >= 7) {
        pushResource(
          'flash_of_genius',
          'Flash of Genius',
          Math.max(1, abilities.int.modifier),
          'long',
          'Artificer',
        );
      }
      if (
        (subNameLower.includes('battle smith') || subIdLower.includes('battle-smith')) &&
        cls.level >= 9
      ) {
        pushResource(
          'arcane_jolt',
          'Arcane Jolt',
          Math.max(1, abilities.int.modifier),
          'long',
          cls.subclassDef?.name ?? 'Battle Smith',
        );
      }
      if (cls.level >= 11) {
        pushResource(
          'spell_storing_item',
          'Spell-Storing Item',
          Math.max(2, abilities.int.modifier * 2),
          'long',
          'Artificer',
        );
      }
    }
  }

  // -------------------------------------------------------------------------
  // 12. Proficiencies & Languages
  // -------------------------------------------------------------------------
  const armorProfs: string[] = [];
  const armorSeen = new Set<string>();
  const weaponProfs: string[] = [];
  const weaponSeen = new Set<string>();
  const toolProfs: string[] = [];
  const toolSeen = new Set<string>();
  const languagesList: string[] = [];
  const langSeen = new Set<string>();

  const pushProfUnique = (
    target: string[],
    seen: Set<string>,
    values: string[] | undefined,
  ): void => {
    if (!values) return;
    for (const raw of values) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      target.push(trimmed);
    }
  };

  pushProfUnique(armorProfs, armorSeen, effectiveProfs.armor);
  pushProfUnique(weaponProfs, weaponSeen, effectiveProfs.weapons);

  const explicitTools = character.choices.toolProficiencies ?? [];
  pushProfUnique(toolProfs, toolSeen, explicitTools);
  pushProfUnique(toolProfs, toolSeen, ctx.background?.toolProficiencies);
  pushProfUnique(toolProfs, toolSeen, effectiveProfs.tools);
  const hasConcreteArtisanTool = toolProfs.some(
    (t) => !t.toLowerCase().includes('of your choice') && !t.toLowerCase().includes("thieves' tools"),
  );
  for (let idx = 0; idx < unlockedClasses.length; idx += 1) {
    const cls = unlockedClasses[idx]!;
    if (idx === 0) {
      const classTools = cls.classDef?.toolProficiencies.filter((t) => {
        if (explicitTools.length === 0 && !hasConcreteArtisanTool) return true;
        return !t.toLowerCase().includes('of your choice');
      });
      pushProfUnique(toolProfs, toolSeen, classTools);
    }
    for (const feature of cls.features) {
      if (feature.choiceSpec?.kind === 'tool') {
        pushProfUnique(toolProfs, toolSeen, character.choices.selections[feature.choiceSpec.id]);
      }
    }
  }

  // Tool Checks (with Artificer Lv 6 Tool Expertise & explicit tool expertise)
  const explicitToolExpertiseSet = new Set<string>(
    (character.choices.selections['tool:expertise'] ?? []).map((t) => t.trim().toLowerCase()),
  );
  for (const mod of modifiers) {
    if (mod.operation === 'expertise' && mod.target.trim().toLowerCase().startsWith('tool.')) {
      explicitToolExpertiseSet.add(mod.target.trim().toLowerCase().slice('tool.'.length));
    }
  }
  const inferToolAbility = (toolNameLower: string): AbilityKey => {
    if (
      toolNameLower.includes('thieves') ||
      toolNameLower.includes('tinker') ||
      toolNameLower.includes('forgery') ||
      toolNameLower.includes('cobbler') ||
      toolNameLower.includes('jeweler') ||
      toolNameLower.includes('weaver') ||
      toolNameLower.includes('woodcarver')
    ) {
      return 'dex';
    }
    if (
      toolNameLower.includes('smith') ||
      toolNameLower.includes('carpenter') ||
      toolNameLower.includes('mason')
    ) {
      return 'str';
    }
    if (
      toolNameLower.includes('herbalism') ||
      toolNameLower.includes('cartographer') ||
      toolNameLower.includes('navigator') ||
      toolNameLower.includes('cook') ||
      toolNameLower.includes('painter') ||
      toolNameLower.includes('potter')
    ) {
      return 'wis';
    }
    if (
      toolNameLower.includes('disguise') ||
      toolNameLower.includes('musical') ||
      toolNameLower.includes('lute') ||
      toolNameLower.includes('flute') ||
      toolNameLower.includes('lyre') ||
      toolNameLower.includes('drum') ||
      toolNameLower.includes('horn') ||
      toolNameLower.includes('viol')
    ) {
      return 'cha';
    }
    return 'int';
  };
  const formatToolDisplayName = (raw: string): string =>
    raw
      .trim()
      .replace(/(^|\s)([a-z])/g, (m) => m.toUpperCase());

  // Suppress generic background "(Choice)" tool placeholders once the character has a concrete tool in that category
  const hasResolvedArtisanTool = toolProfs.some((t) =>
    /(supplies|tools|utensils)/i.test(t) &&
    !/artisan'?s tools|thieves'? tools|\(choice\)|of your choice/i.test(t),
  );
  const hasResolvedGamingSet = toolProfs.some((t) =>
    /(dice|dragonchess|playing card|three-dragon ante|cards)/i.test(t) &&
    !/\(choice\)|of your choice/i.test(t),
  );
  const hasResolvedInstrument = toolProfs.some((t) =>
    /(bagpipes|drum|dulcimer|flute|lute|lyre|horn|pan flute|shawm|viol)/i.test(t) &&
    !/\(choice\)|of your choice/i.test(t),
  );
  for (let i = toolProfs.length - 1; i >= 0; i -= 1) {
    const lower = toolProfs[i]!.trim().toLowerCase();
    if (
      (hasResolvedArtisanTool && /artisan'?s tools\s*\(choice\)/i.test(lower)) ||
      (hasResolvedGamingSet && /gaming set\s*\(choice\)/i.test(lower)) ||
      (hasResolvedInstrument && /musical instrument\s*\(choice\)/i.test(lower))
    ) {
      toolProfs.splice(i, 1);
    }
  }

  const toolChecks: ComputedToolCheck[] = [];
  for (const rawTool of toolProfs) {
    const lower = rawTool.trim().toLowerCase();
    if (!lower || lower.includes('of your choice') || lower.includes('(choice)')) continue;
    const ability = inferToolAbility(lower);
    const abMod = abilities[ability].modifier;
    const isExpert = hasToolExpertise || explicitToolExpertiseSet.has(lower);
    const profAdd = isExpert ? proficiencyBonus * 2 : proficiencyBonus;
    const sources: BreakdownItem[] = [
      { label: ABILITY_LABELS[ability], value: abMod },
      {
        label: isExpert ? 'Tool Expertise (2×PB)' : 'Proficiency',
        value: profAdd,
      },
    ];
    let bonus = abMod + profAdd;
    for (const mod of modifiers) {
      const targetLower = mod.target.trim().toLowerCase();
      if (mod.operation === 'add' && (targetLower === `tool.${lower}` || targetLower === 'tool.all')) {
        const val = resolveModifierValue(mod.value, proficiencyBonus);
        if (val !== null && val !== 0) {
          bonus += val;
          sources.push({ label: mod.sourceLabel, value: val });
        }
      }
    }
    for (const cm of checkAllModifiers) {
      bonus += cm.value;
      sources.push({ label: cm.label, value: cm.value });
    }
    if (exhaustionPenalty !== 0) {
      bonus += exhaustionPenalty;
      sources.push({ label: `Exhaustion Lv. ${exhaustionLevel}`, value: exhaustionPenalty });
    }
    toolChecks.push({
      name: formatToolDisplayName(rawTool),
      ability,
      bonus,
      proficiencyLevel: isExpert ? 'expertise' : 'proficient',
      sources,
    });
  }

  const explicitLanguages = character.choices.languages ?? [];
  pushProfUnique(languagesList, langSeen, explicitLanguages);
  const speciesLanguages = ctx.species?.languages.filter((lang) => {
    if (explicitLanguages.length === 0) return true;
    const lower = lang.toLowerCase();
    return !lower.includes('extra language') && !lower.includes('of your choice');
  });
  pushProfUnique(languagesList, langSeen, speciesLanguages);
  for (const cls of unlockedClasses) {
    for (const feature of cls.features) {
      if (feature.choiceSpec?.kind === 'language') {
        pushProfUnique(
          languagesList,
          langSeen,
          character.choices.selections[feature.choiceSpec.id],
        );
      }
    }
  }

  const hasPowerfulBuild = Boolean(
    ctx.species?.traits.some((t) => /powerful build/i.test(t.name)),
  );
  const carryCapacity = abilities.str.score * (hasPowerfulBuild ? 30 : 15);
  if (!ignoreEncumbrance && speedOverride === null && totalWeight > carryCapacity && walkSpeed > 5) {
    walkSpeed = 5;
    speedSources.push({ label: 'Over Carry Capacity', value: 5 });
  }

  const hasResourceful =
    edition === '2024' &&
    Boolean(
      ctx.species?.traits.some((t) => /resourceful/i.test(t.name)) ||
        ctx.species?.name.trim().toLowerCase() === 'human',
    );

  return {
    edition,
    rulesMode,
    isDraft,
    lifeStatus,
    ...(hasResourceful ? { hasResourceful: true } : {}),
    totalLevel,
    proficiencyBonus,
    abilities,
    saves,
    skills,
    toolChecks,
    ...(hasToolExpertise ? { hasToolExpertise: true } : {}),
    passivePerception: skills.perception.passive,
    passiveInvestigation: skills.investigation.passive,
    passiveInsight: skills.insight.passive,
    armorClass: {
      value: acValue,
      stealthDisadvantage,
      ...(wearingNonProficientArmor ? { wearingNonProficientArmor: true } : {}),
      sources: acSources,
    },
    maxHp: {
      value: maxHpValue,
      sources: hpSources,
    },
    hitDice,
    initiative: {
      bonus: initBonus,
      advantage: initAdvantage,
      ...(initDisadvantage ? { disadvantage: true } : {}),
      sources: initSources,
    },
    speed: {
      walk: walkSpeed,
      sources: speedSources,
    },
    attacks,
    spellcasting: {
      casterLevel: clampedCasterLevel,
      slots,
      pactSlots,
      classes: spellcastingClasses,
      primarySaveDc: spellcastingClasses[0]?.spellSaveDc ?? null,
      primaryAttackBonus: spellcastingClasses[0]?.spellAttackBonus ?? null,
    },
    resistances: Array.from(resistanceMap.values()),
    immunities: Array.from(immunitySet),
    resources,
    proficiencies: {
      armor: armorProfs,
      weapons: weaponProfs,
      tools: toolProfs,
      languages: languagesList,
    },
    activeConditions: [...character.state.activeConditions],
    exhaustionLevel,
    exhaustionPenalty,
    encumbrance: {
      totalWeight: Math.round(totalWeight * 100) / 100,
      carryCapacity,
      ...(ignoreEncumbrance ? { ignored: true } : {}),
    },
    attunement: {
      used: attunedUsed,
      max: maxAttunement,
    },
  };
}
