import type { CompendiumItem, CompendiumSpell } from '@/db/schemas';

/**
 * Bidirectional SRD <-> Full-5e entity alias resolver.
 *
 * Core SRD 5.1 / 5.2.1 omits named-character prefixes on ~17 spells and ~15
 * magic items (e.g. `hideous-laughter_phb` vs `<name>s-hideous-laughter_phb`).
 * This helper resolves missing IDs cleanly in EITHER direction (SRD -> Full
 * Compendium and Full Compendium -> SRD) without hardcoding third-party names.
 */

const POSSESSIVE_SLUG_PREFIX_RE = /^[a-z]+s-/;
const POSSESSIVE_NAME_PREFIX_RE = /^[a-z]+['’]s\s+/i;

const SRD_SWAP_SPELL_RULES: ReadonlyArray<{
  srdBase: string;
  fullSuffix: string;
  level: number;
  school: CompendiumSpell['school'];
}> = [
  { srdBase: 'arcane-hand', fullSuffix: '-hand', level: 5, school: 'evocation' },
  { srdBase: 'arcane-sword', fullSuffix: '-sword', level: 7, school: 'evocation' },
  { srdBase: 'arcanists-magic-aura', fullSuffix: '-magic-aura', level: 2, school: 'illusion' },
];

function splitEntityId(id: string): { base: string; sourceSuffix: string } {
  const idx = id.lastIndexOf('_');
  if (idx <= 0) return { base: id.toLowerCase(), sourceSuffix: '' };
  return {
    base: id.slice(0, idx).toLowerCase(),
    sourceSuffix: id.slice(idx).toLowerCase(),
  };
}

/**
 * Strips leading possessive name prefix from a display name for fallback matching
 * (e.g. "Wizard's Hideous Laughter" -> "hideous laughter").
 */
export function stripPossessiveDisplayName(name: string): string | null {
  const trimmed = name.trim();
  const stripped = trimmed.replace(POSSESSIVE_NAME_PREFIX_RE, '').trim();
  if (stripped.length >= 4 && stripped.toLowerCase() !== trimmed.toLowerCase()) {
    return stripped;
  }
  return null;
}

/**
 * Resolves a missing spell ID against the active compendium's spell table by
 * matching SRD <-> named-prefix counterparts (preserving edition when possible).
 */
export function resolveAliasedSpellById(
  requestedId: string,
  candidates: readonly CompendiumSpell[],
): CompendiumSpell | undefined {
  const { base: reqBase, sourceSuffix: reqSuffix } = splitEntityId(requestedId);
  const reqStripped = reqBase.replace(POSSESSIVE_SLUG_PREFIX_RE, '');

  const sameEditionFirst = (list: CompendiumSpell[]): CompendiumSpell | undefined => {
    if (list.length === 0) return undefined;
    if (reqSuffix) {
      const exactSuffix = list.find((s) => splitEntityId(s.id).sourceSuffix === reqSuffix);
      if (exactSuffix) return exactSuffix;
    }
    return list[0];
  };

  // 1. Possessive prefix strip/add match (covers 14 of 17 classic SRD renamed spells both ways)
  const prefixMatches: CompendiumSpell[] = [];
  for (const sp of candidates) {
    const { base: spBase } = splitEntityId(sp.id);
    const spStripped = spBase.replace(POSSESSIVE_SLUG_PREFIX_RE, '');
    if (
      (reqBase.length >= 4 && spStripped === reqBase && spBase !== reqBase) ||
      (reqStripped.length >= 4 && reqStripped !== reqBase && spBase === reqStripped)
    ) {
      prefixMatches.push(sp);
    }
  }
  const matchedPrefix = sameEditionFirst(prefixMatches);
  if (matchedPrefix) return matchedPrefix;

  // 2. Structural SRD noun-swap spells (Arcane Hand, Arcane Sword, Arcanist's Magic Aura)
  for (const rule of SRD_SWAP_SPELL_RULES) {
    if (reqBase === rule.srdBase) {
      const swapHits = candidates.filter((sp) => {
        const { base: spBase } = splitEntityId(sp.id);
        return (
          sp.level === rule.level &&
          sp.school === rule.school &&
          POSSESSIVE_SLUG_PREFIX_RE.test(spBase) &&
          spBase.endsWith(rule.fullSuffix)
        );
      });
      const hit = sameEditionFirst(swapHits);
      if (hit) return hit;
    } else if (POSSESSIVE_SLUG_PREFIX_RE.test(reqBase) && reqBase.endsWith(rule.fullSuffix)) {
      const swapHits = candidates.filter((sp) => {
        const { base: spBase } = splitEntityId(sp.id);
        return spBase === rule.srdBase && sp.level === rule.level && sp.school === rule.school;
      });
      const hit = sameEditionFirst(swapHits);
      if (hit) return hit;
    }
  }

  return undefined;
}

/**
 * Resolves a missing magic item ID against the active compendium's item table
 * by matching SRD <-> named-prefix counterparts (e.g. `handy-haversack_dmg` <->
 * `<name>s-handy-haversack_dmg`, `instant-fortress_dmg`, `marvelous-pigments_dmg`).
 */
export function resolveAliasedItemById(
  requestedId: string,
  candidates: readonly CompendiumItem[],
): CompendiumItem | undefined {
  const { base: reqBase, sourceSuffix: reqSuffix } = splitEntityId(requestedId);
  const reqStripped = reqBase.replace(POSSESSIVE_SLUG_PREFIX_RE, '');

  const matches: CompendiumItem[] = [];
  for (const it of candidates) {
    const { base: itBase } = splitEntityId(it.id);
    const itStripped = itBase.replace(POSSESSIVE_SLUG_PREFIX_RE, '');
    if (
      (reqBase.length >= 6 && itStripped === reqBase && itBase !== reqBase) ||
      (reqStripped.length >= 6 && reqStripped !== reqBase && itBase === reqStripped)
    ) {
      matches.push(it);
    }
  }
  if (matches.length === 0) return undefined;
  if (reqSuffix) {
    const exactSuffix = matches.find((it) => splitEntityId(it.id).sourceSuffix === reqSuffix);
    if (exactSuffix) return exactSuffix;
  }
  return matches[0];
}
