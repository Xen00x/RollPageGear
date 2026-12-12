import { z } from 'zod';
import {
  AbilityScoresRecordSchema,
  EditionSchema,
  ItemTypeSchema,
  SKILL_KEYS,
  SkillKeySchema,
  SpellSchoolSchema,
  StatModifierSchema,
  type Edition,
} from '@/db/schemas';

export const ImportPayloadSchema = z.object({
  name: z.string().min(1).max(200),
  edition: EditionSchema.default('2024'),
  species: z.string().min(1).max(200).nullable().optional(),
  background: z.string().min(1).max(200).nullable().optional(),
  classes: z
    .array(
      z.object({
        name: z.string().min(1).max(200),
        subclass: z.string().min(1).max(200).nullable().optional(),
        level: z.number().int().min(1).max(20),
        hpPerLevel: z.array(z.number().int().min(1)).max(20).optional(),
      }),
    )
    .min(1)
    .max(20),
  baseAbilities: AbilityScoresRecordSchema,
  abilityBonuses: z.array(z.string().max(64)).max(32).optional(),
  skills: z.array(SkillKeySchema).max(32).optional(),
  expertise: z.array(SkillKeySchema).max(32).optional(),
  languages: z.array(z.string().min(1).max(120)).max(64).optional(),
  toolProficiencies: z.array(z.string().min(1).max(120)).max(64).optional(),
  toolExpertise: z.array(z.string().min(1).max(120)).max(64).optional(),
  ddbSlots: z.array(z.object({
    classIndex: z.number().int().nonnegative(),
    level: z.number().int().min(1).max(20),
    featIndex: z.number().int().nonnegative().optional(),
    abilities: z.array(z.string().max(64)).max(16),
  })).max(32).optional(),
  ddbFeatBonuses: z.array(z.object({
    featIndex: z.number().int().nonnegative(),
    ability: z.enum(['str', 'dex', 'con', 'int', 'wis', 'cha']),
    modifierId: z.string().max(128).optional(),
  })).max(64).optional(),
  importWarnings: z.array(z.string().max(500)).max(100).optional(),
  feats: z.array(z.string().min(1).max(200)).max(200).optional(),
  spells: z
    .array(
      z.object({
        name: z.string().min(1).max(200),
        level: z.number().int().min(0).max(9).optional(),
        school: SpellSchoolSchema.optional(),
        prepared: z.boolean().optional(),
        source: z.enum(['class', 'race', 'feat', 'item', 'background']).optional(),
        description: z.string().max(16_000).optional(),
      }),
    )
    .max(500)
    .optional(),
  inventory: z
    .array(
      z.object({
        name: z.string().min(1).max(200),
        quantity: z.number().int().min(1).optional(),
        equipped: z.boolean().optional(),
        attuned: z.boolean().optional(),
        type: ItemTypeSchema.optional(),
        weight: z.number().min(0).optional(),
        magicBonus: z.number().int().optional(),
        isHomebrew: z.boolean().optional(),
        inExtradimensionalContainer: z.boolean().optional(),
        description: z.string().max(16_000).optional(),
      }),
    )
    .max(500)
    .optional(),
  features: z
    .array(
      z.object({
        name: z.string().min(1).max(200),
        source: z.string().max(200).optional(),
        description: z.string().max(16_000),
      }),
    )
    .max(300)
    .optional(),
  modifiers: z.array(StatModifierSchema).max(300).optional(),
  currentHp: z.number().int().min(0).optional(),
  tempHp: z.number().int().min(0).optional(),
  usedSpellSlots: z.record(z.string(), z.number().int().min(0)).optional(),
  ignoreEncumbrance: z.boolean().optional(),
  ignoreCoinWeight: z.boolean().optional(),
  currency: z
    .object({
      cp: z.number().int().min(0).default(0),
      sp: z.number().int().min(0).default(0),
      ep: z.number().int().min(0).default(0),
      gp: z.number().int().min(0).default(0),
      pp: z.number().int().min(0).default(0),
    })
    .optional(),
});

export type ImportPayload = z.infer<typeof ImportPayloadSchema>;

export type ParseImportResult =
  | { ok: true; payload: ImportPayload }
  | { ok: false; errors: string[] };

const VALID_SKILLS_LIST = SKILL_KEYS.join(', ');

/**
 * Generates a strict English prompt for external LLMs
 * (ChatGPT, Claude, Gemini) to convert a DiceCloud JSON export or screenshot
 * into raw JSON matching `ImportPayloadSchema`.
 */
export function buildDiceCloudImportPrompt(edition: Edition = '2024'): string {
  return [
    'You are a strict 5e tabletop character sheet parser (JSON export, text, or screenshot).',
    '',
    'TASK:',
    'Read the attached character sheet export, text, or screenshot and output ONLY raw valid JSON matching the exact schema below. Do not wrap in markdown code fences (```json) or add any commentary before or after the JSON.',
    '',
    `RULES (edition: "${edition}"):`,
    `1. "edition": set to "${edition}" (only "2024" or "2014" are allowed).`,
    '2. Names (species, background, classes[].name, classes[].subclass, feats[], spells[].name, inventory[].name) must use standard English 5e names (e.g. "Elf", "Sage", "Fighter", "Champion", "Fireball", "Longsword", "Chain Mail", "Potion of Healing").',
    '3. "baseAbilities": BASE ability scores (str, dex, con, int, wis, cha) BEFORE racial/background bonuses and ASI (integers 1..30).',
    '4. "abilityBonuses": ability score bonuses from origin/background/flexible origin rules in format ["str:+2", "con:+1"] (optional).',
    `5. "skills" and "expertise": ONLY exact keys from this list: ${VALID_SKILLS_LIST}.`,
    '6. "classes": non-empty array of { "name", "subclass" (optional), "level" (1..20), "hpPerLevel" (optional array of rolled/fixed hit die values per level >= 1) }.',
    '7. "spells": array of { "name", "level" (0..9, 0 = cantrip), "school" ("abjuration"|"conjuration"|"divination"|"enchantment"|"evocation"|"illusion"|"necromancy"|"transmutation"), "prepared" (boolean), "description" (optional for homebrew) }.',
    '8. "inventory": array of { "name", "quantity" (>=1), "equipped" (boolean), "attuned" (boolean), "type" ("weapon"|"armor"|"shield"|"gear"|"potion"|"wondrous"|"ring"|"wand"|"tool"|"ammunition"), "weight" (>=0), "description" (optional) }.',
    '9. "features": array of custom/class features or homebrew feats { "name", "source" (optional), "description" }.',
    '10. "modifiers": array of custom numeric/rule modifiers (if any non-standard bonuses exist), each item: { "id": "mod_1", "target": "ac" | "maxHp" | "initiative" | "speed" | "ability.str" | "skill.perception" | "save.all", "operation": "add" | "set" | "min" | "advantage" | "disadvantage" | "proficiency" | "expertise" | "resistance" | "immunity", "value": 1, "sourceLabel": "Source" }.',
    '11. "currentHp", "tempHp", "currency": { "cp": 0, "sp": 0, "ep": 0, "gp": 0, "pp": 0 } — current sheet values (optional).',
    '',
    'JSON SCHEMA EXAMPLE:',
    '{',
    '  "name": "Character Name",',
    `  "edition": "${edition}",`,
    '  "species": "Elf",',
    '  "background": "Sage",',
    '  "classes": [',
    '    { "name": "Fighter", "subclass": "Champion", "level": 3, "hpPerLevel": [10, 6, 6] },',
    '    { "name": "Wizard", "subclass": null, "level": 2, "hpPerLevel": [4, 4] }',
    '  ],',
    '  "baseAbilities": { "str": 15, "dex": 14, "con": 13, "int": 12, "wis": 10, "cha": 8 },',
    '  "abilityBonuses": ["str:+2", "int:+1"],',
    '  "skills": ["athletics", "arcana", "perception"],',
    '  "expertise": [],',
    '  "feats": ["Tough"],',
    '  "spells": [',
    '    { "name": "Fire Bolt", "level": 0, "school": "evocation", "prepared": true },',
    '    { "name": "Shield", "level": 1, "school": "abjuration", "prepared": true }',
    '  ],',
    '  "inventory": [',
    '    { "name": "Longsword", "quantity": 1, "equipped": true, "type": "weapon", "weight": 3 },',
    '    { "name": "Chain Mail", "quantity": 1, "equipped": true, "type": "armor", "weight": 55 }',
    '  ],',
    '  "features": [',
    '    { "name": "Second Wind", "source": "Fighter", "description": "Regain 1d10 + level HP as a Bonus Action." }',
    '  ],',
    '  "modifiers": [],',
    '  "currentHp": 38,',
    '  "tempHp": 0,',
    '  "currency": { "cp": 0, "sp": 0, "ep": 0, "gp": 50, "pp": 0 }',
    '}',
  ].join('\n');
}

const MAX_AI_IMPORT_JSON_BYTES = 10 * 1024 * 1024;

function extractJsonText(rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return '';
  }

  // Strip Markdown code fences (e.g. ```json ... ``` or ``` ... ```), without regex backtracking
  let unfenced = trimmed;
  const fenceStart = trimmed.indexOf('```');
  if (fenceStart !== -1) {
    let bodyStart = fenceStart + 3;
    if (trimmed.slice(bodyStart, bodyStart + 4).toLowerCase() === 'json') {
      bodyStart += 4;
    }
    const fenceEnd = trimmed.indexOf('```', bodyStart);
    if (fenceEnd !== -1) {
      unfenced = trimmed.slice(bodyStart, fenceEnd).trim();
    }
  }

  // If still wrapped in prose outside the outermost { ... }, extract the JSON object slice
  if (!unfenced.startsWith('{') && !unfenced.startsWith('[')) {
    const firstBrace = unfenced.indexOf('{');
    const lastBrace = unfenced.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return unfenced.slice(firstBrace, lastBrace + 1).trim();
    }
  }

  // Also handle trailing prose after closing brace when string started with '{'
  if (unfenced.startsWith('{') && !unfenced.endsWith('}')) {
    const lastBrace = unfenced.lastIndexOf('}');
    if (lastBrace > 0) {
      return unfenced.slice(0, lastBrace + 1).trim();
    }
  }

  return unfenced;
}

function formatZodIssue(issue: z.ZodIssue): string {
  const pathStr = issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';

  switch (issue.code) {
    case 'invalid_type': {
      if (issue.message.includes('received undefined')) {
        return `${pathStr}Required field is missing`;
      }
      return `${pathStr}${issue.message}`;
    }
    case 'too_small': {
      if (issue.origin === 'array') {
        return `${pathStr}Array must contain at least ${issue.minimum} item(s)`;
      }
      if (issue.origin === 'string') {
        return `${pathStr}String cannot be empty (min length: ${issue.minimum})`;
      }
      return `${pathStr}Value is too small (minimum: ${issue.minimum})`;
    }
    case 'too_big': {
      return `${pathStr}Value is too large (maximum: ${issue.maximum})`;
    }
    case 'invalid_value': {
      const allowed = issue.values.map((v) => String(v)).join(', ');
      return `${pathStr}Invalid value. Allowed: ${allowed}`;
    }
    default:
      return `${pathStr}${issue.message}`;
  }
}

/**
 * Strips Markdown fences / stray prose, parses JSON, and validates against `ImportPayloadSchema`.
 */
export function parseAiImportJson(rawText: string): ParseImportResult {
  if (rawText.length > MAX_AI_IMPORT_JSON_BYTES) {
    return {
      ok: false,
      errors: ['Character JSON exceeds the 10 MB safety limit.'],
    };
  }

  const jsonCandidate = extractJsonText(rawText);
  if (!jsonCandidate) {
    return {
      ok: false,
      errors: ['Paste the JSON response from your AI. The field cannot be empty.'],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonCandidate);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid JSON format';
    return {
      ok: false,
      errors: [`JSON syntax error: ${message}`],
    };
  }

  const validation = ImportPayloadSchema.safeParse(parsed);
  if (!validation.success) {
    const errors = validation.error.issues.map(formatZodIssue);
    return {
      ok: false,
      errors: errors.length > 0 ? errors : ['JSON does not match ImportPayload schema.'],
    };
  }

  return {
    ok: true,
    payload: validation.data,
  };
}

/**
 * Realistic valid JSON example (Level 5 Fighter 3 / Wizard 2) combining
 * standard demo compendium entities, an ambiguous query, and homebrew items/spells
 * so users can test exact + ambiguous + unmatched->custom flows in one tap.
 */
export const SAMPLE_DICECLOUD_IMPORT_JSON = JSON.stringify(
  {
    name: 'Alarion Starblade',
    edition: '2024',
    species: 'Elf',
    background: 'Sage',
    classes: [
      {
        name: 'Fighter',
        subclass: 'Battle Master',
        level: 3,
        hpPerLevel: [10, 7, 6],
      },
      {
        name: 'Wizard',
        subclass: null,
        level: 2,
        hpPerLevel: [4, 5],
      },
    ],
    baseAbilities: {
      str: 15,
      dex: 14,
      con: 13,
      int: 14,
      wis: 10,
      cha: 8,
    },
    abilityBonuses: ['str:+2', 'int:+1'],
    skills: ['athletics', 'perception', 'arcana', 'history'],
    expertise: ['arcana'],
    feats: ['Tough'],
    spells: [
      {
        name: 'Fire Bolt',
        level: 0,
        school: 'evocation',
        prepared: true,
      },
      {
        name: 'Shield',
        level: 1,
        school: 'abjuration',
        prepared: true,
      },
      {
        name: 'Chrono Nova',
        level: 1,
        school: 'transmutation',
        prepared: true,
        description:
          'A temporal pulse deals 2d8 force damage in a 10-foot radius and slows the target for 1 turn.',
      },
    ],
    inventory: [
      {
        name: 'Longsword',
        quantity: 1,
        equipped: true,
        type: 'weapon',
        weight: 3,
      },
      {
        name: 'Chain Mail',
        quantity: 1,
        equipped: true,
        type: 'armor',
        weight: 55,
      },
      {
        name: 'Healing',
        quantity: 2,
        equipped: false,
        type: 'potion',
        weight: 0.5,
      },
      {
        name: 'Blade of Infinite Starlight',
        quantity: 1,
        equipped: false,
        type: 'weapon',
        weight: 3,
        description: 'Custom astral blade: sheds dim light in a 10-foot radius.',
      },
    ],
    features: [
      {
        name: 'Seal of the Starlit Tower',
        source: 'Campaign',
        description: 'Allows identifying magical portals once per day without an ability check.',
      },
    ],
    modifiers: [
      {
        id: 'mod_starlight_init',
        target: 'initiative',
        operation: 'add',
        value: 1,
        sourceLabel: 'Seal of the Starlit Tower',
      },
    ],
    currentHp: 44,
    tempHp: 0,
    currency: {
      cp: 12,
      sp: 30,
      ep: 0,
      gp: 75,
      pp: 1,
    },
  },
  null,
  2,
);
