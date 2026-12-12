import { z } from 'zod';
import {
  ABILITY_KEYS,
  SpellSchoolSchema,
  type AbilityKey,
  type AbilityScoresRecord,
  type Edition,
  type ItemType,
  type SkillKey,
  type SpellSchool,
  type StatModifier,
} from '@/db/schemas';
import {
  ImportPayloadSchema,
  type ImportPayload,
  type ParseImportResult,
} from '@/import/aiPromptTemplate';

const DDB_STAT_ID_MAP: Record<number, AbilityKey> = {
  1: 'str',
  2: 'dex',
  3: 'con',
  4: 'int',
  5: 'wis',
  6: 'cha',
};

const DDB_SKILL_SUBTYPE_MAP: Record<string, SkillKey> = {
  acrobatics: 'acrobatics',
  'animal-handling': 'animalHandling',
  animalhandling: 'animalHandling',
  arcana: 'arcana',
  athletics: 'athletics',
  deception: 'deception',
  history: 'history',
  insight: 'insight',
  intimidation: 'intimidation',
  investigation: 'investigation',
  medicine: 'medicine',
  nature: 'nature',
  perception: 'perception',
  performance: 'performance',
  persuasion: 'persuasion',
  religion: 'religion',
  'sleight-of-hand': 'sleightOfHand',
  sleightofhand: 'sleightOfHand',
  stealth: 'stealth',
  survival: 'survival',
};

const DDB_ABILITY_SUBTYPE_MAP: Record<string, AbilityKey> = {
  'strength-score': 'str',
  'dexterity-score': 'dex',
  'constitution-score': 'con',
  'intelligence-score': 'int',
  'wisdom-score': 'wis',
  'charisma-score': 'cha',
};

const DDB_SAVE_SUBTYPE_MAP: Record<string, AbilityKey> = {
  'strength-saving-throws': 'str',
  'dexterity-saving-throws': 'dex',
  'constitution-saving-throws': 'con',
  'intelligence-saving-throws': 'int',
  'wisdom-saving-throws': 'wis',
  'charisma-saving-throws': 'cha',
};

const DDB_STAT_SUBTYPE_TARGET_MAP: Record<string, string> = {
  'armor-class': 'ac',
  initiative: 'initiative',
  'saving-throws': 'save.all',
  'spell-save-dc': 'spellSaveDc',
  'spell-attacks': 'spellAttack',
  'spell-attack-bonus': 'spellAttack',
};

const DDB_CLASS_HIT_DIE_MAP: Record<string, 6 | 8 | 10 | 12> = {
  wizard: 6,
  sorcerer: 6,
  artificer: 8,
  bard: 8,
  cleric: 8,
  druid: 8,
  monk: 8,
  rogue: 8,
  warlock: 8,
  fighter: 10,
  paladin: 10,
  ranger: 10,
  'blood hunter': 10,
  barbarian: 12,
};

const DDB_MODIFIER_GROUPS = ['race', 'class', 'background', 'feat'] as const;
const DDB_SPELL_GROUPS = ['class', 'race', 'item', 'feat', 'background'] as const;
const DDB_2024_SOURCE_IDS = new Set([145, 148]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function getFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function clampAbilityScore(value: number): number {
  return Math.min(30, Math.max(1, Math.trunc(value)));
}

function stripHtml(value: string): string {
  return value
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/p>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

const MAX_DDB_IMPORT_JSON_BYTES = 10 * 1024 * 1024;

function extractJsonText(rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) return '';
  const fenceStart = trimmed.indexOf('```');
  if (fenceStart !== -1) {
    let bodyStart = fenceStart + 3;
    if (trimmed.slice(bodyStart, bodyStart + 4).toLowerCase() === 'json') {
      bodyStart += 4;
    }
    const fenceEnd = trimmed.indexOf('```', bodyStart);
    if (fenceEnd !== -1) {
      return trimmed.slice(bodyStart, fenceEnd).trim();
    }
  }
  return trimmed;
}

function isStatEntry(entry: unknown): boolean {
  if (!isRecord(entry)) return false;
  if (typeof entry.id !== 'number' || !Number.isInteger(entry.id) || entry.id < 1 || entry.id > 6) {
    return false;
  }
  return entry.value === null || (typeof entry.value === 'number' && Number.isFinite(entry.value));
}

function unwrapDdbCharacterData(raw: unknown): Record<string, unknown> | null {
  if (!isRecord(raw)) return null;
  if ('data' in raw) {
    return isRecord(raw.data) ? raw.data : null;
  }
  return raw;
}

/**
 * Detects whether a parsed JSON value looks like a D&D Beyond v5 character payload
 * (either wrapped `{ success: true, data: { ... } }` or unwrapped `{ name, stats, classes, ... }`).
 */
export function isDndBeyondCharacterJson(raw: unknown): boolean {
  const candidate = unwrapDdbCharacterData(raw);
  if (!candidate) return false;

  if (typeof candidate.name !== 'string') return false;
  if (!Array.isArray(candidate.classes)) return false;
  if (!Array.isArray(candidate.stats) || candidate.stats.length === 0) return false;

  let hasNumericStat = false;
  for (const stat of candidate.stats) {
    if (!isStatEntry(stat)) {
      return false;
    }
    if (isRecord(stat) && typeof stat.value === 'number' && Number.isFinite(stat.value)) {
      hasNumericStat = true;
    }
  }

  return hasNumericStat;
}

function has2024Marker(node: unknown): boolean {
  if (!isRecord(node)) return false;

  if (typeof node.sourceId === 'number' && DDB_2024_SOURCE_IDS.has(node.sourceId)) {
    return true;
  }

  for (const field of ['name', 'fullName', 'baseRaceName'] as const) {
    const val = node[field];
    if (typeof val === 'string') {
      const upper = val.toUpperCase();
      if (upper.includes('(2024)') || upper.includes('XPHB')) {
        return true;
      }
    }
  }

  if (Array.isArray(node.sources)) {
    for (const src of node.sources) {
      if (!isRecord(src)) continue;
      if (typeof src.sourceId === 'number' && DDB_2024_SOURCE_IDS.has(src.sourceId)) {
        return true;
      }
      for (const codeField of ['sourceCode', 'abbreviation', 'shortName'] as const) {
        const code = src[codeField];
        if (typeof code === 'string' && code.trim().toUpperCase() === 'XPHB') {
          return true;
        }
      }
      if (typeof src.name === 'string') {
        const upper = src.name.toUpperCase();
        if (upper.includes('2024') || upper.includes('XPHB')) {
          return true;
        }
      }
    }
  }

  return false;
}

function detectEdition(data: Record<string, unknown>): Edition {
  if (isRecord(data.race)) {
    if (has2024Marker(data.race) || has2024Marker(data.race.definition)) {
      return '2024';
    }
  }

  if (isRecord(data.background) && has2024Marker(data.background.definition)) {
    return '2024';
  }

  if (Array.isArray(data.classes)) {
    for (const cls of data.classes) {
      if (!isRecord(cls)) continue;
      if (has2024Marker(cls.definition) || has2024Marker(cls.subclassDefinition)) {
        return '2024';
      }
    }
  }

  return '2014';
}

function extractBaseAbilities(data: Record<string, unknown>): AbilityScoresRecord {
  const abilities: AbilityScoresRecord = {
    str: 10,
    dex: 10,
    con: 10,
    int: 10,
    wis: 10,
    cha: 10,
  };

  if (Array.isArray(data.stats)) {
    for (const entry of data.stats) {
      if (!isRecord(entry)) continue;
      const id = getFiniteNumber(entry.id);
      const val = getFiniteNumber(entry.value);
      const key = id !== undefined ? DDB_STAT_ID_MAP[id] : undefined;
      if (key && val !== undefined) {
        abilities[key] = clampAbilityScore(val);
      }
    }
  }

  if (Array.isArray(data.bonusStats)) {
    for (const entry of data.bonusStats) {
      if (!isRecord(entry)) continue;
      const id = getFiniteNumber(entry.id);
      const val = getFiniteNumber(entry.value);
      const key = id !== undefined ? DDB_STAT_ID_MAP[id] : undefined;
      if (key && val !== undefined) {
        abilities[key] = clampAbilityScore(abilities[key] + val);
      }
    }
  }

  if (Array.isArray(data.overrideStats)) {
    for (const entry of data.overrideStats) {
      if (!isRecord(entry)) continue;
      const id = getFiniteNumber(entry.id);
      const val = getFiniteNumber(entry.value);
      const key = id !== undefined ? DDB_STAT_ID_MAP[id] : undefined;
      if (key && val !== undefined) {
        abilities[key] = clampAbilityScore(val);
      }
    }
  }

  return abilities;
}

function capitalize(value: string): string {
  if (!value) return value;
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function buildModifierSourceLabel(group: string, mod: Record<string, unknown>): string {
  const groupTitle = capitalize(group);
  const subtypeName = getString(mod.friendlySubtypeName);
  return subtypeName
    ? `Imported (${groupTitle}): ${subtypeName}`
    : `Imported (${groupTitle})`;
}

function mapDdbItemType(def: Record<string, unknown> | undefined): ItemType | undefined {
  if (!def) return undefined;
  const rawType = (getString(def.filterType) ?? getString(def.type) ?? '').toLowerCase();
  if (!rawType) return undefined;

  if (rawType.includes('weapon')) return 'weapon';
  if (rawType.includes('shield')) return 'shield';
  if (rawType.includes('armor')) return 'armor';
  if (rawType.includes('potion')) return 'potion';
  if (rawType.includes('ring')) return 'ring';
  if (rawType.includes('wand')) return 'wand';
  if (rawType.includes('wondrous')) return 'wondrous';
  if (rawType.includes('ammunition')) return 'ammunition';
  if (rawType.includes('tool')) return 'tool';
  if (rawType.includes('gear')) return 'gear';
  return undefined;
}

interface ParsedSpellEntry {
  name: string;
  level?: number;
  school?: SpellSchool;
  prepared?: boolean;
  source?: 'class' | 'race' | 'feat' | 'item' | 'background';
  description?: string;
}

const DDB_TOOL_PATTERN =
  /\b(tools?|supplies|kit|utensils|instruments?|vehicles?|dice|cards|chess|bagpipes|drum|dulcimer|flute|horn|lute|lyre|pan flute|shawm|viol)\b/i;

function extractItemNameMagicBonus(itemName: string): number | undefined {
  const suffix = itemName.match(/,\s*\+(\d+)\b/);
  if (suffix?.[1]) {
    const val = Number.parseInt(suffix[1], 10);
    if (Number.isFinite(val) && val > 0 && val <= 5) return val;
  }
  const prefix = itemName.match(/^\+(\d+)\s+/);
  if (prefix?.[1]) {
    const val = Number.parseInt(prefix[1], 10);
    if (Number.isFinite(val) && val > 0 && val <= 5) return val;
  }
  return undefined;
}

function collectSpells(data: Record<string, unknown>): ParsedSpellEntry[] {
  const rawSpellEntries: Array<{
    entry: unknown;
    source: 'class' | 'race' | 'feat' | 'item' | 'background';
  }> = [];

  if (Array.isArray(data.classSpells)) {
    for (const classBlock of data.classSpells) {
      if (isRecord(classBlock) && Array.isArray(classBlock.spells)) {
        for (const sp of classBlock.spells) {
          rawSpellEntries.push({ entry: sp, source: 'class' });
        }
      }
    }
  }

  if (isRecord(data.spells)) {
    for (const group of DDB_SPELL_GROUPS) {
      const list = data.spells[group];
      if (Array.isArray(list)) {
        for (const sp of list) {
          rawSpellEntries.push({ entry: sp, source: group });
        }
      }
    }
  }

  const byName = new Map<string, ParsedSpellEntry>();

  for (const { entry, source } of rawSpellEntries) {
    if (!isRecord(entry) || !isRecord(entry.definition)) continue;
    const def = entry.definition;
    const name = getString(def.name);
    if (!name) continue;

    const rawLevel = getFiniteNumber(def.level);
    const level =
      rawLevel !== undefined ? Math.min(9, Math.max(0, Math.trunc(rawLevel))) : undefined;

    const rawSchool = getString(def.school)?.toLowerCase();
    const schoolParse = rawSchool ? SpellSchoolSchema.safeParse(rawSchool) : null;
    const school = schoolParse?.success ? schoolParse.data : undefined;

    const prepared = Boolean(entry.prepared === true || entry.alwaysPrepared === true);
    const rawDesc = getString(def.description);
    const description = rawDesc ? stripHtml(rawDesc) : undefined;

    const key = name.toLowerCase();
    const existing = byName.get(key);
    if (existing) {
      existing.prepared = Boolean(existing.prepared || prepared);
      if (existing.level === undefined && level !== undefined) existing.level = level;
      if (existing.school === undefined && school !== undefined) existing.school = school;
      if (existing.description === undefined && description) existing.description = description;
    } else {
      byName.set(key, {
        name,
        ...(level !== undefined ? { level } : {}),
        ...(school !== undefined ? { school } : {}),
        prepared,
        source,
        ...(description ? { description } : {}),
      });
    }
  }

  return Array.from(byName.values());
}

interface ModifierCollectorState {
  skillSet: Set<SkillKey>;
  expertiseSet: Set<SkillKey>;
  languages: Set<string>;
  tools: Set<string>;
  toolExpertise: Set<string>;
  emittedSaveProficiencies: Set<AbilityKey>;
  originAbilityBonuses: Record<AbilityKey, number>;
  customModifiers: StatModifier[];
  hasAlertFeat: boolean;
  nextId: () => string;
}

type DdbModifierSourceGroup = 'race' | 'class' | 'background' | 'feat' | 'homebrew-item';

function processDdbModifier(
  mod: unknown,
  group: DdbModifierSourceGroup,
  sourceLabelOverride: string | undefined,
  state: ModifierCollectorState,
): void {
  if (!isRecord(mod)) return;
  // Note: in D&D Beyond v5 JSON, `data.modifiers[group]` contains only active modifiers on the character;
  // `isGranted: false` indicates a player-selected choice (ASIs, skills, expertise, flexible ability bonuses) rather than disabled.

  const modType = getString(mod.type)?.toLowerCase();
  const rawSubType = getString(mod.subType)?.toLowerCase();
  if (!modType || !rawSubType) return;

  const subType = rawSubType.replace(/[\s_]+/g, '-');
  const sourceLabel = sourceLabelOverride ?? buildModifierSourceLabel(group, mod);

  // Extract languages, proficiencies, and expertise before checking numeric value (DDB sets value/fixedValue to null).
  if (modType === 'language') {
    const langLabel = getString(mod.friendlySubtypeName) ?? capitalize(rawSubType.replace(/-/g, ' '));
    if (langLabel && !langLabel.toLowerCase().startsWith('choose')) {
      state.languages.add(langLabel);
    }
    return;
  }

  if (modType === 'proficiency') {
    const skillKey = DDB_SKILL_SUBTYPE_MAP[subType] ?? DDB_SKILL_SUBTYPE_MAP[rawSubType];
    if (skillKey) {
      state.skillSet.add(skillKey);
      return;
    }

    const saveAbility = DDB_SAVE_SUBTYPE_MAP[subType];
    if (saveAbility && !state.emittedSaveProficiencies.has(saveAbility)) {
      state.emittedSaveProficiencies.add(saveAbility);
      state.customModifiers.push({
        id: state.nextId(),
        target: `save.${saveAbility}`,
        operation: 'proficiency',
        sourceLabel,
      });
      return;
    }

    const friendlyName = getString(mod.friendlySubtypeName) ?? capitalize(rawSubType.replace(/-/g, ' '));
    if (friendlyName && DDB_TOOL_PATTERN.test(friendlyName) && !friendlyName.toLowerCase().startsWith('choose')) {
      state.tools.add(friendlyName);
    }
    return;
  }

  if (modType === 'expertise') {
    const skillKey = DDB_SKILL_SUBTYPE_MAP[subType] ?? DDB_SKILL_SUBTYPE_MAP[rawSubType];
    if (skillKey) {
      state.expertiseSet.add(skillKey);
      state.skillSet.add(skillKey);
      return;
    }
    const friendlyName = getString(mod.friendlySubtypeName) ?? capitalize(rawSubType.replace(/-/g, ' '));
    if (friendlyName && DDB_TOOL_PATTERN.test(friendlyName)) {
      state.tools.add(friendlyName);
      state.toolExpertise.add(friendlyName);
    }
    return;
  }

  const numVal = getFiniteNumber(mod.fixedValue) ?? getFiniteNumber(mod.value);
  if (numVal === undefined) return;

  const abilityKey = DDB_ABILITY_SUBTYPE_MAP[subType];
  if (abilityKey) {
    const intVal = Math.trunc(numVal);
    if (modType === 'bonus' && intVal !== 0) {
      if (group === 'race' || group === 'background') {
        state.originAbilityBonuses[abilityKey] += intVal;
      } else {
        state.customModifiers.push({
          id: state.nextId(),
          target: `ability.${abilityKey}`,
          operation: 'add',
          value: intVal,
          sourceLabel,
        });
      }
    } else if (modType === 'set' && intVal > 0) {
      state.customModifiers.push({
        id: state.nextId(),
        target: `ability.${abilityKey}`,
        operation: 'set',
        value: intVal,
        sourceLabel,
      });
    }
    return;
  }

  const statTarget = DDB_STAT_SUBTYPE_TARGET_MAP[subType];
  if (statTarget && (modType === 'bonus' || modType === 'set')) {
    // Avoid double-counting Alert feat's initiative bonus (already handled by modifierPipeline).
    if (
      group === 'feat' &&
      modType === 'bonus' &&
      statTarget === 'initiative' &&
      state.hasAlertFeat
    ) {
      return;
    }

    const intVal = Math.trunc(numVal);
    if (modType === 'bonus' && intVal === 0) return;
    state.customModifiers.push({
      id: state.nextId(),
      target: statTarget,
      operation: modType === 'set' ? 'set' : 'add',
      value: intVal,
      sourceLabel,
    });
  }
}

function resolveDdbHitDie(cls: Record<string, unknown>, className: string): 6 | 8 | 10 | 12 {
  const def = isRecord(cls.definition) ? cls.definition : undefined;
  const rawHitDice = def ? getFiniteNumber(def.hitDice) : undefined;
  if (rawHitDice === 6 || rawHitDice === 8 || rawHitDice === 10 || rawHitDice === 12) {
    return rawHitDice;
  }
  const normalized = className
    .trim()
    .toLowerCase()
    .replace(/\s*\(2024\)\s*/g, '')
    .trim();
  return DDB_CLASS_HIT_DIE_MAP[normalized] ?? 8;
}

function distributeHitPoints(
  baseHitPoints: number,
  level: number,
  hitDie: 6 | 8 | 10 | 12,
): number[] | undefined {
  const totalHp = Math.trunc(baseHitPoints);
  if (totalHp < level || level < 1) {
    return undefined;
  }
  if (level === 1) {
    return [totalHp];
  }

  const level1Hp = Math.max(1, Math.min(hitDie, totalHp - (level - 1)));
  const remaining = totalHp - level1Hp;
  const remainingLevels = level - 1;
  const basePerLevel = Math.floor(remaining / remainingLevels);
  const remainder = remaining % remainingLevels;

  const result: number[] = [level1Hp];
  for (let i = 0; i < remainingLevels; i += 1) {
    result.push(i < remainder ? basePerLevel + 1 : basePerLevel);
  }
  return result;
}

function formatZodIssue(issue: z.ZodIssue): string {
  const pathStr = issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
  return `${pathStr}${issue.message}`;
}

/**
 * Parses raw D&D Beyond v5 character JSON (wrapped or unwrapped) into a validated `ImportPayload`.
 */
export function parseDndBeyondJson(rawText: string): ParseImportResult {
  if (rawText.length > MAX_DDB_IMPORT_JSON_BYTES) {
    return {
      ok: false,
      errors: ['Character JSON exceeds the 10 MB safety limit.'],
    };
  }

  const jsonCandidate = extractJsonText(rawText);
  if (!jsonCandidate) {
    return {
      ok: false,
      errors: ['Paste your external v5 character JSON. The field cannot be empty.'],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonCandidate);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid JSON format';
    return {
      ok: false,
      errors: [`JSON syntax error: ${message}`],
    };
  }

  if (!isDndBeyondCharacterJson(parsed)) {
    if (isRecord(parsed) && parsed.success === false && typeof parsed.message === 'string') {
      return {
        ok: false,
        errors: [`External API error: ${parsed.message}`],
      };
    }
    return {
      ok: false,
      errors: [
        'Input does not match external v5 character JSON (expected name, stats array, and classes array).',
      ],
    };
  }

  const data = unwrapDdbCharacterData(parsed);
  if (!data) {
    return {
      ok: false,
      errors: ['Could not unwrap external character data object.'],
    };
  }

  const name = getString(data.name) ?? '';
  const edition = detectEdition(data);
  const baseAbilities = extractBaseAbilities(data);

  // Species
  let species: string | null = null;
  if (isRecord(data.race)) {
    species =
      getString(data.race.fullName) ??
      getString(data.race.baseRaceName) ??
      (isRecord(data.race.definition) ? getString(data.race.definition.name) : undefined) ??
      null;
  }

  // Background
  let background: string | null = null;
  if (isRecord(data.background) && isRecord(data.background.definition)) {
    background = getString(data.background.definition.name) ?? null;
  }

  // Classes
  const parsedClasses: Array<{
    name: string;
    subclass?: string | null;
    level: number;
    hitDie: 6 | 8 | 10 | 12;
    hpPerLevel?: number[];
  }> = [];
  type Slot = NonNullable<ImportPayload['ddbSlots']>[number];
  const slots = new Map<number, Slot>();
  const warnings: string[] = [];
  if (Array.isArray(data.classes)) {
    for (const cls of data.classes) {
      if (!isRecord(cls)) continue;
      const defName = isRecord(cls.definition) ? getString(cls.definition.name) : undefined;
      const subName = isRecord(cls.subclassDefinition)
        ? getString(cls.subclassDefinition.name)
        : undefined;
      const level = getFiniteNumber(cls.level);
      if (defName && level !== undefined) {
        const intLevel = Math.trunc(level);
        const definition = isRecord(cls.definition) ? cls.definition : {};
        const features = [cls.classFeatures, definition.classFeatures].flatMap(list => Array.isArray(list) ? list : []);
        for (const feature of features) {
          if (!isRecord(feature)) continue;
          const def = isRecord(feature.definition) ? feature.definition : feature;
          const id = getFiniteNumber(def.id);
          const level = getFiniteNumber(def.requiredLevel);
          if (id !== undefined && level && level <= intLevel && def.name === 'Ability Score Improvement') {
            slots.set(id, { classIndex: parsedClasses.length, level, abilities: [] });
          }
        }
        parsedClasses.push({
          name: defName,
          subclass: subName ?? null,
          level: intLevel,
          hitDie: resolveDdbHitDie(cls, defName),
        });
      }
    }
  }

  // Feats
  const feats: string[] = [];
  const featIds = new Map<number, number>();
  const featBonuses: NonNullable<ImportPayload['ddbFeatBonuses']> = [];
  if (Array.isArray(data.feats)) {
    for (const feat of data.feats) {
      if (!isRecord(feat)) continue;
      const featName = isRecord(feat.definition)
        ? getString(feat.definition.name)
        : getString(feat.name);
      if (featName) {
        const slot = slots.get(Number(feat.componentId));
        const featIndex = feats.length;
        if (slot && slot.featIndex === undefined) slot.featIndex = featIndex;
        else warnings.push(featName + ': no unique class level in the source. Kept as an unassigned feat.');
        if (isRecord(feat.definition) && typeof feat.definition.id === 'number') featIds.set(feat.definition.id, featIndex);
        const suffix = /\((Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\)$/i.exec(featName);
        if (suffix) featBonuses.push({ featIndex, ability: suffix[1]!.slice(0, 3).toLowerCase() as AbilityKey });
        feats.push(featName);
      }
    }
  }

  // Modifiers (skills, expertise, saving throws, ability bonuses/sets, custom stat bonuses)
  let modCounter = 1;
  const modifierState: ModifierCollectorState = {
    skillSet: new Set<SkillKey>(),
    expertiseSet: new Set<SkillKey>(),
    languages: new Set<string>(),
    tools: new Set<string>(),
    toolExpertise: new Set<string>(),
    emittedSaveProficiencies: new Set<AbilityKey>(),
    originAbilityBonuses: {
      str: 0,
      dex: 0,
      con: 0,
      int: 0,
      wis: 0,
      cha: 0,
    },
    customModifiers: [],
    hasAlertFeat: feats.some((f) => {
      const lower = f.trim().toLowerCase();
      return lower === 'alert' || lower.startsWith('alert ');
    }),
    nextId: () => `ddb_mod_${modCounter++}`,
  };

  const modifiersRecord: unknown = data.modifiers;
  if (isRecord(modifiersRecord)) {
    for (const group of DDB_MODIFIER_GROUPS) {
      const modList: unknown = modifiersRecord[group];
      if (!Array.isArray(modList)) continue;

      for (const mod of modList) {
        const slot = isRecord(mod) && group === 'class' ? slots.get(Number(mod.componentId)) : undefined;
        const ability = isRecord(mod) ? DDB_ABILITY_SUBTYPE_MAP[String(mod.subType)] : undefined;
        const bonus = isRecord(mod) ? getFiniteNumber(mod.fixedValue) ?? getFiniteNumber(mod.value) : undefined;
        if (slot && slot.featIndex === undefined && ability && isRecord(mod) && mod.type === 'bonus' && (bonus === 1 || bonus === 2)) {
          slot.abilities.push(ability + ':+' + bonus);
          continue;
        }
        const previousCount = modifierState.customModifiers.length;
        processDdbModifier(mod, group, undefined, modifierState);
        if (group === 'feat' && ability && isRecord(mod) && mod.type === 'bonus' && bonus === 1 && modifierState.customModifiers.length > previousCount) {
          const index = featIds.get(Number(mod.componentId));
          if (index !== undefined) {
            const entry = featBonuses.find(b => b.featIndex === index && b.ability === ability && !b.modifierId);
            const modifierId = modifierState.customModifiers[previousCount]!.id;
            if (entry) entry.modifierId = modifierId;
            else featBonuses.push({ featIndex: index, ability, modifierId });
          }
        }
      }
    }
  }

  const classChoices = isRecord(data.choices) && Array.isArray(data.choices.class) ? data.choices.class.filter(isRecord) : [];
  for (const [componentId, slot] of slots) {
    if (slot.featIndex !== undefined) continue;
    if (!slot.abilities.length) {
      for (const choice of classChoices.filter(c => c.componentId === componentId)) {
        const option = Number(choice.optionValue);
        // DDB v5 ability-score choice options 3520..3525 follow STR..CHA.
        const ability = option >= 3520 && option <= 3525 ? ABILITY_KEYS[option - 3520] : undefined;
        if (ability && choice.type === 2 && choice.subType === 5) slot.abilities.push(ability + ':+1');
      }
    }
    const counts = new Map<string, number>();
    for (const token of slot.abilities) {
      const [ability, points] = token.split(':');
      if (ability) counts.set(ability, (counts.get(ability) ?? 0) + Number(points));
    }
    slot.abilities = Array.from(counts, ([ability, points]) => ability + ':+' + points);
    const total = slot.abilities.reduce((sum, token) => sum + Number(token.split(':')[1]), 0);
    if (total > 2) slot.abilities = [];
    if (total !== 2) warnings.push(parsedClasses[slot.classIndex]!.name + ' level ' + slot.level + ': could not verify both ASI points.');
  }

  // Custom proficiencies (e.g. DDB custom tool expertise such as Thieves' Tools proficiencyLevel=4)
  if (Array.isArray(data.customProficiencies)) {
    for (const entry of data.customProficiencies) {
      if (!isRecord(entry)) continue;
      const profName = getString(entry.name);
      if (!profName) continue;
      const profType = getFiniteNumber(entry.type);
      const profLevel = getFiniteNumber(entry.proficiencyLevel);
      if (profType === 3) {
        modifierState.languages.add(profName);
        continue;
      }
      const normKey = profName.toLowerCase().replace(/[\s_]+/g, '-');
      const skillKey = DDB_SKILL_SUBTYPE_MAP[normKey];
      if (skillKey) {
        if (profLevel === 4) {
          modifierState.expertiseSet.add(skillKey);
          modifierState.skillSet.add(skillKey);
        } else if (profLevel === undefined || profLevel >= 3) {
          modifierState.skillSet.add(skillKey);
        }
      } else {
        modifierState.tools.add(profName);
        if (profLevel === 4) {
          modifierState.toolExpertise.add(profName);
        }
      }
    }
  }

  // Spells
  const spells = collectSpells(data);

  // Character value overrides (e.g. typeId 8 custom item name, typeId 12 to-hit bonus, typeId 10 damage bonus)
  const itemCharValues = new Map<
    string,
    { customName?: string; attackBonus?: number; damageBonus?: number }
  >();
  if (Array.isArray(data.characterValues)) {
    for (const cv of data.characterValues) {
      if (!isRecord(cv)) continue;
      const valueId = cv.valueId !== undefined && cv.valueId !== null ? String(cv.valueId) : null;
      const typeId = getFiniteNumber(cv.typeId);
      if (!valueId || typeId === undefined) continue;
      const rec = itemCharValues.get(valueId) ?? {};
      if (typeId === 8) {
        const customName = getString(cv.value);
        if (customName) rec.customName = customName;
      } else if (typeId === 12) {
        const num = getFiniteNumber(cv.value);
        if (num !== undefined) rec.attackBonus = Math.trunc(num);
      } else if (typeId === 10) {
        const num = getFiniteNumber(cv.value);
        if (num !== undefined) rec.damageBonus = Math.trunc(num);
      }
      itemCharValues.set(valueId, rec);
    }
  }

  // Detect extradimensional storage containers (Bag of Holding, Handy Haversack, Portable Hole)
  const extradimensionalContainerIds = new Set<number>();
  if (Array.isArray(data.inventory)) {
    for (const entry of data.inventory) {
      if (!isRecord(entry)) continue;
      const def = isRecord(entry.definition) ? entry.definition : undefined;
      const id = getFiniteNumber(entry.id);
      const nameStr = (def ? getString(def.name) : undefined) ?? getString(entry.name) ?? '';
      if (
        id !== undefined &&
        (def?.isContainer === true || /bag of holding|handy haversack|portable hole/i.test(nameStr)) &&
        /bag of holding|handy haversack|portable hole/i.test(nameStr)
      ) {
        extradimensionalContainerIds.add(id);
      }
    }
  }

  // Inventory (+ homebrew item grantedModifiers when equipped)
  const inventory: NonNullable<ImportPayload['inventory']> = [];
  if (Array.isArray(data.inventory)) {
    for (const entry of data.inventory) {
      if (!isRecord(entry)) continue;
      const def = isRecord(entry.definition) ? entry.definition : undefined;
      const baseItemName = (def ? getString(def.name) : undefined) ?? getString(entry.name);
      if (!baseItemName) continue;

      const entryIdKey =
        entry.id !== undefined && entry.id !== null ? String(entry.id) : undefined;
      const cvOverride = entryIdKey ? itemCharValues.get(entryIdKey) : undefined;
      const itemName = cvOverride?.customName ?? baseItemName;

      const rawQty = getFiniteNumber(entry.quantity);
      const quantity = rawQty !== undefined ? Math.max(1, Math.trunc(rawQty)) : 1;
      const equipped = typeof entry.equipped === 'boolean' ? entry.equipped : undefined;
      const canAttune = def?.canAttune;
      const attuned =
        typeof entry.isAttuned === 'boolean' && canAttune !== false
          ? entry.isAttuned
          : undefined;
      const isHomebrew = def?.isHomebrew === true ? true : undefined;
      const itemType = mapDdbItemType(def);
      const rawWeight = def ? getFiniteNumber(def.weight) : getFiniteNumber(entry.weight);
      const weight = rawWeight !== undefined && rawWeight >= 0 ? rawWeight : undefined;
      const rawDesc = def ? getString(def.description) : getString(entry.description);
      const description = rawDesc ? stripHtml(rawDesc) : undefined;

      // Extract magic enhancement bonus (+1/+2/+3) from characterValues, grantedModifiers, or name
      let magicBonus: number | undefined;
      if (
        cvOverride?.attackBonus !== undefined &&
        cvOverride.attackBonus > 0 &&
        (cvOverride.damageBonus === undefined || cvOverride.damageBonus === cvOverride.attackBonus)
      ) {
        magicBonus = cvOverride.attackBonus;
      } else if (Array.isArray(def?.grantedModifiers)) {
        for (const gm of def.grantedModifiers) {
          if (!isRecord(gm)) continue;
          const gmType = getString(gm.type)?.toLowerCase();
          const gmSub = getString(gm.subType)?.toLowerCase();
          const gmVal = getFiniteNumber(gm.fixedValue) ?? getFiniteNumber(gm.value);
          if (
            gmType === 'bonus' &&
            gmVal !== undefined &&
            gmVal > 0 &&
            (gmSub === 'magic' ||
              ((itemType === 'armor' || itemType === 'shield') && gmSub === 'armor-class'))
          ) {
            magicBonus = Math.max(magicBonus ?? 0, Math.trunc(gmVal));
          }
        }
      }
      if (
        magicBonus === undefined &&
        (itemType === 'weapon' || itemType === 'armor' || itemType === 'shield')
      ) {
        magicBonus = extractItemNameMagicBonus(itemName) ?? extractItemNameMagicBonus(baseItemName);
      }

      const containerEntityId = getFiniteNumber(entry.containerEntityId);
      const inExtradimensionalContainer =
        containerEntityId !== undefined && extradimensionalContainerIds.has(containerEntityId);

      inventory.push({
        name: itemName,
        quantity,
        ...(equipped !== undefined ? { equipped } : {}),
        ...(attuned !== undefined ? { attuned } : {}),
        ...(itemType !== undefined ? { type: itemType } : {}),
        ...(weight !== undefined ? { weight } : {}),
        ...(magicBonus !== undefined ? { magicBonus } : {}),
        ...(isHomebrew ? { isHomebrew: true } : {}),
        ...(inExtradimensionalContainer ? { inExtradimensionalContainer: true } : {}),
        ...(description ? { description } : {}),
      });

      if (
        def?.isHomebrew === true &&
        entry.equipped === true &&
        Array.isArray(def.grantedModifiers)
      ) {
        for (const grantedMod of def.grantedModifiers) {
          processDdbModifier(grantedMod, 'homebrew-item', itemName, modifierState);
        }
      }
    }
  }

  const abilityBonuses: string[] = [];
  for (const ab of ABILITY_KEYS) {
    const bonus = modifierState.originAbilityBonuses[ab];
    if (bonus !== 0) {
      abilityBonuses.push(`${ab}:${bonus > 0 ? `+${bonus}` : String(bonus)}`);
    }
  }

  // Currencies
  let currency: ImportPayload['currency'];
  if (isRecord(data.currencies)) {
    currency = {
      cp: Math.max(0, Math.trunc(getFiniteNumber(data.currencies.cp) ?? 0)),
      sp: Math.max(0, Math.trunc(getFiniteNumber(data.currencies.sp) ?? 0)),
      ep: Math.max(0, Math.trunc(getFiniteNumber(data.currencies.ep) ?? 0)),
      gp: Math.max(0, Math.trunc(getFiniteNumber(data.currencies.gp) ?? 0)),
      pp: Math.max(0, Math.trunc(getFiniteNumber(data.currencies.pp) ?? 0)),
    };
  }

  // HP (DDB baseHitPoints is raw rolled/fixed Hit Die sum without CON modifier)
  const baseHp = getFiniteNumber(data.baseHitPoints);
  if (baseHp !== undefined && baseHp > 0 && parsedClasses.length === 1 && parsedClasses[0]) {
    const hpPerLevel = distributeHitPoints(baseHp, parsedClasses[0].level, parsedClasses[0].hitDie);
    if (hpPerLevel) {
      parsedClasses[0].hpPerLevel = hpPerLevel;
    }
  }

  const removedHp = getFiniteNumber(data.removedHitPoints) ?? 0;
  const overrideHp = getFiniteNumber(data.overrideHitPoints);
  let currentHp: number | undefined;
  if (overrideHp !== undefined) {
    currentHp = Math.max(0, Math.trunc(overrideHp - removedHp));
  } else if (removedHp > 0 && baseHp !== undefined) {
    currentHp = Math.max(0, Math.trunc(baseHp - removedHp));
  }

  const rawTempHp = getFiniteNumber(data.temporaryHitPoints);
  const tempHp = rawTempHp !== undefined ? Math.max(0, Math.trunc(rawTempHp)) : undefined;

  // Expended spell slots (levels 1..9)
  const usedSpellSlots: Record<string, number> = {};
  if (Array.isArray(data.spellSlots)) {
    for (const slot of data.spellSlots) {
      if (!isRecord(slot)) continue;
      const lvl = getFiniteNumber(slot.level);
      const used = getFiniteNumber(slot.used);
      if (lvl !== undefined && lvl >= 1 && lvl <= 9 && used !== undefined && used > 0) {
        usedSpellSlots[String(Math.trunc(lvl))] = Math.trunc(used);
      }
    }
  }

  const classes = parsedClasses.map(({ name: className, subclass, level, hpPerLevel }) => ({
    name: className,
    subclass,
    level,
    ...(hpPerLevel ? { hpPerLevel } : {}),
  }));

  const prefs = isRecord(data.preferences) ? data.preferences : undefined;
  const ignoreEncumbrance = prefs?.encumbranceType === 1 ? true : undefined;
  const ignoreCoinWeight = prefs?.ignoreCoinWeight === true ? true : undefined;

  const candidatePayload: Record<string, unknown> = {
    name,
    edition,
    species,
    background,
    classes,
    baseAbilities,
    ...(abilityBonuses.length > 0 ? { abilityBonuses } : {}),
    skills: Array.from(modifierState.skillSet),
    expertise: Array.from(modifierState.expertiseSet),
    ...(modifierState.languages.size > 0 ? { languages: Array.from(modifierState.languages) } : {}),
    ...(modifierState.tools.size > 0 ? { toolProficiencies: Array.from(modifierState.tools) } : {}),
    ...(modifierState.toolExpertise.size > 0
      ? { toolExpertise: Array.from(modifierState.toolExpertise) }
      : {}),
    feats,
    ddbSlots: Array.from(slots.values()),
    ddbFeatBonuses: featBonuses,
    importWarnings: warnings,
    spells,
    inventory,
    ...(modifierState.customModifiers.length > 0
      ? { modifiers: modifierState.customModifiers }
      : {}),
    ...(currentHp !== undefined ? { currentHp } : {}),
    ...(tempHp !== undefined ? { tempHp } : {}),
    ...(Object.keys(usedSpellSlots).length > 0 ? { usedSpellSlots } : {}),
    ...(ignoreEncumbrance ? { ignoreEncumbrance: true } : {}),
    ...(ignoreCoinWeight ? { ignoreCoinWeight: true } : {}),
    ...(currency !== undefined ? { currency } : {}),
  };

  const validation = ImportPayloadSchema.safeParse(candidatePayload);
  if (!validation.success) {
    const errors = validation.error.issues.map(formatZodIssue);
    return {
      ok: false,
      errors: errors.length > 0 ? errors : ['Imported character failed schema validation.'],
    };
  }

  return {
    ok: true,
    payload: validation.data,
  };
}
