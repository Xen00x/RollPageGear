import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type {
  CharacterRecord,
  CompendiumClass,
  CompendiumItem,
  CompendiumSpecies,
  CompendiumSubclass,
  Edition,
} from '@/db/schemas';
import { EMPTY_COMPENDIUM_CONTEXT, type CompendiumContext } from '@/engine/compendiumContext';
import { computeCharacterSheet } from '@/engine/modifierPipeline';
import { applyDamageToState, applyShortRestToState } from '@/features/sheet/restAndHp';

const COMPENDIUM_DIR = path.resolve(process.cwd(), 'public', 'compendium');

const classesData = JSON.parse(
  readFileSync(path.join(COMPENDIUM_DIR, 'classes.json'), 'utf8'),
) as { classes: CompendiumClass[]; subclasses: CompendiumSubclass[] };

const speciesData = JSON.parse(
  readFileSync(path.join(COMPENDIUM_DIR, 'species.json'), 'utf8'),
) as CompendiumSpecies[];

const itemsData = JSON.parse(
  readFileSync(path.join(COMPENDIUM_DIR, 'items.json'), 'utf8'),
) as CompendiumItem[];

const CLASS_NAMES = [
  'Barbarian',
  'Bard',
  'Cleric',
  'Druid',
  'Fighter',
  'Monk',
  'Paladin',
  'Ranger',
  'Rogue',
  'Sorcerer',
  'Warlock',
  'Wizard',
] as const;

const FULL_CASTER_SLOTS: ReadonlyArray<number[]> = [
  [],
  [2],
  [3],
  [4, 2],
  [4, 3],
  [4, 3, 2],
  [4, 3, 3],
  [4, 3, 3, 1],
  [4, 3, 3, 2],
  [4, 3, 3, 3, 1],
  [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 2, 1, 1],
];

const PACT_MAGIC_TABLE: ReadonlyArray<{ count: number; level: number }> = [
  { count: 0, level: 0 },
  { count: 1, level: 1 },
  { count: 2, level: 1 },
  { count: 2, level: 2 },
  { count: 2, level: 2 },
  { count: 2, level: 3 },
  { count: 2, level: 3 },
  { count: 2, level: 4 },
  { count: 2, level: 4 },
  { count: 2, level: 5 },
  { count: 2, level: 5 },
  { count: 3, level: 5 },
  { count: 3, level: 5 },
  { count: 3, level: 5 },
  { count: 3, level: 5 },
  { count: 3, level: 5 },
  { count: 3, level: 5 },
  { count: 4, level: 5 },
  { count: 4, level: 5 },
  { count: 4, level: 5 },
  { count: 4, level: 5 },
];

function findClass(name: string, edition: Edition): CompendiumClass {
  const found = classesData.classes.find(
    (c) => c.name.toLowerCase() === name.toLowerCase() && c.edition === edition,
  );
  if (!found) throw new Error(`Missing class ${name} (${edition})`);
  return found;
}

function findSubclass(classId: string, edition: Edition): CompendiumSubclass | undefined {
  return classesData.subclasses.find(
    (s) => s.classId === classId && s.edition === edition,
  );
}

function findItem(name: string, edition: Edition): CompendiumItem {
  const found = itemsData.find(
    (i) => i.name.toLowerCase() === name.toLowerCase() && i.edition === edition,
  );
  if (!found) throw new Error(`Missing item ${name} (${edition})`);
  return found;
}

function makeMatrixChar(
  cls: CompendiumClass,
  level: number,
  edition: Edition,
  sub?: CompendiumSubclass,
): { char: CharacterRecord; ctx: CompendiumContext } {
  const fixedPerLevel = Math.floor(cls.hitDie / 2) + 1;
  const hpPerLevel = Array.from({ length: level }, (_, idx) =>
    idx === 0 ? cls.hitDie : fixedPerLevel,
  );
  const attachSub = sub && level >= cls.subclassLevel ? sub : undefined;

  const char: CharacterRecord = {
    id: `matrix_${cls.id}_${level}`,
    name: `${cls.name} ${level} (${edition})`,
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
      classes: [
        {
          classId: cls.id,
          subclassId: attachSub?.id,
          level,
          hpPerLevel,
        },
      ],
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

  const ctx: CompendiumContext = {
    ...EMPTY_COMPENDIUM_CONTEXT,
    classes: { [cls.id]: cls },
    subclasses: attachSub ? { [attachSub.id]: attachSub } : {},
  };

  return { char, ctx };
}

function expectedSlotsForClass(
  className: string,
  level: number,
  edition: Edition,
): number[] {
  if (['Bard', 'Cleric', 'Druid', 'Sorcerer', 'Wizard'].includes(className)) {
    return FULL_CASTER_SLOTS[level] ?? [];
  }
  if (['Paladin', 'Ranger'].includes(className)) {
    if (edition === '2014' && level === 1) return [];
    // Single-class Paladin/Ranger (both 2014 Lv2+ and 2024 Lv1+) follow Math.ceil(level / 2)
    const effLevel = Math.ceil(level / 2);
    return FULL_CASTER_SLOTS[effLevel] ?? [];
  }
  return [];
}

describe('SRD 5.1 & 5.2.1 480-config RAW Matrix (12 classes × 20 levels × 2 editions)', () => {
  it('verifies PB, Hit Dice, Spell Slots, Pact Magic, and class milestones across all 480 configurations', () => {
    let checkedConfigs = 0;

    for (const edition of ['2014', '2024'] as const) {
      for (const className of CLASS_NAMES) {
        const cls = findClass(className, edition);
        const sub = findSubclass(cls.id, edition);

        // 2024 classes must include Epic Boon at level 19 in asiLevels
        if (edition === '2024') {
          expect(cls.asiLevels, `${cls.id} must include level 19 Epic Boon`).toContain(19);
        }

        for (let level = 1; level <= 20; level++) {
          checkedConfigs += 1;
          const { char, ctx } = makeMatrixChar(cls, level, edition, sub);
          const sheet = computeCharacterSheet(char, ctx);
          const tag = `${edition} ${className} L${level}`;

          // 1. Proficiency Bonus
          const expectedPb = Math.ceil(level / 4) + 1;
          expect(sheet.proficiencyBonus, `${tag} PB`).toBe(expectedPb);

          // 2. Hit Dice
          expect(sheet.hitDice, `${tag} Hit Dice`).toEqual([
            { die: cls.hitDie, total: level, used: 0, remaining: level },
          ]);

          // 3. Spell Slots & Pact Magic
          const expectedSlots = expectedSlotsForClass(className, level, edition);
          const actualSlots = sheet.spellcasting.slots.map((s) => s.max);
          expect(actualSlots, `${tag} spell slots`).toEqual(expectedSlots);

          if (className === 'Warlock') {
            const expectedPact = PACT_MAGIC_TABLE[level]!;
            expect(sheet.spellcasting.pactSlots, `${tag} Pact Magic`).toEqual({
              slotLevel: expectedPact.level,
              count: expectedPact.count,
              used: 0,
              remaining: expectedPact.count,
            });
          } else {
            expect(sheet.spellcasting.pactSlots, `${tag} non-Warlock Pact`).toBeNull();
          }

          if (edition === '2014' && level === 1 && (className === 'Paladin' || className === 'Ranger')) {
            expect(sheet.spellcasting.classes, `${tag} no Lv1 spellcasting`).toHaveLength(0);
          }

          // 4. Barbarian checks: Fast Movement, Feral Instinct, Primal Champion, 2014 Unlimited Rage
          if (className === 'Barbarian') {
            expect(sheet.speed.walk, `${tag} speed`).toBe(level >= 5 ? 40 : 30);
            expect(sheet.initiative.advantage, `${tag} Feral Instinct`).toBe(level >= 7);
            if (level === 20) {
              expect(sheet.abilities.str.score, `${tag} Primal Champion STR`).toBe(16);
              expect(sheet.abilities.con.score, `${tag} Primal Champion CON`).toBe(16);
              // Base HP (12 + 19*7 = 145) + 20 * CON(+3) = 205
              expect(sheet.maxHp.value, `${tag} Primal Champion HP`).toBe(205);
              const rage = sheet.resources.find((r) => r.name.toLowerCase().includes('rage'));
              expect(rage, `${tag} Rage resource`).toBeDefined();
              if (edition === '2014') {
                expect(rage?.unlimited, `${tag} 2014 Unlimited Rage`).toBe(true);
              } else {
                expect(rage?.unlimited, `${tag} 2024 finite Rage`).toBeFalsy();
                expect(rage?.max).toBe(6);
              }
            }
          }

          // 5. Druid 2014 Lv 20 Unlimited Wild Shape
          if (className === 'Druid' && level === 20) {
            const ws = sheet.resources.find((r) => r.name.toLowerCase().includes('wild shape'));
            expect(ws, `${tag} Wild Shape resource`).toBeDefined();
            if (edition === '2014') {
              expect(ws?.unlimited, `${tag} 2014 Unlimited Wild Shape`).toBe(true);
            } else {
              expect(ws?.unlimited, `${tag} 2024 finite Wild Shape`).toBeFalsy();
            }
          }

          // 6. Monk checks: Unarmored Movement, Martial Arts die, Diamond Soul / Disciplined Survivor, 2024 Body & Mind
          if (className === 'Monk') {
            const expectedBonusSpeed =
              level >= 18 ? 30 : level >= 14 ? 25 : level >= 10 ? 20 : level >= 6 ? 15 : level >= 2 ? 10 : 0;
            expect(sheet.speed.walk, `${tag} Unarmored Movement`).toBe(30 + expectedBonusSpeed);

            const expectedDie =
              edition === '2024'
                ? level >= 17
                  ? '1d12'
                  : level >= 11
                    ? '1d10'
                    : level >= 5
                      ? '1d8'
                      : '1d6'
                : level >= 17
                  ? '1d10'
                  : level >= 11
                    ? '1d8'
                    : level >= 5
                      ? '1d6'
                      : '1d4';
            const unarmed = sheet.attacks.find((a) => a.id === 'unarmed_strike');
            expect(unarmed?.damageFormula.startsWith(expectedDie), `${tag} Martial Arts die (${unarmed?.damageFormula})`).toBe(true);

            if (level >= 14) {
              for (const ab of ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const) {
                expect(sheet.saves[ab].proficient, `${tag} Diamond Soul ${ab}`).toBe(true);
              }
            }

            if (edition === '2024' && level === 20) {
              expect(sheet.abilities.dex.score, `${tag} Body & Mind DEX`).toBe(18);
              expect(sheet.abilities.wis.score, `${tag} Body & Mind WIS`).toBe(18);
            }
          }

          // 7. Paladin Aura of Protection (Lv 6..20 -> +max(1, CHA) to all saves)
          if (className === 'Paladin') {
            const expectedDexSave = 2 + (level >= 6 ? 2 : 0); // DEX +2, CHA +2
            expect(sheet.saves.dex.bonus, `${tag} Aura of Protection DEX save`).toBe(expectedDexSave);
          }

          // 8. Draconic Sorcerer: Draconic Resilience HP & AC
          if (className === 'Sorcerer') {
            const draconicActive = edition === '2014' ? level >= 1 : level >= 3;
            const baseHp = 6 + (level - 1) * 4 + level * 1; // CON 12 (+1)
            expect(sheet.maxHp.value, `${tag} Draconic HP`).toBe(
              baseHp + (draconicActive ? level : 0),
            );
            const expectedAc = draconicActive
              ? edition === '2014'
                ? 13 + 2 // 13 + DEX(+2)
                : 10 + 2 + 2 // 10 + DEX(+2) + CHA(+2)
              : 10 + 2;
            expect(sheet.armorClass.value, `${tag} Draconic AC`).toBe(expectedAc);
          }

          // 9. Level 1 cross-cutting combat & condition checks (24 configs)
          if (level === 1) {
            // Damage at 0 HP -> +1 Death Save failure
            const atZero = applyDamageToState(
              { ...char.state, currentHp: 0, deathSaves: { successes: 0, failures: 0 } },
              1,
              { maxHp: sheet.maxHp.value },
            );
            expect(atZero.deathSaves.failures, `${tag} damage at 0 HP`).toBe(1);

            // Stunned condition: 2014 speed = 0, 2024 speed = 30
            const stunnedSheet = computeCharacterSheet(
              { ...char, state: { ...char.state, activeConditions: ['stunned'] } },
              ctx,
            );
            expect(stunnedSheet.speed.walk, `${tag} stunned speed`).toBe(
              edition === '2024' ? 30 : 0,
            );
          }
        }
      }
    }

    expect(checkedConfigs).toBe(480);
  });

  it('verifies Plate STR 12 speed penalty, Dwarf exemption, Short Rest hit die floor, and 2024 Exhaustion spell attack', () => {
    for (const edition of ['2014', '2024'] as const) {
      const fighter = findClass('Fighter', edition);
      const plate = findItem('Plate Armor', edition);
      const { char, ctx } = makeMatrixChar(fighter, 1, edition);
      char.choices.inventory = [
        { id: 'inv_plate', itemId: plate.id, name: plate.name, quantity: 1, equipped: true },
      ];
      ctx.items = { [plate.id]: plate };

      // STR 12 < 15 -> -10 ft speed (30 -> 20)
      const sheet = computeCharacterSheet(char, ctx);
      expect(sheet.speed.walk, `${edition} Plate STR 12 speed`).toBe(20);

      // 2014 Dwarf is exempt from heavy armor speed penalty (base 25 -> stays 25)
      if (edition === '2014') {
        const dwarf2014 = speciesData.find(
          (s) => s.name === 'Hill Dwarf' && s.edition === '2014',
        );
        expect(dwarf2014).toBeDefined();
        const dwarfSheet = computeCharacterSheet(
          { ...char, choices: { ...char.choices, speciesId: dwarf2014!.id } },
          { ...ctx, species: dwarf2014 ?? null },
        );
        expect(dwarfSheet.speed.walk).toBe(25);
      }

      // Short Rest hit die roll of 1 with CON -1: 2014 heals 0, 2024 heals 1
      const lowConChar: CharacterRecord = {
        ...char,
        choices: {
          ...char.choices,
          baseAbilities: { ...char.choices.baseAbilities, con: 8 },
        },
        state: { ...char.state, currentHp: 5 },
      };
      const lowConSheet = computeCharacterSheet(lowConChar, ctx);
      const rested = applyShortRestToState(
        lowConChar.state,
        lowConSheet,
        { 10: 1 },
        () => 1,
      );
      expect(rested.nextState.currentHp, `${edition} hit die 1 + (-1)`).toBe(
        edition === '2024' ? 6 : 5,
      );
    }

    // 2024 Wizard Exhaustion 2: spell attack reduced by -4, spell save DC unchanged
    const wizard2024 = findClass('Wizard', '2024');
    const { char: wizChar, ctx: wizCtx } = makeMatrixChar(wizard2024, 1, '2024');
    const cleanSheet = computeCharacterSheet(wizChar, wizCtx);
    const exhSheet = computeCharacterSheet(
      {
        ...wizChar,
        state: { ...wizChar.state, activeConditions: ['exhaustion_2'] },
      },
      wizCtx,
    );
    expect(exhSheet.exhaustionPenalty).toBe(-4);
    expect(exhSheet.spellcasting.primaryAttackBonus).toBe(
      (cleanSheet.spellcasting.primaryAttackBonus ?? 0) - 4,
    );
    expect(exhSheet.spellcasting.primarySaveDc).toBe(cleanSheet.spellcasting.primarySaveDc);
  });
});
