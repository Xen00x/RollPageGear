import { describe, expect, it } from 'vitest';
import type {
  CharacterRecord,
  CompendiumClass,
  CompendiumFeat,
  CompendiumSpecies,
  CompendiumSubclass,
} from '@/db/schemas';
import { EMPTY_COMPENDIUM_CONTEXT, type CompendiumContext } from '@/engine/compendiumContext';
import { countPendingChoices, resolvePendingChoices } from '@/engine/choiceResolver';
import { createDemoDataset } from '@/etl/demoDataset';

const DEMO = createDemoDataset();

function findClass(name: string, edition: '2014' | '2024'): CompendiumClass {
  const found = DEMO.classes.find((c) => c.name === name && c.edition === edition);
  if (!found) throw new Error(`Missing demo class ${name} (${edition})`);
  return found;
}

function findSubclass(name: string, edition: '2014' | '2024'): CompendiumSubclass {
  const found = DEMO.subclasses.find((s) => s.name === name && s.edition === edition);
  if (!found) throw new Error(`Missing demo subclass ${name} (${edition})`);
  return found;
}

function findSpecies(name: string, edition: '2014' | '2024'): CompendiumSpecies {
  const found = DEMO.species.find((s) => s.name === name && s.edition === edition);
  if (!found) throw new Error(`Missing demo species ${name} (${edition})`);
  return found;
}

function findBackground(name: string, edition: '2014' | '2024') {
  const found = DEMO.backgrounds.find((b) => b.name === name && b.edition === edition);
  if (!found) throw new Error(`Missing demo background ${name} (${edition})`);
  return found;
}

function findFeat(name: string, edition: '2014' | '2024'): CompendiumFeat {
  const found = DEMO.feats.find((f) => f.name === name && f.edition === edition);
  if (!found) throw new Error(`Missing demo feat ${name} (${edition})`);
  return found;
}

function makeBaseCharacter(overrides: Partial<CharacterRecord> = {}): CharacterRecord {
  return {
    id: 'char_choice_1',
    name: 'Choice Tester',
    edition: '2024',
    updatedAt: 1000,
    revision: 1,
    rulesConfig: {
      allowedSources: ['PHB', 'XPHB'],
      hpMode: 'fixed',
      abilityGenMethod: 'standardArray',
      useTashaAbilityRules: false,
    },
    choices: {
      baseAbilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
      speciesId: null,
      backgroundId: null,
      classes: [],
      selections: {},
      preparedSpellIds: [],
      inventory: [],
    },
    state: {
      currentHp: 10,
      tempHp: 0,
      usedSpellSlots: {},
      hitDiceUsed: {},
      deathSaves: { successes: 0, failures: 0 },
      activeConditions: [],
      activeToggles: [],
      currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
      customOverrides: {},
    },
    custom: {
      features: [],
      items: [],
      spells: [],
      modifiers: [],
    },
    ...overrides,
  };
}

function buildContext(partial: Partial<CompendiumContext>): CompendiumContext {
  return {
    ...EMPTY_COMPENDIUM_CONTEXT,
    ...partial,
  };
}

describe('resolvePendingChoices', () => {
  it('detects missing species, background, and starting class on a blank character', () => {
    const pending = resolvePendingChoices(makeBaseCharacter(), EMPTY_COMPENDIUM_CONTEXT);
    expect(pending.map((p) => p.category)).toEqual(['species', 'background', 'class']);
    expect(countPendingChoices(pending)).toBe(3);
  });

  it('handles 2014 fixed species vs Tasha rules vs flexible species ability bonuses', () => {
    const elf2014 = findSpecies('Elf', '2014');
    const acolyte2014 = findBackground('Acolyte', '2014');
    const fighter2014 = findClass('Fighter', '2014');

    // Standard 2014 fixed species -> no ability bonus choice needed
    const charStandard = makeBaseCharacter({
      edition: '2014',
      choices: {
        ...makeBaseCharacter().choices,
        speciesId: elf2014.id,
        backgroundId: acolyte2014.id,
        classes: [{ classId: fighter2014.id, level: 1, hpPerLevel: [] }],
        selections: {
          [`class:skills:${fighter2014.id}`]: ['athletics', 'perception'],
          [`${fighter2014.id}_fighting_style`]: ['Defense'],
        },
      },
    });
    const ctxStandard = buildContext({
      species: elf2014,
      background: acolyte2014,
      classes: { [fighter2014.id]: fighter2014 },
    });
    expect(resolvePendingChoices(charStandard, ctxStandard)).toEqual([]);

    // Tasha enabled -> requires tasha:ability (3 points)
    const charTasha = {
      ...charStandard,
      rulesConfig: { ...charStandard.rulesConfig, useTashaAbilityRules: true },
    };
    const pendingTasha = resolvePendingChoices(charTasha, ctxStandard);
    expect(pendingTasha).toHaveLength(1);
    expect(pendingTasha[0]).toMatchObject({
      selectionKey: 'tasha:ability',
      category: 'ability',
      requiredCount: 3,
      selectedCount: 0,
      remainingCount: 3,
    });

    // Flexible 2014 species (e.g., Half-Elf +1/+1)
    const halfElf: CompendiumSpecies = {
      ...elf2014,
      id: 'half_elf_phb',
      name: 'Half-Elf',
      abilityBonuses: { cha: 2 },
      abilityBonusFlexible: [{ count: 2, amount: 1 }],
    };
    const pendingFlex = resolvePendingChoices(
      { ...charStandard, choices: { ...charStandard.choices, speciesId: halfElf.id } },
      buildContext({ ...ctxStandard, species: halfElf }),
    );
    expect(pendingFlex).toHaveLength(1);
    expect(pendingFlex[0]).toMatchObject({
      selectionKey: 'species:ability',
      requiredCount: 2,
      remainingCount: 2,
    });
  });

  it('requires 2024 background ability bonuses and 2024 Human Origin Feat (but not Elf)', () => {
    const human2024 = findSpecies('Human', '2024');
    const elf2024 = findSpecies('Elf', '2024');
    const soldier2024 = findBackground('Soldier', '2024');
    const rogue2024 = findClass('Rogue', '2024');

    const charHuman = makeBaseCharacter({
      edition: '2024',
      choices: {
        ...makeBaseCharacter().choices,
        speciesId: human2024.id,
        backgroundId: soldier2024.id,
        classes: [{ classId: rogue2024.id, level: 1, hpPerLevel: [] }],
        selections: {
          'background:ability': ['dex:+2'], // 2 of 3 points selected -> 1 remaining
          [`class:skills:${rogue2024.id}`]: ['stealth', 'perception', 'acrobatics', 'sleightOfHand'],
          [`${rogue2024.id}_expertise_1`]: ['stealth', 'perception'],
          [`${rogue2024.id}_weapon_mastery_1`]: ['Rapier', 'Dagger'],
        },
      },
    });

    const pendingHuman = resolvePendingChoices(
      charHuman,
      buildContext({
        species: human2024,
        background: soldier2024,
        classes: { [rogue2024.id]: rogue2024 },
      }),
    );

    expect(pendingHuman.map((p) => p.selectionKey)).toEqual([
      'background:ability',
      'species:originFeat',
    ]);
    expect(pendingHuman[0]?.remainingCount).toBe(1);
    expect(pendingHuman[1]?.category).toBe('feat');
    expect(countPendingChoices(pendingHuman)).toBe(2);

    // Elf 2024 does NOT have species:originFeat
    const pendingElf = resolvePendingChoices(
      { ...charHuman, choices: { ...charHuman.choices, speciesId: elf2024.id } },
      buildContext({
        species: elf2024,
        background: soldier2024,
        classes: { [rogue2024.id]: rogue2024 },
      }),
    );
    expect(pendingElf.map((p) => p.selectionKey)).toEqual(['background:ability']);
  });

  it('handles subclass levels accurately: 2014 Cleric L1, Wizard L2 vs 2024 all L3, without duplicate ChoiceSpec', () => {
    const cleric2014 = findClass('Cleric', '2014');
    const cleric2024 = findClass('Cleric', '2024');
    const life2014 = findSubclass('Life Domain', '2014');
    const wizard2014 = findClass('Wizard', '2014');
    const wizard2024 = findClass('Wizard', '2024');
    const elf2014 = findSpecies('Elf', '2014');
    const elf2024 = findSpecies('Elf', '2024');
    const acolyte2014 = findBackground('Acolyte', '2014');
    const acolyte2024 = findBackground('Acolyte', '2024');

    // 2014 Cleric L1 needs subclass immediately
    const c2014 = makeBaseCharacter({
      edition: '2014',
      choices: {
        ...makeBaseCharacter().choices,
        speciesId: elf2014.id,
        backgroundId: acolyte2014.id,
        classes: [{ classId: cleric2014.id, level: 1, hpPerLevel: [] }],
        selections: { [`class:skills:${cleric2014.id}`]: ['insight', 'religion'] },
      },
    });
    const pCleric2014 = resolvePendingChoices(
      c2014,
      buildContext({
        species: elf2014,
        background: acolyte2014,
        classes: { [cleric2014.id]: cleric2014 },
      }),
    );
    expect(pCleric2014.map((p) => p.category)).toEqual(['subclass']);

    // Selecting subclassId resolves it completely (no duplicate subclass ChoiceSpec!)
    const c2014Selected = {
      ...c2014,
      choices: {
        ...c2014.choices,
        classes: [{ classId: cleric2014.id, subclassId: life2014.id, level: 1, hpPerLevel: [] }],
      },
    };
    expect(
      resolvePendingChoices(
        c2014Selected,
        buildContext({
          species: elf2014,
          background: acolyte2014,
          classes: { [cleric2014.id]: cleric2014 },
          subclasses: { [life2014.id]: life2014 },
        }),
      ),
    ).toEqual([]);

    // 2024 Cleric L2 does NOT need subclass yet
    const c2024L2 = makeBaseCharacter({
      edition: '2024',
      choices: {
        ...makeBaseCharacter().choices,
        speciesId: elf2024.id,
        backgroundId: acolyte2024.id,
        classes: [{ classId: cleric2024.id, level: 2, hpPerLevel: [] }],
        selections: {
          'background:ability': ['wis:+2', 'cha:+1'],
          [`class:skills:${cleric2024.id}`]: ['insight', 'religion'],
        },
      },
    });
    expect(
      resolvePendingChoices(
        c2024L2,
        buildContext({
          species: elf2024,
          background: acolyte2024,
          classes: { [cleric2024.id]: cleric2024 },
        }),
      ),
    ).toEqual([]);

    // 2014 Wizard L2 needs subclass; 2024 Wizard L2 needs Scholar Expertise (NOT subclass!)
    const w2014L2 = makeBaseCharacter({
      edition: '2014',
      choices: {
        ...makeBaseCharacter().choices,
        speciesId: elf2014.id,
        backgroundId: acolyte2014.id,
        classes: [{ classId: wizard2014.id, level: 2, hpPerLevel: [] }],
        selections: { [`class:skills:${wizard2014.id}`]: ['arcana', 'history'] },
      },
    });
    expect(
      resolvePendingChoices(
        w2014L2,
        buildContext({
          species: elf2014,
          background: acolyte2014,
          classes: { [wizard2014.id]: wizard2014 },
        }),
      ).map((p) => p.category),
    ).toEqual(['subclass']);

    const w2024L2 = makeBaseCharacter({
      edition: '2024',
      choices: {
        ...makeBaseCharacter().choices,
        speciesId: elf2024.id,
        backgroundId: acolyte2024.id,
        classes: [{ classId: wizard2024.id, level: 2, hpPerLevel: [] }],
        selections: {
          'background:ability': ['int:+2', 'wis:+1'],
          [`class:skills:${wizard2024.id}`]: ['arcana', 'history'],
        },
      },
    });
    const pWiz2024L2 = resolvePendingChoices(
      w2024L2,
      buildContext({
        species: elf2024,
        background: acolyte2024,
        classes: { [wizard2024.id]: wizard2024 },
      }),
    );
    expect(pWiz2024L2.map((p) => p.id)).toEqual([`${wizard2024.id}_scholar_expertise`]);
  });

  it('tracks ASI slots, partial ASIs, and feat abilityChoices (e.g. Resilient)', () => {
    const fighter2024 = findClass('Fighter', '2024');
    const champion2024 = findSubclass('Champion', '2024');
    const elf2024 = findSpecies('Elf', '2024');
    const soldier2024 = findBackground('Soldier', '2024');
    const resilient2024 = findFeat('Resilient', '2024');

    const char = makeBaseCharacter({
      edition: '2024',
      choices: {
        ...makeBaseCharacter().choices,
        speciesId: elf2024.id,
        backgroundId: soldier2024.id,
        classes: [
          { classId: fighter2024.id, subclassId: champion2024.id, level: 6, hpPerLevel: [] },
        ],
        selections: {
          'background:ability': ['str:+2', 'con:+1'],
          [`class:skills:${fighter2024.id}`]: ['athletics', 'perception'],
          [`${fighter2024.id}_fighting_style`]: ['Dueling'],
          [`${fighter2024.id}_weapon_mastery_1`]: ['Longsword', 'Greatsword', 'Rapier', 'Dagger'],
          [`asi:${fighter2024.id}:4`]: [`feat:${resilient2024.id}`], // Resilient needs feat_ability!
          [`asi:${fighter2024.id}:6`]: ['str:+1'], // Partial ASI -> 1 point remaining
        },
      },
    });

    const pending = resolvePendingChoices(
      char,
      buildContext({
        species: elf2024,
        background: soldier2024,
        classes: { [fighter2024.id]: fighter2024 },
        subclasses: { [champion2024.id]: champion2024 },
        feats: { [resilient2024.id]: resilient2024 },
      }),
    );

    expect(pending.map((p) => p.selectionKey)).toEqual([
      `feat_ability:${resilient2024.id}`,
      `asi:${fighter2024.id}:6`,
    ]);
    expect(pending[0]).toMatchObject({
      category: 'ability',
      requiredCount: 1,
      remainingCount: 1,
    });
    expect(pending[1]).toMatchObject({
      category: 'asi',
      requiredCount: 2,
      selectedCount: 1,
      remainingCount: 1,
    });
    expect(countPendingChoices(pending)).toBe(2);
  });

  it('resolves subclass feature ChoiceSpecs when subclass is active and level is reached', () => {
    const fighter2024 = findClass('Fighter', '2024');
    const champion2024 = findSubclass('Champion', '2024');
    const elf2024 = findSpecies('Elf', '2024');
    const soldier2024 = findBackground('Soldier', '2024');

    const subclassWithChoice: CompendiumSubclass = {
      ...champion2024,
      featuresByLevel: {
        ...champion2024.featuresByLevel,
        '3': [
          ...(champion2024.featuresByLevel['3'] ?? []),
          {
            id: 'champ_bonus_skill',
            name: 'Champion Training',
            level: 3,
            entries: ['Choose an extra skill.'],
            choiceSpec: {
              id: 'champ_extra_skill',
              label: 'Дополнительный навык Чемпиона',
              kind: 'skill',
              count: 1,
              from: ['acrobatics', 'athletics'],
              requiredLevel: 3,
            },
          },
        ],
      },
    };

    const char = makeBaseCharacter({
      edition: '2024',
      choices: {
        ...makeBaseCharacter().choices,
        speciesId: elf2024.id,
        backgroundId: soldier2024.id,
        classes: [
          { classId: fighter2024.id, subclassId: subclassWithChoice.id, level: 3, hpPerLevel: [] },
        ],
        selections: {
          'background:ability': ['str:+2', 'con:+1'],
          [`class:skills:${fighter2024.id}`]: ['athletics', 'perception'],
          [`${fighter2024.id}_fighting_style`]: ['Dueling'],
          [`${fighter2024.id}_weapon_mastery_1`]: ['Longsword', 'Greatsword', 'Rapier', 'Dagger'],
        },
      },
    });

    const pending = resolvePendingChoices(
      char,
      buildContext({
        species: elf2024,
        background: soldier2024,
        classes: { [fighter2024.id]: fighter2024 },
        subclasses: { [subclassWithChoice.id]: subclassWithChoice },
      }),
    );

    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({
      id: 'champ_extra_skill',
      category: 'skill',
      remainingCount: 1,
      options: ['acrobatics', 'athletics'],
    });
  });
});
