import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { compendiumDb } from '@/db/compendiumDb';
import { EntryRenderer, resolveCompendiumReference } from '@/engine/entryRenderer';
import type { EntryNode } from '@/types/entries';

afterEach(async () => {
  cleanup();
  await compendiumDb.spells.clear();
  await compendiumDb.rules.clear();
});

describe('EntryRenderer', () => {
  it('renders nested entries, inset callouts, lists, tables, and ability formulas', () => {
    const entries: EntryNode[] = [
      {
        type: 'entries',
        name: 'Arcane Burst',
        entries: [
          'Cast {@spell Fireball|PHB|fireball} to inflict {@damage 8d6} fire damage on a failed {@dc 15} save.',
          {
            type: 'insetReadaloud',
            name: 'Read Aloud',
            entries: ['A bead of flame streaks outward.'],
          },
        ],
      },
      {
        type: 'list',
        items: [
          'Simple bullet item',
          {
            type: 'item',
            name: 'Melee Strike',
            entry: '{@atk mw} {@hit +7} to hit, {@h}{@damage 1d8 + 4} slashing damage.',
            entries: ['Target must avoid {@condition Prone|XPHB}.'],
          },
        ],
      },
      {
        type: 'table',
        caption: 'Damage Scaling',
        colLabels: ['Slot Level', 'Damage'],
        rows: [
          ['3rd', '{@damage 8d6}'],
          { type: 'row', row: ['4th', '{@damage 9d6}'] },
        ],
      },
      {
        type: 'abilityDc',
        name: 'Spell',
        attributes: ['int'],
      },
      {
        type: 'abilityAttackMod',
        name: 'Spell',
        attributes: ['int', 'cha'],
      },
    ];

    render(<EntryRenderer entries={entries} />);

    expect(screen.getByText('Arcane Burst')).toBeTruthy();
    expect(screen.getByText('Read Aloud')).toBeTruthy();
    expect(screen.getByText('A bead of flame streaks outward.')).toBeTruthy();
    expect(screen.getByText('Simple bullet item')).toBeTruthy();
    expect(screen.getByText('Melee Strike')).toBeTruthy();
    expect(screen.getByText('DC 15')).toBeTruthy();
    expect(screen.getByText('Damage Scaling')).toBeTruthy();
    expect(screen.getByText('Slot Level')).toBeTruthy();
    expect(screen.getByText('3rd')).toBeTruthy();
    expect(screen.getByText('4th')).toBeTruthy();
    expect(screen.getByText('8 + PB + INT')).toBeTruthy();
    expect(screen.getByText('PB + INT / CHA')).toBeTruthy();
  });

  it('invokes onOpenReference when clicking {@spell} and {@condition} tags', () => {
    const onOpenReference = vi.fn();

    render(
      <EntryRenderer
        entries={[
          'Cast {@spell Fireball|PHB|fireball} and apply {@condition Prone|XPHB}.',
        ]}
        onOpenReference={onOpenReference}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'fireball' }));
    expect(onOpenReference).toHaveBeenCalledWith({
      kind: 'spell',
      name: 'Fireball',
      source: 'PHB',
      displayText: 'fireball',
    });

    fireEvent.click(screen.getByRole('button', { name: 'Prone' }));
    expect(onOpenReference).toHaveBeenCalledWith({
      kind: 'condition',
      name: 'Prone',
      source: 'XPHB',
      displayText: 'Prone',
    });
  });

  it('invokes onRollDice when clicking {@damage} and {@hit} tags', () => {
    const onRollDice = vi.fn();

    render(
      <EntryRenderer
        entries={['Attack {@hit +7} for {@damage 8d6} fire damage.']}
        onRollDice={onRollDice}
        rollContextLabel="Fireball"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '+7' }));
    expect(onRollDice).toHaveBeenCalledWith({
      kind: 'hit',
      bonus: 7,
      displayText: '+7',
      label: 'Fireball',
    });

    fireEvent.click(screen.getByRole('button', { name: '8d6' }));
    expect(onRollDice).toHaveBeenCalledWith({
      kind: 'damage',
      formula: '8d6',
      displayText: '8d6',
      label: 'Fireball',
    });
  });

  it('resolves compendium references by name, source, and preferred edition', async () => {
    await compendiumDb.spells.bulkPut([
      {
        id: 'fireball_phb',
        name: 'Fireball',
        source: 'PHB',
        edition: '2014',
        entries: ['2014 Fireball'],
        level: 3,
        school: 'evocation',
        castingTime: '1 action',
        range: '150 feet',
        components: { verbal: true, somatic: true },
        duration: 'Instantaneous',
        concentration: false,
        ritual: false,
        classes: ['Wizard'],
        tags: [],
      },
      {
        id: 'fireball_xphb',
        name: 'Fireball',
        source: 'XPHB',
        edition: '2024',
        entries: ['2024 Fireball'],
        level: 3,
        school: 'evocation',
        castingTime: '1 action',
        range: '150 feet',
        components: { verbal: true, somatic: true },
        duration: 'Instantaneous',
        concentration: false,
        ritual: false,
        classes: ['Wizard'],
        tags: [],
      },
    ]);

    await compendiumDb.rules.put({
      id: 'prone_xphb',
      name: 'Prone',
      source: 'XPHB',
      edition: '2024',
      category: 'condition',
      entries: ['Prone rule text'],
    });

    const explicitSource = await resolveCompendiumReference(
      { kind: 'spell', name: 'fireball', source: 'PHB', displayText: 'fireball' },
      '2024',
    );
    expect(explicitSource).toEqual({
      entityType: 'spell',
      entityId: 'fireball_phb',
    });

    const preferred2024 = await resolveCompendiumReference(
      { kind: 'spell', name: 'Fireball', displayText: 'Fireball' },
      '2024',
    );
    expect(preferred2024).toEqual({
      entityType: 'spell',
      entityId: 'fireball_xphb',
    });

    const conditionMatch = await resolveCompendiumReference({
      kind: 'condition',
      name: 'Prone',
      displayText: 'Prone',
    });
    expect(conditionMatch).toEqual({
      entityType: 'rule',
      entityId: 'prone_xphb',
    });

    const missing = await resolveCompendiumReference({
      kind: 'spell',
      name: 'Nonexistent Spell',
      displayText: 'Nonexistent Spell',
    });
    expect(missing).toBeNull();
  });
});
