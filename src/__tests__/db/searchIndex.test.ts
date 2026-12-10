import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCompendiumDb, type CompendiumDB } from '@/db/compendiumDb';
import { CompendiumSearchIndex } from '@/db/searchIndex';
import { createDemoDataset } from '@/etl/demoDataset';

async function seedCompendium(db: CompendiumDB): Promise<number> {
  await db.spells.bulkPut([
    {
      id: 'fireball_phb',
      name: 'Fireball',
      source: 'PHB',
      edition: '2014',
      entries: [
        'A bright streak flashes from your pointing finger and blossoms with a low roar into an explosion of flame.',
        'Each creature in a 20-foot-radius sphere takes {@damage 8d6} fire damage.',
      ],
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
    },
    {
      id: 'fireball_xphb',
      name: 'Fireball',
      source: 'XPHB',
      edition: '2024',
      entries: [
        'A bright streak flashes from you to a point you choose within range and then blossoms with a low roar.',
      ],
      level: 3,
      school: 'evocation',
      castingTime: 'Action',
      range: '150 feet',
      components: { verbal: true, somatic: true, material: 'bat guano and sulfur' },
      duration: 'Instantaneous',
      concentration: false,
      ritual: false,
      classes: ['Wizard', 'Sorcerer'],
      tags: ['damage', 'fire', 'aoe'],
    },
    {
      id: 'fire_bolt_phb',
      name: 'Fire Bolt',
      source: 'PHB',
      edition: '2014',
      entries: ['You hurl a mote of fire at a creature or object within range.'],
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
    },
    {
      id: 'cure_wounds_xphb',
      name: 'Cure Wounds',
      source: 'XPHB',
      edition: '2024',
      entries: ['A creature you touch regains a number of Hit Points equal to {@dice 2d8}.'],
      level: 1,
      school: 'abjuration',
      castingTime: 'Action',
      range: 'Touch',
      components: { verbal: true, somatic: true },
      duration: 'Instantaneous',
      concentration: false,
      ritual: false,
      classes: ['Cleric', 'Bard', 'Druid'],
      tags: ['healing'],
    },
  ]);

  await db.classes.bulkPut([
    {
      id: 'fighter_phb',
      name: 'Fighter',
      source: 'PHB',
      edition: '2014',
      entries: ['A master of martial combat, skilled with a variety of weapons and armor.'],
      hitDie: 10,
      primaryAbilities: ['str', 'dex'],
      savingThrows: ['str', 'con'],
      armorProficiencies: ['light', 'medium', 'heavy', 'shields'],
      weaponProficiencies: ['simple', 'martial'],
      toolProficiencies: [],
      skillChoices: { count: 2, from: ['athletics', 'perception'] },
      subclassLevel: 3,
      subclassTitle: 'Martial Archetype',
      asiLevels: [4, 6, 8, 12, 14, 16, 19],
      featuresByLevel: {
        '1': [
          {
            id: 'second_wind',
            name: 'Second Wind',
            level: 1,
            entries: ['You have a limited well of stamina.'],
          },
        ],
      },
      startingEquipment: ['Chain mail'],
    },
  ]);

  await db.subclasses.bulkPut([
    {
      id: 'champion_fighter_xphb',
      name: 'Champion',
      source: 'XPHB',
      edition: '2024',
      entries: ['A Champion focuses on the development of raw physical power.'],
      classId: 'fighter_xphb',
      className: 'Fighter',
      shortName: 'Champion',
      featuresByLevel: {},
    },
  ]);

  await db.species.bulkPut([
    {
      id: 'elf_xphb',
      name: 'Elf',
      source: 'XPHB',
      edition: '2024',
      entries: ['Created by the god Corellon, the first elves could change their forms at will.'],
      size: ['M'],
      speed: 30,
      darkvision: 60,
      languages: ['Common', 'Elvish'],
      traits: [{ name: 'Fey Ancestry', entries: ['Advantage on saves vs Charmed.'] }],
    },
  ]);

  await db.backgrounds.bulkPut([
    {
      id: 'acolyte_phb',
      name: 'Acolyte',
      source: 'PHB',
      edition: '2014',
      entries: ['You have spent your life in the service of a temple.'],
      skillProficiencies: ['insight', 'religion'],
      toolProficiencies: [],
      featureName: 'Shelter of the Faithful',
      startingEquipment: ['Holy symbol'],
    },
  ]);

  await db.feats.bulkPut([
    {
      id: 'war_caster_xphb',
      name: 'War Caster',
      source: 'XPHB',
      edition: '2024',
      entries: ['You have practiced casting spells in the midst of combat.'],
      category: 'general',
      prerequisite: 'Level 4+, Spellcasting or Pact Magic Feature',
    },
  ]);

  await db.items.bulkPut([
    {
      id: 'longsword_xphb',
      name: 'Longsword',
      source: 'XPHB',
      edition: '2024',
      entries: ['Versatile martial melee weapon with Sap mastery.'],
      type: 'weapon',
      rarity: 'none',
      weight: 3,
      valueCp: 1500,
      weapon: {
        category: 'martial',
        rangeType: 'melee',
        damage: '1d8',
        damageType: 'slashing',
        versatileDamage: '1d10',
        properties: ['versatile'],
        mastery: 'Sap',
      },
    },
    {
      id: 'bag_of_holding_dmg',
      name: 'Bag of Holding',
      source: 'DMG',
      edition: '2014',
      entries: ['This bag has an interior space considerably larger than its outside dimensions.'],
      type: 'wondrous',
      rarity: 'uncommon',
      weight: 15,
      valueCp: 0,
    },
  ]);

  await db.rules.bulkPut([
    {
      id: 'blinded_phb',
      name: 'Blinded',
      source: 'PHB',
      edition: '2014',
      entries: ['A blinded creature can’t see and automatically fails any ability check that requires sight.'],
      category: 'condition',
    },
  ]);

  return 12;
}

describe('CompendiumSearchIndex', () => {
  let db: CompendiumDB;
  let searchIndex: CompendiumSearchIndex;
  let testCounter = 0;

  beforeEach(async () => {
    testCounter += 1;
    db = createCompendiumDb(
      `test_search_${Date.now()}_${testCounter}_${Math.random().toString(36).slice(2, 8)}`,
    );
    await seedCompendium(db);
    searchIndex = new CompendiumSearchIndex();
  });

  afterEach(async () => {
    await db.delete();
  });

  it('indexes all 8 entity tables and returns total count', async () => {
    const count = await searchIndex.buildFromDatabase(db);
    expect(count).toBe(12);
    expect(searchIndex.totalIndexed).toBe(12);
  });

  it('supports fuzzy search (e.g. "firbal" -> Fireball)', async () => {
    await searchIndex.buildFromDatabase(db);

    const response = searchIndex.search('firbal');
    expect(response.totalIndexed).toBe(12);
    expect(response.results.length).toBeGreaterThan(0);
    expect(response.results.some((item) => item.name === 'Fireball')).toBe(true);
  });

  it('supports prefix search (e.g. "fire" -> Fireball & Fire Bolt)', async () => {
    await searchIndex.buildFromDatabase(db);

    const response = searchIndex.search('fire');
    const names = response.results.map((r) => r.name);
    expect(names).toContain('Fireball');
    expect(names).toContain('Fire Bolt');
  });

  it('filters by edition ("2014" vs "2024")', async () => {
    await searchIndex.buildFromDatabase(db);

    const only2014 = searchIndex.search('Fireball', { edition: '2014' });
    expect(only2014.results).toHaveLength(1);
    expect(only2014.results[0]?.id).toBe('fireball_phb');
    expect(only2014.results[0]?.edition).toBe('2014');

    const only2024 = searchIndex.search('Fireball', { edition: '2024' });
    expect(only2024.results).toHaveLength(1);
    expect(only2024.results[0]?.id).toBe('fireball_xphb');
    expect(only2024.results[0]?.edition).toBe('2024');

    const allEditions = searchIndex.search('Fireball', { edition: 'all' });
    expect(allEditions.results).toHaveLength(2);
  });

  it('filters by entityTypes', async () => {
    await searchIndex.buildFromDatabase(db);

    const itemsOnly = searchIndex.search('', { entityTypes: ['item'] });
    expect(itemsOnly.results.length).toBe(2);
    expect(itemsOnly.results.every((r) => r.entityType === 'item')).toBe(true);

    const rulesAndFeats = searchIndex.search('', {
      entityTypes: ['rule', 'feat'],
    });
    expect(rulesAndFeats.results.map((r) => r.name)).toEqual([
      'Blinded',
      'War Caster',
    ]);
  });

  it('filters spells by spellLevel, school, and className', async () => {
    await searchIndex.buildFromDatabase(db);

    const level3Wizard = searchIndex.search('', {
      entityTypes: ['spell'],
      spellLevel: 3,
      className: 'Wizard',
    });
    expect(level3Wizard.results).toHaveLength(2);
    expect(level3Wizard.results.every((r) => r.name === 'Fireball')).toBe(true);

    const clericSpells = searchIndex.search('', {
      className: 'cleric',
    });
    expect(clericSpells.results.map((r) => r.name)).toEqual(['Cure Wounds']);

    const cantrips = searchIndex.search('', {
      spellLevel: 0,
      school: 'evocation',
    });
    expect(cantrips.results.map((r) => r.name)).toEqual(['Fire Bolt']);
  });

  it('filters items by itemType and rarity', async () => {
    await searchIndex.buildFromDatabase(db);

    const uncommonWondrous = searchIndex.search('', {
      itemType: 'wondrous',
      rarity: 'uncommon',
    });
    expect(uncommonWondrous.results.map((r) => r.name)).toEqual(['Bag of Holding']);
  });

  it('returns alphabetically sorted filtered entries in empty query browse mode with limit', async () => {
    await searchIndex.buildFromDatabase(db);

    const browseAll = searchIndex.search('   ', { limit: 4 });
    expect(browseAll.totalIndexed).toBe(12);
    expect(browseAll.results).toHaveLength(4);
    expect(browseAll.results.map((r) => r.name)).toEqual([
      'Acolyte',
      'Bag of Holding',
      'Blinded',
      'Champion',
    ]);
  });

  it('falls back from AND to OR when multi-term query has no AND match', async () => {
    await searchIndex.buildFromDatabase(db);

    const andMatch = searchIndex.search('fireball sulfur');
    expect(andMatch.results.length).toBeGreaterThan(0);
    expect(andMatch.results[0]?.name).toBe('Fireball');

    const orFallback = searchIndex.search('fireball xyznonexistent');
    expect(orFallback.results.length).toBeGreaterThan(0);
    expect(orFallback.results.some((r) => r.name === 'Fireball')).toBe(true);
  });

  it('indexes full createDemoDataset() without duplicate ID errors and returns both Shield spell and item', async () => {
    const fullDb = createCompendiumDb(
      `test_full_demo_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    );

    try {
      const dataset = createDemoDataset();
      const expectedTotal =
        dataset.spells.length +
        dataset.classes.length +
        dataset.subclasses.length +
        dataset.species.length +
        dataset.backgrounds.length +
        dataset.feats.length +
        dataset.items.length +
        dataset.rules.length;

      expect(expectedTotal).toBeGreaterThanOrEqual(202);

      await Promise.all([
        fullDb.spells.bulkPut(dataset.spells),
        fullDb.classes.bulkPut(dataset.classes),
        fullDb.subclasses.bulkPut(dataset.subclasses),
        fullDb.species.bulkPut(dataset.species),
        fullDb.backgrounds.bulkPut(dataset.backgrounds),
        fullDb.feats.bulkPut(dataset.feats),
        fullDb.items.bulkPut(dataset.items),
        fullDb.rules.bulkPut(dataset.rules),
      ]);

      const fullIndex = new CompendiumSearchIndex();
      const totalIndexed = await fullIndex.buildFromDatabase(fullDb);

      expect(totalIndexed).toBe(expectedTotal);
      expect(fullIndex.totalIndexed).toBe(expectedTotal);

      const shield2024 = fullIndex.search('Shield', { edition: '2024' });
      const shieldSpell = shield2024.results.find(
        (r) => r.entityType === 'spell' && r.id === 'shield_xphb',
      );
      const shieldItem = shield2024.results.find(
        (r) => r.entityType === 'item' && r.id === 'shield_xphb',
      );

      expect(shieldSpell).toBeDefined();
      expect(shieldSpell?.name).toBe('Shield');
      expect(shieldItem).toBeDefined();
      expect(shieldItem?.name).toBe('Shield');
    } finally {
      await fullDb.delete();
    }
  });
});
