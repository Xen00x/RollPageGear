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

    const noticeMd = readFileSync(
      path.resolve(process.cwd(), 'NOTICE.md'),
      'utf8',
    );
    expect(noticeMd).toContain('SRD 5.2.1');
  });

  it('stamps srdVersion & originId, removes TCE 2014 spell-list leaks, and matches SRD 5.2.1 errata', () => {
    const spells = JSON.parse(
      readFileSync(path.join(COMPENDIUM_DIR, 'spells.json'), 'utf8'),
    ) as Array<{
      id: string;
      edition: '2014' | '2024';
      school: string;
      classes: string[];
      components: { verbal: boolean; somatic: boolean; material?: string };
      srdVersion?: string;
      originId?: string;
    }>;

    // Every spell has provenance metadata
    for (const sp of spells) {
      expect(sp.srdVersion).toBe(sp.edition === '2024' ? '5.2.1' : '5.1');
      expect(sp.originId).toBeTruthy();
    }

    // 2014 spell lists must contain exactly 778 base SRD 5.1 spell-class pairs (0 TCE optional additions)
    const pairs2014 = spells
      .filter((s) => s.edition === '2014')
      .reduce((acc, s) => acc + s.classes.length, 0);
    expect(pairs2014).toBe(778);

    const aid2014 = spells.find((s) => s.id === 'aid_phb');
    expect(aid2014?.classes).not.toContain('Bard');
    expect(aid2014?.classes).not.toContain('Ranger');

    // SRD 5.2.1 spell fixes
    const pwh2024 = spells.find((s) => s.id === 'power-word-heal_xphb');
    expect(pwh2024?.components.somatic).toBe(false);

    const flaming2024 = spells.find((s) => s.id === 'flaming-sphere_xphb');
    expect(flaming2024?.school).toBe('conjuration');

    // Class choiceSpecs & 2024 Epic Boon level 19
    const classesBundle = JSON.parse(
      readFileSync(path.join(COMPENDIUM_DIR, 'classes.json'), 'utf8'),
    ) as {
      classes: Array<{
        id: string;
        edition: '2014' | '2024';
        asiLevels: number[];
        featuresByLevel: Record<string, Array<{ choiceSpec?: unknown }>>;
      }>;
    };
    let specCount = 0;
    for (const cls of classesBundle.classes) {
      if (cls.edition === '2024') {
        expect(cls.asiLevels).toContain(19);
      }
      for (const feats of Object.values(cls.featuresByLevel)) {
        for (const f of feats) {
          if (f.choiceSpec) specCount += 1;
        }
      }
    }
    expect(specCount).toBeGreaterThanOrEqual(20);
  });
});
