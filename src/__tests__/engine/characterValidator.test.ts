import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type {
  CharacterRecord,
  CompendiumBackground,
  CompendiumClass,
  CompendiumFeat,
  CompendiumItem,
  CompendiumSpecies,
  CompendiumSpell,
  CompendiumSubclass,
  Edition,
} from '@/db/schemas';
import { validateOriginAbilityAllocation } from '@/engine/abilityValidation';
import {
  checkFeatEligibility,
  checkMulticlassEligibility,
  validateCharacter,
} from '@/engine/characterValidator';
import { EMPTY_COMPENDIUM_CONTEXT, type CompendiumContext } from '@/engine/compendiumContext';
import { computeCharacterSheet } from '@/engine/modifierPipeline';
import {
  collectActiveItemGrantedSpells,
  computeCharacterSpellQuota,
  resolveBonusSpellRef,
} from '@/engine/spellLimits';
import {
  createEmptyWizardDraft,
  finalizeWizardDraft,
} from '@/features/builder/builderEngine';

const COMPENDIUM_DIR = path.resolve(process.cwd(), 'public', 'compendium');
const classesBundle = JSON.parse(
  readFileSync(path.join(COMPENDIUM_DIR, 'classes.json'), 'utf8'),
) as { classes: CompendiumClass[]; subclasses: CompendiumSubclass[] };
const speciesList = JSON.parse(
  readFileSync(path.join(COMPENDIUM_DIR, 'species.json'), 'utf8'),
) as CompendiumSpecies[];
const backgroundsList = JSON.parse(
  readFileSync(path.join(COMPENDIUM_DIR, 'backgrounds.json'), 'utf8'),
) as CompendiumBackground[];
const featsList = JSON.parse(
  readFileSync(path.join(COMPENDIUM_DIR, 'feats.json'), 'utf8'),
) as CompendiumFeat[];
const itemsList = JSON.parse(
  readFileSync(path.join(COMPENDIUM_DIR, 'items.json'), 'utf8'),
) as CompendiumItem[];
const spellsList = JSON.parse(
  readFileSync(path.join(COMPENDIUM_DIR, 'spells.json'), 'utf8'),
) as CompendiumSpell[];

function findByName<T extends { name: string; edition: Edition }>(
  arr: T[],
  name: string,
  edition: Edition,
): T {
  const found = arr.find(
    (x) => x.name.toLowerCase() === name.toLowerCase() && x.edition === edition,
  );
  if (!found) throw new Error(`Missing ${name} (${edition})`);
  return found;
}

function makeChar(edition: Edition, overrides: Partial<CharacterRecord> = {}): CharacterRecord {
  const base: CharacterRecord = {
    id: `val_${edition}`,
    name: `Validator ${edition}`,
    edition,
    updatedAt: 1700000000000,
    revision: 1,
    rulesConfig: {
      allowedSources: edition === '2024' ? ['XPHB', 'XDMG'] : ['PHB', 'DMG'],
      hpMode: 'fixed',
      abilityGenMethod: 'pointBuy',
      useTashaAbilityRules: false,
      rulesMode: 'strict',
    },
    choices: {
      baseAbilities: { str: 14, dex: 14, con: 14, int: 14, wis: 14, cha: 14 },
      speciesId: null,
      backgroundId: null,
      classes: [],
      selections: {},
      preparedSpellIds: [],
      knownSpellIds: [],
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
    custom: { features: [], items: [], spells: [], modifiers: [] },
  };
  return {
    ...base,
    ...overrides,
    rulesConfig: { ...base.rulesConfig, ...overrides.rulesConfig },
    choices: { ...base.choices, ...overrides.choices },
    state: { ...base.state, ...overrides.state },
  };
}

describe('Central Validator & Static Audit Findings (C-01..C-04, B-02..B-07, M-01..M-03)', () => {
  it('C-01: blocks incomplete characters in Strict RAW but permits explicit Draft save', () => {
    const wizard2024 = findByName(classesBundle.classes, 'Wizard', '2024');
    const elf2024 = findByName(speciesList, 'Elf', '2024');
    const sage2024 = findByName(backgroundsList, 'Sage', '2024');

    const draft = createEmptyWizardDraft('2024');
    draft.name = 'Incomplete Wizard';
    draft.speciesId = elf2024.id;
    draft.backgroundId = sage2024.id;
    draft.classId = wizard2024.id;
    // Deliberately leave background:ability and class:skills unresolved

    const ctx: CompendiumContext = {
      ...EMPTY_COMPENDIUM_CONTEXT,
      species: elf2024,
      background: sage2024,
      classes: { [wizard2024.id]: wizard2024 },
    };

    expect(() =>
      finalizeWizardDraft(draft, ctx, undefined, { enforceStrictValidation: true }),
    ).toThrow(/Cannot create RAW-valid character/i);

    const savedDraft = finalizeWizardDraft(draft, ctx, undefined, { isDraft: true });
    expect(savedDraft.isDraft).toBe(true);

    const result = validateCharacter(savedDraft, ctx);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.code === 'PENDING_CHOICE')).toBe(true);
  });

  it('C-02: rejects +3, +2/+2, duplicates, and ineligible 2024 background abilities', () => {
    const acolyteOptions: ('int' | 'wis' | 'cha')[] = ['int', 'wis', 'cha'];

    expect(
      validateOriginAbilityAllocation(['wis:+2', 'cha:+1'], {
        mode: '2024-background',
        allowedAbilities: acolyteOptions,
      }).valid,
    ).toBe(true);

    expect(
      validateOriginAbilityAllocation(['int:+1', 'wis:+1', 'cha:+1'], {
        mode: '2024-background',
        allowedAbilities: acolyteOptions,
      }).valid,
    ).toBe(true);

    // Reject +3 on a single ability
    expect(
      validateOriginAbilityAllocation(['wis:+3'], {
        mode: '2024-background',
        allowedAbilities: acolyteOptions,
      }).valid,
    ).toBe(false);

    // Reject +2/+2 (4 points)
    expect(
      validateOriginAbilityAllocation(['wis:+2', 'cha:+2'], {
        mode: '2024-background',
        allowedAbilities: acolyteOptions,
      }).valid,
    ).toBe(false);

    // Reject duplicate ability tokens summing to +3
    expect(
      validateOriginAbilityAllocation(['wis:+2', 'wis:+1'], {
        mode: '2024-background',
        allowedAbilities: acolyteOptions,
      }).valid,
    ).toBe(false);

    // Reject out-of-list ability (CON on Acolyte)
    expect(
      validateOriginAbilityAllocation(['wis:+2', 'con:+1'], {
        mode: '2024-background',
        allowedAbilities: acolyteOptions,
      }).valid,
    ).toBe(false);
  });

  it('C-03: enforces feat prerequisites, Epic Boon level 19 gate, and ASI (20) vs Epic Boon (30) caps', () => {
    const fighter2024 = findByName(classesBundle.classes, 'Fighter', '2024');
    const grappler2024 = findByName(featsList, 'Grappler', '2024');
    const epicBoon = featsList.find((f) => f.edition === '2024' && f.category === 'epicBoon');
    expect(epicBoon).toBeDefined();

    const lowChar = makeChar('2024', {
      choices: {
        ...makeChar('2024').choices,
        baseAbilities: { str: 10, dex: 10, con: 14, int: 10, wis: 10, cha: 10 },
        classes: [{ classId: fighter2024.id, level: 4, hpPerLevel: [10, 6, 6, 6] }],
      },
    });
    const ctx: CompendiumContext = {
      ...EMPTY_COMPENDIUM_CONTEXT,
      classes: { [fighter2024.id]: fighter2024 },
      feats: { [grappler2024.id]: grappler2024, [epicBoon!.id]: epicBoon! },
    };

    // Grappler requires STR or DEX 13+
    const grapplerCheck = checkFeatEligibility(grappler2024, {
      character: lowChar,
      ctx,
      totalLevel: 4,
      slotKind: 'asi',
      abilityScores: { str: 10, dex: 10, con: 14, int: 10, wis: 10, cha: 10 },
      existingFeatIds: new Set(),
    });
    expect(grapplerCheck.eligible).toBe(false);

    // Epic Boon requires Level 19+
    const boonAt4 = checkFeatEligibility(epicBoon!, {
      character: lowChar,
      ctx,
      totalLevel: 4,
      slotKind: 'asi',
      abilityScores: { str: 20, dex: 14, con: 14, int: 10, wis: 10, cha: 10 },
      existingFeatIds: new Set(),
    });
    expect(boonAt4.eligible).toBe(false);

    const boonAt19 = checkFeatEligibility(epicBoon!, {
      character: lowChar,
      ctx,
      totalLevel: 19,
      slotKind: 'epicBoon',
      abilityScores: { str: 20, dex: 14, con: 14, int: 10, wis: 10, cha: 10 },
      existingFeatIds: new Set(),
    });
    expect(boonAt19.eligible).toBe(true);

    // ASI caps at 20, while Epic Boon feat ability increases beyond 20 up to 30
    const lvl19Char = makeChar('2024', {
      choices: {
        ...makeChar('2024').choices,
        baseAbilities: { str: 20, dex: 14, con: 14, int: 10, wis: 10, cha: 10 },
        classes: [{ classId: fighter2024.id, level: 19, hpPerLevel: Array(19).fill(6) }],
        selections: {
          [`asi:${fighter2024.id}:4`]: ['str:+2'], // capped at 20!
          [`asi:${fighter2024.id}:19`]: [`feat:${epicBoon!.id}`],
          [`feat_ability:${epicBoon!.id}`]: ['str:+1'], // Epic Boon raises 20 -> 21!
        },
      },
    });
    const sheet = computeCharacterSheet(lvl19Char, ctx);
    expect(sheet.abilities.str.score).toBe(21);
  });

  it('C-04: enforces multiclass ability prerequisites and denies Heavy Armor on Wizard -> Fighter multiclass', () => {
    const wizard2024 = findByName(classesBundle.classes, 'Wizard', '2024');
    const fighter2024 = findByName(classesBundle.classes, 'Fighter', '2024');

    const lowIntFighter = makeChar('2024', {
      choices: {
        ...makeChar('2024').choices,
        baseAbilities: { str: 16, dex: 12, con: 14, int: 8, wis: 10, cha: 10 },
        classes: [{ classId: fighter2024.id, level: 3, hpPerLevel: [10, 6, 6] }],
      },
    });

    const elig = checkMulticlassEligibility(
      lowIntFighter,
      wizard2024,
      { str: 16, dex: 12, con: 14, int: 8, wis: 10, cha: 10 },
      { ...EMPTY_COMPENDIUM_CONTEXT, classes: { [fighter2024.id]: fighter2024 } },
    );
    expect(elig.eligible).toBe(false);
    expect(elig.unmetRequirements.some((r) => r.includes('INT 13+'))).toBe(true);

    // Wizard 1 / Fighter 1 gains Light, Medium, Shield (NOT Heavy Armor!)
    const wizFighter = makeChar('2024', {
      choices: {
        ...makeChar('2024').choices,
        baseAbilities: { str: 14, dex: 12, con: 14, int: 16, wis: 10, cha: 10 },
        classes: [
          { classId: wizard2024.id, level: 1, hpPerLevel: [6] },
          { classId: fighter2024.id, level: 1, hpPerLevel: [6] },
        ],
      },
    });
    const sheet = computeCharacterSheet(wizFighter, {
      ...EMPTY_COMPENDIUM_CONTEXT,
      classes: { [wizard2024.id]: wizard2024, [fighter2024.id]: fighter2024 },
    });
    const armorProfsLower = sheet.proficiencies.armor.map((a) => a.toLowerCase());
    expect(armorProfsLower.some((a) => a.includes('medium'))).toBe(true);
    expect(armorProfsLower.some((a) => a.includes('shield'))).toBe(true);
    expect(armorProfsLower.some((a) => a.includes('heavy'))).toBe(false);
  });

  it('M-01, M-02, M-03: multiclass independent spell quotas, structured item spells, and strict edition isolation', () => {
    const sorc2024 = findByName(classesBundle.classes, 'Sorcerer', '2024');
    const cleric2024 = findByName(classesBundle.classes, 'Cleric', '2024');
    const wiz2014 = findByName(classesBundle.classes, 'Wizard', '2014');
    const pal2014 = findByName(classesBundle.classes, 'Paladin', '2014');
    const wiz2024 = findByName(classesBundle.classes, 'Wizard', '2024');
    const pal2024 = findByName(classesBundle.classes, 'Paladin', '2024');

    // Sorcerer 3 / Cleric 2 (2024): independent quotas 6 & 5
    const sorcCleric = makeChar('2024', {
      choices: {
        ...makeChar('2024').choices,
        classes: [
          { classId: sorc2024.id, level: 3, hpPerLevel: [6, 4, 4] },
          { classId: cleric2024.id, level: 2, hpPerLevel: [5, 5] },
        ],
      },
    });
    const quota = computeCharacterSpellQuota(
      sorcCleric,
      {
        ...EMPTY_COMPENDIUM_CONTEXT,
        classes: { [sorc2024.id]: sorc2024, [cleric2024.id]: cleric2024 },
      },
      new Map(),
      { cha: 3, wis: 3 },
    );
    expect(quota.perClass).toHaveLength(2);
    expect(quota.perClass.find((q) => q.className === 'Sorcerer')?.maxPreparedOrKnown).toBe(6);
    expect(quota.perClass.find((q) => q.className === 'Cleric')?.maxPreparedOrKnown).toBe(5);
    expect(quota.perClass.find((q) => q.className === 'Sorcerer')?.maxSpellLevel).toBe(2);
    expect(quota.perClass.find((q) => q.className === 'Cleric')?.maxSpellLevel).toBe(1);

    // Wizard 3 / Paladin 5: slots 2014 = 4/3/2 (CL 5) vs 2024 = 4/3/3 (CL 6), max class spell level = 2 for both
    const mc2014 = computeCharacterSheet(
      makeChar('2014', {
        choices: {
          ...makeChar('2014').choices,
          classes: [
            { classId: wiz2014.id, level: 3, hpPerLevel: [6, 4, 4] },
            { classId: pal2014.id, level: 5, hpPerLevel: [6, 6, 6, 6, 6] },
          ],
        },
      }),
      { ...EMPTY_COMPENDIUM_CONTEXT, classes: { [wiz2014.id]: wiz2014, [pal2014.id]: pal2014 } },
    );
    expect(mc2014.spellcasting.slots.map((s) => s.max)).toEqual([4, 3, 2]);

    const mc2024 = computeCharacterSheet(
      makeChar('2024', {
        choices: {
          ...makeChar('2024').choices,
          classes: [
            { classId: wiz2024.id, level: 3, hpPerLevel: [6, 4, 4] },
            { classId: pal2024.id, level: 5, hpPerLevel: [6, 6, 6, 6, 6] },
          ],
        },
      }),
      { ...EMPTY_COMPENDIUM_CONTEXT, classes: { [wiz2024.id]: wiz2024, [pal2024.id]: pal2024 } },
    );
    expect(mc2024.spellcasting.slots.map((s) => s.max)).toEqual([4, 3, 3]);

    // M-02: Structured grantedSpells only; prose {@spell} mentions do NOT grant spells
    const wand = itemsList.find((i) => i.edition === '2024' && (i.grantedSpells?.length ?? 0) > 0);
    expect(wand).toBeDefined();
    const proseOnlyItem: CompendiumItem = {
      id: 'prose_ring_xphb',
      name: 'Ring of Mentioning Fireball',
      source: 'SRD 5.2.1',
      edition: '2024',
      entries: ['This ring looks like a {@spell fireball} but grants no spells.'],
      type: 'ring',
      rarity: 'rare',
      weight: 0,
      valueCp: 0,
    };
    const itemSpellsChar = makeChar('2024', {
      choices: {
        ...makeChar('2024').choices,
        inventory: [
          { id: 'i1', itemId: wand!.id, name: wand!.name, quantity: 1, equipped: true, attuned: true },
          { id: 'i2', itemId: proseOnlyItem.id, name: proseOnlyItem.name, quantity: 1, equipped: true, attuned: true },
        ],
      },
    });
    const granted = collectActiveItemGrantedSpells(itemSpellsChar, {
      ...EMPTY_COMPENDIUM_CONTEXT,
      items: {
        [wand!.id]: wand!,
        [proseOnlyItem.id]: proseOnlyItem,
      },
    });
    expect(granted.length).toBeGreaterThan(0);
    expect(granted.some((g) => g.itemName === proseOnlyItem.name)).toBe(false);

    // M-03: Strict RAW blocks cross-edition bonus spell fallback
    const xphbOnlySpell = spellsList.find((s) => s.id === 'fireball_xphb')!;
    const spellById = new Map<string, CompendiumSpell>([[xphbOnlySpell.id, xphbOnlySpell]]);
    const spellByName = new Map<string, CompendiumSpell[]>([['fireball', [xphbOnlySpell]]]);
    expect(resolveBonusSpellRef('fireball', spellById, spellByName, '2014')).toBeNull();
    expect(
      resolveBonusSpellRef('fireball', spellById, spellByName, '2014', {
        allowCrossEdition: true,
      })?.id,
    ).toBe('fireball_xphb');
  });

  it('B-02..B-07: Weapon Mastery no-fallback, Finesse override, Dueling, Unarmed STR 8=0, toggle gating, Divine/Primal Order', () => {
    const fighter2024 = findByName(classesBundle.classes, 'Fighter', '2024');
    const cleric2024 = findByName(classesBundle.classes, 'Cleric', '2024');
    const druid2024 = findByName(classesBundle.classes, 'Druid', '2024');
    const rapier = findByName(itemsList, 'Rapier', '2024');
    const shield = findByName(itemsList, 'Shield', '2024');
    const dagger = findByName(itemsList, 'Dagger', '2024');
    const longsword = findByName(itemsList, 'Longsword', '2024');

    const fightingStyleSpec = fighter2024.featuresByLevel['1']?.find(
      (f) => f.choiceSpec?.kind === 'fightingStyle',
    )?.choiceSpec;
    expect(fightingStyleSpec).toBeDefined();

    // B-02: Empty weapon mastery selection grants NO mastery
    // B-03: Finesse override allows choosing STR even when DEX is higher
    // B-04: Dueling applies with Shield, disabled with a second weapon
    // B-05: Unarmed strike with STR 8 (-1) floors damage to 0
    const char = makeChar('2024', {
      choices: {
        ...makeChar('2024').choices,
        baseAbilities: { str: 8, dex: 16, con: 14, int: 10, wis: 10, cha: 10 },
        classes: [{ classId: fighter2024.id, level: 1, hpPerLevel: [10] }],
        selections: {
          [fightingStyleSpec!.id]: ['Dueling'],
          // weapon mastery deliberately empty!
        },
        inventory: [
          { id: 'w_rapier', itemId: rapier.id, name: rapier.name, quantity: 1, equipped: true },
          { id: 'w_shield', itemId: shield.id, name: shield.name, quantity: 1, equipped: true },
        ],
      },
      state: {
        ...makeChar('2024').state,
        activeToggles: ['rage', 'sneak_attack'], // Illegal on pure Fighter in Strict RAW
      },
    });
    const ctx: CompendiumContext = {
      ...EMPTY_COMPENDIUM_CONTEXT,
      classes: { [fighter2024.id]: fighter2024 },
      items: {
        [rapier.id]: rapier,
        [shield.id]: shield,
        [dagger.id]: dagger,
        [longsword.id]: longsword,
      },
    };

    const sheet = computeCharacterSheet(char, ctx);
    const rapierAtk = sheet.attacks.find((a) => a.id === 'w_rapier')!;
    expect(rapierAtk.mastery).toBeUndefined(); // B-02: no fallback!
    expect(rapierAtk.ability).toBe('dex');
    expect(rapierAtk.canChooseAbility).toBe(true);
    expect(rapierAtk.damageFormula).toBe('1d8 + 5'); // DEX(+3) + Dueling(+2) with Shield, NO Rage/Sneak Attack!
    expect(rapierAtk.damageFormula).not.toContain('d6');

    // B-05: Unarmed strike with STR 8 (-1) -> "0"
    const unarmed = sheet.attacks.find((a) => a.id === 'unarmed_strike')!;
    expect(unarmed.damageFormula).toBe('0');

    // B-03: Explicit weaponAbilityOverrides forces STR on Rapier
    const sheetForcedStr = computeCharacterSheet(
      { ...char, state: { ...char.state, weaponAbilityOverrides: { w_rapier: 'str' } } },
      ctx,
    );
    expect(sheetForcedStr.attacks.find((a) => a.id === 'w_rapier')?.ability).toBe('str');

    // B-04: Adding a second equipped weapon disables Dueling
    const sheetTwoWeapons = computeCharacterSheet(
      {
        ...char,
        choices: {
          ...char.choices,
          inventory: [
            { id: 'w_rapier', itemId: rapier.id, name: rapier.name, quantity: 1, equipped: true },
            { id: 'w_dagger', itemId: dagger.id, name: dagger.name, quantity: 1, equipped: true },
          ],
        },
      },
      ctx,
    );
    expect(sheetTwoWeapons.attacks.find((a) => a.id === 'w_rapier')?.damageFormula).toBe('1d8 + 3');

    // B-07: Cleric Divine Order Protector vs Thaumaturge
    const divineOrderSpec = cleric2024.featuresByLevel['1']?.find(
      (f) => f.name.toLowerCase() === 'divine order',
    )?.choiceSpec;
    expect(divineOrderSpec).toBeDefined();

    const protectorSheet = computeCharacterSheet(
      makeChar('2024', {
        choices: {
          ...makeChar('2024').choices,
          classes: [{ classId: cleric2024.id, level: 1, hpPerLevel: [8] }],
          selections: { [divineOrderSpec!.id]: ['Protector'] },
          inventory: [
            { id: 'w_ls', itemId: longsword.id, name: longsword.name, quantity: 1, equipped: true },
          ],
        },
      }),
      { ...ctx, classes: { [cleric2024.id]: cleric2024 } },
    );
    expect(protectorSheet.proficiencies.armor.some((a) => a.toLowerCase().includes('heavy'))).toBe(true);
    expect(protectorSheet.attacks.find((a) => a.id === 'w_ls')?.proficient).toBe(true);

    const thaumaturgeSheet = computeCharacterSheet(
      makeChar('2024', {
        choices: {
          ...makeChar('2024').choices,
          baseAbilities: { str: 10, dex: 10, con: 14, int: 10, wis: 16, cha: 10 }, // WIS +3
          classes: [{ classId: cleric2024.id, level: 1, hpPerLevel: [8] }],
          selections: { [divineOrderSpec!.id]: ['Thaumaturge'] },
        },
      }),
      { ...ctx, classes: { [cleric2024.id]: cleric2024 } },
    );
    expect(thaumaturgeSheet.skills.arcana.bonus).toBe(3); // INT(0) + WIS(+3)
    expect(thaumaturgeSheet.skills.religion.bonus).toBe(3);

    // B-07: Druid Primal Order Warden vs Magician
    const primalOrderSpec = druid2024.featuresByLevel['1']?.find(
      (f) => f.name.toLowerCase() === 'primal order',
    )?.choiceSpec;
    expect(primalOrderSpec).toBeDefined();

    const wardenSheet = computeCharacterSheet(
      makeChar('2024', {
        choices: {
          ...makeChar('2024').choices,
          classes: [{ classId: druid2024.id, level: 1, hpPerLevel: [8] }],
          selections: { [primalOrderSpec!.id]: ['Warden'] },
          inventory: [
            { id: 'w_ls', itemId: longsword.id, name: longsword.name, quantity: 1, equipped: true },
          ],
        },
      }),
      { ...ctx, classes: { [druid2024.id]: druid2024 } },
    );
    expect(wardenSheet.proficiencies.armor.some((a) => a.toLowerCase().includes('medium'))).toBe(true);
    expect(wardenSheet.attacks.find((a) => a.id === 'w_ls')?.proficient).toBe(true);

    const magicianSheet = computeCharacterSheet(
      makeChar('2024', {
        choices: {
          ...makeChar('2024').choices,
          baseAbilities: { str: 10, dex: 10, con: 14, int: 10, wis: 16, cha: 10 },
          classes: [{ classId: druid2024.id, level: 1, hpPerLevel: [8] }],
          selections: { [primalOrderSpec!.id]: ['Magician'] },
        },
      }),
      { ...ctx, classes: { [druid2024.id]: druid2024 } },
    );
    expect(magicianSheet.skills.arcana.bonus).toBe(3);
    expect(magicianSheet.skills.nature.bonus).toBe(3);
  });

  it('Review edge cases: Barbarian Heavy Armor blocks Rage/Fast Movement, 2024 Stunned imposes Init disadv, 2014 Half-Elf flexible ability cap', () => {
    const barb2024 = findByName(classesBundle.classes, 'Barbarian', '2024');
    const plate2024 = findByName(itemsList, 'Plate Armor', '2024');
    const greataxe2024 = findByName(itemsList, 'Greataxe', '2024');

    const barbHeavy = makeChar('2024', {
      choices: {
        ...makeChar('2024').choices,
        baseAbilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 },
        classes: [{ classId: barb2024.id, level: 5, hpPerLevel: [12, 7, 7, 7, 7] }],
        inventory: [
          { id: 'arm1', itemId: plate2024.id, name: plate2024.name, quantity: 1, equipped: true },
          { id: 'w1', itemId: greataxe2024.id, name: greataxe2024.name, quantity: 1, equipped: true },
        ],
      },
      state: {
        ...makeChar('2024').state,
        activeToggles: ['rage'],
        activeConditions: ['stunned'],
      },
    });
    const barbSheet = computeCharacterSheet(barbHeavy, {
      ...EMPTY_COMPENDIUM_CONTEXT,
      classes: { [barb2024.id]: barb2024 },
      items: { [plate2024.id]: plate2024, [greataxe2024.id]: greataxe2024 },
    });
    // Heavy armor disables Fast Movement (30, not 40) and Rage (no STR save adv, no +2 damage)
    expect(barbSheet.speed.walk).toBe(30);
    expect(barbSheet.saves.str.advantage).toBe(false);
    expect(barbSheet.attacks.find((a) => a.id === 'w1')?.damageFormula).toBe('1d12 + 3');
    // 2024 Stunned imposes Incapacitated -> Disadvantage on Initiative
    expect(barbSheet.initiative.disadvantage).toBe(true);

    // 2014 Half-Elf flexible species:ability blocks illegal +2 to one stat in Strict RAW, allows +1/+1
    const halfElf2014 = findByName(speciesList, 'Half-Elf', '2014');
    const fighter2014 = findByName(classesBundle.classes, 'Fighter', '2014');
    const halfElfIllegal = makeChar('2014', {
      choices: {
        ...makeChar('2014').choices,
        baseAbilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
        speciesId: halfElf2014.id,
        classes: [{ classId: fighter2014.id, level: 1, hpPerLevel: [10] }],
        selections: { 'species:ability': ['str:+2'] },
      },
    });
    const halfElfCtx: CompendiumContext = {
      ...EMPTY_COMPENDIUM_CONTEXT,
      species: halfElf2014,
      classes: { [fighter2014.id]: fighter2014 },
    };
    const illegalSheet = computeCharacterSheet(halfElfIllegal, halfElfCtx);
    expect(illegalSheet.abilities.str.score).toBe(10); // illegal +2 rejected
    expect(illegalSheet.abilities.cha.score).toBe(12); // fixed +2 CHA still applied

    const validSheet = computeCharacterSheet(
      {
        ...halfElfIllegal,
        choices: {
          ...halfElfIllegal.choices,
          selections: { 'species:ability': ['str:+1', 'dex:+1'] },
        },
      },
      halfElfCtx,
    );
    expect(validSheet.abilities.str.score).toBe(11);
    expect(validSheet.abilities.dex.score).toBe(11);
    expect(validSheet.abilities.cha.score).toBe(12);
  });
});
