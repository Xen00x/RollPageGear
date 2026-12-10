import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { parseDndBeyondJson } from '@/import/ddbParser';
import { resolvePendingChoices } from '@/engine/choiceResolver';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCompendiumDb, type CompendiumDB } from '@/db/compendiumDb';
import { CharacterRecordSchema } from '@/db/schemas';
import { loadCompendiumContext } from '@/engine/compendiumContext';
import { computeCharacterSheet } from '@/engine/modifierPipeline';
import { createDemoDataset } from '@/etl/demoDataset';
import {
  parseAiImportJson,
  SAMPLE_DICECLOUD_IMPORT_JSON,
  type ImportPayload,
} from '@/import/aiPromptTemplate';
import {
  buildCharacterFromImport,
  matchImportPayload,
} from '@/import/compendiumMatcher';

let dbCounter = 0;

async function seedDemoDb(db: CompendiumDB): Promise<void> {
  const demo = createDemoDataset();
  await Promise.all([
    db.spells.bulkPut(demo.spells),
    db.classes.bulkPut(demo.classes),
    db.subclasses.bulkPut(demo.subclasses),
    db.species.bulkPut(demo.species),
    db.backgrounds.bulkPut(demo.backgrounds),
    db.feats.bulkPut(demo.feats),
    db.items.bulkPut(demo.items),
    db.rules.bulkPut(demo.rules),
  ]);
}

describe('compendiumMatcher', () => {
  let db: CompendiumDB;

  beforeEach(async () => {
    dbCounter += 1;
    db = createCompendiumDb(`test_import_compendium_${dbCounter}`);
    await seedDemoDb(db);
  });

  afterEach(async () => {
    await db.delete();
  });

  it('imports the 2014 Battle Smith v5 choices by feature ID, retaining each bonus exactly once', async () => {
    const fullPack = process.env.GRIMOIRE_QA_PACK;
    if (fullPack) {
      const pack = JSON.parse(readFileSync(fullPack, 'utf8'));
      const tables = ['spells', 'classes', 'subclasses', 'species', 'backgrounds', 'feats', 'items', 'rules'];
      await Promise.all(tables.map(table => db.table(table).bulkPut(pack[table])));
    } else {
      const template = await db.classes.get('fighter_xphb');
      if (!template) throw Error('Missing fixture class');
      await db.classes.put({ ...template, id: 'artificer_tce', name: 'Artificer', source: 'TCE', edition: '2014', hitDie: 8, asiLevels: [4, 8, 12, 16, 19] });
      await db.feats.bulkPut([
        { id: 'tough_phb', name: 'Tough', source: 'PHB', edition: '2014', category: 'standard', entries: [] },
        { id: 'fey-touched_tce', name: 'Fey Touched', source: 'TCE', edition: '2014', category: 'standard', entries: [], abilityChoices: [{ from: ['int', 'wis', 'cha'], amount: 1 }] },
      ]);
    }

    // Minimal rules data from v5 character 31227812. The source lists Tough first.
    const features = [[1131833, 4], [1134217, 8], [1134348, 12], [1134359, 16]];
    const choices = [[1134217, 3523], [1134359, 3522]].flatMap(([componentId, optionValue]) =>
      Array.from({ length: 2 }, () => ({ componentId, type: 2, subType: 5, optionValue })));
    const bonus = (componentId: number, subType: string, value: number) => ({
      type: 'bonus', componentId, subType, value, fixedValue: value,
    });
    const data = {
      name: 'Belegestel Of Lorien', baseHitPoints: 87,
      stats: [10, 14, 16, 17, 15, 13].map((value, i) => ({ id: i + 1, value })),
      race: { fullName: 'High Elf' }, background: { definition: { name: 'Sage' } },
      classes: [{ definition: { name: 'Artificer' }, level: 17, subclassDefinition: { name: 'Battle Smith' },
        classFeatures: features.map(([id, requiredLevel]) => ({ definition: { id, requiredLevel, name: 'Ability Score Improvement' } })) }],
      feats: [{ componentId: 1134348, definition: { id: 49, name: 'Tough' } },
        { componentId: 1131833, definition: { id: 451364, name: 'Fey Touched (Charisma)' } }],
      choices: { class: choices },
      modifiers: {
        class: [bonus(1134217, 'intelligence-score', 1), bonus(1134217, 'intelligence-score', 1),
          bonus(1134359, 'constitution-score', 1), bonus(1134359, 'constitution-score', 1)],
        feat: [bonus(451364, 'charisma-score', 1)],
        race: [bonus(72, 'dexterity-score', 2), bonus(73, 'intelligence-score', 1)],
      },
    };
    for (const classModifiers of [data.modifiers.class, []]) {
      const parsed = parseDndBeyondJson(JSON.stringify({ data: { ...data, modifiers: { ...data.modifiers, class: classModifiers } } }));
      if (!parsed.ok) throw Error(parsed.errors.join(', '));
      expect(parsed.payload.importWarnings).toEqual([]);
      const report = await matchImportPayload(parsed.payload, db);
      const picks = Object.fromEntries(report.items.map(item => [item.key, item.selectedId]));
      const hero = await buildCharacterFromImport(parsed.payload, picks, db);
      expect(hero.edition).toBe('2014');
      expect(hero.choices.selections).toMatchObject({
        'asi:artificer_tce:4': ['feat:fey-touched_tce'], 'asi:artificer_tce:8': ['int:+2'],
        'asi:artificer_tce:12': ['feat:tough_phb'], 'asi:artificer_tce:16': ['con:+2'],
        'feat_ability:fey-touched_tce': ['cha:+1'],
      });
      const ctx = await loadCompendiumContext(hero, db);
      expect(resolvePendingChoices(hero, ctx).filter(c => c.category === 'asi' || c.selectionKey.startsWith('feat_ability:'))).toEqual([]);
      const sheet = computeCharacterSheet(hero, ctx);
      expect([sheet.abilities.int.score, sheet.abilities.con.score, sheet.abilities.cha.score]).toEqual([20, 18, 14]);
      expect(sheet.maxHp.value).toBe(87 + 4 * 17 + 2 * 17);
    }
  });

  it('matches exact, ambiguous, and unmatched entities with preferred edition priority', async () => {
    const payload: ImportPayload = {
      name: 'Eldar Blade',
      edition: '2024',
      species: 'Elf',
      background: 'Sage',
      classes: [
        {
          name: 'Fighter',
          subclass: 'Battle Master',
          level: 5,
        },
      ],
      baseAbilities: { str: 16, dex: 14, con: 14, int: 12, wis: 10, cha: 8 },
      abilityBonuses: ['str:+2', 'con:+1'],
      skills: ['athletics', 'perception', 'history'],
      expertise: ['athletics'],
      feats: ['Tough', 'Custom Unmatched Feat'],
      spells: [
        { name: 'Fireball', level: 3, school: 'evocation', prepared: true },
        { name: 'Chrono Nova', level: 1, school: 'transmutation', prepared: true, description: 'Homebrew temporal blast' },
      ],
      inventory: [
        { name: 'Longsword', quantity: 1, equipped: true, type: 'weapon', weight: 3 },
        { name: 'Sword', quantity: 1, equipped: false, type: 'weapon', weight: 3 },
        { name: 'Healing', quantity: 2, equipped: false, type: 'potion', weight: 0.5 },
        {
          name: 'Blade of Infinite Starlight',
          quantity: 1,
          equipped: true,
          type: 'weapon',
          weight: 4,
          description: 'Radiant starlight greatsword',
        },
      ],
    };

    const report = await matchImportPayload(payload, db);
    const byKey = new Map(report.items.map((item) => [item.key, item]));

    // Exact matches (2024 edition preferred)
    expect(byKey.get('species')?.status).toBe('exact');
    expect(byKey.get('species')?.selectedId).toContain('xphb');

    expect(byKey.get('background')?.status).toBe('exact');
    expect(byKey.get('class:0')?.status).toBe('exact');
    expect(byKey.get('class:0')?.selectedId).toBe('fighter_xphb');

    expect(byKey.get('subclass:0')?.status).toBe('exact');
    expect(byKey.get('feat:0')?.status).toBe('exact');

    expect(byKey.get('spell:0')?.status).toBe('exact');
    expect(byKey.get('spell:0')?.selectedId).toBe('fireball_xphb');

    expect(byKey.get('item:0')?.status).toBe('exact');
    expect(byKey.get('item:0')?.selectedId).toBe('longsword_xphb');

    // Ambiguous matches ("Sword" -> Longsword/Greatsword/+1 Longsword; "Healing" -> Potion of Healing)
    const swordMatch = byKey.get('item:1');
    expect(swordMatch?.status).toBe('ambiguous');
    expect(swordMatch?.candidates.length).toBeGreaterThanOrEqual(2);
    expect(swordMatch?.candidates.some((c) => c.name === 'Longsword')).toBe(true);
    expect(swordMatch?.selectedId).toBe(swordMatch?.candidates[0]?.id ?? null);

    const healingMatch = byKey.get('item:2');
    expect(healingMatch?.status).toBe('ambiguous');
    expect(healingMatch?.candidates.some((c) => c.name === 'Potion of Healing')).toBe(true);

    // Unmatched entries -> null selectedId (routed to custom)
    expect(byKey.get('feat:1')?.status).toBe('unmatched');
    expect(byKey.get('feat:1')?.selectedId).toBeNull();

    expect(byKey.get('spell:1')?.status).toBe('unmatched');
    expect(byKey.get('spell:1')?.selectedId).toBeNull();

    expect(byKey.get('item:3')?.status).toBe('unmatched');
    expect(byKey.get('item:3')?.selectedId).toBeNull();

    expect(report.counts.exact).toBe(7);
    expect(report.counts.ambiguous).toBe(2);
    expect(report.counts.unmatched).toBe(3);

    // Build character with selections (accepting matched IDs, leaving Sword as null to test custom fallback too)
    const selectionsByKey: Record<string, string | null> = {};
    for (const item of report.items) {
      selectionsByKey[item.key] = item.selectedId;
    }
    // User chooses to keep "Healing" matched to Potion of Healing, and treat "Sword" as unmatched custom if desired:
    // Here we keep default selectedId for Healing and test unmatched items/spells/feats
    const character = await buildCharacterFromImport(payload, selectionsByKey, db);

    expect(() => CharacterRecordSchema.parse(character)).not.toThrow();
    expect(character.choices.speciesId).toBe(byKey.get('species')?.selectedId);
    expect(character.choices.backgroundId).toBe(byKey.get('background')?.selectedId);
    expect(character.choices.classes[0]?.classId).toBe('fighter_xphb');
    expect(character.choices.classes[0]?.subclassId).toBe(byKey.get('subclass:0')?.selectedId);
    expect(character.choices.selections['background:ability']).toEqual(['str:2', 'con:1']);
    expect(character.choices.selections['expertise:import']).toEqual(['athletics']);

    // Background Sage grants arcana & history, so history should be filtered from class:skills
    expect(character.choices.selections['class:skills:fighter_xphb']).toEqual([
      'athletics',
      'perception',
    ]);

    // Matched feat bound to ASI level 4
    expect(character.choices.selections['asi:fighter_xphb:4']).toEqual([
      `feat:${byKey.get('feat:0')?.selectedId}`,
    ]);

    // Unmatched feat saved to custom.features with sourceLabel 'Import (Feat)'
    expect(character.custom.features).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'Custom Unmatched Feat',
          sourceLabel: 'Import (Feat)',
        }),
      ]),
    );

    // Matched spell in preparedSpellIds, unmatched spell in custom.spells
    expect(character.choices.preparedSpellIds).toContain('fireball_xphb');
    expect(character.custom.spells).toHaveLength(1);
    expect(character.custom.spells[0]?.name).toBe('Chrono Nova');

    // Matched items in choices.inventory, unmatched item in custom.items
    expect(character.choices.inventory.some((inv) => inv.itemId === 'longsword_xphb')).toBe(true);
    expect(character.custom.items).toHaveLength(1);
    expect(character.custom.items[0]?.name).toBe('Blade of Infinite Starlight');

    // Verify full calculation pipeline works on imported character
    const ctx = await loadCompendiumContext(character, db);
    const sheet = computeCharacterSheet(character, ctx);
    expect(sheet.totalLevel).toBe(5);
    expect(sheet.abilities.str.score).toBe(18); // 16 + 2
    expect(sheet.skills.athletics.proficiencyLevel).toBe('expertise');
    expect(character.state.currentHp).toBe(sheet.maxHp.value);
    expect(sheet.maxHp.value).toBeGreaterThan(40);
  });

  it('prefers 2014 edition when payload.edition is 2014 and enables Tasha ability rules', async () => {
    const payload: ImportPayload = {
      name: 'Veteran 2014',
      edition: '2014',
      species: 'Elf',
      background: 'Soldier',
      classes: [{ name: 'Fighter', subclass: 'Champion', level: 4 }],
      baseAbilities: { str: 15, dex: 14, con: 13, int: 10, wis: 12, cha: 8 },
      abilityBonuses: ['str:+2', 'con:+1'],
      spells: [{ name: 'Fireball' }],
    };

    const report = await matchImportPayload(payload, db);
    const byKey = new Map(report.items.map((item) => [item.key, item]));

    expect(byKey.get('class:0')?.selectedId).toBe('fighter_phb');
    expect(byKey.get('spell:0')?.selectedId).toBe('fireball_phb');

    const selectionsByKey: Record<string, string | null> = {};
    for (const item of report.items) {
      selectionsByKey[item.key] = item.selectedId;
    }

    const character = await buildCharacterFromImport(payload, selectionsByKey, db);
    expect(character.edition).toBe('2014');
    expect(character.rulesConfig.useTashaAbilityRules).toBe(true);
    expect(character.choices.selections['tasha:ability']).toEqual(['str:2', 'con:1']);
  });

  it('processes SAMPLE_DICECLOUD_IMPORT_JSON end-to-end into a valid CharacterRecord', async () => {
    const parsed = parseAiImportJson(SAMPLE_DICECLOUD_IMPORT_JSON);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const report = await matchImportPayload(parsed.payload, db);
    expect(report.counts.exact).toBeGreaterThan(0);
    expect(report.counts.ambiguous).toBeGreaterThan(0);
    expect(report.counts.unmatched).toBeGreaterThan(0);

    const selectionsByKey: Record<string, string | null> = {};
    for (const item of report.items) {
      selectionsByKey[item.key] = item.selectedId;
    }

    const character = await buildCharacterFromImport(parsed.payload, selectionsByKey, db);
    expect(() => CharacterRecordSchema.parse(character)).not.toThrow();
    expect(character.custom.spells.some((s) => s.name === 'Chrono Nova')).toBe(true);
    expect(character.custom.items.some((i) => i.name === 'Blade of Infinite Starlight')).toBe(true);
    expect(character.state.currentHp).toBe(44);
  });

  it('prevents bogus substring fuzzy matches like "Gloves of Magical Prodigy" -> "Rod", prefers official WOTC sources, resolves slash-separated backgrounds, and computes rolled HP', async () => {
    await db.items.bulkPut([
      {
        id: 'rod_phb',
        name: 'Rod',
        source: 'PHB',
        edition: '2014',
        type: 'wondrous',
        rarity: 'none',
        weight: 2,
        valueCp: 1000,
        entries: [],
      },
      {
        id: 'cloak-of-billowing_xge',
        name: 'Cloak of Billowing',
        source: 'XGE',
        edition: '2014',
        type: 'wondrous',
        rarity: 'common',
        weight: 1,
        valueCp: 5000,
        entries: [],
      },
      {
        id: 'cloak-of-billowing_wtthc',
        name: 'Cloak of Billowing',
        source: 'WttHC',
        edition: '2014',
        type: 'wondrous',
        rarity: 'common',
        weight: 1,
        valueCp: 5000,
        entries: [],
      },
    ]);

    await db.spells.bulkPut([
      {
        id: 'illusory-dragon_xge',
        name: 'Illusory Dragon',
        source: 'XGE',
        edition: '2014',
        level: 8,
        school: 'illusion',
        castingTime: '1 action',
        range: '120 feet',
        components: { verbal: true, somatic: false },
        duration: 'Concentration, up to 1 minute',
        concentration: true,
        ritual: false,
        classes: ['Wizard'],
        tags: [],
        entries: [],
      },
      {
        id: 'illusory-dragon_au',
        name: 'Illusory Dragon',
        source: 'AU',
        edition: '2014',
        level: 8,
        school: 'illusion',
        castingTime: '1 action',
        range: '120 feet',
        components: { verbal: true, somatic: false },
        duration: 'Concentration, up to 1 minute',
        concentration: true,
        ritual: false,
        classes: ['Wizard'],
        tags: [],
        entries: [],
      },
    ]);

    await db.backgrounds.bulkPut([
      {
        id: 'guild-artisan_phb',
        name: 'Guild Artisan',
        source: 'PHB',
        edition: '2014',
        entries: [],
        skillProficiencies: ['insight', 'persuasion'],
        toolProficiencies: [],
        languages: 1,
        startingEquipment: [],
      },
    ]);

    await db.classes.put({
      id: 'wizard_phb',
      name: 'Wizard',
      source: 'PHB',
      edition: '2014',
      hitDie: 6,
      primaryAbilities: ['int'],
      savingThrows: ['int', 'wis'],
      armorProficiencies: [],
      weaponProficiencies: [],
      toolProficiencies: [],
      skillChoices: {
        count: 2,
        from: ['arcana', 'history', 'insight', 'investigation', 'medicine', 'religion'],
      },
      casterProgression: 'full',
      spellcastingAbility: 'int',
      subclassLevel: 2,
      subclassTitle: 'Arcane Tradition',
      asiLevels: [4, 8, 12, 16, 19],
      featuresByLevel: {},
      startingEquipment: [],
      entries: [],
    });

    const wizardPayload: ImportPayload = {
      name: 'Alden Thorne',
      edition: '2014',
      species: 'Elf',
      background: 'Guild Artisan / Guild Merchant',
      classes: [
        {
          name: 'Wizard',
          level: 17,
          hpPerLevel: [6, 4, 4, 4, 4, 4, 4, 4, 4, 3, 3, 3, 3, 3, 3, 3, 3],
        },
      ],
      baseAbilities: { str: 8, dex: 14, con: 18, int: 18, wis: 12, cha: 10 },
      abilityBonuses: ['int:+2', 'dex:+1'],
      spells: [{ name: 'Illusory Dragon' }],
      inventory: [
        { name: 'Gloves of Magical Prodigy', quantity: 1, equipped: true, type: 'wondrous' },
        { name: 'Cloak of Billowing', quantity: 1, equipped: true, type: 'wondrous' },
        { name: 'Healing', quantity: 1, equipped: false, type: 'potion' },
        { name: 'Sword', quantity: 1, equipped: false, type: 'weapon' },
      ],
    };

    const report = await matchImportPayload(wizardPayload, db);
    const byKey = new Map(report.items.map((item) => [item.key, item]));

    // Slash-separated background resolves exact to Guild Artisan
    expect(byKey.get('background')?.status).toBe('exact');
    expect(byKey.get('background')?.selectedId).toBe('guild-artisan_phb');

    // Official WOTC source (XGE) wins as exact over third-party (AU, WttHC)
    expect(byKey.get('spell:0')?.status).toBe('exact');
    expect(byKey.get('spell:0')?.selectedId).toBe('illusory-dragon_xge');

    expect(byKey.get('item:1')?.status).toBe('exact');
    expect(byKey.get('item:1')?.selectedId).toBe('cloak-of-billowing_xge');

    // "Gloves of Magical Prodigy" must NOT match "Rod" -> unmatched!
    expect(byKey.get('item:0')?.status).toBe('unmatched');
    expect(byKey.get('item:0')?.selectedId).toBeNull();

    // Legitimate partial matches still resolve as ambiguous
    expect(byKey.get('item:2')?.status).toBe('ambiguous');
    expect(byKey.get('item:2')?.candidates.some((c) => c.name === 'Potion of Healing')).toBe(true);

    expect(byKey.get('item:3')?.status).toBe('ambiguous');
    expect(byKey.get('item:3')?.candidates.some((c) => c.name === 'Longsword')).toBe(true);

    const selectionsByKey: Record<string, string | null> = {};
    for (const item of report.items) {
      selectionsByKey[item.key] = item.selectedId;
    }

    const character = await buildCharacterFromImport(wizardPayload, selectionsByKey, db);
    expect(character.rulesConfig.hpMode).toBe('rolled');
    expect(character.rulesConfig.useTashaAbilityRules).toBe(true);
    expect(character.choices.selections['tasha:ability']).toEqual(['int:2', 'dex:1']);
    expect(character.custom.items.some((i) => i.name === 'Gloves of Magical Prodigy')).toBe(true);

    // Rolled HP (62) + CON +4 * 17 (68) = 130, and currentHp defaults to exact maxHp when omitted
    const ctx = await loadCompendiumContext(character, db);
    const sheet = computeCharacterSheet(character, ctx);
    expect(sheet.maxHp.value).toBe(130);
    expect(character.state.currentHp).toBe(130);
  });
});
