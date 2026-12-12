import { describe, expect, it } from 'vitest';
import { isDndBeyondCharacterJson, parseDndBeyondJson } from '@/import/ddbParser';

const LEVEL_17_WIZARD_WRAPPED = {
  success: true,
  message: 'Character successfully retrieved.',
  data: {
    id: 98765432,
    name: 'Elara Starweaver',
    baseHitPoints: 82,
    bonusHitPoints: null,
    overrideHitPoints: null,
    removedHitPoints: 14,
    temporaryHitPoints: 10,
    stats: [
      { id: 1, name: null, value: 8 },
      { id: 2, name: null, value: 14 },
      { id: 3, name: null, value: 14 },
      { id: 4, name: null, value: 15 },
      { id: 5, name: null, value: 12 },
      { id: 6, name: null, value: 10 },
    ],
    bonusStats: [
      { id: 1, name: null, value: null },
      { id: 2, name: null, value: null },
      { id: 3, name: null, value: 1 },
      { id: 4, name: null, value: null },
      { id: 5, name: null, value: null },
      { id: 6, name: null, value: null },
    ],
    overrideStats: [
      { id: 1, name: null, value: null },
      { id: 2, name: null, value: null },
      { id: 3, name: null, value: null },
      { id: 4, name: null, value: null },
      { id: 5, name: null, value: null },
      { id: 6, name: null, value: null },
    ],
    race: {
      fullName: 'High Elf',
      baseRaceName: 'Elf',
      sources: [{ sourceId: 145, sourceCode: 'XPHB' }],
    },
    background: {
      definition: {
        name: 'Sage',
        sourceId: 145,
      },
    },
    classes: [
      {
        level: 17,
        definition: {
          name: 'Wizard',
          sourceId: 145,
        },
        subclassDefinition: {
          name: 'School of Evocation',
          sourceId: 145,
        },
      },
    ],
    feats: [
      { definition: { name: 'War Caster' } },
      { definition: { name: 'Alert' } },
    ],
    modifiers: {
      race: [
        {
          type: 'proficiency',
          subType: 'perception',
          isGranted: true,
        },
        {
          type: 'bonus',
          subType: 'intelligence-score',
          value: 2,
          fixedValue: 2,
          isGranted: true,
        },
      ],
      background: [
        {
          type: 'proficiency',
          subType: 'arcana',
          isGranted: true,
        },
        {
          type: 'proficiency',
          subType: 'history',
          isGranted: true,
        },
        {
          type: 'bonus',
          subType: 'constitution-score',
          value: 1,
          fixedValue: 1,
          isGranted: true,
        },
      ],
      class: [
        {
          type: 'proficiency',
          subType: 'investigation',
          isGranted: true,
        },
        {
          type: 'expertise',
          subType: 'arcana',
          isGranted: true,
        },
        {
          type: 'bonus',
          subType: 'intelligence-score',
          value: 2,
          fixedValue: 2,
          friendlySubtypeName: 'Intelligence Score',
          isGranted: true,
        },
      ],
      feat: [
        {
          type: 'bonus',
          subType: 'initiative',
          value: 5,
          fixedValue: 5,
          friendlySubtypeName: 'Initiative',
          isGranted: true,
        },
      ],
      item: [
        {
          type: 'bonus',
          subType: 'armor-class',
          value: 1,
          fixedValue: 1,
          friendlySubtypeName: 'Armor Class',
          isGranted: true,
        },
        {
          type: 'bonus',
          subType: 'saving-throws',
          value: 1,
          fixedValue: 1,
          friendlySubtypeName: 'Saving Throws',
          isGranted: true,
        },
        {
          type: 'bonus',
          subType: 'spell-save-dc',
          value: 2,
          fixedValue: 2,
          friendlySubtypeName: 'Spell Save DC',
          isGranted: true,
        },
        {
          type: 'bonus',
          subType: 'spell-attack-bonus',
          value: 2,
          fixedValue: 2,
          friendlySubtypeName: 'Spell Attack Bonus',
          isGranted: true,
        },
        {
          type: 'set',
          subType: 'strength-score',
          value: 19,
          fixedValue: 19,
          friendlySubtypeName: 'Strength Score',
          isGranted: true,
        },
      ],
    },
    spells: {
      race: [
        {
          prepared: true,
          alwaysPrepared: true,
          definition: {
            name: 'Misty Step',
            level: 2,
            school: 'Conjuration',
            description: '<p>Briefly surrounded by silvery mist, you teleport up to 30 feet.</p>',
          },
        },
      ],
      class: [
        {
          prepared: true,
          definition: {
            name: 'Fire Bolt',
            level: 0,
            school: 'Evocation',
            description: '<p>You hurl a mote of fire at a creature or an object within range.</p>',
          },
        },
      ],
      item: [
        {
          prepared: false,
          alwaysPrepared: true,
          definition: {
            name: 'Detect Magic',
            level: 1,
            school: 'Divination',
          },
        },
      ],
      feat: [
        {
          prepared: true,
          definition: {
            name: 'Shield',
            level: 1,
            school: 'Abjuration',
          },
        },
      ],
    },
    classSpells: [
      {
        characterClassId: 101,
        spells: [
          {
            prepared: false,
            definition: {
              name: 'Fire Bolt',
              level: 0,
              school: 'Evocation',
            },
          },
          {
            prepared: true,
            definition: {
              name: 'Wish',
              level: 9,
              school: 'Conjuration',
              description: '<p>Wish is the mightiest spell a mortal creature can cast.</p>',
            },
          },
          {
            prepared: false,
            definition: {
              name: 'Fireball',
              level: 3,
              school: 'Evocation',
            },
          },
        ],
      },
    ],
    inventory: [
      {
        quantity: 1,
        equipped: true,
        isAttuned: true,
        definition: {
          name: 'Robe of the Archmagi',
          filterType: 'Wondrous item',
          weight: 4,
          description: '<p>This elegant garment is made from exquisite cloth.</p>',
        },
      },
      {
        quantity: 1,
        equipped: true,
        isAttuned: true,
        definition: {
          name: 'Ring of Protection',
          filterType: 'Ring',
          weight: 0,
        },
      },
      {
        quantity: 3,
        equipped: false,
        isAttuned: false,
        definition: {
          name: 'Potion of Healing',
          filterType: 'Potion',
          weight: 0.5,
        },
      },
    ],
    currencies: {
      cp: 5,
      sp: 20,
      ep: 0,
      gp: 1450,
      pp: 12,
    },
  },
};

const LEVEL_5_FIGHTER_UNWRAPPED_2014 = {
  name: 'Garrick Ironhide',
  baseHitPoints: 44,
  removedHitPoints: 6,
  temporaryHitPoints: 0,
  stats: [
    { id: 1, value: 16 },
    { id: 2, value: 12 },
    { id: 3, value: 14 },
    { id: 4, value: 10 },
    { id: 5, value: 11 },
    { id: 6, value: 8 },
  ],
  bonusStats: [],
  overrideStats: [{ id: 5, value: 13 }],
  race: {
    fullName: 'Mountain Dwarf',
    baseRaceName: 'Dwarf',
    sourceId: 2,
  },
  background: {
    definition: {
      name: 'Soldier',
      sourceId: 2,
    },
  },
  classes: [
    {
      level: 5,
      definition: {
        name: 'Fighter',
        sourceId: 2,
      },
      subclassDefinition: {
        name: 'Battle Master',
        sourceId: 2,
      },
    },
  ],
  feats: [{ definition: { name: 'Great Weapon Master' } }],
  modifiers: {
    race: [],
    background: [
      { type: 'proficiency', subType: 'athletics', isGranted: true },
      { type: 'proficiency', subType: 'intimidation', isGranted: true },
    ],
    class: [
      { type: 'proficiency', subType: 'animal-handling', isGranted: true },
      { type: 'proficiency', subType: 'perception', isGranted: true },
    ],
    feat: [],
    item: [],
  },
  spells: {
    race: [],
    class: [],
    item: [],
    feat: [],
  },
  classSpells: [],
  inventory: [
    {
      quantity: 1,
      equipped: true,
      isAttuned: false,
      definition: {
        name: 'Greatsword',
        filterType: 'Weapon',
        weight: 6,
      },
    },
    {
      quantity: 1,
      equipped: true,
      isAttuned: false,
      definition: {
        name: 'Chain Mail',
        filterType: 'Armor',
        weight: 55,
      },
    },
  ],
  currencies: {
    cp: 10,
    sp: 15,
    ep: 2,
    gp: 85,
    pp: 0,
  },
};

describe('ddbParser', () => {
  describe('isDndBeyondCharacterJson', () => {
    it('detects wrapped D&D Beyond v5 JSON ({ success: true, data: ... })', () => {
      expect(isDndBeyondCharacterJson(LEVEL_17_WIZARD_WRAPPED)).toBe(true);
    });

    it('detects unwrapped D&D Beyond v5 character JSON', () => {
      expect(isDndBeyondCharacterJson(LEVEL_5_FIGHTER_UNWRAPPED_2014)).toBe(true);
    });

    it('returns false for standard ImportPayload / AI JSON and non-DDB objects', () => {
      expect(
        isDndBeyondCharacterJson({
          name: 'Alarion',
          edition: '2024',
          classes: [{ name: 'Fighter', level: 3 }],
          baseAbilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
        }),
      ).toBe(false);

      expect(isDndBeyondCharacterJson({ success: false, data: null })).toBe(false);
      expect(isDndBeyondCharacterJson(null)).toBe(false);
      expect(isDndBeyondCharacterJson('not json')).toBe(false);
      expect(
        isDndBeyondCharacterJson({
          name: 'Invalid',
          classes: [],
          stats: [{ id: 99, value: 10 }],
        }),
      ).toBe(false);
    });
  });

  describe('parseDndBeyondJson', () => {
    it('parses a wrapped Level 17 Wizard (2024) DDB v5 payload with modifiers, spells, and inventory', () => {
      const result = parseDndBeyondJson(JSON.stringify(LEVEL_17_WIZARD_WRAPPED));
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      const { payload } = result;
      expect(payload.name).toBe('Elara Starweaver');
      expect(payload.edition).toBe('2024');
      expect(payload.species).toBe('High Elf');
      expect(payload.background).toBe('Sage');
      expect(payload.classes).toHaveLength(1);
      expect(payload.classes[0]?.name).toBe('Wizard');
      expect(payload.classes[0]?.subclass).toBe('School of Evocation');
      expect(payload.classes[0]?.level).toBe(17);
      expect(payload.classes[0]?.hpPerLevel).toHaveLength(17);
      expect(payload.classes[0]?.hpPerLevel?.[0]).toBe(6);
      expect(
        payload.classes[0]?.hpPerLevel?.reduce((sum, v) => sum + v, 0),
      ).toBe(82);
      expect(payload.baseAbilities).toEqual({
        str: 8,
        dex: 14,
        con: 15, // 14 + 1 from bonusStats
        int: 15,
        wis: 12,
        cha: 10,
      });
      expect(payload.abilityBonuses).toEqual(['con:+1', 'int:+2']);
      expect(payload.feats).toEqual(['War Caster', 'Alert']);
      expect(payload.skills).toEqual(
        expect.arrayContaining(['perception', 'arcana', 'history', 'investigation']),
      );
      expect(payload.expertise).toEqual(['arcana']);

      // Modifiers: class ASI +2 INT is preserved, while Alert initiative and official item modifiers are NOT duplicated
      expect(payload.modifiers).toEqual([
        expect.objectContaining({ target: 'ability.int', operation: 'add', value: 2 }),
      ]);

      // Spells deduplicated across spells.{race,class,item,feat} and classSpells[] (7 entries -> 6 unique)
      expect(payload.spells).toHaveLength(6);
      const fireBolt = payload.spells?.find((s) => s.name === 'Fire Bolt');
      expect(fireBolt).toEqual({
        name: 'Fire Bolt',
        level: 0,
        school: 'evocation',
        prepared: true,
        source: 'class',
        description: 'You hurl a mote of fire at a creature or an object within range.',
      });
      const detectMagic = payload.spells?.find((s) => s.name === 'Detect Magic');
      expect(detectMagic?.prepared).toBe(true); // alwaysPrepared: true
      const fireball = payload.spells?.find((s) => s.name === 'Fireball');
      expect(fireball?.prepared).toBe(false);

      // Inventory
      expect(payload.inventory).toHaveLength(3);
      expect(payload.inventory?.[0]).toEqual({
        name: 'Robe of the Archmagi',
        quantity: 1,
        equipped: true,
        attuned: true,
        type: 'wondrous',
        weight: 4,
        description: 'This elegant garment is made from exquisite cloth.',
      });
      expect(payload.inventory?.[2]).toEqual({
        name: 'Potion of Healing',
        quantity: 3,
        equipped: false,
        attuned: false,
        type: 'potion',
        weight: 0.5,
      });

      // Currency & HP
      expect(payload.currency).toEqual({ cp: 5, sp: 20, ep: 0, gp: 1450, pp: 12 });
      expect(payload.currentHp).toBe(68); // 82 - 14
      expect(payload.tempHp).toBe(10);
    });

    it('parses an unwrapped Level 5 Fighter (2014) DDB v5 payload with overrideStats and hyphenated skills', () => {
      const result = parseDndBeyondJson(JSON.stringify(LEVEL_5_FIGHTER_UNWRAPPED_2014));
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      const { payload } = result;
      expect(payload.name).toBe('Garrick Ironhide');
      expect(payload.edition).toBe('2014');
      expect(payload.species).toBe('Mountain Dwarf');
      expect(payload.background).toBe('Soldier');
      expect(payload.classes).toHaveLength(1);
      expect(payload.classes[0]?.name).toBe('Fighter');
      expect(payload.classes[0]?.subclass).toBe('Battle Master');
      expect(payload.classes[0]?.level).toBe(5);
      expect(payload.classes[0]?.hpPerLevel).toEqual([10, 9, 9, 8, 8]);
      expect(payload.baseAbilities).toEqual({
        str: 16,
        dex: 12,
        con: 14,
        int: 10,
        wis: 13, // overridden from 11 -> 13 via overrideStats
        cha: 8,
      });
      expect(payload.feats).toEqual(['Great Weapon Master']);
      expect(payload.skills).toHaveLength(4);
      expect(payload.skills).toEqual(
        expect.arrayContaining(['athletics', 'intimidation', 'animalHandling', 'perception']),
      );
      expect(payload.expertise).toEqual([]);
      expect(payload.inventory).toHaveLength(2);
      expect(payload.currency).toEqual({ cp: 10, sp: 15, ep: 2, gp: 85, pp: 0 });
      expect(payload.currentHp).toBe(38); // 44 - 6
      expect(payload.tempHp).toBe(0);
    });

    it('detects 2024 edition from sourceId 148 or "(2024)" in class/species names', () => {
      const withSource148 = {
        ...LEVEL_5_FIGHTER_UNWRAPPED_2014,
        race: { fullName: 'Human', sourceId: 148 },
      };
      const r1 = parseDndBeyondJson(JSON.stringify(withSource148));
      expect(r1.ok).toBe(true);
      if (r1.ok) expect(r1.payload.edition).toBe('2024');

      const with2024Name = {
        ...LEVEL_5_FIGHTER_UNWRAPPED_2014,
        classes: [
          {
            level: 5,
            definition: { name: 'Fighter (2024)', sourceId: 2 },
            subclassDefinition: null,
          },
        ],
      };
      const r2 = parseDndBeyondJson(JSON.stringify(with2024Name));
      expect(r2.ok).toBe(true);
      if (r2.ok) expect(r2.payload.edition).toBe('2024');
    });

    it('returns graceful errors on empty, malformed, API-error, or incomplete JSON', () => {
      const empty = parseDndBeyondJson('   ');
      expect(empty.ok).toBe(false);

      const syntaxErr = parseDndBeyondJson('{ "name": "Broken" ');
      expect(syntaxErr.ok).toBe(false);
      if (!syntaxErr.ok) {
        expect(syntaxErr.errors[0]).toContain('JSON syntax error');
      }

      const apiErr = parseDndBeyondJson(
        JSON.stringify({ success: false, message: 'Character is private', data: null }),
      );
      expect(apiErr.ok).toBe(false);
      if (!apiErr.ok) {
        expect(apiErr.errors[0]).toContain('Character is private');
      }

      const nonDdb = parseDndBeyondJson(JSON.stringify({ hello: 'world' }));
      expect(nonDdb.ok).toBe(false);

      const missingClasses = parseDndBeyondJson(
        JSON.stringify({
          name: 'No Class Hero',
          stats: [{ id: 1, value: 10 }],
          classes: [],
        }),
      );
      expect(missingClasses.ok).toBe(false);
      if (!missingClasses.ok) {
        expect(missingClasses.errors.join('\n')).toContain('classes');
      }
    });

    it('extracts null-value skill/expertise, save proficiencies, spell-attacks, race abilityBonuses, homebrew items, and baseHitPoints', () => {
      const wizardFixtureCharacter = {
        name: 'Alden Thorne',
        baseHitPoints: 62,
        removedHitPoints: 0,
        overrideHitPoints: null,
        temporaryHitPoints: 0,
        stats: [
          { id: 1, value: 8 },
          { id: 2, value: 13 },
          { id: 3, value: 13 },
          { id: 4, value: 15 },
          { id: 5, value: 12 },
          { id: 6, value: 10 },
        ],
        bonusStats: [],
        overrideStats: [],
        race: {
          fullName: 'Stout Halfling',
          baseRaceName: 'Halfling',
          sourceId: 2,
        },
        background: {
          definition: {
            name: 'Guild Artisan / Guild Merchant',
            sourceId: 2,
          },
        },
        classes: [
          {
            level: 17,
            definition: { name: 'Wizard', hitDice: 6, sourceId: 2 },
            subclassDefinition: { name: 'War Magic', sourceId: 18 },
          },
        ],
        feats: [
          { definition: { name: 'Resilient' } },
          { definition: { name: 'Skill Expert' } },
          { definition: { name: 'Alert' } },
        ],
        modifiers: {
          race: [
            { type: 'bonus', subType: 'intelligence-score', value: null, fixedValue: 1, isGranted: true },
            { type: 'bonus', subType: 'intelligence-score', value: 1, fixedValue: null, isGranted: true },
            { type: 'bonus', subType: 'dexterity-score', value: null, fixedValue: 1, isGranted: true },
            { type: 'bonus', subType: 'choose-an-ability-score', value: 1, fixedValue: 1, isGranted: true },
          ],
          background: [
            { type: 'proficiency', subType: 'insight', value: null, fixedValue: null, isGranted: true },
            { type: 'proficiency', subType: 'persuasion', value: null, fixedValue: null, isGranted: true },
          ],
          class: [
            { type: 'proficiency', subType: 'arcana', value: null, fixedValue: null, isGranted: true },
            { type: 'proficiency', subType: 'history', value: null, fixedValue: null, isGranted: true },
            { type: 'bonus', subType: 'intelligence-score', value: null, fixedValue: 2, isGranted: true },
            { type: 'bonus', subType: 'choose-an-ability-score', value: 2, fixedValue: null, isGranted: true },
          ],
          feat: [
            { type: 'proficiency', subType: 'deception', value: null, fixedValue: null, isGranted: true },
            { type: 'expertise', subType: 'deception', value: null, fixedValue: null, isGranted: true },
            {
              type: 'proficiency',
              subType: 'constitution-saving-throws',
              value: null,
              fixedValue: null,
              friendlySubtypeName: 'Constitution Saving Throws',
              isGranted: true,
            },
            { type: 'bonus', subType: 'constitution-score', value: null, fixedValue: 1, isGranted: true },
            { type: 'bonus', subType: 'charisma-score', value: null, fixedValue: 1, isGranted: true },
            // Alert raw initiative should be skipped when Alert is in feats[]
            { type: 'bonus', subType: 'initiative', value: 5, fixedValue: 5, isGranted: true },
          ],
          // Official items in data.modifiers.item should NOT be blindly dumped (prevents double-counting)
          item: [
            { type: 'bonus', subType: 'spell-save-dc', value: 2, fixedValue: 2, isGranted: true },
            { type: 'bonus', subType: 'spell-attacks', value: 2, fixedValue: 2, isGranted: true },
            { type: 'set', subType: 'constitution-score', value: 19, fixedValue: 19, isGranted: true },
          ],
        },
        spells: { race: [], class: [], item: [], feat: [] },
        classSpells: [],
        inventory: [
          {
            quantity: 1,
            equipped: true,
            isAttuned: true,
            definition: {
              name: 'Robe of the Archmagi',
              isHomebrew: false,
              filterType: 'Wondrous item',
              grantedModifiers: [
                { type: 'bonus', subType: 'spell-save-dc', value: 2, fixedValue: 2, isGranted: true },
              ],
            },
          },
          {
            quantity: 1,
            equipped: true,
            isAttuned: true,
            definition: {
              name: 'Gloves of Magical Prodigy',
              isHomebrew: true,
              filterType: 'Wondrous item',
              grantedModifiers: [
                { type: 'bonus', subType: 'spell-save-dc', value: 1, fixedValue: 1, isGranted: true },
                { type: 'bonus', subType: 'spell-attacks', value: 1, fixedValue: 1, isGranted: true },
              ],
            },
          },
          {
            quantity: 1,
            equipped: false,
            isAttuned: false,
            definition: {
              name: 'Unequipped Homebrew Charm',
              isHomebrew: true,
              filterType: 'Wondrous item',
              grantedModifiers: [
                { type: 'bonus', subType: 'armor-class', value: 3, fixedValue: 3, isGranted: true },
              ],
            },
          },
        ],
      };

      const result = parseDndBeyondJson(JSON.stringify(wizardFixtureCharacter));
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      const { payload } = result;
      expect(payload.edition).toBe('2014');
      expect(payload.skills).toEqual(
        expect.arrayContaining(['insight', 'persuasion', 'arcana', 'history', 'deception']),
      );
      expect(payload.expertise).toEqual(['deception']);

      // Aggregated race bonuses (int: +1 + +1 = +2, dex: +1), skipping choose-an-ability-score
      expect(payload.abilityBonuses).toEqual(['dex:+1', 'int:+2']);

      // Class & feat ability bonuses, save.con proficiency, and ONLY equipped homebrew item's grantedModifiers
      expect(payload.modifiers).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ target: 'ability.int', operation: 'add', value: 2 }),
          expect.objectContaining({ target: 'ability.con', operation: 'add', value: 1 }),
          expect.objectContaining({ target: 'ability.cha', operation: 'add', value: 1 }),
          expect.objectContaining({ target: 'save.con', operation: 'proficiency' }),
          expect.objectContaining({
            target: 'spellSaveDc',
            operation: 'add',
            value: 1,
            sourceLabel: 'Gloves of Magical Prodigy',
          }),
          expect.objectContaining({
            target: 'spellAttack',
            operation: 'add',
            value: 1,
            sourceLabel: 'Gloves of Magical Prodigy',
          }),
        ]),
      );

      // Should NOT include Alert initiative, official item modifiers, or unequipped homebrew item modifiers
      expect(payload.modifiers?.some((m) => m.target === 'initiative')).toBe(false);
      expect(payload.modifiers?.some((m) => m.target === 'ability.con' && m.operation === 'set')).toBe(false);
      expect(payload.modifiers?.some((m) => m.target === 'ac')).toBe(false);
      expect(payload.modifiers?.filter((m) => m.target === 'spellSaveDc')).toHaveLength(1);

      // Rolled HP distributed from baseHitPoints (62) across 17 levels, with currentHp omitted when removedHitPoints === 0
      const hpList = payload.classes[0]?.hpPerLevel;
      expect(hpList).toHaveLength(17);
      expect(hpList?.[0]).toBe(6);
      expect(hpList?.reduce((a, b) => a + b, 0)).toBe(62);
      expect(payload.currentHp).toBeUndefined();
    });

    it('sets currentHp when overrideHitPoints is present and maps spell-attack-bonus to spellAttack', () => {
      const withOverride = {
        ...LEVEL_5_FIGHTER_UNWRAPPED_2014,
        overrideHitPoints: 55,
        removedHitPoints: 5,
        modifiers: {
          ...LEVEL_5_FIGHTER_UNWRAPPED_2014.modifiers,
          feat: [
            { type: 'bonus', subType: 'spell-attack-bonus', value: 1, fixedValue: 1, isGranted: true },
            { type: 'bonus', subType: 'initiative', value: 2, fixedValue: 2, isGranted: true },
          ],
        },
      };

      const res = parseDndBeyondJson(JSON.stringify(withOverride));
      expect(res.ok).toBe(true);
      if (!res.ok) return;

      expect(res.payload.currentHp).toBe(50);
      expect(res.payload.modifiers).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ target: 'spellAttack', operation: 'add', value: 1 }),
          // Fighter does NOT have Alert feat, so feat initiative bonus is preserved
          expect.objectContaining({ target: 'initiative', operation: 'add', value: 2 }),
        ]),
      );
    });
  });
});
