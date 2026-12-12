import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDemoDataset } from '@/etl/demoDataset';
import { normalizeClass } from '@/etl/normalizer';
import { createCompendiumDb } from '@/db/compendiumDb';
import { CompendiumSearchIndex } from '@/db/searchIndex';
import type { CharacterRecord } from '@/db/schemas';
import { CharacterSwitcherSheet } from '@/features/sheet/CharacterSwitcherSheet';
import { HpManagerSheet } from '@/features/sheet/HpManagerSheet';
import { DiceToast } from '@/features/dice/DiceToast';
import { useRollStore } from '@/features/dice/rollStore';
import { QuickRollModeToggle } from '@/features/dice/QuickRollModeToggle';

afterEach(() => {
  cleanup();
  useRollStore.getState().dismissToast();
  useRollStore.setState({
    advantageMode: 'normal',
    advantageOneShot: false,
    lastRoll: null,
    lastRollRequest: null,
    toastVisible: false,
    isTrayOpen: false,
  });
});

function makeTestCharacter(overrides?: Partial<CharacterRecord>): CharacterRecord {
  return {
    id: 'hero-1',
    name: 'Aldric',
    edition: '2024',
    updatedAt: Date.now(),
    revision: 1,
    rulesConfig: {
      allowedSources: ['SRD 5.2.1'],
      hpMode: 'fixed',
      abilityGenMethod: 'standardArray',
      useTashaAbilityRules: false,
      rulesMode: 'strict',
    },
    choices: {
      baseAbilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 8 },
      speciesId: 'human_xphb',
      backgroundId: 'soldier_xphb',
      classes: [{ classId: 'fighter_xphb', level: 3, hpPerLevel: [10, 6, 6] }],
      selections: {},
      preparedSpellIds: [],
      inventory: [],
    },
    state: {
      currentHp: 20,
      tempHp: 0,
      usedSpellSlots: {},
      hitDiceUsed: {},
      deathSaves: { successes: 0, failures: 0 },
      activeConditions: [],
      activeToggles: [],
      currency: { cp: 0, sp: 0, ep: 0, gp: 50, pp: 0 },
      customOverrides: {},
    },
    custom: { features: [], items: [], spells: [], modifiers: [] },
    ...overrides,
  };
}

describe('UI/UX and Full-Pack ETL regressions', () => {
  it('renders CharacterSwitcherSheet as a top drawer with max HP and Duplicate button', async () => {
    const hero = makeTestCharacter();
    const onDuplicate = vi.fn();

    render(
      <CharacterSwitcherSheet
        open={true}
        onOpenChange={() => undefined}
        characters={[hero]}
        activeCharacterId={hero.id}
        activeMaxHp={28}
        onSelectCharacter={() => undefined}
        onDuplicateCharacter={onDuplicate}
      />,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('data-drawer-direction')).toBe('top');
    expect(screen.getByText('20/28 HP')).toBeTruthy();

    const dupBtn = screen.getByRole('button', { name: 'Duplicate Aldric' });
    await act(async () => {
      fireEvent.click(dupBtn);
      await Promise.resolve();
    });
    expect(onDuplicate).toHaveBeenCalledWith('hero-1');
  });

  it('auto-resets one-shot advantage after a d20 check and shows Critical (19)! for expanded crit', () => {
    render(
      <>
        <QuickRollModeToggle />
        <DiceToast />
      </>,
    );

    const advBtn = screen.getByRole('button', { name: 'Advantage for next d20 roll' });
    fireEvent.click(advBtn);
    expect(useRollStore.getState().advantageMode).toBe('advantage');
    expect(useRollStore.getState().advantageOneShot).toBe(true);

    act(() => {
      useRollStore.getState().rollCheckAction({
        label: 'Longsword: Attack',
        bonus: 5,
        critThreshold: 19,
      });
    });
    expect(useRollStore.getState().advantageMode).toBe('normal');
    expect(useRollStore.getState().advantageOneShot).toBe(false);

    // Manually verify DiceToast renders "Critical (19)!" instead of "Natural 20!" when rawD20 is 19
    act(() => {
      useRollStore.setState({
        toastVisible: true,
        lastRoll: {
          label: 'Champion Attack',
          formula: '1d20+5',
          total: 24,
          rolls: [19],
          modifier: 5,
          terms: [{ count: 1, sides: 20, sign: 1, rolls: [19], keptRolls: [19], droppedRolls: [], subtotal: 19 }],
          isCrit: true,
          isFumble: false,
          advantageMode: 'normal',
          rawD20: 19,
          timestamp: Date.now(),
        },
      });
    });
    expect(screen.getByText('Critical (19)!')).toBeTruthy();
  });

  it('supports Resist (1/2) damage and Roll Death Save button in HpManagerSheet', async () => {
    const onDamage = vi.fn();
    const onHeal = vi.fn();
    const onSetDeathSaves = vi.fn();

    const { rerender } = render(
      <HpManagerSheet
        open={true}
        onOpenChange={() => undefined}
        initialMode="damage"
        currentHp={20}
        maxHp={28}
        tempHp={0}
        deathSaves={{ successes: 0, failures: 0 }}
        lifeStatus="alive"
        onApplyDamage={onDamage}
        onApplyHeal={onHeal}
        onSetTempHp={() => undefined}
        onSetDeathSaves={onSetDeathSaves}
      />,
    );

    const input = screen.getByLabelText(/Damage Amount/i);
    fireEvent.change(input, { target: { value: '15' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /½ Resist \(7\)/i }));
      await Promise.resolve();
    });
    expect(onDamage).toHaveBeenCalledWith(7, { isCriticalHit: false });

    rerender(
      <HpManagerSheet
        open={true}
        onOpenChange={() => undefined}
        currentHp={0}
        maxHp={28}
        tempHp={0}
        deathSaves={{ successes: 0, failures: 0 }}
        lifeStatus="dying"
        onApplyDamage={onDamage}
        onApplyHeal={onHeal}
        onSetTempHp={() => undefined}
        onSetDeathSaves={onSetDeathSaves}
      />,
    );

    const rollDeathBtn = screen.getByRole('button', { name: /Roll Death Save/i });
    await act(async () => {
      fireEvent.click(rollDeathBtn);
      await Promise.resolve();
    });
    expect(onSetDeathSaves.mock.calls.length + onHeal.mock.calls.length).toBeGreaterThanOrEqual(1);
  });

  it('supports filtering by source in CompendiumSearchIndex', async () => {
    const db = createCompendiumDb(`test_source_filter_${Date.now()}`);
    const demo = createDemoDataset();
    await db.spells.bulkPut(demo.spells);
    await db.classes.bulkPut(demo.classes);
    await db.subclasses.bulkPut(demo.subclasses);
    await db.species.bulkPut(demo.species);
    await db.backgrounds.bulkPut(demo.backgrounds);
    await db.feats.bulkPut(demo.feats);
    await db.items.bulkPut(demo.items);
    await db.rules.bulkPut(demo.rules);

    const index = new CompendiumSearchIndex();
    await index.buildFromDatabase(db);

    const xphbOnly = index.search('', { source: 'XPHB', entityTypes: ['spell'], limit: 100 });
    expect(xphbOnly.results.length).toBeGreaterThan(0);
    expect(xphbOnly.results.every((r) => r.source === 'XPHB')).toBe(true);

    await db.delete();
  });

  it('keeps srdOnly fighting style choiceSpec isolated while non-SRD packs expand dynamically', () => {
    const rawFighter = {
      name: 'Fighter',
      source: 'XPHB',
      hd: { number: 1, faces: 10 },
      proficiency: ['str', 'con'],
      classFeatures: ['Fighting Style|Fighter|XPHB|1'],
    };
    const rawFeatures = [
      {
        name: 'Fighting Style',
        className: 'Fighter',
        classSource: 'XPHB',
        level: 1,
        entries: [{ type: 'refOptionalfeature', optionalfeature: 'Custom Style|TCE' }],
      },
    ];
    const rawFeatsByKey = new Map<string, Record<string, unknown>>([
      ['archery|xphb', { name: 'Archery', source: 'XPHB', category: 'FS' }],
      ['dueling|xphb', { name: 'Dueling', source: 'XPHB', category: 'FS' }],
      ['defense|xphb', { name: 'Defense', source: 'XPHB', category: 'FS' }],
    ]);
    const rawOptional = new Map<string, Record<string, unknown>>([
      ['custom style|tce', { name: 'Custom Style', source: 'TCE', entries: ['Non-SRD text.'] }],
    ]);

    const srdClass = normalizeClass(rawFighter, rawFeatures, {
      rawFeatsByKey,
      rawOptionalFeaturesByKey: rawOptional,
      srdOnly: true,
    });
    const srdFs = srdClass.featuresByLevel['1']?.[0];
    expect(srdFs?.choiceSpec?.from).not.toContain('Dueling');
    expect(JSON.stringify(srdFs?.entries)).not.toContain('Non-SRD text');

    const fullClass = normalizeClass(rawFighter, rawFeatures, {
      rawFeatsByKey,
      rawOptionalFeaturesByKey: rawOptional,
      srdOnly: false,
    });
    const fullFs = fullClass.featuresByLevel['1']?.[0];
    expect(fullFs?.choiceSpec?.from).toContain('Dueling');
    expect(JSON.stringify(fullFs?.entries)).toContain('Non-SRD text');
  });
});
