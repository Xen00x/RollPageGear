import { z } from 'zod';
import {
  ABILITY_KEYS,
  AbilityKeySchema,
  COMPENDIUM_ENTITY_TYPES,
  CompendiumEntityTypeSchema,
  EDITION_VALUES,
  EditionSchema,
  EntryNodeSchema,
  SKILL_KEYS,
  SkillKeySchema,
  type AbilityKey,
  type CompendiumEntityType,
  type Edition,
  type EntryNode,
  type SkillKey,
} from '@/types/entries';

export {
  ABILITY_KEYS,
  AbilityKeySchema,
  COMPENDIUM_ENTITY_TYPES,
  CompendiumEntityTypeSchema,
  EDITION_VALUES,
  EditionSchema,
  EntryNodeSchema,
  SKILL_KEYS,
  SkillKeySchema,
};
export type { AbilityKey, CompendiumEntityType, Edition, EntryNode, SkillKey };

// ---------------------------------------------------------------------------
// Shared Rules Engine Primitives (ChoiceSpec & StatModifier)
// ---------------------------------------------------------------------------

export const ChoiceKindSchema = z.enum([
  'skill',
  'feat',
  'ability',
  'fightingStyle',
  'spell',
  'subclass',
  'language',
  'tool',
  'expertise',
  'weaponMastery',
  'featureOption',
]);
export type ChoiceKind = z.infer<typeof ChoiceKindSchema>;

export const ChoiceSpecSchema = z.object({
  id: z.string(),
  label: z.string(),
  kind: ChoiceKindSchema,
  count: z.number().int().min(1),
  from: z.array(z.string()).optional(),
  requiredLevel: z.number().int().min(1).max(20).optional(),
});
export type ChoiceSpec = z.infer<typeof ChoiceSpecSchema>;

export const ModifierOperationSchema = z.enum([
  'add',
  'set',
  'min',
  'advantage',
  'disadvantage',
  'proficiency',
  'expertise',
  'resistance',
  'immunity',
]);
export type ModifierOperation = z.infer<typeof ModifierOperationSchema>;

export const StatModifierSchema = z.object({
  id: z.string(),
  target: z.string(),
  operation: ModifierOperationSchema,
  value: z.union([z.number(), z.string()]).optional(),
  condition: z.string().optional(),
  sourceLabel: z.string(),
});
export type StatModifier = z.infer<typeof StatModifierSchema>;

// ---------------------------------------------------------------------------
// Compendium Entities (dnd_compendium)
// ---------------------------------------------------------------------------

const CompendiumBaseSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  source: z.string().min(1),
  edition: EditionSchema,
  entries: z.array(EntryNodeSchema),
  srdVersion: z.enum(['5.1', '5.2.1']).optional(),
  originId: z.string().min(1).optional(),
});

export const SpellSchoolSchema = z.enum([
  'abjuration',
  'conjuration',
  'divination',
  'enchantment',
  'evocation',
  'illusion',
  'necromancy',
  'transmutation',
]);
export type SpellSchool = z.infer<typeof SpellSchoolSchema>;

export const CompendiumSpellSchema = CompendiumBaseSchema.extend({
  level: z.number().int().min(0).max(9),
  school: SpellSchoolSchema,
  castingTime: z.string(),
  range: z.string(),
  components: z.object({
    verbal: z.boolean(),
    somatic: z.boolean(),
    material: z.string().optional(),
  }),
  duration: z.string(),
  concentration: z.boolean(),
  ritual: z.boolean(),
  classes: z.array(z.string()),
  tags: z.array(z.string()),
  higherLevel: z.array(EntryNodeSchema).optional(),
  damageInflict: z.array(z.string()).optional(),
  savingThrow: z.array(AbilityKeySchema).optional(),
  spellAttack: z.array(z.enum(['M', 'R'])).optional(),
});
export type CompendiumSpell = z.infer<typeof CompendiumSpellSchema>;

export const FeatureEntrySchema = z.object({
  id: z.string(),
  name: z.string(),
  level: z.number().int().min(1).max(20),
  entries: z.array(EntryNodeSchema),
  choiceSpec: ChoiceSpecSchema.optional(),
});
export type FeatureEntry = z.infer<typeof FeatureEntrySchema>;

export const CasterProgressionSchema = z.enum([
  'full',
  'half',
  'third',
  'pact',
  'none',
]);
export type CasterProgression = z.infer<typeof CasterProgressionSchema>;

export const CompendiumClassSchema = CompendiumBaseSchema.extend({
  hitDie: z.union([z.literal(6), z.literal(8), z.literal(10), z.literal(12)]),
  primaryAbilities: z.array(AbilityKeySchema),
  savingThrows: z.array(AbilityKeySchema),
  armorProficiencies: z.array(z.string()),
  weaponProficiencies: z.array(z.string()),
  toolProficiencies: z.array(z.string()),
  skillChoices: z.object({
    count: z.number().int().min(0),
    from: z.array(SkillKeySchema),
  }),
  spellcastingAbility: AbilityKeySchema.optional(),
  casterProgression: CasterProgressionSchema.optional(),
  subclassLevel: z.number().int().min(1).max(20),
  subclassTitle: z.string(),
  asiLevels: z.array(z.number().int().min(1).max(20)),
  featuresByLevel: z.record(z.string(), z.array(FeatureEntrySchema)),
  startingEquipment: z.array(z.string()),
});
export type CompendiumClass = z.infer<typeof CompendiumClassSchema>;

export const CompendiumSubclassSchema = CompendiumBaseSchema.extend({
  classId: z.string().min(1),
  className: z.string().min(1),
  shortName: z.string().min(1),
  featuresByLevel: z.record(z.string(), z.array(FeatureEntrySchema)),
  bonusSpells: z.record(z.string(), z.array(z.string())).optional(),
  bonusSpellsByOption: z
    .record(z.string(), z.record(z.string(), z.array(z.string())))
    .optional(),
  expandedSpells: z.record(z.string(), z.array(z.string())).optional(),
});
export type CompendiumSubclass = z.infer<typeof CompendiumSubclassSchema>;

export const PartialAbilityRecordSchema = z.object({
  str: z.number().optional(),
  dex: z.number().optional(),
  con: z.number().optional(),
  int: z.number().optional(),
  wis: z.number().optional(),
  cha: z.number().optional(),
});

export const SpeciesTraitSchema = z.object({
  name: z.string(),
  entries: z.array(EntryNodeSchema),
});

export const CompendiumSpeciesSchema = CompendiumBaseSchema.extend({
  size: z.array(z.enum(['S', 'M'])).min(1),
  speed: z.number().min(0),
  darkvision: z.number().min(0).optional(),
  languages: z.array(z.string()),
  abilityBonuses: PartialAbilityRecordSchema.optional(),
  abilityBonusFlexible: z
    .array(
      z.object({
        count: z.number().int().min(1),
        amount: z.number().int(),
      }),
    )
    .optional(),
  skillProficiencies: z.array(SkillKeySchema).optional(),
  skillChoices: z
    .object({
      count: z.number().int().min(1),
      from: z.array(SkillKeySchema),
    })
    .optional(),
  weaponProficiencies: z.array(z.string()).optional(),
  armorProficiencies: z.array(z.string()).optional(),
  traits: z.array(SpeciesTraitSchema),
});
export type CompendiumSpecies = z.infer<typeof CompendiumSpeciesSchema>;

export const CompendiumBackgroundSchema = CompendiumBaseSchema.extend({
  skillProficiencies: z.array(SkillKeySchema),
  toolProficiencies: z.array(z.string()),
  languages: z.number().int().min(0).optional(),
  abilityBonusOptions: z.array(AbilityKeySchema).optional(),
  originFeatId: z.string().optional(),
  featureName: z.string().optional(),
  startingEquipment: z.array(z.string()),
});
export type CompendiumBackground = z.infer<typeof CompendiumBackgroundSchema>;

export const FeatCategorySchema = z.enum([
  'origin',
  'general',
  'fightingStyle',
  'epicBoon',
  'standard',
]);
export type FeatCategory = z.infer<typeof FeatCategorySchema>;

export const CompendiumFeatSchema = CompendiumBaseSchema.extend({
  category: FeatCategorySchema,
  prerequisite: z.string().optional(),
  abilityChoices: z
    .array(
      z.object({
        from: z.array(AbilityKeySchema),
        amount: z.number().int(),
      }),
    )
    .optional(),
  repeatable: z.boolean().optional(),
  modifiers: z.array(StatModifierSchema).optional(),
});
export type CompendiumFeat = z.infer<typeof CompendiumFeatSchema>;

export const ItemTypeSchema = z.enum([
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
export type ItemType = z.infer<typeof ItemTypeSchema>;

export const ItemRaritySchema = z.enum([
  'none',
  'common',
  'uncommon',
  'rare',
  'veryRare',
  'legendary',
  'artifact',
]);
export type ItemRarity = z.infer<typeof ItemRaritySchema>;

export const WeaponDataSchema = z.object({
  category: z.enum(['simple', 'martial']),
  rangeType: z.enum(['melee', 'ranged']),
  damage: z.string(),
  damageType: z.string(),
  versatileDamage: z.string().optional(),
  properties: z.array(z.string()),
  range: z.string().optional(),
  mastery: z.string().optional(),
});

export const ArmorDataSchema = z.object({
  category: z.enum(['light', 'medium', 'heavy', 'shield']),
  baseAc: z.number().int().min(0),
  dexCap: z.number().int().min(0).nullable().optional(),
  strRequirement: z.number().int().min(0).optional(),
  stealthDisadvantage: z.boolean().optional(),
});

export const ItemGrantedSpellSchema = z.object({
  spellName: z.string().min(1),
  source: z.string().optional(),
  castMode: z.enum(['atWill', 'daily', 'charges', 'limited', 'ritual', 'other']),
  usesPerDay: z.number().int().min(1).optional(),
  chargeCost: z.number().int().min(1).optional(),
  maxCharges: z.number().int().min(1).optional(),
  recharge: z.string().optional(),
  requiresAttunement: z.boolean().optional(),
});
export type ItemGrantedSpell = z.infer<typeof ItemGrantedSpellSchema>;

export const CompendiumItemSchema = CompendiumBaseSchema.extend({
  type: ItemTypeSchema,
  rarity: ItemRaritySchema,
  weight: z.number().min(0),
  valueCp: z.number().min(0),
  attunement: z.union([z.boolean(), z.string()]).optional(),
  weapon: WeaponDataSchema.optional(),
  armor: ArmorDataSchema.optional(),
  magicBonus: z.number().int().optional(),
  modifiers: z.array(StatModifierSchema).optional(),
  grantedSpells: z.array(ItemGrantedSpellSchema).optional(),
});
export type CompendiumItem = z.infer<typeof CompendiumItemSchema>;

export const RuleCategorySchema = z.enum([
  'condition',
  'action',
  'combat',
  'rest',
  'spellcasting',
  'core',
]);
export type RuleCategory = z.infer<typeof RuleCategorySchema>;

export const CompendiumRuleSchema = CompendiumBaseSchema.extend({
  category: RuleCategorySchema,
});
export type CompendiumRule = z.infer<typeof CompendiumRuleSchema>;

export const ClassesChunkSchema = z.object({
  classes: z.array(CompendiumClassSchema),
  subclasses: z.array(CompendiumSubclassSchema),
});
export type ClassesChunk = z.infer<typeof ClassesChunkSchema>;

export const CompendiumCountsSchema = z.object({
  spell: z.number().int().min(0),
  class: z.number().int().min(0),
  subclass: z.number().int().min(0),
  species: z.number().int().min(0),
  background: z.number().int().min(0),
  feat: z.number().int().min(0),
  item: z.number().int().min(0),
  rule: z.number().int().min(0),
});

export const LicenseBasisSchema = z.enum([
  'cc-by-4.0',
  'ogl-1.0a',
  'original-homebrew',
  'custom-permission',
  'unspecified',
]);
export type LicenseBasis = z.infer<typeof LicenseBasisSchema>;

export const CompendiumLicenseMetaSchema = z.object({
  author: z.string().optional(),
  publisher: z.string().optional(),
  licenseBasis: LicenseBasisSchema.default('unspecified'),
  licenseName: z.string().optional(),
  licenseUrl: z
    .string()
    .refine(
      (val) => {
        const trimmed = val.trim();
        if (trimmed.length === 0) return true;
        try {
          const u = new URL(trimmed);
          return u.protocol === 'https:' || u.protocol === 'http:';
        } catch {
          return false;
        }
      },
      { message: 'licenseUrl must be a valid http:// or https:// URL' },
    )
    .optional(),
  attribution: z.string().optional(),
  modifications: z.string().optional(),
});
export type CompendiumLicenseMeta = z.infer<typeof CompendiumLicenseMetaSchema>;

export const CompendiumSourceAttributionSchema = CompendiumLicenseMetaSchema.extend({
  source: z.string().min(1),
  title: z.string().optional(),
});
export type CompendiumSourceAttribution = z.infer<typeof CompendiumSourceAttributionSchema>;

export const CompendiumManifestSchema = z.object({
  schemaVersion: z.number().int().min(1),
  contentHash: z.string().min(1),
  generatedAt: z.string(),
  isDemoDataset: z.boolean(),
  counts: CompendiumCountsSchema,
  files: z.array(z.string()),
  license: CompendiumLicenseMetaSchema.optional(),
  sourceAttributions: z.array(CompendiumSourceAttributionSchema).optional(),
});
export type CompendiumManifest = z.infer<typeof CompendiumManifestSchema>;

export type CompendiumEntity =
  | CompendiumSpell
  | CompendiumClass
  | CompendiumSubclass
  | CompendiumSpecies
  | CompendiumBackground
  | CompendiumFeat
  | CompendiumItem
  | CompendiumRule;

export interface CompendiumMetaRecord {
  key: string;
  value: unknown;
}

// ---------------------------------------------------------------------------
// User Data Entities (dnd_user_data)
// ---------------------------------------------------------------------------

export const AbilityScoresRecordSchema = z.object({
  str: z.number().int().min(1).max(30),
  dex: z.number().int().min(1).max(30),
  con: z.number().int().min(1).max(30),
  int: z.number().int().min(1).max(30),
  wis: z.number().int().min(1).max(30),
  cha: z.number().int().min(1).max(30),
});
export type AbilityScoresRecord = z.infer<typeof AbilityScoresRecordSchema>;

export const InventoryEntrySchema = z.object({
  id: z.string(),
  itemId: z.string().nullable(),
  name: z.string(),
  quantity: z.number().int().min(0),
  equipped: z.boolean(),
  attuned: z.boolean().optional(),
  customWeight: z.number().min(0).optional(),
  magicBonus: z.number().int().optional(),
  notes: z.string().optional(),
});
export type InventoryEntry = z.infer<typeof InventoryEntrySchema>;

export const CustomFeatureSchema = z.object({
  id: z.string(),
  name: z.string(),
  sourceLabel: z.string().optional(),
  entries: z.array(EntryNodeSchema),
  modifiers: z.array(StatModifierSchema).optional(),
});
export type CustomFeature = z.infer<typeof CustomFeatureSchema>;

export const CustomItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: ItemTypeSchema,
  weight: z.number().min(0),
  quantity: z.number().int().min(0),
  equipped: z.boolean(),
  attuned: z.boolean().optional(),
  entries: z.array(EntryNodeSchema),
  modifiers: z.array(StatModifierSchema).optional(),
});
export type CustomItem = z.infer<typeof CustomItemSchema>;

export const CustomSpellSchema = z.object({
  id: z.string(),
  name: z.string(),
  level: z.number().int().min(0).max(9),
  school: SpellSchoolSchema,
  castingTime: z.string(),
  range: z.string(),
  duration: z.string(),
  concentration: z.boolean(),
  ritual: z.boolean(),
  entries: z.array(EntryNodeSchema),
});
export type CustomSpell = z.infer<typeof CustomSpellSchema>;

export const CharacterClassChoiceSchema = z.object({
  classId: z.string(),
  subclassId: z.string().optional(),
  level: z.number().int().min(1).max(20),
  hpPerLevel: z.array(z.number().int().min(0)),
});
export type CharacterClassChoice = z.infer<typeof CharacterClassChoiceSchema>;

export const RulesModeSchema = z.enum(['strict', 'campaign', 'homebrew']);
export type RulesMode = z.infer<typeof RulesModeSchema>;

export const LifeStatusSchema = z.enum(['alive', 'dying', 'stable', 'dead']);
export type LifeStatus = z.infer<typeof LifeStatusSchema>;

export const TurnStateSchema = z.object({
  actionUsed: z.boolean().optional(),
  bonusActionUsed: z.boolean().optional(),
  reactionUsed: z.boolean().optional(),
  movementUsed: z.number().min(0).optional(),
  extraAttacksUsed: z.number().int().min(0).optional(),
  concentratingSpell: z.string().nullable().optional(),
  sneakAttackUsed: z.boolean().optional(),
  nickUsed: z.boolean().optional(),
  cleaveUsed: z.boolean().optional(),
  spellSlotSpentThisTurn: z.boolean().optional(),
});
export type TurnState = z.infer<typeof TurnStateSchema>;

export const CharacterNotesSchema = z.object({
  sessionNotes: z.string().optional(),
  backstory: z.string().optional(),
  appearance: z.string().optional(),
  alliesAndOrgs: z.string().optional(),
  questsAndLoot: z.string().optional(),
});
export type CharacterNotes = z.infer<typeof CharacterNotesSchema>;

export const CharacterRecordSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  edition: EditionSchema,
  updatedAt: z.number().int(),
  revision: z.number().int().min(1),
  isDraft: z.boolean().optional(),
  rulesConfig: z.object({
    allowedSources: z.array(z.string()),
    hpMode: z.enum(['fixed', 'rolled']),
    abilityGenMethod: z.enum(['standardArray', 'pointBuy', 'rolled', 'manual']),
    useTashaAbilityRules: z.boolean(),
    rulesMode: RulesModeSchema.optional(),
    ignoreEncumbrance: z.boolean().optional(),
    ignoreCoinWeight: z.boolean().optional(),
  }),
  choices: z.object({
    baseAbilities: AbilityScoresRecordSchema,
    speciesId: z.string().nullable(),
    backgroundId: z.string().nullable(),
    classes: z.array(CharacterClassChoiceSchema),
    selections: z.record(z.string(), z.array(z.string())),
    preparedSpellIds: z.array(z.string()),
    knownSpellIds: z.array(z.string()).optional(),
    inventory: z.array(InventoryEntrySchema),
    languages: z.array(z.string()).optional(),
    toolProficiencies: z.array(z.string()).optional(),
  }),
  state: z.object({
    currentHp: z.number().int(),
    tempHp: z.number().int().min(0),
    usedSpellSlots: z.record(z.string(), z.number().int().min(0)),
    hitDiceUsed: z.record(z.string(), z.number().int().min(0)),
    deathSaves: z.object({
      successes: z.number().int().min(0).max(3),
      failures: z.number().int().min(0).max(3),
    }),
    activeConditions: z.array(z.string()),
    activeToggles: z.array(z.string()),
    currency: z.object({
      cp: z.number().int().min(0),
      sp: z.number().int().min(0),
      ep: z.number().int().min(0),
      gp: z.number().int().min(0),
      pp: z.number().int().min(0),
    }),
    customOverrides: z.record(z.string(), z.union([z.number(), z.string()])),
    heroicInspiration: z.boolean().optional(),
    resourceUses: z.record(z.string(), z.number().int().min(0)).optional(),
    lifeStatus: LifeStatusSchema.optional(),
    weaponAbilityOverrides: z.record(z.string(), AbilityKeySchema).optional(),
    turnState: TurnStateSchema.optional(),
  }),
  custom: z.object({
    features: z.array(CustomFeatureSchema),
    items: z.array(CustomItemSchema),
    spells: z.array(CustomSpellSchema),
    modifiers: z.array(StatModifierSchema),
  }),
  notes: CharacterNotesSchema.optional(),
});
export type CharacterRecord = z.infer<typeof CharacterRecordSchema>;

export const HomebrewRecordSchema = z.object({
  id: z.string().min(1),
  entityType: CompendiumEntityTypeSchema,
  name: z.string().min(1),
  edition: EditionSchema,
  data: z.record(z.string(), z.unknown()),
  updatedAt: z.number().int(),
});
export type HomebrewRecord = z.infer<typeof HomebrewRecordSchema>;

export const RollHistoryRecordSchema = z.object({
  id: z.number().int().optional(),
  characterId: z.string().nullable(),
  label: z.string(),
  formula: z.string(),
  total: z.number().int(),
  rolls: z.array(z.number().int()),
  modifier: z.number().int(),
  isCrit: z.boolean(),
  isFumble: z.boolean(),
  advantageMode: z.enum(['normal', 'advantage', 'disadvantage']),
  timestamp: z.number().int(),
});
export type RollHistoryRecord = z.infer<typeof RollHistoryRecordSchema>;

export const AppSettingsRecordSchema = z.object({
  key: z.string().min(1),
  value: z.unknown(),
});
export type AppSettingsRecord = z.infer<typeof AppSettingsRecordSchema>;

// ---------------------------------------------------------------------------
// Search & Web Worker Contracts
// ---------------------------------------------------------------------------

export const SearchFiltersSchema = z.object({
  edition: z.union([EditionSchema, z.literal('all')]).optional(),
  entityTypes: z.array(CompendiumEntityTypeSchema).optional(),
  source: z.string().optional(),
  spellLevel: z.number().int().min(0).max(9).optional(),
  school: SpellSchoolSchema.optional(),
  className: z.string().optional(),
  itemType: ItemTypeSchema.optional(),
  rarity: ItemRaritySchema.optional(),
  limit: z.number().int().min(1).max(500).optional(),
});
export type SearchFilters = z.infer<typeof SearchFiltersSchema>;

export const SearchResultItemSchema = z.object({
  id: z.string(),
  entityType: CompendiumEntityTypeSchema,
  name: z.string(),
  source: z.string(),
  edition: EditionSchema,
  subtitle: z.string(),
  score: z.number(),
  snippet: z.string().optional(),
  level: z.number().int().optional(),
  school: z.string().optional(),
  category: z.string().optional(),
  itemType: z.string().optional(),
  rarity: z.string().optional(),
});
export type SearchResultItem = z.infer<typeof SearchResultItemSchema>;
