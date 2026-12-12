import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CompendiumDB } from '@/db/compendiumDb';
import {
  exportActiveCompendiumPack,
  getCompendiumSourceMeta,
  getPreviousLibrarySnapshotSummary,
  installCompendiumPack,
  restorePreviousCompendiumLibrary,
} from '@/db/compendiumImporter';
import type { CharacterRecord } from '@/db/schemas';
import { createUserDataDb, type UserDataDB } from '@/db/userDb';
import { buildCompendium } from '@/etl/buildPipeline';
import {
  buildStoredZipArchive,
  readZipEntriesSafely,
} from '@/features/compendium/safeZipReader';
import {
  checkCharactersAgainstPack,
  convertUserLibraryFiles,
} from '@/features/compendium/userLibraryConverter';

const encoder = new TextEncoder();

function toBytes(str: string): Uint8Array {
  return encoder.encode(str);
}

describe('User Library Import, Safety Limits, Provenance & Rollback', () => {
  const openDbs: CompendiumDB[] = [];
  const openUserDbs: UserDataDB[] = [];

  function makeCompendiumDb(): CompendiumDB {
    const db = new CompendiumDB(`test_user_lib_${Math.random().toString(36).slice(2)}`);
    openDbs.push(db);
    return db;
  }

  function makeUserDb(): UserDataDB {
    const db = createUserDataDb(`test_user_chars_${Math.random().toString(36).slice(2)}`);
    openUserDbs.push(db);
    return db;
  }

  afterEach(async () => {
    vi.restoreAllMocks();
    for (const db of openDbs.splice(0)) {
      db.close();
      await db.delete();
    }
    for (const db of openUserDbs.splice(0)) {
      db.close();
      await db.delete();
    }
  });

  it('converts both public sample libraries (homebrew & minimal SRD) offline with zero network calls', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const hbText = readFileSync(
      path.resolve(process.cwd(), 'docs/examples/homebrew-sample.json'),
      'utf8',
    );
    const srdText = readFileSync(
      path.resolve(process.cwd(), 'docs/examples/srd-minimal-sample.json'),
      'utf8',
    );

    const hbPreview = await convertUserLibraryFiles([
      { name: 'homebrew-sample.json', bytes: toBytes(hbText) },
    ]);
    expect(hbPreview.counts.spell).toBe(1);
    expect(hbPreview.counts.item).toBe(1);
    expect(hbPreview.counts.feat).toBe(1);
    expect(hbPreview.counts.rule).toBe(1);
    expect(hbPreview.license.licenseBasis).toBe('original-homebrew');
    expect(hbPreview.license.author).toBe('RollPageGear Contributors');
    expect(hbPreview.sourceAttributions).toHaveLength(1);
    expect(hbPreview.sourceAttributions[0]?.source).toBe('RPGHB');

    const srdPreview = await convertUserLibraryFiles([
      { name: 'srd-minimal-sample.json', bytes: toBytes(srdText) },
    ]);
    expect(srdPreview.counts.spell).toBe(1);
    expect(srdPreview.counts.item).toBe(1);
    expect(srdPreview.license.licenseBasis).toBe('cc-by-4.0');
    expect(srdPreview.license.licenseUrl).toContain('creativecommons.org/licenses/by/4.0');
    expect(srdPreview.license.attribution).toContain('SRD 5.1');

    // Criterion 01: strictly local — no network fetch calls
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('extracts ZIP archives, merges multiple sources without losing attributions, and reports unsupported categories', async () => {
    const hbText = readFileSync(
      path.resolve(process.cwd(), 'docs/examples/homebrew-sample.json'),
      'utf8',
    );
    const srdText = readFileSync(
      path.resolve(process.cwd(), 'docs/examples/srd-minimal-sample.json'),
      'utf8',
    );
    const extraWithUnsupported = JSON.stringify({
      monster: [{ name: 'Sample Slime' }, { name: 'Sample Golem' }],
      book: [{ name: 'Sample Atlas' }],
      spell: [
        {
          name: 'Whispering Spark',
          source: 'UNSPEC',
          level: 0,
          school: 'V',
          time: [{ number: 1, unit: 'action' }],
          range: { type: 'point', distance: { type: 'feet', amount: 30 } },
          components: { v: true },
          duration: [{ type: 'instant' }],
          entries: ['A faint spark illuminates a keyhole.'],
        },
      ],
    });

    const zipBytes = buildStoredZipArchive([
      { path: 'library/homebrew-sample.json', content: hbText },
      { path: 'library/srd-minimal-sample.json', content: srdText },
      { path: 'library/extra-mixed.json', content: extraWithUnsupported },
      { path: 'library/README.txt', content: 'ignored non-json note' },
    ]);

    const preview = await convertUserLibraryFiles([
      { name: 'custom-library.zip', bytes: zipBytes },
    ]);

    expect(preview.counts.spell).toBe(3);
    expect(preview.counts.item).toBe(2);
    expect(preview.processedFiles).toBe(3);
    expect(preview.skippedFiles).toContain('library/README.txt');

    // Criterion 03: merged attributions from distinct sources are preserved
    const attrSources = preview.sourceAttributions.map((a) => a.source).sort();
    expect(attrSources).toEqual(['PHB', 'RPGHB']);
    expect(preview.license.licenseBasis).toBe('unspecified'); // mixed bases -> never falsely labeled permitted

    // Unsupported categories explicitly surfaced
    expect(preview.unsupportedCategories).toEqual([
      { key: 'monster', count: 2 },
      { key: 'book', count: 1 },
    ]);
  });

  it('marks omitted licenses as unspecified and never labels custom packs as builtin-srd', async () => {
    const db = makeCompendiumDb();
    const raw = JSON.stringify({
      spell: [
        {
          name: 'Unlicensed Draft Bolt',
          source: 'DRAFT',
          level: 1,
          school: 'V',
          time: [{ number: 1, unit: 'action' }],
          range: { type: 'point', distance: { type: 'feet', amount: 60 } },
          components: { v: true, s: true },
          duration: [{ type: 'instant' }],
          entries: ['A test bolt of energy.'],
        },
      ],
    });

    const preview = await convertUserLibraryFiles([
      { name: 'draft.json', bytes: toBytes(raw) },
    ]);
    expect(preview.license.licenseBasis).toBe('unspecified');

    await installCompendiumPack(db, preview.pack, {
      sourceMeta: { kind: 'local-file', label: preview.label },
    });
    const meta = await getCompendiumSourceMeta(db);
    expect(meta?.kind).toBe('local-file');
    expect(meta?.license?.licenseBasis).toBe('unspecified');
  });

  it('enforces ZIP safety guards (path traversal, file count, size cap) and supports cancellation', async () => {
    const evilZip = buildStoredZipArchive([
      { path: '../escape.json', content: '{}' },
    ]);
    await expect(readZipEntriesSafely(evilZip)).rejects.toThrow(/Unsafe file path/i);

    const manyFilesZip = buildStoredZipArchive([
      { path: 'a.json', content: '{}' },
      { path: 'b.json', content: '{}' },
      { path: 'c.json', content: '{}' },
    ]);
    await expect(
      readZipEntriesSafely(manyFilesZip, { limits: { maxFileCount: 2 } }),
    ).rejects.toThrow(/exceeding the safety limit of 2 files/i);

    const bigZip = buildStoredZipArchive([
      { path: 'big.json', content: 'x'.repeat(2048) },
    ]);
    await expect(
      readZipEntriesSafely(bigZip, { limits: { maxTotalUncompressedBytes: 1024 } }),
    ).rejects.toThrow(/exceeds/i);

    // Cancellation via AbortSignal
    const controller = new AbortController();
    controller.abort();
    await expect(
      convertUserLibraryFiles([{ name: 'a.json', bytes: toBytes('{}') }], {
        signal: controller.signal,
      }),
    ).rejects.toThrow(/cancelled/i);
  });

  it('preserves characters, detects missing refs, exports with attribution, and rolls back to previous library', async () => {
    const db = makeCompendiumDb();
    const udb = makeUserDb();

    const hbText = readFileSync(
      path.resolve(process.cwd(), 'docs/examples/homebrew-sample.json'),
      'utf8',
    );
    const srdText = readFileSync(
      path.resolve(process.cwd(), 'docs/examples/srd-minimal-sample.json'),
      'utf8',
    );

    const firstPreview = await convertUserLibraryFiles([
      { name: 'homebrew-sample.json', bytes: toBytes(hbText) },
    ]);
    await installCompendiumPack(db, firstPreview.pack, {
      sourceMeta: { kind: 'local-file', label: firstPreview.label },
    });

    // Save a character referencing a spell from the first library
    const hero: CharacterRecord = {
      id: 'hero_preserve_test',
      name: 'Lyra Wayfarer',
      edition: '2014',
      updatedAt: Date.now(),
      revision: 1,
      rulesConfig: {
        allowedSources: ['RPGHB'],
        hpMode: 'fixed',
        abilityGenMethod: 'manual',
        useTashaAbilityRules: false,
      },
      choices: {
        baseAbilities: { str: 10, dex: 14, con: 12, int: 16, wis: 12, cha: 10 },
        speciesId: null,
        backgroundId: null,
        classes: [],
        selections: {},
        preparedSpellIds: ['lantern-of-echoes_rpghb'],
        knownSpellIds: ['lantern-of-echoes_rpghb'],
        inventory: [
          {
            id: 'inv_compass',
            itemId: 'wayfarers-brass-compass_rpghb',
            name: "Wayfarer's Brass Compass",
            quantity: 1,
            equipped: true,
          },
        ],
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
    await udb.characters.put(hero);

    // Prepare second library (minimal SRD) — missing refs should be reported BEFORE install
    const secondPreview = await convertUserLibraryFiles([
      { name: 'srd-minimal-sample.json', bytes: toBytes(srdText) },
    ]);
    const missing = checkCharactersAgainstPack([hero], secondPreview.pack);
    expect(missing).toHaveLength(1);
    expect(missing[0]?.missingSpells).toBe(1);
    expect(missing[0]?.missingItems).toBe(1);

    // Failed install with invalid payload must leave first library untouched
    await expect(
      installCompendiumPack(db, { broken: true } as never),
    ).rejects.toThrow();
    expect(await db.spells.get('lantern-of-echoes_rpghb')).toBeDefined();

    // Install second library -> rollback point is saved automatically
    await installCompendiumPack(db, secondPreview.pack, {
      sourceMeta: { kind: 'local-file', label: secondPreview.label },
    });
    expect(await db.spells.get('light_phb')).toBeDefined();
    expect(await db.spells.get('lantern-of-echoes_rpghb')).toBeUndefined();
    expect(await udb.characters.get(hero.id)).toEqual(hero); // character untouched

    const snapSummary = await getPreviousLibrarySnapshotSummary(db);
    expect(snapSummary?.kind).toBe('pack');
    expect(snapSummary?.label).toBe('RollPageGear Original Homebrew Sample');

    // Export active library -> license & attribution preserved
    const exported = await exportActiveCompendiumPack(db);
    expect(exported.license?.licenseBasis).toBe('cc-by-4.0');
    expect(exported.sourceAttributions?.[0]?.source).toBe('PHB');

    // Restore previous library -> homebrew library is back
    await restorePreviousCompendiumLibrary(db);
    expect(await db.spells.get('lantern-of-echoes_rpghb')).toBeDefined();
    expect(await db.spells.get('light_phb')).toBeUndefined();
  });

  it('refuses to build non-SRD data into public/compendium without explicit srdOnly: true', async () => {
    await expect(
      buildCompendium({
        outDir: path.resolve(process.cwd(), 'public', 'compendium'),
      }),
    ).rejects.toThrow(/Refusing to write non-SRD compendium into public directory/i);
  });
});
