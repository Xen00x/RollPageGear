import {
  SKILL_KEYS,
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
  type FeatureEntry,
} from '@/db/schemas';
import { makeEntityId } from '@/etl/normalizer';

export interface CompendiumDataset {
  isDemoDataset: boolean;
  spells: CompendiumSpell[];
  classes: CompendiumClass[];
  subclasses: CompendiumSubclass[];
  species: CompendiumSpecies[];
  backgrounds: CompendiumBackground[];
  feats: CompendiumFeat[];
  items: CompendiumItem[];
  rules: CompendiumRule[];
}

function feature(
  ownerId: string,
  name: string,
  level: number,
  entries: EntryNode[],
  choiceSpec?: FeatureEntry['choiceSpec'],
): FeatureEntry {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return {
    id: `${ownerId}_${slug}_l${level}`,
    name,
    level,
    entries,
    choiceSpec,
  };
}

function buildClassesAndSubclasses(): {
  classes: CompendiumClass[];
  subclasses: CompendiumSubclass[];
} {
  const editions: Edition[] = ['2014', '2024'];
  const classes: CompendiumClass[] = [];
  const subclasses: CompendiumSubclass[] = [];

  for (const edition of editions) {
    const source = edition === '2024' ? 'XPHB' : 'PHB';

    // 1. Fighter
    const fighterId = makeEntityId('Fighter', source);
    classes.push({
      id: fighterId,
      name: 'Fighter',
      source,
      edition,
      entries: [
        edition === '2024'
          ? 'Fighters rule many battlefields. Questing knights, royal champions, elite soldiers, and hardened mercenaries—all share an unparalleled mastery with weapons and armor.'
          : 'A master of martial combat, skilled with a variety of weapons and armor.',
      ],
      hitDie: 10,
      primaryAbilities: ['str', 'dex'],
      savingThrows: ['str', 'con'],
      armorProficiencies: ['Light armor', 'Medium armor', 'Heavy armor', 'Shields'],
      weaponProficiencies: ['Simple weapons', 'Martial weapons'],
      toolProficiencies: [],
      skillChoices: {
        count: 2,
        from: [
          'acrobatics',
          'animalHandling',
          'athletics',
          'history',
          'insight',
          'intimidation',
          'perception',
          'survival',
        ],
      },
      casterProgression: 'none',
      subclassLevel: 3,
      subclassTitle: edition === '2024' ? 'Fighter Subclass' : 'Martial Archetype',
      asiLevels: [4, 6, 8, 12, 14, 16, 19],
      startingEquipment: ['Chain Mail', 'Longsword', 'Shield', "Explorer's Pack"],
      featuresByLevel: {
        '1': [
          feature(
            fighterId,
            'Fighting Style',
            1,
            [
              edition === '2024'
                ? 'You gain a Fighting Style feat of your choice. Defense, Dueling, Great Weapon Fighting, and Archery are common options.'
                : 'You adopt a particular style of fighting as your specialty.',
            ],
            {
              id: `${fighterId}_fighting_style`,
              label: 'Fighting Style',
              kind: 'fightingStyle',
              count: 1,
              from: ['Archery', 'Defense', 'Dueling', 'Great Weapon Fighting', 'Protection', 'Two-Weapon Fighting'],
              requiredLevel: 1,
            },
          ),
          feature(fighterId, 'Second Wind', 1, [
            edition === '2024'
              ? 'You have a limited well of physical and mental stamina. As a Bonus Action, you can regain Hit Points equal to {@dice 1d10} plus your Fighter level. You can use this twice per Long Rest and regain one use on a Short Rest.'
              : 'You have a limited well of stamina that you can draw on to protect yourself from harm. On your turn, you can use a bonus action to regain hit points equal to {@dice 1d10} + your fighter level.',
          ]),
          ...(edition === '2024'
            ? [
                feature(
                  fighterId,
                  'Weapon Mastery',
                  1,
                  [
                    'Your training with weapons allows you to use the mastery properties of three kinds of Simple or Martial weapons of your choice.',
                  ],
                  {
                    id: `${fighterId}_weapon_mastery_1`,
                    label: 'Weapon Mastery',
                    kind: 'weaponMastery',
                    count: 3,
                    from: ['Longsword', 'Greatsword', 'Rapier', 'Dagger', 'Shortbow', 'Longbow', 'Quarterstaff'],
                    requiredLevel: 1,
                  },
                ),
              ]
            : []),
        ],
        '2': [
          feature(fighterId, 'Action Surge', 2, [
            'You can push yourself beyond your normal limits for a moment. On your turn, you can take one additional action.',
          ]),
          ...(edition === '2024'
            ? [
                feature(fighterId, 'Tactical Mind', 2, [
                  'When you fail an ability check, you can expend a use of your Second Wind to roll {@dice 1d10} and add the number rolled to the ability check, potentially turning it into a success.',
                ]),
              ]
            : []),
        ],
        '3': [
          feature(
            fighterId,
            edition === '2024' ? 'Fighter Subclass' : 'Martial Archetype',
            3,
            ['You choose a martial specialty that shapes your combat techniques.'],
            {
              id: `${fighterId}_subclass`,
              label: edition === '2024' ? 'Fighter Subclass' : 'Martial Archetype',
              kind: 'subclass',
              count: 1,
              requiredLevel: 3,
            },
          ),
        ],
        '4': [
          feature(fighterId, 'Ability Score Improvement', 4, [
            'You increase one ability score by 2, or two ability scores by 1 (or choose a feat).',
          ]),
        ],
        '5': [
          feature(fighterId, 'Extra Attack', 5, [
            'You can attack twice, instead of once, whenever you take the Attack action on your turn.',
          ]),
        ],
      },
    });

    const championId = makeEntityId('Champion', source, 'Fighter');
    subclasses.push({
      id: championId,
      name: 'Champion',
      source,
      edition,
      classId: fighterId,
      className: 'Fighter',
      shortName: 'Champion',
      entries: ['A Champion pursues physical excellence and devastating critical hits in battle.'],
      featuresByLevel: {
        '3': [
          feature(championId, 'Improved Critical', 3, [
            'Your attack rolls with weapons and Unarmed Strikes can score a Critical Hit on a roll of 19 or 20 on the d20.',
          ]),
          ...(edition === '2024'
            ? [
                feature(championId, 'Remarkable Athlete', 3, [
                  'You have Advantage on Initiative rolls and Strength (Athletics) checks.',
                ]),
              ]
            : []),
        ],
      },
    });

    const battleMasterId = makeEntityId('Battle Master', source, 'Fighter');
    subclasses.push({
      id: battleMasterId,
      name: 'Battle Master',
      source,
      edition,
      classId: fighterId,
      className: 'Fighter',
      shortName: 'Battle Master',
      entries: ['Battle Masters employ martial techniques passed down through generations of tacticians.'],
      featuresByLevel: {
        '3': [
          feature(battleMasterId, 'Combat Superiority', 3, [
            'You learn maneuvers that are fueled by special dice called Superiority Dice (four {@dice d8}s). Save DC equals 8 + Proficiency Bonus + Strength or Dexterity modifier.',
          ]),
        ],
      },
    });

    // 2. Wizard
    const wizardId = makeEntityId('Wizard', source);
    const wizardSubclassLevel = edition === '2024' ? 3 : 2;
    classes.push({
      id: wizardId,
      name: 'Wizard',
      source,
      edition,
      entries: [
        'Wizards are supreme magic-users, defined and united as a class by the spells they cast from their spellbooks.',
      ],
      hitDie: 6,
      primaryAbilities: ['int'],
      savingThrows: ['int', 'wis'],
      armorProficiencies: [],
      weaponProficiencies: edition === '2024' ? ['Simple weapons'] : ['Daggers', 'Darts', 'Slings', 'Quarterstaffs', 'Light crossbows'],
      toolProficiencies: [],
      skillChoices: {
        count: 2,
        from: ['arcana', 'history', 'insight', 'investigation', 'medicine', 'religion'],
      },
      spellcastingAbility: 'int',
      casterProgression: 'full',
      subclassLevel: wizardSubclassLevel,
      subclassTitle: edition === '2024' ? 'Wizard Subclass' : 'Arcane Tradition',
      asiLevels: [4, 8, 12, 16, 19],
      startingEquipment: ['Quarterstaff', 'Arcane Focus', 'Component Pouch', "Explorer's Pack"],
      featuresByLevel: {
        '1': [
          feature(wizardId, 'Spellcasting', 1, [
            'As a student of arcane magic, you have a spellbook containing spells that show the first glimmerings of your true power.',
          ]),
          feature(wizardId, 'Arcane Recovery', 1, [
            'Once per day when you finish a Short Rest, you can choose expended spell slots to recover with a combined level equal to or less than half your Wizard level (rounded up).',
          ]),
        ],
        '2': [
          ...(edition === '2024'
            ? [
                feature(
                  wizardId,
                  'Scholar',
                  2,
                  ['While studying magic, you also specialized in another field of study, gaining Expertise in one Wizard skill.'],
                  {
                    id: `${wizardId}_scholar_expertise`,
                    label: 'Scholar Expertise',
                    kind: 'expertise',
                    count: 1,
                    from: ['arcana', 'history', 'investigation', 'medicine', 'religion'],
                    requiredLevel: 2,
                  },
                ),
              ]
            : [
                feature(
                  wizardId,
                  'Arcane Tradition',
                  2,
                  ['You choose an arcane tradition, shaping your practice of magic.'],
                  {
                    id: `${wizardId}_subclass`,
                    label: 'Arcane Tradition',
                    kind: 'subclass',
                    count: 1,
                    requiredLevel: 2,
                  },
                ),
              ]),
        ],
        '3': [
          ...(edition === '2024'
            ? [
                feature(
                  wizardId,
                  'Wizard Subclass',
                  3,
                  ['You gain a Wizard subclass of your choice, such as Evoker or Abjurer.'],
                  {
                    id: `${wizardId}_subclass`,
                    label: 'Wizard Subclass',
                    kind: 'subclass',
                    count: 1,
                    requiredLevel: 3,
                  },
                ),
              ]
            : [
                feature(wizardId, '2nd-Level Spells', 3, [
                  'You unlock the ability to prepare and cast 2nd-level Wizard spells.',
                ]),
              ]),
        ],
        '4': [
          feature(wizardId, 'Ability Score Improvement', 4, [
            'You increase one ability score by 2, or two ability scores by 1 (or choose a feat).',
          ]),
        ],
        '5': [
          feature(
            wizardId,
            edition === '2024' ? 'Memorize Spell' : '3rd-Level Spells',
            5,
            [
              edition === '2024'
                ? 'Whenever you finish a Short Rest, you can study your spellbook and replace one of the level 1+ Wizard spells you have prepared with another level 1+ spell from your book.'
                : 'You unlock the ability to prepare and cast 3rd-level Wizard spells such as {@spell Fireball}.',
            ],
          ),
        ],
      },
    });

    const evokerName = edition === '2024' ? 'Evoker' : 'School of Evocation';
    const evokerId = makeEntityId(evokerName, source, 'Wizard');
    subclasses.push({
      id: evokerId,
      name: evokerName,
      source,
      edition,
      classId: wizardId,
      className: 'Wizard',
      shortName: evokerName,
      entries: ['You focus your study on magic that creates powerful elemental effects such as bitter cold, searing flame, and rolling thunder.'],
      featuresByLevel: {
        [String(wizardSubclassLevel)]: [
          feature(evokerId, 'Sculpt Spells', wizardSubclassLevel, [
            'You can create pockets of safety within the effects of your Evocation spells so chosen allies automatically succeed on their saving throws and take no damage.',
          ]),
        ],
      },
    });

    const abjurerName = edition === '2024' ? 'Abjurer' : 'School of Abjuration';
    const abjurerId = makeEntityId(abjurerName, source, 'Wizard');
    subclasses.push({
      id: abjurerId,
      name: abjurerName,
      source,
      edition,
      classId: wizardId,
      className: 'Wizard',
      shortName: abjurerName,
      entries: ['Your study of magic focuses on wards, barriers, and banishing hostile magic.'],
      featuresByLevel: {
        [String(wizardSubclassLevel)]: [
          feature(abjurerId, 'Arcane Ward', wizardSubclassLevel, [
            'You can weave magic around yourself for protection, creating a magical ward with Hit Points equal to twice your Wizard level + your Intelligence modifier.',
          ]),
        ],
      },
    });

    // 3. Cleric
    const clericId = makeEntityId('Cleric', source);
    const clericSubclassLevel = edition === '2024' ? 3 : 1;
    classes.push({
      id: clericId,
      name: 'Cleric',
      source,
      edition,
      entries: [
        'Clerics draw power from the realms of the gods and harness it to work miracles of healing and radiance.',
      ],
      hitDie: 8,
      primaryAbilities: ['wis'],
      savingThrows: ['wis', 'cha'],
      armorProficiencies: ['Light armor', 'Medium armor', 'Shields'],
      weaponProficiencies: ['Simple weapons'],
      toolProficiencies: [],
      skillChoices: {
        count: 2,
        from: ['history', 'insight', 'medicine', 'persuasion', 'religion'],
      },
      spellcastingAbility: 'wis',
      casterProgression: 'full',
      subclassLevel: clericSubclassLevel,
      subclassTitle: edition === '2024' ? 'Cleric Subclass' : 'Divine Domain',
      asiLevels: [4, 8, 12, 16, 19],
      startingEquipment: ['Scale Mail', 'Shield', 'Quarterstaff', "Explorer's Pack"],
      featuresByLevel: {
        '1': [
          feature(clericId, 'Spellcasting', 1, [
            'You have learned to cast spells through prayer and meditation.',
          ]),
          ...(edition === '2024'
            ? [
                feature(clericId, 'Divine Order', 1, [
                  'You have dedicated yourself to one of the following sacred roles: Protector (Martial weapons and Heavy armor) or Thaumaturge (extra cantrip and Arcana/Religion bonus).',
                ]),
              ]
            : [
                feature(
                  clericId,
                  'Divine Domain',
                  1,
                  ['Choose one domain related to your deity, such as Life or Light.'],
                  {
                    id: `${clericId}_subclass`,
                    label: 'Divine Domain',
                    kind: 'subclass',
                    count: 1,
                    requiredLevel: 1,
                  },
                ),
              ]),
        ],
        '2': [
          feature(clericId, 'Channel Divinity', 2, [
            edition === '2024'
              ? 'You can channel divine energy directly from the Outer Planes to fuel magical effects like Divine Spark or Turn Undead.'
              : 'You gain the ability to channel divine energy directly from your deity, using that energy to fuel magical effects such as Turn Undead.',
          ]),
        ],
        '3': [
          ...(edition === '2024'
            ? [
                feature(
                  clericId,
                  'Cleric Subclass',
                  3,
                  ['You gain a Cleric subclass of your choice, such as Life Domain or Light Domain.'],
                  {
                    id: `${clericId}_subclass`,
                    label: 'Cleric Subclass',
                    kind: 'subclass',
                    count: 1,
                    requiredLevel: 3,
                  },
                ),
              ]
            : [
                feature(clericId, '2nd-Level Spells', 3, [
                  'You unlock the ability to prepare and cast 2nd-level Cleric spells.',
                ]),
              ]),
        ],
        '4': [
          feature(clericId, 'Ability Score Improvement', 4, [
            'You increase one ability score by 2, or two ability scores by 1 (or choose a feat).',
          ]),
        ],
        '5': [
          feature(clericId, edition === '2024' ? 'Sear Undead' : 'Destroy Undead', 5, [
            edition === '2024'
              ? 'When you use Turn Undead, you can roll a number of d8s equal to your Wisdom modifier and deal that much Radiant damage to each undead that fails its save.'
              : 'When an undead fails its saving throw against your Turn Undead feature, the creature is instantly destroyed if its challenge rating is at or below 1/2.',
          ]),
        ],
      },
    });

    const lifeId = makeEntityId('Life Domain', source, 'Cleric');
    subclasses.push({
      id: lifeId,
      name: 'Life Domain',
      source,
      edition,
      classId: clericId,
      className: 'Cleric',
      shortName: 'Life',
      entries: ['The Life Domain focuses on the vibrant positive energy that sustains all life.'],
      bonusSpells: {
        '1': [makeEntityId('Bless', source), makeEntityId('Cure Wounds', source)],
        '3': [makeEntityId('Spiritual Weapon', source)],
        '5': [makeEntityId('Revivify', source)],
      },
      featuresByLevel: {
        [String(clericSubclassLevel)]: [
          feature(lifeId, 'Disciple of Life', clericSubclassLevel, [
            'When a spell you cast with a spell slot restores Hit Points to a creature, that creature regains additional Hit Points equal to 2 + the spell slot level.',
          ]),
        ],
      },
    });

    const lightId = makeEntityId('Light Domain', source, 'Cleric');
    subclasses.push({
      id: lightId,
      name: 'Light Domain',
      source,
      edition,
      classId: clericId,
      className: 'Cleric',
      shortName: 'Light',
      entries: ['The Light Domain emphasizes radiant fire, vigilance, and banishing darkness.'],
      bonusSpells: {
        '3': [makeEntityId('Misty Step', source)],
        '5': [makeEntityId('Fireball', source)],
      },
      featuresByLevel: {
        [String(clericSubclassLevel)]: [
          feature(lightId, 'Warding Flare', clericSubclassLevel, [
            'When a creature within 30 feet makes an attack roll, you can use your Reaction to impose Disadvantage on the attack roll.',
          ]),
        ],
      },
    });

    // 4. Rogue
    const rogueId = makeEntityId('Rogue', source);
    classes.push({
      id: rogueId,
      name: 'Rogue',
      source,
      edition,
      entries: [
        'Rogues rely on skill, stealth, and their foes’ vulnerabilities to get the upper hand in any situation.',
      ],
      hitDie: 8,
      primaryAbilities: ['dex'],
      savingThrows: ['dex', 'int'],
      armorProficiencies: ['Light armor'],
      weaponProficiencies: edition === '2024' ? ['Simple weapons', 'Martial weapons with Finesse or Light'] : ['Simple weapons', 'Hand crossbows', 'Longswords', 'Rapiers', 'Shortswords'],
      toolProficiencies: ["Thieves' Tools"],
      skillChoices: {
        count: 4,
        from: [
          'acrobatics',
          'athletics',
          'deception',
          'insight',
          'intimidation',
          'investigation',
          'perception',
          'performance',
          'persuasion',
          'sleightOfHand',
          'stealth',
        ],
      },
      casterProgression: 'none',
      subclassLevel: 3,
      subclassTitle: edition === '2024' ? 'Rogue Subclass' : 'Roguish Archetype',
      asiLevels: [4, 8, 10, 12, 16, 19],
      startingEquipment: ['Leather Armor', 'Rapier', 'Dagger', 'Shortbow', "Thieves' Tools", "Explorer's Pack"],
      featuresByLevel: {
        '1': [
          feature(
            rogueId,
            'Expertise',
            1,
            ['Choose two of your skill proficiencies. Your Proficiency Bonus is doubled for any ability check you make that uses either of the chosen proficiencies.'],
            {
              id: `${rogueId}_expertise_1`,
              label: 'Rogue Expertise',
              kind: 'expertise',
              count: 2,
              requiredLevel: 1,
            },
          ),
          feature(rogueId, 'Sneak Attack', 1, [
            'Once per turn, you can deal an extra {@damage 1d6} damage to one creature you hit with an attack roll if you have Advantage on the roll and the attack uses a Finesse or Ranged weapon.',
          ]),
          feature(rogueId, "Thieves' Cant", 1, [
            'You know Thieves’ Cant, a secret mix of dialect, jargon, and code.',
          ]),
          ...(edition === '2024'
            ? [
                feature(
                  rogueId,
                  'Weapon Mastery',
                  1,
                  ['Your training with weapons allows you to use the mastery properties of two kinds of weapons with which you have proficiency.'],
                  {
                    id: `${rogueId}_weapon_mastery_1`,
                    label: 'Weapon Mastery',
                    kind: 'weaponMastery',
                    count: 2,
                    from: ['Rapier', 'Dagger', 'Shortbow'],
                    requiredLevel: 1,
                  },
                ),
              ]
            : []),
        ],
        '2': [
          feature(rogueId, 'Cunning Action', 2, [
            'On your turn, you can take a Bonus Action to take the Dash, Disengage, or Hide action.',
          ]),
        ],
        '3': [
          feature(
            rogueId,
            edition === '2024' ? 'Rogue Subclass' : 'Roguish Archetype',
            3,
            ['You choose a roguish specialty that shapes your talents.'],
            {
              id: `${rogueId}_subclass`,
              label: edition === '2024' ? 'Rogue Subclass' : 'Roguish Archetype',
              kind: 'subclass',
              count: 1,
              requiredLevel: 3,
            },
          ),
        ],
        '4': [
          feature(rogueId, 'Ability Score Improvement', 4, [
            'You increase one ability score by 2, or two ability scores by 1 (or choose a feat).',
          ]),
        ],
        '5': [
          feature(rogueId, 'Uncanny Dodge', 5, [
            'When an attacker that you can see hits you with an attack roll, you can use your Reaction to halve the attack’s damage against you.',
          ]),
          ...(edition === '2024'
            ? [
                feature(rogueId, 'Cunning Strike', 5, [
                  'You have developed cunning ways to use your Sneak Attack, trading {@dice 1d6} of Sneak Attack damage to apply Poison, Trip, or Withdraw effects.',
                ]),
              ]
            : []),
        ],
      },
    });

    const thiefId = makeEntityId('Thief', source, 'Rogue');
    subclasses.push({
      id: thiefId,
      name: 'Thief',
      source,
      edition,
      classId: rogueId,
      className: 'Rogue',
      shortName: 'Thief',
      entries: ['You hone your skills in the larcenous arts, agility, and quick hands.'],
      featuresByLevel: {
        '3': [
          feature(thiefId, 'Fast Hands', 3, [
            "As a Bonus Action, you can make a Dexterity (Sleight of Hand) check to pick a lock or disarm a trap with Thieves' Tools, or take the Utilize action.",
          ]),
          feature(thiefId, 'Second-Story Work', 3, [
            'You gain a Climb Speed equal to your Speed, and you can determine your jump distance using Dexterity.',
          ]),
        ],
      },
    });

    const tricksterId = makeEntityId('Arcane Trickster', source, 'Rogue');
    subclasses.push({
      id: tricksterId,
      name: 'Arcane Trickster',
      source,
      edition,
      classId: rogueId,
      className: 'Rogue',
      shortName: 'Arcane Trickster',
      entries: ['You augment your roguish agility and stealth with illusion and enchantment spells.'],
      featuresByLevel: {
        '3': [
          feature(tricksterId, 'Spellcasting', 3, [
            'You learn Wizard cantrips including Mage Hand and prepare Wizard spells using Intelligence as your spellcasting ability.',
          ]),
          feature(tricksterId, 'Mage Hand Legerdemain', 3, [
            'When you cast Mage Hand, the spectral hand is invisible and can stow, retrieve, or manipulate locks and traps.',
          ]),
        ],
      },
    });

    // 5. Bard
    const bardId = makeEntityId('Bard', source);
    classes.push({
      id: bardId,
      name: 'Bard',
      source,
      edition,
      entries: [
        edition === '2024'
          ? 'Invoking magic through music, dance, and verse, Bards are expert inspirers of allies, controllers of foes, and versatile performers.'
          : 'An inspiring magician whose power echoes the music of creation.',
      ],
      hitDie: 8,
      primaryAbilities: ['cha'],
      savingThrows: ['dex', 'cha'],
      armorProficiencies: ['Light armor'],
      weaponProficiencies:
        edition === '2024'
          ? ['Simple weapons']
          : ['Simple weapons', 'Hand crossbows', 'Longswords', 'Rapiers', 'Shortswords'],
      toolProficiencies: ['Three musical instruments of your choice'],
      skillChoices: {
        count: 3,
        from: [...SKILL_KEYS],
      },
      spellcastingAbility: 'cha',
      casterProgression: 'full',
      subclassLevel: 3,
      subclassTitle: edition === '2024' ? 'Bard Subclass' : 'Bard College',
      asiLevels: [4, 8, 12, 16, 19],
      startingEquipment: ['Leather Armor', 'Rapier', 'Lute', "Diplomat's Pack", 'Dagger'],
      featuresByLevel: {
        '1': [
          feature(bardId, 'Spellcasting', 1, [
            'You have learned to untangle and reshape the fabric of reality in harmony with your wishes and music, using Charisma as your spellcasting ability.',
          ]),
          feature(bardId, 'Bardic Inspiration', 1, [
            'You can supernaturally inspire others through stirring words or music. As a Bonus Action, grant one creature within 60 feet a Bardic Inspiration die ({@dice 1d6}, scaling to {@dice 1d8} at 5th level, {@dice 1d10} at 10th, and {@dice 1d12} at 15th). You have uses equal to your Charisma modifier (minimum of 1).',
          ]),
        ],
        '2': [
          feature(bardId, 'Jack of All Trades', 2, [
            'You can add half your Proficiency Bonus (rounded down) to any ability check you make that uses a skill proficiency you lack and that does not already use your Proficiency Bonus, including Initiative.',
          ]),
          ...(edition === '2014'
            ? [
                feature(bardId, 'Song of Rest', 2, [
                  'You can use soothing music or oration to help revitalize your wounded allies during a short rest. Each friendly creature who regains hit points at the end of the short rest regains an extra {@dice 1d6} hit points ({@dice 1d8} at 9th level, {@dice 1d10} at 13th, {@dice 1d12} at 17th).',
                ]),
                feature(bardId, 'Magical Inspiration', 2, [
                  'If a creature has a Bardic Inspiration die from you and casts a spell that restores hit points or deals damage, the creature can roll that die and choose a target affected by the spell, adding the number rolled as a bonus to the hit points regained or damage dealt.',
                ]),
              ]
            : [
                feature(
                  bardId,
                  'Expertise',
                  2,
                  ['You gain Expertise in two of your skill proficiencies of your choice.'],
                  {
                    id: `${bardId}_expertise_2`,
                    label: 'Bard Expertise',
                    kind: 'expertise',
                    count: 2,
                    requiredLevel: 2,
                  },
                ),
              ]),
        ],
        '3': [
          feature(
            bardId,
            edition === '2024' ? 'Bard Subclass' : 'Bard College',
            3,
            ['You delve into the advanced techniques of a bardic college of your choice.'],
            {
              id: `${bardId}_subclass`,
              label: edition === '2024' ? 'Bard Subclass' : 'Bard College',
              kind: 'subclass',
              count: 1,
              requiredLevel: 3,
            },
          ),
          ...(edition === '2014'
            ? [
                feature(
                  bardId,
                  'Expertise',
                  3,
                  ['Choose two of your skill proficiencies. Your proficiency bonus is doubled for any ability check you make that uses either of the chosen proficiencies.'],
                  {
                    id: `${bardId}_expertise_3`,
                    label: 'Bard Expertise',
                    kind: 'expertise',
                    count: 2,
                    requiredLevel: 3,
                  },
                ),
              ]
            : []),
        ],
        '4': [
          feature(bardId, 'Ability Score Improvement', 4, [
            'You increase one ability score by 2, or two ability scores by 1 (or choose a feat).',
          ]),
        ],
        '5': [
          feature(bardId, 'Font of Inspiration', 5, [
            'Your Bardic Inspiration die becomes a {@dice d8}, and you regain all expended uses of Bardic Inspiration when you finish a Short or Long Rest.',
          ]),
        ],
        '6': [
          ...(edition === '2014'
            ? [
                feature(bardId, 'Countercharm', 6, [
                  'As an action, you can start a performance that lasts until the end of your next turn, granting friendly creatures within 30 feet advantage on saving throws against being {@condition frightened} or {@condition charmed}.',
                ]),
              ]
            : [
                feature(bardId, 'Bard Subclass Feature', 6, [
                  'You gain a feature granted by your Bard Subclass at 6th level.',
                ]),
              ]),
        ],
        '7': [
          ...(edition === '2024'
            ? [
                feature(bardId, 'Countercharm', 7, [
                  'You can use musical notes or words of power to disrupt mind-influencing effects. When you or a creature within 30 feet fails a saving throw against an effect that applies the {@condition charmed} or {@condition frightened} condition, you can take a Reaction to cause the save to be rerolled with Advantage.',
                ]),
              ]
            : [
                feature(bardId, '4th-Level Spells', 7, [
                  'You unlock the ability to cast 4th-level Bard spells such as {@spell Polymorph} and {@spell Greater Invisibility}.',
                ]),
              ]),
        ],
      },
    });

    const loreId = makeEntityId('College of Lore', source, 'Bard');
    subclasses.push({
      id: loreId,
      name: 'College of Lore',
      source,
      edition,
      classId: bardId,
      className: 'Bard',
      shortName: 'Lore',
      entries: [
        'Bards of the College of Lore collect spells and secrets from diverse sources, using wit and knowledge to turn the tide of battle.',
      ],
      featuresByLevel: {
        '3': [
          feature(loreId, 'Bonus Proficiencies', 3, [
            'You gain proficiency with three skills of your choice.',
          ]),
          feature(loreId, 'Cutting Words', 3, [
            'As a Reaction when a creature you can see within 60 feet makes an attack roll, ability check, or damage roll, you can expend one use of Bardic Inspiration and subtract the roll from the creature’s result.',
          ]),
        ],
        '6': [
          feature(
            loreId,
            edition === '2024' ? 'Magical Discoveries' : 'Additional Magical Secrets',
            6,
            ['You learn two spells of your choice from any class list (Cleric, Druid, or Wizard in 2024).'],
          ),
        ],
      },
    });
  }

  // College of Eloquence (2014 TCE)
  const eloquenceId = makeEntityId('College of Eloquence', 'TCE', 'Bard');
  subclasses.push({
    id: eloquenceId,
    name: 'College of Eloquence',
    source: 'TCE',
    edition: '2014',
    classId: makeEntityId('Bard', 'PHB'),
    className: 'Bard',
    shortName: 'Eloquence',
    entries: [
      'Adherents of the College of Eloquence master the art of oratory, blending persuasion, logic, and theatrical poise to sway hearts and unsettle foes.',
    ],
    featuresByLevel: {
      '3': [
        feature(eloquenceId, 'Silver Tongue', 3, [
          'You are a master at saying the right thing at the right time. When you make a Charisma (Persuasion) or Charisma (Deception) check, you can treat a d20 roll of 9 or lower as a 10.',
        ]),
        feature(eloquenceId, 'Unsettling Words', 3, [
          'As a bonus action, you can expend one use of your Bardic Inspiration and choose one creature you can see within 60 feet of you. Roll the Bardic Inspiration die. The creature must subtract the number rolled from the next saving throw it makes before the start of your next turn.',
        ]),
      ],
      '6': [
        feature(eloquenceId, 'Unfailing Inspiration', 6, [
          'When a creature adds one of your Bardic Inspiration dice to its ability check, attack roll, or saving throw and the roll still fails, the creature can keep the Bardic Inspiration die.',
        ]),
        feature(eloquenceId, 'Universal Speech', 6, [
          'As an action, choose one or more creatures within 60 feet of you, up to a number equal to your Charisma modifier (minimum of one creature). The chosen creatures can magically understand you, regardless of the language you speak, for 1 hour. Once you use this feature, you cannot use it again until you finish a long rest, unless you expend a spell slot to use it again.',
        ]),
      ],
    },
  });

  return { classes, subclasses };
}

function buildSpecies(): CompendiumSpecies[] {
  const speciesDefs: Array<{
    name: string;
    size: ('S' | 'M')[];
    speed: number;
    darkvision?: number;
    languages: string[];
    bonuses2014: Partial<Record<'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha', number>>;
    traits2014: { name: string; entries: EntryNode[] }[];
    traits2024: { name: string; entries: EntryNode[] }[];
  }> = [
    {
      name: 'Human',
      size: ['M'],
      speed: 30,
      languages: ['Common', 'One extra language'],
      bonuses2014: { str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 },
      traits2014: [
        { name: 'Versatile', entries: ['All of your ability scores increase by 1.'] },
      ],
      traits2024: [
        { name: 'Resourceful', entries: ['You gain Heroic Inspiration whenever you finish a Long Rest.'] },
        { name: 'Skillful', entries: ['You gain proficiency in one skill of your choice.'] },
        { name: 'Versatile', entries: ['You gain an Origin feat of your choice.'] },
      ],
    },
    {
      name: 'Elf',
      size: ['M'],
      speed: 30,
      darkvision: 60,
      languages: ['Common', 'Elvish'],
      bonuses2014: { dex: 2 },
      traits2014: [
        { name: 'Darkvision', entries: ['You can see in dim light within 60 feet as if it were bright light.'] },
        { name: 'Fey Ancestry', entries: ['You have advantage on saving throws against being {@condition charmed}, and magic cannot put you to sleep.'] },
        { name: 'Trance', entries: ['Elves do not sleep; they meditate deeply for 4 hours a day.'] },
      ],
      traits2024: [
        { name: 'Darkvision', entries: ['You have Darkvision with a range of 60 feet.'] },
        { name: 'Elven Lineage', entries: ['Choose Drow, High Elf, or Wood Elf to gain lineage magic and traits.'] },
        { name: 'Fey Ancestry', entries: ['You have Advantage on saving throws you make to avoid or end the {@condition charmed} condition.'] },
        { name: 'Keen Senses', entries: ['You have proficiency in Insight, Perception, or Survival.'] },
      ],
    },
    {
      name: 'Dwarf',
      size: ['M'],
      speed: 30,
      darkvision: 60,
      languages: ['Common', 'Dwarvish'],
      bonuses2014: { con: 2 },
      traits2014: [
        { name: 'Dwarven Resilience', entries: ['You have advantage on saving throws against poison, and resistance against poison damage.'] },
        { name: 'Stonecunning', entries: ['Whenever you make a History check related to the origin of stonework, you are considered proficient.'] },
      ],
      traits2024: [
        { name: 'Darkvision', entries: ['You have Darkvision with a range of 120 feet.'] },
        { name: 'Dwarven Resilience', entries: ['You have Resistance to Poison damage and Advantage on saving throws to avoid or end the {@condition poisoned} condition.'] },
        { name: 'Dwarven Toughness', entries: ['Your Hit Point maximum increases by 1, and it increases by 1 again whenever you gain a level.'] },
      ],
    },
    {
      name: 'Halfling',
      size: ['S'],
      speed: 25,
      languages: ['Common', 'Halfling'],
      bonuses2014: { dex: 2 },
      traits2014: [
        { name: 'Lucky', entries: ['When you roll a 1 on the d20 for an attack roll, ability check, or saving throw, you can reroll the die.'] },
        { name: 'Brave', entries: ['You have advantage on saving throws against being {@condition frightened}.'] },
      ],
      traits2024: [
        { name: 'Brave', entries: ['You have Advantage on saving throws to avoid or end the {@condition frightened} condition.'] },
        { name: 'Luck', entries: ['When you roll a 1 on the d20 of a D20 Test, you can reroll the die and must use the new roll.'] },
        { name: 'Naturally Stealthy', entries: ['You can take the Hide action even when you are obscured only by a creature at least one size larger than you.'] },
      ],
    },
    {
      name: 'Tiefling',
      size: ['M'],
      speed: 30,
      darkvision: 60,
      languages: ['Common', 'Infernal'],
      bonuses2014: { int: 1, cha: 2 },
      traits2014: [
        { name: 'Hellish Resistance', entries: ['You have resistance to fire damage.'] },
        { name: 'Infernal Legacy', entries: ['You know the Thaumaturgy cantrip and unlock Hellish Rebuke at 3rd level.'] },
      ],
      traits2024: [
        { name: 'Darkvision', entries: ['You have Darkvision with a range of 60 feet.'] },
        { name: 'Fiendish Legacy', entries: ['Choose Abyssal, Chthonic, or Infernal legacy for resistance and innate spells.'] },
        { name: 'Otherworldly Presence', entries: ['You know the Thaumaturgy cantrip.'] },
      ],
    },
    {
      name: 'Dragonborn',
      size: ['M'],
      speed: 30,
      languages: ['Common', 'Draconic'],
      bonuses2014: { str: 2, cha: 1 },
      traits2014: [
        { name: 'Draconic Ancestry', entries: ['You have draconic ancestry granting a breath weapon and damage resistance.'] },
        { name: 'Breath Weapon', entries: ['You can use your action to exhale destructive energy ({@damage 2d6} damage).'] },
      ],
      traits2024: [
        { name: 'Darkvision', entries: ['You have Darkvision with a range of 60 feet.'] },
        { name: 'Breath Weapon', entries: ['When you take the Attack action, you can replace one attack with an exhalation of magical energy ({@damage 1d10} damage).'] },
        { name: 'Draconic Flight', entries: ['At level 5, you can sprout spectral wings as a Bonus Action for 10 minutes.'] },
      ],
    },
  ];

  const out: CompendiumSpecies[] = [];
  for (const def of speciesDefs) {
    out.push({
      id: makeEntityId(def.name, 'PHB'),
      name: def.name,
      source: 'PHB',
      edition: '2014',
      entries: def.traits2014.map((t) => ({ type: 'entries' as const, name: t.name, entries: t.entries })),
      size: def.size,
      speed: def.speed,
      darkvision: def.darkvision,
      languages: def.languages,
      abilityBonuses: def.bonuses2014,
      traits: def.traits2014,
    });

    out.push({
      id: makeEntityId(def.name, 'XPHB'),
      name: def.name,
      source: 'XPHB',
      edition: '2024',
      entries: def.traits2024.map((t) => ({ type: 'entries' as const, name: t.name, entries: t.entries })),
      size: def.size,
      speed: def.name === 'Halfling' ? 30 : def.speed,
      darkvision: def.name === 'Dwarf' ? 120 : def.name === 'Dragonborn' ? 60 : def.darkvision,
      languages: def.languages,
      // 2024 species intentionally omit abilityBonuses (moved to Backgrounds)
      traits: def.traits2024,
    });
  }
  return out;
}

function buildFeats(): CompendiumFeat[] {
  const feats: CompendiumFeat[] = [
    // 2024 Origin Feats
    {
      id: makeEntityId('Alert', 'XPHB'),
      name: 'Alert',
      source: 'XPHB',
      edition: '2024',
      category: 'origin',
      entries: [
        'Always on the lookout for danger, you add your Proficiency Bonus to your Initiative rolls, and you can swap Initiative with a willing ally right after rolling.',
      ],
      modifiers: [
        {
          id: 'alert_xphb_init',
          target: 'initiative',
          operation: 'add',
          value: 'proficiencyBonus',
          sourceLabel: 'Alert (2024)',
        },
      ],
    },
    {
      id: makeEntityId('Magic Initiate (Wizard)', 'XPHB'),
      name: 'Magic Initiate (Wizard)',
      source: 'XPHB',
      edition: '2024',
      category: 'origin',
      repeatable: true,
      entries: [
        'You learn two cantrips of your choice from the Wizard spell list ({@spell Fire Bolt}, {@spell Minor Illusion}) and one 1st-level Wizard spell ({@spell Shield} or {@spell Mage Armor}) that you can cast once per Long Rest without a slot.',
      ],
    },
    {
      id: makeEntityId('Magic Initiate (Cleric)', 'XPHB'),
      name: 'Magic Initiate (Cleric)',
      source: 'XPHB',
      edition: '2024',
      category: 'origin',
      repeatable: true,
      entries: [
        'You learn two cantrips from the Cleric spell list ({@spell Guidance}, {@spell Sacred Flame}) and one 1st-level Cleric spell ({@spell Bless} or {@spell Cure Wounds}) that you can cast once per Long Rest without a slot.',
      ],
    },
    {
      id: makeEntityId('Skilled', 'XPHB'),
      name: 'Skilled',
      source: 'XPHB',
      edition: '2024',
      category: 'origin',
      repeatable: true,
      entries: ['You gain proficiency in any combination of three skills or tools of your choice.'],
    },
    {
      id: makeEntityId('Tough', 'XPHB'),
      name: 'Tough',
      source: 'XPHB',
      edition: '2024',
      category: 'origin',
      entries: [
        'Your Hit Point maximum increases by an amount equal to twice your character level when you gain this feat, and by +2 Hit Points each time you gain a level.',
      ],
      modifiers: [
        {
          id: 'tough_xphb_hp',
          target: 'hpPerLevel',
          operation: 'add',
          value: 2,
          sourceLabel: 'Tough (2024)',
        },
      ],
    },
    {
      id: makeEntityId('Savage Attacker', 'XPHB'),
      name: 'Savage Attacker',
      source: 'XPHB',
      edition: '2024',
      category: 'origin',
      entries: [
        'Once per turn when you hit a target with a weapon, you can roll the weapon’s damage dice twice and use either roll against the target.',
      ],
    },
    {
      id: makeEntityId('Lucky', 'XPHB'),
      name: 'Lucky',
      source: 'XPHB',
      edition: '2024',
      category: 'origin',
      entries: [
        'You have Luck Points equal to your Proficiency Bonus. You can spend 1 Luck Point to gain Advantage on a D20 Test or impose Disadvantage on an attack roll against you.',
      ],
    },
    // 2024 General Feats
    {
      id: makeEntityId('War Caster', 'XPHB'),
      name: 'War Caster',
      source: 'XPHB',
      edition: '2024',
      category: 'general',
      prerequisite: 'Level 4+, Spellcasting or Pact Magic feature',
      abilityChoices: [{ from: ['int', 'wis', 'cha'], amount: 1 }],
      entries: [
        'You have Advantage on Constitution saving throws to maintain Concentration, can perform Somatic components with occupied hands, and can cast a spell as an Opportunity Attack.',
      ],
    },
    {
      id: makeEntityId('Sentinel', 'XPHB'),
      name: 'Sentinel',
      source: 'XPHB',
      edition: '2024',
      category: 'general',
      prerequisite: 'Level 4+',
      abilityChoices: [{ from: ['str', 'dex'], amount: 1 }],
      entries: [
        'When you hit a creature with an Opportunity Attack, its Speed becomes 0 for the rest of the current turn, and enemies provoke Opportunity Attacks even when taking the Disengage action.',
      ],
    },
    {
      id: makeEntityId('Great Weapon Master', 'XPHB'),
      name: 'Great Weapon Master',
      source: 'XPHB',
      edition: '2024',
      category: 'general',
      prerequisite: 'Level 4+, Strength 13+',
      abilityChoices: [{ from: ['str'], amount: 1 }],
      entries: [
        'When you hit a creature with a weapon that has the Heavy property during the Attack action, you deal extra damage equal to your Proficiency Bonus.',
      ],
    },
    {
      id: makeEntityId('Sharpshooter', 'XPHB'),
      name: 'Sharpshooter',
      source: 'XPHB',
      edition: '2024',
      category: 'general',
      prerequisite: 'Level 4+, Dexterity 13+',
      abilityChoices: [{ from: ['dex'], amount: 1 }],
      entries: [
        'Your ranged weapon attacks ignore Half Cover and Three-Quarters Cover, suffer no Disadvantage at long range, and suffer no Disadvantage when within 5 feet of an enemy.',
      ],
    },
    {
      id: makeEntityId('Resilient', 'XPHB'),
      name: 'Resilient',
      source: 'XPHB',
      edition: '2024',
      category: 'general',
      prerequisite: 'Level 4+',
      abilityChoices: [{ from: ['str', 'dex', 'con', 'int', 'wis', 'cha'], amount: 1 }],
      entries: ['Choose one ability in which you lack saving throw proficiency. You gain saving throw proficiency in that ability.'],
    },
    // 2014 Standard Feats
    {
      id: makeEntityId('Alert', 'PHB'),
      name: 'Alert',
      source: 'PHB',
      edition: '2014',
      category: 'standard',
      entries: ['You gain a +5 bonus to initiative, you cannot be surprised while conscious, and unseen attackers do not gain advantage against you.'],
      modifiers: [
        {
          id: 'alert_phb_init',
          target: 'initiative',
          operation: 'add',
          value: 5,
          sourceLabel: 'Alert (2014)',
        },
      ],
    },
    {
      id: makeEntityId('War Caster', 'PHB'),
      name: 'War Caster',
      source: 'PHB',
      edition: '2014',
      category: 'standard',
      prerequisite: 'The ability to cast at least one spell',
      entries: ['You have advantage on Constitution saving throws to maintain concentration on a spell when you take damage.'],
    },
    {
      id: makeEntityId('Sentinel', 'PHB'),
      name: 'Sentinel',
      source: 'PHB',
      edition: '2014',
      category: 'standard',
      entries: ['When you hit a creature with an opportunity attack, the creature’s speed becomes 0 for the rest of the turn.'],
    },
    {
      id: makeEntityId('Great Weapon Master', 'PHB'),
      name: 'Great Weapon Master',
      source: 'PHB',
      edition: '2014',
      category: 'standard',
      entries: ['Before you make a melee attack with a heavy weapon, you can choose to take a -5 penalty to the attack roll to add +10 to the attack’s damage.'],
    },
    {
      id: makeEntityId('Sharpshooter', 'PHB'),
      name: 'Sharpshooter',
      source: 'PHB',
      edition: '2014',
      category: 'standard',
      entries: ['Before you make an attack with a ranged weapon, you can choose to take a -5 penalty to the attack roll to add +10 to the attack’s damage.'],
    },
    {
      id: makeEntityId('Resilient', 'PHB'),
      name: 'Resilient',
      source: 'PHB',
      edition: '2014',
      category: 'standard',
      abilityChoices: [{ from: ['str', 'dex', 'con', 'int', 'wis', 'cha'], amount: 1 }],
      entries: ['Increase the chosen ability score by 1 and gain proficiency in saving throws using the chosen ability.'],
    },
    {
      id: makeEntityId('Lucky', 'PHB'),
      name: 'Lucky',
      source: 'PHB',
      edition: '2014',
      category: 'standard',
      entries: ['You have 3 luck points. Whenever you make an attack roll, an ability check, or a saving throw, you can spend one luck point to roll an additional d20.'],
    },
    {
      id: makeEntityId('Tough', 'PHB'),
      name: 'Tough',
      source: 'PHB',
      edition: '2014',
      category: 'standard',
      entries: ['Your hit point maximum increases by an amount equal to twice your level when you gain this feat, and by 2 each level thereafter.'],
      modifiers: [
        {
          id: 'tough_phb_hp',
          target: 'hpPerLevel',
          operation: 'add',
          value: 2,
          sourceLabel: 'Tough (2014)',
        },
      ],
    },
  ];
  return feats;
}

function buildBackgrounds(): CompendiumBackground[] {
  return [
    // Acolyte
    {
      id: makeEntityId('Acolyte', 'PHB'),
      name: 'Acolyte',
      source: 'PHB',
      edition: '2014',
      entries: ['You have spent your life in the service of a temple to a specific god or pantheon.'],
      skillProficiencies: ['insight', 'religion'],
      toolProficiencies: [],
      languages: 2,
      featureName: 'Shelter of the Faithful',
      startingEquipment: ['Holy Symbol', 'Prayer Book', 'Common Clothes'],
    },
    {
      id: makeEntityId('Acolyte', 'XPHB'),
      name: 'Acolyte',
      source: 'XPHB',
      edition: '2024',
      entries: ['You devoted yourself to service in a temple, either nestled in a town or secluded in a sacred grove.'],
      skillProficiencies: ['insight', 'religion'],
      toolProficiencies: ["Calligrapher's Supplies"],
      abilityBonusOptions: ['int', 'wis', 'cha'],
      originFeatId: makeEntityId('Magic Initiate (Cleric)', 'XPHB'),
      startingEquipment: ["Calligrapher's Supplies", 'Holy Symbol', 'Parchment'],
    },
    // Soldier
    {
      id: makeEntityId('Soldier', 'PHB'),
      name: 'Soldier',
      source: 'PHB',
      edition: '2014',
      entries: ['War has been your life for as long as you care to remember.'],
      skillProficiencies: ['athletics', 'intimidation'],
      toolProficiencies: ['Gaming Set', 'Land Vehicles'],
      featureName: 'Military Rank',
      startingEquipment: ['Insignia of Rank', 'Gaming Set', 'Common Clothes'],
    },
    {
      id: makeEntityId('Soldier', 'XPHB'),
      name: 'Soldier',
      source: 'XPHB',
      edition: '2024',
      entries: ['You began training for war as soon as you reached adulthood and carry hard-won discipline.'],
      skillProficiencies: ['athletics', 'intimidation'],
      toolProficiencies: ['Gaming Set'],
      abilityBonusOptions: ['str', 'dex', 'con'],
      originFeatId: makeEntityId('Savage Attacker', 'XPHB'),
      startingEquipment: ['Spear', 'Shortbow', 'Gaming Set'],
    },
    // Sage
    {
      id: makeEntityId('Sage', 'PHB'),
      name: 'Sage',
      source: 'PHB',
      edition: '2014',
      entries: ['You spent years learning the lore of the multiverse and scouring manuscripts.'],
      skillProficiencies: ['arcana', 'history'],
      toolProficiencies: [],
      languages: 2,
      featureName: 'Researcher',
      startingEquipment: ['Bottle of Black Ink', 'Quill', 'Common Clothes'],
    },
    {
      id: makeEntityId('Sage', 'XPHB'),
      name: 'Sage',
      source: 'XPHB',
      edition: '2024',
      entries: ['You spent your formative years traveling between manors and monasteries, performing various odd jobs in exchange for access to libraries.'],
      skillProficiencies: ['arcana', 'history'],
      toolProficiencies: ["Calligrapher's Supplies"],
      abilityBonusOptions: ['con', 'int', 'wis'],
      originFeatId: makeEntityId('Magic Initiate (Wizard)', 'XPHB'),
      startingEquipment: ['Quarterstaff', "Calligrapher's Supplies", 'Book of History'],
    },
    // Criminal
    {
      id: makeEntityId('Criminal', 'PHB'),
      name: 'Criminal',
      source: 'PHB',
      edition: '2014',
      entries: ['You are an experienced criminal with a history of breaking the law.'],
      skillProficiencies: ['deception', 'stealth'],
      toolProficiencies: ['Gaming Set', "Thieves' Tools"],
      featureName: 'Criminal Contact',
      startingEquipment: ['Crowbar', 'Dark Common Clothes with Hood'],
    },
    {
      id: makeEntityId('Criminal', 'XPHB'),
      name: 'Criminal',
      source: 'XPHB',
      edition: '2024',
      entries: ['You eked out a living in dark alleyways, cutting purses or burgling shops.'],
      skillProficiencies: ['sleightOfHand', 'stealth'],
      toolProficiencies: ["Thieves' Tools"],
      abilityBonusOptions: ['dex', 'con', 'int'],
      originFeatId: makeEntityId('Alert', 'XPHB'),
      startingEquipment: ['2 Daggers', "Thieves' Tools", 'Crowbar'],
    },
    // Noble
    {
      id: makeEntityId('Noble', 'PHB'),
      name: 'Noble',
      source: 'PHB',
      edition: '2014',
      entries: ['You understand wealth, power, and privilege, carrying a noble title.'],
      skillProficiencies: ['history', 'persuasion'],
      toolProficiencies: ['Gaming Set'],
      languages: 1,
      featureName: 'Position of Privilege',
      startingEquipment: ['Fine Clothes', 'Signet Ring', 'Scroll of Pedigree'],
    },
    {
      id: makeEntityId('Noble', 'XPHB'),
      name: 'Noble',
      source: 'XPHB',
      edition: '2024',
      entries: ['You were raised in a castle, surrounded by wealth, power, and privilege.'],
      skillProficiencies: ['history', 'persuasion'],
      toolProficiencies: ['Gaming Set'],
      abilityBonusOptions: ['str', 'int', 'cha'],
      originFeatId: makeEntityId('Skilled', 'XPHB'),
      startingEquipment: ['Gaming Set', 'Fine Clothes', 'Perfume'],
    },
    // Ruined (2014 BMT)
    {
      id: makeEntityId('Ruined', 'BMT'),
      name: 'Ruined',
      source: 'BMT',
      edition: '2014',
      entries: [
        'You once lived a life of relative stability before a sudden disaster swept away everything you built, leaving you resourceful and hardened by loss. (Note: The optional Still Standing bonus feat from The Book of Many Things is DM-ruled and disabled unless explicitly granted.)',
      ],
      skillProficiencies: ['stealth', 'survival'],
      toolProficiencies: ['Dice Set'],
      languages: 1,
      featureName: 'Ruined Trinkets',
      startingEquipment: [
        'Cracked Hourglass',
        'Half-Empty Bottle',
        'Rusty Manacles',
        "Traveler's Clothes",
        'Pouch',
      ],
    },
  ];
}

function buildSpells(): CompendiumSpell[] {
  type SpellSeed = Omit<CompendiumSpell, 'id' | 'source' | 'edition'>;
  const paired: Array<{
    base: SpellSeed;
    override2014?: Partial<SpellSeed>;
    override2024?: Partial<SpellSeed>;
  }> = [
    {
      base: {
        name: 'Fire Bolt',
        level: 0,
        school: 'evocation',
        castingTime: '1 action',
        range: '120 feet',
        components: { verbal: true, somatic: true },
        duration: 'Instantaneous',
        concentration: false,
        ritual: false,
        classes: ['Wizard', 'Sorcerer'],
        tags: ['damage', 'fire', 'cantrip'],
        damageInflict: ['fire'],
        spellAttack: ['R'],
        entries: ['You hurl a mote of fire at a creature or object within range. Make a ranged spell attack ({@hit +5}). On a hit, the target takes {@damage 1d10} fire damage.'],
      },
    },
    {
      base: {
        name: 'Eldritch Blast',
        level: 0,
        school: 'evocation',
        castingTime: '1 action',
        range: '120 feet',
        components: { verbal: true, somatic: true },
        duration: 'Instantaneous',
        concentration: false,
        ritual: false,
        classes: ['Warlock'],
        tags: ['damage', 'force', 'cantrip'],
        damageInflict: ['force'],
        spellAttack: ['R'],
        entries: ['A beam of crackling energy streaks toward a creature within range. Make a ranged spell attack; on a hit, the target takes {@damage 1d10} force damage.'],
      },
    },
    {
      base: {
        name: 'Ray of Frost',
        level: 0,
        school: 'evocation',
        castingTime: '1 action',
        range: '60 feet',
        components: { verbal: true, somatic: true },
        duration: 'Instantaneous',
        concentration: false,
        ritual: false,
        classes: ['Wizard', 'Sorcerer'],
        tags: ['damage', 'cold', 'cantrip'],
        damageInflict: ['cold'],
        spellAttack: ['R'],
        entries: ['A frigid beam of blue-white light streaks toward a creature within range. On a hit, it takes {@damage 1d8} cold damage, and its speed is reduced by 10 feet until the start of your next turn.'],
      },
    },
    {
      base: {
        name: 'Sacred Flame',
        level: 0,
        school: 'evocation',
        castingTime: '1 action',
        range: '60 feet',
        components: { verbal: true, somatic: true },
        duration: 'Instantaneous',
        concentration: false,
        ritual: false,
        classes: ['Cleric'],
        tags: ['damage', 'radiant', 'cantrip'],
        damageInflict: ['radiant'],
        savingThrow: ['dex'],
        entries: ['Flame-like radiance descends on a creature that you can see within range. The target must succeed on a {@dc 13} Dexterity saving throw or take {@damage 1d8} radiant damage.'],
      },
    },
    {
      base: {
        name: 'Guidance',
        level: 0,
        school: 'divination',
        castingTime: '1 action',
        range: 'Touch',
        components: { verbal: true, somatic: true },
        duration: 'Concentration, up to 1 minute',
        concentration: true,
        ritual: false,
        classes: ['Cleric', 'Druid'],
        tags: ['buff', 'cantrip'],
        entries: ['You touch one willing creature and choose a skill. Once before the spell ends, the target can roll {@dice 1d4} and add the number rolled to one ability check.'],
      },
    },
    {
      base: {
        name: 'Minor Illusion',
        level: 0,
        school: 'illusion',
        castingTime: '1 action',
        range: '30 feet',
        components: { somatic: true, verbal: false, material: 'a bit of fleece' },
        duration: '1 minute',
        concentration: false,
        ritual: false,
        classes: ['Wizard', 'Bard', 'Sorcerer', 'Warlock'],
        tags: ['utility', 'cantrip'],
        entries: ['You create a sound or an image of an object within range that lasts for the duration.'],
      },
    },
    {
      base: {
        name: 'Cure Wounds',
        level: 1,
        school: 'abjuration',
        castingTime: '1 action',
        range: 'Touch',
        components: { verbal: true, somatic: true },
        duration: 'Instantaneous',
        concentration: false,
        ritual: false,
        classes: ['Cleric', 'Bard', 'Druid', 'Paladin', 'Ranger'],
        tags: ['healing'],
        entries: ['A creature you touch regains Hit Points equal to {@damage 2d8} + your spellcasting ability modifier.'],
        higherLevel: ['When you cast this spell using a spell slot of 2nd level or higher, the healing increases by {@damage 2d8} for each slot level above 1st.'],
      },
      override2014: {
        school: 'evocation',
        entries: ['A creature you touch regains a number of hit points equal to {@damage 1d8} + your spellcasting ability modifier.'],
        higherLevel: ['When you cast this spell using a spell slot of 2nd level or higher, the healing increases by {@damage 1d8} for each slot level above 1st.'],
      },
    },
    {
      base: {
        name: 'Healing Word',
        level: 1,
        school: 'abjuration',
        castingTime: '1 bonus action',
        range: '60 feet',
        components: { verbal: true, somatic: false },
        duration: 'Instantaneous',
        concentration: false,
        ritual: false,
        classes: ['Cleric', 'Bard', 'Druid'],
        tags: ['healing'],
        entries: ['A creature of your choice that you can see within range regains Hit Points equal to {@damage 2d4} + your spellcasting ability modifier.'],
        higherLevel: ['The healing increases by {@damage 2d4} for each slot level above 1st.'],
      },
      override2014: {
        school: 'evocation',
        entries: ['A creature of your choice that you can see within range regains hit points equal to {@damage 1d4} + your spellcasting ability modifier.'],
        higherLevel: ['The healing increases by {@damage 1d4} for each slot level above 1st.'],
      },
    },
    {
      base: {
        name: 'Shield',
        level: 1,
        school: 'abjuration',
        castingTime: '1 reaction',
        range: 'Self',
        components: { verbal: true, somatic: true },
        duration: '1 round',
        concentration: false,
        ritual: false,
        classes: ['Wizard', 'Sorcerer'],
        tags: ['defense', 'reaction'],
        entries: ['An invisible barrier of magical force appears and protects you. Until the start of your next turn, you have a +5 bonus to AC, including against the triggering attack, and you take no damage from {@spell Magic Missile}.'],
      },
    },
    {
      base: {
        name: 'Magic Missile',
        level: 1,
        school: 'evocation',
        castingTime: '1 action',
        range: '120 feet',
        components: { verbal: true, somatic: true },
        duration: 'Instantaneous',
        concentration: false,
        ritual: false,
        classes: ['Wizard', 'Sorcerer'],
        tags: ['damage', 'force'],
        damageInflict: ['force'],
        entries: ['You create three glowing darts of magical force. Each dart hits a creature of your choice that you can see within range, dealing {@damage 1d4 + 1} force damage.'],
        higherLevel: ['The spell creates one more dart for each slot level above 1st.'],
      },
    },
    {
      base: {
        name: 'Mage Armor',
        level: 1,
        school: 'abjuration',
        castingTime: '1 action',
        range: 'Touch',
        components: { verbal: true, somatic: true, material: 'a piece of cured leather' },
        duration: '8 hours',
        concentration: false,
        ritual: false,
        classes: ['Wizard', 'Sorcerer'],
        tags: ['defense', 'buff'],
        entries: ['You touch a willing creature who isn’t wearing armor, and a protective magical force surrounds it until the spell ends. The target’s base AC becomes 13 + its Dexterity modifier.'],
      },
    },
    {
      base: {
        name: 'Bless',
        level: 1,
        school: 'enchantment',
        castingTime: '1 action',
        range: '30 feet',
        components: { verbal: true, somatic: true, material: 'a sprinkling of holy water' },
        duration: 'Concentration, up to 1 minute',
        concentration: true,
        ritual: false,
        classes: ['Cleric', 'Paladin'],
        tags: ['buff', 'concentration'],
        entries: ['You bless up to three creatures of your choice within range. Whenever a target makes an attack roll or a saving throw before the spell ends, the target can roll a {@dice d4} and add the number rolled.'],
      },
    },
    {
      base: {
        name: 'Detect Magic',
        level: 1,
        school: 'divination',
        castingTime: '1 action',
        range: 'Self',
        components: { verbal: true, somatic: true },
        duration: 'Concentration, up to 10 minutes',
        concentration: true,
        ritual: true,
        classes: ['Wizard', 'Cleric', 'Bard', 'Druid', 'Paladin', 'Ranger', 'Sorcerer'],
        tags: ['ritual', 'utility', 'detection'],
        entries: ['For the duration, you sense the presence of magic within 30 feet of you.'],
      },
    },
    {
      base: {
        name: 'Identify',
        level: 1,
        school: 'divination',
        castingTime: '1 minute',
        range: 'Touch',
        components: { verbal: true, somatic: true, material: 'a pearl worth 100+ GP' },
        duration: 'Instantaneous',
        concentration: false,
        ritual: true,
        classes: ['Wizard', 'Bard'],
        tags: ['ritual', 'utility'],
        entries: ['You touch one object such as {@item +1 Longsword} and learn its magical properties and how to use them.'],
      },
    },
    {
      base: {
        name: 'Misty Step',
        level: 2,
        school: 'conjuration',
        castingTime: '1 bonus action',
        range: 'Self',
        components: { verbal: true, somatic: false },
        duration: 'Instantaneous',
        concentration: false,
        ritual: false,
        classes: ['Wizard', 'Sorcerer', 'Warlock'],
        tags: ['teleport', 'mobility'],
        entries: ['Briefly surrounded by silvery mist, you teleport up to 30 feet to an unoccupied space that you can see.'],
      },
    },
    {
      base: {
        name: 'Hold Person',
        level: 2,
        school: 'enchantment',
        castingTime: '1 action',
        range: '60 feet',
        components: { verbal: true, somatic: true, material: 'a small, straight piece of iron' },
        duration: 'Concentration, up to 1 minute',
        concentration: true,
        ritual: false,
        classes: ['Wizard', 'Cleric', 'Bard', 'Druid', 'Sorcerer', 'Warlock'],
        tags: ['control', 'paralyzed'],
        savingThrow: ['wis'],
        entries: ['Choose a humanoid that you can see within range. The target must succeed on a {@dc 14} Wisdom saving throw or be {@condition paralyzed} for the duration.'],
      },
    },
    {
      base: {
        name: 'Web',
        level: 2,
        school: 'conjuration',
        castingTime: '1 action',
        range: '60 feet',
        components: { verbal: true, somatic: true, material: 'a bit of spiderweb' },
        duration: 'Concentration, up to 1 hour',
        concentration: true,
        ritual: false,
        classes: ['Wizard', 'Sorcerer'],
        tags: ['control', 'restrained'],
        savingThrow: ['dex'],
        entries: ['You conjure a mass of thick, sticky webbing at a point of your choice within range. Each creature that starts its turn in the webs must make a Dexterity saving throw or become {@condition restrained}.'],
      },
    },
    {
      base: {
        name: 'Spiritual Weapon',
        level: 2,
        school: 'evocation',
        castingTime: '1 bonus action',
        range: '60 feet',
        components: { verbal: true, somatic: true },
        duration: 'Concentration, up to 1 minute',
        concentration: true,
        ritual: false,
        classes: ['Cleric'],
        tags: ['damage', 'force'],
        damageInflict: ['force'],
        spellAttack: ['M'],
        entries: ['You create a floating, spectral force that resembles a weapon within range. Make a melee spell attack ({@hit +6}); on a hit, the target takes {@damage 1d8} + your spellcasting ability modifier force damage.'],
      },
      override2014: {
        duration: '1 minute',
        concentration: false,
      },
    },
    {
      base: {
        name: 'Fireball',
        level: 3,
        school: 'evocation',
        castingTime: '1 action',
        range: '150 feet',
        components: { verbal: true, somatic: true, material: 'a tiny ball of bat guano and sulfur' },
        duration: 'Instantaneous',
        concentration: false,
        ritual: false,
        classes: ['Wizard', 'Sorcerer'],
        tags: ['damage', 'fire', 'aoe'],
        damageInflict: ['fire'],
        savingThrow: ['dex'],
        entries: ['A bright streak flashes from your pointing finger to a point you choose within range and then blossoms with a low roar into an explosion of flame. Each creature in a 20-foot-radius sphere must make a {@dc 15} Dexterity saving throw, taking {@damage 8d6} fire damage on a failed save, or half as much on a successful one.'],
        higherLevel: ['The damage increases by {@damage 1d6} for each slot level above 3rd.'],
      },
    },
    {
      base: {
        name: 'Counterspell',
        level: 3,
        school: 'abjuration',
        castingTime: '1 reaction',
        range: '60 feet',
        components: { verbal: false, somatic: true },
        duration: 'Instantaneous',
        concentration: false,
        ritual: false,
        classes: ['Wizard', 'Sorcerer', 'Warlock'],
        tags: ['reaction', 'control'],
        savingThrow: ['con'],
        entries: ['You attempt to interrupt a creature in the process of casting a spell. The creature must make a Constitution saving throw; on a failed save, the spell dissipates with no effect and the slot is not expended.'],
      },
      override2014: {
        savingThrow: undefined,
        entries: ['You attempt to interrupt a creature in the process of casting a spell. If the creature is casting a spell of 3rd level or lower, its spell fails and has no effect; otherwise make an ability check using your spellcasting ability ({@dc 10} + spell level).'],
      },
    },
    {
      base: {
        name: 'Spirit Guardians',
        level: 3,
        school: 'conjuration',
        castingTime: '1 action',
        range: 'Self (15-foot emanation)',
        components: { verbal: true, somatic: true, material: 'a holy symbol' },
        duration: 'Concentration, up to 10 minutes',
        concentration: true,
        ritual: false,
        classes: ['Cleric'],
        tags: ['damage', 'radiant', 'aoe'],
        damageInflict: ['radiant', 'necrotic'],
        savingThrow: ['wis'],
        entries: ['Protective spirits flit around you to a distance of 15 feet. An affected enemy must make a Wisdom saving throw or take {@damage 3d8} radiant damage (or necrotic if you are evil).'],
      },
    },
    {
      base: {
        name: 'Revivify',
        level: 3,
        school: 'necromancy',
        castingTime: '1 action',
        range: 'Touch',
        components: { verbal: true, somatic: true, material: 'diamonds worth 300+ GP, which the spell consumes' },
        duration: 'Instantaneous',
        concentration: false,
        ritual: false,
        classes: ['Cleric', 'Paladin', 'Druid', 'Ranger'],
        tags: ['healing', 'resurrection'],
        entries: ['You touch a creature that has died within the last minute. That creature returns to life with 1 Hit Point.'],
      },
    },
    {
      base: {
        name: 'Haste',
        level: 3,
        school: 'transmutation',
        castingTime: '1 action',
        range: '30 feet',
        components: { verbal: true, somatic: true, material: 'a shaving of licorice root' },
        duration: 'Concentration, up to 1 minute',
        concentration: true,
        ritual: false,
        classes: ['Wizard', 'Sorcerer'],
        tags: ['buff', 'concentration'],
        entries: ['Choose a willing creature that you can see within range. Until the spell ends, the target’s Speed is doubled, it gains a +2 bonus to AC, it has Advantage on Dexterity saving throws, and it gains an additional action on each of its turns.'],
      },
    },
    {
      base: {
        name: 'Fly',
        level: 3,
        school: 'transmutation',
        castingTime: '1 action',
        range: 'Touch',
        components: { verbal: true, somatic: true, material: 'a wing feather' },
        duration: 'Concentration, up to 10 minutes',
        concentration: true,
        ritual: false,
        classes: ['Wizard', 'Sorcerer', 'Warlock'],
        tags: ['mobility', 'buff'],
        entries: ['You touch a willing creature. The target gains a Fly Speed of 60 feet for the duration.'],
      },
    },
    {
      base: {
        name: 'Polymorph',
        level: 4,
        school: 'transmutation',
        castingTime: '1 action',
        range: '60 feet',
        components: { verbal: true, somatic: true, material: 'a caterpillar cocoon' },
        duration: 'Concentration, up to 1 hour',
        concentration: true,
        ritual: false,
        classes: ['Wizard', 'Bard', 'Druid', 'Sorcerer'],
        tags: ['control', 'transformation'],
        savingThrow: ['wis'],
        entries: ['This spell transforms a creature that you can see within range into a new Beast form. An unwilling creature must make a Wisdom saving throw to avoid the effect.'],
      },
    },
    {
      base: {
        name: 'Banishment',
        level: 4,
        school: 'abjuration',
        castingTime: '1 action',
        range: '30 feet',
        components: { verbal: true, somatic: true, material: 'an item distasteful to the target' },
        duration: 'Concentration, up to 1 minute',
        concentration: true,
        ritual: false,
        classes: ['Wizard', 'Cleric', 'Paladin', 'Sorcerer', 'Warlock'],
        tags: ['control', 'incapacitated'],
        savingThrow: ['cha'],
        entries: ['You attempt to send one creature that you can see within range to another plane of existence. The target must succeed on a Charisma saving throw or be banished and {@condition incapacitated}.'],
      },
    },
    {
      base: {
        name: 'Greater Invisibility',
        level: 4,
        school: 'illusion',
        castingTime: '1 action',
        range: 'Touch',
        components: { verbal: true, somatic: true },
        duration: 'Concentration, up to 1 minute',
        concentration: true,
        ritual: false,
        classes: ['Wizard', 'Bard', 'Sorcerer'],
        tags: ['buff', 'invisible'],
        entries: ['You or a creature you touch has the {@condition invisible} condition until the spell ends, even if it attacks or casts a spell.'],
      },
    },
    {
      base: {
        name: 'Wall of Force',
        level: 5,
        school: 'evocation',
        castingTime: '1 action',
        range: '120 feet',
        components: { verbal: true, somatic: true, material: 'a pinch of powder made by crushing a clear gemstone' },
        duration: 'Concentration, up to 10 minutes',
        concentration: true,
        ritual: false,
        classes: ['Wizard'],
        tags: ['control', 'wall'],
        entries: ['An invisible wall of force springs into existence at a point you choose within range. Nothing can physically pass through the wall, and it is immune to all damage.'],
      },
    },
    {
      base: {
        name: 'Mage Hand',
        level: 0,
        school: 'conjuration',
        castingTime: '1 action',
        range: '30 feet',
        components: { verbal: true, somatic: true },
        duration: '1 minute',
        concentration: false,
        ritual: false,
        classes: ['Bard', 'Sorcerer', 'Warlock', 'Wizard'],
        tags: ['utility', 'cantrip'],
        entries: ['A spectral, floating hand appears at a point you choose within range. You can use your action to control the hand to manipulate an object, open an unlocked door or container, or stow or retrieve an item.'],
      },
    },
    {
      base: {
        name: 'Dancing Lights',
        level: 0,
        school: 'evocation',
        castingTime: '1 action',
        range: '120 feet',
        components: { verbal: true, somatic: true, material: 'a bit of phosphorus or wychwood, or a glowworm' },
        duration: 'Concentration, up to 1 minute',
        concentration: true,
        ritual: false,
        classes: ['Bard', 'Sorcerer', 'Wizard'],
        tags: ['utility', 'concentration', 'cantrip'],
        entries: ['You create up to four torch-sized lights within range, making them appear as torches, lanterns, or glowing orbs that hover in the air for the duration.'],
      },
    },
    {
      base: {
        name: 'Vicious Mockery',
        level: 0,
        school: 'enchantment',
        castingTime: '1 action',
        range: '60 feet',
        components: { verbal: true, somatic: false },
        duration: 'Instantaneous',
        concentration: false,
        ritual: false,
        classes: ['Bard'],
        tags: ['damage', 'psychic', 'cantrip', 'control'],
        damageInflict: ['psychic'],
        savingThrow: ['wis'],
        entries: ['You unleash a string of insults laced with subtle enchantments at a creature you can see within range. If the target can hear you, it must succeed on a Wisdom saving throw or take {@damage 1d6} psychic damage and have Disadvantage on the next attack roll it makes before the end of its next turn. This spell’s damage increases by {@damage 1d6} when you reach 5th level ({@damage 2d6}), 11th level ({@damage 3d6}), and 17th level ({@damage 4d6}).'],
      },
      override2014: {
        entries: ['You unleash a string of insults laced with subtle enchantments at a creature you can see within range. If the target can hear you, it must succeed on a Wisdom saving throw or take {@damage 1d4} psychic damage and have disadvantage on the next attack roll it makes before the end of its next turn. This spell’s damage increases by {@damage 1d4} when you reach 5th level ({@damage 2d4}), 11th level ({@damage 3d4}), and 17th level ({@damage 4d4}).'],
      },
    },
    {
      base: {
        name: 'Hideous Laughter',
        level: 1,
        school: 'enchantment',
        castingTime: '1 action',
        range: '30 feet',
        components: { verbal: true, somatic: true, material: 'tiny tarts and a feather that is waved in the air' },
        duration: 'Concentration, up to 1 minute',
        concentration: true,
        ritual: false,
        classes: ['Bard', 'Wizard'],
        tags: ['control', 'concentration', 'prone', 'incapacitated'],
        savingThrow: ['wis'],
        entries: ['A creature of your choice that you can see within range perceives everything as hilariously funny and falls into fits of laughter if this spell affects it. The target must succeed on a Wisdom saving throw or fall {@condition prone}, becoming {@condition incapacitated} and unable to stand up for the duration.'],
      },
    },
    {
      base: {
        name: 'Faerie Fire',
        level: 1,
        school: 'evocation',
        castingTime: '1 action',
        range: '60 feet',
        components: { verbal: true, somatic: false },
        duration: 'Concentration, up to 1 minute',
        concentration: true,
        ritual: false,
        classes: ['Bard', 'Druid'],
        tags: ['control', 'concentration', 'buff'],
        savingThrow: ['dex'],
        entries: ['Each object in a 20-foot cube within range is outlined in blue, green, or violet light. Any creature in the area when the spell is cast is also outlined in light if it fails a Dexterity saving throw. Attack rolls against an affected creature or object have Advantage if the attacker can see it, and the affected creature or object cannot benefit from being {@condition invisible}.'],
      },
    },
    {
      base: {
        name: 'Dissonant Whispers',
        level: 1,
        school: 'enchantment',
        castingTime: '1 action',
        range: '60 feet',
        components: { verbal: true, somatic: false },
        duration: 'Instantaneous',
        concentration: false,
        ritual: false,
        classes: ['Bard'],
        tags: ['damage', 'psychic', 'control'],
        damageInflict: ['psychic'],
        savingThrow: ['wis'],
        entries: ['You whisper a discordant melody that only one creature of your choice within range can hear, wracking it with terrible pain. The target must make a Wisdom saving throw. On a failed save, it takes {@damage 3d6} psychic damage and must immediately use its Reaction, if available, to move as far as its speed allows away from you. On a successful save, the target takes half as much damage and does not have to move away.'],
        higherLevel: ['The damage increases by {@damage 1d6} for each slot level above 1st.'],
      },
    },
    {
      base: {
        name: 'Disguise Self',
        level: 1,
        school: 'illusion',
        castingTime: '1 action',
        range: 'Self',
        components: { verbal: true, somatic: true },
        duration: '1 hour',
        concentration: false,
        ritual: false,
        classes: ['Bard', 'Sorcerer', 'Wizard'],
        tags: ['utility', 'illusion'],
        entries: ['You make yourself—including your clothing, armor, weapons, and other belongings on your person—look different until the spell ends or until you use your action to dismiss it.'],
      },
    },
    {
      base: {
        name: 'Shatter',
        level: 2,
        school: 'evocation',
        castingTime: '1 action',
        range: '60 feet',
        components: { verbal: true, somatic: true, material: 'a chip of mica' },
        duration: 'Instantaneous',
        concentration: false,
        ritual: false,
        classes: ['Bard', 'Sorcerer', 'Warlock', 'Wizard'],
        tags: ['damage', 'thunder', 'aoe'],
        damageInflict: ['thunder'],
        savingThrow: ['con'],
        entries: ['A sudden loud ringing noise, painfully intense, erupts from a point of your choice within range. Each creature in a 10-foot-radius sphere centered on that point must make a Constitution saving throw. A creature takes {@damage 3d8} thunder damage on a failed save, or half as much damage on a successful one.'],
        higherLevel: ['The damage increases by {@damage 1d8} for each slot level above 2nd.'],
      },
    },
    {
      base: {
        name: 'Tiny Hut',
        level: 3,
        school: 'evocation',
        castingTime: '1 minute',
        range: 'Self (10-foot-radius hemisphere)',
        components: { verbal: true, somatic: true, material: 'a small crystal bead' },
        duration: '8 hours',
        concentration: false,
        ritual: true,
        classes: ['Bard', 'Wizard'],
        tags: ['ritual', 'utility', 'defense'],
        entries: ['A 10-foot-radius immobile dome of force springs into existence around and above you and remains stationary for the duration. Nine creatures of Medium size or smaller can fit inside the dome with you.'],
      },
    },
    {
      base: {
        name: 'Dispel Magic',
        level: 3,
        school: 'abjuration',
        castingTime: '1 action',
        range: '120 feet',
        components: { verbal: true, somatic: true },
        duration: 'Instantaneous',
        concentration: false,
        ritual: false,
        classes: ['Bard', 'Cleric', 'Druid', 'Paladin', 'Sorcerer', 'Warlock', 'Wizard'],
        tags: ['utility', 'control'],
        entries: ['Choose one creature, object, or magical effect within range. Any spell of 3rd level or lower on the target ends. For each spell of 4th level or higher on the target, make an ability check using your spellcasting ability (DC 10 + the spell’s level).'],
        higherLevel: ['You automatically end the effects of a spell on the target if the spell’s level is equal to or less than the level of the spell slot you used.'],
      },
    },
    {
      base: {
        name: 'Hypnotic Pattern',
        level: 3,
        school: 'illusion',
        castingTime: '1 action',
        range: '120 feet',
        components: { verbal: false, somatic: true, material: 'a glowing stick of incense or a crystal vial filled with phosphorescent material' },
        duration: 'Concentration, up to 1 minute',
        concentration: true,
        ritual: false,
        classes: ['Bard', 'Sorcerer', 'Warlock', 'Wizard'],
        tags: ['control', 'concentration', 'charmed', 'incapacitated'],
        savingThrow: ['wis'],
        entries: ['You create a twisting pattern of colors that weaves through the air inside a 30-foot cube within range. Each creature in the area who sees the pattern must make a Wisdom saving throw. On a failed save, the creature becomes {@condition charmed} for the duration; while charmed by this spell, the creature is {@condition incapacitated} and has a speed of 0.'],
      },
    },
  ];

  const spells: CompendiumSpell[] = [];
  for (const item of paired) {
    const s2014: SpellSeed = { ...item.base, ...item.override2014 };
    spells.push({
      ...s2014,
      id: makeEntityId(s2014.name, 'PHB'),
      source: 'PHB',
      edition: '2014',
    });

    const s2024: SpellSeed = { ...item.base, ...item.override2024 };
    spells.push({
      ...s2024,
      id: makeEntityId(s2024.name, 'XPHB'),
      source: 'XPHB',
      edition: '2024',
    });
  }
  return spells;
}

function buildItems(): CompendiumItem[] {
  const items: CompendiumItem[] = [];
  const editions: Array<{ edition: Edition; source: string; magicSource: string }> = [
    { edition: '2014', source: 'PHB', magicSource: 'DMG' },
    { edition: '2024', source: 'XPHB', magicSource: 'XDMG' },
  ];

  for (const { edition, source, magicSource } of editions) {
    // Weapons (7)
    const weapons: Array<{
      name: string;
      category: 'simple' | 'martial';
      rangeType: 'melee' | 'ranged';
      damage: string;
      damageType: string;
      versatileDamage?: string;
      properties: string[];
      range?: string;
      mastery: string;
      weight: number;
      valueCp: number;
    }> = [
      {
        name: 'Longsword',
        category: 'martial',
        rangeType: 'melee',
        damage: '1d8',
        damageType: 'slashing',
        versatileDamage: '1d10',
        properties: ['Versatile'],
        mastery: 'Sap',
        weight: 3,
        valueCp: 1500,
      },
      {
        name: 'Greatsword',
        category: 'martial',
        rangeType: 'melee',
        damage: '2d6',
        damageType: 'slashing',
        properties: ['Heavy', 'Two-Handed'],
        mastery: 'Graze',
        weight: 6,
        valueCp: 5000,
      },
      {
        name: 'Rapier',
        category: 'martial',
        rangeType: 'melee',
        damage: '1d8',
        damageType: 'piercing',
        properties: ['Finesse'],
        mastery: 'Vex',
        weight: 2,
        valueCp: 2500,
      },
      {
        name: 'Dagger',
        category: 'simple',
        rangeType: 'melee',
        damage: '1d4',
        damageType: 'piercing',
        properties: ['Finesse', 'Light', 'Thrown'],
        range: '20/60',
        mastery: 'Nick',
        weight: 1,
        valueCp: 200,
      },
      {
        name: 'Shortbow',
        category: 'simple',
        rangeType: 'ranged',
        damage: '1d6',
        damageType: 'piercing',
        properties: ['Ammunition', 'Two-Handed'],
        range: '80/320',
        mastery: 'Vex',
        weight: 2,
        valueCp: 2500,
      },
      {
        name: 'Longbow',
        category: 'martial',
        rangeType: 'ranged',
        damage: '1d8',
        damageType: 'piercing',
        properties: ['Ammunition', 'Heavy', 'Two-Handed'],
        range: '150/600',
        mastery: 'Slow',
        weight: 2,
        valueCp: 5000,
      },
      {
        name: 'Quarterstaff',
        category: 'simple',
        rangeType: 'melee',
        damage: '1d6',
        damageType: 'bludgeoning',
        versatileDamage: '1d8',
        properties: ['Versatile'],
        mastery: 'Topple',
        weight: 4,
        valueCp: 20,
      },
    ];

    for (const w of weapons) {
      items.push({
        id: makeEntityId(w.name, source),
        name: w.name,
        source,
        edition,
        type: 'weapon',
        rarity: 'none',
        weight: w.weight,
        valueCp: w.valueCp,
        weapon: {
          category: w.category,
          rangeType: w.rangeType,
          damage: w.damage,
          damageType: w.damageType,
          versatileDamage: w.versatileDamage,
          properties: w.properties,
          range: w.range,
          mastery: edition === '2024' ? w.mastery : undefined,
        },
        entries: [
          edition === '2024'
            ? `${w.name} (${w.category} ${w.rangeType} weapon) deals {@damage ${w.damage}} ${w.damageType} damage. Mastery: ${w.mastery}.`
            : `${w.name} (${w.category} ${w.rangeType} weapon) deals {@damage ${w.damage}} ${w.damageType} damage.`,
        ],
      });
    }

    // Armor & Shield (7)
    const armors: Array<{
      name: string;
      type: 'armor' | 'shield';
      category: 'light' | 'medium' | 'heavy' | 'shield';
      baseAc: number;
      dexCap: number | null;
      strRequirement?: number;
      stealthDisadvantage?: boolean;
      weight: number;
      valueCp: number;
    }> = [
      { name: 'Leather Armor', type: 'armor', category: 'light', baseAc: 11, dexCap: null, weight: 10, valueCp: 1000 },
      { name: 'Studded Leather', type: 'armor', category: 'light', baseAc: 12, dexCap: null, weight: 13, valueCp: 4500 },
      { name: 'Scale Mail', type: 'armor', category: 'medium', baseAc: 14, dexCap: 2, stealthDisadvantage: true, weight: 45, valueCp: 5000 },
      { name: 'Chain Mail', type: 'armor', category: 'heavy', baseAc: 16, dexCap: 0, strRequirement: 13, stealthDisadvantage: true, weight: 55, valueCp: 7500 },
      { name: 'Half Plate', type: 'armor', category: 'medium', baseAc: 15, dexCap: 2, stealthDisadvantage: true, weight: 40, valueCp: 75000 },
      { name: 'Plate Armor', type: 'armor', category: 'heavy', baseAc: 18, dexCap: 0, strRequirement: 15, stealthDisadvantage: true, weight: 65, valueCp: 150000 },
      { name: 'Shield', type: 'shield', category: 'shield', baseAc: 2, dexCap: null, weight: 6, valueCp: 1000 },
    ];

    for (const a of armors) {
      items.push({
        id: makeEntityId(a.name, source),
        name: a.name,
        source,
        edition,
        type: a.type,
        rarity: 'none',
        weight: a.weight,
        valueCp: a.valueCp,
        armor: {
          category: a.category,
          baseAc: a.baseAc,
          dexCap: a.dexCap,
          strRequirement: a.strRequirement,
          stealthDisadvantage: a.stealthDisadvantage,
        },
        entries: [
          a.type === 'shield'
            ? 'A shield is made from wood or metal and is carried in one hand. Wielding a shield increases your Armor Class by 2.'
            : `${a.name} provides a base AC of ${a.baseAc}.`,
        ],
      });
    }

    // Potions, Magic Items & Gear (8)
    items.push(
      {
        id: makeEntityId('Potion of Healing', edition === '2024' ? 'XDMG' : 'DMG'),
        name: 'Potion of Healing',
        source: edition === '2024' ? 'XDMG' : 'DMG',
        edition,
        type: 'potion',
        rarity: 'common',
        weight: 0.5,
        valueCp: 5000,
        entries: [
          edition === '2024'
            ? 'As a Bonus Action, you drink this potion or administer it to another creature within 5 feet, restoring {@damage 2d4 + 2} Hit Points.'
            : 'You regain {@damage 2d4 + 2} hit points when you drink this potion as an action.',
        ],
      },
      {
        id: makeEntityId('+1 Longsword', magicSource),
        name: '+1 Longsword',
        source: magicSource,
        edition,
        type: 'weapon',
        rarity: 'uncommon',
        weight: 3,
        valueCp: 0,
        magicBonus: 1,
        weapon: {
          category: 'martial',
          rangeType: 'melee',
          damage: '1d8',
          damageType: 'slashing',
          versatileDamage: '1d10',
          properties: ['Versatile'],
          mastery: edition === '2024' ? 'Sap' : undefined,
        },
        entries: ['You have a +1 bonus to attack and damage rolls made with this magic weapon.'],
      },
      {
        id: makeEntityId('Cloak of Protection', magicSource),
        name: 'Cloak of Protection',
        source: magicSource,
        edition,
        type: 'wondrous',
        rarity: 'uncommon',
        weight: 1,
        valueCp: 0,
        attunement: true,
        modifiers: [
          {
            id: `cloak_ac_${edition}`,
            target: 'ac',
            operation: 'add',
            value: 1,
            sourceLabel: 'Cloak of Protection',
          },
          {
            id: `cloak_saves_${edition}`,
            target: 'savingThrows',
            operation: 'add',
            value: 1,
            sourceLabel: 'Cloak of Protection',
          },
        ],
        entries: ['You gain a +1 bonus to AC and saving throws while you wear this cloak.'],
      },
      {
        id: makeEntityId('Bag of Holding', magicSource),
        name: 'Bag of Holding',
        source: magicSource,
        edition,
        type: 'wondrous',
        rarity: 'uncommon',
        weight: 15,
        valueCp: 0,
        entries: ['This bag has an interior space considerably larger than its outside dimensions, capable of holding up to 500 pounds.'],
      },
      {
        id: makeEntityId("Explorer's Pack", source),
        name: "Explorer's Pack",
        source,
        edition,
        type: 'gear',
        rarity: 'none',
        weight: 59,
        valueCp: 1000,
        entries: ['Includes a backpack, a bedroll, a mess kit, a tinderbox, 10 torches, 10 days of rations, a waterskin, and 50 feet of hempen rope.'],
      },
      {
        id: makeEntityId('Component Pouch', source),
        name: 'Component Pouch',
        source,
        edition,
        type: 'gear',
        rarity: 'none',
        weight: 2,
        valueCp: 2500,
        entries: ['A small, watertight leather belt pouch that holds all the material components and other special items you need to cast your spells without a specified cost.'],
      },
      {
        id: makeEntityId('Arcane Focus', source),
        name: 'Arcane Focus',
        source,
        edition,
        type: 'gear',
        rarity: 'none',
        weight: 1,
        valueCp: 1000,
        entries: ['An arcane focus is a special item—an orb, crystal, rod, specially constructed staff, or wand—designed to channel the power of arcane spells.'],
      },
      {
        id: makeEntityId("Thieves' Tools", source),
        name: "Thieves' Tools",
        source,
        edition,
        type: 'tool',
        rarity: 'none',
        weight: 1,
        valueCp: 2500,
        entries: ['Proficiency with these tools lets you add your Proficiency Bonus to any ability checks you make to disarm traps or open locks.'],
      },
      {
        id: makeEntityId('Hat of Disguise', magicSource),
        name: 'Hat of Disguise',
        source: magicSource,
        edition,
        type: 'wondrous',
        rarity: 'uncommon',
        weight: 0,
        valueCp: 0,
        attunement: true,
        entries: [
          `While wearing this hat, you can use an action to cast the {@spell Disguise Self|${source}} spell from it at will. The spell ends if the hat is removed.`,
        ],
      },
      {
        id: makeEntityId("Traveler's Clothes", source),
        name: "Traveler's Clothes",
        source,
        edition,
        type: 'gear',
        rarity: 'none',
        weight: 4,
        valueCp: 200,
        entries: ['Sturdy garments suited for long journeys over rough terrain and changing weather.'],
      },
      {
        id: makeEntityId('Costume Clothes', source),
        name: 'Costume Clothes',
        source,
        edition,
        type: 'gear',
        rarity: 'none',
        weight: 4,
        valueCp: 500,
        entries: ['Theatrical attire and accessories tailored for stage performances or elaborate disguises.'],
      },
      {
        id: makeEntityId('Rations (1 day)', source),
        name: 'Rations (1 day)',
        source,
        edition,
        type: 'gear',
        rarity: 'none',
        weight: 2,
        valueCp: 50,
        entries: ['Dry foods suitable for extended travel, including jerky, dried fruit, hardtack, and nuts.'],
      },
      {
        id: makeEntityId('Waterskin', source),
        name: 'Waterskin',
        source,
        edition,
        type: 'gear',
        rarity: 'none',
        weight: 5,
        valueCp: 20,
        entries: ['A stitched leather pouch capable of holding 4 pints of liquid.'],
      },
      {
        id: makeEntityId('Lute', source),
        name: 'Lute',
        source,
        edition,
        type: 'tool',
        rarity: 'none',
        weight: 2,
        valueCp: 3500,
        entries: ['A stringed musical instrument favored by bards and minstrels. Proficiency lets you add your Proficiency Bonus to ability checks made to play music with it.'],
      },
      {
        id: makeEntityId('Disguise Kit', source),
        name: 'Disguise Kit',
        source,
        edition,
        type: 'tool',
        rarity: 'none',
        weight: 3,
        valueCp: 2500,
        entries: ['A pouch of cosmetics, hair dye, and small props used to create convincing disguises.'],
      },
      {
        id: makeEntityId('Candle', source),
        name: 'Candle',
        source,
        edition,
        type: 'gear',
        rarity: 'none',
        weight: 0,
        valueCp: 1,
        entries: ['For 1 hour, a candle sheds bright light in a 5-foot radius and dim light for an additional 5 feet.'],
      },
      {
        id: makeEntityId('Dice Set', source),
        name: 'Dice Set',
        source,
        edition,
        type: 'tool',
        rarity: 'none',
        weight: 0,
        valueCp: 10,
        entries: ['A gaming set of carved bone or wooden dice.'],
      },
      {
        id: makeEntityId('Bedroll', source),
        name: 'Bedroll',
        source,
        edition,
        type: 'gear',
        rarity: 'none',
        weight: 7,
        valueCp: 100,
        entries: ['A quilted sleeping roll designed for resting outdoors.'],
      },
      {
        id: makeEntityId('Backpack', source),
        name: 'Backpack',
        source,
        edition,
        type: 'gear',
        rarity: 'none',
        weight: 5,
        valueCp: 200,
        entries: ['A leather pack capable of holding up to 1 cubic foot or 30 pounds of gear.'],
      },
      {
        id: makeEntityId('Hunting Trap', source),
        name: 'Hunting Trap',
        source,
        edition,
        type: 'gear',
        rarity: 'none',
        weight: 25,
        valueCp: 500,
        entries: ['A saw-toothed steel ring that snaps shut when a creature steps on a pressure plate in the center, dealing {@damage 1d4} piercing damage and halting movement.'],
      },
      {
        id: makeEntityId('Snowshoes', edition === '2024' ? source : 'IDRotF'),
        name: 'Snowshoes',
        source: edition === '2024' ? source : 'IDRotF',
        edition,
        type: 'gear',
        rarity: 'none',
        weight: 4,
        valueCp: 200,
        entries: ['Woven wooden frames strapped to boots to distribute weight across deep snow.'],
      },
      {
        id: makeEntityId('Pouch', source),
        name: 'Pouch',
        source,
        edition,
        type: 'gear',
        rarity: 'none',
        weight: 1,
        valueCp: 50,
        entries: ['A cloth or leather pouch that can hold up to 20 sling bullets or 50 blowgun needles, among other small items.'],
      },
      {
        id: makeEntityId('Eye Agate', magicSource),
        name: 'Eye Agate',
        source: magicSource,
        edition,
        type: 'gear',
        rarity: 'none',
        weight: 0,
        valueCp: 1000,
        entries: ['A translucent banded gemstone worth 10 gp.'],
      },
    );
  }

  return items;
}

function buildRules(): CompendiumRule[] {
  const rules: CompendiumRule[] = [];

  const conditions2014: Array<{ name: string; text: string }> = [
    { name: 'Blinded', text: 'A blinded creature can’t see and automatically fails any ability check that requires sight. Attack rolls against the creature have advantage, and the creature’s attack rolls have disadvantage.' },
    { name: 'Charmed', text: 'A charmed creature can’t attack the charmer or target the charmer with harmful abilities or magical effects. The charmer has advantage on any ability check to interact socially with the creature.' },
    { name: 'Deafened', text: 'A deafened creature can’t hear and automatically fails any ability check that requires hearing.' },
    { name: 'Exhaustion', text: 'Exhaustion is measured in six levels (1: Disadvantage on ability checks; 2: Speed halved; 3: Disadvantage on attack rolls and saving throws; 4: Hit point maximum halved; 5: Speed reduced to 0; 6: Death).' },
    { name: 'Frightened', text: 'A frightened creature has disadvantage on ability checks and attack rolls while the source of its fear is within line of sight. The creature can’t willingly move closer to the source of its fear.' },
    { name: 'Grappled', text: 'A grappled creature’s speed becomes 0, and it can’t benefit from any bonus to its speed.' },
    { name: 'Incapacitated', text: 'An incapacitated creature can’t take actions or reactions.' },
    { name: 'Invisible', text: 'An invisible creature is impossible to see without the aid of magic or a special sense. Attack rolls against the creature have disadvantage, and the creature’s attack rolls have advantage.' },
    { name: 'Paralyzed', text: 'A paralyzed creature is {@condition incapacitated} and can’t move or speak. Attack rolls against the creature have advantage, and any attack that hits from within 5 feet is a critical hit.' },
    { name: 'Petrified', text: 'A petrified creature is transformed into a solid inanimate substance, is {@condition incapacitated}, and has resistance to all damage.' },
    { name: 'Poisoned', text: 'A poisoned creature has disadvantage on attack rolls and ability checks.' },
    { name: 'Prone', text: 'A prone creature’s only movement option is to crawl. The creature has disadvantage on attack rolls, and melee attacks against it have advantage while ranged attacks have disadvantage.' },
    { name: 'Restrained', text: 'A restrained creature’s speed becomes 0, attack rolls against it have advantage, and its attack rolls and Dexterity saving throws have disadvantage.' },
    { name: 'Stunned', text: 'A stunned creature is {@condition incapacitated}, can’t move, and can speak only falteringly. Attack rolls against it have advantage.' },
    { name: 'Unconscious', text: 'An unconscious creature is {@condition incapacitated}, drops whatever it’s holding, falls {@condition prone}, and any attack that hits from within 5 feet is a critical hit.' },
  ];

  for (const cond of conditions2014) {
    rules.push({
      id: makeEntityId(cond.name, 'PHB'),
      name: cond.name,
      source: 'PHB',
      edition: '2014',
      category: 'condition',
      entries: [cond.text],
    });
  }

  // Authentic 2024 Exhaustion + key 2024 conditions
  rules.push({
    id: makeEntityId('Exhaustion', 'XPHB'),
    name: 'Exhaustion',
    source: 'XPHB',
    edition: '2024',
    category: 'condition',
    entries: [
      'This condition is cumulative up to 6 levels. Each Exhaustion level imposes a -2 penalty to all D20 Tests (attack rolls, ability checks, and saving throws) and reduces your Speed by 5 feet per level. At level 6, you die.',
    ],
  });

  const coreRules: Array<{
    name: string;
    category: CompendiumRule['category'];
    text2014: string;
    text2024: string;
  }> = [
    {
      name: 'Attack',
      category: 'action',
      text2014: 'With this action, you make one melee or ranged attack (or multiple attacks with Extra Attack).',
      text2024: 'When you take the Attack action, you can make one attack roll with a weapon or an Unarmed Strike, and you may equip or unequip one weapon as part of the attack.',
    },
    {
      name: 'Dash',
      category: 'action',
      text2014: 'When you take the Dash action, you gain extra movement for the current turn equal to your speed.',
      text2024: 'When you take the Dash action, you gain extra movement for the current turn equal to your Speed after applying any modifiers.',
    },
    {
      name: 'Disengage',
      category: 'action',
      text2014: 'If you take the Disengage action, your movement doesn’t provoke opportunity attacks for the rest of the turn.',
      text2024: 'If you take the Disengage action, your movement doesn’t provoke Opportunity Attacks for the rest of the current turn.',
    },
    {
      name: 'Dodge',
      category: 'action',
      text2014: 'Until the start of your next turn, any attack roll made against you has disadvantage if you can see the attacker, and you make Dexterity saving throws with advantage.',
      text2024: 'Until the start of your next turn, any attack roll made against you has Disadvantage if you can see the attacker, and you make Dexterity saving throws with Advantage.',
    },
    {
      name: 'Help',
      category: 'action',
      text2014: 'You can lend your aid to another creature in the completion of a task or distract a foe within 5 feet to grant advantage on the next attack.',
      text2024: 'You Assist an Ability Check (giving Advantage if proficient) or Assist an Attack Roll against an enemy within 5 feet of you.',
    },
    {
      name: 'Hide',
      category: 'action',
      text2014: 'When you take the Hide action, you make a Dexterity (Stealth) check in an attempt to hide.',
      text2024: 'With the Hide action, you try to conceal yourself by succeeding on a DC 15 Dexterity (Stealth) check while Heavily Obscured or behind Cover, gaining the {@condition Invisible} condition.',
    },
    {
      name: 'Short Rest',
      category: 'rest',
      text2014: 'A short rest is a period of downtime, at least 1 hour long, during which a character can spend Hit Dice to regain hit points.',
      text2024: 'A Short Rest is a 1-hour period of downtime during which a creature can spend one or more Hit Point Dice to regain Hit Points.',
    },
    {
      name: 'Long Rest',
      category: 'rest',
      text2014: 'A long rest is a period of extended downtime, at least 8 hours long, restoring all lost hit points and at least half your spent Hit Dice.',
      text2024: 'A Long Rest is a period of extended downtime (at least 8 hours) that restores all Hit Points, all spent Hit Point Dice, and reduces Exhaustion by 1 level.',
    },
    {
      name: 'Concentration',
      category: 'spellcasting',
      text2014: 'Whenever you take damage while concentrating on a spell, you must make a Constitution saving throw (DC 10 or half the damage taken, whichever is higher).',
      text2024: 'Whenever you take damage while maintaining Concentration, you must succeed on a Constitution saving throw (DC 10 or half the damage taken, whichever is higher, up to DC 30).',
    },
    {
      name: 'Cover',
      category: 'combat',
      text2014: 'Half cover grants +2 bonus to AC and Dexterity saving throws; three-quarters cover grants +5; total cover prevents direct targeting.',
      text2024: 'Half Cover grants +2 to AC and Dexterity saving throws; Three-Quarters Cover grants +5; Total Cover prevents direct targeting.',
    },
  ];

  for (const rule of coreRules) {
    rules.push({
      id: makeEntityId(rule.name, 'PHB'),
      name: rule.name,
      source: 'PHB',
      edition: '2014',
      category: rule.category,
      entries: [rule.text2014],
    });
    rules.push({
      id: makeEntityId(rule.name, 'XPHB'),
      name: rule.name,
      source: 'XPHB',
      edition: '2024',
      category: rule.category,
      entries: [rule.text2024],
    });
  }

  return rules;
}

/**
 * Generates the built-in authentic 2014 (PHB) + 2024 (XPHB) demo compendium dataset.
 */
export function createDemoDataset(): CompendiumDataset {
  const { classes, subclasses } = buildClassesAndSubclasses();
  return {
    isDemoDataset: true,
    spells: buildSpells(),
    classes,
    subclasses,
    species: buildSpecies(),
    backgrounds: buildBackgrounds(),
    feats: buildFeats(),
    items: buildItems(),
    rules: buildRules(),
  };
}
