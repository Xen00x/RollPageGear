import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CompendiumDB } from '@/db/compendiumDb';
import {
  getCompendiumSourceMeta,
  importCompendiumFromRemoteUrl,
  importCompendiumPackJson,
  normalizeRemoteCompendiumUrl,
  syncCompendiumDatabase,
} from '@/db/compendiumImporter';
import { createDemoDataset } from '@/etl/demoDataset';

function createSamplePackJson(label = 'Test Full Pack'): string {
  const demo = createDemoDataset();
  const manifest = {
    schemaVersion: 1 as const,
    contentHash: 'custom-pack-hash-001',
    generatedAt: '2026-12-09T00:00:00.000Z',
    isDemoDataset: false,
    counts: {
      spell: demo.spells.length,
      class: demo.classes.length,
      subclass: demo.subclasses.length,
      species: demo.species.length,
      background: demo.backgrounds.length,
      feat: demo.feats.length,
      item: demo.items.length,
      rule: demo.rules.length,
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

  return JSON.stringify({
    format: '5e-compendium-pack',
    schemaVersion: 1,
    label,
    manifest,
    spells: demo.spells,
    classes: demo.classes,
    subclasses: demo.subclasses,
    species: demo.species,
    backgrounds: demo.backgrounds,
    feats: demo.feats,
    items: demo.items,
    rules: demo.rules,
  });
}

describe('Custom Compendium Sources (Pack File & Remote URL)', () => {
  const openDbs: CompendiumDB[] = [];

  function makeDb(): CompendiumDB {
    const db = new CompendiumDB(`test_comp_src_${Math.random().toString(36).slice(2)}`);
    openDbs.push(db);
    return db;
  }

  afterEach(async () => {
    for (const db of openDbs.splice(0)) {
      db.close();
      await db.delete();
    }
  });

  it('normalizes GitHub blob/tree links to raw.githubusercontent.com', () => {
    expect(
      normalizeRemoteCompendiumUrl(
        'https://github.com/alice/my-packs/blob/main/full-compendium-pack.json',
      ),
    ).toBe(
      'https://raw.githubusercontent.com/alice/my-packs/main/full-compendium-pack.json',
    );

    expect(
      normalizeRemoteCompendiumUrl(
        'https://github.com/alice/my-packs/tree/main/compendium',
      ),
    ).toBe('https://raw.githubusercontent.com/alice/my-packs/main/compendium');

    expect(() => normalizeRemoteCompendiumUrl('javascript:alert(1)')).toThrow();
  });

  it('imports a local pack JSON and preserves it on subsequent non-forced built-in sync', async () => {
    const db = makeDb();
    const packJson = createSamplePackJson('My Full Pack');

    const imported = await importCompendiumPackJson(db, packJson);
    expect(imported.skipped).toBe(false);
    expect(imported.manifest.contentHash).toBe('custom-pack-hash-001');

    const meta = await getCompendiumSourceMeta(db);
    expect(meta?.kind).toBe('local-file');
    expect(meta?.label).toBe('My Full Pack');

    // Subsequent default sync from /compendium should NOT overwrite custom pack
    const mockFetch = vi.fn<typeof fetch>();
    const syncRes = await syncCompendiumDatabase(db, {
      baseUrl: '/compendium',
      fetcher: mockFetch,
    });
    expect(syncRes.skipped).toBe(true);
    expect(syncRes.manifest.contentHash).toBe('custom-pack-hash-001');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('downloads and installs a single-file pack from a GitHub URL', async () => {
    const db = makeDb();
    const packJson = createSamplePackJson('Remote GitHub Pack');

    const mockFetch = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      expect(url).toBe(
        'https://raw.githubusercontent.com/alice/packs/main/full-compendium-pack.json',
      );
      return new Response(packJson, {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    const result = await importCompendiumFromRemoteUrl(
      db,
      'https://github.com/alice/packs/blob/main/full-compendium-pack.json',
      { fetcher: mockFetch },
    );

    expect(result.skipped).toBe(false);
    expect(result.manifest.contentHash).toBe('custom-pack-hash-001');
    const meta = await getCompendiumSourceMeta(db);
    expect(meta?.kind).toBe('remote-url');
    expect(meta?.url).toBe(
      'https://raw.githubusercontent.com/alice/packs/main/full-compendium-pack.json',
    );
  });
});
