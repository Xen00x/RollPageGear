import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const COMPENDIUM_DIR = path.resolve(process.cwd(), 'public', 'compendium');
const COMPENDIUM_FILES = [
  'spells.json',
  'classes.json',
  'species.json',
  'backgrounds.json',
  'feats.json',
  'items.json',
  'rules.json',
];

const SRD_SPELL_CLASSES = new Set([
  'Bard',
  'Cleric',
  'Druid',
  'Paladin',
  'Ranger',
  'Sorcerer',
  'Warlock',
  'Wizard',
]);

const FORBIDDEN_SRD_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: 'Apparatus of Kwalish', regex: /\bApparatus of Kwalish\b/i },
  { label: "Heward's Handy Haversack", regex: /\bHeward's Handy Haversack\b/i },
  { label: "Lolth's Sting", regex: /\bLolth's Sting\b/i },
  { label: 'Planescape/Sigil/Lady of Pain', regex: /\b(?:City of Sigil|Lady of Pain|Planescape)\b/i },
  { label: 'Non-SRD Slaad', regex: /\bSlaad\b/i },
  { label: 'Dragonlance/Krynn', regex: /\b(?:Dragonlance|Krynn|Towers of High Sorcery)\b/i },
  { label: 'Non-SRD sidebars', regex: /A Question of Enmity|A Bard's Repertoire|Honor and Sanity|Dungeon Master's Workshop|Oathbreaker/i },
  { label: 'TCE references', regex: /\|TCE(?:\||"|\})/i },
  { label: '5etools editorial links', regex: /coveryourtracks\.eff\.org|rpg\.stackexchange\.com|\{@5etools\b|\{@note\b/i },
  { label: 'Non-SRD Witch Bolt', regex: /\{@spell\s+witch bolt/i },
];

describe('Built-in SRD 5.1 & 5.2 compendium compliance', () => {
  it('contains zero WotC Product Identity leaks or 5etools editorial notes across all published shards', () => {
    for (const file of COMPENDIUM_FILES) {
      const content = readFileSync(path.join(COMPENDIUM_DIR, file), 'utf8');
      for (const { label, regex } of FORBIDDEN_SRD_PATTERNS) {
        expect(content, `${file} must not contain ${label}`).not.toMatch(regex);
      }
    }
  });

  it('lists only the 8 core SRD spellcasting classes on every spell in spells.json', () => {
    const spells = JSON.parse(
      readFileSync(path.join(COMPENDIUM_DIR, 'spells.json'), 'utf8'),
    ) as Array<{ id: string; classes: string[] }>;

    expect(spells.length).toBeGreaterThan(500);
    for (const sp of spells) {
      for (const clsName of sp.classes) {
        expect(
          SRD_SPELL_CLASSES.has(clsName),
          `Spell ${sp.id} contains non-SRD spellcasting class "${clsName}"`,
        ).toBe(true);
      }
    }
  });

  it('bundles complete verified license texts without placeholders in public/licenses.txt', () => {
    const licensesTxt = readFileSync(
      path.resolve(process.cwd(), 'public', 'licenses.txt'),
      'utf8',
    );
    expect(licensesTxt).not.toMatch(/no standalone LICENSE file shipped/i);
    expect(licensesTxt).toContain('react-remove-scroll-bar@2.3.8');
    expect(licensesTxt).toContain('Copyright (c) 2017 Anton Korzunov');
  });
});
