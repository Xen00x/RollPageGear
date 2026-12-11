import { readFileSync } from 'node:fs';
import path from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type {
  CharacterRecord,
  CompendiumBackground,
  CompendiumClass,
  CompendiumFeat,
  CompendiumItem,
  CompendiumSpecies,
  CompendiumSpell,
  CompendiumSubclass,
  Edition,
} from '@/db/schemas';
import { checkFeatEligibility, validateCharacter } from '@/engine/characterValidator';
import { EMPTY_COMPENDIUM_CONTEXT, type CompendiumContext } from '@/engine/compendiumContext';
import { EntryRenderer } from '@/engine/entryRenderer';
import { computeCharacterSheet } from '@/engine/modifierPipeline';
import {
  computeCharacterSpellQuota,
  getCharacterRitualCapabilities,
  getClassPreparedOrKnownLimit,
  getEffectiveSubclassExpandedSpellNames,
} from '@/engine/spellLimits';
import {
  applyLevelUp,
  createEmptyWizardDraft,
  finalizeWizardDraft,
} from '@/features/builder/builderEngine';
import { rollD20Check } from '@/features/dice/diceEngine';
import {
  applyDamageWithOutcome,
  applyShortRestToState,
  setTempHpOnState,
} from '@/features/sheet/restAndHp';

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
const featsList = JSON.parse(
  readFileSync(path.join(COMPENDIUM_DIR, 'feats.json'), 'utf8'),
) as CompendiumFeat[];
const itemsList = JSON.parse(
  readFileSync(path.join(COMPENDIUM_DIR, 'items.json'), 'utf8'),
) as CompendiumItem[];
const spellsList = JSON.parse(
  readFileSync(path.join(COMPENDIUM_DIR, 'spells.json'), 'utf8'),
) as CompendiumSpell[];

const spellsByIdMap = new Map(spellsList.map((s) => [s.id, s]));

function byId<T extends { id: string }>(arr: T[], id: string): T {
  const found = arr.find((x) => x.id === id);
  if (!found) throw new Error(`Missing ${id}`);
  return found;
}

function makeChar(edition: Edition, overrides: Partial<CharacterRecord> = {}): CharacterRecord {
  const base: CharacterRecord = {
    id: `audit_${edition}`,
    name: `Audit Hero ${edition}`,
    edition,
    updatedAt: 1700000000000,
    revision: 1,
    rulesConfig: {
      allowedSources: edition === '2024' ? ['XPHB', 'XDMG'] : ['PHB', 'DMG'],
      hpMode: 'fixed',
      abilityGenMethod: 'standardArray',
      useTashaAbilityRules: false,
      rulesMode: 'strict',
    },
    choices: {
      baseAbilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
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
  return {
    ...base,
    ...overrides,
    rulesConfig: { ...base.rulesConfig, ...overrides.rulesConfig },
    choices: { ...base.choices, ...overrides.choices },
    state: { ...base.state, ...overrides.state },
  };
}

describe('SRD 5.1, SRD 5.2.1 & RAW Audit Regression Suite', () => {
  it('P0-1: Level 1 Wizard (2014 & 2024) passes Strict RAW with 6 spells in spellbook and 4 prepared, and spellbook learning is uncapped', () => {
    for (const edition of ['2014', '2024'] as const) {
      const wizard = byId(classesBundle.classes, edition === '2024' ? 'wizard_xphb' : 'wizard_phb');
      const species = byId(speciesList, edition === '2024' ? 'human_xphb' : 'human_phb');
      const bg = byId(backgroundsList, edition === '2024' ? 'sage_xphb' : 'acolyte_phb');
      const alertFeat = byId(featsList, 'alert_xphb');
      const wizardCantrips = spellsList
        .filter((s) => s.edition === edition && s.level === 0 && s.classes.includes('Wizard'))
        .slice(0, 3);
      const wizardLvl1 = spellsList
        .filter((s) => s.edition === edition && s.level === 1 && s.classes.includes('Wizard'))
        .slice(0, 6);

      const draft = createEmptyWizardDraft(edition);
      draft.name = `Archmage ${edition}`;
      draft.abilityGenMethod = 'standardArray';
      draft.baseAbilities = { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 };
      draft.speciesId = species.id;
      draft.backgroundId = bg.id;
      draft.classId = wizard.id;
      draft.selections = {
        ...(edition === '2024'
          ? {
              'background:ability': ['int:+2', 'con:+1'],
              'species:originFeat': [alertFeat.id],
              'species:skills': ['perception'],
            }
          : {}),
        [`class:skills:${wizard.id}`]: ['arcana', 'investigation'],
      };
      // 3 cantrips + 6 leveled in spellbook, only 4 leveled prepared
      draft.knownSpellIds = [
        ...wizardCantrips.map((s) => s.id),
        ...wizardLvl1.map((s) => s.id),
      ];
      draft.preparedSpellIds = [
        ...wizardCantrips.map((s) => s.id),
        ...wizardLvl1.slice(0, 4).map((s) => s.id),
      ];

      const ctx: CompendiumContext = {
        ...EMPTY_COMPENDIUM_CONTEXT,
        species,
        background: bg,
        classes: { [wizard.id]: wizard },
        feats: edition === '2024' ? { [alertFeat.id]: alertFeat } : {},
        spells: Object.fromEntries(
          [...wizardCantrips, ...wizardLvl1].map((s) => [s.id, s]),
        ),
      };

      const record = finalizeWizardDraft(draft, ctx, `wiz_${edition}`, {
        enforceStrictValidation: true,
      });
      const validation = validateCharacter(record, ctx, { spellsById: spellsByIdMap });
      expect(validation.valid, `${edition} Wizard Strict RAW errors: ${JSON.stringify(validation.errors)}`).toBe(true);

      const quota = computeCharacterSpellQuota(record, ctx, spellsByIdMap, { int: 3 });
      expect(quota.maxKnownLeveled).toBeNull(); // Spellbook has no upper cap
      expect(quota.maxPreparedLeveled).toBe(4);
      expect(quota.currentKnownLeveled).toBe(6);
      expect(quota.currentPreparedLeveled).toBe(4);
    }
  });

  it('P0-4: Circle of the Land grants only selected terrain spells (8 in 2014, 6 in 2024) and The Fiend 2014 exposes expanded spell list', () => {
    const druid2014 = byId(classesBundle.classes, 'druid_phb');
    const land2014 = byId(classesBundle.subclasses, 'circle-of-the-land_druid_phb');
    const char2014 = makeChar('2014', {
      choices: {
        ...makeChar('2014').choices,
        classes: [{ classId: druid2014.id, subclassId: land2014.id, level: 9, hpPerLevel: Array(9).fill(5) }],
        selections: { [`${land2014.id}_land_l2`]: ['Arctic'] },
      },
    });
    const q2014 = computeCharacterSpellQuota(
      char2014,
      {
        ...EMPTY_COMPENDIUM_CONTEXT,
        classes: { [druid2014.id]: druid2014 },
        subclasses: { [land2014.id]: land2014 },
      },
      spellsByIdMap,
      { wis: 4 },
    );
    expect(q2014.perClass[0]?.alwaysPreparedSpellNames).toHaveLength(8);
    expect(q2014.perClass[0]?.alwaysPreparedSpellNames).toContain('cone of cold');
    expect(q2014.perClass[0]?.alwaysPreparedSpellNames).not.toContain('fireball');

    const druid2024 = byId(classesBundle.classes, 'druid_xphb');
    const land2024 = byId(classesBundle.subclasses, 'circle-of-the-land_druid_xphb');
    const char2024 = makeChar('2024', {
      choices: {
        ...makeChar('2024').choices,
        classes: [{ classId: druid2024.id, subclassId: land2024.id, level: 9, hpPerLevel: Array(9).fill(5) }],
        selections: { [`${land2024.id}_land_l3`]: ['Arid Land'] },
      },
    });
    const q2024 = computeCharacterSpellQuota(
      char2024,
      {
        ...EMPTY_COMPENDIUM_CONTEXT,
        classes: { [druid2024.id]: druid2024 },
        subclasses: { [land2024.id]: land2024 },
      },
      spellsByIdMap,
      { wis: 4 },
    );
    // 6 Arid Land spells + 1 Speak with Animals (Druidic) = 7
    expect(q2024.perClass[0]?.alwaysPreparedSpellNames).toHaveLength(7);
    expect(q2024.perClass[0]?.alwaysPreparedSpellNames).toContain('fireball');
    expect(q2024.perClass[0]?.alwaysPreparedSpellNames).not.toContain('cone of cold');

    const fiend2014 = byId(classesBundle.subclasses, 'the-fiend_warlock_phb');
    const expandedLv3 = getEffectiveSubclassExpandedSpellNames(fiend2014, 3);
    expect(expandedLv3.has('burning hands')).toBe(true);
    expect(expandedLv3.has('fireball')).toBe(true);
    expect(expandedLv3.has('flame strike')).toBe(false);
  });

  it('P0-5: 2024 Wizard prepared spell counts match SRD 5.2.1 table at levels 14–20 (18, 19, 21, 22, 23, 24, 25)', () => {
    const wizard2024 = byId(classesBundle.classes, 'wizard_xphb');
    const cleric2024 = byId(classesBundle.classes, 'cleric_xphb');
    const wizCounts = [14, 15, 16, 17, 18, 19, 20].map((lvl) =>
      getClassPreparedOrKnownLimit(wizard2024, undefined, lvl, '2024', 5),
    );
    const clericCounts = [14, 15, 16, 17, 18, 19, 20].map((lvl) =>
      getClassPreparedOrKnownLimit(cleric2024, undefined, lvl, '2024', 5),
    );
    expect(wizCounts).toEqual([18, 19, 21, 22, 23, 24, 25]);
    expect(clericCounts).toEqual([17, 18, 18, 19, 20, 21, 22]);
  });

  it('P1 Feats & ASI: DEX Monk qualifies for Grappler, Lv 19 Wizard blocked from Archery, repeatable ASI feat does not collide', () => {
    const monk2024 = byId(classesBundle.classes, 'monk_xphb');
    const wizard2024 = byId(classesBundle.classes, 'wizard_xphb');
    const fighter2024 = byId(classesBundle.classes, 'fighter_xphb');
    const grappler = byId(featsList, 'grappler_xphb');
    const archery = byId(featsList, 'archery_xphb');
    const asiFeat = byId(featsList, 'ability-score-improvement_xphb');

    const monkChar = makeChar('2024', {
      choices: {
        ...makeChar('2024').choices,
        baseAbilities: { str: 8, dex: 18, con: 14, int: 10, wis: 16, cha: 8 },
        classes: [{ classId: monk2024.id, level: 4, hpPerLevel: [8, 5, 5, 5] }],
      },
    });
    expect(
      checkFeatEligibility(grappler, {
        character: monkChar,
        ctx: { ...EMPTY_COMPENDIUM_CONTEXT, classes: { [monk2024.id]: monk2024 } },
        totalLevel: 4,
        slotKind: 'asi',
        abilityScores: monkChar.choices.baseAbilities,
        existingFeatIds: new Set(),
      }).eligible,
    ).toBe(true);

    // Level 19 Wizard CANNOT take Archery Fighting Style even in epicBoon slot
    const wiz19 = makeChar('2024', {
      choices: {
        ...makeChar('2024').choices,
        classes: [{ classId: wizard2024.id, level: 19, hpPerLevel: Array(19).fill(4) }],
      },
    });
    const archeryCheck = checkFeatEligibility(archery, {
      character: wiz19,
      ctx: { ...EMPTY_COMPENDIUM_CONTEXT, classes: { [wizard2024.id]: wizard2024 } },
      totalLevel: 19,
      slotKind: 'epicBoon',
      abilityScores: wiz19.choices.baseAbilities,
      existingFeatIds: new Set(),
    });
    expect(archeryCheck.eligible).toBe(false);

    // Repeatable ASI feat taken at Lv 4 (+2 STR) and Lv 6 (+1 DEX, +1 CON) does not collide
    const baseFighter = makeChar('2024', {
      choices: {
        ...makeChar('2024').choices,
        baseAbilities: { str: 14, dex: 12, con: 14, int: 10, wis: 10, cha: 10 },
        classes: [{ classId: fighter2024.id, level: 3, hpPerLevel: [10, 6, 6] }],
      },
    });
    const ctx: CompendiumContext = {
      ...EMPTY_COMPENDIUM_CONTEXT,
      classes: { [fighter2024.id]: fighter2024 },
      feats: { [asiFeat.id]: asiFeat },
    };
    const f4 = applyLevelUp(
      baseFighter,
      {
        classId: fighter2024.id,
        isNewClass: false,
        hpGainRaw: 6,
        asiChoice: {
          mode: 'feat',
          featId: asiFeat.id,
          featAbilityDeltas: [{ ability: 'str', amount: 2 }],
        },
        featureSelections: {},
        newlyPreparedSpellIds: [],
      },
      ctx,
    );
    const f5 = applyLevelUp(
      f4,
      {
        classId: fighter2024.id,
        isNewClass: false,
        hpGainRaw: 6,
        featureSelections: {},
        newlyPreparedSpellIds: [],
      },
      ctx,
    );
    const f6 = applyLevelUp(
      f5,
      {
        classId: fighter2024.id,
        isNewClass: false,
        hpGainRaw: 6,
        asiChoice: {
          mode: 'feat',
          featId: asiFeat.id,
          featAbilityDeltas: [
            { ability: 'dex', amount: 1 },
            { ability: 'con', amount: 1 },
          ],
        },
        featureSelections: {},
        newlyPreparedSpellIds: [],
      },
      ctx,
    );
    const sheet6 = computeCharacterSheet(f6, ctx);
    expect(sheet6.abilities.str.score).toBe(16);
    expect(sheet6.abilities.dex.score).toBe(13);
    expect(sheet6.abilities.con.score).toBe(15);
  });

  it('P1 Multiclass spells & Ritual casting: Wizard 5 / Cleric 1 cannot prepare 3rd-level Cleric spells; Ritual follows 2014 vs 2024 RAW', () => {
    const wiz = byId(classesBundle.classes, 'wizard_xphb');
    const cleric = byId(classesBundle.classes, 'cleric_xphb');
    const revivify = byId(spellsList, 'revivify_xphb'); // 3rd-level Cleric/Druid/Paladin, NOT Wizard
    const fireball = byId(spellsList, 'fireball_xphb'); // 3rd-level Wizard
    const mcChar = makeChar('2024', {
      choices: {
        ...makeChar('2024').choices,
        baseAbilities: { str: 10, dex: 12, con: 14, int: 16, wis: 14, cha: 10 },
        classes: [
          { classId: wiz.id, level: 5, hpPerLevel: [6, 4, 4, 4, 4] },
          { classId: cleric.id, level: 1, hpPerLevel: [5] },
        ],
        preparedSpellIds: [fireball.id, revivify.id],
        knownSpellIds: [fireball.id, revivify.id],
      },
    });
    const res = validateCharacter(
      mcChar,
      {
        ...EMPTY_COMPENDIUM_CONTEXT,
        classes: { [wiz.id]: wiz, [cleric.id]: cleric },
        spells: { [fireball.id]: fireball, [revivify.id]: revivify },
      },
      { spellsById: spellsByIdMap },
    );
    expect(res.errors.some((e) => e.code === 'SPELL_LEVEL_TOO_HIGH' && e.message.includes('Revivify'))).toBe(true);
    expect(res.errors.some((e) => e.code === 'SPELL_LEVEL_TOO_HIGH' && e.message.includes('Fireball'))).toBe(false);

    // Ritual casting: 2014 Sorcerer cannot ritual cast; 2024 Sorcerer can cast prepared rituals only; Wizard can cast unprepared rituals
    const sorc2014 = byId(classesBundle.classes, 'sorcerer_phb');
    const sorc2024 = byId(classesBundle.classes, 'sorcerer_xphb');
    const wiz2014 = byId(classesBundle.classes, 'wizard_phb');
    expect(
      getCharacterRitualCapabilities(
        makeChar('2014', {
          choices: { ...makeChar('2014').choices, classes: [{ classId: sorc2014.id, level: 1, hpPerLevel: [6] }] },
        }),
        { ...EMPTY_COMPENDIUM_CONTEXT, classes: { [sorc2014.id]: sorc2014 } },
      ),
    ).toEqual({ canCastPreparedRitual: false, canCastUnpreparedRitual: false });
    expect(
      getCharacterRitualCapabilities(
        makeChar('2024', {
          choices: { ...makeChar('2024').choices, classes: [{ classId: sorc2024.id, level: 1, hpPerLevel: [6] }] },
        }),
        { ...EMPTY_COMPENDIUM_CONTEXT, classes: { [sorc2024.id]: sorc2024 } },
      ),
    ).toEqual({ canCastPreparedRitual: true, canCastUnpreparedRitual: false });
    expect(
      getCharacterRitualCapabilities(
        makeChar('2014', {
          choices: { ...makeChar('2014').choices, classes: [{ classId: wiz2014.id, level: 1, hpPerLevel: [6] }] },
        }),
        { ...EMPTY_COMPENDIUM_CONTEXT, classes: { [wiz2014.id]: wiz2014 } },
      ),
    ).toEqual({ canCastPreparedRitual: true, canCastUnpreparedRitual: true });
  });

  it('P1 Combat, Armor, Items, Class Features, Encumbrance, Crit Range & Rest RAW', () => {
    const wiz2024 = byId(classesBundle.classes, 'wizard_xphb');
    const plate2024 = byId(itemsList, 'plate-armor_xphb');
    const bracers = byId(itemsList, 'bracers-of-defense_dmg');
    const stone = byId(itemsList, 'stone-of-good-luck_dmg');
    const dart = byId(itemsList, 'dart_xphb');
    const glaive = byId(itemsList, 'glaive_xphb');

    // Non-proficient armor penalties + Bracers of Defense conditional AC
    const armoredWiz = makeChar('2024', {
      choices: {
        ...makeChar('2024').choices,
        classes: [{ classId: wiz2024.id, level: 1, hpPerLevel: [6] }],
        inventory: [
          { id: 'i1', itemId: plate2024.id, name: plate2024.name, quantity: 1, equipped: true },
          { id: 'i2', itemId: bracers.id, name: bracers.name, quantity: 1, equipped: true, attuned: true },
          { id: 'i3', itemId: dart.id, name: dart.name, quantity: 5, equipped: true },
          { id: 'i4', itemId: glaive.id, name: glaive.name, quantity: 1, equipped: true },
        ],
      },
      state: {
        ...makeChar('2024').state,
        currency: { cp: 0, sp: 0, ep: 0, gp: 500, pp: 0 }, // 10 lb of coins
        customOverrides: { spellSaveDc: 19, spellAttackBonus: 11 },
      },
    });
    const wizSheet = computeCharacterSheet(armoredWiz, {
      ...EMPTY_COMPENDIUM_CONTEXT,
      classes: { [wiz2024.id]: wiz2024 },
      items: { [plate2024.id]: plate2024, [bracers.id]: bracers, [dart.id]: dart, [glaive.id]: glaive },
    });
    expect(wizSheet.armorClass.wearingNonProficientArmor).toBe(true);
    expect(wizSheet.armorClass.value).toBe(18); // Plate 18 ONLY — Bracers (+2) ignored while wearing armor!
    expect(wizSheet.saves.str.disadvantage).toBe(true);
    expect(wizSheet.saves.dex.disadvantage).toBe(true);
    expect(wizSheet.skills.athletics.disadvantage).toBe(true);
    expect(wizSheet.attacks.find((a) => a.id === 'i3')?.canChooseAbility).toBe(true); // Dart Finesse STR/DEX
    expect(wizSheet.attacks.find((a) => a.id === 'i3')?.attackDisadvantage).toBe(true);
    expect(wizSheet.attacks.find((a) => a.id === 'i4')?.range).toBe('10 ft.'); // Reach
    expect(wizSheet.spellcasting.primarySaveDc).toBe(19); // QuickEdit override honored
    expect(wizSheet.spellcasting.primaryAttackBonus).toBe(11);
    expect(wizSheet.encumbrance.totalWeight).toBeGreaterThanOrEqual(65 + 10); // Plate + coins

    // Stone of Good Luck +1 to saves, ability checks, skills, and Initiative
    const luckyChar = makeChar('2014', {
      choices: {
        ...makeChar('2014').choices,
        baseAbilities: { str: 10, dex: 12, con: 10, int: 10, wis: 10, cha: 10 },
        classes: [{ classId: 'fighter_phb', level: 1, hpPerLevel: [10] }],
        inventory: [
          { id: 's1', itemId: stone.id, name: stone.name, quantity: 1, equipped: true, attuned: true },
        ],
      },
    });
    const luckySheet = computeCharacterSheet(luckyChar, {
      ...EMPTY_COMPENDIUM_CONTEXT,
      classes: { fighter_phb: byId(classesBundle.classes, 'fighter_phb') },
      items: { [stone.id]: stone },
    });
    expect(luckySheet.saves.wis.bonus).toBe(1);
    expect(luckySheet.abilities.int.checkBonus).toBe(1);
    expect(luckySheet.skills.arcana.bonus).toBe(1);
    expect(luckySheet.initiative.bonus).toBe(2); // +1 DEX +1 Stone

    // Barbarian + Monk Unarmored Defense non-stacking (uses first taken class ONLY)
    const barb = byId(classesBundle.classes, 'barbarian_xphb');
    const monk = byId(classesBundle.classes, 'monk_xphb');
    const barbMonkSheet = computeCharacterSheet(
      makeChar('2024', {
        choices: {
          ...makeChar('2024').choices,
          baseAbilities: { str: 14, dex: 14, con: 12, int: 10, wis: 20, cha: 8 },
          classes: [
            { classId: barb.id, level: 1, hpPerLevel: [12] },
            { classId: monk.id, level: 1, hpPerLevel: [5] },
          ],
        },
      }),
      { ...EMPTY_COMPENDIUM_CONTEXT, classes: { [barb.id]: barb, [monk.id]: monk } },
    );
    expect(barbMonkSheet.armorClass.value).toBe(13); // 10 + 2 DEX + 1 CON (NOT Monk's 10 + 2 + 5 = 17!)

    // Rogue Slippery Mind + Reliable Talent
    const rogue2024 = byId(classesBundle.classes, 'rogue_xphb');
    const rogueSheet = computeCharacterSheet(
      makeChar('2024', {
        choices: {
          ...makeChar('2024').choices,
          classes: [{ classId: rogue2024.id, level: 15, hpPerLevel: Array(15).fill(5) }],
          selections: { [`class:skills:${rogue2024.id}`]: ['stealth', 'perception', 'acrobatics', 'sleightOfHand'] },
        },
      }),
      { ...EMPTY_COMPENDIUM_CONTEXT, classes: { [rogue2024.id]: rogue2024 } },
    );
    expect(rogueSheet.saves.wis.proficient).toBe(true);
    expect(rogueSheet.saves.cha.proficient).toBe(true);
    expect(rogueSheet.skills.stealth.minRoll).toBe(10);
    expect(rogueSheet.skills.arcana.minRoll).toBeUndefined();

    // 2014 Champion Remarkable Athlete + Improved/Superior Critical (19-20 / 18-20)
    const fighter2014 = byId(classesBundle.classes, 'fighter_phb');
    const champ2014 = byId(classesBundle.subclasses, 'champion_fighter_phb');
    const champSheet = computeCharacterSheet(
      makeChar('2014', {
        choices: {
          ...makeChar('2014').choices,
          baseAbilities: { str: 10, dex: 12, con: 10, int: 10, wis: 10, cha: 10 },
          classes: [{ classId: fighter2014.id, subclassId: champ2014.id, level: 7, hpPerLevel: Array(7).fill(6) }],
        },
      }),
      {
        ...EMPTY_COMPENDIUM_CONTEXT,
        classes: { [fighter2014.id]: fighter2014 },
        subclasses: { [champ2014.id]: champ2014 },
      },
    );
    // Lv 7 PB = 3 -> ceil(3/2) = +2 Remarkable Athlete on non-proficient Athletics & Initiative
    expect(champSheet.skills.athletics.bonus).toBe(2);
    expect(champSheet.initiative.bonus).toBe(3); // +1 DEX +2 RA
    expect(champSheet.attacks[0]?.critThreshold).toBe(19);
    expect(rollD20Check({ label: 'Crit 19', bonus: 5, critThreshold: 19, rng: () => 19 }).isCrit).toBe(true);
    expect(rollD20Check({ label: 'Normal 19', bonus: 5, critThreshold: 20, rng: () => 19 }).isCrit).toBe(false);

    // 2024 Bard Jack of All Trades: skills ONLY, NOT raw ability checks
    const bard2024 = byId(classesBundle.classes, 'bard_xphb');
    const bardSheet = computeCharacterSheet(
      makeChar('2024', {
        choices: {
          ...makeChar('2024').choices,
          baseAbilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 16 },
          classes: [{ classId: bard2024.id, level: 2, hpPerLevel: [8, 5] }],
        },
      }),
      { ...EMPTY_COMPENDIUM_CONTEXT, classes: { [bard2024.id]: bard2024 } },
    );
    expect(bardSheet.abilities.str.checkBonus).toBe(0);
    expect(bardSheet.skills.athletics.bonus).toBe(1);

    // 2024 Ranger Lv 6 Roving (+10 ft Speed)
    const ranger2024 = byId(classesBundle.classes, 'ranger_xphb');
    const rangerSheet = computeCharacterSheet(
      makeChar('2024', {
        choices: {
          ...makeChar('2024').choices,
          classes: [{ classId: ranger2024.id, level: 6, hpPerLevel: Array(6).fill(6) }],
        },
      }),
      { ...EMPTY_COMPENDIUM_CONTEXT, classes: { [ranger2024.id]: ranger2024 } },
    );
    expect(rangerSheet.speed.walk).toBe(40);

    // Dead character blocked from Short Rest; Temp HP non-stacking; Concentration DC & drop at 0 HP
    const deadState = { ...makeChar('2024').state, currentHp: 0, deathSaves: { successes: 0, failures: 3 }, lifeStatus: 'dead' as const };
    const srRes = applyShortRestToState(deadState, bardSheet, { 8: 1 });
    expect(srRes.blockedReason).toBeTruthy();
    expect(srRes.rolls).toHaveLength(0);

    const temp10 = setTempHpOnState(makeChar('2024').state, 10);
    expect(setTempHpOnState(temp10, 5).tempHp).toBe(10); // keeps higher
    expect(setTempHpOnState(temp10, 15).tempHp).toBe(15);
    expect(setTempHpOnState(temp10, 0).tempHp).toBe(0); // explicit clear

    const concState = {
      ...makeChar('2024').state,
      currentHp: 30,
      turnState: { concentratingSpell: 'Bless' },
    };
    const dmg24 = applyDamageWithOutcome(concState, 24, { maxHp: 30 });
    expect(dmg24.concentrationCheckDc).toBe(12); // floor(24 / 2) = 12
    expect(dmg24.nextState.turnState?.concentratingSpell).toBe('Bless');
    const dmgDrop = applyDamageWithOutcome(concState, 35, { maxHp: 30 });
    expect(dmgDrop.concentrationBroken).toBe(true);
    expect(dmgDrop.nextState.turnState?.concentratingSpell).toBeNull();
  });

  it('P0-3: EntryRenderer renders 5e.tools cell roll ranges and entry labels cleanly', () => {
    const confusion = byId(spellsList, 'confusion_phb');
    const deck = byId(itemsList, 'deck-of-illusions_dmg');
    const { container } = render(
      <EntryRenderer entries={[...confusion.entries, ...deck.entries]} />,
    );
    expect(container.textContent).toContain('2–6');
    expect(container.textContent).toContain('7–8');
    expect(container.textContent).toContain('9–10');
    expect(screen.getByText('Ace of hearts')).toBeTruthy();
  });
});
