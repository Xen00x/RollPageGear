import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFighter2024Preset } from '@/__tests__/fixtures/demoCharacters';
import { CompendiumDB } from '@/db/compendiumDb';
import {
  importCompendiumFromRemoteUrl,
  normalizeRemoteCompendiumUrl,
  sanitizeRemoteUrlForMeta,
} from '@/db/compendiumImporter';
import { CompendiumLicenseMetaSchema } from '@/db/schemas';
import { createUserDataDb, type UserDataDB } from '@/db/userDb';
import { parseInlineTags } from '@/engine/tagParser';
import { resolveCopies } from '@/etl/copyResolver';
import {
  loadBackupMetadata,
  updateBackupMetadata,
  writeBackupToLinkedFile,
  type SyncFileHandle,
} from '@/features/backup/cloudSyncService';
import { validateRemoteCompendiumUrlInput } from '@/features/compendium/CompendiumSourceSheet';
import {
  buildStoredZipArchive,
  readZipEntriesSafely,
} from '@/features/compendium/safeZipReader';
import { convertUserLibraryFiles } from '@/features/compendium/userLibraryConverter';
import { rollFormula } from '@/features/dice/diceEngine';
import { useRollStore } from '@/features/dice/rollStore';
import { parseAiImportJson } from '@/import/aiPromptTemplate';
import { parseDndBeyondJson } from '@/import/ddbParser';

describe('Security & Code Review Regression Suite', () => {
  const openCompendiumDbs: CompendiumDB[] = [];
  const openUserDbs: UserDataDB[] = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    for (const db of openCompendiumDbs.splice(0)) {
      db.close();
      await db.delete();
    }
    for (const db of openUserDbs.splice(0)) {
      db.close();
      await db.delete();
    }
  });

  describe('SEC-02: copyResolver prototype safety, regex flags & expansion guards', () => {
    it('strips __proto__/constructor/prototype keys and handles invalid regex flags safely', () => {
      const parent = JSON.parse(
        '{"name":"Base Spell","source":"HB","entries":["Deals fire damage."],"__proto__":{"polluted":true}}',
      ) as Record<string, unknown>;
      const child = JSON.parse(
        '{"name":"Derived Spell","source":"HB","_copy":{"name":"Base Spell","source":"HB","_mod":{"__proto__":{"mode":"replaceTxt","replace":"a","with":"b"},"entries":[{"mode":"replaceTxt","replace":"fire","with":"$&cold","flags":"z!ii"}]}}}',
      ) as Record<string, unknown>;

      const resolved = resolveCopies([parent, child]);
      const derived = resolved[1]!;

      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
      expect(Object.prototype.hasOwnProperty.call(derived, '__proto__')).toBe(false);
      // Replacement `$&` must be treated literally (not expanding matched text exponentially)
      expect(derived.entries).toEqual(['Deals $&cold damage.']);
    });

    it('rejects excessively deep nesting in _copy records', () => {
      let nested: Record<string, unknown> = { leaf: 'x' };
      for (let i = 0; i < 40; i += 1) {
        nested = { child: nested };
      }
      expect(() =>
        resolveCopies([{ name: 'Deep', source: 'HB', payload: nested }]),
      ).toThrow(/Maximum nesting depth/i);
    });
  });

  describe('SEC-03: Remote compendium URL validation & sanitization', () => {
    it('rejects remote http:// and embedded credentials while permitting https:// and localhost', () => {
      expect(validateRemoteCompendiumUrlInput('http://example.com/pack.json').valid).toBe(false);
      expect(validateRemoteCompendiumUrlInput('https://user:pass@example.com/pack.json').valid).toBe(false);
      expect(validateRemoteCompendiumUrlInput('http://localhost:8787/pack.json').valid).toBe(true);
      expect(validateRemoteCompendiumUrlInput('https://raw.githubusercontent.com/a/b/main/p.json').valid).toBe(true);

      expect(() => normalizeRemoteCompendiumUrl('http://example.com/pack.json')).toThrow(/https/i);
      expect(() => normalizeRemoteCompendiumUrl('https://user:secret@example.com/pack.json')).toThrow(/credentials/i);
      expect(
        sanitizeRemoteUrlForMeta('https://raw.githubusercontent.com/a/b/main/pack.json?token=secret#frag'),
      ).toBe('https://raw.githubusercontent.com/a/b/main/pack.json');
    });

    it('streams remote responses and aborts chunked payloads over limit without Content-Length', async () => {
      const db = new CompendiumDB(`sec_stream_${Math.random().toString(36).slice(2)}`);
      openCompendiumDbs.push(db);

      // Stream > 50 MB in chunks without any Content-Length header
      const chunk = new Uint8Array(2 * 1024 * 1024);
      let emitted = 0;
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (emitted < 30) {
            emitted += 1;
            controller.enqueue(chunk);
          } else {
            controller.close();
          }
        },
      });

      const mockFetch = vi.fn<typeof fetch>(async () => new Response(body, { status: 200 }));
      await expect(
        importCompendiumFromRemoteUrl(db, 'https://example.com/huge-pack.json', {
          fetcher: mockFetch,
        }),
      ).rejects.toThrow(/50 MB safety limit/i);
    });
  });

  describe('SEC-04: safeZipReader CRC-32, EOCD comment check & multi-ZIP cumulative limits', () => {
    it('rejects ZIP entries whose CRC-32 checksum has been tampered with', async () => {
      const zip = buildStoredZipArchive([{ path: 'spells.json', content: '{"spell":[]}' }]);
      // Flip one byte in the stored file payload (right after 30-byte local header + filename)
      const payloadOffset = 30 + 'spells.json'.length;
      zip[payloadOffset] = zip[payloadOffset]! ^ 0xff;

      await expect(readZipEntriesSafely(zip)).rejects.toThrow(/CRC-32/i);
    });

    it('ignores spoofed EOCD signatures embedded inside ZIP comments', async () => {
      const baseZip = buildStoredZipArchive([{ path: 'a.json', content: '{}' }]);
      // Append a comment containing a fake EOCD signature (PK\x05\x06) + 22 bytes
      const fakeEocdComment = new Uint8Array(24);
      fakeEocdComment[0] = 0x50;
      fakeEocdComment[1] = 0x4b;
      fakeEocdComment[2] = 0x05;
      fakeEocdComment[3] = 0x06;
      const extended = new Uint8Array(baseZip.length + fakeEocdComment.length);
      extended.set(baseZip, 0);
      extended.set(fakeEocdComment, baseZip.length);
      // Update real EOCD comment length field (last 2 bytes of baseZip)
      const view = new DataView(extended.buffer);
      view.setUint16(baseZip.length - 2, fakeEocdComment.length, true);

      const entries = await readZipEntriesSafely(extended);
      expect(entries).toHaveLength(1);
      expect(entries[0]?.path).toBe('a.json');
    });

    it('enforces cumulative uncompressed byte limit across multiple ZIP inputs', async () => {
      const payload = JSON.stringify({ spell: [{ name: 'A', source: 'HB', entries: ['x'.repeat(600)] }] });
      const zip1 = buildStoredZipArchive([{ path: 'part1.json', content: payload }]);
      const zip2 = buildStoredZipArchive([{ path: 'part2.json', content: payload }]);

      await expect(
        convertUserLibraryFiles(
          [
            { name: 'part1.zip', bytes: zip1 },
            { name: 'part2.zip', bytes: zip2 },
          ],
          { limits: { maxTotalUncompressedBytes: 1000 } },
        ),
      ).rejects.toThrow(/exceeds/i);
    });
  });

  describe('SEC-05 & SEC-06 & SEC-09 & SEC-10: Parser recursion, dice & schema guards', () => {
    it('handles deeply nested inline tags and many unclosed tag prefixes without crashing', () => {
      const deep = '{@b '.repeat(80) + 'hello' + '}'.repeat(80);
      const parsedDeep = parseInlineTags(deep);
      expect(parsedDeep.length).toBeGreaterThan(0);

      const unclosed = '{@spell '.repeat(2000) + 'fireball';
      const parsedUnclosed = parseInlineTags(unclosed);
      expect(parsedUnclosed).toEqual([{ type: 'text', text: unclosed }]);
    });

    it('rejects dice formulas exceeding max term count or total dice count', () => {
      const tooManyTerms = Array.from({ length: 35 }, () => '1d4').join('+');
      expect(() => rollFormula({ label: 'DoS', formula: tooManyTerms })).toThrow(/maximum term limit/i);

      expect(() =>
        rollFormula({ label: 'DoS', formula: '600d6+600d6' }),
      ).toThrow(/maximum total dice limit/i);
    });

    it('decodes &amp; last in DDB HTML stripping and rejects javascript: licenseUrl', () => {
      const ddbPayload = JSON.stringify({
        name: 'Entity Test',
        stats: [{ id: 1, value: 10 }],
        classes: [{ definition: { name: 'Wizard', hitDice: 6 }, level: 1 }],
        spells: {
          class: [
            {
              definition: {
                name: 'Test Bolt',
                level: 1,
                school: 'Evocation',
                description: '<p>Deals &amp;lt;script&amp;gt; force damage.</p>',
              },
              prepared: true,
            },
          ],
        },
      });
      const parsed = parseDndBeyondJson(ddbPayload);
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        expect(parsed.payload.spells?.[0]?.description).toBe('Deals &lt;script&gt; force damage.');
      }

      expect(
        CompendiumLicenseMetaSchema.safeParse({
          licenseBasis: 'original-homebrew',
          licenseUrl: 'javascript:alert(1)',
        }).success,
      ).toBe(false);

      expect(
        CompendiumLicenseMetaSchema.safeParse({
          licenseBasis: 'cc-by-4.0',
          licenseUrl: 'https://creativecommons.org/licenses/by/4.0/legalcode',
        }).success,
      ).toBe(true);

      const oversized = parseAiImportJson('a'.repeat(10 * 1024 * 1024 + 1));
      expect(oversized.ok).toBe(false);
    });
  });

  describe('CR-01: Cloud sync must not overwrite linked file on transient read error', () => {
    it('pauses Auto-Sync and aborts write when handle.getFile throws NotReadableError', async () => {
      const db = createUserDataDb(`sec_cloud_io_${Date.now()}`);
      openUserDbs.push(db);
      await db.characters.put(createFighter2024Preset());
      await updateBackupMetadata({ autoSyncEnabled: true }, db);

      const createWritableSpy = vi.fn();
      const lockedHandle: SyncFileHandle = {
        kind: 'file',
        name: 'rollpagegear-sync.json',
        getFile: async () => {
          const err = new Error('File is locked by OneDrive');
          err.name = 'NotReadableError';
          throw err;
        },
        createWritable: createWritableSpy,
      };

      await expect(writeBackupToLinkedFile(lockedHandle, db)).rejects.toThrow(
        /Auto-Sync was paused/i,
      );
      expect(createWritableSpy).not.toHaveBeenCalled();

      const meta = await loadBackupMetadata(db);
      expect(meta.autoSyncEnabled).toBe(false);
      expect(meta.lastSyncError).toContain('File is locked by OneDrive');
    });
  });

  describe('CR-06: Bless/Guidance bonusDice re-roll cleanly on Reroll', () => {
    it('re-rolls bonusDice using Web Crypto on rerollLastAction instead of freezing d4', () => {
      const getRandomValuesSpy = vi
        .spyOn(globalThis.crypto, 'getRandomValues')
        .mockImplementation((arr) => {
          const view = arr as Uint32Array;
          // Sequence: first roll -> bonus d4 = 1 (0 % 4 + 1), d20 = 10 (9 % 20 + 1)
          //           reroll     -> bonus d4 = 4 (3 % 4 + 1), d20 = 15 (14 % 20 + 1)
          const seq = [0, 9, 3, 14];
          const idx = getRandomValuesSpy.mock.calls.length - 1;
          view[0] = seq[idx] ?? 0;
          return arr;
        });

      const first = useRollStore.getState().rollCheckAction({
        label: 'Strength Save',
        bonus: 5,
        bonusDice: [{ label: 'Bless', sides: 4 }],
      });
      expect(first.label).toBe('Strength Save (+1 Bless)');
      expect(first.modifier).toBe(6);
      expect(first.total).toBe(16);

      const rerolled = useRollStore.getState().rerollLastAction();
      expect(rerolled?.label).toBe('Strength Save (+4 Bless)');
      expect(rerolled?.modifier).toBe(9);
      expect(rerolled?.total).toBe(24);
    });
  });
});
