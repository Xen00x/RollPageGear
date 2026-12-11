import type { Edition, EntryNode } from '@/types/entries';

export interface SrdOptionalFeatureEntry {
  name: string;
  entries: EntryNode[];
}

const SRD_2014_OPTIONAL_FEATURES: Readonly<Record<string, SrdOptionalFeatureEntry>> = {
  // Fighting Styles (SRD 5.1)
  archery: {
    name: 'Archery',
    entries: ['You gain a +2 bonus to attack rolls you make with ranged weapons.'],
  },
  defense: {
    name: 'Defense',
    entries: ['While you are wearing armor, you gain a +1 bonus to AC.'],
  },
  dueling: {
    name: 'Dueling',
    entries: [
      'When you are wielding a melee weapon in one hand and no other weapons, you gain a +2 bonus to damage rolls with that weapon.',
    ],
  },
  'great weapon fighting': {
    name: 'Great Weapon Fighting',
    entries: [
      'When you roll a 1 or 2 on a damage die for an attack you make with a melee weapon that you are wielding with two hands, you can reroll the die and must use the new roll, even if the new roll is a 1 or a 2. The weapon must have the two-handed or versatile property for you to gain this benefit.',
    ],
  },
  protection: {
    name: 'Protection',
    entries: [
      'When a creature you can see attacks a target other than you that is within 5 feet of you, you can use your reaction to impose disadvantage on the attack roll. You must be wielding a shield.',
    ],
  },
  'two-weapon fighting': {
    name: 'Two-Weapon Fighting',
    entries: [
      'When you engage in two-weapon fighting, you can add your ability modifier to the damage of the second attack.',
    ],
  },

  // Sorcerer Metamagic (SRD 5.1)
  'careful spell': {
    name: 'Careful Spell',
    entries: [
      'When you cast a spell that forces other creatures to make a saving throw, you can protect some of those creatures from the spell’s full force. To do so, you spend 1 sorcery point and choose a number of those creatures up to your Charisma modifier (minimum of one creature). A chosen creature automatically succeeds on its saving throw against the spell.',
    ],
  },
  'distant spell': {
    name: 'Distant Spell',
    entries: [
      'When you cast a spell that has a range of 5 feet or greater, you can spend 1 sorcery point to double the range of the spell. When you cast a spell that has a range of touch, you can spend 1 sorcery point to make the range of the spell 30 feet.',
    ],
  },
  'empowered spell': {
    name: 'Empowered Spell',
    entries: [
      'When you roll damage for a spell, you can spend 1 sorcery point to reroll a number of the damage dice up to your Charisma modifier (minimum of one). You must use the new rolls. You can use Empowered Spell even if you have already used a different Metamagic option during the casting of the spell.',
    ],
  },
  'extended spell': {
    name: 'Extended Spell',
    entries: [
      'When you cast a spell that has a duration of 1 minute or longer, you can spend 1 sorcery point to double its duration, to a maximum duration of 24 hours.',
    ],
  },
  'heightened spell': {
    name: 'Heightened Spell',
    entries: [
      'When you cast a spell that forces a creature to make a saving throw to resist its effects, you can spend 3 sorcery points to give one target of the spell disadvantage on its first saving throw made against the spell.',
    ],
  },
  'quickened spell': {
    name: 'Quickened Spell',
    entries: [
      'When you cast a spell that has a casting time of 1 action, you can spend 2 sorcery points to change the casting time to 1 bonus action for this casting.',
    ],
  },
  'subtle spell': {
    name: 'Subtle Spell',
    entries: [
      'When you cast a spell, you can spend 1 sorcery point to cast it without any somatic or verbal components.',
    ],
  },
  'twinned spell': {
    name: 'Twinned Spell',
    entries: [
      'When you cast a spell that targets only one creature and doesn’t have a range of self, you can spend a number of sorcery points equal to the spell’s level to target a second creature in range with the same spell (1 sorcery point if the spell is a cantrip). To be eligible, a spell must be incapable of targeting more than one creature at the spell’s current level.',
    ],
  },

  // Warlock Pact Boons (SRD 5.1)
  'pact of the chain': {
    name: 'Pact of the Chain',
    entries: [
      'You learn the {@spell find familiar} spell and can cast it as a ritual. The spell doesn’t count against your number of spells known. When you cast the spell, you can choose one of the normal forms for your familiar or one of the following special forms: imp, pseudodragon, quasit, or sprite. Additionally, when you take the Attack action, you can forgo one of your own attacks to allow your familiar to make one attack of its own with its reaction.',
    ],
  },
  'pact of the blade': {
    name: 'Pact of the Blade',
    entries: [
      'You can use your action to create a pact weapon in your empty hand. You can choose the form that this melee weapon takes each time you create it. You are proficient with it while you wield it. This weapon counts as magical for the purpose of overcoming resistance and immunity to nonmagical attacks and damage.',
    ],
  },
  'pact of the tome': {
    name: 'Pact of the Tome',
    entries: [
      'Your patron gives you a grimoire called a Book of Shadows. When you gain this feature, choose three cantrips from any class’s spell list (the three needn’t be from the same list). While the book is on your person, you can cast those cantrips at will. They don’t count against your number of cantrips known.',
    ],
  },
};

const SRD_2024_OPTIONAL_FEATURES: Readonly<Record<string, SrdOptionalFeatureEntry>> = {
  // Sorcerer Metamagic Options (SRD 5.2.1)
  'careful spell': {
    name: 'Careful Spell',
    entries: [
      'Cost: 1 Sorcery Point. When you cast a spell that forces other creatures to make a saving throw, you can protect some of those creatures from the spell’s full force. Choose a number of those creatures up to your Charisma modifier (minimum of one creature). A chosen creature automatically succeeds on its saving throw against the spell, and it takes no damage if it would normally take half damage on a successful save.',
    ],
  },
  'distant spell': {
    name: 'Distant Spell',
    entries: [
      'Cost: 1 Sorcery Point. When you cast a spell that has a range of at least 5 feet, you can spend 1 Sorcery Point to double the spell’s range. Or when you cast a spell that has a range of Touch, you can spend 1 Sorcery Point to make the spell’s range 30 feet.',
    ],
  },
  'empowered spell': {
    name: 'Empowered Spell',
    entries: [
      'Cost: 1 Sorcery Point. When you roll damage for a spell, you can spend 1 Sorcery Point to reroll a number of the damage dice up to your Charisma modifier (minimum of one), and you must use the new rolls. You can use Empowered Spell even if you’ve already used a different Metamagic option during the casting of the spell.',
    ],
  },
  'extended spell': {
    name: 'Extended Spell',
    entries: [
      'Cost: 1 Sorcery Point. When you cast a spell that has a duration of 1 minute or longer, you can spend 1 Sorcery Point to double its duration to a maximum duration of 24 hours. If the affected spell requires Concentration, you have Advantage on any saving throw you make to maintain that Concentration.',
    ],
  },
  'heightened spell': {
    name: 'Heightened Spell',
    entries: [
      'Cost: 2 Sorcery Points. When you cast a spell that forces a creature to make a saving throw to resist its effects, you can spend 2 Sorcery Points to give one target of the spell Disadvantage on saves against the spell.',
    ],
  },
  'quickened spell': {
    name: 'Quickened Spell',
    entries: [
      'Cost: 2 Sorcery Points. When you cast a spell that has a casting time of an action, you can spend 2 Sorcery Points to change the casting time to a Bonus Action for this casting. You can’t modify a spell in this way if you’ve already cast a level 1+ spell on the current turn, nor can you cast a level 1+ spell on this turn after modifying a spell in this way.',
    ],
  },
  'seeking spell': {
    name: 'Seeking Spell',
    entries: [
      'Cost: 1 Sorcery Point. If you make an attack roll for a spell and miss, you can spend 1 Sorcery Point to reroll the d20, and you must use the new roll. You can use Seeking Spell even if you’ve already used a different Metamagic option during the casting of the spell.',
    ],
  },
  'subtle spell': {
    name: 'Subtle Spell',
    entries: [
      'Cost: 1 Sorcery Point. When you cast a spell, you can spend 1 Sorcery Point to cast it without any Verbal, Somatic, or Material components, except Material components that are consumed by the spell or that have a cost specified in the spell.',
    ],
  },
  'transmuted spell': {
    name: 'Transmuted Spell',
    entries: [
      'Cost: 1 Sorcery Point. When you cast a spell that deals a type of damage from the following list, you can spend 1 Sorcery Point to change that damage type to one of the other listed types: Acid, Cold, Fire, Lightning, Poison, Thunder.',
    ],
  },
  'twinned spell': {
    name: 'Twinned Spell',
    entries: [
      'Cost: 1 Sorcery Point. When you cast a spell, such as {@spell Charm Person|XPHB}, that can be cast with a higher-level spell slot to target an additional creature, you can spend 1 Sorcery Point to increase the spell’s effective level by 1.',
    ],
  },

  // Warlock Eldritch Invocation Options (SRD 5.2.1)
  'agonizing blast': {
    name: 'Agonizing Blast',
    entries: [
      'Prerequisite: Level 2+ Warlock, a Warlock Cantrip That Deals Damage. Choose one of your known Warlock cantrips that deals damage. You can add your Charisma modifier to that spell’s damage rolls. Repeatable: You can gain this invocation more than once; each time you do so, choose a different eligible cantrip.',
    ],
  },
  'armor of shadows': {
    name: 'Armor of Shadows',
    entries: [
      'You can cast {@spell Mage Armor|XPHB} on yourself without expending a spell slot.',
    ],
  },
  'ascendant step': {
    name: 'Ascendant Step',
    entries: [
      'Prerequisite: Level 5+ Warlock. You can cast {@spell Levitate|XPHB} on yourself without expending a spell slot.',
    ],
  },
  "devil's sight": {
    name: "Devil's Sight",
    entries: [
      'Prerequisite: Level 2+ Warlock. You can see normally in Dim Light and Darkness—both magical and nonmagical—within 120 feet of yourself.',
    ],
  },
  'devouring blade': {
    name: 'Devouring Blade',
    entries: [
      'Prerequisite: Level 12+ Warlock, Thirsting Blade Invocation. The Extra Attack of your Thirsting Blade invocation confers two extra attacks rather than one.',
    ],
  },
  'eldritch mind': {
    name: 'Eldritch Mind',
    entries: [
      'You have Advantage on Constitution saving throws that you make to maintain Concentration.',
    ],
  },
  'eldritch smite': {
    name: 'Eldritch Smite',
    entries: [
      'Prerequisite: Level 5+ Warlock, Pact of the Blade Invocation. Once per turn when you hit a creature with your pact weapon, you can expend a Pact Magic spell slot to deal an extra 1d8 Force damage to the target, plus another 1d8 per level of the spell slot, and you can give the target the Prone condition if it is Huge or smaller.',
    ],
  },
  'eldritch spear': {
    name: 'Eldritch Spear',
    entries: [
      'Prerequisite: Level 2+ Warlock, a Warlock Cantrip That Deals Damage. Choose one of your known Warlock cantrips that deals damage and has a range of 10+ feet. When you cast that spell, its range increases by a number of feet equal to 30 times your Warlock level. Repeatable: You can gain this invocation more than once for different eligible cantrips.',
    ],
  },
  'fiendish vigor': {
    name: 'Fiendish Vigor',
    entries: [
      'Prerequisite: Level 2+ Warlock. You can cast {@spell False Life|XPHB} on yourself without expending a spell slot. When you cast the spell with this feature, you don’t roll the die for the Temporary Hit Points; you automatically get the highest number on the die.',
    ],
  },
  'gaze of two minds': {
    name: 'Gaze of Two Minds',
    entries: [
      'Prerequisite: Level 5+ Warlock. You can use a Bonus Action to touch a willing creature and perceive through its senses until the end of your next turn. As long as the creature is on the same plane of existence as you, you can take a Bonus Action on subsequent turns to maintain this connection, extending the duration until the end of your next turn. While perceiving through the other creature’s senses, you benefit from any special senses possessed by that creature, and you can cast spells as if you were in your space or the other creature’s space if the two of you are within 60 feet of each other.',
    ],
  },
  'gift of the depths': {
    name: 'Gift of the Depths',
    entries: [
      'Prerequisite: Level 5+ Warlock. You can breathe underwater, and you gain a Swim Speed equal to your Speed. You can also cast {@spell Water Breathing|XPHB} once without expending a spell slot. You regain the ability to cast it in this way again when you finish a Long Rest.',
    ],
  },
  'gift of the protectors': {
    name: 'Gift of the Protectors',
    entries: [
      'Prerequisite: Level 9+ Warlock, Pact of the Tome Invocation. A new page appears in your Book of Shadows when you conjure it. With your permission, a creature can take an action to write its name on that page, which can contain a number of names equal to your Charisma modifier (minimum of one name). When any creature whose name is on the page is reduced to 0 Hit Points but not killed outright, the creature magically drops to 1 Hit Point instead. Once this magic is triggered, no creature can benefit from it until you finish a Long Rest.',
    ],
  },
  'investment of the chain master': {
    name: 'Investment of the Chain Master',
    entries: [
      'Prerequisite: Level 5+ Warlock, Pact of the Chain Invocation. When you cast {@spell Find Familiar|XPHB}, you infuse the summoned familiar with a measure of your eldritch power, granting the creature a Fly or Swim Speed of 40 feet, allowing you to command it to take the Attack action as a Bonus Action, letting it deal Necrotic or Radiant damage, using your spell save DC for its saves, and allowing you to use your Reaction to grant it Resistance to damage it takes.',
    ],
  },
  'lessons of the first ones': {
    name: 'Lessons of the First Ones',
    entries: [
      'Prerequisite: Level 2+ Warlock. You have received knowledge from an elder entity of the multiverse, allowing you to gain one Origin feat of your choice. Repeatable: You can gain this invocation more than once; each time you do so, choose a different Origin feat.',
    ],
  },
  lifedrinker: {
    name: 'Lifedrinker',
    entries: [
      'Prerequisite: Level 9+ Warlock, Pact of the Blade Invocation. Once per turn when you hit a creature with your pact weapon, you can deal an extra 1d6 Necrotic, Psychic, or Radiant damage (your choice) to the creature, and you can expend one of your Hit Point Dice to roll it and regain a number of Hit Points equal to the roll plus your Constitution modifier (minimum of 1 Hit Point).',
    ],
  },
  'mask of many faces': {
    name: 'Mask of Many Faces',
    entries: [
      'Prerequisite: Level 2+ Warlock. You can cast {@spell Disguise Self|XPHB} without expending a spell slot.',
    ],
  },
  'master of myriad forms': {
    name: 'Master of Myriad Forms',
    entries: [
      'Prerequisite: Level 5+ Warlock. You can cast {@spell Alter Self|XPHB} without expending a spell slot.',
    ],
  },
  'misty visions': {
    name: 'Misty Visions',
    entries: [
      'Prerequisite: Level 2+ Warlock. You can cast {@spell Silent Image|XPHB} without expending a spell slot.',
    ],
  },
  'one with shadows': {
    name: 'One with Shadows',
    entries: [
      'Prerequisite: Level 5+ Warlock. While you’re in an area of Dim Light or Darkness, you can cast {@spell Invisibility|XPHB} on yourself without expending a spell slot.',
    ],
  },
  'otherworldly leap': {
    name: 'Otherworldly Leap',
    entries: [
      'Prerequisite: Level 2+ Warlock. You can cast {@spell Jump|XPHB} on yourself without expending a spell slot.',
    ],
  },
  'pact of the blade': {
    name: 'Pact of the Blade',
    entries: [
      'As a Bonus Action, you can conjure a pact weapon in your hand—a Simple or Martial Melee weapon of your choice with which you bond—or create a bond with a magic weapon you touch. Until the bond ends, you have proficiency with the weapon, you can use it as a Spellcasting Focus, and whenever you attack with the bonded weapon, you can use your Charisma modifier for the attack and damage rolls instead of using Strength or Dexterity; and you can cause the weapon to deal Necrotic, Psychic, or Radiant damage or its normal damage type.',
    ],
  },
  'pact of the chain': {
    name: 'Pact of the Chain',
    entries: [
      'You learn the {@spell Find Familiar|XPHB} spell and can cast it as a Magic action without expending a spell slot. When you cast the spell, you choose one of the normal forms for your familiar or one of the following special forms: Imp, Pseudodragon, Quasit, Skeleton, Sphinx of Wonder, Sprite, or Venomous Snake. Additionally, when you take the Attack action, you can forgo one of your own attacks to allow your familiar to make one attack of its own with its Reaction.',
    ],
  },
  'pact of the tome': {
    name: 'Pact of the Tome',
    entries: [
      'Stitching together strands of shadow, you conjure forth a book in your hand at the end of a Short or Long Rest. Choose three cantrips, and choose two level 1 spells that have the Ritual tag, from any class’s spell list. While the book is on your person, you have the chosen spells prepared, and they function as Warlock spells for you. You can also use the book as a Spellcasting Focus.',
    ],
  },
  'repelling blast': {
    name: 'Repelling Blast',
    entries: [
      'Prerequisite: Level 2+ Warlock, a Warlock Cantrip That Deals Damage via an Attack Roll. Choose one of your known Warlock cantrips that requires an attack roll. When you hit a Large or smaller creature with that cantrip, you can push the creature up to 10 feet straight away from you. Repeatable: You can gain this invocation more than once for different eligible cantrips.',
    ],
  },
  'thirsting blade': {
    name: 'Thirsting Blade',
    entries: [
      'Prerequisite: Level 5+ Warlock, Pact of the Blade Invocation. You gain the Extra Attack feature for your pact weapon only. With that feature, you can attack twice with the weapon instead of once when you take the Attack action on your turn.',
    ],
  },
  'visions of distant realms': {
    name: 'Visions of Distant Realms',
    entries: [
      'Prerequisite: Level 9+ Warlock. You can cast {@spell Arcane Eye|XPHB} without expending a spell slot.',
    ],
  },
  'whispers of the grave': {
    name: 'Whispers of the Grave',
    entries: [
      'Prerequisite: Level 7+ Warlock. You can cast {@spell Speak with Dead|XPHB} without expending a spell slot.',
    ],
  },
  'witch sight': {
    name: 'Witch Sight',
    entries: [
      'Prerequisite: Level 15+ Warlock. You have Truesight with a range of 30 feet.',
    ],
  },
};

/**
 * Resolves a 5e.tools `refOptionalfeature` reference string (e.g. `"Agonizing Blast|XPHB"`, `"Archery"`)
 * into an inline SRD `entries` node. Returns `null` if not an official SRD optional feature.
 */
export function resolveSrdOptionalFeature(
  refValue: string,
  edition: Edition,
): SrdOptionalFeatureEntry | null {
  const parts = refValue.split('|');
  const rawName = (parts[0] ?? '').trim();
  const rawSource = (parts[1] ?? '').trim().toUpperCase();
  if (!rawName) return null;

  // Reject non-SRD sources (e.g. |WoW, |TCE, |XGE)
  if (rawSource && rawSource !== 'PHB' && rawSource !== 'XPHB') {
    return null;
  }

  const key = rawName.toLowerCase();
  const targetEdition: Edition =
    rawSource === 'XPHB' ? '2024' : rawSource === 'PHB' ? '2014' : edition;
  const table =
    targetEdition === '2024' ? SRD_2024_OPTIONAL_FEATURES : SRD_2014_OPTIONAL_FEATURES;
  return table[key] ?? null;
}
