import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { createCompendiumDb } from '@/db/compendiumDb';
import type {
  CharacterRecord,
  CompendiumItem,
  CompendiumSpell,
} from '@/db/schemas';
import {
  resolveAliasedItemById,
  resolveAliasedSpellById,
} from '@/engine/compendiumAliases';
import { loadCompendiumContext } from '@/engine/compendiumContext';
import { computeCharacterSheet } from '@/engine/modifierPipeline';
import {
  buildCharacterFromImport,
  matchImportPayload,
} from '@/import/compendiumMatcher';
import { parseDndBeyondJson } from '@/import/ddbParser';

function makeSpell(
  id: string,
  name: string,
  level: number,
  school: CompendiumSpell['school'] = 'enchantment',
  edition: '2014' | '2024' = '2014',
): CompendiumSpell {
  return {
    id,
    name,
    source: edition === '2024' ? 'XPHB' : 'PHB',
    edition,
    entries: [`Rules text for ${name}.`],
    level,
    school,
    castingTime: '1 action',
    range: '30 feet',
    components: { verbal: true, somatic: true },
    duration: '1 minute',
    concentration: false,
    ritual: false,
    classes: ['Bard', 'Wizard'],
    tags: [],
  };
}

function makeItem(
  id: string,
  name: string,
  overrides: Partial<CompendiumItem> = {},
): CompendiumItem {
  return {
    id,
    name,
    source: 'PHB',
    edition: '2014',
    entries: [],
    type: 'gear',
    rarity: 'none',
    weight: 1,
    valueCp: 100,
    ...overrides,
  };
}

const dbsToClose: Array<ReturnType<typeof createCompendiumDb>> = [];

afterEach(async () => {
  while (dbsToClose.length > 0) {
    const db = dbsToClose.pop();
    if (db) {
      await db.delete();
      db.close();
    }
  }
});

describe('Full-Compendium <-> SRD alias resolution & DDB import fidelity', () => {
  it('resolves SRD <-> named-prefix spell and item aliases bidirectionally', () => {
    const fullSpells: CompendiumSpell[] = [
      makeSpell('wizards-hideous-laughter_phb', "Wizard's Hideous Laughter", 1, 'enchantment'),
      makeSpell('archmages-tiny-hut_phb', "Archmage's Tiny Hut", 3, 'evocation'),
      makeSpell('masters-hand_phb', "Master's Hand", 5, 'evocation'),
      makeSpell('masters-sword_phb', "Master's Sword", 7, 'evocation'),
      makeSpell('sages-magic-aura_phb', "Sage's Magic Aura", 2, 'illusion'),
    ];
    const srdSpells: CompendiumSpell[] = [
      makeSpell('hideous-laughter_phb', 'Hideous Laughter', 1, 'enchantment'),
      makeSpell('tiny-hut_phb', 'Tiny Hut', 3, 'evocation'),
      makeSpell('arcane-hand_phb', 'Arcane Hand', 5, 'evocation'),
      makeSpell('arcane-sword_phb', 'Arcane Sword', 7, 'evocation'),
      makeSpell('arcanists-magic-aura_phb', "Arcanist's Magic Aura", 2, 'illusion'),
    ];

    // SRD -> Full Pack
    expect(resolveAliasedSpellById('hideous-laughter_phb', fullSpells)?.id).toBe(
      'wizards-hideous-laughter_phb',
    );
    expect(resolveAliasedSpellById('tiny-hut_phb', fullSpells)?.id).toBe(
      'archmages-tiny-hut_phb',
    );
    expect(resolveAliasedSpellById('arcane-hand_phb', fullSpells)?.id).toBe(
      'masters-hand_phb',
    );
    expect(resolveAliasedSpellById('arcane-sword_phb', fullSpells)?.id).toBe(
      'masters-sword_phb',
    );
    expect(resolveAliasedSpellById('arcanists-magic-aura_phb', fullSpells)?.id).toBe(
      'sages-magic-aura_phb',
    );

    // Full Pack -> SRD
    expect(resolveAliasedSpellById('wizards-hideous-laughter_phb', srdSpells)?.id).toBe(
      'hideous-laughter_phb',
    );
    expect(resolveAliasedSpellById('masters-hand_phb', srdSpells)?.id).toBe(
      'arcane-hand_phb',
    );

    // Items SRD <-> Full Pack
    const fullItems = [makeItem('archmages-handy-haversack_dmg', "Archmage's Handy Haversack", { source: 'DMG' })];
    expect(resolveAliasedItemById('handy-haversack_dmg', fullItems)?.id).toBe(
      'archmages-handy-haversack_dmg',
    );
  });

  it('loads aliased SRD spells transparently inside loadCompendiumContext when full pack is active', async () => {
    const db = createCompendiumDb(`alias_ctx_${Date.now()}`);
    dbsToClose.push(db);
    await db.spells.bulkPut([
      makeSpell('wizards-hideous-laughter_phb', "Wizard's Hideous Laughter", 1, 'enchantment'),
      makeSpell('archmages-tiny-hut_phb', "Archmage's Tiny Hut", 3, 'evocation'),
    ]);

    const char: CharacterRecord = {
      id: 'bard_alias_test',
      name: 'Alias Bard',
      edition: '2014',
      updatedAt: Date.now(),
      revision: 1,
      rulesConfig: {
        allowedSources: ['PHB'],
        hpMode: 'fixed',
        abilityGenMethod: 'manual',
        useTashaAbilityRules: false,
      },
      choices: {
        baseAbilities: { str: 10, dex: 14, con: 14, int: 10, wis: 12, cha: 18 },
        speciesId: null,
        backgroundId: null,
        classes: [{ classId: 'bard_phb', level: 7, hpPerLevel: [8, 5, 5, 5, 5, 5, 5] }],
        selections: {},
        preparedSpellIds: ['hideous-laughter_phb', 'tiny-hut_phb'],
        knownSpellIds: ['hideous-laughter_phb', 'tiny-hut_phb'],
        inventory: [],
      },
      state: {
        currentHp: 50,
        tempHp: 0,
        usedSpellSlots: {},
        hitDiceUsed: {},
        deathSaves: { successes: 0, failures: 0 },
        activeConditions: [],
        activeToggles: [],
        currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
        customOverrides: {},
      },
      custom: { features: [], items: [], spells: [], modifiers: [] },
    };

    const ctx = await loadCompendiumContext(char, db);
    expect(ctx.spells['hideous-laughter_phb']?.name).toBe("Wizard's Hideous Laughter");
    expect(ctx.spells['tiny-hut_phb']?.name).toBe("Archmage's Tiny Hut");
  });

  it('handles DDB canonical item aliases, homebrew isolation, custom attunement, usedSpellSlots, Mithral RAW, and Choice tool suppression', async () => {
    const db = createCompendiumDb(`ddb_fidelity_${Date.now()}`);
    dbsToClose.push(db);
    await db.items.bulkPut([
      makeItem('travelers-clothes_phb', "Traveler's Clothes"),
      makeItem('potion-of-superior-healing_dmg', 'Potion of Superior Healing', {
        source: 'DMG',
        type: 'potion',
        rarity: 'rare',
      }),
      makeItem('half-plate-armor_phb', 'Half Plate Armor', {
        type: 'armor',
        weight: 40,
        armor: { category: 'medium', baseAc: 15, dexCap: 2, stealthDisadvantage: true },
      }),
      makeItem('dread-helm_xge', 'Dread Helm', {
        source: 'XGE',
        type: 'wondrous',
        rarity: 'common',
      }),
      makeItem('sun-blade_dmg', 'Sun Blade', {
        source: 'DMG',
        type: 'weapon',
        rarity: 'rare',
        attunement: true,
        magicBonus: 2,
        weapon: {
          category: 'martial',
          rangeType: 'melee',
          damage: '1d8',
          damageType: 'radiant',
          properties: ['Finesse', 'Versatile'],
        },
      }),
    ]);
    await db.backgrounds.put({
      id: 'guild-artisan_phb',
      name: 'Guild Artisan',
      source: 'PHB',
      edition: '2014',
      entries: [],
      skillProficiencies: ['insight', 'persuasion'],
      toolProficiencies: ["Artisan's Tools (Choice)"],
      startingEquipment: [],
    });

    const ddbJson = JSON.stringify({
      data: {
        name: 'Fidelity Hero',
        stats: [
          { id: 1, value: 10 },
          { id: 2, value: 14 },
          { id: 3, value: 14 },
          { id: 4, value: 18 },
          { id: 5, value: 12 },
          { id: 6, value: 10 },
        ],
        classes: [{ level: 5, isStartingClass: true, definition: { name: 'Wizard', hitDice: 6 } }],
        background: { definition: { name: 'Guild Artisan' } },
        modifiers: {
          background: [
            { type: 'proficiency', subType: 'calligraphers-supplies', friendlySubtypeName: "Calligrapher's Supplies" },
          ],
        },
        spellSlots: [
          { level: 1, used: 0 },
          { level: 3, used: 1 },
        ],
        inventory: [
          {
            quantity: 1,
            equipped: false,
            isAttuned: false,
            definition: { name: "Clothes, Traveler's", filterType: 'Gear', weight: 4, canAttune: false },
          },
          {
            quantity: 2,
            equipped: false,
            isAttuned: false,
            definition: { name: 'Potion of Healing (Superior)', filterType: 'Potion', weight: 0.5, canAttune: false },
          },
          {
            quantity: 1,
            equipped: true,
            isAttuned: false,
            definition: { name: 'Mithral Half Plate', filterType: 'Armor', weight: 40, canAttune: false },
          },
          {
            quantity: 1,
            equipped: true,
            isAttuned: true,
            definition: { name: 'Helm', filterType: 'Other Gear', weight: 0, canAttune: false },
          },
          {
            quantity: 1,
            equipped: true,
            isAttuned: false,
            definition: { name: 'Shattered Sun Blade', filterType: 'Weapon', isHomebrew: true, weight: 2, canAttune: false },
          },
          {
            quantity: 1,
            equipped: true,
            isAttuned: true,
            definition: {
              name: 'Gloves of Magical Prodigy',
              filterType: 'Wondrous item',
              isHomebrew: true,
              canAttune: true,
              weight: 0,
              grantedModifiers: [{ type: 'bonus', subType: 'spell-save-dc', value: 1 }],
            },
          },
        ],
      },
    });

    const parsed = parseDndBeyondJson(ddbJson);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.payload.usedSpellSlots).toEqual({ '3': 1 });

    const report = await matchImportPayload(parsed.payload, db);
    const byQuery = new Map(report.items.map((it) => [it.queryName, it]));

    // Canonical DDB aliases resolve cleanly as exact
    expect(byQuery.get("Clothes, Traveler's")?.selectedId).toBe('travelers-clothes_phb');
    expect(byQuery.get('Potion of Healing (Superior)')?.selectedId).toBe('potion-of-superior-healing_dmg');
    expect(byQuery.get('Mithral Half Plate')?.selectedId).toBe('half-plate-armor_phb');

    // False positives & homebrew items are NOT wrongly bound
    expect(byQuery.get('Helm')?.selectedId).toBeNull();
    expect(byQuery.get('Shattered Sun Blade')?.selectedId).toBeNull();
    expect(byQuery.get('Gloves of Magical Prodigy')?.selectedId).toBeNull();

    const selections = Object.fromEntries(report.items.map((it) => [it.key, it.selectedId]));
    const character = await buildCharacterFromImport(parsed.payload, selections, db);
    expect(character.state.usedSpellSlots).toEqual({ '3': 1 });

    const ctx = await loadCompendiumContext(character, db);
    const sheet = computeCharacterSheet(character, ctx);

    // Mithral Half Plate: AC 15 + 2 DEX = 17, NO Stealth Disadvantage
    expect(sheet.armorClass.value).toBe(17);
    expect(sheet.armorClass.stealthDisadvantage).toBe(false);

    // Attunement counts homebrew Gloves of Magical Prodigy (1) and ignores stale Helm (canAttune: false)
    expect(sheet.attunement.used).toBe(1);

    // Generic "Artisan's Tools (Choice)" placeholder suppressed because Calligrapher's Supplies is present
    expect(sheet.proficiencies.tools).toEqual(["Calligrapher's Supplies"]);
    expect(sheet.toolChecks?.map((t) => t.name)).toEqual(["Calligrapher's Supplies"]);
  });
});
