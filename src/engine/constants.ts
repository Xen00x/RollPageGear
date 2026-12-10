import type { AbilityKey, SkillKey } from '@/types/entries';

export const SKILL_ABILITY_MAP: Record<SkillKey, AbilityKey> = {
  acrobatics: 'dex',
  animalHandling: 'wis',
  arcana: 'int',
  athletics: 'str',
  deception: 'cha',
  history: 'int',
  insight: 'wis',
  intimidation: 'cha',
  investigation: 'int',
  medicine: 'wis',
  nature: 'int',
  perception: 'wis',
  performance: 'cha',
  persuasion: 'cha',
  religion: 'int',
  sleightOfHand: 'dex',
  stealth: 'dex',
  survival: 'wis',
};

export const ABILITY_LABELS: Record<AbilityKey, string> = {
  str: 'Strength',
  dex: 'Dexterity',
  con: 'Constitution',
  int: 'Intelligence',
  wis: 'Wisdom',
  cha: 'Charisma',
};

export const SKILL_LABELS: Record<SkillKey, string> = {
  acrobatics: 'Acrobatics',
  animalHandling: 'Animal Handling',
  arcana: 'Arcana',
  athletics: 'Athletics',
  deception: 'Deception',
  history: 'History',
  insight: 'Insight',
  intimidation: 'Intimidation',
  investigation: 'Investigation',
  medicine: 'Medicine',
  nature: 'Nature',
  perception: 'Perception',
  performance: 'Performance',
  persuasion: 'Persuasion',
  religion: 'Religion',
  sleightOfHand: 'Sleight of Hand',
  stealth: 'Stealth',
  survival: 'Survival',
};

/** @deprecated Use ABILITY_LABELS */
export const ABILITY_LABELS_RU: Record<AbilityKey, string> = ABILITY_LABELS;

/** @deprecated Use SKILL_LABELS */
export const SKILL_LABELS_RU: Record<SkillKey, string> = SKILL_LABELS;

/**
 * Multiclass & full-caster spell slot progression table for caster levels 0..20.
 * Each row lists maximum slots for spell levels 1 through 9.
 */
export const MULTICLASS_SLOT_TABLE: readonly (readonly number[])[] = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0], // 0
  [2, 0, 0, 0, 0, 0, 0, 0, 0], // 1
  [3, 0, 0, 0, 0, 0, 0, 0, 0], // 2
  [4, 2, 0, 0, 0, 0, 0, 0, 0], // 3
  [4, 3, 0, 0, 0, 0, 0, 0, 0], // 4
  [4, 3, 2, 0, 0, 0, 0, 0, 0], // 5
  [4, 3, 3, 0, 0, 0, 0, 0, 0], // 6
  [4, 3, 3, 1, 0, 0, 0, 0, 0], // 7
  [4, 3, 3, 2, 0, 0, 0, 0, 0], // 8
  [4, 3, 3, 3, 1, 0, 0, 0, 0], // 9
  [4, 3, 3, 3, 2, 0, 0, 0, 0], // 10
  [4, 3, 3, 3, 2, 1, 0, 0, 0], // 11
  [4, 3, 3, 3, 2, 1, 0, 0, 0], // 12
  [4, 3, 3, 3, 2, 1, 1, 0, 0], // 13
  [4, 3, 3, 3, 2, 1, 1, 0, 0], // 14
  [4, 3, 3, 3, 2, 1, 1, 1, 0], // 15
  [4, 3, 3, 3, 2, 1, 1, 1, 0], // 16
  [4, 3, 3, 3, 2, 1, 1, 1, 1], // 17
  [4, 3, 3, 3, 3, 1, 1, 1, 1], // 18
  [4, 3, 3, 3, 3, 2, 1, 1, 1], // 19
  [4, 3, 3, 3, 3, 2, 2, 1, 1], // 20
] as const;

/**
 * Warlock Pact Magic slot progression table for Warlock levels 0..20.
 */
export const PACT_MAGIC_TABLE: readonly { count: number; slotLevel: number }[] = [
  { count: 0, slotLevel: 0 }, // 0
  { count: 1, slotLevel: 1 }, // 1
  { count: 2, slotLevel: 1 }, // 2
  { count: 2, slotLevel: 2 }, // 3
  { count: 2, slotLevel: 2 }, // 4
  { count: 2, slotLevel: 3 }, // 5
  { count: 2, slotLevel: 3 }, // 6
  { count: 2, slotLevel: 4 }, // 7
  { count: 2, slotLevel: 4 }, // 8
  { count: 2, slotLevel: 5 }, // 9
  { count: 2, slotLevel: 5 }, // 10
  { count: 3, slotLevel: 5 }, // 11
  { count: 3, slotLevel: 5 }, // 12
  { count: 3, slotLevel: 5 }, // 13
  { count: 3, slotLevel: 5 }, // 14
  { count: 3, slotLevel: 5 }, // 15
  { count: 3, slotLevel: 5 }, // 16
  { count: 4, slotLevel: 5 }, // 17
  { count: 4, slotLevel: 5 }, // 18
  { count: 4, slotLevel: 5 }, // 19
  { count: 4, slotLevel: 5 }, // 20
] as const;

export type ToggleId =
  | 'rage'
  | 'shield_spell'
  | 'mage_armor'
  | 'durable_magic'
  | 'bless'
  | 'guidance'
  | 'haste'
  | 'two_handed'
  | 'reckless_attack'
  | 'sneak_attack'
  | 'sharpshooter_gwm';

export interface ToggleDefinition {
  id: ToggleId;
  label: string;
  description: string;
  category: 'defense' | 'offense' | 'buff' | 'combat';
}

export const TOGGLE_DEFINITIONS: Record<ToggleId, ToggleDefinition> = {
  rage: {
    id: 'rage',
    label: 'Rage',
    description:
      'Bonus to melee Strength damage, advantage on Strength checks and saving throws, and resistance to physical damage.',
    category: 'combat',
  },
  shield_spell: {
    id: 'shield_spell',
    label: 'Shield (Spell)',
    description: '+5 bonus to AC until the start of your next turn.',
    category: 'defense',
  },
  mage_armor: {
    id: 'mage_armor',
    label: 'Mage Armor',
    description: 'Unarmored base AC becomes 13 + Dexterity modifier.',
    category: 'defense',
  },
  durable_magic: {
    id: 'durable_magic',
    label: 'Durable Magic',
    description: '+2 AC & +2 all saves while concentrating',
    category: 'defense',
  },
  bless: {
    id: 'bless',
    label: 'Bless',
    description: '+1d4 bonus to attack rolls and saving throws.',
    category: 'buff',
  },
  guidance: {
    id: 'guidance',
    label: 'Guidance',
    description: '+1d4 bonus to one ability check (skill).',
    category: 'buff',
  },
  haste: {
    id: 'haste',
    label: 'Haste',
    description: 'Doubles speed, +2 bonus to AC, and advantage on Dexterity saving throws.',
    category: 'buff',
  },
  two_handed: {
    id: 'two_handed',
    label: 'Two-Handed Grip',
    description: 'Uses the larger damage die for Versatile weapons.',
    category: 'offense',
  },
  reckless_attack: {
    id: 'reckless_attack',
    label: 'Reckless Attack',
    description: 'Advantage on melee Strength attack rolls this turn.',
    category: 'offense',
  },
  sneak_attack: {
    id: 'sneak_attack',
    label: 'Sneak Attack',
    description: 'Adds Rogue Sneak Attack damage dice when using an eligible weapon.',
    category: 'offense',
  },
  sharpshooter_gwm: {
    id: 'sharpshooter_gwm',
    label: 'Sharpshooter / Great Weapon Master',
    description: '2014: -5 attack roll for +10 damage; 2024 GWM: +PB damage with Heavy weapons.',
    category: 'offense',
  },
};
