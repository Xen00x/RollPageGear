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
  type SkillKey,
  type StatModifier,
} from '@/db/schemas';
import type { CompendiumContext } from '@/engine/compendiumContext';
import {
  ABILITY_LABELS,
  MULTICLASS_SLOT_TABLE,
  PACT_MAGIC_TABLE,
  SKILL_ABILITY_MAP,
} from '@/engine/constants';

export interface BreakdownItem {
  label: string;
  value: number | string;
}

export interface ComputedAbility {
  key: AbilityKey;
  score: number;
  modifier: number;
  base: number;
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
  sourceLabel: string;
}

export interface ComputedAttack {
  id: string;
  name: string;
  itemId: string | null;
  ability: AbilityKey;
  proficient: boolean;
  attackBonus: number;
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
  totalLevel: number;
  proficiencyBonus: number;
  abilities: Record<AbilityKey, ComputedAbility>;
  saves: Record<AbilityKey, ComputedSave>;
  skills: Record<SkillKey, ComputedSkill>;
  passivePerception: number;
  passiveInvestigation: number;
  passiveInsight: number;
  armorClass: {
    value: number;
    stealthDisadvantage: boolean;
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
  };
  attunement: {
    used: number;
    max: number;
  };
}

interface ActiveFeatEntry {
  feat: CompendiumFeat;
  sourceLabel: string;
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

function isAbilityKey(value: string): value is AbilityKey {
  return ABILITY_KEY_SET.has(value);
}

function isSkillKey(value: string): value is SkillKey {
  return SKILL_KEY_SET.has(value);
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

function collectActiveFeats(
  character: CharacterRecord,
  ctx: CompendiumContext,
  unlockedClasses: UnlockedClassInfo[],
): ActiveFeatEntry[] {
  const entries: ActiveFeatEntry[] = [];
  const seenNonRepeatable = new Set<string>();

  const pushFeat = (featId: string, sourceLabel: string): void => {
    const feat = ctx.feats[featId];
    if (!feat) return;
    if (!feat.repeatable && seenNonRepeatable.has(feat.id)) return;
    if (!feat.repeatable) seenNonRepeatable.add(feat.id);
    entries.push({ feat, sourceLabel });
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
    const asiLevels = cls.classDef?.asiLevels ?? [];
    for (const asiLvl of asiLevels) {
      if (asiLvl > cls.level) continue;
      const sel = character.choices.selections[`asi:${cls.classId}:${asiLvl}`];
      if (!sel) continue;
      for (const token of sel) {
        if (token.startsWith('feat:')) {
          pushFeat(token.slice(5), `${cls.classDef?.name ?? cls.classId} (Lv. ${asiLvl})`);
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
    if (!item?.modifiers) continue;
    if (item.attunement && !inv.attuned) continue;
    modifiers.push(...item.modifiers);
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
        const sel = character.choices.selections[feature.choiceSpec.id];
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

function isProficientWithWeapon(
  item: CompendiumItem,
  unlockedClasses: UnlockedClassInfo[],
): boolean {
  const weapon = item.weapon;
  if (!weapon) return false;
  const propsLower = weapon.properties.map((p) => p.toLowerCase());
  const itemNameLower = item.name.replace(/^\+\d+\s+/, '').trim().toLowerCase();

  for (const cls of unlockedClasses) {
    const profs = cls.classDef?.weaponProficiencies ?? [];
    for (const rawProf of profs) {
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
        if (prof === 'martial' || prof === 'martial weapons') {
          return true;
        }
      }
      const singularProf = prof.endsWith('s') ? prof.slice(0, -1) : prof;
      if (
        prof === itemNameLower ||
        singularProf === itemNameLower ||
        itemNameLower.includes(singularProf)
      ) {
        return true;
      }
    }
    // 2024 Cleric Divine Order: Protector grants Martial weapons
    if (
      weapon.category === 'martial' &&
      cls.features.some((f) => f.name === 'Divine Order') &&
      cls.classDef?.name === 'Cleric'
    ) {
      // Check if Protector was chosen if any selection exists
      // (Only grant if explicitly selected, or skip automatic assumption)
    }
  }

  return false;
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
  const unlockedClasses = getUnlockedClasses(character, ctx);
  const totalLevel = unlockedClasses.reduce((sum, cls) => sum + cls.level, 0);
  const proficiencyBonus = Math.ceil(Math.max(1, totalLevel) / 4) + 1;

  const activeToggles = new Set(character.state.activeToggles);
  const conditionNames = normalizeConditionNames(character.state.activeConditions);
  const exhaustionLevel = parseExhaustionLevel(character.state.activeConditions);
  const exhaustionPenalty = edition === '2024' && exhaustionLevel > 0 ? -2 * exhaustionLevel : 0;

  const activeFeats = collectActiveFeats(character, ctx, unlockedClasses);
  const modifiers = collectStatModifiers(character, ctx, activeFeats);
  const fightingStyles = collectFightingStyles(character, unlockedClasses, activeFeats);

  // -------------------------------------------------------------------------
  // 1. Ability Scores
  // -------------------------------------------------------------------------
  const abilityAddMap: Record<AbilityKey, BreakdownItem[]> = {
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
    for (const token of bgAbilitySel) {
      const parsed = parseAbilityDelta(token);
      if (parsed && parsed.amount !== 0) {
        abilityAddMap[parsed.ability].push({
          label: ctx.background?.name ?? 'Background (2024)',
          value: parsed.amount,
        });
      }
    }
  } else if (character.rulesConfig.useTashaAbilityRules) {
    const tashaSel = character.choices.selections['tasha:ability'] ?? [];
    for (const token of tashaSel) {
      const parsed = parseAbilityDelta(token);
      if (parsed && parsed.amount !== 0) {
        abilityAddMap[parsed.ability].push({
          label: 'Flexible Origin Bonuses',
          value: parsed.amount,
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
          });
        }
      }
    }
    const speciesFlexSel = character.choices.selections['species:ability'] ?? [];
    for (const token of speciesFlexSel) {
      const parsed = parseAbilityDelta(token);
      if (parsed && parsed.amount !== 0) {
        abilityAddMap[parsed.ability].push({
          label: ctx.species?.name ?? 'Species',
          value: parsed.amount,
        });
      }
    }
  }

  // ASIs from unlocked class levels
  for (const cls of unlockedClasses) {
    const asiLevels = cls.classDef?.asiLevels ?? [];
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
          });
        }
      }
    }
  }

  // Feat ability choices (`feat_ability:<featId>`)
  for (const { feat } of activeFeats) {
    const featAbilitySel = character.choices.selections[`feat_ability:${feat.id}`] ?? [];
    for (const token of featAbilitySel) {
      const parsed = parseAbilityDelta(token);
      if (parsed && parsed.amount !== 0) {
        abilityAddMap[parsed.ability].push({
          label: feat.name,
          value: parsed.amount,
        });
      }
    }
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
      abilityAddMap[abKey].push({ label: mod.sourceLabel, value: numeric });
    } else if (mod.operation === 'set') {
      abilitySetMap[abKey].push({ label: mod.sourceLabel, value: numeric });
    } else if (mod.operation === 'min') {
      abilityMinMap[abKey].push({ label: mod.sourceLabel, value: numeric });
    }
  }

  const abilities = {} as Record<AbilityKey, ComputedAbility>;
  for (const ab of ABILITY_KEYS) {
    const base = character.choices.baseAbilities[ab];
    const sources: BreakdownItem[] = [{ label: `Base (${ABILITY_LABELS[ab]})`, value: base }];
    let score = base;

    for (const item of abilityAddMap[ab]) {
      if (typeof item.value === 'number') {
        score += item.value;
        sources.push(item);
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

    abilities[ab] = {
      key: ab,
      score,
      modifier: Math.floor((score - 10) / 2),
      base,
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
  let equippedShield: CompendiumItem | null = null;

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
      if (!equippedShield) equippedShield = item;
    } else if (item.type === 'armor') {
      if (!equippedArmor) equippedArmor = item;
    }
  }

  let acValue = 0;
  let stealthDisadvantage = false;

  if (equippedArmor?.armor) {
    const armor = equippedArmor.armor;
    const magicBonus = equippedArmor.magicBonus ?? 0;
    acValue = armor.baseAc + magicBonus;
    acSources.push({
      label: equippedArmor.name,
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
    stealthDisadvantage = Boolean(armor.stealthDisadvantage);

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

    const isBarbarian = unlockedClasses.some((c) =>
      c.classDef?.name.toLowerCase() === 'barbarian',
    );
    if (isBarbarian) {
      candidates.push({
        value: 10 + dexMod + conMod,
        sources: [
          { label: 'Unarmored Defense (Barbarian)', value: 10 },
          ...(dexMod !== 0 ? [{ label: 'Dexterity', value: dexMod }] : []),
          ...(conMod !== 0 ? [{ label: 'Constitution', value: conMod }] : []),
        ],
      });
    }

    const isMonk = unlockedClasses.some((c) => c.classDef?.name.toLowerCase() === 'monk');
    if (isMonk && !equippedShield) {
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
    const shieldBonus = equippedShield.armor.baseAc + (equippedShield.magicBonus ?? 0);
    acValue += shieldBonus;
    acSources.push({ label: equippedShield.name, value: shieldBonus });
  }

  if (activeToggles.has('shield_spell')) {
    acValue += 5;
    acSources.push({ label: 'Shield Spell', value: 5 });
  }

  if (activeToggles.has('haste')) {
    acValue += 2;
    acSources.push({ label: 'Haste', value: 2 });
  }

  if (activeToggles.has('durable_magic')) {
    acValue += 2;
    acSources.push({ label: 'Durable Magic', value: 2 });
  }

  for (const mod of modifiers) {
    if (mod.target.toLowerCase() !== 'ac') continue;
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

    if (ab === 'str' && activeToggles.has('rage')) {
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
    if (activeToggles.has('durable_magic')) {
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
    if (hasRobeOfTheArchmagi) {
      notes.push('Advantage vs Spells & Magical Effects');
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

  // Background skills
  if (ctx.background?.skillProficiencies) {
    for (const sk of ctx.background.skillProficiencies) {
      promoteSkill(sk, 'proficient');
    }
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
  const isJackOfAllTrades = unlockedClasses.some(
    (c) => (c.classDef?.name.toLowerCase() === 'bard' || c.classId.startsWith('bard_')) && c.level >= 2,
  );
  const jackOfAllTradesSkills = new Set<SkillKey>();
  if (isJackOfAllTrades) {
    for (const sk of SKILL_KEYS) {
      if (skillProfMap[sk] === 'none') {
        jackOfAllTradesSkills.add(sk);
      }
      promoteSkill(sk, 'half');
    }
  }

  // College of Eloquence Lv 3+: Silver Tongue (min 10 on Persuasion & Deception)
  const hasSilverTongue = unlockedClasses.some(
    (c) =>
      (c.subclassDef?.name.toLowerCase().includes('eloquence') ||
        (c.subclassId?.toLowerCase().includes('eloquence') ?? false)) &&
      c.level >= 3,
  );

  // StatModifiers for skill proficiencies & expertise
  for (const mod of modifiers) {
    const target = mod.target.trim().toLowerCase();
    if (!target.startsWith('skill.')) continue;
    const sk = target.slice('skill.'.length);
    if (mod.operation === 'proficiency') {
      if (sk === 'all') {
        const isHalf = mod.value === 0.5 || mod.value === 'half';
        for (const key of SKILL_KEYS) {
          promoteSkill(key, isHalf ? 'half' : 'proficient');
        }
      } else if (isSkillKey(sk)) {
        promoteSkill(sk, 'proficient');
      }
    } else if (mod.operation === 'expertise' && isSkillKey(sk)) {
      promoteSkill(sk, 'expertise');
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

    for (const mod of modifiers) {
      const target = mod.target.trim().toLowerCase();
      if (target !== `skill.${sk}` && target !== 'skill.all') continue;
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

    if (sk === 'stealth' && stealthDisadvantage) {
      disadvantage = true;
      sources.push({ label: 'Armor Stealth Penalty', value: 'Disadv.' });
    }
    if (sk === 'athletics' && activeToggles.has('rage')) {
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
  const warMagicClass = unlockedClasses.find(
    (c) =>
      (c.subclassDef?.name.toLowerCase().includes('war magic') ||
        (c.subclassId?.toLowerCase().includes('war-magic') ?? false)) &&
      c.level >= 2,
  );
  if (warMagicClass) {
    const intMod = abilities.int.modifier;
    initBonus += intMod;
    initSources.push({ label: 'Tactical Wit', value: intMod });
  }

  // 2014 Bard Lv 2+ Jack of All Trades applies half proficiency to Initiative if not proficient
  if (edition === '2014' && isJackOfAllTrades && !hasInitiativeProficiency) {
    const joatInit = Math.floor(proficiencyBonus / 2);
    if (joatInit > 0) {
      initBonus += joatInit;
      initSources.push({ label: 'Jack of All Trades', value: joatInit });
    }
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
    }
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

  if (
    conditionNames.has('grappled') ||
    conditionNames.has('restrained') ||
    conditionNames.has('paralyzed') ||
    conditionNames.has('stunned') ||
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

    if (progression !== 'none' && ability) {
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

  const spellcastingClasses: ComputedSpellcastingClass[] = castingEntries.map((entry) => {
    const mod = abilities[entry.ability].modifier;
    return {
      classId: entry.classId,
      className: entry.className,
      ability: entry.ability,
      spellSaveDc: 8 + proficiencyBonus + mod + spellSaveDcBonus,
      spellAttackBonus: proficiencyBonus + mod + spellAttackBonusMod,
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

  const attacks: ComputedAttack[] = [];
  for (const inv of character.choices.inventory) {
    if (!inv.equipped || inv.quantity <= 0 || !inv.itemId) continue;
    const item = ctx.items[inv.itemId];
    if (!item || item.type !== 'weapon' || !item.weapon) continue;

    const w = item.weapon;
    const propsLower = w.properties.map((p) => p.toLowerCase());
    const isRanged = w.rangeType === 'ranged';
    const isFinesse = propsLower.includes('finesse');
    const isVersatile = propsLower.includes('versatile') && Boolean(w.versatileDamage);
    const isTwoHandedProp = propsLower.includes('two-handed');
    const isHeavy = propsLower.includes('heavy');

    const ability: AbilityKey = isRanged
      ? 'dex'
      : isFinesse
        ? abilities.dex.modifier >= abilities.str.modifier
          ? 'dex'
          : 'str'
        : 'str';

    const abilityMod = abilities[ability].modifier;
    const proficient = isProficientWithWeapon(item, unlockedClasses);
    const magicBonus = item.magicBonus ?? 0;

    let attackBonus = abilityMod + (proficient ? proficiencyBonus : 0) + magicBonus;
    let damageBonus = abilityMod + magicBonus;

    if (isRanged && fightingStyles.has('archery')) {
      attackBonus += 2;
    }

    const usingTwoHanded = isVersatile && activeToggles.has('two_handed');
    const baseDice = usingTwoHanded && w.versatileDamage ? w.versatileDamage : w.damage;

    if (
      !isRanged &&
      !isTwoHandedProp &&
      !usingTwoHanded &&
      fightingStyles.has('dueling')
    ) {
      damageBonus += 2;
    }

    if (!isRanged && ability === 'str' && activeToggles.has('rage')) {
      const barbLevel =
        unlockedClasses.find((c) => c.classDef?.name.toLowerCase() === 'barbarian')?.level ??
        totalLevel;
      damageBonus += getRageDamageBonus(Math.max(1, barbLevel));
    }

    if (activeToggles.has('sharpshooter_gwm')) {
      if (edition === '2014') {
        if ((isRanged && hasSharpshooterFeat) || (!isRanged && isHeavy && hasGwmFeat) || (!hasSharpshooterFeat && !hasGwmFeat && (isRanged || isHeavy))) {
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

    const hasWeaponMasteryFeature = unlockedClasses.some((cls) =>
      cls.features.some((f) => f.name.trim().toLowerCase() === 'weapon mastery'),
    );

    let mastery: string | undefined;
    if (edition === '2024' && w.mastery) {
      if (masteredWeapons.size > 0) {
        const normalizedWeaponName = item.name.replace(/^\+\d+\s+/, '').trim().toLowerCase();
        if (masteredWeapons.has(normalizedWeaponName)) {
          mastery = w.mastery;
        }
      } else if (hasWeaponMasteryFeature) {
        mastery = w.mastery;
      }
    }

    attacks.push({
      id: inv.id,
      name: inv.name || item.name,
      itemId: item.id,
      ability,
      proficient,
      attackBonus,
      damageFormula: formatDamageFormula(baseDice, damageBonus),
      damageType: w.damageType,
      range: w.range ?? (isRanged ? '80/320' : '5 ft.'),
      properties: w.properties,
      mastery,
      isRanged,
    });
  }

  // Always include Unarmed Strike
  const isMonk = unlockedClasses.some((c) => c.classDef?.name.toLowerCase() === 'monk');
  const unarmedAbility: AbilityKey =
    isMonk && abilities.dex.modifier > abilities.str.modifier ? 'dex' : 'str';
  const unarmedMod = abilities[unarmedAbility].modifier;
  let unarmedAttackBonus = unarmedMod + proficiencyBonus + exhaustionPenalty;
  const unarmedDamage = Math.max(1, 1 + unarmedMod);
  let unarmedDamageFormula = String(unarmedDamage);

  if (isMonk) {
    const monkLevel =
      unlockedClasses.find((c) => c.classDef?.name.toLowerCase() === 'monk')?.level ?? 1;
    const martialDie =
      monkLevel >= 17
        ? '1d12'
        : monkLevel >= 11
          ? '1d10'
          : monkLevel >= 5
            ? '1d8'
            : edition === '2024'
              ? '1d6'
              : '1d4';
    unarmedDamageFormula = formatDamageFormula(martialDie, unarmedMod);
  } else if (unarmedAbility === 'str' && activeToggles.has('rage')) {
    const barbLevel =
      unlockedClasses.find((c) => c.classDef?.name.toLowerCase() === 'barbarian')?.level ??
      totalLevel;
    unarmedDamageFormula = String(Math.max(1, 1 + unarmedMod + getRageDamageBonus(Math.max(1, barbLevel))));
  }

  if (Object.is(unarmedAttackBonus, -0)) unarmedAttackBonus = 0;

  attacks.push({
    id: 'unarmed_strike',
    name: 'Unarmed Strike',
    itemId: null,
    ability: unarmedAbility,
    proficient: true,
    attackBonus: unarmedAttackBonus,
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

  if (activeToggles.has('rage')) {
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
    }
  }

  let totalWeight = 0;
  for (const inv of character.choices.inventory) {
    if (inv.quantity <= 0) continue;
    const itemWeight =
      inv.customWeight ?? (inv.itemId ? ctx.items[inv.itemId]?.weight ?? 0 : 0);
    totalWeight += itemWeight * inv.quantity;
  }
  for (const customItem of character.custom.items) {
    if (customItem.quantity <= 0) continue;
    totalWeight += customItem.weight * customItem.quantity;
  }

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
  const attunedUsed = character.choices.inventory.filter(
    (entry) => entry.attuned === true,
  ).length;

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
  ): void => {
    if (seenResourceIds.has(id) || max <= 0) return;
    seenResourceIds.add(id);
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
      const rageMax =
        cls.level >= 20
          ? 6
          : cls.level >= 17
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

  for (const cls of unlockedClasses) {
    pushProfUnique(armorProfs, armorSeen, cls.classDef?.armorProficiencies);
    pushProfUnique(weaponProfs, weaponSeen, cls.classDef?.weaponProficiencies);
  }

  const explicitTools = character.choices.toolProficiencies ?? [];
  pushProfUnique(toolProfs, toolSeen, explicitTools);
  pushProfUnique(toolProfs, toolSeen, ctx.background?.toolProficiencies);
  for (const cls of unlockedClasses) {
    const classTools = cls.classDef?.toolProficiencies.filter((t) => {
      if (explicitTools.length === 0) return true;
      return !t.toLowerCase().includes('of your choice');
    });
    pushProfUnique(toolProfs, toolSeen, classTools);
    for (const feature of cls.features) {
      if (feature.choiceSpec?.kind === 'tool') {
        pushProfUnique(toolProfs, toolSeen, character.choices.selections[feature.choiceSpec.id]);
      }
    }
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

  return {
    edition,
    totalLevel,
    proficiencyBonus,
    abilities,
    saves,
    skills,
    passivePerception: skills.perception.passive,
    passiveInvestigation: skills.investigation.passive,
    passiveInsight: skills.insight.passive,
    armorClass: {
      value: acValue,
      stealthDisadvantage,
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
      carryCapacity: abilities.str.score * 15,
    },
    attunement: {
      used: attunedUsed,
      max: maxAttunement,
    },
  };
}
