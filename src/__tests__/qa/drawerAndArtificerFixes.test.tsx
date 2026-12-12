import fs from 'node:fs';
import path from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Drawer, DrawerContent } from '@/components/ui/drawer';
import type {
  CharacterRecord,
  CompendiumClass,
  CompendiumItem,
  CompendiumSpecies,
  CompendiumSpell,
  CompendiumSubclass,
} from '@/db/schemas';
import type { CompendiumContext } from '@/engine/compendiumContext';
import { computeCharacterSheet } from '@/engine/modifierPipeline';
import { computeCharacterSpellQuota } from '@/engine/spellLimits';
import { validateCharacter } from '@/engine/characterValidator';
import { OverviewTab } from '@/features/sheet/OverviewTab';
import type { ActiveCharacterApi } from '@/features/sheet/useActiveCharacter';
import { buildCharacterFromImport } from '@/import/compendiumMatcher';
import { parseDndBeyondJson } from '@/import/ddbParser';

function makeArtificerFixture(): {
  character: CharacterRecord;
  ctx: CompendiumContext;
  spellsById: Map<string, CompendiumSpell>;
} {
  const artificerClass: CompendiumClass = {
    id: 'artificer_tce',
    name: 'Artificer',
    source: 'TCE',
    edition: '2014',
    entries: [],
    hitDie: 8,
    primaryAbilities: ['int'],
    savingThrows: ['con', 'int'],
    armorProficiencies: ['light', 'medium', 'shield'],
    weaponProficiencies: ['simple', 'firearms'],
    toolProficiencies: ["thieves' tools", "tinker's tools", "one type of artisan's tools of your choice"],
    skillChoices: {
      count: 2,
      from: ['arcana', 'history', 'investigation', 'medicine', 'nature', 'perception', 'sleightOfHand'],
    },
    spellcastingAbility: 'int',
    casterProgression: 'half',
    subclassLevel: 3,
    subclassTitle: 'Artificer Specialist',
    asiLevels: [4, 8, 12, 16, 19],
    featuresByLevel: {
      '6': [{ id: 'tool_exp', name: 'Tool Expertise', level: 6, entries: [] }],
      '7': [{ id: 'fog', name: 'Flash of Genius', level: 7, entries: [] }],
      '11': [{ id: 'ssi', name: 'Spell-Storing Item', level: 11, entries: [] }],
      '14': [{ id: 'mis', name: 'Magic Item Savant', level: 14, entries: [] }],
    },
    startingEquipment: [],
  };

  const battleSmithSub: CompendiumSubclass = {
    id: 'battle-smith_artificer_tce',
    classId: 'artificer_tce',
    className: 'Artificer',
    name: 'Battle Smith',
    shortName: 'Battle Smith',
    source: 'TCE',
    edition: '2014',
    entries: [],
    featuresByLevel: {
      '3': [
        { id: 'bs_ready', name: 'Battle Ready', level: 3, entries: [] },
        { id: 'bs_tools', name: 'Tool Proficiency', level: 3, entries: [] },
      ],
      '9': [{ id: 'bs_jolt', name: 'Arcane Jolt', level: 9, entries: [] }],
    },
    bonusSpells: {
      '3': ['heroism', 'shield'],
    },
  };

  const highElf: CompendiumSpecies = {
    id: 'high-elf_phb',
    name: 'High Elf',
    source: 'PHB',
    edition: '2014',
    entries: [],
    size: ['M'],
    speed: 30,
    darkvision: 60,
    languages: ['Common', 'Elvish'],
    skillProficiencies: ['perception'],
    weaponProficiencies: ['Longsword', 'Shortsword', 'Shortbow', 'Longbow'],
    traits: [
      { name: 'Fey Ancestry', entries: [] },
      { name: 'Cantrip', entries: [] },
    ],
  };

  const halfPlate: CompendiumItem = {
    id: 'half-plate-armor_phb',
    name: 'Half Plate Armor',
    source: 'PHB',
    edition: '2014',
    entries: [],
    type: 'armor',
    rarity: 'none',
    weight: 40,
    valueCp: 75000,
    armor: { category: 'medium', baseAc: 15, dexCap: 2, stealthDisadvantage: true },
  };
  const animatedShield: CompendiumItem = {
    id: 'animated-shield_dmg',
    name: 'Animated Shield',
    source: 'DMG',
    edition: '2014',
    entries: [],
    type: 'shield',
    rarity: 'veryRare',
    weight: 6,
    valueCp: 0,
    attunement: true,
    armor: { category: 'shield', baseAc: 2, dexCap: 0 },
  };
  const cloakOfProt: CompendiumItem = {
    id: 'cloak-of-protection_dmg',
    name: 'Cloak of Protection',
    source: 'DMG',
    edition: '2014',
    entries: [],
    type: 'wondrous',
    rarity: 'uncommon',
    weight: 0,
    valueCp: 0,
    attunement: true,
    modifiers: [
      { id: 'c_ac', target: 'ac', operation: 'add', value: 1, sourceLabel: 'Cloak of Protection' },
      { id: 'c_sv', target: 'save.all', operation: 'add', value: 1, sourceLabel: 'Cloak of Protection' },
    ],
  };
  const ringOfProt: CompendiumItem = {
    id: 'ring-of-protection_dmg',
    name: 'Ring of Protection',
    source: 'DMG',
    edition: '2014',
    entries: [],
    type: 'ring',
    rarity: 'rare',
    weight: 0,
    valueCp: 0,
    attunement: true,
    modifiers: [
      { id: 'r_ac', target: 'ac', operation: 'add', value: 1, sourceLabel: 'Ring of Protection' },
      { id: 'r_sv', target: 'save.all', operation: 'add', value: 1, sourceLabel: 'Ring of Protection' },
    ],
  };
  const bagOfHolding: CompendiumItem = {
    id: 'bag-of-holding_dmg',
    name: 'Bag of Holding',
    source: 'DMG',
    edition: '2014',
    entries: [],
    type: 'wondrous',
    rarity: 'uncommon',
    weight: 15,
    valueCp: 0,
  };
  const warhammer: CompendiumItem = {
    id: 'warhammer_phb',
    name: 'Warhammer',
    source: 'PHB',
    edition: '2014',
    entries: [],
    type: 'weapon',
    rarity: 'none',
    weight: 5,
    valueCp: 1500,
    weapon: {
      category: 'martial',
      rangeType: 'melee',
      damage: '1d8',
      damageType: 'bludgeoning',
      versatileDamage: '1d10',
      properties: ['Versatile'],
    },
  };
  const longsword: CompendiumItem = {
    id: 'longsword_phb',
    name: 'Longsword',
    source: 'PHB',
    edition: '2014',
    entries: [],
    type: 'weapon',
    rarity: 'none',
    weight: 3,
    valueCp: 1500,
    weapon: {
      category: 'martial',
      rangeType: 'melee',
      damage: '1d8',
      damageType: 'slashing',
      versatileDamage: '1d10',
      properties: ['Versatile'],
    },
  };
  const heavyRations: CompendiumItem = {
    id: 'rations_phb',
    name: 'Rations (1 day)',
    source: 'PHB',
    edition: '2014',
    entries: [],
    type: 'gear',
    rarity: 'none',
    weight: 2,
    valueCp: 50,
  };

  const makeSpell = (id: string, name: string, level: number): CompendiumSpell => ({
    id,
    name,
    source: 'PHB',
    edition: '2014',
    entries: [],
    level,
    school: 'evocation',
    castingTime: '1 action',
    range: '60 feet',
    components: { verbal: true, somatic: true },
    duration: 'Instantaneous',
    concentration: false,
    ritual: false,
    classes: ['Artificer'],
    tags: [],
  });

  const spellsList: CompendiumSpell[] = [
    makeSpell('fire-bolt_phb', 'Fire Bolt', 0),
    makeSpell('mending_phb', 'Mending', 0),
    makeSpell('shocking-grasp_phb', 'Shocking Grasp', 0),
    makeSpell('thunderclap_xge', 'Thunderclap', 0),
    makeSpell('booming-blade_tce', 'Booming Blade', 0),
    makeSpell('cure-wounds_phb', 'Cure Wounds', 1),
    makeSpell('misty-step_phb', 'Misty Step', 2),
    makeSpell('disintegrate_phb', 'Disintegrate', 6),
    makeSpell('heroism_phb', 'Heroism', 1),
    makeSpell('shield_phb', 'Shield', 1),
  ];

  const ctx: CompendiumContext = {
    species: highElf,
    background: {
      id: 'sage_phb',
      name: 'Sage',
      source: 'PHB',
      edition: '2014',
      entries: [],
      skillProficiencies: ['arcana', 'history'],
      toolProficiencies: [],
      startingEquipment: [],
    },
    classes: { [artificerClass.id]: artificerClass },
    subclasses: { [battleSmithSub.id]: battleSmithSub },
    feats: {},
    spells: Object.fromEntries(spellsList.map((s) => [s.id, s])),
    items: {
      [halfPlate.id]: halfPlate,
      [animatedShield.id]: animatedShield,
      [cloakOfProt.id]: cloakOfProt,
      [ringOfProt.id]: ringOfProt,
      [bagOfHolding.id]: bagOfHolding,
      [warhammer.id]: warhammer,
      [longsword.id]: longsword,
      [heavyRations.id]: heavyRations,
    },
  };

  const character: CharacterRecord = {
    id: 'bel_test',
    name: 'Belegestel Of Lorien',
    edition: '2014',
    updatedAt: Date.now(),
    revision: 1,
    rulesConfig: {
      allowedSources: ['PHB', 'DMG', 'TCE', 'XGE'],
      hpMode: 'fixed',
      abilityGenMethod: 'manual',
      useTashaAbilityRules: true,
      rulesMode: 'strict',
    },
    choices: {
      baseAbilities: { str: 13, dex: 14, con: 16, int: 17, wis: 15, cha: 13 },
      speciesId: 'high-elf_phb',
      backgroundId: 'sage_phb',
      classes: [
        {
          classId: 'artificer_tce',
          subclassId: 'battle-smith_artificer_tce',
          level: 17,
          hpPerLevel: Array.from({ length: 17 }, (_, i) => (i === 0 ? 8 : 5)),
        },
      ],
      selections: {
        'tasha:ability': ['dex:+2', 'int:+1'],
        'asi:artificer_tce:4': ['cha:+2'],
        'asi:artificer_tce:8': ['int:+2'],
        'asi:artificer_tce:12': ['wis:+2'],
        'asi:artificer_tce:16': ['con:+2'],
        'class:skills:artificer_tce': ['sleightOfHand', 'investigation'],
        'bonus:spells': ['booming-blade_tce', 'misty-step_phb'],
        'item:spells': ['disintegrate_phb'],
      },
      preparedSpellIds: [
        'fire-bolt_phb',
        'mending_phb',
        'shocking-grasp_phb',
        'thunderclap_xge',
        'booming-blade_tce',
        'cure-wounds_phb',
        'misty-step_phb',
      ],
      inventory: [
        {
          id: 'inv_hp',
          itemId: halfPlate.id,
          name: 'Half Plate, +2',
          quantity: 1,
          equipped: true,
          magicBonus: 2,
        },
        {
          id: 'inv_sh',
          itemId: animatedShield.id,
          name: 'Animated Shield',
          quantity: 1,
          equipped: true,
          attuned: true,
        },
        {
          id: 'inv_cl',
          itemId: cloakOfProt.id,
          name: 'Cloak of Protection',
          quantity: 1,
          equipped: true,
          attuned: true,
        },
        {
          id: 'inv_rg',
          itemId: ringOfProt.id,
          name: 'Ring of Protection',
          quantity: 1,
          equipped: true,
          attuned: true,
        },
        {
          id: 'inv_bag',
          itemId: bagOfHolding.id,
          name: 'Bag of Holding',
          quantity: 1,
          equipped: true,
        },
        {
          id: 'inv_wh',
          itemId: warhammer.id,
          name: 'Warhammer, +2',
          quantity: 1,
          equipped: true,
          magicBonus: 2,
        },
        {
          id: 'inv_ls',
          itemId: longsword.id,
          name: 'Longsword',
          quantity: 1,
          equipped: true,
        },
        {
          id: 'inv_heavy',
          itemId: heavyRations.id,
          name: 'Rations (1 day)',
          quantity: 120, // 240 lb unequipped -> absorbed by Bag of Holding!
          equipped: false,
        },
      ],
      languages: ['Common', 'Elvish', 'Dwarvish', 'Draconic', 'Celestial'],
      toolProficiencies: ["Thieves' Tools", "Tinker's Tools", "Smith's Tools", "Alchemist's Supplies"],
    },
    state: {
      currentHp: 155,
      tempHp: 0,
      usedSpellSlots: {},
      hitDiceUsed: {},
      deathSaves: { successes: 0, failures: 0 },
      activeConditions: [],
      activeToggles: [],
      currency: { cp: 0, sp: 0, ep: 0, gp: 500, pp: 500 },
      customOverrides: {},
    },
    custom: { features: [], items: [], spells: [], modifiers: [] },
  };

  return { character, ctx, spellsById: new Map(spellsList.map((s) => [s.id, s])) };
}

describe('Vaul drawer grey-bleed fix & desktop centered modals', () => {
  it('disables Vaul ::after overscroll extension in src/index.css', () => {
    const cssPath = path.resolve(process.cwd(), 'src/index.css');
    const css = fs.readFileSync(cssPath, 'utf8');
    expect(css).toContain('[data-vaul-drawer]::after');
    expect(css).toContain('content: none !important;');
    expect(css).toContain('display: none !important;');
  });

  it('centers DrawerContent on desktop when desktopCenter is enabled and clips corners cleanly', () => {
    render(
      <Drawer open onOpenChange={() => {}}>
        <DrawerContent desktopCenter>
          <div>Centered Modal Body</div>
        </DrawerContent>
      </Drawer>,
    );
    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('data-drawer-centered')).toBe('true');
    expect(dialog.className).toContain('overflow-hidden');
    expect(dialog.className).toContain('md:inset-0');
    expect(dialog.className).toContain('md:m-auto');
    expect(dialog.className).toContain('md:h-fit');
  });
});

describe('Artificer Battle Smith & Belegestel RAW accuracy', () => {
  it('computes AC 23, Speed 30 with Bag of Holding, Battle Ready INT attacks, Tool Expertise +15, resources, and valid spell quotas', () => {
    const { character, ctx, spellsById } = makeArtificerFixture();
    const sheet = computeCharacterSheet(character, ctx);

    // AC 23: Half Plate +2 (17) + DEX (2) + Animated Shield (2) + Cloak (1) + Ring (1)
    expect(sheet.armorClass.value).toBe(23);
    // Bag of Holding absorbs 240 lb unequipped rations + 20 lb coins -> Speed stays 30 ft
    expect(sheet.speed.walk).toBe(30);
    expect(sheet.encumbrance.totalWeight).toBeLessThan(sheet.encumbrance.carryCapacity);

    // Battle Ready: Martial proficiency + INT (+5) on magic Warhammer +2 -> +13 to hit, 1d8 + 7
    const warhammerAtk = sheet.attacks.find((a) => a.name === 'Warhammer, +2');
    expect(warhammerAtk?.proficient).toBe(true);
    expect(warhammerAtk?.ability).toBe('int');
    expect(warhammerAtk?.attackBonus).toBe(13);
    expect(warhammerAtk?.damageFormula).toBe('1d8 + 7');

    // Non-magical Longsword still uses STR (+1) + PB (+6) = +7
    const longswordAtk = sheet.attacks.find((a) => a.name === 'Longsword');
    expect(longswordAtk?.proficient).toBe(true);
    expect(longswordAtk?.ability).toBe('str');
    expect(longswordAtk?.attackBonus).toBe(7);

    // Tool Expertise (Artificer Lv 6): Thieves' Tools DEX (+3) + 2*PB (+12) = +15
    expect(sheet.hasToolExpertise).toBe(true);
    const thieves = sheet.toolChecks?.find((t) => t.name === "Thieves' Tools");
    expect(thieves?.proficiencyLevel).toBe('expertise');
    expect(thieves?.bonus).toBe(15);

    // Artificer + Battle Smith resources
    expect(sheet.resources.map((r) => [r.id, r.max])).toEqual([
      ['flash_of_genius', 5],
      ['arcane_jolt', 5],
      ['spell_storing_item', 10],
    ]);

    // Fey Ancestry grants magical sleep immunity
    expect(sheet.immunities).toContain('magical sleep');

    // Validation & Spell Quota (5/5 cantrips including High Elf Booming Blade, item Disintegrate excluded from class quota)
    const validation = validateCharacter(character, ctx, { spellsById });
    expect(validation.valid).toBe(true);
    expect(validation.errors).toEqual([]);

    const quota = computeCharacterSpellQuota(character, ctx, spellsById, {
      str: sheet.abilities.str.modifier,
      dex: sheet.abilities.dex.modifier,
      con: sheet.abilities.con.modifier,
      int: sheet.abilities.int.modifier,
      wis: sheet.abilities.wis.modifier,
      cha: sheet.abilities.cha.modifier,
    });
    expect(quota.currentCantrips).toBe(5);
    expect(quota.maxCantrips).toBe(5);
    expect(quota.itemGrantedSpells.some((s) => s.spellName === 'Disintegrate')).toBe(true);

    // OverviewTab renders Tool Checks with Thieves' Tools +15
    const mockApi = {
      character,
      characters: [character],
      ctx,
      sheet,
      pendingChoices: [],
      isLoading: false,
      applyDamage: vi.fn(),
      applyHeal: vi.fn(),
      setTempHp: vi.fn(),
      setDeathSaves: vi.fn(),
      toggleCondition: vi.fn(),
      setExhaustionLevel: vi.fn(),
      toggleActiveToggle: vi.fn(),
      performShortRest: vi.fn(),
      performLongRest: vi.fn(),
    } as unknown as ActiveCharacterApi;

    render(<OverviewTab api={mockApi} />);
    expect(screen.getByText('Tool Expertise (2×PB)')).toBeTruthy();
    const thievesBtn = screen.getByRole('button', { name: /Thieves' Tools/i });
    expect(thievesBtn.textContent).toContain('+15');
  });

  it('parses DDB v5 languages, tools, custom tool expertise, item bonuses, spell sources, and excludes species skills from class picks', async () => {
    const ddbPayload = {
      data: {
        name: 'Belegestel Test',
        stats: [
          { id: 1, value: 13 },
          { id: 2, value: 14 },
          { id: 3, value: 16 },
          { id: 4, value: 17 },
          { id: 5, value: 15 },
          { id: 6, value: 13 },
        ],
        race: { fullName: 'High Elf' },
        background: { definition: { name: 'Sage' } },
        classes: [
          {
            level: 17,
            definition: { name: 'Artificer', hitDice: 8 },
            subclassDefinition: { name: 'Battle Smith' },
          },
        ],
        modifiers: {
          race: [
            { type: 'proficiency', subType: 'perception', friendlySubtypeName: 'Perception' },
            { type: 'language', subType: 'dwarvish', friendlySubtypeName: 'Dwarvish' },
          ],
          class: [
            { type: 'proficiency', subType: 'sleight-of-hand', friendlySubtypeName: 'Sleight of Hand' },
            { type: 'proficiency', subType: 'investigation', friendlySubtypeName: 'Investigation' },
            { type: 'proficiency', subType: 'smiths-tools', friendlySubtypeName: "Smith's Tools" },
            { type: 'proficiency', subType: 'alchemists-supplies', friendlySubtypeName: "Alchemist's Supplies" },
          ],
          background: [
            { type: 'proficiency', subType: 'arcana', friendlySubtypeName: 'Arcana' },
            { type: 'proficiency', subType: 'history', friendlySubtypeName: 'History' },
            { type: 'language', subType: 'celestial', friendlySubtypeName: 'Celestial' },
          ],
          feat: [],
        },
        customProficiencies: [
          { name: "Thieves' Tools", type: 1, statId: 2, proficiencyLevel: 4 },
        ],
        characterValues: [
          { typeId: 8, value: 'Topaz Annihilator, +3', valueId: '999' },
          { typeId: 12, value: 3, valueId: '999' },
          { typeId: 10, value: 3, valueId: '999' },
        ],
        spells: {
          race: [{ definition: { name: 'Booming Blade', level: 0, school: 'Evocation' }, prepared: false }],
          item: [{ definition: { name: 'Disintegrate', level: 6, school: 'Transmutation' }, prepared: false }],
          feat: [{ definition: { name: 'Misty Step', level: 2, school: 'Conjuration' }, alwaysPrepared: true }],
        },
        classSpells: [
          {
            spells: [
              { definition: { name: 'Cure Wounds', level: 1, school: 'Evocation' }, prepared: true },
            ],
          },
        ],
        inventory: [
          {
            id: 999,
            quantity: 1,
            equipped: true,
            definition: { name: 'Topaz Annihilator', filterType: 'Weapon', weight: 0 },
          },
          {
            id: 1000,
            quantity: 1,
            equipped: true,
            definition: {
              name: 'Half Plate, +2',
              filterType: 'Armor',
              weight: 40,
              grantedModifiers: [{ type: 'bonus', subType: 'armor-class', fixedValue: 2 }],
            },
          },
        ],
      },
    };

    const parsed = parseDndBeyondJson(JSON.stringify(ddbPayload));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.payload.languages).toEqual(['Dwarvish', 'Celestial']);
    expect(parsed.payload.toolProficiencies).toEqual([
      "Smith's Tools",
      "Alchemist's Supplies",
      "Thieves' Tools",
    ]);
    expect(parsed.payload.toolExpertise).toEqual(["Thieves' Tools"]);
    expect(parsed.payload.inventory?.find((i) => i.name === 'Topaz Annihilator, +3')?.magicBonus).toBe(3);
    expect(parsed.payload.inventory?.find((i) => i.name === 'Half Plate, +2')?.magicBonus).toBe(2);
    expect(parsed.payload.spells?.find((s) => s.name === 'Disintegrate')?.source).toBe('item');
    expect(parsed.payload.spells?.find((s) => s.name === 'Booming Blade')?.source).toBe('race');
    expect(parsed.payload.spells?.find((s) => s.name === 'Misty Step')?.source).toBe('feat');

    const { ctx } = makeArtificerFixture();
    const mkMockTable = (recordMap: Record<string, unknown>) => ({
      get: async (id: string) => recordMap[id],
      bulkGet: async (ids: string[]) => ids.map((id) => recordMap[id]),
      toArray: async () => Object.values(recordMap),
      where: () => ({ equals: () => ({ toArray: async () => Object.values(recordMap) }) }),
    });
    const mockDb = {
      classes: mkMockTable(ctx.classes),
      subclasses: mkMockTable(ctx.subclasses),
      species: mkMockTable({ [ctx.species!.id]: ctx.species }),
      backgrounds: mkMockTable({ [ctx.background!.id]: ctx.background }),
      items: mkMockTable(ctx.items),
      feats: mkMockTable(ctx.feats),
      spells: mkMockTable(ctx.spells),
      rules: mkMockTable({}),
    };

    const record = await buildCharacterFromImport(
      parsed.payload,
      {
        species: 'high-elf_phb',
        background: 'sage_phb',
        'class:0': 'artificer_tce',
        'subclass:0': 'battle-smith_artificer_tce',
        'spell:0': 'cure-wounds_phb',
        'spell:1': 'booming-blade_tce',
        'spell:2': 'disintegrate_phb',
        'spell:3': 'misty-step_phb',
        'item:1': 'half-plate-armor_phb',
      },
      mockDb as never,
    );

    // Perception (from High Elf) & Arcana/History (from Sage) are excluded -> Artificer gets strictly its 2 class skills!
    expect(record.choices.selections['class:skills:artificer_tce']).toEqual([
      'sleightOfHand',
      'investigation',
    ]);
    expect(record.choices.selections['item:spells']).toEqual(['disintegrate_phb']);
    expect(record.choices.preparedSpellIds).not.toContain('disintegrate_phb');
    expect(record.choices.selections['bonus:spells']).toEqual(['booming-blade_tce', 'misty-step_phb']);
    expect(record.choices.inventory.find((i) => i.name === 'Half Plate, +2')?.magicBonus).toBe(2);
  });
});
