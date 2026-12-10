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
});
