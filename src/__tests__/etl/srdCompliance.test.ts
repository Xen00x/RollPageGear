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
  { label: 'Third-party WoW homebrew references', regex: /\|WoW(?:\||"|\})/i },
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

  it('expands all ref* feature nodes, strips non-SRD options, and enforces SRD 5.1/5.2.1 entity metadata', () => {
    const classesBundle = JSON.parse(
      readFileSync(path.join(COMPENDIUM_DIR, 'classes.json'), 'utf8'),
    ) as {
      classes: Array<{
        id: string;
        featuresByLevel: Record<string, Array<{ name: string; entries: unknown[]; choiceSpec?: { from?: string[]; requiredLevel?: number } }>>;
        startingEquipment: string[];
      }>;
      subclasses: Array<{
        id: string;
        featuresByLevel: Record<string, Array<{ name: string; entries: unknown[] }>>;
        bonusSpells?: Record<string, string[]>;
        bonusSpellsByOption?: Record<string, Record<string, string[]>>;
        expandedSpells?: Record<string, string[]>;
      }>;
    };
    const speciesList = JSON.parse(
      readFileSync(path.join(COMPENDIUM_DIR, 'species.json'), 'utf8'),
    ) as Array<{ id: string; edition: '2014' | '2024' }>;
    const backgroundsList = JSON.parse(
      readFileSync(path.join(COMPENDIUM_DIR, 'backgrounds.json'), 'utf8'),
    ) as Array<{ id: string; toolProficiencies: string[] }>;
    const featsList = JSON.parse(
      readFileSync(path.join(COMPENDIUM_DIR, 'feats.json'), 'utf8'),
    ) as Array<{ id: string; prerequisite?: string }>;
    const itemsList = JSON.parse(
      readFileSync(path.join(COMPENDIUM_DIR, 'items.json'), 'utf8'),
    ) as Array<{ id: string; modifiers?: Array<{ target: string; condition?: string }> }>;

    // Zero unexpanded ref* nodes in classes & subclasses
    const unexpandedRefs: string[] = [];
    const scanRefs = (node: unknown, ctxId: string): void => {
      if (Array.isArray(node)) {
        node.forEach((child) => scanRefs(child, ctxId));
      } else if (node && typeof node === 'object') {
        const rec = node as Record<string, unknown>;
        if (typeof rec.type === 'string' && rec.type.startsWith('ref')) {
          unexpandedRefs.push(`${ctxId}:${rec.type}`);
        }
        Object.values(rec).forEach((v) => scanRefs(v, ctxId));
      }
    };
    classesBundle.classes.forEach((c) => scanRefs(c, c.id));
    classesBundle.subclasses.forEach((s) => scanRefs(s, s.id));
    expect(unexpandedRefs).toEqual([]);

    // Exactly 9 playable SRD 5.1 species + 9 playable SRD 5.2.1 species
    expect(speciesList.filter((s) => s.edition === '2014')).toHaveLength(9);
    expect(speciesList.filter((s) => s.edition === '2024')).toHaveLength(9);
    expect(speciesList.some((s) => s.id === 'dwarf_phb' || s.id === 'elf_phb')).toBe(false);

    // 2024 Soldier has Gaming Set tool proficiency
    expect(backgroundsList.find((b) => b.id === 'soldier_xphb')?.toolProficiencies).toContain(
      'Gaming Set (Choice)',
    );

    // 2024 Grappler OR prerequisite & Fighting Style prerequisite
    expect(featsList.find((f) => f.id === 'grappler_xphb')?.prerequisite).toBe(
      'Level 4+, STR 13+ or DEX 13+',
    );
    expect(featsList.find((f) => f.id === 'archery_xphb')?.prerequisite).toBe(
      'Fighting Style feature',
    );

    // 2024 Fighting Styles exclude non-SRD Dueling; Barbarian Weapon Mastery melee-only; Ranger Deft Explorer Lv 2
    const fighter2024 = classesBundle.classes.find((c) => c.id === 'fighter_xphb')!;
    const paladin2024 = classesBundle.classes.find((c) => c.id === 'paladin_xphb')!;
    const ranger2024 = classesBundle.classes.find((c) => c.id === 'ranger_xphb')!;
    const barb2024 = classesBundle.classes.find((c) => c.id === 'barbarian_xphb')!;
    expect(
      fighter2024.featuresByLevel['1']?.find((f) => f.name === 'Fighting Style')?.choiceSpec?.from,
    ).not.toContain('Dueling');
    expect(
      paladin2024.featuresByLevel['2']?.find((f) => f.name === 'Fighting Style')?.choiceSpec?.from,
    ).toContain('Archery');
    expect(
      ranger2024.featuresByLevel['2']?.find((f) => f.name === 'Fighting Style')?.choiceSpec?.from,
    ).toContain('Great Weapon Fighting');
    expect(
      ranger2024.featuresByLevel['2']?.find((f) => f.name === 'Deft Explorer')?.choiceSpec
        ?.requiredLevel,
    ).toBe(2);
    const barbWmFrom = barb2024.featuresByLevel['1']?.find((f) => f.name === 'Weapon Mastery')
      ?.choiceSpec?.from;
    expect(barbWmFrom).not.toContain('Longbow');
    expect(barbWmFrom).toContain('Greataxe');

    // Circle of the Land uses bonusSpellsByOption; The Fiend 2014 uses expandedSpells
    const land2014 = classesBundle.subclasses.find((s) => s.id === 'circle-of-the-land_druid_phb')!;
    const land2024 = classesBundle.subclasses.find((s) => s.id === 'circle-of-the-land_druid_xphb')!;
    const fiend2014 = classesBundle.subclasses.find((s) => s.id === 'the-fiend_warlock_phb')!;
    expect(land2014.bonusSpells).toBeUndefined();
    expect(Object.keys(land2014.bonusSpellsByOption ?? {})).toHaveLength(8);
    expect(land2024.bonusSpells).toBeUndefined();
    expect(Object.keys(land2024.bonusSpellsByOption ?? {})).toHaveLength(4);
    expect(fiend2014.bonusSpells).toBeUndefined();
    expect(fiend2014.expandedSpells?.['1']).toEqual(['burning hands', 'command']);

    // Magic item modifier fidelity
    expect(
      itemsList.find((i) => i.id === 'bracers-of-defense_dmg')?.modifiers?.[0]?.condition,
    ).toBe('unarmored_no_shield');
    expect(
      itemsList.find((i) => i.id === 'quarterstaff-of-the-acrobat_xdmg')?.modifiers,
    ).toBeUndefined();
    expect(itemsList.find((i) => i.id === 'rod-of-alertness_dmg')?.modifiers).toBeUndefined();
    expect(
      itemsList.find((i) => i.id === 'potion-of-hill-giant-strength_dmg')?.modifiers,
    ).toBeUndefined();
    expect(
      itemsList
        .find((i) => i.id === 'stone-of-good-luck_dmg')
        ?.modifiers?.some((m) => m.target === 'check.all'),
    ).toBe(true);

    // 2014 Fighter & Paladin starting kits include melee weapon + focus
    expect(
      classesBundle.classes.find((c) => c.id === 'fighter_phb')?.startingEquipment,
    ).toContain('Longsword');
    expect(
      classesBundle.classes.find((c) => c.id === 'paladin_phb')?.startingEquipment,
    ).toEqual(expect.arrayContaining(['Longsword', 'Shield', 'Amulet']));
  });
});
