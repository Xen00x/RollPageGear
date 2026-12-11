import { describe, expect, it } from 'vitest';
import type { CompendiumSpell } from '@/db/schemas';
import {
  buildSpellNameIndex,
  parseBonusSpellRef,
  resolveBonusSpellRef,
} from '@/engine/spellLimits';

function makeSpell(
  id: string,
  name: string,
  source: string,
  edition: '2014' | '2024',
  level = 1,
): CompendiumSpell {
  return {
    id,
    name,
    source,
    edition,
    entries: [],
    level,
    school: 'abjuration',
    castingTime: '1 action',
    range: 'Self',
    components: { verbal: true, somatic: true },
    duration: 'Instantaneous',
    concentration: false,
    ritual: false,
    classes: ['Artificer'],
    tags: [],
  };
}

describe('bonusSpells resolution', () => {
  const spells = [
    makeSpell('heroism_phb', 'Heroism', 'PHB', '2014', 1),
    makeSpell('heroism_xphb', 'Heroism', 'XPHB', '2024', 1),
    makeSpell('shield_phb', 'Shield', 'PHB', '2014', 1),
    makeSpell('branding-smite_phb', 'Branding Smite', 'PHB', '2014', 2),
    makeSpell('mass-cure-wounds_phb', 'Mass Cure Wounds', 'PHB', '2014', 5),
  ];
  const byId = new Map(spells.map((sp) => [sp.id, sp]));
  const byName = buildSpellNameIndex(spells);

  it('resolves exact entity IDs directly', () => {
    expect(resolveBonusSpellRef('shield_phb', byId, byName, '2014')?.id).toBe(
      'shield_phb',
    );
  });

  it('resolves lowercase name-based subclass bonusSpells (e.g. Battle Smith)', () => {
    expect(resolveBonusSpellRef('heroism', byId, byName, '2014')?.id).toBe(
      'heroism_phb',
    );
    expect(resolveBonusSpellRef('heroism', byId, byName, '2024')?.id).toBe(
      'heroism_xphb',
    );
    expect(resolveBonusSpellRef('branding smite', byId, byName, '2014')?.id).toBe(
      'branding-smite_phb',
    );
    expect(resolveBonusSpellRef('mass cure wounds', byId, byName, '2014')?.id).toBe(
      'mass-cure-wounds_phb',
    );
  });

  it('handles source and hash tags cleanly and isolates editions in Strict RAW', () => {
    expect(parseBonusSpellRef('heroism|xphb#c')).toEqual({
      raw: 'heroism|xphb#c',
      nameKey: 'heroism',
      sourceHint: 'xphb',
    });
    // Strict RAW (default): blocks cross-edition xphb lookup on a 2014 character
    expect(resolveBonusSpellRef('heroism|xphb#c', byId, byName, '2014')).toBeNull();
    // Explicit cross-edition opt-in (Campaign / Homebrew): resolves to xphb
    expect(
      resolveBonusSpellRef('heroism|xphb#c', byId, byName, '2014', {
        allowCrossEdition: true,
      })?.id,
    ).toBe('heroism_xphb');
  });
});
