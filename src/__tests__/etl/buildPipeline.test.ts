import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  ClassesChunkSchema,
  CompendiumBackgroundSchema,
  CompendiumFeatSchema,
  CompendiumItemSchema,
  CompendiumManifestSchema,
  CompendiumRuleSchema,
  CompendiumSpeciesSchema,
  CompendiumSpellSchema,
} from '@/db/schemas';
import { buildCompendium } from '@/etl/buildPipeline';

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

describe('buildPipeline', () => {
  it('generates all 8 valid JSON chunks from demo dataset when rawDir is absent', async () => {
    const outDir = await makeTempDir('dnd-compendium-out-');
    const missingRaw = path.join(outDir, 'nonexistent-raw');

    const manifest = await buildCompendium({
      rawDir: missingRaw,
      outDir,
      generatedAt: '2026-01-01T00:00:00.000Z',
    });

    expect(CompendiumManifestSchema.parse(manifest)).toEqual(manifest);
    expect(manifest.isDemoDataset).toBe(true);
    expect(manifest.files).toEqual([
      'spells.json',
      'classes.json',
      'species.json',
      'backgrounds.json',
      'feats.json',
      'items.json',
      'rules.json',
    ]);

    // Verify completeness across 2014 & 2024
    expect(manifest.counts.class).toBeGreaterThanOrEqual(10);
    expect(manifest.counts.subclass).toBeGreaterThanOrEqual(19);
    expect(manifest.counts.species).toBe(12);
    expect(manifest.counts.background).toBeGreaterThanOrEqual(11);
    expect(manifest.counts.feat).toBeGreaterThanOrEqual(12);
    expect(manifest.counts.spell).toBeGreaterThanOrEqual(28);
    expect(manifest.counts.item).toBeGreaterThanOrEqual(22);
    expect(manifest.counts.rule).toBeGreaterThanOrEqual(20);

    // Validate all written files with Zod
    const spells = z
      .array(CompendiumSpellSchema)
      .parse(JSON.parse(await readFile(path.join(outDir, 'spells.json'), 'utf8')));
    const classesChunk = ClassesChunkSchema.parse(
      JSON.parse(await readFile(path.join(outDir, 'classes.json'), 'utf8')),
    );
    const species = z
      .array(CompendiumSpeciesSchema)
      .parse(JSON.parse(await readFile(path.join(outDir, 'species.json'), 'utf8')));
    const backgrounds = z
      .array(CompendiumBackgroundSchema)
      .parse(JSON.parse(await readFile(path.join(outDir, 'backgrounds.json'), 'utf8')));
    const feats = z
      .array(CompendiumFeatSchema)
      .parse(JSON.parse(await readFile(path.join(outDir, 'feats.json'), 'utf8')));
    const items = z
      .array(CompendiumItemSchema)
      .parse(JSON.parse(await readFile(path.join(outDir, 'items.json'), 'utf8')));
    const rules = z
      .array(CompendiumRuleSchema)
      .parse(JSON.parse(await readFile(path.join(outDir, 'rules.json'), 'utf8')));

    // Check 2014 vs 2024 edition splits and referential integrity
    expect(spells.some((s) => s.edition === '2014')).toBe(true);
    expect(spells.some((s) => s.edition === '2024')).toBe(true);

    const cleric2014 = classesChunk.classes.find((c) => c.id === 'cleric_phb');
    const cleric2024 = classesChunk.classes.find((c) => c.id === 'cleric_xphb');
    const wizard2014 = classesChunk.classes.find((c) => c.id === 'wizard_phb');
    expect(cleric2014?.subclassLevel).toBe(1);
    expect(cleric2024?.subclassLevel).toBe(3);
    expect(wizard2014?.subclassLevel).toBe(2);

    const classIds = new Set(classesChunk.classes.map((c) => c.id));
    for (const sub of classesChunk.subclasses) {
      expect(classIds.has(sub.classId)).toBe(true);
    }

    for (const sp of species) {
      if (sp.edition === '2014') {
        expect(sp.abilityBonuses).toBeDefined();
      } else {
        expect(sp.abilityBonuses).toBeUndefined();
      }
    }

    const featIds = new Set(feats.map((f) => f.id));
    for (const bg of backgrounds) {
      if (bg.edition === '2024') {
        expect(bg.abilityBonusOptions).toHaveLength(3);
        expect(bg.originFeatId).toBeDefined();
        if (bg.originFeatId) {
          expect(featIds.has(bg.originFeatId)).toBe(true);
        }
      }
    }

    expect(items.some((i) => i.edition === '2024' && i.weapon?.mastery)).toBe(true);
    expect(rules.some((r) => r.id === 'exhaustion_phb')).toBe(true);
    expect(rules.some((r) => r.id === 'exhaustion_xphb')).toBe(true);
  });

  it('produces a deterministic contentHash across repeated runs', async () => {
    const outDir1 = await makeTempDir('dnd-hash-1-');
    const outDir2 = await makeTempDir('dnd-hash-2-');
    const missingRaw = path.join(outDir1, 'missing');

    const m1 = await buildCompendium({
      rawDir: missingRaw,
      outDir: outDir1,
      generatedAt: '2026-01-01T00:00:00.000Z',
    });
    const m2 = await buildCompendium({
      rawDir: missingRaw,
      outDir: outDir2,
      generatedAt: '2026-12-31T23:59:59.000Z',
    });

    expect(m1.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(m1.contentHash).toBe(m2.contentHash);
  });

  it('loads and resolves _copy records when rawDir contains 5e.tools JSON', async () => {
    const rawDir = await makeTempDir('dnd-raw-in-');
    const outDir = await makeTempDir('dnd-raw-out-');

    await writeFile(
      path.join(rawDir, 'spells.json'),
      JSON.stringify({
        spell: [
          {
            name: 'Magic Missile',
            source: 'PHB',
            level: 1,
            school: 'V',
            time: [{ number: 1, unit: 'action' }],
            range: { type: 'point', distance: { type: 'feet', amount: 120 } },
            components: { v: true, s: true },
            duration: [{ type: 'instant' }],
            classes: { fromClassList: [{ name: 'Wizard' }] },
            entries: ['Three glowing darts strike for {@damage 1d4 + 1} force damage.'],
          },
          {
            name: 'Force Bolt',
            source: 'XPHB',
            _copy: {
              name: 'Magic Missile',
              source: 'PHB',
              _mod: {
                entries: {
                  mode: 'replaceTxt',
                  replace: 'Three',
                  with: 'Four',
                },
              },
            },
          },
        ],
      }),
      'utf8',
    );

    const manifest = await buildCompendium({ rawDir, outDir });
    expect(manifest.isDemoDataset).toBe(false);
    expect(manifest.counts.spell).toBe(2);

    const spells = z
      .array(CompendiumSpellSchema)
      .parse(JSON.parse(await readFile(path.join(outDir, 'spells.json'), 'utf8')));
    const copied = spells.find((s) => s.id === 'force-bolt_xphb');
    expect(copied).toBeDefined();
    expect(copied?.edition).toBe('2024');
    expect(copied?.entries[0]).toContain('Four glowing darts');
  });
});
