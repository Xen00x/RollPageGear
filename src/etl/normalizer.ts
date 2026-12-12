import {
  ABILITY_KEYS,
  CompendiumBackgroundSchema,
  CompendiumClassSchema,
  CompendiumFeatSchema,
  CompendiumItemSchema,
  CompendiumRuleSchema,
  CompendiumSpeciesSchema,
  CompendiumSpellSchema,
  CompendiumSubclassSchema,
  EntryNodeSchema,
  SKILL_KEYS,
  StatModifierSchema,
  type AbilityKey,
  type CasterProgression,
  type CompendiumBackground,
  type CompendiumClass,
  type CompendiumFeat,
  type CompendiumItem,
  type CompendiumRule,
  type CompendiumSpecies,
  type CompendiumSpell,
  type CompendiumSubclass,
  type Edition,
  type EntryNode,
  type FeatCategory,
  type FeatureEntry,
  type ItemGrantedSpell,
  type ItemRarity,
  type ItemType,
  type RuleCategory,
  type SkillKey,
  type SpellSchool,
  type StatModifier,
} from '@/db/schemas';

import { resolveSrdOptionalFeature } from '@/etl/srdOptionalFeatures';

export type RawRecord = Record<string, unknown>;

export const OFFICIAL_WOTC_SOURCES: ReadonlySet<string> = new Set([
  'PHB',
  'DMG',
  'MM',
  'XGE',
  'TCE',
  'MPMM',
  'VGM',
  'MTF',
  'SCAG',
  'EEPC',
  'ERLW',
  'FTD',
  'MOT',
  'VRGR',
  'GGR',
  'AI',
  'EGW',
  'SCC',
  'AAG',
  'BGG',
  'BMT',
  'IDROTF',
  'SATO',
  'DSOTDQ',
  'WBW',
  'COS',
  'TOA',
  'GOS',
  'BGDIA',
  'OOTA',
  'SKT',
  'TFTYP',
  'WDH',
  'WDMM',
  'LMOP',
  'DOIP',
  'PABTSO',
  'QFTIS',
  'KFTGV',
  'JTRC',
  'CM',
  'CRCOTN',
  'XPHB',
  'XDMG',
  'XMM',
  'EFA',
  'FRHOF',
  'FRD',
]);

const SOURCES_2024 = new Set([
  'XPHB',
  'XDMG',
  'XMM',
  'EFA',
  'FRHOF',
  'FRD',
  '2024',
]);

const SPELL_SCHOOL_MAP: Record<string, SpellSchool> = {
  A: 'abjuration',
  ABJURATION: 'abjuration',
  C: 'conjuration',
  CONJURATION: 'conjuration',
  D: 'divination',
  DIVINATION: 'divination',
  E: 'enchantment',
  ENCHANTMENT: 'enchantment',
  V: 'evocation',
  EVOCATION: 'evocation',
  I: 'illusion',
  ILLUSION: 'illusion',
  N: 'necromancy',
  NECROMANCY: 'necromancy',
  T: 'transmutation',
  TRANSMUTATION: 'transmutation',
};

const SKILL_NAME_MAP: Record<string, SkillKey> = {
  acrobatics: 'acrobatics',
  'animal handling': 'animalHandling',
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
  'sleight of hand': 'sleightOfHand',
  sleightofhand: 'sleightOfHand',
  stealth: 'stealth',
  survival: 'survival',
};

const ABILITY_SET = new Set<string>(ABILITY_KEYS);
const SKILL_SET = new Set<string>(SKILL_KEYS);

const DAMAGE_TYPE_MAP: Record<string, string> = {
  S: 'slashing',
  P: 'piercing',
  B: 'bludgeoning',
  A: 'acid',
  C: 'cold',
  F: 'fire',
  O: 'force',
  L: 'lightning',
  N: 'necrotic',
  I: 'poison',
  Y: 'psychic',
  R: 'radiant',
  T: 'thunder',
};

const WEAPON_PROPERTY_MAP: Record<string, string> = {
  A: 'Ammunition',
  F: 'Finesse',
  H: 'Heavy',
  L: 'Light',
  LD: 'Loading',
  R: 'Reach',
  S: 'Special',
  T: 'Thrown',
  '2H': 'Two-Handed',
  V: 'Versatile',
};

function isRecord(value: unknown): value is RawRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === 'string');
}

function titleCase(input: string): string {
  if (input.length === 0) {
    return input;
  }
  return input.charAt(0).toUpperCase() + input.slice(1);
}

function strip5eTags(input: string): string {
  return input.replace(/\{@([a-zA-Z0-9]+)\s+([^}]+)\}/g, (_match, rawTag: string, body: string) => {
    const tag = rawTag.toLowerCase();
    const parts = body.split('|');
    const first = (parts[0] ?? body).trim();
    if (tag === 'dc') {
      return (parts[1]?.trim() || `DC ${first}`).trim();
    }
    if (tag === 'd20' || tag === 'hit') {
      const display = (parts[1] ?? '').trim();
      if (display) return display;
      const n = Number.parseInt(first, 10);
      return Number.isNaN(n) ? first : n >= 0 ? `+${n}` : `${n}`;
    }
    if (tag === 'quickref') {
      return (parts[4]?.trim() || parts[3]?.trim() || first).trim();
    }
    if (
      tag === 'filter' ||
      tag === 'book' ||
      tag === 'adventure' ||
      tag === 'link' ||
      tag === '5etools' ||
      tag === 'note'
    ) {
      return first;
    }
    if (tag === 'classfeature') {
      return (parts[5]?.trim() || first).trim();
    }
    if (tag === 'subclassfeature') {
      return (parts[7]?.trim() || first).trim();
    }
    const third = (parts[2] ?? '').trim();
    if (third && !third.includes('=') && !/^\d+$/.test(third)) {
      return third;
    }
    return first;
  });
}

/**
 * Checks whether a 5e.tools source code belongs to the official WOTC 2014/2024 books.
 */
export function isOfficialWotcSource(source: string): boolean {
  const upper = source.trim().toUpperCase();
  if (upper.length === 0) {
    return false;
  }
  return (
    OFFICIAL_WOTC_SOURCES.has(upper) ||
    SOURCES_2024.has(upper) ||
    /^X[A-Z0-9]{2,}$/.test(upper)
  );
}

/**
 * Converts an arbitrary entity name or source tag into a URL- and ID-safe lowercase slug.
 */
export function slugify(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\+/g, ' plus ')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Maps a 5e.tools source code to `'2024'` or `'2014'`.
 */
export function detectEdition(source: string): Edition {
  const normalized = source.trim().toUpperCase();
  if (SOURCES_2024.has(normalized)) {
    return '2024';
  }
  return '2014';
}

function resolveRecordEdition(raw: RawRecord, source: string): Edition {
  if (typeof raw.edition === 'string') {
    const lower = raw.edition.trim().toLowerCase();
    if (lower === 'one' || lower === '2024') {
      return '2024';
    }
    if (lower === 'classic' || lower === '2014') {
      return '2014';
    }
  }
  return detectEdition(source);
}

/**
 * Builds a deterministic entity ID such as `fireball_xphb` or `champion_fighter_xphb`.
 */
export function makeEntityId(
  name: string,
  source: string,
  qualifier?: string,
): string {
  const parts = [slugify(name)];
  if (qualifier && qualifier.trim().length > 0) {
    parts.push(slugify(qualifier));
  }
  parts.push(slugify(source));
  return parts.filter((part) => part.length > 0).join('_');
}

function sanitizeTableRow(row: unknown): EntryNode[] | { type: 'row'; row: EntryNode[] } | null {
  if (Array.isArray(row)) {
    return row
      .map((cell) => sanitizeSingleEntryNode(cell))
      .filter((cell): cell is EntryNode => cell !== null);
  }
  if (isRecord(row) && row.type === 'row' && Array.isArray(row.row)) {
    return {
      type: 'row',
      row: row.row
        .map((cell) => sanitizeSingleEntryNode(cell))
        .filter((cell): cell is EntryNode => cell !== null),
    };
  }
  return null;
}

function sanitizeSingleEntryNode(item: unknown): EntryNode | null {
  if (typeof item === 'string') {
    return item;
  }
  if (typeof item === 'number' || typeof item === 'boolean') {
    return String(item);
  }
  const parsed = EntryNodeSchema.safeParse(item);
  if (parsed.success) {
    return parsed.data;
  }
  if (!isRecord(item) || typeof item.type !== 'string') {
    return null;
  }

  const copy: RawRecord = { ...item };
  if ('name' in copy && typeof copy.name !== 'string') {
    copy.name = copy.name === undefined || copy.name === null ? undefined : String(copy.name);
  }
  if ('entries' in copy) {
    copy.entries = normalizeEntryNodes(copy.entries);
  }
  if ('entry' in copy) {
    const sanitized = sanitizeSingleEntryNode(copy.entry);
    if (sanitized !== null) {
      copy.entry = sanitized;
    } else {
      delete copy.entry;
    }
  }
  if (copy.type === 'list' && Array.isArray(copy.items)) {
    copy.items = copy.items
      .map((listItem) => {
        if (isRecord(listItem) && listItem.type === 'item') {
          const itemCopy: RawRecord = {
            ...listItem,
            name: typeof listItem.name === 'string' ? listItem.name : String(listItem.name ?? ''),
          };
          if ('entry' in itemCopy) {
            const sub = sanitizeSingleEntryNode(itemCopy.entry);
            if (sub !== null) itemCopy.entry = sub;
            else delete itemCopy.entry;
          }
          if ('entries' in itemCopy) {
            itemCopy.entries = normalizeEntryNodes(itemCopy.entries);
          }
          return itemCopy;
        }
        return sanitizeSingleEntryNode(listItem);
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  }
  if (copy.type === 'table') {
    if (Array.isArray(copy.colLabels)) {
      copy.colLabels = copy.colLabels.map((label) =>
        typeof label === 'string' ? label : String(label ?? ''),
      );
    }
    if (Array.isArray(copy.colStyles)) {
      copy.colStyles = copy.colStyles.map((style) =>
        typeof style === 'string' ? style : String(style ?? ''),
      );
    }
    if (Array.isArray(copy.rows)) {
      copy.rows = copy.rows
        .map((row) => sanitizeTableRow(row))
        .filter((row): row is NonNullable<typeof row> => row !== null);
    }
  }
  if (
    (copy.type === 'abilityDc' || copy.type === 'abilityAttackMod') &&
    Array.isArray(copy.attributes)
  ) {
    copy.attributes = copy.attributes
      .map((attr) => toAbilityKey(attr))
      .filter((attr): attr is AbilityKey => attr !== null);
  }

  const reParsed = EntryNodeSchema.safeParse(copy);
  return reParsed.success ? reParsed.data : null;
}

/**
 * Validates and normalizes an unknown entries payload into an array of `EntryNode`.
 */
export function normalizeEntryNodes(rawEntries: unknown): EntryNode[] {
  if (typeof rawEntries === 'string') {
    return [rawEntries];
  }
  if (typeof rawEntries === 'number' || typeof rawEntries === 'boolean') {
    return [String(rawEntries)];
  }
  if (!Array.isArray(rawEntries)) {
    return [];
  }
  const nodes: EntryNode[] = [];
  for (const item of rawEntries) {
    const sanitized = sanitizeSingleEntryNode(item);
    if (sanitized !== null) {
      nodes.push(sanitized);
    }
  }
  return nodes;
}

function toAbilityKey(value: unknown): AbilityKey | null {
  if (typeof value !== 'string') {
    return null;
  }
  const lower = value.trim().toLowerCase();
  return ABILITY_SET.has(lower) ? (lower as AbilityKey) : null;
}

function toSkillKey(value: unknown): SkillKey | null {
  if (typeof value !== 'string') {
    return null;
  }
  const raw = value.trim();
  if (SKILL_SET.has(raw)) {
    return raw as SkillKey;
  }
  return SKILL_NAME_MAP[raw.toLowerCase()] ?? null;
}

function normalizeSpellSchool(raw: unknown): SpellSchool {
  if (typeof raw === 'string') {
    const mapped = SPELL_SCHOOL_MAP[raw.trim().toUpperCase()];
    if (mapped) {
      return mapped;
    }
  }
  return 'evocation';
}

function formatSpellTime(raw: RawRecord): string {
  if (typeof raw.castingTime === 'string' && raw.castingTime.trim().length > 0) {
    return raw.castingTime;
  }
  if (!Array.isArray(raw.time) || raw.time.length === 0) {
    return '1 action';
  }
  const first = raw.time[0];
  if (!isRecord(first)) {
    return '1 action';
  }
  const num = asNumber(first.number) ?? 1;
  const rawUnit = asString(first.unit, 'action').trim() || 'action';
  const unit = rawUnit === 'bonus' ? 'bonus action' : rawUnit;
  const condition = asString(first.condition);
  const unitLabel =
    num === 1
      ? unit
      : unit.endsWith('s')
        ? unit
        : `${unit}s`;
  return condition ? `${num} ${unitLabel}, ${condition}` : `${num} ${unitLabel}`;
}

function formatSpellRange(raw: RawRecord): string {
  if (typeof raw.range === 'string' && raw.range.trim().length > 0) {
    return raw.range;
  }
  if (!isRecord(raw.range)) {
    return 'Self';
  }
  const rangeType = asString(raw.range.type, 'point');
  if (rangeType === 'special') {
    return 'Special';
  }
  const distance = isRecord(raw.range.distance) ? raw.range.distance : null;
  if (!distance) {
    return titleCase(rangeType);
  }
  const distType = asString(distance.type, 'feet');
  const amount = asNumber(distance.amount);
  if (
    distType === 'self' ||
    distType === 'touch' ||
    distType === 'sight' ||
    distType === 'unlimited'
  ) {
    if (rangeType !== 'point') {
      const inner = amount !== undefined ? `${amount} ${distType}` : distType;
      return `Self (${inner})`;
    }
    return titleCase(distType);
  }
  const base = amount !== undefined ? `${amount} ${distType}` : titleCase(distType);
  if (rangeType === 'point') {
    return base;
  }
  return `Self (${base} ${rangeType})`;
}

function formatSpellDuration(raw: RawRecord): { duration: string; concentration: boolean } {
  if (typeof raw.duration === 'string') {
    return {
      duration: raw.duration,
      concentration: raw.concentration === true,
    };
  }
  if (!Array.isArray(raw.duration) || raw.duration.length === 0) {
    return { duration: 'Instantaneous', concentration: false };
  }
  const first = raw.duration[0];
  if (!isRecord(first)) {
    return { duration: 'Instantaneous', concentration: false };
  }
  const concentration = first.concentration === true;
  const durType = asString(first.type, 'instant');
  if (durType === 'instant') {
    return { duration: 'Instantaneous', concentration };
  }
  if (durType === 'permanent') {
    return { duration: 'Until dispelled', concentration };
  }
  if (durType === 'special') {
    return { duration: 'Special', concentration };
  }
  if (durType === 'timed' && isRecord(first.duration)) {
    const amount = asNumber(first.duration.amount) ?? 1;
    const unit = asString(first.duration.type, 'minute');
    const unitLabel = amount === 1 ? unit : unit.endsWith('s') ? unit : `${unit}s`;
    const base = `${amount} ${unitLabel}`;
    return {
      duration: concentration ? `Concentration, up to ${base}` : base,
      concentration,
    };
  }
  return { duration: 'Instantaneous', concentration };
}

function normalizeSpellComponents(raw: unknown): {
  verbal: boolean;
  somatic: boolean;
  material?: string;
} {
  if (!isRecord(raw)) {
    return { verbal: false, somatic: false };
  }
  if (typeof raw.verbal === 'boolean' || typeof raw.somatic === 'boolean') {
    return {
      verbal: raw.verbal === true,
      somatic: raw.somatic === true,
      material: typeof raw.material === 'string' ? raw.material : undefined,
    };
  }
  let material: string | undefined;
  if (typeof raw.m === 'string') {
    material = raw.m;
  } else if (isRecord(raw.m)) {
    material = typeof raw.m.text === 'string' ? raw.m.text : 'a material component';
  } else if (raw.m === true) {
    material = 'a material component';
  }
  return {
    verbal: raw.v === true,
    somatic: raw.s === true,
    material,
  };
}

function extractSpellClasses(
  raw: RawRecord,
  classLookup?: Map<string, string[]>,
  includeVariantClasses = false,
): string[] {
  const names = new Set<string>();

  if (Array.isArray(raw.classes)) {
    for (const cls of asStringArray(raw.classes)) {
      if (cls.trim().length > 0) names.add(cls.trim());
    }
  } else if (isRecord(raw.classes)) {
    const listKeys = includeVariantClasses
      ? (['fromClassList', 'fromClassListVariant'] as const)
      : (['fromClassList'] as const);
    for (const listKey of listKeys) {
      const list = raw.classes[listKey];
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (isRecord(item) && typeof item.name === 'string' && item.name.trim().length > 0) {
          names.add(item.name.trim());
        }
      }
    }
  }

  for (const cls of asStringArray(raw._sourceClasses)) {
    if (cls.trim().length > 0) {
      names.add(cls.trim());
    }
  }
  if (includeVariantClasses) {
    for (const cls of asStringArray(raw._sourceVariantClasses)) {
      if (cls.trim().length > 0) {
        names.add(cls.trim());
      }
    }
  }

  const spellName = asString(raw.name);
  const source = asString(raw.source, 'PHB');
  if (classLookup && spellName) {
    const lookup = classLookup.get(`${spellName.toLowerCase()}|${source.toLowerCase()}`);
    if (lookup) {
      for (const cls of lookup) {
        names.add(cls);
      }
    }
  }
  return Array.from(names);
}

/**
 * Normalizes a raw 5e.tools spell object into a validated `CompendiumSpell`.
 */
export function normalizeSpell(
  raw: RawRecord,
  classLookup?: Map<string, string[]>,
  includeVariantClasses = false,
): CompendiumSpell {
  const name = asString(raw.name, 'Unnamed Spell');
  const source = asString(raw.source, 'PHB');
  const edition = resolveRecordEdition(raw, source);
  const { duration, concentration } = formatSpellDuration(raw);
  const meta = isRecord(raw.meta) ? raw.meta : null;
  const ritual = raw.ritual === true || meta?.ritual === true;

  const damageInflict = asStringArray(raw.damageInflict);
  const savingThrow = Array.isArray(raw.savingThrow)
    ? raw.savingThrow
        .map((val) => toAbilityKey(val))
        .filter((val): val is AbilityKey => val !== null)
    : undefined;
  const spellAttack = Array.isArray(raw.spellAttack)
    ? raw.spellAttack.filter((v): v is 'M' | 'R' => v === 'M' || v === 'R')
    : undefined;

  const tagSet = new Set<string>(asStringArray(raw.tags));
  for (const dmg of damageInflict) {
    tagSet.add(dmg);
  }
  for (const cond of asStringArray(raw.conditionInflict)) {
    tagSet.add(cond);
  }
  if (ritual) {
    tagSet.add('ritual');
  }
  if (concentration) {
    tagSet.add('concentration');
  }
  if (Array.isArray(raw.miscTags)) {
    for (const tag of asStringArray(raw.miscTags)) {
      if (tag === 'HL') tagSet.add('healing');
      else if (tag === 'SGT') tagSet.add('sight');
      else if (tag === 'TP') tagSet.add('teleport');
      else tagSet.add(tag.toLowerCase());
    }
  }

  const higherLevel = normalizeEntryNodes(raw.higherLevel ?? raw.entriesHigherLevel);

  return CompendiumSpellSchema.parse({
    id: asString(raw.id) || makeEntityId(name, source),
    name,
    source,
    edition,
    entries: normalizeEntryNodes(raw.entries),
    level: Math.min(9, Math.max(0, Math.trunc(asNumber(raw.level) ?? 0))),
    school: normalizeSpellSchool(raw.school),
    castingTime: formatSpellTime(raw),
    range: formatSpellRange(raw),
    components: normalizeSpellComponents(raw.components),
    duration,
    concentration,
    ritual,
    classes: extractSpellClasses(raw, classLookup, includeVariantClasses),
    tags: Array.from(tagSet),
    higherLevel: higherLevel.length > 0 ? higherLevel : undefined,
    damageInflict: damageInflict.length > 0 ? damageInflict : undefined,
    savingThrow: savingThrow && savingThrow.length > 0 ? savingThrow : undefined,
    spellAttack: spellAttack && spellAttack.length > 0 ? spellAttack : undefined,
  });
}

function normalizeCasterProgression(raw: unknown): CasterProgression | undefined {
  if (typeof raw !== 'string') {
    return undefined;
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'full') return 'full';
  if (normalized === '1/2' || normalized === 'half' || normalized === 'artificer') {
    return 'half';
  }
  if (normalized === '1/3' || normalized === 'third') return 'third';
  if (normalized === 'pact') return 'pact';
  if (normalized === 'none') return 'none';
  return undefined;
}

function extractProficiencyStrings(rawList: unknown): string[] {
  if (!Array.isArray(rawList)) {
    return [];
  }
  const out: string[] = [];
  for (const item of rawList) {
    if (typeof item === 'string') {
      out.push(strip5eTags(item));
    } else if (isRecord(item)) {
      if (typeof item.full === 'string') {
        out.push(strip5eTags(item.full));
      } else if (typeof item.proficiency === 'string') {
        out.push(strip5eTags(item.proficiency));
      } else if (isRecord(item.choose) && Array.isArray(item.choose.from)) {
        const count = asNumber(item.choose.count) ?? 1;
        const from = asStringArray(item.choose.from).map(strip5eTags);
        if (from.length > 0) {
          out.push(`Choose ${count}: ${from.join(', ')}`);
        }
      }
    }
  }
  return out;
}

function extractSkillChoices(rawSkills: unknown): { count: number; from: SkillKey[] } {
  if (isRecord(rawSkills) && Array.isArray(rawSkills.from) && typeof rawSkills.count === 'number') {
    const from = rawSkills.from
      .map((s) => toSkillKey(s))
      .filter((s): s is SkillKey => s !== null);
    return { count: Math.max(0, Math.trunc(rawSkills.count)), from };
  }
  if (Array.isArray(rawSkills) && rawSkills.length > 0) {
    const first = rawSkills[0];
    if (isRecord(first)) {
      if (isRecord(first.choose)) {
        const count = Math.max(0, Math.trunc(asNumber(first.choose.count) ?? 2));
        const from = asStringArray(first.choose.from)
          .map((s) => toSkillKey(s))
          .filter((s): s is SkillKey => s !== null);
        return { count, from };
      }
      if (typeof first.any === 'number') {
        return {
          count: Math.max(0, Math.trunc(first.any)),
          from: [...SKILL_KEYS],
        };
      }
    }
  }
  return { count: 2, from: [] };
}

const EQUIPMENT_TYPE_LABELS: Readonly<Record<string, string>> = {
  focusSpellcastingArcane: 'Orb',
  focusSpellcastingHoly: 'Amulet',
  focusSpellcastingDruidic: 'Sprig of Mistletoe',
  instrumentMusical: 'Lute',
  setGaming: 'Dice Set',
  toolArtisan: "Carpenter's Tools",
  weaponMartial: 'Longsword',
  weaponMartialMelee: 'Longsword',
  weaponSimple: 'Quarterstaff',
  weaponSimpleMelee: 'Mace',
};

function formatEquipmentEntry(entry: unknown): string | null {
  if (typeof entry === 'string') {
    const rawStr = entry.trim();
    if (!rawStr) return null;
    if (rawStr.includes('|') && !rawStr.includes('{@')) {
      const baseName = rawStr.split('|')[0]?.trim() ?? '';
      return baseName.length > 0 ? titleCase(baseName) : null;
    }
    const cleaned = strip5eTags(rawStr).trim();
    return cleaned.length > 0 ? cleaned : null;
  }
  if (!isRecord(entry)) {
    return null;
  }
  const qty = asNumber(entry.quantity);
  const prefix = qty !== undefined && qty > 1 ? `${qty}x ` : '';
  if (typeof entry.displayName === 'string' && entry.displayName.trim().length > 0) {
    return `${prefix}${strip5eTags(entry.displayName.trim())}`;
  }
  if (typeof entry.special === 'string' && entry.special.trim().length > 0) {
    return `${prefix}${strip5eTags(entry.special.trim())}`;
  }
  if (typeof entry.item === 'string' && entry.item.trim().length > 0) {
    const itemName = entry.item.split('|')[0] ?? entry.item;
    return `${prefix}${titleCase(strip5eTags(itemName.trim()))}`;
  }
  if (typeof entry.equipmentType === 'string' && entry.equipmentType.trim().length > 0) {
    const mapped = EQUIPMENT_TYPE_LABELS[entry.equipmentType.trim()];
    if (mapped) {
      return `${prefix}${mapped}`;
    }
  }
  const valueCp = asNumber(entry.value);
  if (valueCp !== undefined && valueCp > 0) {
    if (valueCp >= 100 && valueCp % 100 === 0) {
      return `${valueCp / 100} gp`;
    }
    if (valueCp >= 10 && valueCp % 10 === 0) {
      return `${valueCp / 10} sp`;
    }
    return `${valueCp} cp`;
  }
  return null;
}

function formatCoinValueCp(valueCp: number): string {
  if (valueCp >= 100 && valueCp % 100 === 0) {
    return `${valueCp / 100} gp`;
  }
  if (valueCp >= 10 && valueCp % 10 === 0) {
    return `${valueCp / 10} sp`;
  }
  return `${valueCp} cp`;
}

function formatEquipmentEntries(entry: unknown): string[] {
  const out: string[] = [];
  const primary = formatEquipmentEntry(entry);
  if (primary) {
    out.push(primary);
  }
  if (isRecord(entry)) {
    const containsValue = asNumber(entry.containsValue);
    if (containsValue !== undefined && containsValue > 0) {
      out.push(formatCoinValueCp(containsValue));
    }
  }
  return out;
}

function collectDefaultChoiceGroupItems(groupList: readonly unknown[]): string[] {
  const items: string[] = [];
  for (const entry of groupList) {
    if (typeof entry === 'string') {
      items.push(...formatEquipmentEntries(entry));
      continue;
    }
    if (!isRecord(entry)) {
      continue;
    }

    // In 5e.tools startingEquipment / defaultData, `_` is mandatory and `A`/`a` vs `B`/`b`
    // are mutually exclusive starting packages. Always pick `_` plus the primary `A`/`a` kit
    // (never merging `B` gold-only alternatives into Option A!).
    let handledGroup = false;
    if (Array.isArray(entry._)) {
      handledGroup = true;
      for (const sub of entry._) {
        items.push(...formatEquipmentEntries(sub));
      }
    }
    const primaryChoice = Array.isArray(entry.A)
      ? entry.A
      : Array.isArray(entry.a)
        ? entry.a
        : null;
    if (primaryChoice) {
      handledGroup = true;
      for (const sub of primaryChoice) {
        items.push(...formatEquipmentEntries(sub));
      }
    }

    if (handledGroup) {
      continue;
    }

    // Check if there are other custom array keys (excluding B/b/C/c alternatives)
    let handledOtherArray = false;
    for (const [key, val] of Object.entries(entry)) {
      if (key === 'B' || key === 'b' || key === 'C' || key === 'c') {
        continue;
      }
      if (Array.isArray(val)) {
        handledOtherArray = true;
        for (const sub of val) {
          items.push(...formatEquipmentEntries(sub));
        }
      }
    }

    if (!handledOtherArray) {
      items.push(...formatEquipmentEntries(entry));
    }
  }
  return items;
}

function extractStartingEquipment(raw: RawRecord): string[] {
  if (Array.isArray(raw.startingEquipment) && raw.startingEquipment.every((v) => typeof v === 'string')) {
    return asStringArray(raw.startingEquipment).map(strip5eTags);
  }
  if (isRecord(raw.startingEquipment)) {
    if (Array.isArray(raw.startingEquipment.defaultData)) {
      const fromData = collectDefaultChoiceGroupItems(raw.startingEquipment.defaultData);
      if (fromData.length > 0) {
        return fromData;
      }
    }
    if (Array.isArray(raw.startingEquipment.default)) {
      return asStringArray(raw.startingEquipment.default).map(strip5eTags);
    }
  }
  if (Array.isArray(raw.startingEquipment)) {
    return collectDefaultChoiceGroupItems(raw.startingEquipment);
  }
  return [];
}

const SRD_2024_SIMPLE_MELEE_WEAPONS = [
  'Club',
  'Dagger',
  'Greatclub',
  'Handaxe',
  'Javelin',
  'Light Hammer',
  'Mace',
  'Quarterstaff',
  'Sickle',
  'Spear',
];

const SRD_2024_SIMPLE_WEAPONS = [
  ...SRD_2024_SIMPLE_MELEE_WEAPONS,
  'Dart',
  'Light Crossbow',
  'Shortbow',
  'Sling',
];

const SRD_2024_MARTIAL_MELEE_WEAPONS = [
  'Battleaxe',
  'Flail',
  'Glaive',
  'Greataxe',
  'Greatsword',
  'Halberd',
  'Lance',
  'Longsword',
  'Maul',
  'Morningstar',
  'Pike',
  'Rapier',
  'Scimitar',
  'Shortsword',
  'Trident',
  'Warhammer',
  'War Pick',
  'Whip',
];

const SRD_2024_MARTIAL_WEAPONS = [
  ...SRD_2024_MARTIAL_MELEE_WEAPONS,
  'Blowgun',
  'Hand Crossbow',
  'Heavy Crossbow',
  'Longbow',
  'Musket',
  'Pistol',
];

const SRD_2024_MELEE_WEAPONS = [
  ...SRD_2024_SIMPLE_MELEE_WEAPONS,
  ...SRD_2024_MARTIAL_MELEE_WEAPONS,
];

const SRD_2024_ROGUE_MASTERY_WEAPONS = [
  ...SRD_2024_SIMPLE_WEAPONS,
  'Rapier',
  'Scimitar',
  'Shortsword',
  'Whip',
  'Hand Crossbow',
];

const SRD_2024_FIGHTING_STYLES = [
  'Archery',
  'Defense',
  'Great Weapon Fighting',
  'Two-Weapon Fighting',
];

interface FeatureNormalizeOptions {
  rawFeatsByKey?: ReadonlyMap<string, RawRecord>;
  rawOptionalFeaturesByKey?: ReadonlyMap<string, RawRecord>;
  srdOnly?: boolean;
  filterOfficialOnly?: boolean;
}

function collectDynamicFightingStyles(
  className: string,
  edition: Edition,
  options?: FeatureNormalizeOptions,
): string[] | null {
  if (options?.srdOnly) return null;
  const clsLower = className.trim().toLowerCase();

  if (edition === '2024' && options?.rawFeatsByKey && options.rawFeatsByKey.size > 0) {
    const allowedCats = new Set<string>(['FS']);
    if (clsLower === 'paladin') allowedCats.add('FS:P');
    if (clsLower === 'ranger') allowedCats.add('FS:R');
    const names = new Set<string>();
    for (const feat of options.rawFeatsByKey.values()) {
      const src = asString(feat.source);
      if (resolveRecordEdition(feat, src) !== '2024') continue;
      const cat = typeof feat.category === 'string' ? feat.category.trim().toUpperCase() : '';
      if (allowedCats.has(cat)) {
        const name = asString(feat.name).trim();
        if (name) names.add(name);
      }
    }
    if (names.size > 0) {
      return Array.from(names).sort((a, b) => a.localeCompare(b));
    }
  }

  if (
    edition === '2014' &&
    options?.rawOptionalFeaturesByKey &&
    options.rawOptionalFeaturesByKey.size > 0
  ) {
    const targetTag =
      clsLower === 'paladin'
        ? 'FS:P'
        : clsLower === 'ranger'
          ? 'FS:R'
          : clsLower === 'bard'
            ? 'FS:B'
            : 'FS:F';
    const names = new Set<string>();
    for (const opt of options.rawOptionalFeaturesByKey.values()) {
      const fTypes = Array.isArray(opt.featureType)
        ? opt.featureType.filter((t): t is string => typeof t === 'string')
        : [];
      if (fTypes.some((t) => t.trim().toUpperCase() === targetTag)) {
        const name = asString(opt.name).trim();
        if (name) names.add(name);
      }
    }
    if (names.size > 0) {
      return Array.from(names).sort((a, b) => a.localeCompare(b));
    }
  }

  return null;
}

function synthesizeClassFeatureChoiceSpec(
  classId: string,
  className: string,
  edition: Edition,
  featureName: string,
  level: number,
  options?: FeatureNormalizeOptions,
): FeatureEntry['choiceSpec'] | undefined {
  const clsLower = className.trim().toLowerCase();
  const featLower = featureName.trim().toLowerCase();

  if (featLower === 'fighting style') {
    const dynamicStyles = collectDynamicFightingStyles(className, edition, options);
    let from: string[];
    if (dynamicStyles) {
      from = dynamicStyles;
    } else if (edition === '2024') {
      if (clsLower === 'paladin') {
        from = [...SRD_2024_FIGHTING_STYLES, 'Blessed Warrior'];
      } else if (clsLower === 'ranger') {
        from = [...SRD_2024_FIGHTING_STYLES, 'Druidic Warrior'];
      } else {
        from = [...SRD_2024_FIGHTING_STYLES];
      }
    } else if (clsLower === 'paladin') {
      from = ['Defense', 'Dueling', 'Great Weapon Fighting', 'Protection'];
    } else if (clsLower === 'ranger') {
      from = ['Archery', 'Defense', 'Dueling', 'Two-Weapon Fighting'];
    } else {
      from = [
        'Archery',
        'Defense',
        'Dueling',
        'Great Weapon Fighting',
        'Protection',
        'Two-Weapon Fighting',
      ];
    }
    return {
      id: `${classId}_fighting_style_l${level}`,
      label: 'Fighting Style',
      kind: 'fightingStyle',
      count: 1,
      from,
      requiredLevel: level,
    };
  }

  if (featLower === 'expertise') {
    return {
      id: `${classId}_expertise_l${level}`,
      label: `Expertise (Lv. ${level})`,
      kind: 'expertise',
      count: 2,
      requiredLevel: level,
    };
  }

  if (edition === '2024' && clsLower === 'ranger' && featLower === 'deft explorer' && level === 2) {
    return {
      id: `${classId}_deft_explorer_expertise_l2`,
      label: 'Deft Explorer (Expertise)',
      kind: 'expertise',
      count: 1,
      requiredLevel: 2,
    };
  }

  if (edition === '2024' && clsLower === 'wizard' && featLower === 'scholar' && level === 2) {
    return {
      id: `${classId}_scholar_expertise_l2`,
      label: 'Scholar (Expertise)',
      kind: 'expertise',
      count: 1,
      from: ['arcana', 'history', 'investigation', 'medicine', 'nature', 'religion'],
      requiredLevel: 2,
    };
  }

  if (edition === '2024' && featLower === 'weapon mastery' && level === 1) {
    const count = clsLower === 'fighter' ? 3 : 2;
    const from =
      clsLower === 'barbarian'
        ? SRD_2024_MELEE_WEAPONS
        : clsLower === 'rogue'
          ? SRD_2024_ROGUE_MASTERY_WEAPONS
          : [...SRD_2024_SIMPLE_WEAPONS, ...SRD_2024_MARTIAL_WEAPONS];
    return {
      id: `${classId}_weapon_mastery_l1`,
      label: 'Weapon Mastery',
      kind: 'weaponMastery',
      count,
      from,
      requiredLevel: 1,
    };
  }

  if (edition === '2024' && clsLower === 'cleric' && featLower === 'divine order' && level === 1) {
    return {
      id: `${classId}_divine_order_l1`,
      label: 'Divine Order',
      kind: 'featureOption',
      count: 1,
      from: ['Protector', 'Thaumaturge'],
      requiredLevel: 1,
    };
  }

  if (edition === '2024' && clsLower === 'druid' && featLower === 'primal order' && level === 1) {
    return {
      id: `${classId}_primal_order_l1`,
      label: 'Primal Order',
      kind: 'featureOption',
      count: 1,
      from: ['Magician', 'Warden'],
      requiredLevel: 1,
    };
  }

  if (edition === '2024' && clsLower === 'cleric' && featLower === 'blessed strikes' && level === 7) {
    return {
      id: `${classId}_blessed_strikes_l7`,
      label: 'Blessed Strikes',
      kind: 'featureOption',
      count: 1,
      from: ['Divine Strike', 'Potent Spellcasting'],
      requiredLevel: 7,
    };
  }

  if (edition === '2024' && clsLower === 'druid' && featLower === 'elemental fury' && level === 7) {
    return {
      id: `${classId}_elemental_fury_l7`,
      label: 'Elemental Fury',
      kind: 'featureOption',
      count: 1,
      from: ['Potent Spellcasting', 'Primal Strike'],
      requiredLevel: 7,
    };
  }

  if (edition === '2014' && clsLower === 'warlock' && featLower === 'pact boon' && level === 3) {
    return {
      id: `${classId}_pact_boon_l3`,
      label: 'Pact Boon',
      kind: 'featureOption',
      count: 1,
      from: ['Pact of the Chain', 'Pact of the Blade', 'Pact of the Tome'],
      requiredLevel: 3,
    };
  }

  return undefined;
}

function synthesizeSubclassFeatureChoiceSpec(
  subclassId: string,
  shortName: string,
  edition: Edition,
  featureName: string,
  level: number,
  options?: FeatureNormalizeOptions,
): FeatureEntry['choiceSpec'] | undefined {
  const subLower = shortName.trim().toLowerCase();
  const featLower = featureName.trim().toLowerCase();

  if (subLower === 'land' && edition === '2014' && featLower === 'circle spells' && level === 2) {
    return {
      id: `${subclassId}_land_l2`,
      label: 'Circle of the Land Terrain',
      kind: 'featureOption',
      count: 1,
      from: ['Arctic', 'Coast', 'Desert', 'Forest', 'Grassland', 'Mountain', 'Swamp', 'Underdark'],
      requiredLevel: 2,
    };
  }

  if (
    subLower === 'land' &&
    edition === '2024' &&
    featLower === 'circle of the land spells' &&
    level === 3
  ) {
    return {
      id: `${subclassId}_land_l3`,
      label: 'Circle of the Land Terrain',
      kind: 'featureOption',
      count: 1,
      from: ['Arid Land', 'Polar Land', 'Temperate Land', 'Tropical Land'],
      requiredLevel: 3,
    };
  }

  if (subLower === 'champion' && featLower === 'additional fighting style') {
    const dynamicStyles = collectDynamicFightingStyles('Fighter', edition, options);
    return {
      id: `${subclassId}_additional_fighting_style_l${level}`,
      label: 'Additional Fighting Style',
      kind: 'fightingStyle',
      count: 1,
      from:
        dynamicStyles ??
        (edition === '2024'
          ? [...SRD_2024_FIGHTING_STYLES]
          : [
              'Archery',
              'Defense',
              'Dueling',
              'Great Weapon Fighting',
              'Protection',
              'Two-Weapon Fighting',
            ]),
      requiredLevel: level,
    };
  }

  if (subLower === 'hunter') {
    if (featLower === "hunter's prey" && level === 3) {
      return {
        id: `${subclassId}_hunters_prey_l3`,
        label: "Hunter's Prey",
        kind: 'featureOption',
        count: 1,
        from:
          edition === '2024'
            ? ['Colossus Slayer', 'Horde Breaker']
            : ['Colossus Slayer', 'Giant Killer', 'Horde Breaker'],
        requiredLevel: 3,
      };
    }
    if (featLower === 'defensive tactics' && level === 7) {
      return {
        id: `${subclassId}_defensive_tactics_l7`,
        label: 'Defensive Tactics',
        kind: 'featureOption',
        count: 1,
        from:
          edition === '2024'
            ? ['Escape the Horde', 'Multiattack Defense']
            : ['Escape the Horde', 'Multiattack Defense', 'Steel Will'],
        requiredLevel: 7,
      };
    }
    if (edition === '2014' && featLower === 'multiattack' && level === 11) {
      return {
        id: `${subclassId}_multiattack_l11`,
        label: 'Multiattack',
        kind: 'featureOption',
        count: 1,
        from: ['Volley', 'Whirlwind Attack'],
        requiredLevel: 11,
      };
    }
    if (edition === '2014' && featLower === "superior hunter's defense" && level === 15) {
      return {
        id: `${subclassId}_superior_hunters_defense_l15`,
        label: "Superior Hunter's Defense",
        kind: 'featureOption',
        count: 1,
        from: ['Evasion', 'Stand Against the Tide', 'Uncanny Dodge'],
        requiredLevel: 15,
      };
    }
  }

  return undefined;
}

function normalizeFeaturesByLevel(
  rawFeaturesByLevel: unknown,
  rawFeatureArray: RawRecord[],
  classOrSubPrefix: string,
  classContext?: { className: string; edition: Edition },
  subclassContext?: { shortName: string; edition: Edition },
  options?: FeatureNormalizeOptions,
): Record<string, FeatureEntry[]> {
  if (isRecord(rawFeaturesByLevel)) {
    const out: Record<string, FeatureEntry[]> = {};
    for (const [lvl, list] of Object.entries(rawFeaturesByLevel)) {
      if (Array.isArray(list)) {
        out[lvl] = list
          .filter(isRecord)
          .map((item) => {
            const name = asString(item.name, 'Feature');
            const level = Math.min(20, Math.max(1, Math.trunc(asNumber(item.level) ?? (Number(lvl) || 1))));
            const explicitSpec = isRecord(item.choiceSpec)
              ? (item.choiceSpec as FeatureEntry['choiceSpec'])
              : undefined;
            return {
              id: asString(item.id) || `${classOrSubPrefix}_${slugify(name)}_l${lvl}`,
              name,
              level,
              entries: normalizeEntryNodes(item.entries),
              choiceSpec:
                explicitSpec ??
                (classContext
                  ? synthesizeClassFeatureChoiceSpec(
                      classOrSubPrefix,
                      classContext.className,
                      classContext.edition,
                      name,
                      level,
                      options,
                    )
                  : subclassContext
                    ? synthesizeSubclassFeatureChoiceSpec(
                        classOrSubPrefix,
                        subclassContext.shortName,
                        subclassContext.edition,
                        name,
                        level,
                        options,
                      )
                    : undefined),
            };
          });
      }
    }
    return out;
  }

  const out: Record<string, FeatureEntry[]> = {};
  for (const feat of rawFeatureArray) {
    const name = asString(feat.name);
    const level = Math.min(20, Math.max(1, Math.trunc(asNumber(feat.level) ?? 1)));
    if (!name) continue;
    const key = String(level);
    const list = out[key] ?? [];
    const explicitSpec = isRecord(feat.choiceSpec)
      ? (feat.choiceSpec as FeatureEntry['choiceSpec'])
      : undefined;
    list.push({
      id: `${classOrSubPrefix}_${slugify(name)}_l${level}`,
      name,
      level,
      entries: normalizeEntryNodes(feat.entries),
      choiceSpec:
        explicitSpec ??
        (classContext
          ? synthesizeClassFeatureChoiceSpec(
              classOrSubPrefix,
              classContext.className,
              classContext.edition,
              name,
              level,
              options,
            )
          : subclassContext
            ? synthesizeSubclassFeatureChoiceSpec(
                classOrSubPrefix,
                subclassContext.shortName,
                subclassContext.edition,
                name,
                level,
                options,
              )
            : undefined),
    });
    out[key] = list;
  }
  return out;
}

function inferDefaultSubclassLevel(className: string, edition: Edition): number {
  if (edition === '2024') {
    return 3;
  }
  const lower = className.trim().toLowerCase();
  if (lower === 'cleric' || lower === 'sorcerer' || lower === 'warlock') {
    return 1;
  }
  if (lower === 'druid' || lower === 'wizard') {
    return 2;
  }
  return 3;
}

function expandSharedRefNodes(
  node: unknown,
  edition: Edition,
  options?: FeatureNormalizeOptions,
  visitedOptional = new Set<string>(),
): unknown {
  const rawFeatsByKey = options?.rawFeatsByKey;
  const rawOptionalFeaturesByKey = options?.srdOnly ? undefined : options?.rawOptionalFeaturesByKey;
  const srdOnly = options?.srdOnly ?? false;

  if (Array.isArray(node)) {
    return node
      .map((child) => expandSharedRefNodes(child, edition, options, visitedOptional))
      .filter((child) => child !== null && child !== undefined);
  }
  if (!isRecord(node)) {
    return node;
  }
  if (node.type === 'refOptionalfeature' && typeof node.optionalfeature === 'string') {
    const parts = node.optionalfeature.split('|');
    const optName = (parts[0] ?? '').trim().toLowerCase();
    const explicitSrc = parts[1]?.trim();
    if (options?.filterOfficialOnly && explicitSrc && !isOfficialWotcSource(explicitSrc)) {
      return null;
    }
    if (!srdOnly && rawOptionalFeaturesByKey) {
      const optSrc = (explicitSrc && explicitSrc.length > 0
        ? explicitSrc
        : edition === '2024'
          ? 'XPHB'
          : 'PHB'
      )
        .trim()
        .toLowerCase();
      const lookupKey = `${optName}|${optSrc}`;
      if (optName && !visitedOptional.has(lookupKey)) {
        const rawOpt =
          rawOptionalFeaturesByKey.get(lookupKey) ??
          rawOptionalFeaturesByKey.get(`${optName}|${edition}`) ??
          rawOptionalFeaturesByKey.get(`${optName}|*`);
        if (rawOpt) {
          const nextVisited = new Set(visitedOptional);
          nextVisited.add(lookupKey);
          return {
            type: 'entries',
            name: asString(rawOpt.name, parts[0] ?? 'Optional Feature'),
            entries: expandSharedRefNodes(rawOpt.entries ?? [], edition, options, nextVisited),
          };
        }
      }
    }
    const resolved = resolveSrdOptionalFeature(node.optionalfeature, edition);
    if (resolved) {
      return {
        type: 'entries',
        name: resolved.name,
        entries: resolved.entries,
      };
    }
    return srdOnly || options?.filterOfficialOnly ? null : node;
  }
  if (node.type === 'refFeat' && typeof node.feat === 'string') {
    const parts = node.feat.split('|');
    const explicitSrc = parts[1]?.trim();
    if (options?.filterOfficialOnly && explicitSrc && !isOfficialWotcSource(explicitSrc)) {
      return null;
    }
    const featName = (parts[0] ?? '').trim().toLowerCase();
    const featSource = (explicitSrc && explicitSrc.length > 0
      ? explicitSrc
      : edition === '2024'
        ? 'XPHB'
        : 'PHB'
    )
      .trim()
      .toLowerCase();
    const resolved =
      rawFeatsByKey?.get(`${featName}|${featSource}`) ??
      rawFeatsByKey?.get(`${featName}|*`);
    if (resolved) {
      return {
        type: 'entries',
        name: asString(resolved.name, parts[0] ?? 'Feat'),
        entries: expandSharedRefNodes(resolved.entries ?? [], edition, options, visitedOptional),
      };
    }
    return srdOnly || options?.filterOfficialOnly ? null : node;
  }
  const copy: RawRecord = {};
  for (const [k, v] of Object.entries(node)) {
    copy[k] = expandSharedRefNodes(v, edition, options, visitedOptional);
  }
  return copy;
}

function matchClassFeaturesForClass(
  raw: RawRecord,
  className: string,
  classSource: string,
  edition: Edition,
  classFeatures: RawRecord[],
  options?: FeatureNormalizeOptions,
): RawRecord[] {
  const srdOnly = options?.srdOnly ?? false;
  const byFullKey = new Map<string, RawRecord>();
  const bySimpleKey = new Map<string, RawRecord>();

  for (const feat of classFeatures) {
    const fName = asString(feat.name).trim().toLowerCase();
    const fClass = asString(feat.className).trim().toLowerCase();
    const fClassSrc = asString(feat.classSource, classSource).trim().toLowerCase();
    const fLevel = Math.trunc(asNumber(feat.level) ?? 1);
    const fSrc = asString(feat.source, fClassSrc).trim().toLowerCase();
    if (!fName || !fClass) continue;
    byFullKey.set(`${fName}|${fClass}|${fClassSrc}|${fLevel}|${fSrc}`, feat);
    const simpleKey = `${fName}|${fClass}|${fClassSrc}|${fLevel}`;
    if (!bySimpleKey.has(simpleKey)) {
      bySimpleKey.set(simpleKey, feat);
    }
  }

  const expandRefNodes = (node: unknown, visited: Set<string>): unknown => {
    if (Array.isArray(node)) {
      return node
        .map((child) => expandRefNodes(child, visited))
        .filter((child) => child !== null && child !== undefined);
    }
    if (!isRecord(node)) {
      return node;
    }
    if (node.type === 'refClassFeature' && typeof node.classFeature === 'string') {
      const parts = node.classFeature.split('|');
      const refName = (parts[0] ?? '').trim().toLowerCase();
      const refClass = (parts[1] && parts[1].trim().length > 0 ? parts[1] : className)
        .trim()
        .toLowerCase();
      const refClassSource = (parts[2] && parts[2].trim().length > 0 ? parts[2] : classSource)
        .trim()
        .toLowerCase();
      const refLevel = Number(parts[3]);
      const refFeatureSource = (parts[4] && parts[4].trim().length > 0 ? parts[4] : refClassSource)
        .trim()
        .toLowerCase();
      if (refName && Number.isFinite(refLevel)) {
        const fullKey = `${refName}|${refClass}|${refClassSource}|${refLevel}|${refFeatureSource}`;
        if (!visited.has(fullKey)) {
          const resolved =
            byFullKey.get(fullKey) ??
            bySimpleKey.get(`${refName}|${refClass}|${refClassSource}|${refLevel}`);
          if (resolved) {
            const nextVisited = new Set(visited);
            nextVisited.add(fullKey);
            return {
              type: 'entries',
              name: asString(resolved.name, parts[0] ?? 'Feature'),
              entries: expandRefNodes(resolved.entries ?? [], nextVisited),
            };
          }
        }
      }
      return srdOnly ? null : node;
    }
    if (node.type === 'refOptionalfeature' || node.type === 'refFeat') {
      return expandSharedRefNodes(node, edition, options);
    }
    const copy: RawRecord = {};
    for (const [k, v] of Object.entries(node)) {
      copy[k] = expandRefNodes(v, visited);
    }
    return copy;
  };

  const matched: RawRecord[] = [];
  const seen = new Set<string>();
  const addFeature = (feat: RawRecord): void => {
    const fName = asString(feat.name).trim().toLowerCase();
    const fLevel = Math.trunc(asNumber(feat.level) ?? 1);
    const dedupeKey = `${fName}|${fLevel}`;
    if (!fName || seen.has(dedupeKey)) {
      return;
    }
    seen.add(dedupeKey);
    const expandedEntries = expandRefNodes(feat.entries ?? [], new Set([dedupeKey]));
    matched.push({
      ...feat,
      entries: expandedEntries,
    });
  };

  if (Array.isArray(raw.classFeatures) && raw.classFeatures.length > 0) {
    for (const ref of raw.classFeatures) {
      const refStr =
        typeof ref === 'string'
          ? ref
          : isRecord(ref) && typeof ref.classFeature === 'string'
            ? ref.classFeature
            : null;
      if (!refStr) continue;
      const parts = refStr.split('|');
      const refName = (parts[0] ?? '').trim().toLowerCase();
      const refClass = (parts[1] && parts[1].trim().length > 0 ? parts[1] : className)
        .trim()
        .toLowerCase();
      const refClassSource = (parts[2] && parts[2].trim().length > 0 ? parts[2] : classSource)
        .trim()
        .toLowerCase();
      const refLevel = Number(parts[3]);
      if (!refName || !Number.isFinite(refLevel)) continue;
      const refFeatureSource = (parts[4] && parts[4].trim().length > 0 ? parts[4] : refClassSource)
        .trim()
        .toLowerCase();

      const found =
        byFullKey.get(
          `${refName}|${refClass}|${refClassSource}|${refLevel}|${refFeatureSource}`,
        ) ?? bySimpleKey.get(`${refName}|${refClass}|${refClassSource}|${refLevel}`);
      if (found) {
        addFeature(found);
      }
    }
  } else {
    for (const feat of classFeatures) {
      const fClass = asString(feat.className).trim().toLowerCase();
      const fClassSrc = asString(feat.classSource, classSource).trim().toLowerCase();
      if (fClass === className.toLowerCase() && fClassSrc === classSource.toLowerCase()) {
        addFeature(feat);
      }
    }
  }

  return matched;
}

/**
 * Normalizes a raw 5e.tools class object into a validated `CompendiumClass`.
 */
export function normalizeClass(
  raw: RawRecord,
  classFeatures: RawRecord[] = [],
  options?: FeatureNormalizeOptions,
): CompendiumClass {
  const name = asString(raw.name, 'Unnamed Class');
  const source = asString(raw.source, 'PHB');
  const edition = resolveRecordEdition(raw, source);
  const id = asString(raw.id) || makeEntityId(name, source);

  const hdObj = isRecord(raw.hd) ? raw.hd : null;
  const rawDie = asNumber(raw.hitDie) ?? asNumber(hdObj?.faces) ?? 8;
  const hitDie: 6 | 8 | 10 | 12 =
    rawDie === 6 || rawDie === 8 || rawDie === 10 || rawDie === 12 ? rawDie : 8;

  const savingThrows = (
    Array.isArray(raw.savingThrows)
      ? raw.savingThrows
      : Array.isArray(raw.proficiency)
        ? raw.proficiency
        : []
  )
    .map((val) => toAbilityKey(val))
    .filter((val): val is AbilityKey => val !== null);

  let primaryAbilities: AbilityKey[];
  if (Array.isArray(raw.primaryAbilities)) {
    primaryAbilities = raw.primaryAbilities
      .map((val) => toAbilityKey(val))
      .filter((val): val is AbilityKey => val !== null);
  } else if (Array.isArray(raw.primaryAbility)) {
    const set = new Set<AbilityKey>();
    for (const entry of raw.primaryAbility) {
      if (isRecord(entry)) {
        for (const [k, v] of Object.entries(entry)) {
          if (v === true) {
            const ab = toAbilityKey(k);
            if (ab) set.add(ab);
          }
        }
      }
    }
    primaryAbilities = set.size > 0 ? Array.from(set) : savingThrows.slice(0, 1);
  } else {
    primaryAbilities = savingThrows.slice(0, 1);
  }

  const startingProfs = isRecord(raw.startingProficiencies)
    ? raw.startingProficiencies
    : {};

  let subclassLevel = asNumber(raw.subclassLevel);
  if (subclassLevel === undefined && Array.isArray(raw.classFeatures)) {
    for (const ref of raw.classFeatures) {
      if (isRecord(ref) && ref.gainSubclassFeature === true) {
        const refLevel = asNumber(ref.level);
        if (refLevel !== undefined && Number.isInteger(refLevel) && refLevel >= 1 && refLevel <= 20) {
          subclassLevel = refLevel;
          break;
        }
        if (typeof ref.classFeature === 'string') {
          const parts = ref.classFeature.split('|');
          const lvl = Number(parts[3]);
          if (Number.isInteger(lvl) && lvl >= 1 && lvl <= 20) {
            subclassLevel = lvl;
            break;
          }
        }
      }
    }
  }
  if (subclassLevel === undefined) {
    subclassLevel = inferDefaultSubclassLevel(name, edition);
  }

  const matchingFeatures = matchClassFeaturesForClass(
    raw,
    name,
    source,
    edition,
    classFeatures,
    options,
  );

  const featuresByLevel = normalizeFeaturesByLevel(
    raw.featuresByLevel,
    matchingFeatures,
    id,
    { className: name, edition },
    undefined,
    options,
  );

  const spellcastingAbility = toAbilityKey(raw.spellcastingAbility) ?? undefined;
  const casterProgression = normalizeCasterProgression(raw.casterProgression);

  let asiLevels: number[];
  if (Array.isArray(raw.asiLevels)) {
    asiLevels = raw.asiLevels.filter((n): n is number => typeof n === 'number');
  } else {
    const inferredAsi: number[] = [];
    for (const [lvlKey, list] of Object.entries(featuresByLevel)) {
      const lvl = Number(lvlKey);
      if (
        Number.isInteger(lvl) &&
        lvl >= 1 &&
        lvl <= 20 &&
        list.some((f) => {
          const lower = f.name.toLowerCase();
          return (
            lower.includes('ability score improvement') ||
            lower.includes('epic boon')
          );
        })
      ) {
        inferredAsi.push(lvl);
      }
    }
    asiLevels =
      inferredAsi.length >= 4
        ? inferredAsi.sort((a, b) => a - b)
        : [4, 8, 12, 16, 19];
  }

  return CompendiumClassSchema.parse({
    id,
    name,
    source,
    edition,
    entries: normalizeEntryNodes(raw.entries),
    hitDie,
    primaryAbilities,
    savingThrows,
    armorProficiencies: Array.isArray(raw.armorProficiencies)
      ? asStringArray(raw.armorProficiencies)
      : extractProficiencyStrings(startingProfs.armor),
    weaponProficiencies: Array.isArray(raw.weaponProficiencies)
      ? asStringArray(raw.weaponProficiencies)
      : extractProficiencyStrings(startingProfs.weapons),
    toolProficiencies: Array.isArray(raw.toolProficiencies)
      ? asStringArray(raw.toolProficiencies)
      : extractProficiencyStrings(startingProfs.tools ?? startingProfs.toolProficiencies),
    skillChoices: extractSkillChoices(raw.skillChoices ?? startingProfs.skills),
    spellcastingAbility,
    casterProgression,
    subclassLevel: Math.min(20, Math.max(1, Math.trunc(subclassLevel))),
    subclassTitle: asString(raw.subclassTitle, 'Subclass'),
    asiLevels,
    featuresByLevel,
    startingEquipment: extractStartingEquipment(raw),
  });
}

function matchSubclassFeaturesForSubclass(
  raw: RawRecord,
  className: string,
  classSource: string,
  shortName: string,
  subclassSource: string,
  edition: Edition,
  subclassFeatures: RawRecord[],
  options?: FeatureNormalizeOptions,
): RawRecord[] {
  const srdOnly = options?.srdOnly ?? false;
  const byKey = new Map<string, RawRecord>();
  const bySimpleKey = new Map<string, RawRecord>();
  for (const feat of subclassFeatures) {
    const fName = asString(feat.name).trim().toLowerCase();
    const fClass = asString(feat.className).trim().toLowerCase();
    const fClassSrc = asString(feat.classSource, classSource).trim().toLowerCase();
    const fSub = asString(feat.subclassShortName).trim().toLowerCase();
    const fSubSrc = asString(feat.subclassSource, subclassSource).trim().toLowerCase();
    const fLevel = Math.trunc(asNumber(feat.level) ?? 1);
    if (!fName || !fClass || !fSub) continue;
    const key = `${fName}|${fClass}|${fClassSrc}|${fSub}|${fSubSrc}|${fLevel}`;
    if (!byKey.has(key)) {
      byKey.set(key, feat);
    }
    const simpleKey = `${fName}|${fClass}|${fSub}|${fLevel}`;
    if (!bySimpleKey.has(simpleKey)) {
      bySimpleKey.set(simpleKey, feat);
    }
  }

  const expandRefNodes = (node: unknown, visited: Set<string>): unknown => {
    if (Array.isArray(node)) {
      return node
        .map((child) => expandRefNodes(child, visited))
        .filter((child) => child !== null && child !== undefined);
    }
    if (!isRecord(node)) {
      return node;
    }
    if (node.type === 'refSubclassFeature' && typeof node.subclassFeature === 'string') {
      const parts = node.subclassFeature.split('|');
      const refName = (parts[0] ?? '').trim().toLowerCase();
      const refClass = (parts[1] && parts[1].trim().length > 0 ? parts[1] : className)
        .trim()
        .toLowerCase();
      const refClassSrc = (parts[2] && parts[2].trim().length > 0 ? parts[2] : classSource)
        .trim()
        .toLowerCase();
      const refSub = (parts[3] && parts[3].trim().length > 0 ? parts[3] : shortName)
        .trim()
        .toLowerCase();
      const refSubSrc = (parts[4] && parts[4].trim().length > 0 ? parts[4] : subclassSource)
        .trim()
        .toLowerCase();
      const refLevel = Number(parts[5]);
      if (refName && Number.isFinite(refLevel)) {
        const fullKey = `${refName}|${refClass}|${refClassSrc}|${refSub}|${refSubSrc}|${refLevel}`;
        if (!visited.has(fullKey)) {
          const resolved =
            byKey.get(fullKey) ??
            bySimpleKey.get(`${refName}|${refClass}|${refSub}|${refLevel}`);
          if (resolved) {
            const nextVisited = new Set(visited);
            nextVisited.add(fullKey);
            return {
              type: 'entries',
              name: asString(resolved.name, parts[0] ?? 'Feature'),
              entries: expandRefNodes(resolved.entries ?? [], nextVisited),
            };
          }
        }
      }
      return srdOnly ? null : node;
    }
    if (node.type === 'refOptionalfeature' || node.type === 'refFeat') {
      return expandSharedRefNodes(node, edition, options);
    }
    const copy: RawRecord = {};
    for (const [k, v] of Object.entries(node)) {
      copy[k] = expandRefNodes(v, visited);
    }
    return copy;
  };

  const matched: RawRecord[] = [];
  const seen = new Set<string>();
  const addFeature = (feat: RawRecord): void => {
    const fName = asString(feat.name).trim().toLowerCase();
    const fLevel = Math.trunc(asNumber(feat.level) ?? 1);
    const dedupeKey = `${fName}|${fLevel}`;
    if (!fName || seen.has(dedupeKey)) {
      return;
    }
    seen.add(dedupeKey);
    const expandedEntries = expandRefNodes(feat.entries ?? [], new Set([dedupeKey]));
    matched.push({
      ...feat,
      entries: expandedEntries,
    });
  };

  if (Array.isArray(raw.subclassFeatures)) {
    for (const ref of raw.subclassFeatures) {
      const refStr =
        typeof ref === 'string'
          ? ref
          : isRecord(ref) && typeof ref.subclassFeature === 'string'
            ? ref.subclassFeature
            : null;
      if (!refStr) continue;
      const parts = refStr.split('|');
      const refName = (parts[0] ?? '').trim().toLowerCase();
      const refClass = (parts[1] && parts[1].trim().length > 0 ? parts[1] : className)
        .trim()
        .toLowerCase();
      const refClassSrc = (parts[2] && parts[2].trim().length > 0 ? parts[2] : classSource)
        .trim()
        .toLowerCase();
      const refSub = (parts[3] && parts[3].trim().length > 0 ? parts[3] : shortName)
        .trim()
        .toLowerCase();
      const refSubSrc = (parts[4] && parts[4].trim().length > 0 ? parts[4] : subclassSource)
        .trim()
        .toLowerCase();
      const refLevel = Number(parts[5]);
      if (!refName || !Number.isFinite(refLevel)) continue;
      const found = byKey.get(
        `${refName}|${refClass}|${refClassSrc}|${refSub}|${refSubSrc}|${refLevel}`,
      );
      if (found) {
        addFeature(found);
      }
    }
  }

  for (const feat of subclassFeatures) {
    const fSub = asString(feat.subclassShortName).trim().toLowerCase();
    const fSubSrc = asString(feat.subclassSource, subclassSource).trim().toLowerCase();
    const fClass = asString(feat.className).trim().toLowerCase();
    const fClassSrc = asString(feat.classSource, classSource).trim().toLowerCase();
    if (
      fSub === shortName.toLowerCase() &&
      fSubSrc === subclassSource.toLowerCase() &&
      fClass === className.toLowerCase() &&
      fClassSrc === classSource.toLowerCase()
    ) {
      addFeature(feat);
    }
  }

  return matched;
}

function extractSpellMapLevels(
  spellMap: RawRecord,
  stripSlotPrefix = false,
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [rawLvl, entries] of Object.entries(spellMap)) {
    if (!Array.isArray(entries)) continue;
    const normalizedLvl = stripSlotPrefix ? rawLvl.replace(/^s/i, '') : rawLvl;
    const set = new Set<string>(out[normalizedLvl] ?? []);
    for (const spellEntry of entries) {
      if (typeof spellEntry === 'string') {
        const clean = spellEntry.split('|')[0]?.trim();
        if (clean) set.add(clean);
      }
    }
    if (set.size > 0) {
      out[normalizedLvl] = Array.from(set);
    }
  }
  return out;
}

function extractSubclassSpells(raw: RawRecord): {
  bonusSpells?: Record<string, string[]>;
  bonusSpellsByOption?: Record<string, Record<string, string[]>>;
  expandedSpells?: Record<string, string[]>;
} {
  if (isRecord(raw.bonusSpells)) {
    const out: Record<string, string[]> = {};
    for (const [lvl, list] of Object.entries(raw.bonusSpells)) {
      if (Array.isArray(list)) {
        out[lvl] = asStringArray(list);
      }
    }
    return {
      bonusSpells: Object.keys(out).length > 0 ? out : undefined,
      bonusSpellsByOption: isRecord(raw.bonusSpellsByOption)
        ? (raw.bonusSpellsByOption as Record<string, Record<string, string[]>>)
        : undefined,
      expandedSpells: isRecord(raw.expandedSpells)
        ? (raw.expandedSpells as Record<string, string[]>)
        : undefined,
    };
  }

  if (!Array.isArray(raw.additionalSpells) || raw.additionalSpells.length === 0) {
    return {};
  }

  const validGroups = raw.additionalSpells.filter(isRecord);
  const namedGroups = validGroups.filter(
    (g) => typeof g.name === 'string' && g.name.trim().length > 0,
  );
  const isMultiOption = namedGroups.length > 1;

  const bonusSpellsByOption: Record<string, Record<string, string[]>> = {};
  const mergedBonus: Record<string, Set<string>> = {};
  const mergedExpanded: Record<string, Set<string>> = {};

  for (const group of validGroups) {
    const groupName = typeof group.name === 'string' ? group.name.trim() : '';
    const optionMap: Record<string, Set<string>> = {};

    for (const mapKey of ['prepared', 'known', 'innate'] as const) {
      const spellMap = group[mapKey];
      if (!isRecord(spellMap)) continue;
      const extracted = extractSpellMapLevels(spellMap, false);
      for (const [lvl, names] of Object.entries(extracted)) {
        const target = isMultiOption && groupName ? optionMap : mergedBonus;
        const set = target[lvl] ?? new Set<string>();
        for (const n of names) set.add(n);
        if (set.size > 0) target[lvl] = set;
      }
    }

    if (isMultiOption && groupName) {
      const finalized: Record<string, string[]> = {};
      for (const [lvl, set] of Object.entries(optionMap)) {
        finalized[lvl] = Array.from(set);
      }
      if (Object.keys(finalized).length > 0) {
        bonusSpellsByOption[groupName] = finalized;
      }
    }

    if (isRecord(group.expanded)) {
      const extracted = extractSpellMapLevels(group.expanded, true);
      for (const [lvl, names] of Object.entries(extracted)) {
        const set = mergedExpanded[lvl] ?? new Set<string>();
        for (const n of names) set.add(n);
        if (set.size > 0) mergedExpanded[lvl] = set;
      }
    }
  }

  const bonusSpells: Record<string, string[]> = {};
  for (const [lvl, set] of Object.entries(mergedBonus)) {
    bonusSpells[lvl] = Array.from(set);
  }
  const expandedSpells: Record<string, string[]> = {};
  for (const [lvl, set] of Object.entries(mergedExpanded)) {
    expandedSpells[lvl] = Array.from(set);
  }

  return {
    bonusSpells: Object.keys(bonusSpells).length > 0 ? bonusSpells : undefined,
    bonusSpellsByOption:
      Object.keys(bonusSpellsByOption).length > 0 ? bonusSpellsByOption : undefined,
    expandedSpells: Object.keys(expandedSpells).length > 0 ? expandedSpells : undefined,
  };
}

/**
 * Normalizes a raw 5e.tools subclass object into a validated `CompendiumSubclass`.
 */
export function normalizeSubclass(
  raw: RawRecord,
  subclassFeatures: RawRecord[] = [],
  options?: FeatureNormalizeOptions,
): CompendiumSubclass {
  const name = asString(raw.name, 'Unnamed Subclass');
  const source = asString(raw.source, 'PHB');
  const edition = resolveRecordEdition(raw, source);
  const className = asString(raw.className, 'Fighter');
  const classSource = asString(raw.classSource, source);
  const shortName = asString(raw.shortName, name);
  const id = asString(raw.id) || makeEntityId(name, source, className);
  const classId = asString(raw.classId) || makeEntityId(className, classSource);

  const matchingFeatures = matchSubclassFeaturesForSubclass(
    raw,
    className,
    classSource,
    shortName,
    source,
    edition,
    subclassFeatures,
    options,
  );

  const featuresByLevel = normalizeFeaturesByLevel(
    raw.featuresByLevel,
    matchingFeatures,
    id,
    undefined,
    { shortName, edition },
    options,
  );

  const { bonusSpells, bonusSpellsByOption, expandedSpells } = extractSubclassSpells(raw);

  return CompendiumSubclassSchema.parse({
    id,
    name,
    source,
    edition,
    entries: normalizeEntryNodes(raw.entries),
    classId,
    className,
    shortName,
    featuresByLevel,
    bonusSpells,
    bonusSpellsByOption,
    expandedSpells,
  });
}

/**
 * Normalizes a raw 5e.tools race/species object into a validated `CompendiumSpecies`.
 */
export function normalizeSpecies(raw: RawRecord): CompendiumSpecies {
  const name = asString(raw.name, 'Unnamed Species');
  const source = asString(raw.source, 'PHB');
  const edition = resolveRecordEdition(raw, source);

  const rawSize = Array.isArray(raw.size)
    ? raw.size
    : typeof raw.size === 'string'
      ? [raw.size]
      : ['M'];
  const size = rawSize
    .filter((s): s is 'S' | 'M' => s === 'S' || s === 'M')
    .filter((s, idx, arr) => arr.indexOf(s) === idx);
  if (size.length === 0) {
    size.push('M');
  }

  let speed = 30;
  if (typeof raw.speed === 'number' && Number.isFinite(raw.speed)) {
    speed = raw.speed;
  } else if (isRecord(raw.speed)) {
    if (typeof raw.speed.walk === 'number' && Number.isFinite(raw.speed.walk)) {
      speed = raw.speed.walk;
    } else if (
      isRecord(raw.speed.walk) &&
      typeof raw.speed.walk.number === 'number' &&
      Number.isFinite(raw.speed.walk.number)
    ) {
      speed = raw.speed.walk.number;
    }
  }
  speed = Math.max(0, speed);

  const languages: string[] = [];
  if (Array.isArray(raw.languages)) {
    languages.push(...asStringArray(raw.languages));
  } else if (Array.isArray(raw.languageProficiencies)) {
    for (const langMap of raw.languageProficiencies) {
      if (isRecord(langMap)) {
        for (const [lang, granted] of Object.entries(langMap)) {
          if (granted === true && lang !== 'anyStandard' && lang !== 'other') {
            languages.push(titleCase(lang));
          }
        }
      }
    }
  }
  if (languages.length === 0) {
    languages.push('Common');
  }

  let abilityBonuses: Partial<Record<AbilityKey, number>> | undefined;
  let abilityBonusFlexible: { count: number; amount: number }[] | undefined;

  if (edition === '2014') {
    if (isRecord(raw.abilityBonuses)) {
      const parsed: Partial<Record<AbilityKey, number>> = {};
      for (const key of ABILITY_KEYS) {
        const val = asNumber(raw.abilityBonuses[key]);
        if (val !== undefined) {
          parsed[key] = val;
        }
      }
      if (Object.keys(parsed).length > 0) {
        abilityBonuses = parsed;
      }
    } else if (Array.isArray(raw.ability) && isRecord(raw.ability[0])) {
      const first = raw.ability[0];
      const parsed: Partial<Record<AbilityKey, number>> = {};
      for (const key of ABILITY_KEYS) {
        const val = asNumber(first[key]);
        if (val !== undefined) {
          parsed[key] = val;
        }
      }
      if (Object.keys(parsed).length > 0) {
        abilityBonuses = parsed;
      }
      if (isRecord(first.choose)) {
        abilityBonusFlexible = [
          {
            count: Math.max(1, Math.trunc(asNumber(first.choose.count) ?? 1)),
            amount: Math.trunc(asNumber(first.choose.amount) ?? 1),
          },
        ];
      }
    }
  }

  const darkvisionRaw = asNumber(raw.darkvision);
  const darkvision = darkvisionRaw !== undefined && darkvisionRaw >= 0 ? darkvisionRaw : undefined;

  const entries = normalizeEntryNodes(raw.entries);
  const traits = Array.isArray(raw.traits)
    ? raw.traits
        .filter(isRecord)
        .map((t) => ({
          name: asString(t.name, 'Trait'),
          entries: normalizeEntryNodes(t.entries),
        }))
    : entries
        .filter(
          (node): node is { type: 'entries'; name?: string; entries: EntryNode[] } =>
            typeof node !== 'string' &&
            'entries' in node &&
            Array.isArray(node.entries) &&
            typeof node.name === 'string',
        )
        .map((node) => ({
          name: node.name ?? 'Trait',
          entries: node.entries,
        }));

  // Extract species skill proficiencies & flexible skill choices (e.g. Elf Perception, Half-Orc Intimidation, Half-Elf any 2, 2024 Human Skillful)
  const speciesSkillSet = new Set<SkillKey>();
  let speciesSkillChoices: { count: number; from: SkillKey[] } | undefined;
  if (Array.isArray(raw.skillProficiencies)) {
    for (const entry of raw.skillProficiencies) {
      if (typeof entry === 'string') {
        const sk = toSkillKey(entry);
        if (sk) speciesSkillSet.add(sk);
      } else if (isRecord(entry)) {
        for (const [k, v] of Object.entries(entry)) {
          if (v === true) {
            const sk = toSkillKey(k);
            if (sk) speciesSkillSet.add(sk);
          } else if (k === 'any' && typeof v === 'number' && v >= 1) {
            speciesSkillChoices = {
              count: Math.trunc(v),
              from: [...SKILL_KEYS],
            };
          } else if (k === 'choose' && isRecord(v) && Array.isArray(v.from)) {
            const from = asStringArray(v.from)
              .map((s) => toSkillKey(s))
              .filter((s): s is SkillKey => s !== null);
            const count = Math.max(1, Math.trunc(asNumber(v.count) ?? 1));
            if (from.length > 0) {
              speciesSkillChoices = { count, from };
            }
          }
        }
      }
    }
  }
  if (!speciesSkillChoices && isRecord(raw.skillChoices) && Array.isArray(raw.skillChoices.from)) {
    const from = asStringArray(raw.skillChoices.from)
      .map((s) => toSkillKey(s))
      .filter((s): s is SkillKey => s !== null);
    const count = Math.max(1, Math.trunc(asNumber(raw.skillChoices.count) ?? 1));
    if (from.length > 0) {
      speciesSkillChoices = { count, from };
    }
  }

  const extractNamedProfKeys = (rawProfs: unknown): string[] => {
    if (!Array.isArray(rawProfs)) return [];
    const out: string[] = [];
    const seen = new Set<string>();
    for (const entry of rawProfs) {
      if (typeof entry === 'string') {
        const clean = strip5eTags(entry.split('|')[0] ?? entry).trim();
        if (clean && !seen.has(clean.toLowerCase())) {
          seen.add(clean.toLowerCase());
          out.push(titleCase(clean));
        }
      } else if (isRecord(entry)) {
        for (const [k, v] of Object.entries(entry)) {
          if (v === true) {
            const clean = strip5eTags(k.split('|')[0] ?? k).trim();
            if (clean && !seen.has(clean.toLowerCase())) {
              seen.add(clean.toLowerCase());
              out.push(titleCase(clean));
            }
          }
        }
      }
    }
    return out;
  };
  const speciesWeaponProfs = extractNamedProfKeys(raw.weaponProficiencies);
  const speciesArmorProfs = extractNamedProfKeys(raw.armorProficiencies);

  return CompendiumSpeciesSchema.parse({
    id: asString(raw.id) || makeEntityId(name, source),
    name,
    source,
    edition,
    entries,
    size,
    speed,
    darkvision,
    languages,
    abilityBonuses,
    abilityBonusFlexible,
    skillProficiencies: speciesSkillSet.size > 0 ? Array.from(speciesSkillSet) : undefined,
    skillChoices: speciesSkillChoices,
    weaponProficiencies: speciesWeaponProfs.length > 0 ? speciesWeaponProfs : undefined,
    armorProficiencies: speciesArmorProfs.length > 0 ? speciesArmorProfs : undefined,
    traits,
  });
}

/**
 * Normalizes a raw 5e.tools background object into a validated `CompendiumBackground`.
 */
export function normalizeBackground(
  raw: RawRecord,
  featIdResolver?: (featName: string, edition: Edition) => string | undefined,
): CompendiumBackground {
  const name = asString(raw.name, 'Unnamed Background');
  const source = asString(raw.source, 'PHB');
  const edition = resolveRecordEdition(raw, source);

  const skillSet = new Set<SkillKey>();
  if (Array.isArray(raw.skillProficiencies)) {
    for (const item of raw.skillProficiencies) {
      if (typeof item === 'string') {
        const key = toSkillKey(item);
        if (key) skillSet.add(key);
      } else if (isRecord(item)) {
        for (const [k, v] of Object.entries(item)) {
          if (v === true) {
            const key = toSkillKey(k);
            if (key) skillSet.add(key);
          }
        }
      }
    }
  }
  const skillProficiencies = Array.from(skillSet);

  const toolProficiencies: string[] = [];
  if (Array.isArray(raw.toolProficiencies)) {
    for (const item of raw.toolProficiencies) {
      if (typeof item === 'string') {
        toolProficiencies.push(strip5eTags(item));
      } else if (isRecord(item)) {
        for (const [k, v] of Object.entries(item)) {
          if (v === true) {
            toolProficiencies.push(titleCase(strip5eTags(k)));
          } else if (typeof v === 'number' && v >= 1) {
            const lowerKey = k.toLowerCase();
            if (lowerKey === 'anygamingset') {
              toolProficiencies.push('Gaming Set (Choice)');
            } else if (lowerKey === 'anyartisanstool' || lowerKey === 'anyartisantool') {
              toolProficiencies.push("Artisan's Tools (Choice)");
            } else if (lowerKey === 'anymusicalinstrument') {
              toolProficiencies.push('Musical Instrument (Choice)');
            }
          } else if (k === 'choose' && isRecord(v) && Array.isArray(v.from)) {
            const opts = asStringArray(v.from).map((s) => titleCase(strip5eTags(s)));
            if (opts.length > 0) {
              toolProficiencies.push(`Choose: ${opts.join(' / ')}`);
            }
          }
        }
      }
    }
  }

  let abilityBonusOptions: AbilityKey[] | undefined;
  if (Array.isArray(raw.abilityBonusOptions)) {
    abilityBonusOptions = raw.abilityBonusOptions
      .map((val) => toAbilityKey(val))
      .filter((val): val is AbilityKey => val !== null);
  } else if (Array.isArray(raw.ability) && isRecord(raw.ability[0])) {
    const choose = raw.ability[0].choose;
    if (isRecord(choose)) {
      const fromSource =
        isRecord(choose.weighted) && Array.isArray(choose.weighted.from)
          ? choose.weighted.from
          : Array.isArray(choose.from)
            ? choose.from
            : [];
      abilityBonusOptions = fromSource
        .map((val) => toAbilityKey(val))
        .filter((val): val is AbilityKey => val !== null);
    }
  }

  let originFeatId = typeof raw.originFeatId === 'string' ? raw.originFeatId : undefined;
  if (
    !originFeatId &&
    Array.isArray(raw.feats) &&
    raw.feats.length === 1 &&
    isRecord(raw.feats[0])
  ) {
    const featKeys = Object.keys(raw.feats[0]).filter((k) => k !== 'any' && k !== 'anyFromCategory');
    if (featKeys.length === 1 && featKeys[0]) {
      const [featNamePart, featSourcePart] = featKeys[0].split('|');
      const fullFeatName = (featNamePart ?? featKeys[0]).trim();
      const baseFeatName = (fullFeatName.split(';')[0] ?? fullFeatName).trim();
      const featSource = (featSourcePart ?? source).trim();
      originFeatId =
        featIdResolver?.(fullFeatName, edition) ??
        featIdResolver?.(baseFeatName, edition) ??
        makeEntityId(baseFeatName, featSource);
    }
  }

  let featureName = typeof raw.featureName === 'string' ? raw.featureName : undefined;
  const entries = normalizeEntryNodes(raw.entries);
  if (!featureName && edition === '2014') {
    for (const node of entries) {
      if (
        typeof node !== 'string' &&
        'name' in node &&
        typeof node.name === 'string' &&
        node.name.startsWith('Feature:')
      ) {
        featureName = node.name.replace(/^Feature:\s*/, '');
        break;
      }
    }
  }

  let languages: number | undefined;
  if (typeof raw.languages === 'number' && raw.languages >= 0) {
    languages = Math.trunc(raw.languages);
  } else if (Array.isArray(raw.languageProficiencies) && isRecord(raw.languageProficiencies[0])) {
    const anyStd = asNumber(raw.languageProficiencies[0].anyStandard);
    if (anyStd !== undefined && anyStd >= 0) {
      languages = Math.trunc(anyStd);
    }
  }

  return CompendiumBackgroundSchema.parse({
    id: asString(raw.id) || makeEntityId(name, source),
    name,
    source,
    edition,
    entries,
    skillProficiencies,
    toolProficiencies,
    languages,
    abilityBonusOptions:
      abilityBonusOptions && abilityBonusOptions.length > 0
        ? abilityBonusOptions
        : undefined,
    originFeatId,
    featureName,
    startingEquipment: extractStartingEquipment(raw),
  });
}

function normalizeFeatCategory(rawCategory: unknown, edition: Edition): FeatCategory {
  const candidate = Array.isArray(rawCategory) ? rawCategory[0] : rawCategory;
  if (typeof candidate === 'string') {
    const upper = candidate.trim().toUpperCase();
    if (upper === 'O' || upper === 'ORIGIN') return 'origin';
    if (upper === 'G' || upper === 'GENERAL') return 'general';
    if (upper === 'FS' || upper.startsWith('FS:') || upper === 'FIGHTINGSTYLE') {
      return 'fightingStyle';
    }
    if (upper === 'EB' || upper === 'EPICBOON') return 'epicBoon';
    if (upper === 'STANDARD') return 'standard';
  }
  return edition === '2024' ? 'general' : 'standard';
}

function formatSinglePrerequisiteEntry(entry: RawRecord): {
  level?: string;
  abilities: string[];
  others: string[];
} {
  let level: string | undefined;
  const abilities: string[] = [];
  const others: string[] = [];

  if (typeof entry.level === 'number') {
    level = `Level ${entry.level}+`;
  } else if (isRecord(entry.level) && typeof entry.level.level === 'number') {
    const clsName = isRecord(entry.level.class) ? asString(entry.level.class.name) : '';
    level = clsName
      ? `Level ${entry.level.level}+ ${clsName}`
      : `Level ${entry.level.level}+`;
  }
  if (entry.spellcasting === true || entry.spellcasting2020 === true) {
    others.push('Spellcasting or Pact Magic feature');
  } else if (entry.pact === 'Chain' || entry.pact === 'Tome' || entry.pact === 'Blade') {
    others.push(`Pact of the ${entry.pact}`);
  }
  if (Array.isArray(entry.feature)) {
    const featNames = asStringArray(entry.feature)
      .map((f) => strip5eTags(f).trim())
      .filter((f) => f.length > 0);
    if (featNames.length > 0) {
      others.push(
        featNames
          .map((n) => (/\bfeature\b/i.test(n) ? n : `${n} feature`))
          .join(' or '),
      );
    }
  }
  if (isRecord(entry.ability)) {
    for (const [k, v] of Object.entries(entry.ability)) {
      if (typeof v === 'number') {
        abilities.push(`${k.toUpperCase()} ${v}+`);
      }
    }
  } else if (Array.isArray(entry.ability)) {
    const orTerms: string[] = [];
    for (const abil of entry.ability) {
      if (!isRecord(abil)) continue;
      const andTerms: string[] = [];
      for (const [k, v] of Object.entries(abil)) {
        if (typeof v === 'number') {
          andTerms.push(`${k.toUpperCase()} ${v}+`);
        }
      }
      if (andTerms.length > 0) {
        orTerms.push(andTerms.join(' and '));
      }
    }
    if (orTerms.length > 0) {
      abilities.push(orTerms.join(' or '));
    }
  }
  if (Array.isArray(entry.race)) {
    const raceNames = entry.race
      .filter(isRecord)
      .map((r) => asString(r.name))
      .filter((n) => n.length > 0);
    if (raceNames.length > 0) {
      others.push(raceNames.join(' or '));
    }
  }
  if (Array.isArray(entry.feat)) {
    const featNames = asStringArray(entry.feat).map((f) => titleCase(f.split('|')[0] ?? f));
    if (featNames.length > 0) {
      others.push(featNames.join(' or '));
    }
  }
  if (typeof entry.other === 'string' && entry.other.trim().length > 0) {
    others.push(strip5eTags(entry.other.trim()));
  } else if (
    isRecord(entry.otherSummary) &&
    typeof entry.otherSummary.entry === 'string' &&
    entry.otherSummary.entry.trim().length > 0
  ) {
    others.push(strip5eTags(entry.otherSummary.entry.trim()));
  }

  return { level, abilities, others };
}

function formatPrerequisite(rawPrereq: unknown): string | undefined {
  if (typeof rawPrereq === 'string') {
    return rawPrereq;
  }
  if (!Array.isArray(rawPrereq) || rawPrereq.length === 0) {
    return undefined;
  }
  const records = rawPrereq.filter(isRecord);
  if (records.length === 0) {
    return undefined;
  }

  const parsed = records.map(formatSinglePrerequisiteEntry);
  if (parsed.length === 1) {
    const only = parsed[0]!;
    const parts = [
      ...(only.level ? [only.level] : []),
      ...only.abilities,
      ...only.others,
    ];
    return parts.length > 0 ? parts.join(', ') : undefined;
  }

  // Merge shared level prefix across OR-alternatives (e.g. Grappler: Level 4+, STR 13+ or DEX 13+)
  const firstLevel = parsed[0]!.level;
  const allSameLevel =
    firstLevel !== undefined && parsed.every((p) => p.level === firstLevel);
  const allOnlyAbilities = parsed.every(
    (p) => p.abilities.length > 0 && p.others.length === 0,
  );
  if (allSameLevel && allOnlyAbilities) {
    const abOr = parsed.map((p) => p.abilities.join(', ')).join(' or ');
    return `${firstLevel}, ${abOr}`;
  }

  const branchStrings = parsed
    .map((p) =>
      [...(p.level ? [p.level] : []), ...p.abilities, ...p.others].join(', '),
    )
    .filter((s) => s.length > 0);
  return branchStrings.length > 0 ? branchStrings.join(' or ') : undefined;
}

function normalizeFeatAbilityChoices(
  raw: RawRecord,
): { from: AbilityKey[]; amount: number }[] | undefined {
  if (Array.isArray(raw.abilityChoices)) {
    return raw.abilityChoices as { from: AbilityKey[]; amount: number }[];
  }
  if (!Array.isArray(raw.ability) || raw.ability.length === 0) {
    return undefined;
  }

  const first = raw.ability[0];
  if (isRecord(first) && isRecord(first.choose) && Array.isArray(first.choose.from)) {
    const from = first.choose.from
      .map((v) => toAbilityKey(v))
      .filter((v): v is AbilityKey => v !== null);
    if (from.length > 0) {
      return [{ from, amount: Math.trunc(asNumber(first.choose.amount) ?? 1) }];
    }
  }

  if (raw.ability.length > 1) {
    const byAmount = new Map<number, Set<AbilityKey>>();
    for (const entry of raw.ability) {
      if (!isRecord(entry)) continue;
      for (const [k, v] of Object.entries(entry)) {
        const ab = toAbilityKey(k);
        const amt = asNumber(v);
        if (ab && amt !== undefined) {
          const rounded = Math.trunc(amt);
          const set = byAmount.get(rounded) ?? new Set<AbilityKey>();
          set.add(ab);
          byAmount.set(rounded, set);
        }
      }
    }
    if (byAmount.size > 0) {
      return Array.from(byAmount.entries()).map(([amount, set]) => ({
        from: Array.from(set),
        amount,
      }));
    }
  }

  if (isRecord(first)) {
    const keys = Object.keys(first)
      .map((k) => toAbilityKey(k))
      .filter((v): v is AbilityKey => v !== null);
    if (keys.length > 0) {
      const firstKey = keys[0];
      const amt = firstKey ? Math.trunc(asNumber(first[firstKey]) ?? 1) : 1;
      return [{ from: keys, amount: amt }];
    }
  }

  return undefined;
}

function sanitizeModifiers(rawModifiers: unknown): StatModifier[] | undefined {
  if (!Array.isArray(rawModifiers)) {
    return undefined;
  }
  const valid: StatModifier[] = [];
  for (const mod of rawModifiers) {
    const parsed = StatModifierSchema.safeParse(mod);
    if (parsed.success) {
      valid.push(parsed.data);
    }
  }
  return valid.length > 0 ? valid : undefined;
}

/**
 * Normalizes a raw 5e.tools feat object into a validated `CompendiumFeat`.
 */
export function normalizeFeat(raw: RawRecord): CompendiumFeat {
  const name = asString(raw.name, 'Unnamed Feat');
  const source = asString(raw.source, 'PHB');
  const edition = resolveRecordEdition(raw, source);

  return CompendiumFeatSchema.parse({
    id: asString(raw.id) || makeEntityId(name, source),
    name,
    source,
    edition,
    entries: normalizeEntryNodes(raw.entries),
    category: normalizeFeatCategory(raw.category, edition),
    prerequisite: formatPrerequisite(raw.prerequisite),
    abilityChoices: normalizeFeatAbilityChoices(raw),
    repeatable: raw.repeatable === true ? true : undefined,
    modifiers: sanitizeModifiers(raw.modifiers),
  });
}

function normalizeItemType(raw: RawRecord): ItemType {
  const explicit = asString(raw.type);
  const validDirect = new Set<ItemType>([
    'weapon',
    'armor',
    'shield',
    'gear',
    'potion',
    'wondrous',
    'ring',
    'wand',
    'tool',
    'ammunition',
  ]);
  if (validDirect.has(explicit as ItemType)) {
    return explicit as ItemType;
  }
  if (raw.wondrous === true) return 'wondrous';
  const code = explicit.split('|')[0]?.toUpperCase() ?? '';
  if (code === 'M' || code === 'R') return 'weapon';
  if (code === 'LA' || code === 'MA' || code === 'HA') return 'armor';
  if (code === 'S') return 'shield';
  if (code === 'P') return 'potion';
  if (code === 'RG') return 'ring';
  if (code === 'WD') return 'wand';
  if (code === 'AT' || code === 'GS' || code === 'T' || code === 'INS') return 'tool';
  if (code === 'A' || code === 'AF') return 'ammunition';
  if (raw.staff === true) return typeof raw.dmg1 === 'string' ? 'weapon' : 'wondrous';
  if (code === 'RD') return 'wondrous';
  return 'gear';
}

function normalizeItemRarity(raw: unknown): ItemRarity {
  if (typeof raw !== 'string') {
    return 'none';
  }
  const clean = raw.trim().toLowerCase().replace(/\s+/g, '');
  if (clean === 'common') return 'common';
  if (clean === 'uncommon') return 'uncommon';
  if (clean === 'rare') return 'rare';
  if (clean === 'veryrare') return 'veryRare';
  if (clean === 'legendary') return 'legendary';
  if (clean === 'artifact') return 'artifact';
  return 'none';
}

function extractUidString(entry: unknown): string | null {
  if (typeof entry === 'string') {
    return entry;
  }
  if (isRecord(entry) && typeof entry.uid === 'string') {
    return entry.uid;
  }
  return null;
}

function extractWeaponProperties(rawProperty: unknown): string[] {
  if (!Array.isArray(rawProperty)) {
    return [];
  }
  const props: string[] = [];
  for (const entry of rawProperty) {
    const uid = extractUidString(entry);
    if (!uid) continue;
    const base = uid.split('|')[0] ?? uid;
    const code = base.trim().toUpperCase();
    props.push(WEAPON_PROPERTY_MAP[code] ?? base.trim());
  }
  return props;
}

function extractWeaponMastery(rawMastery: unknown): string | undefined {
  if (typeof rawMastery === 'string') {
    return rawMastery.split('|')[0]?.trim() || undefined;
  }
  if (Array.isArray(rawMastery) && rawMastery.length > 0) {
    const uid = extractUidString(rawMastery[0]);
    if (uid) {
      return uid.split('|')[0]?.trim() || undefined;
    }
  }
  return undefined;
}

function parseBonusInt(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.trunc(value);
  }
  if (typeof value === 'string') {
    const parsed = Number.parseInt(value.trim(), 10);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return undefined;
}

function extractItemGrantedSpells(
  raw: RawRecord,
  attunement: boolean | string | undefined,
): ItemGrantedSpell[] | undefined {
  const attached = raw.attachedSpells;
  if (!attached) return undefined;

  const maxCharges = asNumber(raw.charges);
  const recharge = typeof raw.recharge === 'string' ? raw.recharge.trim() : undefined;
  const requiresAttunement = Boolean(attunement);
  const out: ItemGrantedSpell[] = [];
  const seen = new Set<string>();

  const pushSpellRef = (
    rawRef: string,
    castMode: ItemGrantedSpell['castMode'],
    opts?: { usesPerDay?: number; chargeCost?: number },
  ): void => {
    const withoutHash = rawRef.split('#')[0] ?? rawRef;
    const [rawName, rawSrc] = withoutHash.split('|');
    const spellName = (rawName ?? '').trim();
    if (!spellName) return;
    const key = `${spellName.toLowerCase()}|${castMode}|${opts?.chargeCost ?? ''}|${opts?.usesPerDay ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({
      spellName,
      ...(rawSrc && rawSrc.trim().length > 0 ? { source: rawSrc.trim().toUpperCase() } : {}),
      castMode,
      ...(opts?.usesPerDay !== undefined ? { usesPerDay: opts.usesPerDay } : {}),
      ...(opts?.chargeCost !== undefined ? { chargeCost: opts.chargeCost } : {}),
      ...(maxCharges !== undefined && maxCharges >= 1 ? { maxCharges: Math.trunc(maxCharges) } : {}),
      ...(recharge ? { recharge } : {}),
      ...(requiresAttunement ? { requiresAttunement: true } : {}),
    });
  };

  if (Array.isArray(attached)) {
    for (const entry of attached) {
      if (typeof entry === 'string') {
        pushSpellRef(entry, 'other');
      }
    }
  } else if (isRecord(attached)) {
    if (Array.isArray(attached.will)) {
      for (const s of attached.will) {
        if (typeof s === 'string') pushSpellRef(s, 'atWill');
      }
    }
    if (Array.isArray(attached.ritual)) {
      for (const s of attached.ritual) {
        if (typeof s === 'string') pushSpellRef(s, 'ritual');
      }
    }
    if (isRecord(attached.daily)) {
      for (const [k, list] of Object.entries(attached.daily)) {
        const uses = Number.parseInt(k.replace(/[^0-9]/g, ''), 10);
        const usesPerDay = Number.isFinite(uses) && uses >= 1 ? uses : 1;
        if (Array.isArray(list)) {
          for (const s of list) {
            if (typeof s === 'string') pushSpellRef(s, 'daily', { usesPerDay });
          }
        }
      }
    }
    if (isRecord(attached.charges)) {
      for (const [k, list] of Object.entries(attached.charges)) {
        const cost = Number.parseInt(k.replace(/[^0-9]/g, ''), 10);
        const chargeCost = Number.isFinite(cost) && cost >= 1 ? cost : 1;
        if (Array.isArray(list)) {
          for (const s of list) {
            if (typeof s === 'string') pushSpellRef(s, 'charges', { chargeCost });
          }
        }
      }
    }
    if (isRecord(attached.limited)) {
      for (const [k, list] of Object.entries(attached.limited)) {
        const uses = Number.parseInt(k.replace(/[^0-9]/g, ''), 10);
        const usesPerDay = Number.isFinite(uses) && uses >= 1 ? uses : 1;
        if (Array.isArray(list)) {
          for (const s of list) {
            if (typeof s === 'string') pushSpellRef(s, 'limited', { usesPerDay });
          }
        }
      }
    }
    if (isRecord(attached.restLong)) {
      for (const [k, list] of Object.entries(attached.restLong)) {
        const uses = Number.parseInt(k.replace(/[^0-9]/g, ''), 10);
        const usesPerDay = Number.isFinite(uses) && uses >= 1 ? uses : 1;
        if (Array.isArray(list)) {
          for (const s of list) {
            if (typeof s === 'string') pushSpellRef(s, 'daily', { usesPerDay });
          }
        }
      }
    }
    if (Array.isArray(attached.other)) {
      for (const s of attached.other) {
        if (typeof s === 'string') pushSpellRef(s, 'other');
      }
    }
  }

  return out.length > 0 ? out : undefined;
}

/**
 * Normalizes a raw 5e.tools item object into a validated `CompendiumItem`.
 */
export function normalizeItem(raw: RawRecord): CompendiumItem {
  const name = asString(raw.name, 'Unnamed Item');
  const source = asString(raw.source, 'PHB');
  const edition = resolveRecordEdition(raw, source);
  const id = asString(raw.id) || makeEntityId(name, source);
  const itemType = normalizeItemType(raw);
  const typeCode = asString(raw.type).split('|')[0]?.toUpperCase() ?? '';

  let weapon = isRecord(raw.weapon) ? (raw.weapon as CompendiumItem['weapon']) : undefined;
  if (!weapon && itemType === 'weapon' && typeof raw.dmg1 === 'string') {
    const rawProps = extractWeaponProperties(raw.property);
    const rawMastery = extractWeaponMastery(raw.mastery);
    const dmgTypeCode = asString(raw.dmgType, 'B').toUpperCase();
    weapon = {
      category:
        asString(raw.weaponCategory, 'simple').toLowerCase() === 'martial'
          ? 'martial'
          : 'simple',
      rangeType: typeCode === 'R' ? 'ranged' : 'melee',
      damage: raw.dmg1,
      damageType: DAMAGE_TYPE_MAP[dmgTypeCode] ?? asString(raw.dmgType, 'bludgeoning'),
      versatileDamage: typeof raw.dmg2 === 'string' ? raw.dmg2 : undefined,
      properties: rawProps,
      range: typeof raw.range === 'string' ? raw.range : undefined,
      mastery: rawMastery,
    };
  }

  let armor = isRecord(raw.armor) ? (raw.armor as CompendiumItem['armor']) : undefined;
  if (!armor && (itemType === 'armor' || itemType === 'shield') && typeof raw.ac === 'number') {
    const category =
      itemType === 'shield' || typeCode === 'S'
        ? 'shield'
        : typeCode === 'LA'
          ? 'light'
          : typeCode === 'MA'
            ? 'medium'
            : 'heavy';
    const dexCap = category === 'light' ? null : category === 'medium' ? 2 : 0;
    const rawStr =
      typeof raw.strength === 'string'
        ? Number(raw.strength)
        : asNumber(raw.strength);
    const strRequirement =
      rawStr !== undefined && Number.isFinite(rawStr) && rawStr > 0
        ? Math.trunc(rawStr)
        : undefined;
    armor = {
      category,
      baseAc: Math.max(0, Math.trunc(raw.ac)),
      dexCap,
      strRequirement,
      stealthDisadvantage: raw.stealth === true ? true : undefined,
    };
  }

  let attunement: boolean | string | undefined;
  if (typeof raw.attunement === 'boolean' || typeof raw.attunement === 'string') {
    attunement = raw.attunement;
  } else if (typeof raw.reqAttune === 'boolean' || typeof raw.reqAttune === 'string') {
    attunement = raw.reqAttune;
  }

  const bonusWeapon = parseBonusInt(raw.bonusWeapon);
  const bonusAc = parseBonusInt(raw.bonusAc);
  const bonusSavingThrow = parseBonusInt(raw.bonusSavingThrow);
  const bonusAbilityCheck = parseBonusInt(raw.bonusAbilityCheck);
  const bonusSpellAttack = parseBonusInt(raw.bonusSpellAttack);
  const bonusSpellSaveDc = parseBonusInt(raw.bonusSpellSaveDc);
  const bonusProficiencyBonus = parseBonusInt(raw.bonusProficiencyBonus);

  const lowerItemName = name.trim().toLowerCase();
  // Items whose AC/save bonus is conditional/activated rather than passive while equipped:
  // - Quarterstaff of the Acrobat: +5 AC is a Reaction against one attack
  // - Rod of Alertness: +1 AC & +1 saves only as a 10-minute planted aura
  const isActivatedAcItem =
    lowerItemName === 'quarterstaff of the acrobat' ||
    lowerItemName === 'rod of alertness';
  const isActivatedSaveItem = lowerItemName === 'rod of alertness';
  const isUnarmoredBracers = lowerItemName === 'bracers of defense';

  const magicBonus =
    parseBonusInt(raw.magicBonus) ??
    bonusWeapon ??
    (!isActivatedAcItem ? bonusAc : undefined) ??
    bonusSpellAttack ??
    bonusSpellSaveDc ??
    (!isActivatedSaveItem ? bonusSavingThrow : undefined);

  let modifiers = sanitizeModifiers(raw.modifiers);
  if (!modifiers) {
    const derived: StatModifier[] = [];
    // Armor/shield magicBonus is already added via armor.baseAc + magicBonus in modifierPipeline.
    if (
      bonusAc !== undefined &&
      itemType !== 'armor' &&
      itemType !== 'shield' &&
      !isActivatedAcItem
    ) {
      derived.push({
        id: `${id}_bonus_ac`,
        target: 'ac',
        operation: 'add',
        value: bonusAc,
        ...(isUnarmoredBracers ? { condition: 'unarmored_no_shield' } : {}),
        sourceLabel: name,
      });
    }
    if (bonusSavingThrow !== undefined && !isActivatedSaveItem) {
      derived.push({
        id: `${id}_bonus_save`,
        target: 'save.all',
        operation: 'add',
        value: bonusSavingThrow,
        sourceLabel: name,
      });
    }
    if (bonusAbilityCheck !== undefined) {
      derived.push({
        id: `${id}_bonus_check`,
        target: 'check.all',
        operation: 'add',
        value: bonusAbilityCheck,
        sourceLabel: name,
      });
    }
    if (bonusProficiencyBonus !== undefined) {
      derived.push({
        id: `${id}_bonus_pb`,
        target: 'proficiencyBonus',
        operation: 'add',
        value: bonusProficiencyBonus,
        sourceLabel: name,
      });
    }
    if (bonusSpellAttack !== undefined) {
      derived.push({
        id: `${id}_bonus_spell_attack`,
        target: 'spellAttack',
        operation: 'add',
        value: bonusSpellAttack,
        sourceLabel: name,
      });
    }
    if (bonusSpellSaveDc !== undefined) {
      derived.push({
        id: `${id}_bonus_spell_dc`,
        target: 'spellSaveDc',
        operation: 'add',
        value: bonusSpellSaveDc,
        sourceLabel: name,
      });
    }
    // Consumable potions (e.g. Potions of Giant Strength) do NOT permanently set ability scores merely by being equipped.
    if (itemType !== 'potion' && isRecord(raw.ability)) {
      if (isRecord(raw.ability.static)) {
        for (const [abKey, val] of Object.entries(raw.ability.static)) {
          const parsedAb = toAbilityKey(abKey);
          if (parsedAb && typeof val === 'number' && Number.isFinite(val)) {
            derived.push({
              id: `${id}_static_${parsedAb}`,
              target: `ability.${parsedAb}`,
              operation: 'min',
              value: Math.trunc(val),
              sourceLabel: name,
            });
          }
        }
      }
      // Additive ability bonuses (e.g. Ioun Stone +2 max 20, Belt of Dwarvenkind CON +2 max 20, Manual/Tome +2)
      const isCap20Item =
        lowerItemName.startsWith('ioun stone') || lowerItemName === 'belt of dwarvenkind';
      for (const [abKey, val] of Object.entries(raw.ability)) {
        if (abKey === 'static' || abKey === 'max' || abKey === 'choose') continue;
        const parsedAb = toAbilityKey(abKey);
        if (parsedAb && typeof val === 'number' && Number.isFinite(val) && val !== 0) {
          derived.push({
            id: `${id}_add_${parsedAb}`,
            target: `ability.${parsedAb}`,
            operation: 'add',
            value: Math.trunc(val),
            ...(isCap20Item ? { condition: 'max_20' } : {}),
            sourceLabel: name,
          });
        }
      }
    }
    // Damage resistances & immunities (e.g. Ring of Resistance, Belt of Dwarvenkind, Periapt of Proof against Poison)
    if (itemType !== 'potion' && Array.isArray(raw.resist)) {
      for (const res of raw.resist) {
        if (typeof res === 'string' && res.trim().length > 0) {
          derived.push({
            id: `${id}_resist_${res.trim().toLowerCase()}`,
            target: res.trim().toLowerCase(),
            operation: 'resistance',
            value: res.trim().toLowerCase(),
            sourceLabel: name,
          });
        }
      }
    }
    if (itemType !== 'potion' && Array.isArray(raw.immune)) {
      for (const imm of raw.immune) {
        if (typeof imm === 'string' && imm.trim().length > 0) {
          derived.push({
            id: `${id}_immune_${imm.trim().toLowerCase()}`,
            target: imm.trim().toLowerCase(),
            operation: 'immunity',
            value: imm.trim().toLowerCase(),
            sourceLabel: name,
          });
        }
      }
    }
    if (itemType !== 'potion' && Array.isArray(raw.conditionImmune)) {
      for (const cimm of raw.conditionImmune) {
        if (typeof cimm === 'string' && cimm.trim().length > 0) {
          derived.push({
            id: `${id}_cimmune_${cimm.trim().toLowerCase()}`,
            target: cimm.trim().toLowerCase(),
            operation: 'immunity',
            value: cimm.trim().toLowerCase(),
            sourceLabel: name,
          });
        }
      }
    }
    // Static / additive walking speed modifiers (e.g. Boots of Striding and Springing -> min 30 ft)
    if (itemType !== 'potion' && isRecord(raw.modifySpeed)) {
      if (isRecord(raw.modifySpeed.static) && typeof raw.modifySpeed.static.walk === 'number') {
        derived.push({
          id: `${id}_speed_min`,
          target: 'speed',
          operation: 'min',
          value: Math.trunc(raw.modifySpeed.static.walk),
          sourceLabel: name,
        });
      }
      if (isRecord(raw.modifySpeed.bonus) && typeof raw.modifySpeed.bonus.walk === 'number') {
        derived.push({
          id: `${id}_speed_add`,
          target: 'speed',
          operation: 'add',
          value: Math.trunc(raw.modifySpeed.bonus.walk),
          sourceLabel: name,
        });
      }
    }
    // Well-known passive SRD magic item bonuses without dedicated 5e.tools numeric tags
    if (lowerItemName === 'boots of elvenkind' || lowerItemName === 'cloak of elvenkind') {
      derived.push({
        id: `${id}_adv_stealth`,
        target: 'skill.stealth',
        operation: 'advantage',
        sourceLabel: name,
      });
    } else if (lowerItemName === 'gloves of thievery') {
      derived.push(
        {
          id: `${id}_sleight`,
          target: 'skill.sleightOfHand',
          operation: 'add',
          value: 5,
          sourceLabel: name,
        },
        {
          id: `${id}_thieves_tools`,
          target: "tool.thieves' tools",
          operation: 'add',
          value: 5,
          sourceLabel: name,
        },
      );
    } else if (lowerItemName === 'gloves of swimming and climbing') {
      derived.push({
        id: `${id}_athletics`,
        target: 'skill.athletics',
        operation: 'add',
        value: 5,
        sourceLabel: name,
      });
    } else if (lowerItemName === 'eyes of the eagle') {
      derived.push({
        id: `${id}_adv_perception`,
        target: 'skill.perception',
        operation: 'advantage',
        sourceLabel: name,
      });
    } else if (lowerItemName === 'sentinel shield') {
      derived.push(
        {
          id: `${id}_adv_init`,
          target: 'initiative',
          operation: 'advantage',
          sourceLabel: name,
        },
        {
          id: `${id}_adv_perception`,
          target: 'skill.perception',
          operation: 'advantage',
          sourceLabel: name,
        },
      );
    } else if (lowerItemName === 'weapon of warning' || lowerItemName.includes('of warning')) {
      derived.push({
        id: `${id}_adv_init`,
        target: 'initiative',
        operation: 'advantage',
        sourceLabel: name,
      });
    }
    if (derived.length > 0) {
      modifiers = derived;
    }
  }

  const grantedSpells = Array.isArray(raw.grantedSpells)
    ? (raw.grantedSpells as ItemGrantedSpell[])
    : extractItemGrantedSpells(raw, attunement);

  return CompendiumItemSchema.parse({
    id,
    name,
    source,
    edition,
    entries: normalizeEntryNodes(raw.entries),
    type: itemType,
    rarity: normalizeItemRarity(raw.rarity),
    weight: Math.max(0, asNumber(raw.weight) ?? 0),
    valueCp: Math.max(0, asNumber(raw.valueCp) ?? asNumber(raw.value) ?? 0),
    attunement,
    weapon,
    armor,
    magicBonus,
    modifiers,
    grantedSpells,
  });
}

function normalizeRuleCategory(raw: RawRecord, defaultCategory: RuleCategory): RuleCategory {
  const cat = asString(raw.category).toLowerCase();
  if (
    cat === 'condition' ||
    cat === 'action' ||
    cat === 'combat' ||
    cat === 'rest' ||
    cat === 'spellcasting' ||
    cat === 'core'
  ) {
    return cat;
  }
  const ruleType = asString(raw.ruleType).toUpperCase();
  if (ruleType === 'C') return 'combat';
  if (ruleType === 'S') return 'spellcasting';
  return defaultCategory;
}

/**
 * Normalizes a raw 5e.tools condition, action, or variantrule object into a validated `CompendiumRule`.
 */
export function normalizeRule(
  raw: RawRecord,
  defaultCategory: RuleCategory = 'core',
): CompendiumRule {
  const name = asString(raw.name, 'Unnamed Rule');
  const source = asString(raw.source, 'PHB');
  const edition = resolveRecordEdition(raw, source);

  return CompendiumRuleSchema.parse({
    id: asString(raw.id) || makeEntityId(name, source),
    name,
    source,
    edition,
    entries: normalizeEntryNodes(raw.entries),
    category: normalizeRuleCategory(raw, defaultCategory),
  });
}
