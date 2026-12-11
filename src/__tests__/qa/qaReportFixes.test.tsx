import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import * as React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { BottomTabBar } from '@/components/layout/BottomTabBar';
import { CompendiumDB } from '@/db/compendiumDb';
import type {
  ClassesChunk,
  CompendiumBackground,
  CompendiumItem,
  CompendiumRule,
  CompendiumSpecies,
  CompendiumSpell,
  CompendiumFeat,
} from '@/db/schemas';
import { CompendiumSearchIndex } from '@/db/searchIndex';
import { loadCompendiumContext } from '@/engine/compendiumContext';
import {
  canonicalSpellKey,
  computeCharacterSpellQuota,
  computeLevelUpSpellDelta,
} from '@/engine/spellLimits';
import { parseInlineTags } from '@/engine/tagParser';
import { applyLevelUp } from '@/features/builder/builderEngine';
import { resolveStarterKit } from '@/features/builder/CharacterWizardSheet';
import { validateRemoteCompendiumUrlInput } from '@/features/compendium/CompendiumSourceSheet';
import { createSampleBard7Preset } from '@/__tests__/fixtures/demoCharacters';
import type { AppTab } from '@/store/appStore';

function readSrdJson<T>(fileName: string): T {
  const fullPath = path.resolve(process.cwd(), 'public', 'compendium', fileName);
  return JSON.parse(readFileSync(fullPath, 'utf8')) as T;
}

describe('QA Report Regression Suite (QA-01..QA-10 & IMP-01..IMP-05)', () => {
  it('QA-01: Wizard 2024 + Sage 2024 starting kit adds zero Bagpipes and separates 13 gp currency', () => {
    const { classes } = readSrdJson<ClassesChunk>('classes.json');
    const backgrounds = readSrdJson<CompendiumBackground[]>('backgrounds.json');
    const items = readSrdJson<CompendiumItem[]>('items.json');

    const wizard2024 = classes.find((c) => c.id === 'wizard_xphb') ?? null;
    const sage2024 = backgrounds.find((b) => b.id === 'sage_xphb') ?? null;
    expect(wizard2024).not.toBeNull();
    expect(sage2024).not.toBeNull();

    const kit = resolveStarterKit(wizard2024, sage2024, items);
    const itemById = new Map(items.map((i) => [i.id, i]));
    const addedNames = kit.itemIds.map((id) => itemById.get(id)?.name ?? id);

    expect(addedNames).not.toContain('Bagpipes');
    expect(addedNames.filter((n) => n === 'Dagger')).toHaveLength(2);
    expect(addedNames.filter((n) => n === 'Parchment')).toHaveLength(8);
    expect(addedNames).toContain('Quarterstaff');
    expect(addedNames).toContain('Robe');
    expect(kit.currency.gp).toBe(13); // 5 gp (Wizard A) + 8 gp (Sage A), excluding 50 gp Option B
  });

  it('QA-02: {@quickref Cover||3||half cover} renders "half cover" instead of "3" in parser and search snippets', async () => {
    const items = readSrdJson<CompendiumItem[]>('items.json');
    const wands2014 = items.filter(
      (i) =>
        i.edition === '2014' &&
        i.name.toLowerCase().includes('wand of the war mage'),
    );
    expect(wands2014).toHaveLength(3);

    for (const wand of wands2014) {
      const firstLine = String(wand.entries[0] ?? '');
      const segments = parseInlineTags(firstLine);
      const renderedText = segments
        .map((seg) => {
          if (seg.type === 'text') return seg.text;
          if (seg.type === 'reference') return seg.ref.displayText;
          return '';
        })
        .join('');

      expect(renderedText.toLowerCase()).toContain('you ignore half cover when making a spell attack');
      expect(renderedText).not.toContain('ignore 3');
    }

    const db = new CompendiumDB(`test_qa02_${Date.now()}`);
    await db.items.bulkPut(wands2014);
    const idx = new CompendiumSearchIndex();
    await idx.buildFromDatabase(db);
    const res = idx.search('Wand of the War Mage', { edition: '2014' });
    expect(res.results).toHaveLength(3);
    for (const hit of res.results) {
      expect((hit.snippet ?? '').toLowerCase()).toContain('half cover');
      expect(hit.snippet ?? '').not.toContain('ignore 3');
    }
    db.close();
    await db.delete();
  });

  it('QA-03 & Relevance: search reports accurate totalMatches across 658 SRD spells, paginates cleanly, and returns 0 for non-matching hyphenated queries', async () => {
    const spells = readSrdJson<CompendiumSpell[]>('spells.json');
    const classesChunk = readSrdJson<ClassesChunk>('classes.json');
    const species = readSrdJson<CompendiumSpecies[]>('species.json');
    const backgrounds = readSrdJson<CompendiumBackground[]>('backgrounds.json');
    const feats = readSrdJson<CompendiumFeat[]>('feats.json');
    const items = readSrdJson<CompendiumItem[]>('items.json');
    const rules = readSrdJson<CompendiumRule[]>('rules.json');

    const db = new CompendiumDB(`test_qa03_${Date.now()}`);
    await Promise.all([
      db.spells.bulkPut(spells),
      db.classes.bulkPut(classesChunk.classes),
      db.subclasses.bulkPut(classesChunk.subclasses),
      db.species.bulkPut(species),
      db.backgrounds.bulkPut(backgrounds),
      db.feats.bulkPut(feats),
      db.items.bulkPut(items),
      db.rules.bulkPut(rules),
    ]);

    const idx = new CompendiumSearchIndex();
    await idx.buildFromDatabase(db);

    const page1 = idx.search('', { entityTypes: ['spell'], limit: 80 });
    expect(page1.results).toHaveLength(80);
    expect(page1.totalMatches).toBe(658);
    expect(page1.totalIndexed).toBe(2069);

    const page2 = idx.search('', { entityTypes: ['spell'], limit: 160 });
    expect(page2.results).toHaveLength(160);
    expect(page2.totalMatches).toBe(658);

    const allPage = idx.search('', { entityTypes: ['spell'], limit: 658 });
    expect(allPage.results).toHaveLength(658);

    // Non-matching hyphenated token must NOT return 80 false positives via OR fallback
    const noMatch = idx.search('zzqa-no-match-20261209', { limit: 80 });
    expect(noMatch.totalMatches).toBe(0);
    expect(noMatch.results).toHaveLength(0);

    // Single-word typo tolerance still works
    const typoMatch = idx.search('firbal', { entityTypes: ['spell'], limit: 10 });
    expect(typoMatch.results.some((r) => r.name === 'Fireball')).toBe(true);

    db.close();
    await db.delete();
  });

  it('QA-05: BottomTabBar implements roving tabindex, aria-controls, and ArrowLeft/ArrowRight/Home/End navigation', () => {
    const Wrapper = (): React.JSX.Element => {
      const [tab, setTab] = React.useState<AppTab>('compendium');
      return <BottomTabBar activeTab={tab} onSelectTab={setTab} />;
    };

    render(<Wrapper />);
    const loreTab = screen.getByRole('tab', { name: 'Lore' });
    const gearTab = screen.getByRole('tab', { name: 'Gear' });
    const sheetTab = screen.getByRole('tab', { name: 'Sheet' });

    expect(loreTab).toHaveAttribute('tabindex', '0');
    expect(gearTab).toHaveAttribute('tabindex', '-1');
    expect(loreTab).toHaveAttribute('aria-controls', 'app-tabpanel-compendium');

    loreTab.focus();
    fireEvent.keyDown(loreTab, { key: 'ArrowLeft' });
    expect(gearTab).toHaveAttribute('aria-selected', 'true');
    expect(gearTab).toHaveAttribute('tabindex', '0');
    expect(document.activeElement).toBe(gearTab);

    fireEvent.keyDown(gearTab, { key: 'Home' });
    expect(sheetTab).toHaveAttribute('aria-selected', 'true');
    expect(document.activeElement).toBe(sheetTab);

    fireEvent.keyDown(sheetTab, { key: 'End' });
    expect(loreTab).toHaveAttribute('aria-selected', 'true');
    expect(document.activeElement).toBe(loreTab);
  });

  it('QA-10: validateRemoteCompendiumUrlInput blocks invalid URLs like "not-a-url" and accepts valid HTTPS URLs', () => {
    expect(validateRemoteCompendiumUrlInput('').valid).toBe(false);
    expect(validateRemoteCompendiumUrlInput('').error).toBeNull();

    const invalid = validateRemoteCompendiumUrlInput('not-a-url');
    expect(invalid.valid).toBe(false);
    expect(invalid.error).toContain('https://');

    const badScheme = validateRemoteCompendiumUrlInput('ftp://example.com/pack.json');
    expect(badScheme.valid).toBe(false);

    const valid = validateRemoteCompendiumUrlInput(
      'https://raw.githubusercontent.com/user/repo/main/full-compendium-pack.json',
    );
    expect(valid).toEqual({ valid: true, error: null });
  });

  it('IMP-01, IMP-02, IMP-03 & IMP-04: enforces Bard 7->8 spell & cantrip quotas, supports 1-for-1 known spell swap, and deduplicates canonical spell names', async () => {
    const spells = readSrdJson<CompendiumSpell[]>('spells.json');
    const classesChunk = readSrdJson<ClassesChunk>('classes.json');
    const species = readSrdJson<CompendiumSpecies[]>('species.json');
    const items = readSrdJson<CompendiumItem[]>('items.json');

    const db = new CompendiumDB(`test_imp01_${Date.now()}`);
    await Promise.all([
      db.spells.bulkPut(spells),
      db.classes.bulkPut(classesChunk.classes),
      db.subclasses.bulkPut(classesChunk.subclasses),
      db.species.bulkPut(species),
      db.items.bulkPut(items),
    ]);

    const bard = createSampleBard7Preset();
    const ctx = await loadCompendiumContext(bard, db);
    const bardDef = classesChunk.classes.find((c) => c.id === 'bard_phb');
    const spellMap = new Map(spells.map((s) => [s.id, s]));

    // Bard 2014 Lv 7 -> 8: 0 new cantrips, +1 new leveled spell, optional 1 swap
    const delta = computeLevelUpSpellDelta({
      classDef: bardDef,
      subclassDef: undefined,
      prevLevel: 7,
      nextLevel: 8,
      edition: '2014',
      classId: 'bard_phb',
    });
    expect(delta.newCantripsAllowed).toBe(0);
    expect(delta.newLeveledSpellsAllowed).toBe(1);
    expect(delta.canReplaceKnownSpell).toBe(true);

    // Before level up: Bard has 3 cantrips + 11 leveled spells (10 Bard + 1 Hat of Disguise)
    const quotaLv7 = computeCharacterSpellQuota(bard, ctx, spellMap);
    expect(quotaLv7.currentCantrips).toBe(3);
    expect(quotaLv7.maxCantrips).toBe(3);
    expect(quotaLv7.currentKnownLeveled).toBe(11);
    expect(quotaLv7.maxKnownLeveled).toBe(11);

    // Apply Level Up 7 -> 8: learn Dimension Door + swap Hold Person -> Greater Invisibility
    const bardLv8 = applyLevelUp(
      bard,
      {
        classId: 'bard_phb',
        isNewClass: false,
        hpGainRaw: 5,
        asiChoice: { mode: 'asi', deltas: [{ ability: 'dex', amount: 2 }] },
        featureSelections: {},
        newlyPreparedSpellIds: ['dimension-door_phb', 'greater-invisibility_phb'],
        replacedSpellId: 'hold-person_phb',
      },
      ctx,
    );

    const ctx8 = await loadCompendiumContext(bardLv8, db);
    const quotaLv8 = computeCharacterSpellQuota(bardLv8, ctx8, spellMap);
    expect(quotaLv8.currentCantrips).toBe(3);
    expect(quotaLv8.maxCantrips).toBe(3);
    expect(quotaLv8.currentKnownLeveled).toBe(12);
    expect(quotaLv8.maxKnownLeveled).toBe(12);
    expect(bardLv8.choices.knownSpellIds).not.toContain('hold-person_phb');
    expect(bardLv8.choices.knownSpellIds).toContain('dimension-door_phb');
    expect(bardLv8.choices.knownSpellIds).toContain('greater-invisibility_phb');

    // Canonical spell deduplication key matches across sources (XGE vs AU)
    expect(canonicalSpellKey('Power Word Pain')).toBe(
      canonicalSpellKey('  power word   pain '),
    );

    vi.restoreAllMocks();
    db.close();
    await db.delete();
  });
});
