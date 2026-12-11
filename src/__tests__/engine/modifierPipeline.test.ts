import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { createCompendiumDb } from '@/db/compendiumDb';
import type {
  CharacterRecord,
  CompendiumClass,
  CompendiumFeat,
  CompendiumItem,
  CompendiumSpecies,
} from '@/db/schemas';
import {
  EMPTY_COMPENDIUM_CONTEXT,
  loadCompendiumContext,
  type CompendiumContext,
} from '@/engine/compendiumContext';
import { computeCharacterSheet } from '@/engine/modifierPipeline';
import { createDemoDataset } from '@/etl/demoDataset';
import { makeEntityId } from '@/etl/normalizer';

const DEMO = createDemoDataset();

function findClass(name: string, edition: '2014' | '2024'): CompendiumClass {
  const found = DEMO.classes.find((c) => c.name === name && c.edition === edition);
  if (!found) throw new Error(`Missing demo class ${name} (${edition})`);
  return found;
}

function findSubclass(name: string, edition: '2014' | '2024') {
  const found = DEMO.subclasses.find((s) => s.name === name && s.edition === edition);
  if (!found) throw new Error(`Missing demo subclass ${name} (${edition})`);
  return found;
}

function findSpecies(name: string, edition: '2014' | '2024'): CompendiumSpecies {
  const found = DEMO.species.find((s) => s.name === name && s.edition === edition);
  if (!found) throw new Error(`Missing demo species ${name} (${edition})`);
  return found;
}

function findBackground(name: string, edition: '2014' | '2024') {
  const found = DEMO.backgrounds.find((b) => b.name === name && b.edition === edition);
  if (!found) throw new Error(`Missing demo background ${name} (${edition})`);
  return found;
}

function findFeat(name: string, edition: '2014' | '2024'): CompendiumFeat {
  const found = DEMO.feats.find((f) => f.name === name && f.edition === edition);
  if (!found) throw new Error(`Missing demo feat ${name} (${edition})`);
  return found;
}

function findItem(name: string, edition: '2014' | '2024'): CompendiumItem {
  const found = DEMO.items.find((i) => i.name === name && i.edition === edition);
  if (!found) throw new Error(`Missing demo item ${name} (${edition})`);
  return found;
}

function makeBaseCharacter(overrides: Partial<CharacterRecord> = {}): CharacterRecord {
  return {
    id: 'char_1',
    name: 'Test Hero',
    edition: '2024',
    updatedAt: 1000,
    revision: 1,
    rulesConfig: {
      allowedSources: ['PHB', 'XPHB'],
      hpMode: 'fixed',
      abilityGenMethod: 'standardArray',
      useTashaAbilityRules: false,
    },
    choices: {
      baseAbilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
      speciesId: null,
      backgroundId: null,
      classes: [],
      selections: {},
      preparedSpellIds: [],
      inventory: [],
    },
    state: {
      currentHp: 10,
      tempHp: 0,
      usedSpellSlots: {},
      hitDiceUsed: {},
      deathSaves: { successes: 0, failures: 0 },
      activeConditions: [],
      activeToggles: [],
      currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
      customOverrides: {},
    },
    custom: {
      features: [],
      items: [],
      spells: [],
      modifiers: [],
    },
    ...overrides,
  };
}

function buildContext(partial: Partial<CompendiumContext>): CompendiumContext {
  return {
    ...EMPTY_COMPENDIUM_CONTEXT,
    ...partial,
  };
}

describe('computeCharacterSheet', () => {
  describe('Ability Scores (2014 vs 2024 vs Tasha, Modifiers, Overrides)', () => {
    it('applies 2014 fixed racial ability bonuses when Tasha rules are disabled', () => {
      const elf2014 = findSpecies('Elf', '2014');
      const char = makeBaseCharacter({
        edition: '2014',
        choices: {
          ...makeBaseCharacter().choices,
          speciesId: elf2014.id,
        },
      });
      const sheet = computeCharacterSheet(char, buildContext({ species: elf2014 }));
      expect(sheet.abilities.dex.score).toBe(16); // 14 + 2
      expect(sheet.abilities.dex.modifier).toBe(3);
      expect(sheet.abilities.str.score).toBe(15);
    });

    it('uses tasha:ability instead of racial fixed bonuses when useTashaAbilityRules is true in 2014', () => {
      const elf2014 = findSpecies('Elf', '2014');
      const char = makeBaseCharacter({
        edition: '2014',
        rulesConfig: {
          allowedSources: ['PHB'],
          hpMode: 'fixed',
          abilityGenMethod: 'standardArray',
          useTashaAbilityRules: true,
        },
        choices: {
          ...makeBaseCharacter().choices,
          speciesId: elf2014.id,
          selections: {
            'tasha:ability': ['str:+2', 'con:+1'],
          },
        },
      });
      const sheet = computeCharacterSheet(char, buildContext({ species: elf2014 }));
      expect(sheet.abilities.str.score).toBe(17); // 15 + 2
      expect(sheet.abilities.con.score).toBe(14); // 13 + 1
      expect(sheet.abilities.dex.score).toBe(14); // Elf +2 DEX ignored
    });

    it('applies 2024 background:ability bonuses and ignores species abilityBonuses', () => {
      const dwarf2024 = findSpecies('Dwarf', '2024');
      const soldier2024 = findBackground('Soldier', '2024');
      const char = makeBaseCharacter({
        edition: '2024',
        choices: {
          ...makeBaseCharacter().choices,
          speciesId: dwarf2024.id,
          backgroundId: soldier2024.id,
          selections: {
            'background:ability': ['str:+2', 'con:+1'],
          },
        },
      });
      const sheet = computeCharacterSheet(
        char,
        buildContext({ species: dwarf2024, background: soldier2024 }),
      );
      expect(sheet.abilities.str.score).toBe(17);
      expect(sheet.abilities.con.score).toBe(14);
    });

    it('applies ASI, feat_ability, StatModifier min/set/add, and customOverrides', () => {
      const fighter = findClass('Fighter', '2024');
      const resilient = findFeat('Resilient', '2024');
      const char = makeBaseCharacter({
        edition: '2024',
        choices: {
          ...makeBaseCharacter().choices,
          classes: [{ classId: fighter.id, level: 6, hpPerLevel: [] }],
          selections: {
            [`asi:${fighter.id}:4`]: ['str:+2'],
            [`asi:${fighter.id}:6`]: [`feat:${resilient.id}`],
            [`feat_ability:${resilient.id}`]: ['con:+1'],
          },
        },
        custom: {
          features: [],
          items: [],
          spells: [],
          modifiers: [
            {
              id: 'belt_giant',
              target: 'ability.str',
              operation: 'min',
              value: 21,
              sourceLabel: 'Belt of Hill Giant Strength',
            },
          ],
        },
        state: {
          ...makeBaseCharacter().state,
          customOverrides: { 'ability.cha': 18 },
        },
      });

      const sheet = computeCharacterSheet(
        char,
        buildContext({
          classes: { [fighter.id]: fighter },
          feats: { [resilient.id]: resilient },
        }),
      );
      expect(sheet.totalLevel).toBe(6);
      expect(sheet.proficiencyBonus).toBe(3);
      expect(sheet.abilities.str.score).toBe(21); // 15 + 2 = 17 -> min 21
      expect(sheet.abilities.str.modifier).toBe(5);
      expect(sheet.abilities.con.score).toBe(14); // 13 + 1
      expect(sheet.abilities.cha.score).toBe(18); // customOverride
      expect(sheet.abilities.cha.modifier).toBe(4);
    });
  });

  describe('Max HP & Hit Dice', () => {
    it('computes fixed HP, Tough feat, Dwarven Toughness, and multiclass Hit Dice pools', () => {
      const fighter = findClass('Fighter', '2024');
      const wizard = findClass('Wizard', '2024');
      const dwarf = findSpecies('Dwarf', '2024');
      const tough = findFeat('Tough', '2024');

      const char = makeBaseCharacter({
        edition: '2024',
        choices: {
          ...makeBaseCharacter().choices,
          baseAbilities: { str: 15, dex: 12, con: 14, int: 14, wis: 10, cha: 8 },
          speciesId: dwarf.id,
          classes: [
            { classId: fighter.id, level: 3, hpPerLevel: [] },
            { classId: wizard.id, level: 2, hpPerLevel: [] },
          ],
          selections: {
            'species:originFeat': [tough.id],
          },
        },
        state: {
          ...makeBaseCharacter().state,
          hitDiceUsed: { d10: 1, d6: 0 },
        },
      });

      const sheet = computeCharacterSheet(
        char,
        buildContext({
          classes: { [fighter.id]: fighter, [wizard.id]: wizard },
          species: dwarf,
          feats: { [tough.id]: tough },
        }),
      );

      // Fighter L1: 10 + 2 = 12; L2, L3: 2 * (6 + 2) = 16 -> 28
      // Wizard L1, L2 (multiclass): 2 * (4 + 2) = 12
      // Tough: +2 * 5 = 10; Dwarven Toughness: +1 * 5 = 5
      // Total = 28 + 12 + 10 + 5 = 55
      expect(sheet.maxHp.value).toBe(55);
      expect(sheet.hitDice).toEqual([
        { die: 6, total: 2, used: 0, remaining: 2 },
        { die: 10, total: 3, used: 1, remaining: 2 },
      ]);
    });

    it('computes rolled HP with minimum 1 HP per level and respects customOverrides["maxHp"]', () => {
      const wizard = findClass('Wizard', '2014');
      const char = makeBaseCharacter({
        edition: '2014',
        rulesConfig: {
          allowedSources: ['PHB'],
          hpMode: 'rolled',
          abilityGenMethod: 'rolled',
          useTashaAbilityRules: false,
        },
        choices: {
          ...makeBaseCharacter().choices,
          baseAbilities: { str: 10, dex: 10, con: 4, int: 16, wis: 10, cha: 10 }, // CON -3
          classes: [{ classId: wizard.id, level: 3, hpPerLevel: [6, 1, 2] }],
        },
      });

      const sheet = computeCharacterSheet(char, buildContext({ classes: { [wizard.id]: wizard } }));
      // L1: max(1, 6 - 3) = 3; L2: max(1, 1 - 3) = 1; L3: max(1, 2 - 3) = 1 => 5
      expect(sheet.maxHp.value).toBe(5);

      const overridden = {
        ...char,
        state: { ...char.state, customOverrides: { maxHp: 42 } },
      };
      expect(
        computeCharacterSheet(overridden, buildContext({ classes: { [wizard.id]: wizard } }))
          .maxHp.value,
      ).toBe(42);
    });
  });

  describe('Armor Class & Toggles', () => {
    it('calculates unarmored, Mage Armor, Shield spell, and Haste toggles', () => {
      const char = makeBaseCharacter({
        choices: {
          ...makeBaseCharacter().choices,
          baseAbilities: { str: 10, dex: 16, con: 12, int: 16, wis: 10, cha: 10 },
        },
      });
      expect(computeCharacterSheet(char, EMPTY_COMPENDIUM_CONTEXT).armorClass.value).toBe(13);

      const withMageArmor = {
        ...char,
        state: { ...char.state, activeToggles: ['mage_armor', 'shield_spell', 'haste'] },
      };
      // 13 + 3 (DEX) + 5 (Shield) + 2 (Haste) = 23
      expect(
        computeCharacterSheet(withMageArmor, EMPTY_COMPENDIUM_CONTEXT).armorClass.value,
      ).toBe(23);
    });

    it('calculates medium/heavy armor, shield, Fighting Style Defense, Cloak of Protection, and stealthDisadvantage', () => {
      const fighter = findClass('Fighter', '2024');
      const scaleMail = findItem('Scale Mail', '2024');
      const plateArmor = findItem('Plate Armor', '2024');
      const shield = findItem('Shield', '2024');
      const cloak = findItem('Cloak of Protection', '2024');

      const char = makeBaseCharacter({
        choices: {
          ...makeBaseCharacter().choices,
          baseAbilities: { str: 16, dex: 18, con: 14, int: 10, wis: 10, cha: 10 }, // DEX +4
          classes: [{ classId: fighter.id, level: 1, hpPerLevel: [] }],
          selections: {
            [`${fighter.id}_fighting_style`]: ['Defense'],
          },
          inventory: [
            { id: 'inv_1', itemId: scaleMail.id, name: scaleMail.name, quantity: 1, equipped: true },
            { id: 'inv_2', itemId: shield.id, name: shield.name, quantity: 1, equipped: true },
            { id: 'inv_3', itemId: cloak.id, name: cloak.name, quantity: 1, equipped: true, attuned: true },
          ],
        },
      });

      const ctx = buildContext({
        classes: { [fighter.id]: fighter },
        items: {
          [scaleMail.id]: scaleMail,
          [plateArmor.id]: plateArmor,
          [shield.id]: shield,
          [cloak.id]: cloak,
        },
      });

      const sheetMedium = computeCharacterSheet(char, ctx);
      // Scale Mail (14) + min(4, 2) = 16 + Shield (2) + Defense (1) + Cloak (1) = 20
      expect(sheetMedium.armorClass.value).toBe(20);
      expect(sheetMedium.armorClass.stealthDisadvantage).toBe(true);
      expect(sheetMedium.skills.stealth.disadvantage).toBe(true);

      // Plate Armor ignores DEX (even negative DEX)
      const plateChar = makeBaseCharacter({
        choices: {
          ...char.choices,
          baseAbilities: { str: 16, dex: 6, con: 14, int: 10, wis: 10, cha: 10 }, // DEX -2
          inventory: [
            { id: 'inv_1', itemId: plateArmor.id, name: plateArmor.name, quantity: 1, equipped: true },
          ],
        },
      });
      const sheetHeavy = computeCharacterSheet(plateChar, ctx);
      // 18 + Defense (1) = 19 (negative DEX ignored)
      expect(sheetHeavy.armorClass.value).toBe(19);

      // Unattuned magic item (attuned: undefined) must NOT apply AC or save bonuses
      const unattunedCloakChar = makeBaseCharacter({
        choices: {
          ...char.choices,
          baseAbilities: { str: 16, dex: 14, con: 14, int: 10, wis: 10, cha: 10 },
          classes: [{ classId: fighter.id, level: 1, hpPerLevel: [] }],
          selections: {},
          inventory: [
            { id: 'inv_cloak_unattuned', itemId: cloak.id, name: cloak.name, quantity: 1, equipped: true },
          ],
        },
      });
      const unattunedSheet = computeCharacterSheet(unattunedCloakChar, ctx);
      expect(unattunedSheet.armorClass.value).toBe(12); // 10 + DEX +2 only (no +1 from unattuned cloak)
      expect(unattunedSheet.saves.dex.bonus).toBe(2); // DEX +2 only (no +1 from unattuned cloak)
    });
  });

  describe('Saving Throws, Skills & Initiative', () => {
    it('grants saving throw proficiency ONLY from primary class on multiclass + Resilient', () => {
      const fighter = findClass('Fighter', '2014');
      const wizard = findClass('Wizard', '2014');
      const resilient = findFeat('Resilient', '2014');
      const cloak = findItem('Cloak of Protection', '2014');

      const char = makeBaseCharacter({
        edition: '2014',
        choices: {
          ...makeBaseCharacter().choices,
          baseAbilities: { str: 16, dex: 12, con: 14, int: 14, wis: 12, cha: 8 },
          classes: [
            { classId: fighter.id, level: 4, hpPerLevel: [] },
            { classId: wizard.id, level: 1, hpPerLevel: [] }, // level 5 total -> PB +3
          ],
          selections: {
            [`asi:${fighter.id}:4`]: [`feat:${resilient.id}`],
            [`feat_ability:${resilient.id}`]: ['wis:+1'],
          },
          inventory: [
            { id: 'inv_c', itemId: cloak.id, name: cloak.name, quantity: 1, equipped: true, attuned: true },
          ],
        },
        state: {
          ...makeBaseCharacter().state,
          activeToggles: ['bless', 'rage'],
        },
      });

      const sheet = computeCharacterSheet(
        char,
        buildContext({
          classes: { [fighter.id]: fighter, [wizard.id]: wizard },
          feats: { [resilient.id]: resilient },
          items: { [cloak.id]: cloak },
        }),
      );

      expect(sheet.saves.str.proficient).toBe(true);
      expect(sheet.saves.con.proficient).toBe(true);
      expect(sheet.saves.int.proficient).toBe(false); // Wizard multiclass does NOT grant INT save
      expect(sheet.saves.wis.proficient).toBe(true); // Resilient WIS
      expect(sheet.saves.str.bonus).toBe(3 + 3 + 1); // STR +3, PB +3, Cloak +1
      expect(sheet.saves.str.advantage).toBe(false); // Strict RAW blocks Rage on non-Barbarian
      expect(sheet.saves.str.notes).toContain('+1d4 (Bless)');
      expect(sheet.saves.wis.bonus).toBe(1 + 3 + 1); // WIS 13 (+1), PB +3, Cloak +1

      // In Homebrew mode (or on a Barbarian), Rage grants STR save advantage
      const sheetHomebrew = computeCharacterSheet(
        {
          ...char,
          rulesConfig: { ...char.rulesConfig, rulesMode: 'homebrew' },
        },
        buildContext({
          classes: { [fighter.id]: fighter, [wizard.id]: wizard },
          feats: { [resilient.id]: resilient },
          items: { [cloak.id]: cloak },
        }),
      );
      expect(sheetHomebrew.saves.str.advantage).toBe(true);
    });

    it('calculates skills, expertise, half-proficiency, and passives', () => {
      const rogue = findClass('Rogue', '2024');
      const criminal = findBackground('Criminal', '2024');
      const char = makeBaseCharacter({
        edition: '2024',
        choices: {
          ...makeBaseCharacter().choices,
          baseAbilities: { str: 10, dex: 16, con: 12, int: 14, wis: 14, cha: 10 },
          backgroundId: criminal.id,
          classes: [{ classId: rogue.id, level: 5, hpPerLevel: [] }], // PB +3
          selections: {
            [`class:skills:${rogue.id}`]: ['perception', 'investigation', 'acrobatics', 'deception'],
            [`${rogue.id}_expertise_1`]: ['stealth', 'perception'],
          },
        },
      });

      const sheet = computeCharacterSheet(
        char,
        buildContext({
          classes: { [rogue.id]: rogue },
          background: criminal,
        }),
      );

      expect(sheet.skills.stealth.proficiencyLevel).toBe('expertise');
      expect(sheet.skills.stealth.bonus).toBe(3 + 6); // DEX +3 + 2*PB
      expect(sheet.skills.perception.proficiencyLevel).toBe('expertise');
      expect(sheet.skills.perception.bonus).toBe(2 + 6); // WIS +2 + 6
      expect(sheet.passivePerception).toBe(18);
      expect(sheet.passiveInvestigation).toBe(10 + 2 + 3); // 15
      expect(sheet.skills.sleightOfHand.proficiencyLevel).toBe('proficient'); // from Criminal
    });

    it('calculates Alert feat initiative: +5 in 2014 vs +PB in 2024', () => {
      const fighter2014 = findClass('Fighter', '2014');
      const fighter2024 = findClass('Fighter', '2024');
      const alert2014 = findFeat('Alert', '2014');
      const alert2024 = findFeat('Alert', '2024');

      const char2014 = makeBaseCharacter({
        edition: '2014',
        choices: {
          ...makeBaseCharacter().choices,
          baseAbilities: { str: 14, dex: 14, con: 12, int: 10, wis: 10, cha: 10 }, // DEX +2
          classes: [{ classId: fighter2014.id, level: 5, hpPerLevel: [] }], // PB +3
          selections: { [`asi:${fighter2014.id}:4`]: [`feat:${alert2014.id}`] },
        },
      });
      const sheet2014 = computeCharacterSheet(
        char2014,
        buildContext({
          classes: { [fighter2014.id]: fighter2014 },
          feats: { [alert2014.id]: alert2014 },
        }),
      );
      expect(sheet2014.initiative.bonus).toBe(2 + 5); // +7

      const char2024 = makeBaseCharacter({
        edition: '2024',
        choices: {
          ...makeBaseCharacter().choices,
          baseAbilities: { str: 14, dex: 14, con: 12, int: 10, wis: 10, cha: 10 }, // DEX +2
          classes: [{ classId: fighter2024.id, level: 5, hpPerLevel: [] }], // PB +3
          selections: { [`asi:${fighter2024.id}:4`]: [`feat:${alert2024.id}`] },
        },
      });
      const sheet2024 = computeCharacterSheet(
        char2024,
        buildContext({
          classes: { [fighter2024.id]: fighter2024 },
          feats: { [alert2024.id]: alert2024 },
        }),
      );
      expect(sheet2024.initiative.bonus).toBe(2 + 3); // +5 (+PB)
    });
  });

  describe('Speed & Exhaustion (2014 vs 2024)', () => {
    it('handles 2014 vs 2024 Exhaustion and immobilizing conditions', () => {
      const elf2014 = findSpecies('Elf', '2014');
      const elf2024 = findSpecies('Elf', '2024');
      const fighter2014 = findClass('Fighter', '2014');
      const fighter2024 = findClass('Fighter', '2024');

      // 2014 Exhaustion level 2 -> half speed, exhaustionPenalty = 0
      const char2014L2 = makeBaseCharacter({
        edition: '2014',
        choices: {
          ...makeBaseCharacter().choices,
          speciesId: elf2014.id,
          classes: [{ classId: fighter2014.id, level: 1, hpPerLevel: [] }],
        },
        state: {
          ...makeBaseCharacter().state,
          activeConditions: ['exhaustion:2'],
        },
      });
      const sheet2014L2 = computeCharacterSheet(
        char2014L2,
        buildContext({ species: elf2014, classes: { [fighter2014.id]: fighter2014 } }),
      );
      expect(sheet2014L2.speed.walk).toBe(15);
      expect(sheet2014L2.exhaustionPenalty).toBe(0);
      expect(sheet2014L2.skills.athletics.disadvantage).toBe(true);

      // 2014 Exhaustion level 5 -> speed 0
      const char2014L5 = {
        ...char2014L2,
        state: { ...char2014L2.state, activeConditions: ['exhaustion:5'] },
      };
      expect(
        computeCharacterSheet(
          char2014L5,
          buildContext({ species: elf2014, classes: { [fighter2014.id]: fighter2014 } }),
        ).speed.walk,
      ).toBe(0);

      // 2024 Exhaustion level 2 -> -10 ft speed, exhaustionPenalty = -4 applied to saves/skills/init/attacks
      const char2024L2 = makeBaseCharacter({
        edition: '2024',
        choices: {
          ...makeBaseCharacter().choices,
          baseAbilities: { str: 16, dex: 14, con: 12, int: 10, wis: 10, cha: 10 },
          speciesId: elf2024.id,
          classes: [{ classId: fighter2024.id, level: 1, hpPerLevel: [] }],
        },
        state: {
          ...makeBaseCharacter().state,
          activeConditions: ['exhaustion:2'],
        },
      });
      const sheet2024L2 = computeCharacterSheet(
        char2024L2,
        buildContext({ species: elf2024, classes: { [fighter2024.id]: fighter2024 } }),
      );
      expect(sheet2024L2.speed.walk).toBe(20); // 30 - 10
      expect(sheet2024L2.exhaustionPenalty).toBe(-4);
      expect(sheet2024L2.saves.str.bonus).toBe(3 + 2 - 4); // STR+3, PB+2, Exh-4 = +1
      expect(sheet2024L2.skills.athletics.bonus).toBe(3 - 4); // -1
      expect(sheet2024L2.initiative.bonus).toBe(2 - 4); // -2
      expect(sheet2024L2.attacks[0]?.attackBonus).toBe(3 + 2 - 4); // Unarmed Strike

      // Grappled sets speed to 0
      const grappled = {
        ...char2024L2,
        state: { ...char2024L2.state, activeConditions: ['grappled'] },
      };
      expect(
        computeCharacterSheet(
          grappled,
          buildContext({ species: elf2024, classes: { [fighter2024.id]: fighter2024 } }),
        ).speed.walk,
      ).toBe(0);
    });
  });

  describe('Multiclass Spell Slots & Pact Magic (2014 vs 2024)', () => {
    const paladin2014: CompendiumClass = {
      ...findClass('Fighter', '2014'),
      id: 'paladin_phb',
      name: 'Paladin',
      casterProgression: 'half',
      spellcastingAbility: 'cha',
    };
    const paladin2024: CompendiumClass = {
      ...findClass('Fighter', '2024'),
      id: 'paladin_xphb',
      name: 'Paladin',
      casterProgression: 'half',
      spellcastingAbility: 'cha',
    };
    const warlock2024: CompendiumClass = {
      ...findClass('Wizard', '2024'),
      id: 'warlock_xphb',
      name: 'Warlock',
      casterProgression: 'pact',
      spellcastingAbility: 'cha',
    };

    it('handles single half-caster L1 difference (2014 = 0 slots, 2024 = 2 slots)', () => {
      const char2014 = makeBaseCharacter({
        edition: '2014',
        choices: {
          ...makeBaseCharacter().choices,
          classes: [{ classId: paladin2014.id, level: 1, hpPerLevel: [] }],
        },
      });
      const sheet2014 = computeCharacterSheet(
        char2014,
        buildContext({ classes: { [paladin2014.id]: paladin2014 } }),
      );
      expect(sheet2014.spellcasting.casterLevel).toBe(0);
      expect(sheet2014.spellcasting.slots).toEqual([]);

      const char2024 = makeBaseCharacter({
        edition: '2024',
        choices: {
          ...makeBaseCharacter().choices,
          classes: [{ classId: paladin2024.id, level: 1, hpPerLevel: [] }],
        },
      });
      const sheet2024 = computeCharacterSheet(
        char2024,
        buildContext({ classes: { [paladin2024.id]: paladin2024 } }),
      );
      expect(sheet2024.spellcasting.casterLevel).toBe(1);
      expect(sheet2024.spellcasting.slots[0]?.max).toBe(2);
    });

    it('computes multiclass caster level (2014 floor vs 2024 ceil for half-casters) and separate Pact Magic', () => {
      const cleric2014 = findClass('Cleric', '2014');
      const cleric2024 = findClass('Cleric', '2024');
      const wizard2024 = findClass('Wizard', '2024');

      // 2014: Cleric 3 + Paladin 3 => 3 + floor(3/2) = 4
      const mc2014 = makeBaseCharacter({
        edition: '2014',
        choices: {
          ...makeBaseCharacter().choices,
          baseAbilities: { str: 14, dex: 10, con: 12, int: 10, wis: 16, cha: 14 },
          classes: [
            { classId: cleric2014.id, level: 3, hpPerLevel: [] },
            { classId: paladin2014.id, level: 3, hpPerLevel: [] },
          ],
        },
      });
      const s2014 = computeCharacterSheet(
        mc2014,
        buildContext({
          classes: { [cleric2014.id]: cleric2014, [paladin2014.id]: paladin2014 },
        }),
      );
      expect(s2014.spellcasting.casterLevel).toBe(4);
      expect(s2014.spellcasting.slots.map((s) => s.max)).toEqual([4, 3]);

      // 2024: Cleric 3 + Paladin 3 => 3 + ceil(3/2) = 5 (unlocks 3rd-level slots!)
      const mc2024 = makeBaseCharacter({
        edition: '2024',
        choices: {
          ...makeBaseCharacter().choices,
          baseAbilities: { str: 14, dex: 10, con: 12, int: 10, wis: 16, cha: 14 },
          classes: [
            { classId: cleric2024.id, level: 3, hpPerLevel: [] },
            { classId: paladin2024.id, level: 3, hpPerLevel: [] },
          ],
        },
      });
      const s2024 = computeCharacterSheet(
        mc2024,
        buildContext({
          classes: { [cleric2024.id]: cleric2024, [paladin2024.id]: paladin2024 },
        }),
      );
      expect(s2024.spellcasting.casterLevel).toBe(5);
      expect(s2024.spellcasting.slots.map((s) => s.max)).toEqual([4, 3, 2]);

      // Wizard 3 / Warlock 3: Pact Magic stays separate!
      const lockWiz = makeBaseCharacter({
        edition: '2024',
        choices: {
          ...makeBaseCharacter().choices,
          baseAbilities: { str: 8, dex: 14, con: 12, int: 16, wis: 10, cha: 14 },
          classes: [
            { classId: wizard2024.id, level: 3, hpPerLevel: [] },
            { classId: warlock2024.id, level: 3, hpPerLevel: [] },
          ],
        },
        state: {
          ...makeBaseCharacter().state,
          usedSpellSlots: { '1': 1, pact: 1 },
        },
      });
      const sLockWiz = computeCharacterSheet(
        lockWiz,
        buildContext({
          classes: { [wizard2024.id]: wizard2024, [warlock2024.id]: warlock2024 },
        }),
      );
      expect(sLockWiz.spellcasting.casterLevel).toBe(3);
      expect(sLockWiz.spellcasting.slots[0]).toEqual({ level: 1, max: 4, used: 1, remaining: 3 });
      expect(sLockWiz.spellcasting.pactSlots).toEqual({
        count: 2,
        slotLevel: 2,
        used: 1,
        remaining: 1,
      });
      // Total level 6 -> PB +3
      expect(sLockWiz.spellcasting.classes).toEqual([
        {
          classId: wizard2024.id,
          className: 'Wizard',
          ability: 'int',
          spellSaveDc: 8 + 3 + 3,
          spellAttackBonus: 3 + 3,
        },
        {
          classId: warlock2024.id,
          className: 'Warlock',
          ability: 'cha',
          spellSaveDc: 8 + 3 + 2,
          spellAttackBonus: 3 + 2,
        },
      ]);
      expect(sLockWiz.spellcasting.primarySaveDc).toBe(14);
    });
  });

  describe('Computed Attacks & Encumbrance', () => {
    it('computes Finesse, Ranged, Versatile + two_handed toggle, Dueling +2, magicBonus, and 2024 Weapon Mastery', () => {
      const fighter2024 = findClass('Fighter', '2024');
      const longswordPlus1 = findItem('+1 Longsword', '2024');
      const rapier = findItem('Rapier', '2024');
      const longbow = findItem('Longbow', '2024');

      const char = makeBaseCharacter({
        edition: '2024',
        choices: {
          ...makeBaseCharacter().choices,
          baseAbilities: { str: 14, dex: 18, con: 14, int: 10, wis: 10, cha: 10 }, // STR +2, DEX +4
          classes: [{ classId: fighter2024.id, level: 1, hpPerLevel: [] }], // PB +2
          selections: {
            [`${fighter2024.id}_fighting_style`]: ['Dueling'],
            [`${fighter2024.id}_weapon_mastery_1`]: ['Longsword', 'Rapier'],
          },
          inventory: [
            { id: 'w1', itemId: longswordPlus1.id, name: '+1 Longsword', quantity: 1, equipped: true },
            { id: 'w2', itemId: rapier.id, name: 'Rapier', quantity: 1, equipped: true },
            { id: 'w3', itemId: longbow.id, name: 'Longbow', quantity: 1, equipped: true },
          ],
        },
      });

      const ctx = buildContext({
        classes: { [fighter2024.id]: fighter2024 },
        items: {
          [longswordPlus1.id]: longswordPlus1,
          [rapier.id]: rapier,
          [longbow.id]: longbow,
        },
      });

      const sheetMulti = computeCharacterSheet(char, ctx);
      const swordMulti = sheetMulti.attacks.find((a) => a.name === '+1 Longsword');
      const rapierMulti = sheetMulti.attacks.find((a) => a.name === 'Rapier');
      const bowAtk = sheetMulti.attacks.find((a) => a.name === 'Longbow');
      const unarmed = sheetMulti.attacks.find((a) => a.id === 'unarmed_strike');

      // With multiple weapons equipped simultaneously, Dueling (+2) does NOT apply in Strict RAW
      expect(swordMulti).toMatchObject({
        ability: 'str',
        proficient: true,
        attackBonus: 2 + 2 + 1, // STR +2, PB +2, +1 magic
        damageFormula: '1d8 + 3', // STR +2, +1 magic (no Dueling with other weapons equipped)
        mastery: 'Sap',
      });
      expect(rapierMulti).toMatchObject({
        ability: 'dex', // Finesse picks DEX +4 over STR +2
        attackBonus: 4 + 2,
        damageFormula: '1d8 + 4', // DEX +4 (no Dueling with other weapons equipped)
        mastery: 'Vex',
      });
      expect(bowAtk).toMatchObject({
        ability: 'dex',
        isRanged: true,
        attackBonus: 4 + 2,
        damageFormula: '1d8 + 4', // Two-Handed ranged: no Dueling
        mastery: undefined, // Not in weapon_mastery_1 selection!
      });
      expect(unarmed).toBeDefined();

      // With only +1 Longsword equipped one-handed, Dueling (+2) applies cleanly
      const charSoloSword: CharacterRecord = {
        ...char,
        choices: {
          ...char.choices,
          inventory: [
            { id: 'w1', itemId: longswordPlus1.id, name: '+1 Longsword', quantity: 1, equipped: true },
          ],
        },
      };
      const sheet1H = computeCharacterSheet(charSoloSword, ctx);
      expect(sheet1H.attacks.find((a) => a.name === '+1 Longsword')).toMatchObject({
        ability: 'str',
        proficient: true,
        attackBonus: 2 + 2 + 1,
        damageFormula: '1d8 + 5', // STR +2, +1 magic, +2 Dueling
        mastery: 'Sap',
      });

      // Now activate two_handed toggle: Longsword switches to 1d10 and loses Dueling +2
      const char2H = {
        ...charSoloSword,
        state: { ...charSoloSword.state, activeToggles: ['two_handed'] },
      };
      const sheet2H = computeCharacterSheet(char2H, ctx);
      const sword2H = sheet2H.attacks.find((a) => a.name === '+1 Longsword');
      expect(sword2H?.damageFormula).toBe('1d10 + 3'); // STR +2 + magic +1

      // Encumbrance: 3 + 2 + 2 = 7 lb, carryCapacity = 14 * 15 = 210
      expect(sheetMulti.encumbrance.totalWeight).toBe(7);
      expect(sheetMulti.encumbrance.carryCapacity).toBe(210);
      expect(sheetMulti.attunement).toEqual({ used: 0, max: 3 });
    });

    it('scales maximum attunement slots for Artificers at levels 10 (4), 14 (5), and 18 (6)', () => {
      const makeArtificer = (level: number) =>
        makeBaseCharacter({
          edition: '2014',
          choices: {
            ...makeBaseCharacter().choices,
            classes: [{ classId: 'artificer_tce', level, hpPerLevel: [] }],
            inventory: [
              { id: 'a1', itemId: null, name: 'Item 1', quantity: 1, equipped: true, attuned: true },
              { id: 'a2', itemId: null, name: 'Item 2', quantity: 1, equipped: true, attuned: true },
              { id: 'a3', itemId: null, name: 'Item 3', quantity: 1, equipped: true, attuned: true },
              { id: 'a4', itemId: null, name: 'Item 4', quantity: 1, equipped: true, attuned: true },
              { id: 'a5', itemId: null, name: 'Item 5', quantity: 1, equipped: true, attuned: true },
            ],
          },
        });

      const emptyCtx = buildContext({});
      expect(computeCharacterSheet(makeArtificer(9), emptyCtx).attunement).toEqual({
        used: 5,
        max: 3,
      });
      expect(computeCharacterSheet(makeArtificer(10), emptyCtx).attunement).toEqual({
        used: 5,
        max: 4,
      });
      expect(computeCharacterSheet(makeArtificer(14), emptyCtx).attunement).toEqual({
        used: 5,
        max: 5,
      });
      expect(computeCharacterSheet(makeArtificer(18), emptyCtx).attunement).toEqual({
        used: 5,
        max: 6,
      });
    });
  });

  describe('loadCompendiumContext integration', () => {
    it('loads classes, subclasses, species, background, feats, items, and spells from CompendiumDB', async () => {
      const db = createCompendiumDb(`test_ctx_${Date.now()}`);
      await db.classes.bulkPut(DEMO.classes);
      await db.subclasses.bulkPut(DEMO.subclasses);
      await db.species.bulkPut(DEMO.species);
      await db.backgrounds.bulkPut(DEMO.backgrounds);
      await db.feats.bulkPut(DEMO.feats);
      await db.items.bulkPut(DEMO.items);
      await db.spells.bulkPut(DEMO.spells);

      const fighter2024 = findClass('Fighter', '2024');
      const champion2024 = findSubclass('Champion', '2024');
      const human2024 = findSpecies('Human', '2024');
      const soldier2024 = findBackground('Soldier', '2024'); // originFeat: Savage Attacker
      const alert2024 = findFeat('Alert', '2024');
      const tough2024 = findFeat('Tough', '2024');
      const longsword2024 = findItem('Longsword', '2024');

      const char = makeBaseCharacter({
        edition: '2024',
        choices: {
          ...makeBaseCharacter().choices,
          speciesId: human2024.id,
          backgroundId: soldier2024.id,
          classes: [{ classId: fighter2024.id, subclassId: champion2024.id, level: 4, hpPerLevel: [] }],
          selections: {
            'background:ability': ['str:+2', 'con:+1'],
            'species:originFeat': [alert2024.id],
            [`asi:${fighter2024.id}:4`]: [`feat:${tough2024.id}`],
          },
          preparedSpellIds: [makeEntityId('Fireball', 'XPHB')],
          inventory: [
            { id: 'i1', itemId: longsword2024.id, name: 'Longsword', quantity: 1, equipped: true },
          ],
        },
      });

      const ctx = await loadCompendiumContext(char, db);
      expect(ctx.classes[fighter2024.id]?.name).toBe('Fighter');
      expect(ctx.subclasses[champion2024.id]?.name).toBe('Champion');
      expect(ctx.species?.name).toBe('Human');
      expect(ctx.background?.name).toBe('Soldier');
      expect(ctx.feats[soldier2024.originFeatId!]?.name).toBe('Savage Attacker');
      expect(ctx.feats[alert2024.id]?.name).toBe('Alert');
      expect(ctx.feats[tough2024.id]?.name).toBe('Tough');
      expect(ctx.items[longsword2024.id]?.name).toBe('Longsword');
      expect(ctx.spells[makeEntityId('Fireball', 'XPHB')]?.name).toBe('Fireball');

      const sheet = computeCharacterSheet(char, ctx);
      expect(sheet.initiative.advantage).toBe(true); // Champion 2024 Remarkable Athlete
      expect(sheet.initiative.bonus).toBe(2 + 2); // DEX +2 + Alert PB +2
      expect(sheet.maxHp.value).toBe(10 + 3 * 6 + 4 * 2 + 8); // 10+18+8+8 = 44

      await db.delete();
    });
  });
});
