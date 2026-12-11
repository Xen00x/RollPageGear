import { describe, expect, it } from 'vitest';
import {
  CharacterRecordSchema,
  type AbilityScoresRecord,
  type CompendiumBackground,
  type CompendiumClass,
  type CompendiumFeat,
  type CompendiumItem,
  type CompendiumSpecies,
  type CompendiumSpell,
  type CompendiumSubclass,
} from '@/db/schemas';
import { resolvePendingChoices } from '@/engine/choiceResolver';
import { EMPTY_COMPENDIUM_CONTEXT, type CompendiumContext } from '@/engine/compendiumContext';
import { computeCharacterSheet } from '@/engine/modifierPipeline';
import { createDemoDataset } from '@/etl/demoDataset';
import {
  adjustPointBuy,
  applyLevelUp,
  calculatePointBuySpent,
  canAdjustPointBuy,
  createEmptyWizardDraft,
  draftToPreviewCharacter,
  finalizeWizardDraft,
  getPointBuyCost,
  POINT_BUY_BUDGET,
  POINT_BUY_MAX,
  POINT_BUY_MIN,
  STANDARD_ARRAY,
  validateAbilityBonusAllocation,
} from '@/features/builder/builderEngine';

const DEMO = createDemoDataset();

function findClass(name: string, edition: '2014' | '2024'): CompendiumClass {
  const found = DEMO.classes.find((c) => c.name === name && c.edition === edition);
  if (!found) throw new Error(`Missing demo class ${name} (${edition})`);
  return found;
}

function findSubclass(name: string, edition: '2014' | '2024'): CompendiumSubclass {
  const found = DEMO.subclasses.find((s) => s.name === name && s.edition === edition);
  if (!found) throw new Error(`Missing demo subclass ${name} (${edition})`);
  return found;
}

function findSpecies(name: string, edition: '2014' | '2024'): CompendiumSpecies {
  const found = DEMO.species.find((s) => s.name === name && s.edition === edition);
  if (!found) throw new Error(`Missing demo species ${name} (${edition})`);
  return found;
}

function findBackground(name: string, edition: '2014' | '2024'): CompendiumBackground {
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

function findSpell(name: string, edition: '2014' | '2024'): CompendiumSpell {
  const found = DEMO.spells.find((s) => s.name === name && s.edition === edition);
  if (!found) throw new Error(`Missing demo spell ${name} (${edition})`);
  return found;
}

function buildContext(partial: Partial<CompendiumContext>): CompendiumContext {
  return {
    ...EMPTY_COMPENDIUM_CONTEXT,
    ...partial,
  };
}

describe('builderEngine', () => {
  describe('Point Buy & Standard Array', () => {
    it('exports Standard Array [15, 14, 13, 12, 10, 8] and Point Buy bounds', () => {
      expect(STANDARD_ARRAY).toEqual([15, 14, 13, 12, 10, 8]);
      expect(POINT_BUY_BUDGET).toBe(27);
      expect(POINT_BUY_MIN).toBe(8);
      expect(POINT_BUY_MAX).toBe(15);
    });

    it('returns exact D&D 5e Point Buy costs for scores 8..15', () => {
      expect(getPointBuyCost(8)).toBe(0);
      expect(getPointBuyCost(9)).toBe(1);
      expect(getPointBuyCost(10)).toBe(2);
      expect(getPointBuyCost(11)).toBe(3);
      expect(getPointBuyCost(12)).toBe(4);
      expect(getPointBuyCost(13)).toBe(5);
      expect(getPointBuyCost(14)).toBe(7);
      expect(getPointBuyCost(15)).toBe(9);
    });

    it('calculates total spent and enforces 8..15 bounds and 27-point budget', () => {
      const allEights: AbilityScoresRecord = { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 };
      expect(calculatePointBuySpent(allEights)).toBe(0);
      expect(canAdjustPointBuy(allEights, 'str', -1)).toBe(false);
      expect(canAdjustPointBuy(allEights, 'str', 1)).toBe(true);

      const standardArrayAsScores: AbilityScoresRecord = {
        str: 15,
        dex: 14,
        con: 13,
        int: 12,
        wis: 10,
        cha: 8,
      };
      // 9 + 7 + 5 + 4 + 2 + 0 = 27
      expect(calculatePointBuySpent(standardArrayAsScores)).toBe(27);
      expect(canAdjustPointBuy(standardArrayAsScores, 'cha', 1)).toBe(false);
      expect(canAdjustPointBuy(standardArrayAsScores, 'str', 1)).toBe(false);
      expect(canAdjustPointBuy(standardArrayAsScores, 'str', -1)).toBe(true);

      const maxTriple: AbilityScoresRecord = {
        str: 15,
        dex: 15,
        con: 15,
        int: 8,
        wis: 8,
        cha: 8,
      };
      expect(calculatePointBuySpent(maxTriple)).toBe(27);
      expect(canAdjustPointBuy(maxTriple, 'str', 1)).toBe(false);
      expect(canAdjustPointBuy(maxTriple, 'int', 1)).toBe(false);
    });

    it('adjustPointBuy returns updated copy when valid and unchanged copy when invalid', () => {
      const base: AbilityScoresRecord = { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 };
      const invalidUp = adjustPointBuy(base, 'cha', 1);
      expect(invalidUp).toEqual(base);
      expect(invalidUp).not.toBe(base);

      const validDown = adjustPointBuy(base, 'str', -1);
      expect(validDown.str).toBe(14);
      expect(base.str).toBe(15);
      expect(calculatePointBuySpent(validDown)).toBe(25);

      const validUpAfter = adjustPointBuy(validDown, 'cha', 1);
      expect(validUpAfter.cha).toBe(9);
      expect(calculatePointBuySpent(validUpAfter)).toBe(26);
    });
  });

  describe('validateAbilityBonusAllocation', () => {
    it('accepts valid +2/+1 and +1/+1/+1 allocations within 2024 background options', () => {
      expect(validateAbilityBonusAllocation(['str:+2', 'con:+1'], ['str', 'dex', 'con'])).toEqual({
        valid: true,
        totalPoints: 3,
      });

      expect(
        validateAbilityBonusAllocation(['str:+1', 'dex:+1', 'con:+1'], ['str', 'dex', 'con']),
      ).toEqual({
        valid: true,
        totalPoints: 3,
      });
    });

    it('rejects +3 on a single ability, duplicate abilities, disallowed options, and wrong totals', () => {
      const overMax = validateAbilityBonusAllocation(['str:+3'], ['str', 'dex', 'con']);
      expect(overMax.valid).toBe(false);

      const duplicate = validateAbilityBonusAllocation(
        ['str:+2', 'str:+1'],
        ['str', 'dex', 'con'],
      );
      expect(duplicate.valid).toBe(false);

      const disallowed = validateAbilityBonusAllocation(
        ['int:+2', 'con:+1'],
        ['str', 'dex', 'con'],
      );
      expect(disallowed.valid).toBe(false);

      const incomplete = validateAbilityBonusAllocation(['str:+2'], ['str', 'dex', 'con']);
      expect(incomplete.valid).toBe(false);
      expect(incomplete.totalPoints).toBe(2);
    });
  });

  describe('Wizard Draft -> Preview & Finalize', () => {
    it('creates an empty draft with all 8s in Point Buy mode (spent = 0, remaining = 27)', () => {
      const draft = createEmptyWizardDraft('2024');
      expect(draft.edition).toBe('2024');
      expect(draft.abilityGenMethod).toBe('pointBuy');
      expect(calculatePointBuySpent(draft.baseAbilities)).toBe(0);
    });

    it('finalizes a 2024 Human Fighter with equipped gear, Tough origin feat, and full HP', () => {
      const fighter2024 = findClass('Fighter', '2024');
      const human2024 = findSpecies('Human', '2024');
      const soldier2024 = findBackground('Soldier', '2024');
      const savageAttacker = findFeat('Savage Attacker', '2024');
      const tough = findFeat('Tough', '2024');
      const longsword = findItem('Longsword', '2024');
      const chainMail = findItem('Chain Mail', '2024');
      const shield = findItem('Shield', '2024');
      const potion = findItem('Potion of Healing', '2024');

      const ctx = buildContext({
        classes: { [fighter2024.id]: fighter2024 },
        species: human2024,
        backgrounds: undefined,
        background: soldier2024,
        feats: {
          [savageAttacker.id]: savageAttacker,
          [tough.id]: tough,
        },
        items: {
          [longsword.id]: longsword,
          [chainMail.id]: chainMail,
          [shield.id]: shield,
          [potion.id]: potion,
        },
      } as Partial<CompendiumContext>);

      const draft = createEmptyWizardDraft('2024');
      draft.name = 'Thorn Warden';
      draft.speciesId = human2024.id;
      draft.backgroundId = soldier2024.id;
      draft.classId = fighter2024.id;
      draft.baseAbilities = { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 };
      draft.selections = {
        'background:ability': ['str:+2', 'con:+1'], // CON becomes 15 (+2 mod)
        'species:originFeat': [tough.id],
        [`class:skills:${fighter2024.id}`]: ['athletics', 'perception'],
        [`${fighter2024.id}_fighting_style`]: ['Dueling'],
        [`${fighter2024.id}_weapon_mastery_1`]: ['Longsword', 'Greatsword', 'Longbow'],
      };
      draft.starterItemIds = [longsword.id, chainMail.id, shield.id, potion.id];

      const preview = draftToPreviewCharacter(draft, ctx);
      expect(preview.choices.classes[0]?.hpPerLevel).toEqual([10]);
      expect(resolvePendingChoices(preview, ctx)).toHaveLength(0);

      const finalized = finalizeWizardDraft(draft, ctx, 'char_fighter_1');
      expect(CharacterRecordSchema.safeParse(finalized).success).toBe(true);
      expect(finalized.id).toBe('char_fighter_1');
      expect(finalized.name).toBe('Thorn Warden');

      // Fighter L1: d10 (10) + CON mod (+2 from 15) + Tough (+2) = 14 HP
      expect(finalized.state.currentHp).toBe(14);

      const longswordEntry = finalized.choices.inventory.find((e) => e.itemId === longsword.id);
      const chainMailEntry = finalized.choices.inventory.find((e) => e.itemId === chainMail.id);
      const shieldEntry = finalized.choices.inventory.find((e) => e.itemId === shield.id);
      const potionEntry = finalized.choices.inventory.find((e) => e.itemId === potion.id);
      expect(longswordEntry?.equipped).toBe(true);
      expect(chainMailEntry?.equipped).toBe(true);
      expect(shieldEntry?.equipped).toBe(true);
      expect(potionEntry?.equipped).toBe(false);

      const sheet = computeCharacterSheet(finalized, ctx);
      expect(sheet.armorClass.value).toBe(18); // Chain Mail 16 + Shield 2
      expect(sheet.maxHp.value).toBe(14);
    });

    it('finalizes a 2014 Elf Wizard with prepared spells and racial +2 DEX', () => {
      const wizard2014 = findClass('Wizard', '2014');
      const elf2014 = findSpecies('Elf', '2014');
      const sage2014 = findBackground('Sage', '2014');
      const staff = findItem('Quarterstaff', '2014');
      const fireBolt = findSpell('Fire Bolt', '2014');
      const magicMissile = findSpell('Magic Missile', '2014');
      const shieldSpell = findSpell('Shield', '2014');

      const ctx = buildContext({
        classes: { [wizard2014.id]: wizard2014 },
        species: elf2014,
        background: sage2014,
        items: { [staff.id]: staff },
        spells: {
          [fireBolt.id]: fireBolt,
          [magicMissile.id]: magicMissile,
          [shieldSpell.id]: shieldSpell,
        },
      });

      const draft = createEmptyWizardDraft('2014');
      draft.name = 'Aelin';
      draft.speciesId = elf2014.id;
      draft.backgroundId = sage2014.id;
      draft.classId = wizard2014.id;
      draft.baseAbilities = { str: 8, dex: 14, con: 14, int: 15, wis: 12, cha: 10 };
      draft.selections = {
        [`class:skills:${wizard2014.id}`]: ['arcana', 'investigation'],
      };
      draft.preparedSpellIds = [fireBolt.id, magicMissile.id, shieldSpell.id];
      draft.starterItemIds = [staff.id];

      const finalized = finalizeWizardDraft(draft, ctx, 'char_wiz_2014');
      expect(CharacterRecordSchema.safeParse(finalized).success).toBe(true);
      // Wizard L1: d6 (6) + CON mod (+2) = 8
      expect(finalized.state.currentHp).toBe(8);
      expect(finalized.choices.preparedSpellIds).toEqual([
        fireBolt.id,
        magicMissile.id,
        shieldSpell.id,
      ]);

      const sheet = computeCharacterSheet(finalized, ctx);
      expect(sheet.abilities.dex.score).toBe(16); // Elf +2 DEX
      expect(sheet.maxHp.value).toBe(8);
      expect(sheet.spellcasting.casterLevel).toBe(1);
    });
  });

  describe('applyLevelUp', () => {
    it('applies single-class fixed and rolled HP level-ups without mutating input', () => {
      const fighter2024 = findClass('Fighter', '2024');
      const human2024 = findSpecies('Human', '2024');
      const soldier2024 = findBackground('Soldier', '2024');
      const savageAttacker = findFeat('Savage Attacker', '2024');

      const ctx = buildContext({
        classes: { [fighter2024.id]: fighter2024 },
        species: human2024,
        background: soldier2024,
        feats: { [savageAttacker.id]: savageAttacker },
      });

      const draft = createEmptyWizardDraft('2024');
      draft.name = 'Val';
      draft.speciesId = human2024.id;
      draft.backgroundId = soldier2024.id;
      draft.classId = fighter2024.id;
      draft.baseAbilities = { str: 15, dex: 12, con: 14, int: 8, wis: 13, cha: 10 };
      draft.selections = {
        'background:ability': ['str:+2', 'con:+1'], // CON 15 (+2)
        [`class:skills:${fighter2024.id}`]: ['athletics', 'perception'],
        [`${fighter2024.id}_fighting_style`]: ['Defense'],
        [`${fighter2024.id}_weapon_mastery_1`]: ['Longsword', 'Longbow', 'Dagger'],
      };

      const lvl1 = finalizeWizardDraft(draft, ctx, 'char_lvl_1');
      expect(lvl1.state.currentHp).toBe(12); // 10 + 2

      // Fixed HP level 2: +6 + 2 CON = +8 -> 20 HP
      const lvl2 = applyLevelUp(
        lvl1,
        {
          classId: fighter2024.id,
          isNewClass: false,
          hpGainRaw: 6,
          featureSelections: {},
          newlyPreparedSpellIds: [],
        },
        ctx,
      );

      expect(lvl1.choices.classes[0]?.level).toBe(1);
      expect(lvl1.revision).toBe(1);

      expect(lvl2.revision).toBe(2);
      expect(lvl2.updatedAt).toBeGreaterThan(lvl1.updatedAt);
      expect(lvl2.choices.classes[0]?.level).toBe(2);
      expect(lvl2.choices.classes[0]?.hpPerLevel).toEqual([10, 6]);
      expect(lvl2.state.currentHp).toBe(20);
      expect(computeCharacterSheet(lvl2, ctx).maxHp.value).toBe(20);

      // Rolled HP mode level 3 with roll = 9 -> +9 + 2 CON = +11 -> 31 HP
      const lvl2Rolled = {
        ...lvl2,
        rulesConfig: { ...lvl2.rulesConfig, hpMode: 'rolled' as const },
      };
      const champion = findSubclass('Champion', '2024');
      const ctxWithSub = buildContext({
        ...ctx,
        subclasses: { [champion.id]: champion },
      });

      const lvl3 = applyLevelUp(
        lvl2Rolled,
        {
          classId: fighter2024.id,
          isNewClass: false,
          hpGainRaw: 9,
          subclassId: champion.id,
          featureSelections: {},
          newlyPreparedSpellIds: [],
        },
        ctxWithSub,
      );

      expect(lvl3.choices.classes[0]?.level).toBe(3);
      expect(lvl3.choices.classes[0]?.subclassId).toBe(champion.id);
      expect(lvl3.choices.classes[0]?.hpPerLevel).toEqual([10, 6, 9]);
      expect(lvl3.state.currentHp).toBe(31);
      const sheet3 = computeCharacterSheet(lvl3, ctxWithSub);
      expect(sheet3.maxHp.value).toBe(31);
      // Champion 2024 Remarkable Athlete grants advantage on Initiative
      expect(sheet3.initiative.advantage).toBe(true);
    });

    it('updates maxHp and currentHp retroactively when ASI increases CON modifier', () => {
      const fighter2024 = findClass('Fighter', '2024');
      const champion = findSubclass('Champion', '2024');
      const human2024 = findSpecies('Human', '2024');
      const soldier2024 = findBackground('Soldier', '2024');
      const savageAttacker = findFeat('Savage Attacker', '2024');

      const ctx = buildContext({
        classes: { [fighter2024.id]: fighter2024 },
        subclasses: { [champion.id]: champion },
        species: human2024,
        background: soldier2024,
        feats: { [savageAttacker.id]: savageAttacker },
      });

      const draft = createEmptyWizardDraft('2024');
      draft.name = 'Connor';
      draft.speciesId = human2024.id;
      draft.backgroundId = soldier2024.id;
      draft.classId = fighter2024.id;
      draft.baseAbilities = { str: 15, dex: 12, con: 14, int: 8, wis: 13, cha: 10 }; // CON 14 (+2)
      draft.selections = {
        'background:ability': ['str:+2', 'dex:+1'],
        'species:originFeat': [savageAttacker.id],
        [`class:skills:${fighter2024.id}`]: ['athletics', 'perception'],
        [`${fighter2024.id}_fighting_style`]: ['Dueling'],
        [`${fighter2024.id}_weapon_mastery_1`]: ['Longsword', 'Longbow', 'Dagger'],
      };

      const lvl1 = finalizeWizardDraft(draft, ctx);
      const lvl2 = applyLevelUp(
        lvl1,
        { classId: fighter2024.id, isNewClass: false, hpGainRaw: 6, featureSelections: {}, newlyPreparedSpellIds: [] },
        ctx,
      );
      const lvl3 = applyLevelUp(
        lvl2,
        {
          classId: fighter2024.id,
          isNewClass: false,
          hpGainRaw: 6,
          subclassId: champion.id,
          featureSelections: {},
          newlyPreparedSpellIds: [],
        },
        ctx,
      );
      // Level 3 maxHp: (10+2) + (6+2)*2 = 28
      expect(lvl3.state.currentHp).toBe(28);

      // Level 4 ASI: +2 CON -> CON becomes 16 (+3 mod)
      // New maxHp: (10+3) + (6+3)*3 = 13 + 27 = 40 (+12 delta over 28!)
      const lvl4 = applyLevelUp(
        lvl3,
        {
          classId: fighter2024.id,
          isNewClass: false,
          hpGainRaw: 6,
          asiChoice: { mode: 'asi', deltas: [{ ability: 'con', amount: 2 }] },
          featureSelections: {},
          newlyPreparedSpellIds: [],
        },
        ctx,
      );

      expect(lvl4.choices.selections[`asi:${fighter2024.id}:4`]).toEqual(['con:+2']);
      const sheet4 = computeCharacterSheet(lvl4, ctx);
      expect(sheet4.abilities.con.score).toBe(16);
      expect(sheet4.abilities.con.modifier).toBe(3);
      expect(sheet4.maxHp.value).toBe(40);
      expect(lvl4.state.currentHp).toBe(40);
    });

    it('applies Feat + feat_ability on ASI level and merges new prepared spells', () => {
      const wizard2024 = findClass('Wizard', '2024');
      const evoker2024 = findSubclass('Evoker', '2024');
      const elf2024 = findSpecies('Elf', '2024');
      const sage2024 = findBackground('Sage', '2024');
      const magicInitWiz = findFeat('Magic Initiate (Wizard)', '2024');
      const warCaster = findFeat('War Caster', '2024');
      const fireBolt = findSpell('Fire Bolt', '2024');
      const shieldSpell = findSpell('Shield', '2024');
      const fireball = findSpell('Fireball', '2024');

      const ctx = buildContext({
        classes: { [wizard2024.id]: wizard2024 },
        subclasses: { [evoker2024.id]: evoker2024 },
        species: elf2024,
        background: sage2024,
        feats: {
          [magicInitWiz.id]: magicInitWiz,
          [warCaster.id]: warCaster,
        },
        spells: {
          [fireBolt.id]: fireBolt,
          [shieldSpell.id]: shieldSpell,
          [fireball.id]: fireball,
        },
      });

      const draft = createEmptyWizardDraft('2024');
      draft.name = 'Lyra';
      draft.speciesId = elf2024.id;
      draft.backgroundId = sage2024.id;
      draft.classId = wizard2024.id;
      draft.baseAbilities = { str: 8, dex: 14, con: 14, int: 15, wis: 12, cha: 10 };
      draft.selections = {
        'background:ability': ['int:+2', 'con:+1'], // INT 17, CON 15
        [`class:skills:${wizard2024.id}`]: ['arcana', 'history'],
      };
      draft.preparedSpellIds = [fireBolt.id, shieldSpell.id];

      const lvl1 = finalizeWizardDraft(draft, ctx);
      const lvl2 = applyLevelUp(
        lvl1,
        { classId: wizard2024.id, isNewClass: false, hpGainRaw: 4, featureSelections: {}, newlyPreparedSpellIds: [] },
        ctx,
      );
      const lvl3 = applyLevelUp(
        lvl2,
        {
          classId: wizard2024.id,
          isNewClass: false,
          hpGainRaw: 4,
          subclassId: evoker2024.id,
          featureSelections: {},
          newlyPreparedSpellIds: [],
        },
        ctx,
      );

      // Level 4: War Caster + int:+1 -> INT becomes 18 (+4 mod) + newly prepared Fireball (deduped with shieldSpell)
      const lvl4 = applyLevelUp(
        lvl3,
        {
          classId: wizard2024.id,
          isNewClass: false,
          hpGainRaw: 4,
          asiChoice: { mode: 'feat', featId: warCaster.id, featAbility: 'int' },
          featureSelections: {},
          newlyPreparedSpellIds: [shieldSpell.id, fireball.id],
        },
        ctx,
      );

      expect(lvl4.choices.selections[`asi:${wizard2024.id}:4`]).toEqual([`feat:${warCaster.id}`]);
      expect(lvl4.choices.selections[`feat_ability:${warCaster.id}`]).toEqual(['int:+1']);
      expect(lvl4.choices.preparedSpellIds).toEqual([fireBolt.id, shieldSpell.id, fireball.id]);

      const sheet4 = computeCharacterSheet(lvl4, ctx);
      expect(sheet4.abilities.int.score).toBe(18);
      expect(sheet4.abilities.int.modifier).toBe(4);
      // War Caster grants Advantage on CON concentration saves, not general CON save, check DC: 8 + 2 PB + 4 INT = 14
      expect(sheet4.spellcasting.primarySaveDc).toBe(14);
    });

    it('supports multiclassing into a 2nd class and merges featureSelections', () => {
      const fighter2024 = findClass('Fighter', '2024');
      const rogue2024 = findClass('Rogue', '2024');
      const human2024 = findSpecies('Human', '2024');
      const soldier2024 = findBackground('Soldier', '2024');
      const savageAttacker = findFeat('Savage Attacker', '2024');

      const ctx = buildContext({
        classes: {
          [fighter2024.id]: fighter2024,
          [rogue2024.id]: rogue2024,
        },
        species: human2024,
        background: soldier2024,
        feats: { [savageAttacker.id]: savageAttacker },
      });

      const draft = createEmptyWizardDraft('2024');
      draft.name = 'Shadowblade';
      draft.speciesId = human2024.id;
      draft.backgroundId = soldier2024.id;
      draft.classId = fighter2024.id;
      draft.baseAbilities = { str: 13, dex: 15, con: 14, int: 8, wis: 12, cha: 10 };
      draft.selections = {
        'background:ability': ['dex:+2', 'con:+1'],
        'species:originFeat': [savageAttacker.id],
        [`class:skills:${fighter2024.id}`]: ['athletics', 'perception'],
        [`${fighter2024.id}_fighting_style`]: ['Dueling'],
        [`${fighter2024.id}_weapon_mastery_1`]: ['Rapier', 'Dagger', 'Shortbow'],
      };

      const fighter1 = finalizeWizardDraft(draft, ctx);
      expect(fighter1.state.currentHp).toBe(12); // d10 + 2 CON

      // Multiclass into Rogue 1 (d8 fixed avg = 5 + 2 CON = +7 HP -> 19 HP)
      const fighter1Rogue1 = applyLevelUp(
        fighter1,
        {
          classId: rogue2024.id,
          isNewClass: true,
          hpGainRaw: 5,
          featureSelections: {
            [`class:mc_skills:${rogue2024.id}`]: ['stealth'],
            [`${rogue2024.id}_expertise_1`]: ['athletics', 'perception'],
            [`${rogue2024.id}_weapon_mastery_1`]: ['Rapier', 'Dagger'],
          },
          newlyPreparedSpellIds: [],
        },
        ctx,
      );

      expect(fighter1Rogue1.choices.classes).toHaveLength(2);
      expect(fighter1Rogue1.choices.classes[1]).toEqual({
        classId: rogue2024.id,
        level: 1,
        hpPerLevel: [5],
      });
      expect(fighter1Rogue1.state.currentHp).toBe(19);

      const sheet = computeCharacterSheet(fighter1Rogue1, ctx);
      expect(sheet.totalLevel).toBe(2);
      expect(sheet.maxHp.value).toBe(19);
      expect(sheet.hitDice).toEqual([
        { die: 8, total: 1, used: 0, remaining: 1 },
        { die: 10, total: 1, used: 0, remaining: 1 },
      ]);
      expect(sheet.skills.athletics.proficiencyLevel).toBe('expertise');
      expect(resolvePendingChoices(fighter1Rogue1, ctx)).toHaveLength(0);
    });
  });
});
