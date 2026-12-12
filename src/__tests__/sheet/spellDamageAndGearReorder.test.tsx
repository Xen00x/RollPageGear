import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  CharacterRecord,
  CompendiumClass,
  CompendiumItem,
  CompendiumSpell,
} from '@/db/schemas';
import type { CompendiumContext } from '@/engine/compendiumContext';
import { computeCharacterSheet } from '@/engine/modifierPipeline';
import {
  computeSpellDamageAtLevel,
  extractSpellDamageInfo,
} from '@/engine/spellDamage';
import { useRollStore } from '@/features/dice/rollStore';
import { InventoryTab } from '@/features/sheet/InventoryTab';
import { SpellsTab } from '@/features/sheet/SpellsTab';
import type { ActiveCharacterApi } from '@/features/sheet/useActiveCharacter';

afterEach(() => {
  cleanup();
  useRollStore.getState().dismissToast();
  vi.restoreAllMocks();
});

function makeWizardFixture(): {
  character: CharacterRecord;
  ctx: CompendiumContext;
  api: ActiveCharacterApi;
} {
  const wizardClass: CompendiumClass = {
    id: 'wizard_phb',
    name: 'Wizard',
    source: 'PHB',
    edition: '2014',
    entries: [],
    hitDie: 6,
    primaryAbilities: ['int'],
    savingThrows: ['int', 'wis'],
    armorProficiencies: [],
    weaponProficiencies: ['simple'],
    toolProficiencies: [],
    skillChoices: { count: 2, from: ['arcana', 'history'] },
    subclassLevel: 2,
    subclassTitle: 'Arcane Tradition',
    casterProgression: 'full',
    spellcastingAbility: 'int',
    asiLevels: [4, 8, 12, 16, 19],
    featuresByLevel: {},
    startingEquipment: [],
  };

  const fireBolt: CompendiumSpell = {
    id: 'fire-bolt_phb',
    name: 'Fire Bolt',
    source: 'PHB',
    edition: '2014',
    entries: [
      'Make a ranged spell attack against the target. On a hit, the target takes {@damage 1d10} fire damage.',
      "This spell's damage increases by {@damage 1d10} when you reach 5th level ({@damage 2d10}), 11th level ({@damage 3d10}), and 17th level ({@damage 4d10}).",
    ],
    level: 0,
    school: 'evocation',
    castingTime: '1 action',
    range: '120 feet',
    components: { verbal: true, somatic: true },
    duration: 'Instantaneous',
    concentration: false,
    ritual: false,
    classes: ['Wizard'],
    tags: [],
    damageInflict: ['fire'],
    spellAttack: ['R'],
  };

  const fireball: CompendiumSpell = {
    id: 'fireball_phb',
    name: 'Fireball',
    source: 'PHB',
    edition: '2014',
    entries: [
      'A target takes {@damage 8d6} fire damage on a failed save, or half as much damage on a successful one.',
    ],
    higherLevel: [
      {
        type: 'entries',
        name: 'At Higher Levels',
        entries: [
          'When you cast this spell using a spell slot of 4th level or higher, the damage increases by {@scaledamage 8d6|3-9|1d6} for each slot level above 3rd.',
        ],
      },
    ],
    level: 3,
    school: 'evocation',
    castingTime: '1 action',
    range: '150 feet',
    components: { verbal: true, somatic: true, material: 'guano' },
    duration: 'Instantaneous',
    concentration: false,
    ritual: false,
    classes: ['Wizard'],
    tags: [],
    damageInflict: ['fire'],
    savingThrow: ['dex'],
  };

  const shieldSpell: CompendiumSpell = {
    id: 'shield_phb',
    name: 'Shield',
    source: 'PHB',
    edition: '2014',
    entries: ['An invisible barrier of magical force appears and protects you (+5 AC).'],
    level: 1,
    school: 'abjuration',
    castingTime: '1 reaction',
    range: 'Self',
    components: { verbal: true, somatic: true },
    duration: '1 round',
    concentration: false,
    ritual: false,
    classes: ['Wizard'],
    tags: [],
  };

  const dagger: CompendiumItem = {
    id: 'dagger_phb',
    name: 'Dagger',
    source: 'PHB',
    edition: '2014',
    entries: [],
    type: 'weapon',
    rarity: 'none',
    weight: 1,
    valueCp: 200,
  };

  const rope: CompendiumItem = {
    id: 'rope_phb',
    name: 'Hempen Rope',
    source: 'PHB',
    edition: '2014',
    entries: [],
    type: 'gear',
    rarity: 'none',
    weight: 10,
    valueCp: 100,
  };

  const torch: CompendiumItem = {
    id: 'torch_phb',
    name: 'Torch',
    source: 'PHB',
    edition: '2014',
    entries: [],
    type: 'gear',
    rarity: 'none',
    weight: 1,
    valueCp: 1,
  };

  const robe: CompendiumItem = {
    id: 'robe_dmg',
    name: 'Robe of the Archmagi',
    source: 'DMG',
    edition: '2014',
    entries: [],
    type: 'wondrous',
    rarity: 'legendary',
    weight: 4,
    valueCp: 0,
    attunement: true,
  };

  const character: CharacterRecord = {
    id: 'wiz_17_test',
    name: 'Archmage Test',
    edition: '2014',
    updatedAt: Date.now(),
    revision: 1,
    rulesConfig: {
      allowedSources: ['PHB', 'DMG'],
      hpMode: 'fixed',
      abilityGenMethod: 'manual',
      useTashaAbilityRules: false,
    },
    choices: {
      baseAbilities: { str: 8, dex: 14, con: 14, int: 20, wis: 12, cha: 10 },
      speciesId: null,
      backgroundId: null,
      classes: [
        {
          classId: 'wizard_phb',
          level: 17,
          hpPerLevel: [6, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4],
        },
      ],
      selections: {},
      preparedSpellIds: ['fire-bolt_phb', 'fireball_phb', 'shield_phb'],
      knownSpellIds: ['fire-bolt_phb', 'fireball_phb', 'shield_phb'],
      inventory: [
        { id: 'inv_robe', itemId: 'robe_dmg', name: 'Robe of the Archmagi', quantity: 1, equipped: true, attuned: true },
        { id: 'inv_dagger', itemId: 'dagger_phb', name: 'Dagger', quantity: 1, equipped: true },
        { id: 'inv_rope', itemId: 'rope_phb', name: 'Hempen Rope', quantity: 1, equipped: false },
        { id: 'inv_torch', itemId: 'torch_phb', name: 'Torch', quantity: 3, equipped: false },
      ],
    },
    state: {
      currentHp: 100,
      tempHp: 0,
      usedSpellSlots: {},
      hitDiceUsed: {},
      deathSaves: { successes: 0, failures: 0 },
      activeConditions: [],
      activeToggles: [],
      currency: { cp: 0, sp: 0, ep: 0, gp: 50, pp: 0 },
      customOverrides: {},
    },
    custom: {
      features: [],
      items: [
        {
          id: 'citem_gloves',
          name: 'Gloves of Spellcraft',
          type: 'wondrous',
          weight: 0.5,
          quantity: 1,
          equipped: true,
          attuned: true,
          entries: ['+1 Spell DC'],
        },
      ],
      spells: [],
      modifiers: [],
    },
  };

  const ctx: CompendiumContext = {
    classes: { wizard_phb: wizardClass },
    subclasses: {},
    species: null,
    background: null,
    feats: {},
    items: {
      dagger_phb: dagger,
      rope_phb: rope,
      torch_phb: torch,
      robe_dmg: robe,
    },
    spells: {
      'fire-bolt_phb': fireBolt,
      fireball_phb: fireball,
      shield_phb: shieldSpell,
    },
  };

  const sheet = computeCharacterSheet(character, ctx);

  const api: ActiveCharacterApi = {
    character,
    characters: [character],
    ctx,
    sheet,
    pendingChoices: [],
    isLoading: false,
    selectCharacter: vi.fn().mockResolvedValue(undefined),
    updateState: vi.fn().mockResolvedValue(undefined),
    updateChoices: vi.fn().mockResolvedValue(undefined),
    applyDamage: vi.fn().mockResolvedValue(undefined),
    applyHeal: vi.fn().mockResolvedValue(undefined),
    setTempHp: vi.fn().mockResolvedValue(undefined),
    toggleSpellSlot: vi.fn().mockResolvedValue(undefined),
    expendSpellSlot: vi.fn().mockResolvedValue(true),
    togglePreparedSpell: vi.fn().mockResolvedValue(undefined),
    toggleKnownSpell: vi.fn().mockResolvedValue(undefined),
    toggleCondition: vi.fn().mockResolvedValue(undefined),
    setExhaustionLevel: vi.fn().mockResolvedValue(undefined),
    toggleActiveToggle: vi.fn().mockResolvedValue(undefined),
    setDeathSaves: vi.fn().mockResolvedValue(undefined),
    performShortRest: vi.fn().mockResolvedValue(null),
    performLongRest: vi.fn().mockResolvedValue(null),
    toggleEquipItem: vi.fn().mockResolvedValue({ ok: true }),
    toggleAttuneItem: vi.fn().mockResolvedValue({ ok: true }),
    setItemQuantity: vi.fn().mockResolvedValue(undefined),
    removeInventoryItem: vi.fn().mockResolvedValue(undefined),
    reorderInventoryItem: vi.fn().mockResolvedValue({ ok: true }),
    addCompendiumItem: vi.fn().mockResolvedValue(undefined),
    reorderCustomItem: vi.fn().mockResolvedValue(undefined),
    toggleEquipCustomItem: vi.fn().mockResolvedValue(undefined),
    setCustomItemQuantity: vi.fn().mockResolvedValue(undefined),
    removeCustomItem: vi.fn().mockResolvedValue(undefined),
    updateCurrency: vi.fn().mockResolvedValue(undefined),
    deleteCharacter: vi.fn().mockResolvedValue(undefined),
  };

  return { character, ctx, api };
}

describe('Spell Damage Engine (RAW 2014 & 2024)', () => {
  it('computes base and upcast dice accurately for Fireball, Disintegrate, Acid Arrow, Magic Missile, Scorching Ray, and Spiritual Weapon (2014 vs 2024)', () => {
    // Fireball
    const fb = extractSpellDamageInfo({
      level: 3,
      damageInflict: ['fire'],
      entries: ['Takes {@damage 8d6} fire damage.'],
      higherLevel: [{ type: 'entries', name: 'At Higher Levels', entries: ['Increases by {@scaledamage 8d6|3-9|1d6}.'] }],
    });
    expect(fb).not.toBeNull();
    expect(computeSpellDamageAtLevel(fb!, 3).displayText).toBe('8d6 fire');
    expect(computeSpellDamageAtLevel(fb!, 5).displayText).toBe('10d6 fire');
    expect(computeSpellDamageAtLevel(fb!, 9).displayText).toBe('14d6 fire');
    expect(computeSpellDamageAtLevel(fb!, 9).rollFormula).toBe('14d6');

    // Disintegrate (+40 flat preserved)
    const dis = extractSpellDamageInfo({
      level: 6,
      damageInflict: ['force'],
      entries: ['Takes {@damage 10d6 + 40} force damage.'],
      higherLevel: [{ type: 'entries', name: 'At Higher Levels', entries: ['Increases by {@scaledamage 10d6 + 40|6-9|3d6}.'] }],
    });
    expect(computeSpellDamageAtLevel(dis!, 6).displayText).toBe('10d6+40 force');
    expect(computeSpellDamageAtLevel(dis!, 8).displayText).toBe('16d6+40 force');

    // Spiritual Weapon 2014 (every 2 levels: 2,4,6,8) vs 2024 (every level: 2-9)
    const sw2014 = extractSpellDamageInfo({
      level: 2,
      damageInflict: ['force'],
      entries: ['Takes force damage equal to {@damage 1d8} + your spellcasting ability modifier.'],
      higherLevel: [{ type: 'entries', name: 'At Higher Levels', entries: ['Increases by {@scaledamage 1d8|2,4,6,8|1d8} for every two slot levels above 2nd.'] }],
    });
    expect(computeSpellDamageAtLevel(sw2014!, 2, { spellcastingMod: 5 }).displayText).toBe('1d8+5 force');
    expect(computeSpellDamageAtLevel(sw2014!, 3, { spellcastingMod: 5 }).displayText).toBe('1d8+5 force');
    expect(computeSpellDamageAtLevel(sw2014!, 3, { spellcastingMod: 5 }).isScaledUp).toBe(false);
    expect(computeSpellDamageAtLevel(sw2014!, 4, { spellcastingMod: 5 }).displayText).toBe('2d8+5 force');
    expect(computeSpellDamageAtLevel(sw2014!, 4, { spellcastingMod: 5 }).isScaledUp).toBe(true);

    const sw2024 = extractSpellDamageInfo({
      level: 2,
      damageInflict: ['force'],
      entries: ['Takes Force damage equal to {@damage 1d8} plus your spellcasting ability modifier.'],
      higherLevel: [{ type: 'entries', name: 'Using a Higher-Level Spell Slot', entries: ['Increases by {@scaledamage 1d8|2-9|1d8} for every slot level above 2.'] }],
    });
    expect(computeSpellDamageAtLevel(sw2024!, 3, { spellcastingMod: 5 }).displayText).toBe('2d8+5 force');

    // Magic Missile (multi-dart upcast)
    const mm = extractSpellDamageInfo({
      level: 1,
      damageInflict: ['force'],
      entries: ['You create three glowing darts of magical force. A dart deals {@damage 1d4 + 1} force damage.'],
      higherLevel: [{ type: 'entries', name: 'At Higher Levels', entries: ['The spell creates one more dart for each slot level above 1st.'] }],
    });
    expect(computeSpellDamageAtLevel(mm!, 1).displayText).toBe('3×(1d4+1) force');
    expect(computeSpellDamageAtLevel(mm!, 1).rollFormula).toBe('3d4 + 3');
    expect(computeSpellDamageAtLevel(mm!, 3).displayText).toBe('5×(1d4+1) force');
    expect(computeSpellDamageAtLevel(mm!, 3).rollFormula).toBe('5d4 + 5');

    // Acid Arrow (dual component)
    const aa = extractSpellDamageInfo({
      level: 2,
      damageInflict: ['acid'],
      entries: ['Takes {@damage 4d4} acid damage immediately and {@damage 2d4} acid damage at the end of its next turn.'],
      higherLevel: [{ type: 'entries', name: 'At Higher Levels', entries: ['Increases by {@scaledamage 4d4;2d4|2-9|1d4}.'] }],
    });
    expect(computeSpellDamageAtLevel(aa!, 2).displayText).toBe('4d4 (+2d4 later) acid');
    expect(computeSpellDamageAtLevel(aa!, 4).displayText).toBe('6d4 (+4d4 later) acid');
  });

  it('scales cantrips by total character level (1/5/11/17) and returns null for non-offensive spells', () => {
    const fb2024 = extractSpellDamageInfo({
      level: 0,
      damageInflict: ['fire'],
      entries: ['Target takes {@damage 1d10} Fire damage.'],
      higherLevel: [{ type: 'entries', name: 'Cantrip Upgrade', entries: ['The damage increases by {@damage 1d10} when you reach levels 5 ({@damage 2d10}), 11 ({@damage 3d10}), and 17 ({@damage 4d10}).'] }],
    });
    expect(computeSpellDamageAtLevel(fb2024!, 0, { characterLevel: 1 }).displayText).toBe('1d10 fire');
    expect(computeSpellDamageAtLevel(fb2024!, 0, { characterLevel: 5 }).displayText).toBe('2d10 fire');
    expect(computeSpellDamageAtLevel(fb2024!, 0, { characterLevel: 11 }).displayText).toBe('3d10 fire');
    expect(computeSpellDamageAtLevel(fb2024!, 0, { characterLevel: 17 }).displayText).toBe('4d10 fire');

    const eb = extractSpellDamageInfo({
      level: 0,
      damageInflict: ['force'],
      entries: ['Target takes {@damage 1d10} Force damage.'],
      higherLevel: [{ type: 'entries', name: 'Cantrip Upgrade', entries: ['The spell creates two beams at level 5, three beams at level 11, and four beams at level 17.'] }],
    });
    expect(computeSpellDamageAtLevel(eb!, 0, { characterLevel: 17 }).displayText).toBe('4×1d10 force');

    const utility = extractSpellDamageInfo({
      level: 1,
      entries: ['You gain a +5 bonus to AC until the start of your next turn.'],
    });
    expect(utility).toBeNull();
  });
});

describe('SpellsTab damage labels, Upcast dice, and stacked cast/roll notifications', () => {
  it('shows inline damage labels on cards, rolls from post-cast toast without overlapping DiceToast, and shows scaled dice in Upcast picker', async () => {
    const { api } = makeWizardFixture();
    const rollSpy = vi.spyOn(useRollStore.getState(), 'rollFormulaAction');

    render(<SpellsTab api={api} />);

    // Level 17 wizard: Fire Bolt shows inline 4d10 fire, Fireball shows inline 8d6 fire (labels, NOT buttons on cards)
    expect(screen.getByText(/4d10 fire/i)).toBeVisible();
    expect(screen.getByText(/8d6 fire/i)).toBeVisible();
    expect(screen.queryByRole('button', { name: /Roll Fireball/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Roll Fire Bolt/i })).not.toBeInTheDocument();

    // Casting Fireball shows cast feedback with a roll button (and does not auto-roll)
    const castButtons = screen.getAllByRole('button', { name: /^Cast$/i });
    expect(castButtons.length).toBeGreaterThanOrEqual(2);
    // Order in list: Fire Bolt (cantrip), Shield (1st), Fireball (3rd)
    fireEvent.click(castButtons[2]!);
    expect(rollSpy).not.toHaveBeenCalled();

    const rollFromToastBtn = await screen.findByRole('button', {
      name: /Roll Fireball fire damage \(8d6 fire\)/i,
    });
    expect(rollFromToastBtn).toBeVisible();

    // Clicking roll inside cast toast rolls damage AND keeps cast feedback stacked above DiceToast
    fireEvent.click(rollFromToastBtn);
    expect(rollSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        formula: '8d6',
      }),
    );
    const castStatus = screen.getByRole('status');
    expect(castStatus).toHaveAttribute('data-stacked-above-dice', 'true');
    expect(castStatus).toHaveTextContent(/Cast "Fireball"/i);

    // Casting another spell while DiceToast is visible keeps cast feedback stacked above DiceToast
    fireEvent.click(castButtons[0]!);
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/Cast cantrip "Fire Bolt"/i);
    });
    expect(screen.getByRole('status')).toHaveAttribute('data-stacked-above-dice', 'true');
    expect(useRollStore.getState().toastVisible).toBe(true);

    // Opening Upcast picker for Fireball shows scaled dice next to every slot level
    rollSpy.mockClear();
    fireEvent.click(screen.getByRole('button', { name: /Upcast Fireball at higher slot level/i }));
    expect(screen.getByText('9d6 fire')).toBeVisible();
    expect(screen.getByText('10d6 fire')).toBeVisible();
    expect(screen.getByText('14d6 fire')).toBeVisible();

    // Selecting 5th level slot expends slot without auto-rolling and provides 10d6 roll action in toast
    fireEvent.click(screen.getByRole('button', { name: /5th Level/i }));
    await waitFor(() => {
      expect(api.expendSpellSlot).toHaveBeenCalledWith('5', 2);
    });
    expect(rollSpy).not.toHaveBeenCalled();
    expect(
      await screen.findByRole('button', {
        name: /Roll Fireball \(5th Level\) fire damage \(10d6 fire\)/i,
      }),
    ).toBeVisible();
  });
});

describe('InventoryTab Equipped / Unequipped split & Gear Reordering', () => {
  it('separates Equipped and Unequipped items with headings and supports reordering via buttons and drag-and-drop', () => {
    const { api } = makeWizardFixture();

    render(<InventoryTab api={api} />);

    // Equipped section includes both standard equipped items (2) and custom equipped item (1) = 3
    expect(screen.getByText('Equipped (3)')).toBeVisible();
    expect(screen.getByText('Unequipped (2)')).toBeVisible();

    // Reorder inside Equipped via move down button
    fireEvent.click(screen.getByRole('button', { name: 'Move Robe of the Archmagi down' }));
    expect(api.reorderInventoryItem).toHaveBeenCalledWith('inv_robe', 'inv_dagger', {
      targetEquipped: true,
    });

    // Drag Unequipped item (Hempen Rope) via pointer drag handle into Equipped section -> live preview + floating overlay + commit
    const ropeHandle = screen.getByRole('button', { name: 'Drag to reorder Hempen Rope' });
    const equippedSection = document.querySelector('[data-gear-section="equipped"]') as HTMLElement;
    expect(equippedSection).not.toBeNull();

    const originalElementFromPoint = document.elementFromPoint;
    document.elementFromPoint = vi.fn().mockReturnValue(equippedSection);

    try {
      fireEvent.pointerDown(ropeHandle, {
        pointerId: 1,
        pointerType: 'mouse',
        button: 0,
        clientX: 100,
        clientY: 300,
      });
      // Move past activation threshold over Equipped section
      fireEvent.pointerMove(window, {
        pointerId: 1,
        pointerType: 'mouse',
        clientX: 100,
        clientY: 120,
      });

      // Floating drag overlay should appear with live "→ Equip" indicator and live updated section counts
      const overlay = document.querySelector('[data-gear-drag-overlay="true"]');
      expect(overlay).not.toBeNull();
      expect(overlay).toHaveTextContent(/→ Equip/i);
      expect(screen.getByText('Equipped (4)')).toBeVisible();
      expect(screen.getByText('Unequipped (1)')).toBeVisible();

      // Release pointer to commit move into Equipped after Dagger
      fireEvent.pointerUp(window, { pointerId: 1, pointerType: 'mouse' });
      expect(document.querySelector('[data-gear-drag-overlay="true"]')).toBeNull();
      expect(api.reorderInventoryItem).toHaveBeenCalledWith('inv_rope', 'inv_dagger', {
        targetEquipped: true,
        position: 'after',
      });
    } finally {
      document.elementFromPoint = originalElementFromPoint;
    }
  });
});
