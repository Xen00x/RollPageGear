import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { CharacterRecord } from '@/db/schemas';
import type { CompendiumContext } from '@/engine/compendiumContext';
import { computeCharacterSheet } from '@/engine/modifierPipeline';
import { createDemoDataset } from '@/etl/demoDataset';
import { useRollStore } from '@/features/dice/rollStore';
import { createFighter2024Preset } from '@/__tests__/fixtures/demoCharacters';
import { readFileSync } from 'node:fs';
import { compendiumDb } from '@/db/compendiumDb';
import { userDb } from '@/db/userDb';
import { loadCompendiumContext } from '@/engine/compendiumContext';
import { createSampleBard7Preset } from '@/__tests__/fixtures/demoCharacters';
import { applyLevelUp } from '@/features/builder/builderEngine';
import { QuickEditSheet } from '@/features/builder/QuickEditSheet';
import { OverviewTab } from '@/features/sheet/OverviewTab';
import type { ActiveCharacterApi } from '@/features/sheet/useActiveCharacter';

function buildContextFromDemo(character: CharacterRecord): CompendiumContext {
  const demo = createDemoDataset();
  const classes = Object.fromEntries(
    demo.classes
      .filter((c) => character.choices.classes.some((cc) => cc.classId === c.id))
      .map((c) => [c.id, c]),
  );
  const subclasses = Object.fromEntries(
    demo.subclasses
      .filter((s) => character.choices.classes.some((cc) => cc.subclassId === s.id))
      .map((s) => [s.id, s]),
  );
  const species =
    demo.species.find((s) => s.id === character.choices.speciesId) ?? null;
  const background =
    demo.backgrounds.find((b) => b.id === character.choices.backgroundId) ?? null;
  const items = Object.fromEntries(
    demo.items
      .filter((i) => character.choices.inventory.some((inv) => inv.itemId === i.id))
      .map((i) => [i.id, i]),
  );

  const originFeatIds = new Set<string>(
    character.choices.selections['species:originFeat'] ?? [],
  );
  if (background?.originFeatId) {
    originFeatIds.add(background.originFeatId);
  }
  const feats = Object.fromEntries(
    demo.feats.filter((f) => originFeatIds.has(f.id)).map((f) => [f.id, f]),
  );

  return {
    classes,
    subclasses,
    species,
    background,
    feats,
    items,
    spells: {},
  };
}

function createMockApi(character: CharacterRecord, ctx: CompendiumContext): ActiveCharacterApi {
  const sheet = computeCharacterSheet(character, ctx);
  return {
    character,
    characters: [character],
    ctx,
    sheet,
    pendingChoices: [],
    isLoading: false,
    selectCharacter: vi.fn(async () => undefined),
    updateState: vi.fn(async () => undefined),
    updateChoices: vi.fn(async () => undefined),
    applyDamage: vi.fn(async () => undefined),
    applyHeal: vi.fn(async () => undefined),
    setTempHp: vi.fn(async () => undefined),
    toggleSpellSlot: vi.fn(async () => undefined),
    expendSpellSlot: vi.fn(async () => true),
    togglePreparedSpell: vi.fn(async () => undefined),
    toggleCondition: vi.fn(async () => undefined),
    setExhaustionLevel: vi.fn(async () => undefined),
    toggleActiveToggle: vi.fn(async () => undefined),
    setDeathSaves: vi.fn(async () => undefined),
    performShortRest: vi.fn(async () => null),
    performLongRest: vi.fn(async () => null),
    toggleEquipItem: vi.fn(async () => undefined),
    toggleAttuneItem: vi.fn(async () => undefined),
    setItemQuantity: vi.fn(async () => undefined),
    removeInventoryItem: vi.fn(async () => undefined),
    addCompendiumItem: vi.fn(async () => undefined),
    updateCurrency: vi.fn(async () => undefined),
    deleteCharacter: vi.fn(async () => undefined),
  };
}

describe('Quick Edit for completed choices', () => {
  it('previews, cancels and saves Tough to Actor without changing Bard level', async () => {
    const packPath = process.env.GRIMOIRE_QA_PACK;
    if (packPath) {
      const pack = JSON.parse(readFileSync(packPath, 'utf8'));
      await Promise.all(['classes', 'subclasses', 'feats', 'species', 'backgrounds'].map(table =>
        compendiumDb.table(table).bulkPut(pack[table])));
    } else {
      const { classes } = JSON.parse(readFileSync('public/compendium/classes.json', 'utf8'));
      await compendiumDb.classes.bulkPut(classes);
      await compendiumDb.feats.bulkPut([
        { id: 'actor_phb', name: 'Actor', source: 'PHB', edition: '2014', entries: [], category: 'standard', abilityChoices: [{ from: ['cha'], amount: 1 }] },
        { id: 'tough_phb', name: 'Tough', source: 'PHB', edition: '2014', entries: [], category: 'standard' },
      ]);
    }
    const bard = createSampleBard7Preset();
    const hero = applyLevelUp(bard, {
      classId: 'bard_phb', isNewClass: false, hpGainRaw: 5, asiChoice: { mode: 'feat', featId: 'tough_phb' },
      featureSelections: {}, newlyPreparedSpellIds: [],
    }, await loadCompendiumContext(bard));
    const ctx = await loadCompendiumContext(hero);
    const api = createMockApi(hero, ctx);
    await userDb.characters.put(hero);
    try {
      render(<QuickEditSheet open onOpenChange={vi.fn()} api={api} />);
      fireEvent.click(screen.getByRole('tab', { name: 'Choices' }));
      const chooseActor = async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Replace Tough at Bard (Lv. 8)' }));
        await screen.findByRole('option', { name: 'Actor (PHB)' });
        fireEvent.change(screen.getByLabelText('Replacement'), { target: { value: 'actor_phb' } });
        const oldHp = api.sheet!.maxHp.value;
        expect(screen.getByText('Max HP ' + oldHp + ' ' + String.fromCharCode(8594) + ' ' + (oldHp - 16))).toBeTruthy();
      };
      await chooseActor();
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect((await userDb.characters.get(hero.id))?.choices).toEqual(hero.choices);
      await chooseActor();
      fireEvent.click(screen.getByRole('button', { name: 'Save replacement' }));
      await waitFor(async () => {
        const saved = await userDb.characters.get(hero.id);
        expect(saved?.choices.selections['asi:bard_phb:8']).toEqual(['feat:actor_phb']);
      });
      const saved = (await userDb.characters.get(hero.id))!;
      expect(saved.choices.classes).toEqual(hero.choices.classes);
      expect(saved.choices.selections['feat_ability:actor_phb']).toEqual(['cha:+1']);
      const sheet = computeCharacterSheet(saved, await loadCompendiumContext(saved));
      expect(sheet.maxHp.value).toBe(api.sheet!.maxHp.value - 16);
      expect(saved.state.currentHp).toBeLessThanOrEqual(sheet.maxHp.value);
    } finally {
      cleanup();
      await userDb.characters.delete(hero.id);
    }
  });
});

describe('OverviewTab', () => {
  beforeEach(() => {
    useRollStore.getState().dismissToast();
    useRollStore.setState({
      lastRoll: null,
      toastVisible: false,
      advantageMode: 'normal',
      isTrayOpen: false,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('triggers rollStore with exact label and bonus when tapping Ability, Save, Initiative, and Skill', () => {
    const fighter = createFighter2024Preset();
    const ctx = buildContextFromDemo(fighter);
    const api = createMockApi(fighter, ctx);
    const sheet = api.sheet;
    if (!sheet) {
      throw new Error('Expected computed sheet for Fighter 2024');
    }

    render(<OverviewTab api={api} />);

    // 1. Ability Card (Strength)
    const strBtn = screen.getByRole('button', {
      name: /^Roll Strength check/i,
    });
    fireEvent.click(strBtn);
    expect(useRollStore.getState().lastRoll?.label).toBe('Strength');
    expect(useRollStore.getState().lastRoll?.modifier).toBe(sheet.abilities.str.modifier);

    // 2. Saving Throw (Constitution)
    const conSaveBtn = screen.getByRole('button', {
      name: /^Constitution Save/i,
    });
    fireEvent.click(conSaveBtn);
    expect(useRollStore.getState().lastRoll?.label).toBe('Constitution Save');
    expect(useRollStore.getState().lastRoll?.modifier).toBe(sheet.saves.con.bonus);

    // 3. Initiative
    const initBtn = screen.getByRole('button', {
      name: /Roll Initiative/i,
    });
    fireEvent.click(initBtn);
    expect(useRollStore.getState().lastRoll?.label).toBe('Initiative');
    expect(useRollStore.getState().lastRoll?.modifier).toBe(sheet.initiative.bonus);

    // 4. Skill (Athletics)
    const athleticsBtn = screen.getByRole('button', {
      name: /^Skill: Athletics/i,
    });
    fireEvent.click(athleticsBtn);
    expect(useRollStore.getState().lastRoll?.label).toBe('Athletics');
    expect(useRollStore.getState().lastRoll?.modifier).toBe(sheet.skills.athletics.bonus);
  });

  it('highlights the Rest button when HP, spell slots, or class resources are spent', () => {
    const baseHero = createFighter2024Preset();
    const ctx = buildContextFromDemo(baseHero);

    // 1. Full HP & resources -> Rest button stays neutral
    const fullApi = createMockApi(baseHero, ctx);
    const { rerender } = render(<OverviewTab api={fullApi} />);
    const restBtn = screen.getByRole('button', { name: /Open Short or Long Rest/i });
    expect(restBtn.getAttribute('data-rest-needed')).toBe('false');
    expect(restBtn.className).not.toContain('fantasy-btn-rest-ready');

    // 2. Reduced HP -> Rest button glows
    const damagedHero: CharacterRecord = {
      ...baseHero,
      state: { ...baseHero.state, currentHp: baseHero.state.currentHp - 10 },
    };
    rerender(<OverviewTab api={createMockApi(damagedHero, ctx)} />);
    const damagedRestBtn = screen.getByRole('button', { name: /Open Short or Long Rest/i });
    expect(damagedRestBtn.getAttribute('data-rest-needed')).toBe('true');
    expect(damagedRestBtn.className).toContain('fantasy-btn-rest-ready');

    // 3. Full HP, spent class resource -> Rest button glows
    const spentResourceHero: CharacterRecord = {
      ...baseHero,
      state: { ...baseHero.state, resourceUses: { second_wind: 1 } },
    };
    rerender(<OverviewTab api={createMockApi(spentResourceHero, ctx)} />);
    const resRestBtn = screen.getByRole('button', { name: /Open Short or Long Rest/i });
    expect(resRestBtn.getAttribute('data-rest-needed')).toBe('true');
    expect(resRestBtn.className).toContain('fantasy-btn-rest-ready');
  });
});
