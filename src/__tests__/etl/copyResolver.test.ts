import { describe, expect, it } from 'vitest';
import { resolveCopies, type JsonRecord } from '@/etl/copyResolver';

describe('resolveCopies', () => {
  it('resolves basic _copy inheritance and overrides child fields', () => {
    const records: JsonRecord[] = [
      {
        name: 'Base Goblin',
        source: 'MM',
        size: ['S'],
        hp: { average: 7 },
        page: 166,
        srd: true,
        entries: ['Base entry'],
      },
      {
        name: 'Goblin Boss',
        source: 'MM',
        _copy: {
          name: 'Base Goblin',
          source: 'MM',
        },
        hp: { average: 21 },
      },
    ];

    const resolved = resolveCopies(records);
    const boss = resolved[1];
    expect(boss).toBeDefined();
    expect(boss?.name).toBe('Goblin Boss');
    expect(boss?.size).toEqual(['S']);
    expect(boss?.hp).toEqual({ average: 21 });
    expect(boss?._copy).toBeUndefined();
    // Metadata like srd/page are skipped unless _preserve is specified
    expect(boss?.srd).toBeUndefined();
    expect(boss?.page).toBeUndefined();
  });

  it('respects _preserve when copying metadata fields', () => {
    const records: JsonRecord[] = [
      {
        name: 'Base Spell',
        source: 'PHB',
        page: 241,
        srd: true,
      },
      {
        name: 'Copied Spell',
        source: 'XPHB',
        _copy: {
          name: 'Base Spell',
          source: 'PHB',
          _preserve: { page: true },
        },
      },
    ];

    const resolved = resolveCopies(records);
    expect(resolved[1]?.page).toBe(241);
    expect(resolved[1]?.srd).toBeUndefined();
  });

  it('supports _mod operations: replaceArr, appendArr, prependArr, removeArr, replaceTxt, appendEntries', () => {
    const records: JsonRecord[] = [
      {
        name: 'Base Feature',
        source: 'PHB',
        entries: [
          { type: 'entries', name: 'Alpha', entries: ['Hit the Alpha foe.'] },
          { type: 'entries', name: 'Beta', entries: ['Protect the Beta ally.'] },
          { type: 'entries', name: 'Gamma', entries: ['Guard Gamma gate.'] },
        ],
      },
      {
        name: 'Modified Feature',
        source: 'XPHB',
        _copy: {
          name: 'Base Feature',
          source: 'PHB',
          _mod: {
            entries: [
              {
                mode: 'replaceArr',
                replace: 'Beta',
                items: { type: 'entries', name: 'Beta Plus', entries: ['Protect the Beta ally with advantage.'] },
              },
              {
                mode: 'removeArr',
                names: ['Gamma'],
              },
              {
                mode: 'prependArr',
                items: 'Intro line',
              },
              {
                mode: 'appendArr',
                items: { type: 'entries', name: 'Omega', entries: ['Final Alpha note.'] },
              },
              {
                mode: 'appendEntries',
                items: 'Closing note',
              },
              {
                mode: 'replaceTxt',
                replace: 'Alpha',
                with: 'Prime',
              },
            ],
          },
        },
      },
    ];

    const resolved = resolveCopies(records);
    const modified = resolved[1];
    expect(modified).toBeDefined();

    const entries = modified?.entries as unknown[];
    expect(entries).toHaveLength(5);
    expect(entries[0]).toBe('Intro line');
    expect(entries[1]).toEqual({
      type: 'entries',
      name: 'Prime',
      entries: ['Hit the Prime foe.'],
    });
    expect(entries[2]).toEqual({
      type: 'entries',
      name: 'Beta Plus',
      entries: ['Protect the Beta ally with advantage.'],
    });
    expect(entries[3]).toEqual({
      type: 'entries',
      name: 'Omega',
      entries: ['Final Prime note.'],
    });
    expect(entries[4]).toBe('Closing note');
  });

  it('resolves multi-level _copy chains recursively without mutating parents', () => {
    const records: JsonRecord[] = [
      {
        name: 'Grandparent',
        source: 'PHB',
        entries: ['One'],
      },
      {
        name: 'Parent',
        source: 'PHB',
        _copy: {
          name: 'Grandparent',
          source: 'PHB',
          _mod: {
            entries: { mode: 'appendArr', items: 'Two' },
          },
        },
      },
      {
        name: 'Child',
        source: 'XPHB',
        _copy: {
          name: 'Parent',
          source: 'PHB',
          _mod: {
            entries: { mode: 'appendArr', items: 'Three' },
          },
        },
      },
    ];

    const resolved = resolveCopies(records);
    expect(resolved[0]?.entries).toEqual(['One']);
    expect(resolved[1]?.entries).toEqual(['One', 'Two']);
    expect(resolved[2]?.entries).toEqual(['One', 'Two', 'Three']);
  });

  it('throws a descriptive error on circular _copy references', () => {
    const records: JsonRecord[] = [
      {
        name: 'Cycle A',
        source: 'PHB',
        _copy: { name: 'Cycle B', source: 'PHB' },
      },
      {
        name: 'Cycle B',
        source: 'PHB',
        _copy: { name: 'Cycle A', source: 'PHB' },
      },
    ];

    expect(() => resolveCopies(records)).toThrow(/circular _copy/i);
  });

  it('throws a descriptive error when _copy target is missing', () => {
    const records: JsonRecord[] = [
      {
        name: 'Orphan',
        source: 'PHB',
        _copy: { name: 'Nonexistent', source: 'PHB' },
      },
    ];

    expect(() => resolveCopies(records)).toThrow(/missing _copy target/i);
  });
});
