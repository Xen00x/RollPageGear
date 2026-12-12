import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createSampleBard7Preset } from '@/__tests__/fixtures/demoCharacters';
import { compendiumDb } from '@/db/compendiumDb';
import { EMPTY_COMPENDIUM_CONTEXT } from '@/engine/compendiumContext';
import { computeCharacterSheet } from '@/engine/modifierPipeline';
import { SpellsTab } from '@/features/sheet/SpellsTab';
import type { ActiveCharacterApi } from '@/features/sheet/useActiveCharacter';
import { useAppStore } from '@/store/appStore';

describe('SpellsTab missing compendium spells', () => {
  afterEach(async () => {
    cleanup();
    await compendiumDb.spells.clear();
    useAppStore.getState().setCompendiumSourceOpen(false);
  });

  it('offers Compendium Sources instead of Cast on Missing spells so no -1th Level cast can happen', async () => {
    const bard = createSampleBard7Preset();
    bard.choices.preparedSpellIds = ['dissonant-whispers_phb'];
    bard.choices.knownSpellIds = ['dissonant-whispers_phb'];

    const expendSpellSlot = vi.fn(async () => true);
    const sheet = computeCharacterSheet(bard, EMPTY_COMPENDIUM_CONTEXT);
    const api: ActiveCharacterApi = {
      character: bard,
      characters: [bard],
      ctx: EMPTY_COMPENDIUM_CONTEXT,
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
      expendSpellSlot,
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

    render(<SpellsTab api={api} />);

    const sourcesBtn = await screen.findByRole('button', {
      name: /Open Compendium Sources for Dissonant Whispers/i,
    });
    expect(sourcesBtn).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Cast$/i })).toBeNull();

    fireEvent.click(sourcesBtn);
    await waitFor(() => {
      expect(useAppStore.getState().isCompendiumSourceOpen).toBe(true);
    });
    expect(expendSpellSlot).not.toHaveBeenCalled();
  });

  it('renders flat vertical-divider Spellbook quota columns without boxed badges', () => {
    const wizard = createSampleBard7Preset();
    wizard.id = 'wizard-flat-quota-test';
    wizard.name = 'Fuks Vulgaris';
    wizard.choices.classes = [
      {
        classId: 'wizard_phb',
        level: 17,
        hpPerLevel: Array.from({ length: 17 }, (_, i) => (i === 0 ? 6 : 4)),
      },
    ];
    wizard.choices.baseAbilities = { str: 8, dex: 14, con: 14, int: 20, wis: 12, cha: 10 };
    wizard.choices.preparedSpellIds = ['fire-bolt_phb', 'shield_phb'];
    wizard.choices.knownSpellIds = ['fire-bolt_phb', 'shield_phb', 'magic-missile_phb'];

    const wizardCtx = {
      ...EMPTY_COMPENDIUM_CONTEXT,
      classes: {
        wizard_phb: {
          id: 'wizard_phb',
          name: 'Wizard',
          source: 'PHB',
          edition: '2014' as const,
          entries: [],
          hitDie: 6 as const,
          primaryAbilities: ['int' as const],
          savingThrows: ['int' as const, 'wis' as const],
          armorProficiencies: [],
          weaponProficiencies: [],
          toolProficiencies: [],
          skillChoices: { count: 2, from: ['arcana' as const, 'history' as const] },
          spellcastingAbility: 'int' as const,
          casterProgression: 'full' as const,
          asiLevels: [4, 8, 12, 16, 19],
          startingEquipment: [],
          featuresByLevel: {},
          subclassTitle: 'Arcane Tradition',
          subclassLevel: 2,
        },
      },
      spells: {
        'fire-bolt_phb': {
          id: 'fire-bolt_phb',
          name: 'Fire Bolt',
          source: 'PHB',
          edition: '2014' as const,
          entries: [],
          level: 0,
          school: 'evocation' as const,
          castingTime: '1 action',
          range: '120 feet',
          components: { verbal: true, somatic: true },
          duration: 'Instantaneous',
          concentration: false,
          ritual: false,
          classes: ['Wizard'],
          tags: [],
        },
        'shield_phb': {
          id: 'shield_phb',
          name: 'Shield',
          source: 'PHB',
          edition: '2014' as const,
          entries: [],
          level: 1,
          school: 'abjuration' as const,
          castingTime: '1 reaction',
          range: 'Self',
          components: { verbal: true, somatic: true },
          duration: '1 round',
          concentration: false,
          ritual: false,
          classes: ['Wizard'],
          tags: [],
        },
        'magic-missile_phb': {
          id: 'magic-missile_phb',
          name: 'Magic Missile',
          source: 'PHB',
          edition: '2014' as const,
          entries: [],
          level: 1,
          school: 'evocation' as const,
          castingTime: '1 action',
          range: '120 feet',
          components: { verbal: true, somatic: true },
          duration: 'Instantaneous',
          concentration: false,
          ritual: false,
          classes: ['Wizard'],
          tags: [],
        },
      },
    };

    const sheet = computeCharacterSheet(wizard, wizardCtx);
    const api: ActiveCharacterApi = {
      character: wizard,
      characters: [wizard],
      ctx: wizardCtx,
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

    render(<SpellsTab api={api} />);

    const spellbookSection = screen.getByRole('region', { name: 'Spellbook' });
    expect(spellbookSection.textContent).toContain('Cantrips');
    expect(spellbookSection.textContent).toContain('Prepared');
    expect(spellbookSection.textContent).toContain('Known');
    expect(spellbookSection.textContent).toContain('1 / 5');
    expect(spellbookSection.textContent).toContain('1 / 22');
    // Flat divided grid (no boxed Cantrips: / Prepared: badge pills)
    const dividedGrid = spellbookSection.querySelector('.divide-x');
    expect(dividedGrid).not.toBeNull();
    expect(spellbookSection.textContent).not.toContain('Cantrips:');
    expect(spellbookSection.textContent).not.toContain('Prepared (1st+):');
  });
});
