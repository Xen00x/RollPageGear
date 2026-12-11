import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CharacterRecordSchema,
  type CharacterRecord,
  type CompendiumBackground,
  type CompendiumClass,
  type CompendiumItem,
  type CompendiumSpecies,
  type CompendiumSubclass,
  type Edition,
} from '@/db/schemas';
import { EMPTY_COMPENDIUM_CONTEXT, type CompendiumContext } from '@/engine/compendiumContext';
import { computeCharacterSheet } from '@/engine/modifierPipeline';
import { applyLongRestToState } from '@/features/sheet/restAndHp';

const COMPENDIUM_DIR = path.resolve(process.cwd(), 'public', 'compendium');

const classesBundle = JSON.parse(
  readFileSync(path.join(COMPENDIUM_DIR, 'classes.json'), 'utf8'),
) as { classes: CompendiumClass[]; subclasses: CompendiumSubclass[] };
const speciesList = JSON.parse(
  readFileSync(path.join(COMPENDIUM_DIR, 'species.json'), 'utf8'),
) as CompendiumSpecies[];
const backgroundsList = JSON.parse(
  readFileSync(path.join(COMPENDIUM_DIR, 'backgrounds.json'), 'utf8'),
) as CompendiumBackground[];
const itemsList = JSON.parse(
  readFileSync(path.join(COMPENDIUM_DIR, 'items.json'), 'utf8'),
) as CompendiumItem[];

function byId<T extends { id: string }>(arr: T[], id: string): T {
  const found = arr.find((x) => x.id === id);
  if (!found) throw new Error(`Missing compendium record ${id}`);
  return found;
}

function findByName<T extends { name: string; edition: Edition }>(
  arr: T[],
  name: string,
  edition: Edition,
): T {
  const found = arr.find(
    (x) => x.name.toLowerCase() === name.toLowerCase() && x.edition === edition,
  );
  if (!found) throw new Error(`Missing ${name} (${edition})`);
  return found;
}

function makeBaseRecord(edition: Edition): CharacterRecord {
  return {
    id: `repro_${edition}`,
    name: `Repro ${edition}`,
    edition,
    updatedAt: 1700000000000,
    revision: 1,
    rulesConfig: {
      allowedSources: edition === '2024' ? ['XPHB', 'XDMG'] : ['PHB', 'DMG'],
      hpMode: 'fixed',
      abilityGenMethod: 'pointBuy',
      useTashaAbilityRules: false,
      rulesMode: 'strict',
    },
    choices: {
      baseAbilities: { str: 12, dex: 14, con: 12, int: 14, wis: 14, cha: 14 },
      speciesId: null,
      backgroundId: null,
      classes: [],
      selections: {},
      preparedSpellIds: [],
      knownSpellIds: [],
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
    custom: { features: [], items: [], spells: [], modifiers: [] },
  };
}

describe('Empirical Audit Reproduction Fixtures (report.md & origin-and-gear.csv)', () => {
  it('reproduces monk-5-2014.json with Speed 40 ft, Unarmed Strike 1d6 + 2, Max HP 33, AC 14', () => {
    const monkJson: CharacterRecord = CharacterRecordSchema.parse({
      id: 'case',
      name: 'RAW 2014',
      edition: '2014',
      updatedAt: 1797000040230,
      revision: 5,
      rulesConfig: {
        allowedSources: ['PHB', 'DMG'],
        hpMode: 'fixed',
        abilityGenMethod: 'pointBuy',
        useTashaAbilityRules: false,
      },
      choices: {
        baseAbilities: { str: 12, dex: 14, con: 12, int: 14, wis: 14, cha: 14 },
        speciesId: null,
        backgroundId: null,
        classes: [
          {
            classId: 'monk_phb',
            subclassId: 'way-of-the-open-hand_monk_phb',
            level: 5,
            hpPerLevel: [8, 5, 5, 5, 5],
          },
        ],
        selections: {},
        preparedSpellIds: [],
        knownSpellIds: [],
        inventory: [],
      },
      state: {
        currentHp: 33,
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
    });

    const monkCls = byId(classesBundle.classes, 'monk_phb');
    const openHand = byId(classesBundle.subclasses, 'way-of-the-open-hand_monk_phb');
    const sheet = computeCharacterSheet(monkJson, {
      ...EMPTY_COMPENDIUM_CONTEXT,
      classes: { [monkCls.id]: monkCls },
      subclasses: { [openHand.id]: openHand },
    });

    expect(sheet.speed.walk).toBe(40);
    expect(sheet.maxHp.value).toBe(33);
    expect(sheet.armorClass.value).toBe(14);
    const unarmed = sheet.attacks.find((a) => a.id === 'unarmed_strike');
    expect(unarmed?.damageFormula).toBe('1d6 + 2');
    expect(unarmed?.attackBonus).toBe(5);
  });

  it('reproduces draconic-sorcerer-3-2024.json with AC 14 and Max HP 20', () => {
    const sorcJson: CharacterRecord = CharacterRecordSchema.parse({
      id: 'case',
      name: 'RAW 2024',
      edition: '2024',
      updatedAt: 1797000040297,
      revision: 3,
      rulesConfig: {
        allowedSources: ['XPHB', 'XDMG'],
        hpMode: 'fixed',
        abilityGenMethod: 'pointBuy',
        useTashaAbilityRules: false,
      },
      choices: {
        baseAbilities: { str: 12, dex: 14, con: 12, int: 14, wis: 14, cha: 14 },
        speciesId: null,
        backgroundId: null,
        classes: [
          {
            classId: 'sorcerer_xphb',
            subclassId: 'draconic-sorcery_sorcerer_xphb',
            level: 3,
            hpPerLevel: [6, 4, 4],
          },
        ],
        selections: {},
        preparedSpellIds: [],
        knownSpellIds: [],
        inventory: [],
      },
      state: {
        currentHp: 17,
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
    });

    const sorcCls = byId(classesBundle.classes, 'sorcerer_xphb');
    const draconic = byId(classesBundle.subclasses, 'draconic-sorcery_sorcerer_xphb');
    const sheet = computeCharacterSheet(sorcJson, {
      ...EMPTY_COMPENDIUM_CONTEXT,
      classes: { [sorcCls.id]: sorcCls },
      subclasses: { [draconic.id]: draconic },
    });

    expect(sheet.armorClass.value).toBe(14); // 10 + DEX(+2) + CHA(+2)
    expect(sheet.maxHp.value).toBe(20); // 6+4+4 + 3*CON(+1) + 3 (Draconic Resilience)
  });

  it('verifies all species & background origin checks from origin-and-gear.csv', () => {
    const fighter2014 = findByName(classesBundle.classes, 'Fighter', '2014');
    const fighter2024 = findByName(classesBundle.classes, 'Fighter', '2024');
    const acolyte2014 = findByName(backgroundsList, 'Acolyte', '2014');

    // 2014 Acolyte starting kit includes 15 gp
    expect(
      acolyte2014.startingEquipment.some((line) => /\b15\s*gp\b/i.test(line)),
    ).toBe(true);

    // 2014 Elf & High Elf Keen Senses -> Perception proficient
    for (const spName of ['Elf', 'High Elf'] as const) {
      const sp = findByName(speciesList, spName, '2014');
      const char = makeBaseRecord('2014');
      char.choices.speciesId = sp.id;
      char.choices.backgroundId = acolyte2014.id;
      char.choices.classes = [{ classId: fighter2014.id, level: 1, hpPerLevel: [10] }];
      const sheet = computeCharacterSheet(char, {
        ...EMPTY_COMPENDIUM_CONTEXT,
        species: sp,
        background: acolyte2014,
        classes: { [fighter2014.id]: fighter2014 },
      });
      expect(sheet.skills.perception.proficiencyLevel, `2014 ${spName} Perception`).toBe('proficient');
      expect(sheet.skills.religion.proficiencyLevel).toBe('proficient');
    }

    // 2014 Half-Orc Menacing -> Intimidation proficient
    const halfOrc = findByName(speciesList, 'Half-Orc', '2014');
    const halfOrcChar = makeBaseRecord('2014');
    halfOrcChar.choices.speciesId = halfOrc.id;
    halfOrcChar.choices.classes = [{ classId: fighter2014.id, level: 1, hpPerLevel: [10] }];
    const halfOrcSheet = computeCharacterSheet(halfOrcChar, {
      ...EMPTY_COMPENDIUM_CONTEXT,
      species: halfOrc,
      classes: { [fighter2014.id]: fighter2014 },
    });
    expect(halfOrcSheet.skills.intimidation.proficiencyLevel).toBe('proficient');

    // 2024 Goliath Powerful Build -> carry capacity = STR * 30 = 360 lb (at STR 12)
    const goliath2024 = findByName(speciesList, 'Goliath', '2024');
    const goliathChar = makeBaseRecord('2024');
    goliathChar.choices.speciesId = goliath2024.id;
    goliathChar.choices.classes = [{ classId: fighter2024.id, level: 1, hpPerLevel: [10] }];
    const goliathSheet = computeCharacterSheet(goliathChar, {
      ...EMPTY_COMPENDIUM_CONTEXT,
      species: goliath2024,
      classes: { [fighter2024.id]: fighter2024 },
    });
    expect(goliathSheet.encumbrance.carryCapacity).toBe(360);

    // 2024 Human Resourceful -> Long Rest grants Heroic Inspiration
    const human2024 = findByName(speciesList, 'Human', '2024');
    const humanChar = makeBaseRecord('2024');
    humanChar.choices.speciesId = human2024.id;
    humanChar.choices.classes = [{ classId: fighter2024.id, level: 1, hpPerLevel: [10] }];
    humanChar.state.heroicInspiration = false;
    const humanSheet = computeCharacterSheet(humanChar, {
      ...EMPTY_COMPENDIUM_CONTEXT,
      species: human2024,
      classes: { [fighter2024.id]: fighter2024 },
    });
    expect(humanSheet.hasResourceful).toBe(true);
    const rested = applyLongRestToState(humanChar.state, humanSheet);
    expect(rested.nextState.heroicInspiration).toBe(true);
    expect(rested.heroicInspirationGranted).toBe(true);
  });

  it('verifies Monk Shortsword proficiency & shield unarmed strike fallback in both 2014 and 2024', () => {
    for (const edition of ['2014', '2024'] as const) {
      const monk = findByName(classesBundle.classes, 'Monk', edition);
      const shortsword = findByName(itemsList, 'Shortsword', edition);
      const shield = findByName(itemsList, 'Shield', edition);

      const char = makeBaseRecord(edition);
      char.choices.baseAbilities = { str: 10, dex: 16, con: 12, int: 10, wis: 14, cha: 10 };
      char.choices.classes = [{ classId: monk.id, level: 1, hpPerLevel: [8] }];
      char.choices.inventory = [
        { id: 'w_ss', itemId: shortsword.id, name: shortsword.name, quantity: 1, equipped: true },
      ];

      const ctx: CompendiumContext = {
        ...EMPTY_COMPENDIUM_CONTEXT,
        classes: { [monk.id]: monk },
        items: { [shortsword.id]: shortsword, [shield.id]: shield },
      };

      const sheetNoShield = computeCharacterSheet(char, ctx);
      const ssAtk = sheetNoShield.attacks.find((a) => a.name === 'Shortsword');
      expect(ssAtk?.proficient, `${edition} Monk Shortsword proficiency`).toBe(true);
      expect(ssAtk?.attackBonus, `${edition} Monk Shortsword attack`).toBe(5); // DEX +3 + PB +2

      // Equipping a shield disables Martial Arts: Unarmed Strike falls back to ordinary 1 + STR(+0) = "1"
      const charWithShield: CharacterRecord = {
        ...char,
        choices: {
          ...char.choices,
          inventory: [
            { id: 'w_sh', itemId: shield.id, name: shield.name, quantity: 1, equipped: true },
          ],
        },
      };
      const sheetWithShield = computeCharacterSheet(charWithShield, ctx);
      const unarmed = sheetWithShield.attacks.find((a) => a.id === 'unarmed_strike');
      expect(unarmed?.damageFormula, `${edition} Monk shield unarmed damage`).toBe('1');
      expect(unarmed?.ability).toBe('str');
    }
  });
});
