import { z } from 'zod';

export const EDITION_VALUES = ['2014', '2024'] as const;
export const EditionSchema = z.enum(EDITION_VALUES);
export type Edition = z.infer<typeof EditionSchema>;

export const ABILITY_KEYS = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
export const AbilityKeySchema = z.enum(ABILITY_KEYS);
export type AbilityKey = z.infer<typeof AbilityKeySchema>;

export const SKILL_KEYS = [
  'acrobatics',
  'animalHandling',
  'arcana',
  'athletics',
  'deception',
  'history',
  'insight',
  'intimidation',
  'investigation',
  'medicine',
  'nature',
  'perception',
  'performance',
  'persuasion',
  'religion',
  'sleightOfHand',
  'stealth',
  'survival',
] as const;
export const SkillKeySchema = z.enum(SKILL_KEYS);
export type SkillKey = z.infer<typeof SkillKeySchema>;

export const COMPENDIUM_ENTITY_TYPES = [
  'spell',
  'class',
  'subclass',
  'species',
  'background',
  'feat',
  'item',
  'rule',
] as const;
export const CompendiumEntityTypeSchema = z.enum(COMPENDIUM_ENTITY_TYPES);
export type CompendiumEntityType = z.infer<typeof CompendiumEntityTypeSchema>;

export interface EntryListItemObject {
  type: 'item';
  name: string;
  entry?: EntryNode;
  entries?: EntryNode[];
}

export interface EntryTableRowObject {
  type: 'row';
  row: EntryNode[];
}

export interface EntrySectionNode {
  type: 'entries' | 'section' | 'inset' | 'insetReadaloud' | 'quote';
  name?: string;
  entries: EntryNode[];
}

export interface EntryListNode {
  type: 'list';
  style?: string;
  items: (EntryNode | EntryListItemObject)[];
}

export interface EntryTableNode {
  type: 'table';
  caption?: string;
  colLabels?: string[];
  colStyles?: string[];
  rows: (EntryNode[] | EntryTableRowObject)[];
}

export interface EntryAbilityNode {
  type: 'abilityDc' | 'abilityAttackMod';
  name: string;
  attributes: AbilityKey[];
}

export interface EntryGenericNode {
  type: string;
  name?: string;
  entry?: EntryNode;
  entries?: EntryNode[];
  [key: string]: unknown;
}

export type EntryNode =
  | string
  | EntrySectionNode
  | EntryListNode
  | EntryTableNode
  | EntryAbilityNode
  | EntryGenericNode;

const EntryListItemObjectSchema: z.ZodType<EntryListItemObject> = z.lazy(() =>
  z.object({
    type: z.literal('item'),
    name: z.string(),
    entry: EntryNodeSchema.optional(),
    entries: z.array(EntryNodeSchema).optional(),
  }),
);

const EntryTableRowObjectSchema: z.ZodType<EntryTableRowObject> = z.lazy(() =>
  z.object({
    type: z.literal('row'),
    row: z.array(EntryNodeSchema),
  }),
);

const EntrySectionNodeSchema: z.ZodType<EntrySectionNode> = z.lazy(() =>
  z.object({
    type: z.enum(['entries', 'section', 'inset', 'insetReadaloud', 'quote']),
    name: z.string().optional(),
    entries: z.array(EntryNodeSchema),
  }),
);

const EntryListNodeSchema: z.ZodType<EntryListNode> = z.lazy(() =>
  z.object({
    type: z.literal('list'),
    style: z.string().optional(),
    items: z.array(z.union([EntryListItemObjectSchema, EntryNodeSchema])),
  }),
);

const EntryTableNodeSchema: z.ZodType<EntryTableNode> = z.lazy(() =>
  z.object({
    type: z.literal('table'),
    caption: z.string().optional(),
    colLabels: z.array(z.string()).optional(),
    colStyles: z.array(z.string()).optional(),
    rows: z.array(z.union([z.array(EntryNodeSchema), EntryTableRowObjectSchema])),
  }),
);

const EntryAbilityNodeSchema: z.ZodType<EntryAbilityNode> = z.object({
  type: z.enum(['abilityDc', 'abilityAttackMod']),
  name: z.string(),
  attributes: z.array(AbilityKeySchema),
});

const EntryGenericNodeSchema: z.ZodType<EntryGenericNode> = z.lazy(() =>
  z
    .object({
      type: z.string(),
      name: z.string().optional(),
      entry: EntryNodeSchema.optional(),
      entries: z.array(EntryNodeSchema).optional(),
    })
    .catchall(z.unknown()),
);

/**
 * Recursive Zod schema validating 5e.tools EntryNode structures.
 */
export const EntryNodeSchema: z.ZodType<EntryNode> = z.lazy(() =>
  z.union([
    z.string(),
    EntrySectionNodeSchema,
    EntryListNodeSchema,
    EntryTableNodeSchema,
    EntryAbilityNodeSchema,
    EntryGenericNodeSchema,
  ]),
);
