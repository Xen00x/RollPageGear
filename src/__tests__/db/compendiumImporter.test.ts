import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCompendiumDb, type CompendiumDB } from '@/db/compendiumDb';
import { syncCompendiumDatabase } from '@/db/compendiumImporter';
import type {
  CharacterRecord,
  ClassesChunk,
  CompendiumBackground,
  CompendiumFeat,
  CompendiumItem,
  CompendiumManifest,
  CompendiumRule,
  CompendiumSpecies,
  CompendiumSpell,
} from '@/db/schemas';
import { createUserDataDb, type UserDataDB } from '@/db/userDb';

interface DatasetPayload {
  manifest: CompendiumManifest;
  spells: CompendiumSpell[];
  classesChunk: ClassesChunk;
  species: CompendiumSpecies[];
  backgrounds: CompendiumBackground[];
  feats: CompendiumFeat[];
  items: CompendiumItem[];
  rules: CompendiumRule[];
}

function buildDataset(hash: string, spellName: string): DatasetPayload {
  const spells: CompendiumSpell[] = [
    {
      id: `fireball_${hash}`,
      name: spellName,
      source: 'PHB',
      edition: '2014',
      entries: ['A bright streak flashes from your pointing finger.'],
      level: 3,
      school: 'evocation',
      castingTime: '1 action',
      range: '150 feet',
      components: { verbal: true, somatic: true, material: 'bat guano' },
      duration: 'Instantaneous',
      concentration: false,
      ritual: false,
      classes: ['Wizard', 'Sorcerer'],
      tags: ['damage', 'fire', 'aoe'],
    },
  ];

  const classesChunk: ClassesChunk = {
    classes: [
      {
        id: 'fighter_phb',
        name: 'Fighter',
        source: 'PHB',
        edition: '2014',
        entries: ['A master of martial combat.'],
        hitDie: 10,
        primaryAbilities: ['str', 'dex'],
        savingThrows: ['str', 'con'],
        armorProficiencies: ['light', 'medium', 'heavy', 'shields'],
        weaponProficiencies: ['simple', 'martial'],
        toolProficiencies: [],
        skillChoices: { count: 2, from: ['athletics', 'perception'] },
        subclassLevel: 3,
        subclassTitle: 'Martial Archetype',
        asiLevels: [4, 6, 8, 12, 14, 16, 19],
        featuresByLevel: {
          '1': [
            {
              id: 'second_wind_1',
              name: 'Second Wind',
              level: 1,
              entries: ['Regain hit points as a bonus action.'],
            },
          ],
        },
        startingEquipment: ['Chain mail', 'Longsword'],
      },
    ],
    subclasses: [
      {
        id: 'champion_fighter_phb',
        name: 'Champion',
        source: 'PHB',
        edition: '2014',
        entries: ['Focuses on raw physical power.'],
        classId: 'fighter_phb',
        className: 'Fighter',
        shortName: 'Champion',
        featuresByLevel: {
          '3': [
            {
              id: 'improved_critical_3',
              name: 'Improved Critical',
              level: 3,
              entries: ['Weapon attacks score a critical hit on a roll of 19 or 20.'],
            },
          ],
        },
      },
    ],
  };

  const species: CompendiumSpecies[] = [
    {
      id: 'elf_phb',
      name: 'Elf',
      source: 'PHB',
      edition: '2014',
      entries: ['Elves are a magical people of otherworldly grace.'],
      size: ['M'],
      speed: 30,
      darkvision: 60,
      languages: ['Common', 'Elvish'],
      abilityBonuses: { dex: 2 },
      traits: [{ name: 'Fey Ancestry', entries: ['Advantage against being charmed.'] }],
    },
  ];

  const backgrounds: CompendiumBackground[] = [
    {
      id: 'soldier_phb',
      name: 'Soldier',
      source: 'PHB',
      edition: '2014',
      entries: ['War has been your life for as long as you care to remember.'],
      skillProficiencies: ['athletics', 'intimidation'],
      toolProficiencies: ['Gaming set'],
      featureName: 'Military Rank',
      startingEquipment: ['Insignia of rank', 'Trophy'],
    },
  ];

  const feats: CompendiumFeat[] = [
    {
      id: 'alert_xphb',
      name: 'Alert',
      source: 'XPHB',
      edition: '2024',
      entries: ['Always on the lookout for danger.'],
      category: 'origin',
    },
  ];

  const items: CompendiumItem[] = [
    {
      id: 'longsword_phb',
      name: 'Longsword',
      source: 'PHB',
      edition: '2014',
      entries: ['A versatile martial melee weapon.'],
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
        properties: ['versatile'],
      },
    },
  ];

  const rules: CompendiumRule[] = [
    {
      id: 'blinded_phb',
      name: 'Blinded',
      source: 'PHB',
      edition: '2014',
      entries: ['A blinded creature cannot see and automatically fails sight checks.'],
      category: 'condition',
    },
  ];

  const manifest: CompendiumManifest = {
    schemaVersion: 1,
    contentHash: hash,
    generatedAt: '2026-01-01T00:00:00.000Z',
    isDemoDataset: true,
    counts: {
      spell: spells.length,
      class: classesChunk.classes.length,
      subclass: classesChunk.subclasses.length,
      species: species.length,
      background: backgrounds.length,
      feat: feats.length,
      item: items.length,
      rule: rules.length,
    },
    files: [
      'spells.json',
      'classes.json',
      'species.json',
      'backgrounds.json',
      'feats.json',
      'items.json',
      'rules.json',
    ],
  };

  return {
    manifest,
    spells,
    classesChunk,
    species,
    backgrounds,
    feats,
    items,
    rules,
  };
}

function createMockFetcher(
  payload: DatasetPayload,
  requestedUrls: string[],
): typeof fetch {
  const routes: Record<string, unknown> = {
    '/compendium/manifest.json': payload.manifest,
    '/compendium/spells.json': payload.spells,
    '/compendium/classes.json': payload.classesChunk,
    '/compendium/species.json': payload.species,
    '/compendium/backgrounds.json': payload.backgrounds,
    '/compendium/feats.json': payload.feats,
    '/compendium/items.json': payload.items,
    '/compendium/rules.json': payload.rules,
  };

  const mockFetch: typeof fetch = async (input) => {
    const url = typeof input === 'string' ? input : input.toString();
    requestedUrls.push(url);

    if (!(url in routes)) {
      return new Response('Not Found', { status: 404 });
    }

    return new Response(JSON.stringify(routes[url]), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  return mockFetch;
}

function createSampleCharacter(): CharacterRecord {
  return {
    id: 'char_hero_1',
    name: 'Valen Stormborn',
    edition: '2024',
    updatedAt: 1700000000000,
    revision: 3,
    rulesConfig: {
      allowedSources: ['XPHB', 'PHB'],
      hpMode: 'fixed',
      abilityGenMethod: 'standardArray',
      useTashaAbilityRules: true,
    },
    choices: {
      baseAbilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
      speciesId: 'elf_phb',
      backgroundId: 'soldier_phb',
      classes: [
        {
          classId: 'fighter_phb',
          subclassId: 'champion_fighter_phb',
          level: 3,
          hpPerLevel: [12, 8, 8],
        },
      ],
      selections: { fightingStyle: ['Defense'] },
      preparedSpellIds: [],
      inventory: [
        {
          id: 'inv_1',
          itemId: 'longsword_phb',
          name: 'Longsword',
          quantity: 1,
          equipped: true,
        },
      ],
    },
    state: {
      currentHp: 28,
      tempHp: 5,
      usedSpellSlots: {},
      hitDiceUsed: { d10: 1 },
      deathSaves: { successes: 0, failures: 0 },
      activeConditions: [],
      activeToggles: ['second_wind'],
      currency: { cp: 0, sp: 10, ep: 0, gp: 50, pp: 0 },
      customOverrides: { note: 'Keep safe' },
    },
    custom: {
      features: [],
      items: [],
      spells: [],
      modifiers: [],
    },
  };
}

describe('compendiumImporter', () => {
  let compendiumDb: CompendiumDB;
  let userDb: UserDataDB;
  let testCounter = 0;

  beforeEach(() => {
    testCounter += 1;
    const suffix = `${Date.now()}_${testCounter}_${Math.random().toString(36).slice(2, 8)}`;
    compendiumDb = createCompendiumDb(`test_compendium_${suffix}`);
    userDb = createUserDataDb(`test_user_data_${suffix}`);
  });

  afterEach(async () => {
    await compendiumDb.delete();
    await userDb.delete();
  });

  it('imports all chunks into isolated CompendiumDB and saves manifest', async () => {
    const dataset = buildDataset('hash_v1', 'Fireball');
    const requestedUrls: string[] = [];
    const progressEvents: Array<{ stage: string; percent: number }> = [];

    const result = await syncCompendiumDatabase(compendiumDb, {
      baseUrl: '/compendium',
      fetcher: createMockFetcher(dataset, requestedUrls),
      onProgress: (stage, percent) => progressEvents.push({ stage, percent }),
    });

    expect(result.skipped).toBe(false);
    expect(result.manifest.contentHash).toBe('hash_v1');
    expect(requestedUrls).toHaveLength(8);
    expect(progressEvents.length).toBeGreaterThanOrEqual(3);
    expect(progressEvents.at(-1)?.percent).toBe(100);

    expect(await compendiumDb.spells.count()).toBe(1);
    expect(await compendiumDb.classes.count()).toBe(1);
    expect(await compendiumDb.subclasses.count()).toBe(1);
    expect(await compendiumDb.species.count()).toBe(1);
    expect(await compendiumDb.backgrounds.count()).toBe(1);
    expect(await compendiumDb.feats.count()).toBe(1);
    expect(await compendiumDb.items.count()).toBe(1);
    expect(await compendiumDb.rules.count()).toBe(1);

    const savedMeta = await compendiumDb.meta.get('manifest');
    expect(savedMeta?.value).toEqual(dataset.manifest);
  });

  it('skips chunk downloads when contentHash matches and force is false', async () => {
    const dataset = buildDataset('hash_v1', 'Fireball');
    const firstUrls: string[] = [];
    await syncCompendiumDatabase(compendiumDb, {
      baseUrl: '/compendium/',
      fetcher: createMockFetcher(dataset, firstUrls),
    });

    const secondUrls: string[] = [];
    const result = await syncCompendiumDatabase(compendiumDb, {
      baseUrl: '/compendium/',
      fetcher: createMockFetcher(dataset, secondUrls),
    });

    expect(result.skipped).toBe(true);
    expect(result.manifest.contentHash).toBe('hash_v1');
    expect(secondUrls).toEqual(['/compendium/manifest.json']);
  });

  it('re-imports when force is true even if contentHash matches', async () => {
    const dataset = buildDataset('hash_v1', 'Fireball');
    await syncCompendiumDatabase(compendiumDb, {
      fetcher: createMockFetcher(dataset, []),
    });

    const forcedUrls: string[] = [];
    const result = await syncCompendiumDatabase(compendiumDb, {
      force: true,
      fetcher: createMockFetcher(dataset, forcedUrls),
    });

    expect(result.skipped).toBe(false);
    expect(forcedUrls).toHaveLength(8);
  });

  it('atomically replaces old compendium records when contentHash changes', async () => {
    const datasetV1 = buildDataset('hash_v1', 'Fireball');
    await syncCompendiumDatabase(compendiumDb, {
      fetcher: createMockFetcher(datasetV1, []),
    });

    const datasetV2 = buildDataset('hash_v2', 'Fireball (Updated)');
    const resultV2 = await syncCompendiumDatabase(compendiumDb, {
      fetcher: createMockFetcher(datasetV2, []),
    });

    expect(resultV2.skipped).toBe(false);
    expect(resultV2.manifest.contentHash).toBe('hash_v2');

    const oldSpell = await compendiumDb.spells.get('fireball_hash_v1');
    const newSpell = await compendiumDb.spells.get('fireball_hash_v2');
    expect(oldSpell).toBeUndefined();
    expect(newSpell?.name).toBe('Fireball (Updated)');
    expect(await compendiumDb.spells.count()).toBe(1);
  });

  it('never clears or mutates isolated UserDataDB character records during sync/update', async () => {
    const character = createSampleCharacter();
    await userDb.characters.put(character);

    const datasetV1 = buildDataset('hash_v1', 'Fireball');
    await syncCompendiumDatabase(compendiumDb, {
      fetcher: createMockFetcher(datasetV1, []),
    });

    const datasetV2 = buildDataset('hash_v2', 'Fireball V2');
    await syncCompendiumDatabase(compendiumDb, {
      fetcher: createMockFetcher(datasetV2, []),
    });

    const persistedChar = await userDb.characters.get(character.id);
    expect(persistedChar).toEqual(character);
    expect(await userDb.characters.count()).toBe(1);
  });

  it('preserves existing data if a chunk fails validation', async () => {
    const datasetV1 = buildDataset('hash_v1', 'Fireball');
    await syncCompendiumDatabase(compendiumDb, {
      fetcher: createMockFetcher(datasetV1, []),
    });

    const brokenFetcher: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/compendium/manifest.json') {
        return new Response(
          JSON.stringify(buildDataset('hash_v2', 'Fireball V2').manifest),
          { status: 200 },
        );
      }
      if (url === '/compendium/spells.json') {
        return new Response(JSON.stringify([{ invalid: true }]), { status: 200 });
      }
      const v2 = buildDataset('hash_v2', 'Fireball V2');
      const map: Record<string, unknown> = {
        '/compendium/classes.json': v2.classesChunk,
        '/compendium/species.json': v2.species,
        '/compendium/backgrounds.json': v2.backgrounds,
        '/compendium/feats.json': v2.feats,
        '/compendium/items.json': v2.items,
        '/compendium/rules.json': v2.rules,
      };
      return new Response(JSON.stringify(map[url] ?? []), { status: 200 });
    };

    await expect(
      syncCompendiumDatabase(compendiumDb, { fetcher: brokenFetcher }),
    ).rejects.toThrow();

    const existingSpell = await compendiumDb.spells.get('fireball_hash_v1');
    expect(existingSpell?.name).toBe('Fireball');
    const savedMeta = await compendiumDb.meta.get('manifest');
    expect((savedMeta?.value as CompendiumManifest | undefined)?.contentHash).toBe(
      'hash_v1',
    );
  });

  it('falls back to cached local manifest with skipped: true when manifest fetch fails offline on a populated DB', async () => {
    const dataset = buildDataset('hash_v1', 'Fireball');
    await syncCompendiumDatabase(compendiumDb, {
      fetcher: createMockFetcher(dataset, []),
    });

    const progressEvents: Array<{ stage: string; percent: number }> = [];
    const offlineFetcher: typeof fetch = async () => {
      throw new TypeError('Failed to fetch');
    };

    const result = await syncCompendiumDatabase(compendiumDb, {
      fetcher: offlineFetcher,
      onProgress: (stage, percent) => progressEvents.push({ stage, percent }),
    });

    expect(result.skipped).toBe(true);
    expect(result.manifest).toEqual(dataset.manifest);
    expect(progressEvents.at(-1)).toEqual({
      stage: 'Offline mode: using cached compendium',
      percent: 100,
    });
    expect(await compendiumDb.spells.count()).toBe(1);
  });
});
