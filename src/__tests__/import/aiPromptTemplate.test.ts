import { describe, expect, it } from 'vitest';
import { SKILL_KEYS } from '@/db/schemas';
import {
  buildDiceCloudImportPrompt,
  parseAiImportJson,
  SAMPLE_DICECLOUD_IMPORT_JSON,
} from '@/import/aiPromptTemplate';

describe('aiPromptTemplate', () => {
  describe('buildDiceCloudImportPrompt', () => {
    it('generates a strict English prompt for 2024 edition by default', () => {
      const prompt = buildDiceCloudImportPrompt();
      expect(prompt).toContain('character sheet parser');
      expect(prompt).toContain('"edition": "2024"');
      expect(prompt).toContain('baseAbilities');
      expect(prompt).toContain('abilityBonuses');
      expect(prompt).toContain('modifiers');
      for (const skill of SKILL_KEYS) {
        expect(prompt).toContain(skill);
      }
    });

    it('generates an edition-specific prompt for 2014', () => {
      const prompt = buildDiceCloudImportPrompt('2014');
      expect(prompt).toContain('"edition": "2014"');
      expect(prompt).toContain('edition: "2014"');
    });
  });

  describe('parseAiImportJson', () => {
    const validObject = {
      name: 'Talin Shadowstep',
      edition: '2024',
      species: 'Elf',
      background: 'Criminal',
      classes: [{ name: 'Rogue', subclass: 'Arcane Trickster', level: 5 }],
      baseAbilities: { str: 8, dex: 15, con: 14, int: 13, wis: 12, cha: 10 },
      abilityBonuses: ['dex:+2', 'int:+1'],
      skills: ['stealth', 'perception'],
      expertise: ['stealth'],
      spells: [{ name: 'Minor Illusion', level: 0, school: 'illusion', prepared: true }],
      inventory: [{ name: 'Rapier', quantity: 1, equipped: true, type: 'weapon', weight: 2 }],
    };

    it('parses clean raw JSON', () => {
      const result = parseAiImportJson(JSON.stringify(validObject));
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.payload.name).toBe('Talin Shadowstep');
        expect(result.payload.edition).toBe('2024');
        expect(result.payload.classes[0]?.level).toBe(5);
      }
    });

    it('strips markdown ```json ... ``` code fences', () => {
      const wrapped = ['```json', JSON.stringify(validObject, null, 2), '```'].join('\n');
      const result = parseAiImportJson(wrapped);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.payload.species).toBe('Elf');
      }
    });

    it('strips plain ``` ... ``` code fences and surrounding prose', () => {
      const withProse = [
        'Here is your character from DiceCloud:',
        '```',
        JSON.stringify(validObject),
        '```',
        'Have a great session!',
      ].join('\n');

      const result = parseAiImportJson(withProse);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.payload.background).toBe('Criminal');
      }
    });

    it('extracts JSON from leading and trailing prose without fences', () => {
      const raw = `Sure! Here is the JSON:\n${JSON.stringify(validObject)}\nLet me know if you need edits.`;
      const result = parseAiImportJson(raw);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.payload.name).toBe('Talin Shadowstep');
      }
    });

    it('returns readable error for empty input', () => {
      const result = parseAiImportJson('   \n  ');
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.length).toBeGreaterThan(0);
      }
    });

    it('returns syntax error for invalid JSON', () => {
      const result = parseAiImportJson('{ "name": "Broken", ');
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors[0]).toContain('JSON');
      }
    });

    it('returns clear path-formatted Zod errors for missing/invalid fields', () => {
      const invalid = {
        name: '',
        classes: [{ name: 'Fighter', level: 25 }],
        baseAbilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10 }, // missing cha
        skills: ['notARealSkill'],
      };

      const result = parseAiImportJson(JSON.stringify(invalid));
      expect(result.ok).toBe(false);
      if (!result.ok) {
        const joined = result.errors.join('\n');
        expect(joined).toContain('name:');
        expect(joined).toContain('classes.0.level:');
        expect(joined).toContain('baseAbilities.cha:');
        expect(joined).toContain('skills.0:');
      }
    });
  });

  describe('SAMPLE_DICECLOUD_IMPORT_JSON', () => {
    it('is valid according to parseAiImportJson and ImportPayloadSchema', () => {
      const result = parseAiImportJson(SAMPLE_DICECLOUD_IMPORT_JSON);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.payload.classes.length).toBeGreaterThanOrEqual(1);
        expect(result.payload.spells?.some((s) => s.name === 'Chrono Nova')).toBe(true);
        expect(
          result.payload.inventory?.some((i) => i.name === 'Blade of Infinite Starlight'),
        ).toBe(true);
      }
    });
  });
});
