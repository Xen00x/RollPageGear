import 'fake-indexeddb/auto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createCompendiumDb } from '@/db/compendiumDb';
import type {
  CharacterRecord,
  ClassesChunk,
  CompendiumBackground,
  CompendiumFeat,
  CompendiumItem,
  CompendiumRule,
  CompendiumSpecies,
  CompendiumSpell,
} from '@/db/schemas';
import { resolvePendingChoices } from '@/engine/choiceResolver';
import { loadCompendiumContext } from '@/engine/compendiumContext';
import { computeCharacterSheet, type ComputedCharacterSheet } from '@/engine/modifierPipeline';
import { createDemoDataset } from '@/etl/demoDataset';
import {
  createFighter2024Preset,
  createSampleWizard17Preset,
  createSampleBard7Preset,
  createWizard2014Preset,
} from '@/__tests__/fixtures/demoCharacters';
import {
  applyDamageToState,
  applyDamageWithOutcome,
  applyHealingToState,
  applyLongRestToState,
  applyShortRestToState,
  setDeathSavesOnState,
  setTempHpOnState,
} from '@/features/sheet/restAndHp';

function makeState(
  overrides: Partial<CharacterRecord['state']> = {},
): CharacterRecord['state'] {
  return {
    currentHp: 30,
    tempHp: 0,
    usedSpellSlots: {},
    hitDiceUsed: {},
    deathSaves: { successes: 0, failures: 0 },
    activeConditions: [],
    activeToggles: [],
    currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
    customOverrides: {},
    ...overrides,
  };
}

function makeSheet(options: {
  edition?: '2014' | '2024';
  maxHp?: number;
  conMod?: number;
  hitDice?: ComputedCharacterSheet['hitDice'];
  pactSlots?: ComputedCharacterSheet['spellcasting']['pactSlots'];
  resources?: ComputedCharacterSheet['resources'];
  rulesMode?: ComputedCharacterSheet['rulesMode'];
  hasResourceful?: boolean;
} = {}): ComputedCharacterSheet {
  const baseAbilities = {
    str: { key: 'str', score: 10, modifier: 0, base: 10, checkBonus: 0, checkDisadvantage: false, sources: [] },
    dex: { key: 'dex', score: 10, modifier: 0, base: 10, checkBonus: 0, checkDisadvantage: false, sources: [] },
    con: {
      key: 'con',
      score: 10 + (options.conMod ?? 2) * 2,
      modifier: options.conMod ?? 2,
      base: 10,
      checkBonus: options.conMod ?? 2,
      checkDisadvantage: false,
      sources: [],
    },
    int: { key: 'int', score: 10, modifier: 0, base: 10, checkBonus: 0, checkDisadvantage: false, sources: [] },
    wis: { key: 'wis', score: 10, modifier: 0, base: 10, checkBonus: 0, checkDisadvantage: false, sources: [] },
    cha: { key: 'cha', score: 10, modifier: 0, base: 10, checkBonus: 0, checkDisadvantage: false, sources: [] },
  } as ComputedCharacterSheet['abilities'];

  return {
    edition: options.edition ?? '2024',
    rulesMode: options.rulesMode ?? 'strict',
    isDraft: false,
    lifeStatus: 'alive',
    hasResourceful: options.hasResourceful ?? false,
    totalLevel: 5,
    proficiencyBonus: 3,
    abilities: baseAbilities,
    saves: {} as ComputedCharacterSheet['saves'],
    skills: {} as ComputedCharacterSheet['skills'],
    passivePerception: 10,
    passiveInvestigation: 10,
    passiveInsight: 10,
    armorClass: { value: 16, stealthDisadvantage: false, sources: [] },
    maxHp: { value: options.maxHp ?? 44, sources: [] },
    hitDice: options.hitDice ?? [{ die: 10, total: 5, used: 0, remaining: 5 }],
    initiative: { bonus: 0, advantage: false, sources: [] },
    speed: { walk: 30, sources: [] },
    attacks: [],
    spellcasting: {
      casterLevel: 0,
      slots: [],
      pactSlots: options.pactSlots ?? null,
      classes: [],
      primarySaveDc: null,
      primaryAttackBonus: null,
    },
    resistances: [],
    immunities: [],
    resources: options.resources ?? [],
    proficiencies: {
      armor: [],
      weapons: [],
      tools: [],
      languages: [],
    },
    activeConditions: [],
    exhaustionLevel: 0,
    exhaustionPenalty: 0,
    encumbrance: { totalWeight: 0, carryCapacity: 150 },
    attunement: { used: 0, max: 3 },
  };
}

describe('restAndHp', () => {
  describe('applyDamageToState', () => {
    it('absorbs damage with tempHp first and subtracts remainder from currentHp', () => {
      const state = makeState({ currentHp: 25, tempHp: 8 });
      const next = applyDamageToState(state, 13);
      expect(next.tempHp).toBe(0);
      expect(next.currentHp).toBe(20);
    });

    it('absorbs damage completely within tempHp without touching currentHp', () => {
      const state = makeState({ currentHp: 25, tempHp: 10 });
      const next = applyDamageToState(state, 6);
      expect(next.tempHp).toBe(4);
      expect(next.currentHp).toBe(25);
    });

    it('clamps currentHp to >= 0 when damage exceeds total HP + tempHp', () => {
      const state = makeState({ currentHp: 12, tempHp: 5 });
      const next = applyDamageToState(state, 50);
      expect(next.tempHp).toBe(0);
      expect(next.currentHp).toBe(0);
    });
  });

  describe('applyHealingToState & setTempHpOnState', () => {
    it('heals currentHp clamped at maxHp and resets deathSaves', () => {
      const state = makeState({
        currentHp: 0,
        deathSaves: { successes: 2, failures: 1 },
      });
      const next = applyHealingToState(state, 15, 40);
      expect(next.currentHp).toBe(15);
      expect(next.deathSaves).toEqual({ successes: 0, failures: 0 });

      const capped = applyHealingToState(next, 100, 40);
      expect(capped.currentHp).toBe(40);
    });

    it('does not reset deathSaves when healing amount is 0', () => {
      const state = makeState({
        currentHp: 0,
        deathSaves: { successes: 1, failures: 2 },
      });
      const next = applyHealingToState(state, 0, 40);
      expect(next.deathSaves).toEqual({ successes: 1, failures: 2 });
    });

    it('sets tempHp and clamps negative values to 0', () => {
      const state = makeState({ tempHp: 5 });
      expect(setTempHpOnState(state, 12).tempHp).toBe(12);
      expect(setTempHpOnState(state, -4).tempHp).toBe(0);
    });
  });

  describe('applyShortRestToState', () => {
    it('rolls spent Hit Dice + CON mod, increments hitDiceUsed, clamps at maxHp, and resets deathSaves', () => {
      const state = makeState({
        currentHp: 0,
        hitDiceUsed: { '10': 1 },
        deathSaves: { successes: 1, failures: 2 },
      });
      const sheet = makeSheet({
        maxHp: 35,
        conMod: 3,
        hitDice: [{ die: 10, total: 5, used: 1, remaining: 4 }],
      });

      const rollsSeq = [6, 9];
      let idx = 0;
      const rng = (): number => rollsSeq[idx++] ?? 1;

      const result = applyShortRestToState(state, sheet, { 10: 2 }, rng);
      expect(result.rolls).toEqual([
        { die: 10, rolled: 6, conMod: 3, healed: 9 },
        { die: 10, rolled: 9, conMod: 3, healed: 12 },
      ]);
      expect(result.totalHealed).toBe(21);
      expect(result.nextState.currentHp).toBe(21);
      expect(result.nextState.hitDiceUsed['10']).toBe(3);
      expect(result.nextState.deathSaves).toEqual({ successes: 0, failures: 0 });
      expect(result.pactRestored).toBe(false);
    });

    it('guarantees minimum 1 HP healed per Hit Die when rolled + conMod <= 0', () => {
      const state = makeState({ currentHp: 5 });
      const sheet = makeSheet({
        maxHp: 30,
        conMod: -3,
        hitDice: [{ die: 6, total: 3, used: 0, remaining: 3 }],
      });

      const result = applyShortRestToState(state, sheet, { 6: 2 }, () => 1);
      expect(result.rolls).toEqual([
        { die: 6, rolled: 1, conMod: -3, healed: 1 },
        { die: 6, rolled: 1, conMod: -3, healed: 1 },
      ]);
      expect(result.totalHealed).toBe(2);
      expect(result.nextState.currentHp).toBe(7);
    });

    it('restores Pact Magic slots while preserving standard spell slots', () => {
      const state = makeState({
        currentHp: 20,
        usedSpellSlots: { '1': 2, pact: 2 },
      });
      const sheet = makeSheet({
        maxHp: 40,
        conMod: 2,
        hitDice: [{ die: 8, total: 5, used: 0, remaining: 5 }],
        pactSlots: { count: 2, slotLevel: 3, used: 2, remaining: 0 },
      });

      const result = applyShortRestToState(state, sheet, {}, () => 4);
      expect(result.pactRestored).toBe(true);
      expect(result.nextState.usedSpellSlots['pact']).toBe(0);
      expect(result.nextState.usedSpellSlots['1']).toBe(2);
    });

    it('recovers only 1 expended use on Short Rest for 2024 Fighter Second Wind (0/2 -> 1/2 -> 2/2) and all on Long Rest', () => {
      const state0 = makeState({
        resourceUses: { second_wind: 2, action_surge: 1 },
      });
      const sheet0 = makeSheet({
        edition: '2024',
        resources: [
          {
            id: 'second_wind',
            name: 'Second Wind',
            max: 2,
            used: 2,
            remaining: 0,
            recharge: 'short',
            shortRestRecover: 1,
            sourceLabel: 'Fighter',
          },
          {
            id: 'action_surge',
            name: 'Action Surge',
            max: 1,
            used: 1,
            remaining: 0,
            recharge: 'short',
            sourceLabel: 'Fighter',
          },
        ],
      });

      // First Short Rest: Second Wind 0/2 -> 1/2 (used: 2 -> 1), Action Surge 0/1 -> 1/1
      const afterShort1 = applyShortRestToState(state0, sheet0, {});
      expect(afterShort1.nextState.resourceUses?.second_wind).toBe(1);
      expect(afterShort1.nextState.resourceUses?.action_surge).toBe(0);

      // Second Short Rest: Second Wind 1/2 -> 2/2 (used: 1 -> 0)
      const sheet1 = makeSheet({
        edition: '2024',
        resources: [
          {
            id: 'second_wind',
            name: 'Second Wind',
            max: 2,
            used: 1,
            remaining: 1,
            recharge: 'short',
            shortRestRecover: 1,
            sourceLabel: 'Fighter',
          },
        ],
      });
      const afterShort2 = applyShortRestToState(afterShort1.nextState, sheet1, {});
      expect(afterShort2.nextState.resourceUses?.second_wind).toBe(0);

      // Long Rest from 0/2 recovers all expended uses (used -> 0)
      const afterLong = applyLongRestToState(state0, sheet0);
      expect(afterLong.nextState.resourceUses).toEqual({});
    });

    it('resets short-rest resources while preserving long-rest resources', () => {
      const state = makeState({
        resourceUses: {
          bardic_inspiration: 4,
          universal_speech: 1,
        },
      });
      const sheet = makeSheet({
        resources: [
          {
            id: 'bardic_inspiration',
            name: 'Bardic Inspiration',
            max: 5,
            used: 4,
            remaining: 1,
            recharge: 'short',
            die: 'd8',
            sourceLabel: 'Bard',
          },
          {
            id: 'universal_speech',
            name: 'Universal Speech',
            max: 1,
            used: 1,
            remaining: 0,
            recharge: 'long',
            sourceLabel: 'College of Eloquence',
          },
        ],
      });

      const result = applyShortRestToState(state, sheet, {}, () => 4);
      expect(result.nextState.resourceUses?.['bardic_inspiration']).toBe(0);
      expect(result.nextState.resourceUses?.['universal_speech']).toBe(1);
    });
  });

  describe('applyLongRestToState', () => {
    it('restores full HP, clears tempHp/slots/deathSaves, recovers half Hit Dice in 2014 (largest first), and reduces exhaustion', () => {
      const state = makeState({
        currentHp: 12,
        tempHp: 7,
        usedSpellSlots: { '1': 3, '3': 1, pact: 2 },
        hitDiceUsed: { '12': 2, '6': 2 },
        deathSaves: { successes: 2, failures: 1 },
        activeConditions: ['poisoned', 'exhaustion:3'],
      });
      const sheet = makeSheet({
        edition: '2014',
        maxHp: 50,
        hitDice: [
          { die: 6, total: 3, used: 2, remaining: 1 },
          { die: 12, total: 3, used: 2, remaining: 1 },
        ],
      });

      const result = applyLongRestToState(state, sheet);
      // 2014: Total Hit Dice = 6 -> half = 3 restored; largest first: 2 from d12, 1 from d6
      expect(result.hpRestored).toBe(38);
      expect(result.hitDiceRestored).toBe(3);
      expect(result.exhaustionReduced).toBe(true);
      expect(result.nextState.currentHp).toBe(50);
      expect(result.nextState.tempHp).toBe(0);
      expect(result.nextState.usedSpellSlots).toEqual({});
      expect(result.nextState.deathSaves).toEqual({ successes: 0, failures: 0 });
      expect(result.nextState.hitDiceUsed['12']).toBe(0);
      expect(result.nextState.hitDiceUsed['6']).toBe(1);
      expect(result.nextState.activeConditions).toEqual(['poisoned', 'exhaustion:2']);
    });

    it('recovers ALL spent Hit Dice on Long Rest under 2024 (SRD 5.2) rules', () => {
      const state = makeState({
        currentHp: 12,
        hitDiceUsed: { '12': 2, '6': 2 },
      });
      const sheet = makeSheet({
        edition: '2024',
        maxHp: 50,
        hitDice: [
          { die: 6, total: 3, used: 2, remaining: 1 },
          { die: 12, total: 3, used: 2, remaining: 1 },
        ],
      });
      const result = applyLongRestToState(state, sheet);
      expect(result.hitDiceRestored).toBe(4);
      expect(result.nextState.hitDiceUsed['12']).toBe(0);
      expect(result.nextState.hitDiceUsed['6']).toBe(0);
    });

    it('restores at least 1 Hit Die at level 1 and removes exhaustion:1 / plain exhaustion', () => {
      const state = makeState({
        currentHp: 5,
        hitDiceUsed: { '8': 1 },
        activeConditions: ['exhaustion'],
      });
      const sheet = makeSheet({
        maxHp: 10,
        hitDice: [{ die: 8, total: 1, used: 1, remaining: 0 }],
      });

      const result = applyLongRestToState(state, sheet);
      expect(result.hitDiceRestored).toBe(1);
      expect(result.nextState.hitDiceUsed['8']).toBe(0);
      expect(result.exhaustionReduced).toBe(true);
      expect(result.nextState.activeConditions).toEqual([]);
    });

    it('resets all resourceUses on Long Rest', () => {
      const state = makeState({
        currentHp: 40,
        resourceUses: {
          bardic_inspiration: 3,
          universal_speech: 1,
        },
      });
      const sheet = makeSheet({ maxHp: 59 });

      const result = applyLongRestToState(state, sheet);
      expect(result.nextState.resourceUses).toEqual({});
    });
  });

  describe('demoCharacters presets', () => {
    it('creates 2024 Fighter and 2014 Wizard presets with 0 pending choices against demo compendium', async () => {
      const db = createCompendiumDb(`test_demo_presets_${Date.now()}`);
      const dataset = createDemoDataset();
      await db.classes.bulkPut(dataset.classes);
      await db.subclasses.bulkPut(dataset.subclasses);
      await db.species.bulkPut(dataset.species);
      await db.backgrounds.bulkPut(dataset.backgrounds);
      await db.feats.bulkPut(dataset.feats);
      await db.items.bulkPut(dataset.items);
      await db.spells.bulkPut(dataset.spells);
      await db.rules.bulkPut(dataset.rules);

      const fighter = createFighter2024Preset();
      const fighterCtx = await loadCompendiumContext(fighter, db);
      const fighterPending = resolvePendingChoices(fighter, fighterCtx);
      const fighterSheet = computeCharacterSheet(fighter, fighterCtx);

      expect(fighterPending).toEqual([]);
      expect(fighterSheet.totalLevel).toBe(5);
      expect(fighterSheet.maxHp.value).toBe(59);
      expect(fighterSheet.attacks.some((a) => a.name === 'Longsword')).toBe(true);

      const wizard = createWizard2014Preset();
      const wizardCtx = await loadCompendiumContext(wizard, db);
      const wizardPending = resolvePendingChoices(wizard, wizardCtx);
      const wizardSheet = computeCharacterSheet(wizard, wizardCtx);

      expect(wizardPending).toEqual([]);
      expect(wizardSheet.totalLevel).toBe(5);
      expect(wizardSheet.maxHp.value).toBe(32);
      expect(wizardSheet.spellcasting.slots.length).toBe(3);

      await db.delete();
    });
  });

  describe('Level 7 Eloquence Bard RAW Verification', () => {
    it('computes every RAW stat, skill, save, attack, spell slot, resource, and 0 pending choices', async () => {
      const db = createCompendiumDb(`test_sample_bard7_${Date.now()}`);
      const dataset = createDemoDataset();
      await Promise.all([
        db.classes.bulkPut(dataset.classes),
        db.subclasses.bulkPut(dataset.subclasses),
        db.species.bulkPut(dataset.species),
        db.backgrounds.bulkPut(dataset.backgrounds),
        db.feats.bulkPut(dataset.feats),
        db.items.bulkPut(dataset.items),
        db.spells.bulkPut(dataset.spells),
        db.rules.bulkPut(dataset.rules),
      ]);

      const bard = createSampleBard7Preset();
      const ctx = await loadCompendiumContext(bard, db);
      const pending = resolvePendingChoices(bard, ctx);
      const sheet = computeCharacterSheet(bard, ctx);

      expect(pending).toHaveLength(0);
      expect(sheet.totalLevel).toBe(7);
      expect(sheet.proficiencyBonus).toBe(3);

      // Abilities (+1 Human to all, +2 CHA ASI at Lv 4)
      expect(sheet.abilities.str.score).toBe(10);
      expect(sheet.abilities.str.modifier).toBe(0);
      expect(sheet.abilities.dex.score).toBe(14);
      expect(sheet.abilities.dex.modifier).toBe(2);
      expect(sheet.abilities.con.score).toBe(16);
      expect(sheet.abilities.con.modifier).toBe(3);
      expect(sheet.abilities.int.score).toBe(11);
      expect(sheet.abilities.int.modifier).toBe(0);
      expect(sheet.abilities.wis.score).toBe(14);
      expect(sheet.abilities.wis.modifier).toBe(2);
      expect(sheet.abilities.cha.score).toBe(20);
      expect(sheet.abilities.cha.modifier).toBe(5);

      // Combat vitals (Leather Armor 11 + DEX 2 = 13; Init DEX 2 + JoAT 1 = 3)
      expect(sheet.maxHp.value).toBe(59);
      expect(sheet.armorClass.value).toBe(13);
      expect(sheet.initiative.bonus).toBe(3);
      expect(sheet.speed.walk).toBe(30);

      // Saving throws
      expect(sheet.saves.dex.proficient).toBe(true);
      expect(sheet.saves.dex.bonus).toBe(5);
      expect(sheet.saves.cha.proficient).toBe(true);
      expect(sheet.saves.cha.bonus).toBe(8);

      // Skills (Expertise, Proficiency, Jack of All Trades half-proficiency, Silver Tongue minRoll=10)
      expect(sheet.skills.persuasion.proficiencyLevel).toBe('expertise');
      expect(sheet.skills.persuasion.bonus).toBe(11);
      expect(sheet.skills.persuasion.minRoll).toBe(10);

      expect(sheet.skills.performance.proficiencyLevel).toBe('expertise');
      expect(sheet.skills.performance.bonus).toBe(11);

      expect(sheet.skills.deception.proficiencyLevel).toBe('proficient');
      expect(sheet.skills.deception.bonus).toBe(8);
      expect(sheet.skills.deception.minRoll).toBe(10);

      expect(sheet.skills.intimidation.proficiencyLevel).toBe('half');
      expect(sheet.skills.intimidation.bonus).toBe(6);

      expect(sheet.skills.stealth.proficiencyLevel).toBe('proficient');
      expect(sheet.skills.stealth.bonus).toBe(5);

      expect(sheet.skills.survival.proficiencyLevel).toBe('proficient');
      expect(sheet.skills.survival.bonus).toBe(5);

      expect(sheet.skills.perception.proficiencyLevel).toBe('half');
      expect(sheet.skills.perception.bonus).toBe(3);
      expect(sheet.skills.perception.passive).toBe(13);

      // Spellcasting (DC 8 + 3 PB + 5 CHA = 16; Atk +8; Level 7 full caster slots [4, 3, 3, 1])
      expect(sheet.spellcasting.primarySaveDc).toBe(16);
      expect(sheet.spellcasting.primaryAttackBonus).toBe(8);
      expect(sheet.spellcasting.slots.map((s) => s.max)).toEqual([4, 3, 3, 1]);

      // Weapon attack (Rapier finesse uses DEX +2: +3 PB + 2 DEX = +5, 1d8+2)
      const rapier = sheet.attacks.find((a) => a.name === 'Rapier');
      expect(rapier).toBeDefined();
      expect(rapier?.attackBonus).toBe(5);
      expect(rapier?.damageFormula).toBe('1d8 + 2');

      // Resources (Font of Inspiration -> short rest, Universal Speech -> long rest)
      const bi = sheet.resources.find((r) => r.id === 'bardic_inspiration');
      expect(bi).toMatchObject({
        id: 'bardic_inspiration',
        max: 5,
        die: 'd8',
        recharge: 'short',
      });

      const us = sheet.resources.find((r) => r.id === 'universal_speech');
      expect(us).toMatchObject({
        id: 'universal_speech',
        max: 1,
        recharge: 'long',
      });

      await db.delete();
    });
  });

  describe('Level 17 War Magic Wizard RAW Verification', () => {
    it('computes every RAW stat, skill, save, AC, spellcasting, resource, resistance, toggle, and 0 pending choices', async () => {
      const localFullDir = path.resolve(
        process.cwd(),
        'local-exports',
        'full-compendium-shards',
      );
      const hasLocalFull = existsSync(path.join(localFullDir, 'classes.json'));
      const compendiumDir = hasLocalFull
        ? localFullDir
        : path.resolve(process.cwd(), 'public', 'compendium');
      const readJson = <T,>(fileName: string): T =>
        JSON.parse(readFileSync(path.join(compendiumDir, fileName), 'utf8')) as T;

      const classesChunk = readJson<ClassesChunk>('classes.json');
      const species = readJson<CompendiumSpecies[]>('species.json');
      const backgrounds = readJson<CompendiumBackground[]>('backgrounds.json');
      const feats = readJson<CompendiumFeat[]>('feats.json');
      const items = readJson<CompendiumItem[]>('items.json');
      const spells = readJson<CompendiumSpell[]>('spells.json');
      const rules = readJson<CompendiumRule[]>('rules.json');

      const db = createCompendiumDb(`test_sample_wiz17_${Date.now()}`);
      await Promise.all([
        db.classes.bulkPut(classesChunk.classes),
        db.subclasses.bulkPut(classesChunk.subclasses),
        db.species.bulkPut(species),
        db.backgrounds.bulkPut(backgrounds),
        db.feats.bulkPut(feats),
        db.items.bulkPut(items),
        db.spells.bulkPut(spells),
        db.rules.bulkPut(rules),
      ]);

      if (!hasLocalFull) {
        // Seed minimal synthetic test records so fresh open-source clones pass without local-exports/
        await Promise.all([
          db.subclasses.put({
            id: 'war-magic_wizard_xge',
            classId: 'wizard_phb',
            className: 'Wizard',
            name: 'War Magic',
            shortName: 'War Magic',
            source: 'TEST',
            edition: '2014',
            entries: [],
            featuresByLevel: {
              '2': [{ id: 'wm_tactical_wit', level: 2, name: 'Tactical Wit', entries: [] }],
              '6': [{ id: 'wm_power_surge', level: 6, name: 'Power Surge', entries: [] }],
              '10': [{ id: 'wm_durable_magic', level: 10, name: 'Durable Magic', entries: [] }],
            },
          }),
          db.species.put({
            id: 'stout-halfling_phb',
            name: 'Stout Halfling',
            source: 'TEST',
            edition: '2014',
            size: ['S'],
            speed: 25,
            traits: [
              { name: 'Brave', entries: ['Advantage on saving throws against being frightened.'] },
              { name: 'Stout Resilience', entries: ['Resistance to poison damage and advantage on saving throws against poison.'] },
            ],
            languages: ['Common', 'Halfling'],
            entries: [],
          }),
          db.backgrounds.put({
            id: 'guild-artisan_phb',
            name: 'Guild Artisan',
            source: 'TEST',
            edition: '2014',
            skillProficiencies: ['insight', 'persuasion'],
            toolProficiencies: ["Calligrapher's Supplies"],
            startingEquipment: [],
            entries: [],
          }),
          db.feats.bulkPut([
            {
              id: 'resilient_phb',
              name: 'Resilient',
              source: 'TEST',
              edition: '2014',
              category: 'standard',
              abilityChoices: [{ from: ['str', 'dex', 'con', 'int', 'wis', 'cha'], amount: 1 }],
              entries: [],
            },
            {
              id: 'alert_phb',
              name: 'Alert',
              source: 'TEST',
              edition: '2014',
              category: 'standard',
              entries: [],
            },
            {
              id: 'skill-expert_tce',
              name: 'Skill Expert',
              source: 'TEST',
              edition: '2014',
              category: 'standard',
              abilityChoices: [{ from: ['str', 'dex', 'con', 'int', 'wis', 'cha'], amount: 1 }],
              entries: [],
            },
          ]),
        ]);
      }

      const wiz = createSampleWizard17Preset();
      const ctx = await loadCompendiumContext(wiz, db);
      const pending = resolvePendingChoices(wiz, ctx);
      const sheet = computeCharacterSheet(wiz, ctx);

      expect(pending).toHaveLength(0);
      expect(sheet.totalLevel).toBe(17);
      expect(sheet.proficiencyBonus).toBe(6);

      // Abilities (Flexible +2 INT/+1 DEX, Lv4 +2 INT, Resilient +1 CON -> Amulet of Health 19 CON, Skill Expert +1 CHA)
      expect(sheet.abilities.str.score).toBe(8);
      expect(sheet.abilities.str.modifier).toBe(-1);
      expect(sheet.abilities.dex.score).toBe(14);
      expect(sheet.abilities.dex.modifier).toBe(2);
      expect(sheet.abilities.con.score).toBe(19);
      expect(sheet.abilities.con.modifier).toBe(4);
      expect(sheet.abilities.int.score).toBe(20);
      expect(sheet.abilities.int.modifier).toBe(5);
      expect(sheet.abilities.wis.score).toBe(12);
      expect(sheet.abilities.wis.modifier).toBe(1);
      expect(sheet.abilities.cha.score).toBe(13);
      expect(sheet.abilities.cha.modifier).toBe(1);

      // Combat vitals (Rolled HP 62 + 17*4 = 130; Robe of the Archmagi 15 + 2 DEX = 17; Init +2 DEX + 5 Alert + 5 Tactical Wit = 12; Halfling 25 ft)
      expect(sheet.maxHp.value).toBe(130);
      expect(sheet.armorClass.value).toBe(17);
      expect(sheet.initiative.bonus).toBe(12);
      expect(sheet.speed.walk).toBe(25);

      // Saving throws
      expect(sheet.saves.con.proficient).toBe(true);
      expect(sheet.saves.con.bonus).toBe(10);
      expect(sheet.saves.con.notes).toContain('Advantage vs Poison');
      expect(sheet.saves.con.notes).toContain('Advantage vs Spells & Magical Effects');
      expect(sheet.saves.int.proficient).toBe(true);
      expect(sheet.saves.int.bonus).toBe(11);
      expect(sheet.saves.wis.proficient).toBe(true);
      expect(sheet.saves.wis.bonus).toBe(7);
      expect(sheet.saves.wis.notes).toContain('Advantage vs Frightened');
      expect(sheet.saves.str.bonus).toBe(-1);
      expect(sheet.saves.dex.bonus).toBe(2);
      expect(sheet.saves.cha.bonus).toBe(1);

      // Durable Magic toggle (+2 AC and +2 to all 6 saving throws)
      const wizConcentrating: CharacterRecord = {
        ...wiz,
        state: {
          ...wiz.state,
          activeToggles: ['durable_magic'],
        },
      };
      const durableSheet = computeCharacterSheet(wizConcentrating, ctx);
      expect(durableSheet.armorClass.value).toBe(19);
      expect(durableSheet.saves.str.bonus).toBe(1);
      expect(durableSheet.saves.dex.bonus).toBe(4);
      expect(durableSheet.saves.con.bonus).toBe(12);
      expect(durableSheet.saves.int.bonus).toBe(13);
      expect(durableSheet.saves.wis.bonus).toBe(9);
      expect(durableSheet.saves.cha.bonus).toBe(3);

      // Skills & Passives
      expect(sheet.skills.arcana.proficiencyLevel).toBe('proficient');
      expect(sheet.skills.arcana.bonus).toBe(11);
      expect(sheet.skills.history.proficiencyLevel).toBe('proficient');
      expect(sheet.skills.history.bonus).toBe(11);
      expect(sheet.skills.insight.proficiencyLevel).toBe('proficient');
      expect(sheet.skills.insight.bonus).toBe(7);
      expect(sheet.skills.deception.proficiencyLevel).toBe('proficient');
      expect(sheet.skills.deception.bonus).toBe(7);
      expect(sheet.skills.persuasion.proficiencyLevel).toBe('expertise');
      expect(sheet.skills.persuasion.bonus).toBe(13);

      expect(sheet.passivePerception).toBe(11);
      expect(sheet.passiveInsight).toBe(17);
      expect(sheet.passiveInvestigation).toBe(15);

      // Spellcasting (DC = 8 + 6 PB + 5 INT + 2 Robe + 1 Gloves = 22; Atk = 6 + 5 + 2 + 1 = 14)
      expect(sheet.spellcasting.primarySaveDc).toBe(22);
      expect(sheet.spellcasting.primaryAttackBonus).toBe(14);
      expect(sheet.spellcasting.slots.map((s) => s.max)).toEqual([4, 3, 3, 3, 2, 1, 1, 1, 1]);

      // Resources
      expect(sheet.resources.find((r) => r.id === 'arcane_recovery')).toMatchObject({
        id: 'arcane_recovery',
        max: 1,
        recharge: 'long',
      });
      expect(sheet.resources.find((r) => r.id === 'power_surge')).toMatchObject({
        id: 'power_surge',
        max: 5,
        recharge: 'long',
        sourceLabel: 'War Magic',
      });

      // Resistances
      expect(sheet.resistances).toContain('Poison');

      await db.delete();
    });
  });

  describe('H-01, H-02, H-03 RAW Death Saves, Massive Damage & Rest Rules', () => {
    it('H-01: triggers Massive Damage instant death when overflow >= maxHp', () => {
      const state = makeState({ currentHp: 3, tempHp: 0 });
      const { nextState: next, instantDeath } = applyDamageWithOutcome(state, 15, { maxHp: 12 });
      expect(instantDeath).toBe(true);
      expect(next.currentHp).toBe(0);
      expect(next.lifeStatus).toBe('dead');
      expect(next.deathSaves.failures).toBe(3);

      // Healing a dead character is blocked unless revive: true
      const blockedHeal = applyHealingToState(next, 10, 12);
      expect(blockedHeal.currentHp).toBe(0);
      expect(blockedHeal.lifeStatus).toBe('dead');

      const revived = applyHealingToState(next, 1, 12, { revive: true });
      expect(revived.currentHp).toBe(1);
      expect(revived.lifeStatus).toBe('alive');
      expect(revived.deathSaves).toEqual({ successes: 0, failures: 0 });
    });

    it('H-01: damage at 0 HP adds +1 normal / +2 crit failure, destabilizes Stable, and kills at 3 failures', () => {
      const stableState = setDeathSavesOnState(
        makeState({ currentHp: 0, activeConditions: ['unconscious'] }),
        3,
        0,
      );
      expect(stableState.lifeStatus).toBe('stable');

      // Normal hit while Stable destabilizes and adds 1 failure
      const afterHit = applyDamageToState(stableState, 4, { maxHp: 30 });
      expect(afterHit.lifeStatus).toBe('dying');
      expect(afterHit.deathSaves.failures).toBe(1);
      expect(afterHit.deathSaves.successes).toBe(0);

      // Critical hit at 0 HP adds +2 failures -> 3 total -> dead!
      const afterCrit = applyDamageToState(afterHit, 4, { maxHp: 30, isCriticalHit: true });
      expect(afterCrit.deathSaves.failures).toBe(3);
      expect(afterCrit.lifeStatus).toBe('dead');
    });

    it('H-02 & H-03: 2014 vs 2024 Short Rest floor, 2014 Long Rest 0-HP guard, player-chosen Hit Dice recovery, and 2024 Human Resourceful', () => {
      // 2014 Short Rest: roll 1 + CON(-1) = 0
      const sheet2014LowCon = makeSheet({ edition: '2014', maxHp: 20, conMod: -1 });
      const sr2014 = applyShortRestToState(
        makeState({ currentHp: 5 }),
        sheet2014LowCon,
        { 10: 1 },
        () => 1,
      );
      expect(sr2014.nextState.currentHp).toBe(5);

      // 2024 Short Rest: roll 1 + CON(-1) = min 1
      const sheet2024LowCon = makeSheet({ edition: '2024', maxHp: 20, conMod: -1 });
      const sr2024 = applyShortRestToState(
        makeState({ currentHp: 5 }),
        sheet2024LowCon,
        { 10: 1 },
        () => 1,
      );
      expect(sr2024.nextState.currentHp).toBe(6);

      // 2014 Strict RAW Long Rest blocked at 0 HP
      const sheet2014Multi = makeSheet({
        edition: '2014',
        maxHp: 40,
        hitDice: [
          { die: 10, total: 3, used: 3, remaining: 0 },
          { die: 6, total: 3, used: 3, remaining: 0 },
        ],
      });
      const lrBlocked = applyLongRestToState(
        makeState({ currentHp: 0, hitDiceUsed: { '10': 3, '6': 3 } }),
        sheet2014Multi,
      );
      expect(lrBlocked.blockedReason).toMatch(/at least 1 HP/i);
      expect(lrBlocked.nextState.currentHp).toBe(0);

      // 2014 Long Rest with player-selected recoverByDie (total 6 -> half = 3: choose 2×d6 + 1×d10 instead of auto-largest)
      const lrSelected = applyLongRestToState(
        makeState({ currentHp: 10, hitDiceUsed: { '10': 3, '6': 3 } }),
        sheet2014Multi,
        { recoverByDie: { 6: 2, 10: 1 } },
      );
      expect(lrSelected.nextState.currentHp).toBe(40);
      expect(lrSelected.nextState.hitDiceUsed['6']).toBe(1);
      expect(lrSelected.nextState.hitDiceUsed['10']).toBe(2);

      // 2024 Long Rest recovers ALL Hit Dice and grants Human Resourceful Heroic Inspiration
      const sheet2024Human = makeSheet({
        edition: '2024',
        maxHp: 40,
        hasResourceful: true,
        hitDice: [{ die: 10, total: 5, used: 5, remaining: 0 }],
      });
      const lr2024 = applyLongRestToState(
        makeState({ currentHp: 1, hitDiceUsed: { '10': 5 }, heroicInspiration: false }),
        sheet2024Human,
      );
      expect(lr2024.nextState.hitDiceUsed['10']).toBe(0);
      expect(lr2024.nextState.heroicInspiration).toBe(true);
    });
  });
});
