import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import {
  ABILITY_KEYS,
  ClassesChunkSchema,
  CompendiumBackgroundSchema,
  CompendiumFeatSchema,
  CompendiumItemSchema,
  CompendiumManifestSchema,
  CompendiumRuleSchema,
  CompendiumSpeciesSchema,
  CompendiumSpellSchema,
  type CompendiumBackground,
  type CompendiumClass,
  type CompendiumFeat,
  type CompendiumItem,
  type CompendiumManifest,
  type CompendiumRule,
  type CompendiumSpecies,
  type CompendiumSpell,
  type CompendiumSubclass,
  type Edition,
} from '@/db/schemas';
import { resolveCopies, type JsonRecord } from '@/etl/copyResolver';
import { createDemoDataset, type CompendiumDataset } from '@/etl/demoDataset';
import {
  isOfficialWotcSource,
  normalizeBackground,
  normalizeClass,
  normalizeFeat,
  normalizeItem,
  normalizeRule,
  normalizeSpecies,
  normalizeSpell,
  normalizeSubclass,
} from '@/etl/normalizer';
import { loadRawCompendium, type RawCompendiumBundle } from '@/etl/rawLoader';

export interface BuildCompendiumOptions {
  rawDir?: string;
  outDir?: string;
  generatedAt?: string;
  filterOfficialOnly?: boolean;
  /**
   * When true, restricts the compiled compendium strictly to Creative Commons
   * CC-BY-4.0 SRD 5.1 / SRD 5.2 records (`srd` / `srd52`) and replaces any
   * renamed Product Identity titles with their official SRD names.
   */
  srdOnly?: boolean;
  /**
   * Optional path to write a single self-contained importable pack JSON file.
   */
  packOutFile?: string;
  /**
   * Whether to fall back to the small built-in demo dataset when `rawDir` is missing.
   * Defaults to true for programmatic/unit-test callers; CLI sets this to false unless `--demo` is passed.
   */
  allowDemoFallback?: boolean;
}

const SRD_2014_SOURCES = new Set(['PHB', 'DMG', 'MM']);
const SRD_2024_SOURCES = new Set(['XPHB', 'XDMG', 'XMM']);
const SRD_CORE_SOURCES = new Set([...SRD_2014_SOURCES, ...SRD_2024_SOURCES]);

// Explicit official SRD 5.1 (2014) and SRD 5.2.1 (2024) allowlists for core character-building entities.
const SRD_ALLOWED_CLASS_IDS = new Set([
  'barbarian_phb', 'barbarian_xphb',
  'bard_phb', 'bard_xphb',
  'cleric_phb', 'cleric_xphb',
  'druid_phb', 'druid_xphb',
  'fighter_phb', 'fighter_xphb',
  'monk_phb', 'monk_xphb',
  'paladin_phb', 'paladin_xphb',
  'ranger_phb', 'ranger_xphb',
  'rogue_phb', 'rogue_xphb',
  'sorcerer_phb', 'sorcerer_xphb',
  'warlock_phb', 'warlock_xphb',
  'wizard_phb', 'wizard_xphb',
]);

const SRD_ALLOWED_SUBCLASS_IDS = new Set([
  'path-of-the-berserker_barbarian_phb', 'path-of-the-berserker_barbarian_xphb',
  'college-of-lore_bard_phb', 'college-of-lore_bard_xphb',
  'life-domain_cleric_phb', 'life-domain_cleric_xphb',
  'circle-of-the-land_druid_phb', 'circle-of-the-land_druid_xphb',
  'champion_fighter_phb', 'champion_fighter_xphb',
  'way-of-the-open-hand_monk_phb', 'warrior-of-the-open-hand_monk_xphb',
  'oath-of-devotion_paladin_phb', 'oath-of-devotion_paladin_xphb',
  'hunter_ranger_phb', 'hunter_ranger_xphb',
  'thief_rogue_phb', 'thief_rogue_xphb',
  'draconic-bloodline_sorcerer_phb', 'draconic-sorcery_sorcerer_xphb',
  'the-fiend_warlock_phb', 'fiend-patron_warlock_xphb',
  'school-of-evocation_wizard_phb', 'evoker_wizard_xphb',
]);

const SRD_ALLOWED_SPECIES_IDS = new Set([
  'dragonborn_phb', 'dragonborn_xphb',
  'hill-dwarf_phb', 'dwarf_xphb',
  'high-elf_phb', 'elf_xphb',
  'rock-gnome_phb', 'gnome_xphb',
  'goliath_xphb',
  'half-elf_phb',
  'half-orc_phb',
  'lightfoot-halfling_phb', 'halfling_xphb',
  'human_phb', 'human_xphb',
  'orc_xphb',
  'tiefling_phb', 'tiefling_xphb',
]);

const SRD_ALLOWED_BACKGROUND_IDS = new Set([
  'acolyte_phb',
  'acolyte_xphb',
  'criminal_xphb',
  'sage_xphb',
  'soldier_xphb',
]);

const SRD_ALLOWED_FEAT_IDS = new Set([
  'grappler_phb',
  'ability-score-improvement_xphb',
  'alert_xphb',
  'archery_xphb',
  'boon-of-combat-prowess_xphb',
  'boon-of-dimensional-travel_xphb',
  'boon-of-fate_xphb',
  'boon-of-irresistible-offense_xphb',
  'boon-of-spell-recall_xphb',
  'boon-of-the-night-spirit_xphb',
  'boon-of-truesight_xphb',
  'defense_xphb',
  'grappler_xphb',
  'great-weapon-fighting_xphb',
  'magic-initiate_xphb',
  'savage-attacker_xphb',
  'skilled_xphb',
  'two-weapon-fighting_xphb',
]);

function isSrdRecord(record: JsonRecord): boolean {
  const source = typeof record.source === 'string' ? record.source.trim().toUpperCase() : '';
  if (SRD_2014_SOURCES.has(source)) {
    return Boolean(record.srd);
  }
  if (SRD_2024_SOURCES.has(source)) {
    return Boolean(record.srd52);
  }
  return false;
}

function applySrdRename(record: JsonRecord): JsonRecord {
  const source = typeof record.source === 'string' ? record.source.trim().toUpperCase() : '';
  const is2024 = SRD_2024_SOURCES.has(source);
  const preferredFlag = is2024 ? record.srd52 : record.srd;
  const fallbackFlag = is2024 ? record.srd : record.srd52;
  const srdName =
    typeof preferredFlag === 'string' && preferredFlag.trim().length > 0
      ? preferredFlag.trim()
      : typeof fallbackFlag === 'string' && fallbackFlag.trim().length > 0
        ? fallbackFlag.trim()
        : null;
  if (!srdName || srdName === record.name) {
    return record;
  }
  return {
    ...record,
    name: srdName,
  };
}

function filterSrdRecords(records: readonly JsonRecord[]): JsonRecord[] {
  return records.filter(isSrdRecord).map(applySrdRename);
}

const SRD_PI_REPLACEMENTS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bMelf's\s+Acid\s+Arrow\b/gi, 'Acid Arrow'],
  [/\bBigby's\s+Hand\b/gi, 'Arcane Hand'],
  [/\bTasha's\s+Hideous\s+Laughter\b/gi, 'Hideous Laughter'],
  [/\bEvard's\s+Black\s+Tentacles\b/gi, 'Black Tentacles'],
  [/\bDrawmij's\s+Instant\s+Summons\b/gi, 'Instant Summons'],
  [/\bLeomund's\s+Secret\s+Chest\b/gi, 'Secret Chest'],
  [/\bLeomund's\s+Tiny\s+Hut\b/gi, 'Tiny Hut'],
  [/\bMordenkainen's\s+Faithful\s+Hound\b/gi, 'Faithful Hound'],
  [/\bMordenkainen's\s+Magnificent\s+Mansion\b/gi, 'Magnificent Mansion'],
  [/\bMordenkainen's\s+Private\s+Sanctum\b/gi, 'Private Sanctum'],
  [/\bMordenkainen's\s+Sword\b/gi, 'Arcane Sword'],
  [/\bNystul's\s+Magic\s+Aura\b/gi, "Arcanist's Magic Aura"],
  [/\bOtiluke's\s+Freezing\s+Sphere\b/gi, 'Freezing Sphere'],
  [/\bOtiluke's\s+Resilient\s+Sphere\b/gi, 'Resilient Sphere'],
  [/\bOtto's\s+Irresistible\s+Dance\b/gi, 'Irresistible Dance'],
  [/\bRary's\s+Telepathic\s+Bond\b/gi, 'Telepathic Bond'],
  [/\bTenser's\s+Floating\s+Disk\b/gi, 'Floating Disk'],
  [/\(the vampire Count Strahd von Zarovich, for instance\)/gi, '(a specific vampire, for instance)'],
  [/\{@deity\s+Arawai\|Eberron\}/gi, 'harvest deities'],
  [/\|Eberron\}/gi, '}'],
  [/\bCarrion\s+Crawler\s+Mucus\b/gi, 'Crawler Mucus'],
  [/\{@creature\s+carrion\s+crawler(?:\|[^}]*)?\}/gi, 'subterranean crawler'],
  [/\{@creature\s+Beholder(?:\|[^}]*)?\}/gi, 'Gaze Aberration'],
  [/\{@creature\s+Githyanki\s+knight(?:\|[^}]*)?\}/gi, 'Astral Knight'],
  [/\{@creature\s+Githzerai\s+zerth(?:\|[^}]*)?\}/gi, 'Astral Monk'],
  [/\bumber\s+hulk\s+blood\b/gi, 'subterranean monster blood'],
  [/Takhisis\s*\(\{@creature\s+Tiamat\|RoT\|Tiamat's\}\s*name\s+on\s+Krynn\)/gi, 'evil dragon deities'],
  [/\{@book\s+Tiamat\|XDMG\|8\|Tiamat\}/gi, 'evil dragon deities'],
  [/\{@creature\s+Tiamat\|RoT\}/gi, 'evil dragon deities'],
  [/\s*If you have a Bastion\s*\(see the \{@book Dungeon Master's Guide\|XDMG\|7\}\), it is destroyed by some calamity beyond your control\./gi, ''],
  [/\s*Almost any non-evil deity can claim influence over this domain, particularly agricultural deities \([^)]+\), sun gods \([^)]+\), gods of healing or endurance \([^)]+\), and gods of home and community \([^)]+\)\./gi, ' Almost any non-evil deity can claim influence over this domain, particularly agricultural deities, sun gods, gods of healing or endurance, and gods of home and community.'],
  [/Deck of Many Things/g, 'Mysterious Deck'],
  [/\bApparatus of Kwalish\b/gi, 'Apparatus of the Crab'],
  [/\bHeward's Handy Haversack\b/gi, 'Handy Haversack'],
  [/\bLolth's Sting\b/gi, "Spider's Sting"],
  [/\{@spell\s+witch bolt(?:\|[^}]*)?\}/gi, '{@spell hellish rebuke}'],
  [/\{@5etools\s+([^|}]+)(?:\|[^}]*)?\}/gi, '$1'],
  [/\{@link\s+([^|}]+)\|[^}]+\}/gi, '$1'],
  [/\s*\{@note\s+[^}]*\}/gi, ''],
  // Strip DMG-only optional Sanity / Dungeon Master's Workshop sentence absent from SRD 5.1 Madness
  [
    /\s*If your game includes the \{@variantrule New Ability Scores: Honor and Sanity\|\|Sanity score\}\s*\(see chapter 9,\s*"Dungeon Master's Workshop"\),\s*a creature makes a Sanity saving throw instead\./gi,
    '',
  ],
  [
    /\s*instead of the spell effects in the \{@book Player's Handbook\|PHB\}\./gi,
    ' instead of the spell effects.',
  ],
  // Strip DMG-only Oathbreaker reference from 2014 Breaking Your Oath if encountered anywhere
  [
    /,\s*or perhaps to take the Oathbreaker paladin option that appears in the Dungeon Master's Guide/gi,
    '',
  ],
  // Replace XPHB Wish flavor ("City of Sigil" / "Lady of Pain") with official SRD 5.2 wording
  [
    /If your wish would undo the multiverse itself,\s*threaten the City of Sigil,\s*or affect the Lady of Pain in any way,\s*you see an image of her in your mind for a moment;\s*she shakes her head,\s*and your wish fails\./gi,
    'If your wish would undo the multiverse itself, the spell fails.',
  ],
  // Replace non-SRD Slaad references in Iron Flask tables
  [/\{@creature\s+Red Slaad(?:\|[^}]*)?\}/gi, 'Planar Outsider'],
  [/\bSlaad\s*\(any\)/gi, 'Planar Outsider (any)'],
];

function isNonSrdEntryNode(node: unknown): boolean {
  if (typeof node === 'string') {
    if (
      /Dragonlance|Towers of High Sorcery|world of Krynn|Tasha's Cauldron|Each orb contains the essence of an evil dragon/i.test(
        node,
      )
    ) {
      return true;
    }
    return false;
  }
  if (typeof node === 'object' && node !== null && !Array.isArray(node)) {
    const obj = node as Record<string, unknown>;
    // Strip non-SRD flavor/DM-advice sidebars absent from SRD 5.1 / 5.2:
    // - "A Question of Enmity" (DMG/XDMG Mysterious Deck)
    // - "A Bard's Repertoire" (XPHB flavor sidebar absent from SRD 5.2 / 5.2.1)
    if (
      (obj.type === 'inset' || obj.type === 'entries') &&
      (obj.name === 'A Question of Enmity' || obj.name === "A Bard's Repertoire")
    ) {
      return true;
    }
    // Strip 2014 PHB "Breaking Your Oath" inset containing DMG-only Oathbreaker reference
    if (
      obj.type === 'inset' &&
      obj.name === 'Breaking Your Oath' &&
      JSON.stringify(obj).includes('Oathbreaker')
    ) {
      return true;
    }
    // Strip any feature/feat references from non-SRD books or third-party homebrew (e.g. |TCE, |WoW)
    const hasNonSrdRefSource = (refVal: unknown): boolean => {
      if (typeof refVal !== 'string') return false;
      const parts = refVal.split('|');
      if (parts.length < 2) return false;
      // classFeature: Name|Class|ClassSrc|Level|FeatureSrc
      // subclassFeature: Name|Class|ClassSrc|Sub|SubSrc|Level|FeatureSrc
      // optionalfeature / feat: Name|Source
      for (const idx of [1, 2, 4, 6]) {
        const seg = parts[idx]?.trim().toUpperCase();
        if (!seg) continue;
        // Skip level numbers or class/subclass names for multi-part refs
        if (/^\d+$/.test(seg)) continue;
        if (parts.length <= 2) {
          return !SRD_CORE_SOURCES.has(seg);
        }
        if (idx === 2 || idx === 4 || idx === 6) {
          if (!SRD_CORE_SOURCES.has(seg)) return true;
        }
      }
      return false;
    };
    if (
      hasNonSrdRefSource(obj.classFeature) ||
      hasNonSrdRefSource(obj.optionalfeature) ||
      hasNonSrdRefSource(obj.subclassFeature) ||
      hasNonSrdRefSource(obj.feat)
    ) {
      return true;
    }
    if (obj.type === 'options' && Array.isArray(obj.entries)) {
      const remaining = obj.entries.filter((child) => !isNonSrdEntryNode(child));
      if (remaining.length === 0) return true;
    }
  }
  return false;
}

function sanitizeSrdString(input: string): string {
  let out = input;
  for (const [pattern, replacement] of SRD_PI_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

function sanitizeSrdDeep<T>(value: T): T {
  if (typeof value === 'string') {
    return sanitizeSrdString(value) as T;
  }
  if (Array.isArray(value)) {
    return value
      .filter((item) => !isNonSrdEntryNode(item))
      .map((item) => sanitizeSrdDeep(item)) as T;
  }
  if (typeof value === 'object' && value !== null) {
    const obj = value as Record<string, unknown>;
    const next: Record<string, unknown> = {};
    const isTopLevelEntity =
      typeof obj.id === 'string' &&
      typeof obj.name === 'string' &&
      typeof obj.source === 'string' &&
      (obj.edition === '2014' || obj.edition === '2024');
    const originalSource = typeof obj.source === 'string' ? obj.source : '';
    for (const [k, v] of Object.entries(obj)) {
      if (k === 'id' || k === 'classId' || k === 'originFeatId' || k === 'originId' || k === 'srdVersion') {
        next[k] = v;
      } else if (k === 'source' && typeof v === 'string') {
        const edition = obj.edition === '2024' ? '2024' : '2014';
        next[k] = edition === '2024' ? 'SRD 5.2.1' : 'SRD 5.1';
      } else {
        next[k] = sanitizeSrdDeep(v);
      }
    }
    if (isTopLevelEntity) {
      const edition = obj.edition === '2024' ? '2024' : '2014';
      next.srdVersion = edition === '2024' ? '5.2.1' : '5.1';
      if (typeof next.originId !== 'string') {
        next.originId = `${originalSource}:${String(obj.id)}`;
      }
    }
    // In SRD 5.2 (p. 218), Dragon Orb uses "Dragon Orb" throughout rather than "Orb of Dragonkind"
    if (next.id === 'dragon-orb_xdmg' && Array.isArray(next.entries)) {
      const replaceOrbName = (node: unknown): unknown => {
        if (typeof node === 'string') {
          return node
            .replace(/\bAn Orb of Dragonkind\b/g, 'A Dragon Orb')
            .replace(/\bOrb of Dragonkind\b/g, 'Dragon Orb');
        }
        if (Array.isArray(node)) return node.map(replaceOrbName);
        if (typeof node === 'object' && node !== null) {
          return Object.fromEntries(
            Object.entries(node as Record<string, unknown>).map(([ek, ev]) => [
              ek,
              replaceOrbName(ev),
            ]),
          );
        }
        return node;
      };
      next.entries = replaceOrbName(next.entries);
    }
    return next as T;
  }
  return value;
}

function isSrdFeatureRecord(record: JsonRecord): boolean {
  const source =
    typeof record.source === 'string' ? record.source.trim().toUpperCase() : '';
  if (!SRD_CORE_SOURCES.has(source)) {
    return false;
  }
  if (record.isClassFeatureVariant === true) {
    return false;
  }
  return true;
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sortById<T extends { id: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

function dedupeById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Map<string, T>();
  for (const item of items) {
    if (!seen.has(item.id)) {
      seen.set(item.id, item);
    }
  }
  return Array.from(seen.values());
}

function isStubOrTemplateRecord(record: JsonRecord): boolean {
  if (typeof record.name !== 'string' || record.name.trim().length === 0) {
    return true;
  }
  if (typeof record.source !== 'string' || record.source.trim().length === 0) {
    return true;
  }
  if (record.name.startsWith('_') || record.isNpc === true) {
    return true;
  }
  if (typeof record.type === 'string' && record.type.split('|')[0]?.toUpperCase() === 'GV') {
    return true;
  }
  return false;
}

function filterRawRecords(
  records: readonly JsonRecord[],
  filterOfficialOnly: boolean,
): JsonRecord[] {
  return records.filter((record) => {
    if (isStubOrTemplateRecord(record)) {
      return false;
    }
    if (filterOfficialOnly) {
      const source = typeof record.source === 'string' ? record.source : '';
      return isOfficialWotcSource(source);
    }
    return true;
  });
}

function mergeAbilityArrays(
  parentAbility: unknown,
  subAbility: unknown,
): unknown {
  if (!Array.isArray(subAbility) || subAbility.length === 0) {
    return parentAbility;
  }
  if (!Array.isArray(parentAbility) || parentAbility.length === 0) {
    return subAbility;
  }
  const firstParent = isRecord(parentAbility[0]) ? parentAbility[0] : {};
  const firstSub = isRecord(subAbility[0]) ? subAbility[0] : {};
  const combined: JsonRecord = {};

  for (const key of ABILITY_KEYS) {
    const pVal = typeof firstParent[key] === 'number' ? firstParent[key] : 0;
    const sVal = typeof firstSub[key] === 'number' ? firstSub[key] : 0;
    if (pVal !== 0 || sVal !== 0) {
      combined[key] = pVal + sVal;
    }
  }

  if (firstSub.choose !== undefined) {
    combined.choose = firstSub.choose;
  } else if (firstParent.choose !== undefined) {
    combined.choose = firstParent.choose;
  }

  return [combined];
}

function mergeSubracesWithSpecies(
  speciesRecords: readonly JsonRecord[],
  subraceRecords: readonly JsonRecord[],
  omitIncompleteBaseParents = true,
): JsonRecord[] {
  const byKey = new Map<string, JsonRecord>();
  const byName = new Map<string, JsonRecord>();
  const parentsWithSameSourceNamedSubraces = new Set<string>();
  const parentsWithUnnamedDefault = new Set<string>();

  for (const sp of speciesRecords) {
    if (typeof sp.name !== 'string' || typeof sp.source !== 'string') {
      continue;
    }
    const nameLower = sp.name.trim().toLowerCase();
    const sourceLower = sp.source.trim().toLowerCase();
    byKey.set(`${nameLower}|${sourceLower}`, sp);
    if (!byName.has(nameLower)) {
      byName.set(nameLower, sp);
    }
  }

  const mergedList: JsonRecord[] = speciesRecords.map((sp) => ({ ...sp }));
  const mergedIndexByKey = new Map<string, number>();
  for (let i = 0; i < mergedList.length; i += 1) {
    const sp = mergedList[i]!;
    if (typeof sp.name === 'string' && typeof sp.source === 'string') {
      mergedIndexByKey.set(
        `${sp.name.trim().toLowerCase()}|${sp.source.trim().toLowerCase()}`,
        i,
      );
    }
  }

  for (const sub of subraceRecords) {
    if (typeof sub.raceName !== 'string' || sub.raceName.trim().length === 0) {
      continue;
    }

    const raceName = sub.raceName.trim();
    const raceSource =
      typeof sub.raceSource === 'string' && sub.raceSource.trim().length > 0
        ? sub.raceSource.trim()
        : typeof sub.source === 'string'
          ? sub.source.trim()
          : 'PHB';

    const parent =
      byKey.get(`${raceName.toLowerCase()}|${raceSource.toLowerCase()}`) ??
      byName.get(raceName.toLowerCase());

    // Unnamed default subrace in 5e.tools (e.g. standard 2014 Human +1 to all abilities):
    // merge its ability/entries directly into the parent base species.
    if (typeof sub.name !== 'string' || sub.name.trim().length === 0) {
      parentsWithUnnamedDefault.add(`${raceName.toLowerCase()}|${raceSource.toLowerCase()}`);
      const parentIdx = mergedIndexByKey.get(
        `${raceName.toLowerCase()}|${raceSource.toLowerCase()}`,
      );
      if (parentIdx !== undefined) {
        const base = mergedList[parentIdx]!;
        const overwrite = isRecord(sub.overwrite) ? sub.overwrite : {};
        const nextAbility =
          overwrite.ability === true
            ? sub.ability
            : mergeAbilityArrays(base.ability, sub.ability);
        const baseEntries = Array.isArray(base.entries) ? base.entries : [];
        const subEntries = Array.isArray(sub.entries) ? sub.entries : [];
        const nextEntries =
          overwrite.entries === true ? subEntries : [...baseEntries, ...subEntries];
        mergedList[parentIdx] = {
          ...base,
          ...(nextAbility !== undefined ? { ability: nextAbility } : {}),
          ...(sub.speed !== undefined ? { speed: sub.speed } : {}),
          ...(sub.darkvision !== undefined ? { darkvision: sub.darkvision } : {}),
          entries: nextEntries,
        };
      }
      continue;
    }

    const subName = sub.name.trim();
    const source =
      typeof sub.source === 'string' && sub.source.trim().length > 0
        ? sub.source.trim()
        : raceSource;
    if (source.toLowerCase() === raceSource.toLowerCase()) {
      parentsWithSameSourceNamedSubraces.add(
        `${raceName.toLowerCase()}|${raceSource.toLowerCase()}`,
      );
    }

    const fullName = subName.toLowerCase().includes(raceName.toLowerCase())
      ? subName
      : `${subName} ${raceName}`;

    const overwrite = isRecord(sub.overwrite) ? sub.overwrite : {};

    const size =
      overwrite.size === true || sub.size !== undefined ? sub.size : parent?.size;
    const speed =
      overwrite.speed === true || sub.speed !== undefined ? sub.speed : parent?.speed;
    const darkvision =
      overwrite.darkvision === true || sub.darkvision !== undefined
        ? sub.darkvision
        : parent?.darkvision;

    const ability =
      overwrite.ability === true
        ? sub.ability
        : mergeAbilityArrays(parent?.ability, sub.ability);

    const parentLangs = Array.isArray(parent?.languageProficiencies)
      ? parent.languageProficiencies
      : [];
    const subLangs = Array.isArray(sub.languageProficiencies)
      ? sub.languageProficiencies
      : [];
    const languageProficiencies =
      overwrite.languageProficiencies === true
        ? subLangs
        : [...parentLangs, ...subLangs];

    const parentSkills = Array.isArray(parent?.skillProficiencies)
      ? parent.skillProficiencies
      : [];
    const subSkills = Array.isArray(sub.skillProficiencies)
      ? sub.skillProficiencies
      : [];
    const skillProficiencies =
      overwrite.skillProficiencies === true
        ? subSkills
        : [...parentSkills, ...subSkills];

    const parentWeapons = Array.isArray(parent?.weaponProficiencies)
      ? parent.weaponProficiencies
      : [];
    const subWeapons = Array.isArray(sub.weaponProficiencies)
      ? sub.weaponProficiencies
      : [];
    const weaponProficiencies =
      overwrite.weaponProficiencies === true
        ? subWeapons
        : [...parentWeapons, ...subWeapons];

    const parentArmor = Array.isArray(parent?.armorProficiencies)
      ? parent.armorProficiencies
      : [];
    const subArmor = Array.isArray(sub.armorProficiencies)
      ? sub.armorProficiencies
      : [];
    const armorProficiencies =
      overwrite.armorProficiencies === true
        ? subArmor
        : [...parentArmor, ...subArmor];

    const parentEntries = Array.isArray(parent?.entries) ? parent.entries : [];
    const subEntries = Array.isArray(sub.entries) ? sub.entries : [];
    const entries =
      overwrite.entries === true
        ? subEntries
        : [...parentEntries, ...subEntries];

    mergedList.push({
      ...parent,
      ...sub,
      name: fullName,
      source,
      size,
      speed,
      darkvision,
      ability,
      languageProficiencies:
        languageProficiencies.length > 0 ? languageProficiencies : undefined,
      skillProficiencies:
        skillProficiencies.length > 0 ? skillProficiencies : undefined,
      weaponProficiencies:
        weaponProficiencies.length > 0 ? weaponProficiencies : undefined,
      armorProficiencies:
        armorProficiencies.length > 0 ? armorProficiencies : undefined,
      entries,
    });
  }

  if (!omitIncompleteBaseParents || parentsWithSameSourceNamedSubraces.size === 0) {
    return mergedList;
  }

  return mergedList.filter((sp) => {
    // Keep merged subraces (they have raceName set); drop incomplete base parent shells
    // that require choosing one of their same-source named subraces (no unnamed default).
    if (typeof sp.raceName === 'string' && sp.raceName.trim().length > 0) {
      return true;
    }
    const nameLower = typeof sp.name === 'string' ? sp.name.trim().toLowerCase() : '';
    const srcLower = typeof sp.source === 'string' ? sp.source.trim().toLowerCase() : '';
    const key = `${nameLower}|${srcLower}`;
    if (parentsWithSameSourceNamedSubraces.has(key) && !parentsWithUnnamedDefault.has(key)) {
      return false;
    }
    return true;
  });
}

function normalizeSafely<T>(
  records: readonly JsonRecord[],
  label: string,
  normalizeFn: (record: JsonRecord) => T,
): T[] {
  const out: T[] = [];
  let skippedCount = 0;
  for (const record of records) {
    if (isStubOrTemplateRecord(record)) {
      skippedCount += 1;
      continue;
    }
    try {
      out.push(normalizeFn(record));
    } catch {
      skippedCount += 1;
    }
  }
  if (skippedCount > 0) {
    console.warn(`[ETL] Skipped ${skippedCount} malformed/stub ${label} record(s)`);
  }
  return out;
}

function buildDatasetFromRaw(
  raw: RawCompendiumBundle,
  filterOfficialOnly: boolean,
  srdOnly: boolean,
): CompendiumDataset {
  const maybeSrd = (records: readonly JsonRecord[]): JsonRecord[] =>
    srdOnly ? filterSrdRecords(records) : [...records];

  const resolvedSpells = maybeSrd(
    resolveCopies(filterRawRecords(raw.spells, filterOfficialOnly), {
      allowMissingTarget: true,
    }),
  );
  const resolvedClasses = maybeSrd(
    resolveCopies(filterRawRecords(raw.classes, filterOfficialOnly), {
      allowMissingTarget: true,
    }),
  );
  const resolvedSubclasses = maybeSrd(
    resolveCopies(filterRawRecords(raw.subclasses, filterOfficialOnly), {
      allowMissingTarget: true,
    }),
  );
  const resolvedBaseSpeciesAll = resolveCopies(
    filterRawRecords(raw.species, filterOfficialOnly),
    { allowMissingTarget: true },
  );
  const resolvedBaseSpecies = maybeSrd(resolvedBaseSpeciesAll);
  const srdSpeciesKeySet = new Set(
    resolvedBaseSpecies
      .filter((sp) => typeof sp.name === 'string' && typeof sp.source === 'string')
      .map(
        (sp) =>
          `${(sp.name as string).trim().toLowerCase()}|${(sp.source as string).trim().toLowerCase()}`,
      ),
  );
  const resolvedSubracesAll = resolveCopies(
    raw.subraces.filter((sub) => {
      if (typeof sub.raceName !== 'string' || sub.raceName.trim().length === 0) {
        return false;
      }
      if (filterOfficialOnly) {
        const source = typeof sub.source === 'string' ? sub.source : '';
        return isOfficialWotcSource(source);
      }
      return true;
    }),
    { allowMissingTarget: true },
  );
  const resolvedSubraces = srdOnly
    ? resolvedSubracesAll
        .filter((sub) => {
          if (isSrdRecord(sub)) return true;
          if (typeof sub.name !== 'string' || sub.name.trim().length === 0) {
            const rName = typeof sub.raceName === 'string' ? sub.raceName.trim().toLowerCase() : '';
            const rSrc =
              typeof sub.raceSource === 'string'
                ? sub.raceSource.trim().toLowerCase()
                : typeof sub.source === 'string'
                  ? sub.source.trim().toLowerCase()
                  : 'phb';
            return srdSpeciesKeySet.has(`${rName}|${rSrc}`);
          }
          return false;
        })
        .map(applySrdRename)
    : resolvedSubracesAll;
  const resolvedSpecies = mergeSubracesWithSpecies(
    resolvedBaseSpecies,
    resolvedSubraces,
    true,
  );
  const resolvedBackgrounds = maybeSrd(
    resolveCopies(filterRawRecords(raw.backgrounds, filterOfficialOnly), {
      allowMissingTarget: true,
    }),
  );
  const resolvedFeats = maybeSrd(
    resolveCopies(filterRawRecords(raw.feats, filterOfficialOnly), {
      allowMissingTarget: true,
    }),
  );
  const resolvedItems = maybeSrd(
    resolveCopies(filterRawRecords(raw.items, filterOfficialOnly), {
      allowMissingTarget: true,
    }),
  );
  const resolvedRules = maybeSrd(
    resolveCopies(filterRawRecords(raw.rules, filterOfficialOnly), {
      allowMissingTarget: true,
    }),
  );

  const feats = dedupeById(
    normalizeSafely(resolvedFeats, 'feat', (item) => normalizeFeat(item)),
  );
  const featLookup = new Map<string, string>();
  for (const feat of feats) {
    featLookup.set(`${feat.name.toLowerCase()}|${feat.edition}`, feat.id);
  }
  const featIdResolver = (featName: string, edition: Edition): string | undefined =>
    featLookup.get(`${featName.toLowerCase()}|${edition}`);

  const SRD_SPELL_CLASSES = new Set([
    'Bard',
    'Cleric',
    'Druid',
    'Paladin',
    'Ranger',
    'Sorcerer',
    'Warlock',
    'Wizard',
  ]);

  const spells = dedupeById(
    normalizeSafely(resolvedSpells, 'spell', (item) =>
      normalizeSpell(item, undefined, !srdOnly),
    ),
  ).map((sp) => {
    if (!srdOnly) return sp;
    let next: CompendiumSpell = {
      ...sp,
      classes: sp.classes.filter((clsName) => SRD_SPELL_CLASSES.has(clsName)),
    };
    // Verified SRD 5.2.1 corrections over upstream 5e.tools discrepancies:
    // - Power Word Heal (SRD 5.2.1 p. 154): Components are Verbal (V) only, not V, S.
    if (next.id === 'power-word-heal_xphb') {
      next = {
        ...next,
        components: {
          ...next.components,
          verbal: true,
          somatic: false,
        },
      };
    }
    // - Flaming Sphere (SRD 5.2.1 p. 132 spell description header): Conjuration.
    if (next.id === 'flaming-sphere_xphb') {
      next = {
        ...next,
        school: 'conjuration',
      };
    }
    return next;
  });
  const allowedClassFeatures = srdOnly
    ? raw.classFeatures.filter(isSrdFeatureRecord)
    : raw.classFeatures;
  const allowedSubclassFeatures = srdOnly
    ? raw.subclassFeatures.filter(isSrdFeatureRecord)
    : raw.subclassFeatures;

  const enforceAllowlist = <T extends { id: string }>(
    items: T[],
    allowlist: ReadonlySet<string>,
    label: string,
  ): T[] => {
    if (!srdOnly) return items;
    const unknown = items.filter((item) => !allowlist.has(item.id));
    if (unknown.length > 0) {
      throw new Error(
        `[ETL SRD Allowlist] Rejected ${unknown.length} unverified ${label} record(s): ${unknown.map((u) => u.id).join(', ')}`,
      );
    }
    return items;
  };

  const resolvedAllOfficialFeats = resolveCopies(
    filterRawRecords(raw.feats, filterOfficialOnly),
    { allowMissingTarget: true },
  );
  const rawFeatsByKey = new Map<string, JsonRecord>();
  for (const feat of resolvedAllOfficialFeats) {
    const fName = typeof feat.name === 'string' ? feat.name.trim().toLowerCase() : '';
    const fSrc = typeof feat.source === 'string' ? feat.source.trim().toLowerCase() : '';
    if (!fName || !fSrc) continue;
    // Allow SRD feats plus SRD 5.2.1 inline class Fighting Style options (Blessed Warrior, Druidic Warrior)
    const isInlineClassOption =
      fSrc === 'xphb' && (fName === 'blessed warrior' || fName === 'druidic warrior');
    if (srdOnly && !isSrdRecord(feat) && !isInlineClassOption) continue;
    rawFeatsByKey.set(`${fName}|${fSrc}`, feat);
  }

  const rawOptionalFeaturesByKey = !srdOnly
    ? (() => {
        const resolvedOptional = resolveCopies(
          filterRawRecords(raw.optionalFeatures ?? [], filterOfficialOnly),
          { allowMissingTarget: true },
        );
        const map = new Map<string, JsonRecord>();
        for (const opt of resolvedOptional) {
          const oName = typeof opt.name === 'string' ? opt.name.trim().toLowerCase() : '';
          const oSrc = typeof opt.source === 'string' ? opt.source.trim().toLowerCase() : '';
          if (!oName || !oSrc) continue;
          map.set(`${oName}|${oSrc}`, opt);
          const ed = oSrc.startsWith('x') || oSrc === 'efa' || oSrc === 'frhof' ? '2024' : '2014';
          if (!map.has(`${oName}|${ed}`)) {
            map.set(`${oName}|${ed}`, opt);
          }
          if (!map.has(`${oName}|*`)) {
            map.set(`${oName}|*`, opt);
          }
        }
        return map;
      })()
    : undefined;

  const classes = enforceAllowlist(
    dedupeById(
      normalizeSafely(resolvedClasses, 'class', (item) =>
        normalizeClass(item, allowedClassFeatures, {
          rawFeatsByKey,
          rawOptionalFeaturesByKey,
          srdOnly,
          filterOfficialOnly,
        }),
      ),
    ),
    SRD_ALLOWED_CLASS_IDS,
    'class',
  );
  const subclasses = enforceAllowlist(
    dedupeById(
      normalizeSafely(resolvedSubclasses, 'subclass', (item) =>
        normalizeSubclass(item, allowedSubclassFeatures, {
          rawFeatsByKey,
          rawOptionalFeaturesByKey,
          srdOnly,
          filterOfficialOnly,
        }),
      ),
    ),
    SRD_ALLOWED_SUBCLASS_IDS,
    'subclass',
  );
  const species = enforceAllowlist(
    dedupeById(
      normalizeSafely(resolvedSpecies, 'species', (item) => normalizeSpecies(item)),
    ),
    SRD_ALLOWED_SPECIES_IDS,
    'species',
  );
  const backgrounds = enforceAllowlist(
    dedupeById(
      normalizeSafely(resolvedBackgrounds, 'background', (item) =>
        normalizeBackground(item, featIdResolver),
      ),
    ),
    SRD_ALLOWED_BACKGROUND_IDS,
    'background',
  );
  const filteredFeats = enforceAllowlist(feats, SRD_ALLOWED_FEAT_IDS, 'feat');
  const items = dedupeById(
    normalizeSafely(resolvedItems, 'item', (item) => normalizeItem(item)),
  );
  const rules = dedupeById(
    normalizeSafely(resolvedRules, 'rule', (item) => normalizeRule(item)),
  );

  const finalDataset: CompendiumDataset = {
    isDemoDataset: false,
    spells,
    classes,
    subclasses,
    species,
    backgrounds,
    feats: filteredFeats,
    items,
    rules,
  };

  return srdOnly ? sanitizeSrdDeep(finalDataset) : finalDataset;
}

/**
 * Runs the build-time ETL pipeline: loads raw 5e.tools JSON or falls back to the demo dataset,
 * validates every chunk with Zod, computes a deterministic SHA-256 contentHash, and writes all
 * 8 JSON files (`spells.json`, `classes.json`, `species.json`, `backgrounds.json`, `feats.json`,
 * `items.json`, `rules.json`, `manifest.json`) to `outDir`.
 */
export async function buildCompendium(
  options: BuildCompendiumOptions = {},
): Promise<CompendiumManifest> {
  const rawDir =
    options.rawDir ?? path.resolve(process.cwd(), 'data', '5etools-raw');
  const publicCompendiumDir = path.resolve(process.cwd(), 'public', 'compendium');
  const outDir = options.outDir ? path.resolve(options.outDir) : publicCompendiumDir;
  const filterOfficialOnly = options.filterOfficialOnly ?? false;
  const isTargetingPublicDir =
    outDir.toLowerCase() === publicCompendiumDir.toLowerCase() ||
    outDir.toLowerCase().startsWith(`${publicCompendiumDir.toLowerCase()}${path.sep}`);
  if (isTargetingPublicDir && options.srdOnly !== true) {
    throw new Error(
      `Refusing to write non-SRD compendium into public directory "${outDir}". Pass { srdOnly: true } explicitly for public builds.`,
    );
  }
  const srdOnly = options.srdOnly ?? false;

  const allowDemoFallback = options.allowDemoFallback ?? true;
  const rawBundle = await loadRawCompendium(rawDir);
  if (!rawBundle && !allowDemoFallback) {
    throw new Error(
      `Raw compendium directory not found or empty at "${rawDir}". Aborting to protect existing "${outDir}". Pass --demo if you explicitly want to generate the fallback demo dataset.`,
    );
  }
  const rawDataset = rawBundle
    ? buildDatasetFromRaw(rawBundle, filterOfficialOnly, srdOnly)
    : createDemoDataset();

  const spells: CompendiumSpell[] = z
    .array(CompendiumSpellSchema)
    .parse(sortById(rawDataset.spells));
  const classesChunk = ClassesChunkSchema.parse({
    classes: sortById<CompendiumClass>(rawDataset.classes),
    subclasses: sortById<CompendiumSubclass>(rawDataset.subclasses),
  });
  const species: CompendiumSpecies[] = z
    .array(CompendiumSpeciesSchema)
    .parse(sortById(rawDataset.species));
  const backgrounds: CompendiumBackground[] = z
    .array(CompendiumBackgroundSchema)
    .parse(sortById(rawDataset.backgrounds));
  const feats: CompendiumFeat[] = z
    .array(CompendiumFeatSchema)
    .parse(sortById(rawDataset.feats));
  const items: CompendiumItem[] = z
    .array(CompendiumItemSchema)
    .parse(sortById(rawDataset.items));
  const rules: CompendiumRule[] = z
    .array(CompendiumRuleSchema)
    .parse(sortById(rawDataset.rules));

  const chunkEntries: Array<[string, string]> = [
    ['spells.json', JSON.stringify(spells)],
    ['classes.json', JSON.stringify(classesChunk)],
    ['species.json', JSON.stringify(species)],
    ['backgrounds.json', JSON.stringify(backgrounds)],
    ['feats.json', JSON.stringify(feats)],
    ['items.json', JSON.stringify(items)],
    ['rules.json', JSON.stringify(rules)],
  ];

  const hash = createHash('sha256');
  for (const [filename, serialized] of chunkEntries) {
    hash.update(filename);
    hash.update('\n');
    hash.update(serialized);
    hash.update('\n');
  }
  const contentHash = hash.digest('hex');

  const manifest: CompendiumManifest = CompendiumManifestSchema.parse({
    schemaVersion: 1,
    contentHash,
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    isDemoDataset: rawDataset.isDemoDataset,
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
    files: chunkEntries.map(([filename]) => filename),
    ...(srdOnly
      ? {
          license: {
            publisher: 'Wizards of the Coast LLC',
            licenseBasis: 'cc-by-4.0' as const,
            licenseName: 'CC BY 4.0',
            licenseUrl: 'https://creativecommons.org/licenses/by/4.0/legalcode',
            attribution:
              'This work includes material taken from the System Reference Document 5.1 ("SRD 5.1") and System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, licensed under CC BY 4.0.',
            modifications:
              'Normalized into RollPageGear JSON shards with reformatted tags and non-SRD material excluded.',
          },
        }
      : {}),
  });

  if (options.packOutFile) {
    const packPayload = {
      format: '5e-compendium-pack' as const,
      schemaVersion: 1 as const,
      label: srdOnly ? 'Core SRD 5.1 / 5.2 (CC-BY-4.0)' : 'Full 5e Compendium Pack (2014 + 2024)',
      manifest,
      spells,
      classes: classesChunk.classes,
      subclasses: classesChunk.subclasses,
      species,
      backgrounds,
      feats,
      items,
      rules,
    };
    await mkdir(path.dirname(options.packOutFile), { recursive: true });
    await writeFile(options.packOutFile, JSON.stringify(packPayload), 'utf8');
  }

  await mkdir(outDir, { recursive: true });

  await Promise.all([
    ...chunkEntries.map(([filename, serialized]) =>
      writeFile(path.join(outDir, filename), serialized, 'utf8'),
    ),
    writeFile(
      path.join(outDir, 'manifest.json'),
      `${JSON.stringify(manifest, null, 2)}\n`,
      'utf8',
    ),
  ]);

  return manifest;
}
