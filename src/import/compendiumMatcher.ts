import MiniSearch from 'minisearch';
import { compendiumDb, type CompendiumDB } from '@/db/compendiumDb';
import {
  ABILITY_KEYS,
  CharacterRecordSchema,
  type CharacterClassChoice,
  type CharacterRecord,
  type CompendiumBackground,
  type CompendiumClass,
  type CompendiumEntityType,
  type CompendiumFeat,
  type CompendiumItem,
  type CompendiumRule,
  type CompendiumSpecies,
  type CompendiumSpell,
  type CompendiumSubclass,
  type CustomFeature,
  type CustomItem,
  type CustomSpell,
  type Edition,
  type InventoryEntry,
  type SearchResultItem,
  type StatModifier,
} from '@/db/schemas';
import { CompendiumSearchIndex } from '@/db/searchIndex';
import { stripPossessiveDisplayName } from '@/engine/compendiumAliases';
import { loadCompendiumContext } from '@/engine/compendiumContext';
import { computeCharacterSheet } from '@/engine/modifierPipeline';
import { OFFICIAL_WOTC_SOURCES } from '@/etl/normalizer';
import type { ImportPayload } from '@/import/aiPromptTemplate';

export type MatchStatus = 'exact' | 'ambiguous' | 'unmatched';

export interface MatchCandidate {
  id: string;
  name: string;
  source: string;
  edition: Edition;
  subtitle: string;
  score: number;
}

export interface MatchItem {
  key: string;
  entityType: CompendiumEntityType;
  queryName: string;
  status: MatchStatus;
  selectedId: string | null;
  candidates: MatchCandidate[];
}

export interface ImportMatchReport {
  items: MatchItem[];
  counts: { exact: number; ambiguous: number; unmatched: number };
}

interface EntitySummary {
  id: string;
  entityType: CompendiumEntityType;
  name: string;
  source: string;
  edition: Edition;
  subtitle: string;
  className?: string;
}

const STOP_WORDS = new Set([
  'of',
  'the',
  'and',
  'or',
  'in',
  'on',
  'to',
  'a',
  'an',
  'for',
  'with',
  'from',
  'by',
]);

const ABILITY_KEY_SET = new Set<string>(ABILITY_KEYS);

function generateId(prefix: string): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return globalThis.crypto.randomUUID();
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function capitalize(value: string): string {
  if (!value) return value;
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function normalizeName(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9а-яё+\s-]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function compactName(value: string): string {
  return normalizeName(value).replace(/[\s-]+/g, '');
}

function tokenizeMeaningful(normalized: string): string[] {
  const allTokens = normalized.split(/\s+/).filter((t) => t.length > 0);
  const meaningful = allTokens.filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  return meaningful.length > 0 ? meaningful : allTokens;
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev: number[] = Array.from({ length: n + 1 }, (_, i) => i);
  let curr: number[] = new Array<number>(n + 1).fill(0);

  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    const aChar = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j += 1) {
      const cost = aChar === b.charCodeAt(j - 1) ? 0 : 1;
      const del = (prev[j] ?? 0) + 1;
      const ins = (curr[j - 1] ?? 0) + 1;
      const sub = (prev[j - 1] ?? 0) + cost;
      curr[j] = Math.min(del, ins, sub);
    }
    const swap = prev;
    prev = curr;
    curr = swap;
  }

  return prev[n] ?? 0;
}

function tokensMatch(queryToken: string, candidateToken: string): boolean {
  if (queryToken === candidateToken) {
    return true;
  }
  if (queryToken.length >= 4 && candidateToken.startsWith(queryToken)) {
    return true;
  }
  if (candidateToken.length >= 4 && queryToken.startsWith(candidateToken)) {
    return true;
  }
  if (queryToken.length >= 4 && candidateToken.includes(queryToken)) {
    return true;
  }
  if (candidateToken.length >= 4 && queryToken.includes(candidateToken)) {
    return true;
  }
  if (queryToken.length >= 4 && candidateToken.length >= 4) {
    const dist = levenshtein(queryToken, candidateToken);
    const maxLen = Math.max(queryToken.length, candidateToken.length);
    if (dist <= 2 && 1 - dist / maxLen >= 0.6) {
      return true;
    }
  }
  return false;
}

function isOfficialWotcSource(source: string): boolean {
  return OFFICIAL_WOTC_SOURCES.has(source.trim().toUpperCase());
}

function normalizedEditSimilarity(a: string, b: string): number {
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  return 1 - levenshtein(a, b) / maxLen;
}

function hasMeaningfulLexicalOverlap(qWords: string[], cWords: string[]): boolean {
  for (const cw of cWords) {
    if (cw.length < 3) continue;
    for (const qw of qWords) {
      if (cw === qw || cw.startsWith(qw) || (qw.length >= 3 && qw.startsWith(cw))) {
        return true;
      }
      if (qWords.length === 1 && qw.length >= 3 && cw.includes(qw)) {
        return true;
      }
    }
  }
  return false;
}

function containsWholeWords(haystack: string, needle: string): boolean {
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|\\s)${escaped}(?:\\s|$)`).test(haystack);
}

function computeNameRelevance(queryName: string, candidateName: string): number {
  const qNorm = normalizeName(queryName);
  const cNorm = normalizeName(candidateName);
  if (!qNorm || !cNorm) return 0;

  if (qNorm === cNorm) return 100;

  const qCompact = compactName(queryName);
  const cCompact = compactName(candidateName);
  if (qCompact.length >= 3 && qCompact === cCompact) return 95;

  const qTokens = tokenizeMeaningful(qNorm);
  const cTokens = tokenizeMeaningful(cNorm);
  if (qTokens.length === 0 || cTokens.length === 0) return 0;

  // Guard against bogus substring hits (e.g. "Gloves of Magical Prodigy" matching "Rod"):
  // require meaningful word overlap (length >= 3 match/prefix) or edit similarity >= 0.45.
  const hasOverlap = hasMeaningfulLexicalOverlap(qTokens, cTokens);
  const editSim = normalizedEditSimilarity(qNorm, cNorm);
  if (!hasOverlap && editSim < 0.45) {
    return 0;
  }

  if (qNorm.length >= 3 && cNorm.includes(qNorm)) {
    return 70 + Math.round((qNorm.length / cNorm.length) * 20);
  }
  if (
    cNorm.length >= 3 &&
    containsWholeWords(qNorm, cNorm) &&
    (cTokens.length / qTokens.length >= 0.5 || cNorm.length / qNorm.length >= 0.35)
  ) {
    return 65 + Math.round((cNorm.length / qNorm.length) * 20);
  }

  let matchedCount = 0;
  for (const qt of qTokens) {
    if (cTokens.some((ct) => tokensMatch(qt, ct))) {
      matchedCount += 1;
    }
  }

  const ratio = matchedCount / qTokens.length;
  if (qTokens.length === 1) {
    return matchedCount === 1 ? 60 : 0;
  }

  return ratio >= 0.6 ? Math.round(45 + ratio * 35) : 0;
}

function spellSummary(s: CompendiumSpell): EntitySummary {
  const levelLabel = s.level === 0 ? 'Cantrip' : `Level ${s.level}`;
  return {
    id: s.id,
    entityType: 'spell',
    name: s.name,
    source: s.source,
    edition: s.edition,
    subtitle: `${levelLabel} • ${capitalize(s.school)}`,
  };
}

function classSummary(c: CompendiumClass): EntitySummary {
  return {
    id: c.id,
    entityType: 'class',
    name: c.name,
    source: c.source,
    edition: c.edition,
    subtitle: `Class • d${c.hitDie}`,
  };
}

function subclassSummary(sc: CompendiumSubclass): EntitySummary {
  return {
    id: sc.id,
    entityType: 'subclass',
    name: sc.name,
    source: sc.source,
    edition: sc.edition,
    subtitle: `${sc.className} Subclass`,
    className: sc.className,
  };
}

function speciesSummary(sp: CompendiumSpecies): EntitySummary {
  return {
    id: sp.id,
    entityType: 'species',
    name: sp.name,
    source: sp.source,
    edition: sp.edition,
    subtitle: `Species • ${sp.speed} ft.`,
  };
}

function backgroundSummary(bg: CompendiumBackground): EntitySummary {
  return {
    id: bg.id,
    entityType: 'background',
    name: bg.name,
    source: bg.source,
    edition: bg.edition,
    subtitle: bg.featureName ? `Background • ${bg.featureName}` : 'Background',
  };
}

function featSummary(f: CompendiumFeat): EntitySummary {
  return {
    id: f.id,
    entityType: 'feat',
    name: f.name,
    source: f.source,
    edition: f.edition,
    subtitle: `Feat • ${f.category}`,
  };
}

function itemSummary(it: CompendiumItem): EntitySummary {
  const raritySuffix = it.rarity !== 'none' ? ` • ${capitalize(it.rarity)}` : '';
  return {
    id: it.id,
    entityType: 'item',
    name: it.name,
    source: it.source,
    edition: it.edition,
    subtitle: `${capitalize(it.type)}${raritySuffix}`,
  };
}

function ruleSummary(r: CompendiumRule): EntitySummary {
  return {
    id: r.id,
    entityType: 'rule',
    name: r.name,
    source: r.source,
    edition: r.edition,
    subtitle: `Rule • ${capitalize(r.category)}`,
  };
}

async function loadSummariesByType(
  db: CompendiumDB,
): Promise<Record<CompendiumEntityType, EntitySummary[]>> {
  const [spells, classes, subclasses, species, backgrounds, feats, items, rules] =
    await Promise.all([
      db.spells.toArray(),
      db.classes.toArray(),
      db.subclasses.toArray(),
      db.species.toArray(),
      db.backgrounds.toArray(),
      db.feats.toArray(),
      db.items.toArray(),
      db.rules.toArray(),
    ]);

  return {
    spell: spells.map(spellSummary),
    class: classes.map(classSummary),
    subclass: subclasses.map(subclassSummary),
    species: species.map(speciesSummary),
    background: backgrounds.map(backgroundSummary),
    feat: feats.map(featSummary),
    item: items.map(itemSummary),
    rule: rules.map(ruleSummary),
  };
}

function toCandidate(summary: EntitySummary, score: number): MatchCandidate {
  return {
    id: summary.id,
    name: summary.name,
    source: summary.source,
    edition: summary.edition,
    subtitle: summary.subtitle,
    score,
  };
}

function sortCandidates(
  candidates: { candidate: MatchCandidate; className?: string }[],
  preferredEdition: Edition,
  classHint?: string,
): MatchCandidate[] {
  const hintLower = classHint?.trim().toLowerCase();
  return [...candidates]
    .sort((a, b) => {
      if (hintLower) {
        const aClassMatch = a.className?.toLowerCase() === hintLower ? 0 : 1;
        const bClassMatch = b.className?.toLowerCase() === hintLower ? 0 : 1;
        if (aClassMatch !== bClassMatch) return aClassMatch - bClassMatch;
      }

      const aEd = a.candidate.edition === preferredEdition ? 0 : 1;
      const bEd = b.candidate.edition === preferredEdition ? 0 : 1;
      if (aEd !== bEd) return aEd - bEd;

      if (b.candidate.score !== a.candidate.score) {
        return b.candidate.score - a.candidate.score;
      }

      const aOfficial = isOfficialWotcSource(a.candidate.source) ? 0 : 1;
      const bOfficial = isOfficialWotcSource(b.candidate.source) ? 0 : 1;
      if (aOfficial !== bOfficial) return aOfficial - bOfficial;

      return a.candidate.name.localeCompare(b.candidate.name);
    })
    .map((entry) => entry.candidate);
}

type SearchTypeFn = (
  query: string,
  entityType: CompendiumEntityType,
  edition: Edition | 'all',
  limit: number,
) => SearchResultItem[];

async function createSearchFn(
  db: CompendiumDB,
  summariesByType: Record<CompendiumEntityType, EntitySummary[]>,
): Promise<SearchTypeFn> {
  const index = new CompendiumSearchIndex();
  try {
    await index.buildFromDatabase(db);
    return (query, entityType, edition, limit) =>
      index.search(query, { entityTypes: [entityType], edition, limit }).results;
  } catch {
    // Fallback when cross-table IDs collide (e.g., demoDataset has both spell & item "shield_phb"):
    // build an isolated MiniSearch per entityType.
    const byType = new Map<CompendiumEntityType, { ms: MiniSearch<EntitySummary>; map: Map<string, EntitySummary> }>();

    const getOrBuild = (entityType: CompendiumEntityType) => {
      const cached = byType.get(entityType);
      if (cached) return cached;

      const ms = new MiniSearch<EntitySummary>({
        idField: 'id',
        fields: ['name', 'subtitle', 'className'],
        storeFields: ['id', 'entityType', 'name', 'source', 'edition', 'subtitle'],
        searchOptions: { boost: { name: 4 } },
      });
      const list = summariesByType[entityType];
      const map = new Map<string, EntitySummary>();
      const uniqueDocs: EntitySummary[] = [];
      for (const item of list) {
        if (!map.has(item.id)) {
          map.set(item.id, item);
          uniqueDocs.push(item);
        }
      }
      ms.addAll(uniqueDocs);
      const entry = { ms, map };
      byType.set(entityType, entry);
      return entry;
    };

    return (query, entityType, edition, limit) => {
      const trimmed = query.trim();
      if (!trimmed) return [];
      const { ms, map } = getOrBuild(entityType);
      const filterFn = (hit: { id: unknown }): boolean => {
        if (edition === 'all') return true;
        const doc = map.get(String(hit.id));
        return doc?.edition === edition;
      };
      let hits = ms.search(trimmed, { prefix: true, fuzzy: 0.2, combineWith: 'AND', filter: filterFn });
      if (hits.length === 0) {
        hits = ms.search(trimmed, { prefix: true, fuzzy: 0.2, combineWith: 'OR', filter: filterFn });
      }
      if (hits.length === 0) {
        hits = ms.search(trimmed, { prefix: true, fuzzy: 0.35, combineWith: 'OR', filter: filterFn });
      }
      const results: SearchResultItem[] = [];
      for (const hit of hits) {
        const doc = map.get(String(hit.id));
        if (!doc) continue;
        results.push({
          id: doc.id,
          entityType: doc.entityType,
          name: doc.name,
          source: doc.source,
          edition: doc.edition,
          subtitle: doc.subtitle,
          score: hit.score,
        });
        if (results.length >= limit) break;
      }
      return results;
    };
  }
}

function resolveExactPool(
  key: string,
  entityType: CompendiumEntityType,
  displayQueryName: string,
  poolAll: EntitySummary[],
  preferredEdition: Edition,
  preferredScore: number,
  fallbackScore: number,
  classHint?: string,
): MatchItem | null {
  if (poolAll.length === 0) return null;

  const poolPreferred = poolAll.filter((s) => s.edition === preferredEdition);

  if (poolPreferred.length === 1 && poolPreferred[0]) {
    const winner = poolPreferred[0];
    const sorted = sortCandidates(
      poolAll.map((s) => ({
        candidate: toCandidate(s, s.id === winner.id ? preferredScore : fallbackScore),
        className: s.className,
      })),
      preferredEdition,
      classHint,
    );
    return {
      key,
      entityType,
      queryName: displayQueryName,
      status: 'exact',
      selectedId: winner.id,
      candidates: sorted,
    };
  }

  if (poolPreferred.length > 1) {
    const officialPreferred = poolPreferred.filter((s) => isOfficialWotcSource(s.source));
    if (officialPreferred.length === 1 && officialPreferred[0]) {
      const winner = officialPreferred[0];
      const sorted = sortCandidates(
        poolPreferred.map((s) => ({
          candidate: toCandidate(s, s.id === winner.id ? preferredScore : fallbackScore),
          className: s.className,
        })),
        preferredEdition,
        classHint,
      );
      return {
        key,
        entityType,
        queryName: displayQueryName,
        status: 'exact',
        selectedId: winner.id,
        candidates: sorted,
      };
    }

    const sorted = sortCandidates(
      poolPreferred.map((s) => ({
        candidate: toCandidate(s, preferredScore),
        className: s.className,
      })),
      preferredEdition,
      classHint,
    );
    return {
      key,
      entityType,
      queryName: displayQueryName,
      status: 'ambiguous',
      selectedId: sorted[0]?.id ?? null,
      candidates: sorted,
    };
  }

  if (poolAll.length === 1 && poolAll[0]) {
    return {
      key,
      entityType,
      queryName: displayQueryName,
      status: 'exact',
      selectedId: poolAll[0].id,
      candidates: [toCandidate(poolAll[0], fallbackScore)],
    };
  }

  const officialAll = poolAll.filter((s) => isOfficialWotcSource(s.source));
  if (officialAll.length === 1 && officialAll[0]) {
    const winner = officialAll[0];
    const sorted = sortCandidates(
      poolAll.map((s) => ({
        candidate: toCandidate(s, s.id === winner.id ? preferredScore : fallbackScore),
        className: s.className,
      })),
      preferredEdition,
      classHint,
    );
    return {
      key,
      entityType,
      queryName: displayQueryName,
      status: 'exact',
      selectedId: winner.id,
      candidates: sorted,
    };
  }

  const sorted = sortCandidates(
    poolAll.map((s) => ({
      candidate: toCandidate(s, fallbackScore),
      className: s.className,
    })),
    preferredEdition,
    classHint,
  );
  return {
    key,
    entityType,
    queryName: displayQueryName,
    status: 'ambiguous',
    selectedId: sorted[0]?.id ?? null,
    candidates: sorted,
  };
}

function findExactMatches(
  summaries: EntitySummary[],
  queryLower: string,
): EntitySummary[] {
  return summaries.filter((s) => s.name.trim().toLowerCase() === queryLower);
}

function matchEntitySlot(
  key: string,
  entityType: CompendiumEntityType,
  queryName: string,
  preferredEdition: Edition,
  searchByType: SearchTypeFn,
  summaries: EntitySummary[],
  summaryByTypedId: Map<string, EntitySummary>,
  classHint?: string,
  options?: { isHomebrew?: boolean; itemType?: string },
): MatchItem {
  const trimmed = queryName.trim();
  const qLower = trimmed.toLowerCase();

  // 1. Exact case-insensitive name match (preferring official WOTC sources on ties)
  let exactAll = findExactMatches(summaries, qLower);
  if (exactAll.length === 0 && entityType === 'background' && trimmed.includes('/')) {
    const firstSegment = trimmed.split('/')[0]?.trim().toLowerCase() ?? '';
    if (firstSegment.length > 0) {
      exactAll = findExactMatches(summaries, firstSegment);
    }
  }

  if (exactAll.length === 0 && entityType === 'feat') {
    const baseFeat = qLower.replace(/\s*\((strength|dexterity|constitution|intelligence|wisdom|charisma)\)$/, '');
    if (baseFeat !== qLower) exactAll = findExactMatches(summaries, baseFeat);
  }

  // SRD <-> Named-prefix spell alias fallback (e.g. "Wizard's Hideous Laughter" -> "Hideous Laughter")
  if (exactAll.length === 0 && entityType === 'spell') {
    const stripped = stripPossessiveDisplayName(trimmed);
    if (stripped) {
      exactAll = findExactMatches(summaries, stripped.toLowerCase());
    }
  }

  if (exactAll.length === 0 && entityType === 'item' && !options?.isHomebrew) {
    const plusSuffix = qLower.match(/^(.+?),\s*(\+\d+)$/);
    if (plusSuffix?.[1] && plusSuffix[2]) {
      const base = plusSuffix[1].trim();
      const plus = plusSuffix[2];
      exactAll = findExactMatches(summaries, `${plus} ${base}`);
      if (exactAll.length === 0) {
        exactAll = findExactMatches(summaries, `${plus} ${base} armor`);
      }
      if (exactAll.length === 0) {
        exactAll = findExactMatches(summaries, base);
      }
      if (exactAll.length === 0) {
        exactAll = findExactMatches(summaries, `${base} armor`);
      }
    }
    // DDB reversed comma format: "Clothes, Traveler's" -> "Traveler's Clothes", "Rope, Hempen (50 feet)" -> "Hempen Rope (50 feet)"
    if (exactAll.length === 0) {
      const commaMatch = qLower.match(/^([^,]+),\s*([^(]+?)(?:\s*(\([^)]+\)))?$/);
      if (commaMatch?.[1] && commaMatch[2] && !commaMatch[2].trim().startsWith('+')) {
        const flipped = `${commaMatch[2].trim()} ${commaMatch[1].trim()}${commaMatch[3] ? ` ${commaMatch[3].trim()}` : ''}`;
        exactAll = findExactMatches(summaries, flipped);
      }
    }
    // DDB Potion parenthetical tier: "Potion of Healing (Greater)" -> "Potion of Greater Healing"
    if (exactAll.length === 0) {
      const potionMatch = qLower.match(/^potion of healing\s*\((greater|superior|supreme)\)$/);
      if (potionMatch?.[1]) {
        exactAll = findExactMatches(summaries, `potion of ${potionMatch[1]} healing`);
      }
    }
    // DDB Mithral armor: "Mithral Half Plate" -> base armor ("Half Plate Armor") while preserving Mithral name/rules
    if (exactAll.length === 0 && qLower.startsWith('mithral ')) {
      const baseArmor = qLower.slice('mithral '.length).trim();
      exactAll = findExactMatches(summaries, baseArmor);
      if (exactAll.length === 0) {
        exactAll = findExactMatches(summaries, `${baseArmor} armor`);
      }
    }
    // DDB short armor name ("Studded Leather" -> "Studded Leather Armor") & ammo ("Crossbow Bolts" -> "Crossbow Bolts (20)")
    if (exactAll.length === 0) {
      exactAll = findExactMatches(summaries, `${qLower} armor`);
    }
    if (exactAll.length === 0) {
      exactAll = findExactMatches(summaries, `${qLower} (20)`);
      if (exactAll.length === 0) {
        exactAll = findExactMatches(summaries, `${qLower} (50)`);
      }
    }
    if (exactAll.length === 0) {
      const parenSuffix = qLower.match(/^(.+?)\s*\(([^)]+)\)$/);
      if (parenSuffix?.[1] && parenSuffix[2]) {
        exactAll = findExactMatches(summaries, `${parenSuffix[2].trim()} ${parenSuffix[1].trim()}`);
      }
    }
  }

  const exactResolved = resolveExactPool(
    key,
    entityType,
    trimmed,
    exactAll,
    preferredEdition,
    100,
    95,
    classHint,
  );
  if (exactResolved) return exactResolved;

  // 2. Normalized / compact near-exact match (e.g. "Chainmail" -> "Chain Mail")
  const qNorm = normalizeName(trimmed);
  const qCompact = compactName(trimmed);
  const nearExactAll = summaries.filter((s) => {
    const sNorm = normalizeName(s.name);
    if (qNorm.length > 0 && sNorm === qNorm) return true;
    return qCompact.length >= 3 && compactName(s.name) === qCompact;
  });

  const nearExactResolved = resolveExactPool(
    key,
    entityType,
    trimmed,
    nearExactAll,
    preferredEdition,
    92,
    90,
    classHint,
  );
  if (nearExactResolved) return nearExactResolved;

  // Homebrew items without an exact compendium match stay cleanly unmatched (custom items)
  // rather than falsely binding to unrelated official weapons/gear (e.g. "Shattered Sun Blade" -> "Sun Blade").
  if (options?.isHomebrew && entityType === 'item') {
    return {
      key,
      entityType,
      queryName: trimmed,
      status: 'unmatched',
      selectedId: null,
      candidates: [],
    };
  }

  // 3. MiniSearch + name-relevance fuzzy/partial matching (preferred edition first, fallback 'all')
  const candidateMap = new Map<string, { candidate: MatchCandidate; className?: string }>();

  const collectForEdition = (editionFilter: Edition | 'all'): void => {
    const searchHits = searchByType(trimmed, entityType, editionFilter, 6);

    for (const hit of searchHits) {
      const relevance = computeNameRelevance(trimmed, hit.name);
      if (relevance <= 0) continue;
      const summary = summaryByTypedId.get(`${entityType}:${hit.id}`);
      const combinedScore = Math.round(relevance + Math.min(25, hit.score));
      const existing = candidateMap.get(hit.id);
      if (!existing || combinedScore > existing.candidate.score) {
        candidateMap.set(hit.id, {
          candidate: {
            id: hit.id,
            name: hit.name,
            source: hit.source,
            edition: hit.edition,
            subtitle: hit.subtitle,
            score: combinedScore,
          },
          className: summary?.className,
        });
      }
    }

    // Substring / fuzzy token fallback for compound words (e.g. "Sword" -> "Longsword", "Greatsword")
    for (const summary of summaries) {
      if (editionFilter !== 'all' && summary.edition !== editionFilter) continue;
      const relevance = computeNameRelevance(trimmed, summary.name);
      if (relevance <= 0) continue;
      const existing = candidateMap.get(summary.id);
      if (!existing || relevance > existing.candidate.score) {
        candidateMap.set(summary.id, {
          candidate: toCandidate(summary, relevance),
          className: summary.className,
        });
      }
    }
  };

  collectForEdition(preferredEdition);
  if (candidateMap.size === 0) {
    collectForEdition('all');
  }

  const sortedCandidates = sortCandidates(
    Array.from(candidateMap.values()),
    preferredEdition,
    classHint,
  ).slice(0, 6);

  if (sortedCandidates.length === 0) {
    return {
      key,
      entityType,
      queryName: trimmed,
      status: 'unmatched',
      selectedId: null,
      candidates: [],
    };
  }

  // Guard against false-positive item auto-binding:
  // - Single-word mundane gear query ("Helm") must not auto-bind to a multi-word magic/wondrous item ("Dread Helm").
  // - Destructive/custom prefix ("Shattered Sun Blade", "Broken ...", "Cursed ...") must not auto-bind.
  const topCandidate = sortedCandidates[0];
  let autoSelectId: string | null = topCandidate?.id ?? null;
  if (entityType === 'item' && topCandidate) {
    const qTokens = normalizeName(trimmed).split(' ').filter(Boolean);
    const cTokens = normalizeName(topCandidate.name).split(' ').filter(Boolean);
    const hasCustomPrefix = /^(shattered|broken|damaged|cracked|ruined|cursed|homebrew)\b/i.test(
      trimmed,
    );
    const mundaneGearToMagicWondrous =
      options?.itemType === 'gear' &&
      qTokens.length === 1 &&
      cTokens.length > 1 &&
      cTokens[0] !== qTokens[0] &&
      /\b(wondrous|ring|wand|staff|rod)\b/i.test(topCandidate.subtitle);
    if (
      (hasCustomPrefix && !normalizeName(topCandidate.name).includes(qTokens[0] ?? '')) ||
      mundaneGearToMagicWondrous
    ) {
      autoSelectId = null;
    }
  }

  return {
    key,
    entityType,
    queryName: trimmed,
    status: autoSelectId === null ? 'unmatched' : 'ambiguous',
    selectedId: autoSelectId,
    candidates: sortedCandidates,
  };
}

/**
 * Matches all compendium references inside an `ImportPayload` against `db`
 * using exact name checks + `CompendiumSearchIndex` fuzzy/partial search.
 */
export async function matchImportPayload(
  payload: ImportPayload,
  db: CompendiumDB = compendiumDb,
): Promise<ImportMatchReport> {
  const summariesByType = await loadSummariesByType(db);
  const searchByType = await createSearchFn(db, summariesByType);

  const summaryByTypedId = new Map<string, EntitySummary>();
  for (const [entityType, list] of Object.entries(summariesByType)) {
    for (const item of list) {
      summaryByTypedId.set(`${entityType}:${item.id}`, item);
    }
  }

  const items: MatchItem[] = [];
  const preferredEdition = payload.edition;

  const pushMatch = (
    key: string,
    entityType: CompendiumEntityType,
    queryName: string,
    classHint?: string,
    options?: { isHomebrew?: boolean; itemType?: string },
  ): void => {
    items.push(
      matchEntitySlot(
        key,
        entityType,
        queryName,
        preferredEdition,
        searchByType,
        summariesByType[entityType],
        summaryByTypedId,
        classHint,
        options,
      ),
    );
  };

  if (payload.species && payload.species.trim().length > 0) {
    pushMatch('species', 'species', payload.species);
  }

  if (payload.background && payload.background.trim().length > 0) {
    pushMatch('background', 'background', payload.background);
  }

  for (let i = 0; i < payload.classes.length; i += 1) {
    const cls = payload.classes[i];
    if (!cls) continue;
    pushMatch(`class:${i}`, 'class', cls.name);
    if (cls.subclass && cls.subclass.trim().length > 0) {
      pushMatch(`subclass:${i}`, 'subclass', cls.subclass, cls.name);
    }
  }

  const feats = payload.feats ?? [];
  for (let i = 0; i < feats.length; i += 1) {
    const featName = feats[i];
    if (!featName) continue;
    pushMatch(`feat:${i}`, 'feat', featName);
  }

  const spells = payload.spells ?? [];
  for (let i = 0; i < spells.length; i += 1) {
    const spell = spells[i];
    if (!spell) continue;
    pushMatch(`spell:${i}`, 'spell', spell.name);
  }

  const inventory = payload.inventory ?? [];
  for (let i = 0; i < inventory.length; i += 1) {
    const item = inventory[i];
    if (!item) continue;
    pushMatch(`item:${i}`, 'item', item.name, undefined, {
      isHomebrew: item.isHomebrew,
      itemType: item.type,
    });
  }

  const counts = { exact: 0, ambiguous: 0, unmatched: 0 };
  for (const item of items) {
    counts[item.status] += 1;
  }

  return { items, counts };
}

function normalizeAbilityBonusToken(token: string): string | null {
  const trimmed = token.trim();
  const colonIdx = trimmed.indexOf(':');
  if (colonIdx === -1) {
    const lower = trimmed.toLowerCase();
    return ABILITY_KEY_SET.has(lower) ? `${lower}:1` : null;
  }
  const key = trimmed.slice(0, colonIdx).trim().toLowerCase();
  const rawVal = trimmed.slice(colonIdx + 1).trim();
  const num = Number(rawVal);
  if (!ABILITY_KEY_SET.has(key) || !Number.isFinite(num) || num === 0) {
    return null;
  }
  return `${key}:${Math.trunc(num)}`;
}

function buildHpPerLevel(
  hitDie: 6 | 8 | 10 | 12,
  level: number,
  isPrimaryClass: boolean,
  providedHp?: number[],
): number[] {
  const fixedGain = Math.floor(hitDie / 2) + 1;
  const result: number[] = [];

  for (let i = 0; i < level; i += 1) {
    const explicit = providedHp?.[i];
    if (typeof explicit === 'number' && Number.isInteger(explicit) && explicit >= 1) {
      result.push(explicit);
    } else if (isPrimaryClass && i === 0) {
      result.push(hitDie);
    } else {
      result.push(fixedGain);
    }
  }

  return result;
}

/**
 * Builds and validates a `CharacterRecord` from an `ImportPayload` and user-confirmed
 * `selectionsByKey` (e.g. `{ species: 'elf_xphb', 'item:2': null }`).
 * Unmatched entries (`null`) are preserved cleanly in `character.custom`.
 */
export async function buildCharacterFromImport(
  payload: ImportPayload,
  selectionsByKey: Record<string, string | null>,
  db: CompendiumDB = compendiumDb,
): Promise<CharacterRecord> {
  const speciesId = payload.species ? (selectionsByKey['species'] ?? null) : null;
  const backgroundId = payload.background ? (selectionsByKey['background'] ?? null) : null;

  const matchedClassIds = payload.classes
    .map((_, idx) => selectionsByKey[`class:${idx}`] ?? null)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);

  const matchedItemIds = (payload.inventory ?? [])
    .map((_, idx) => selectionsByKey[`item:${idx}`] ?? null)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);

  const [classRows, speciesDef, backgroundDef, itemRows] = await Promise.all([
    matchedClassIds.length > 0 ? db.classes.bulkGet(matchedClassIds) : Promise.resolve([]),
    speciesId ? db.species.get(speciesId) : Promise.resolve(undefined),
    backgroundId ? db.backgrounds.get(backgroundId) : Promise.resolve(undefined),
    matchedItemIds.length > 0 ? db.items.bulkGet(matchedItemIds) : Promise.resolve([]),
  ]);

  const classById = new Map<string, CompendiumClass>();
  for (const row of classRows) {
    if (row) classById.set(row.id, row);
  }

  const itemById = new Map<string, CompendiumItem>();
  for (const row of itemRows) {
    if (row) itemById.set(row.id, row);
  }

  let hasExplicitHpRolls = false;
  const classes: CharacterClassChoice[] = payload.classes.map((clsPayload, idx) => {
    const matchedClassId = selectionsByKey[`class:${idx}`] ?? null;
    const matchedSubclassId = clsPayload.subclass
      ? (selectionsByKey[`subclass:${idx}`] ?? null)
      : null;

    const classDef = matchedClassId ? classById.get(matchedClassId) : undefined;
    const hitDie: 6 | 8 | 10 | 12 = classDef?.hitDie ?? 8;
    if (clsPayload.hpPerLevel && clsPayload.hpPerLevel.length === clsPayload.level) {
      hasExplicitHpRolls = true;
    }

    return {
      classId: matchedClassId ?? `custom_class_${idx}`,
      ...(matchedSubclassId ? { subclassId: matchedSubclassId } : {}),
      level: clsPayload.level,
      hpPerLevel: buildHpPerLevel(hitDie, clsPayload.level, idx === 0, clsPayload.hpPerLevel),
    };
  });

  const selections: Record<string, string[]> = {};
  const customFeatures: CustomFeature[] = [];
  const customItems: CustomItem[] = [];
  const customSpells: CustomSpell[] = [];
  const customModifiers: StatModifier[] = [...(payload.modifiers ?? [])];

  // Ability bonuses
  const normalizedBonuses = (payload.abilityBonuses ?? [])
    .map(normalizeAbilityBonusToken)
    .filter((token): token is string => token !== null);

  let useTashaAbilityRules = false;
  if (normalizedBonuses.length > 0) {
    if (payload.edition === '2024') {
      selections['background:ability'] = normalizedBonuses;
    } else {
      selections['tasha:ability'] = normalizedBonuses;
      useTashaAbilityRules = true;
    }
  }

  // Skills & Expertise (exclude background and species granted skills from class starting skill picks)
  const primaryClass = classes[0];
  const primaryClassId = primaryClass?.classId;
  const primaryClassDef = primaryClassId ? classById.get(primaryClassId) : undefined;
  const bgSkills = new Set(backgroundDef?.skillProficiencies ?? []);
  const speciesSkills = new Set(speciesDef?.skillProficiencies ?? []);

  if (payload.skills && payload.skills.length > 0) {
    const remainingSkills = Array.from(
      new Set(
        payload.skills.filter((sk) => !bgSkills.has(sk) && !speciesSkills.has(sk)),
      ),
    );
    if (remainingSkills.length > 0) {
      if (primaryClassId) {
        const classAllowed = new Set(primaryClassDef?.skillChoices.from ?? []);
        const classSkillLimit = primaryClassDef?.skillChoices.count ?? remainingSkills.length;
        if (classSkillLimit > 0 && remainingSkills.length > classSkillLimit) {
          const preferred = remainingSkills.filter(
            (sk) => classAllowed.size === 0 || classAllowed.has(sk),
          );
          const classPicks = preferred.slice(0, classSkillLimit);
          const classPickSet = new Set(classPicks);
          const extraSkills = remainingSkills.filter((sk) => !classPickSet.has(sk));
          if (classPicks.length > 0) {
            selections[`class:skills:${primaryClassId}`] = classPicks;
          }
          if (extraSkills.length > 0) {
            selections['skilled'] = extraSkills;
          }
        } else {
          selections[`class:skills:${primaryClassId}`] = remainingSkills;
        }
      } else {
        selections['skilled'] = remainingSkills;
      }
    }
  }

  if (payload.expertise && payload.expertise.length > 0) {
    const uniqueExpertise = Array.from(new Set(payload.expertise));
    selections['expertise:import'] = uniqueExpertise;
    for (const sk of uniqueExpertise) {
      customModifiers.push({
        id: generateId('mod_exp'),
        target: `skill.${sk}`,
        operation: 'expertise',
        sourceLabel: 'Import (Expertise)',
      });
    }
  }

  if (payload.toolExpertise && payload.toolExpertise.length > 0) {
    selections['tool:expertise'] = Array.from(new Set(payload.toolExpertise));
  }

  // Feats (matched -> ASI slot or originFeat; unmatched -> custom.features)
  const unlockedAsiLevels = primaryClass
    ? (primaryClassDef?.asiLevels ?? [4, 8, 12, 16, 19]).filter(
        (lvl) => lvl <= primaryClass.level,
      )
    : [];
  let nextAsiIndex = 0;

  for (const slot of payload.ddbSlots ?? []) {
    const cls = classes[slot.classIndex];
    if (cls && slot.featIndex === undefined && slot.abilities.length) {
      selections[`asi:${cls.classId}:${slot.level}`] = slot.abilities;
    }
  }
  const feats = payload.feats ?? [];
  for (let i = 0; i < feats.length; i += 1) {
    const featName = feats[i];
    if (!featName) continue;
    const matchedFeatId = selectionsByKey[`feat:${i}`] ?? null;

    if (matchedFeatId) {
      if (payload.ddbSlots) {
        const slot = payload.ddbSlots.find(s => s.featIndex === i);
        const cls = slot && classes[slot.classIndex];
        const key = slot && cls ? `asi:${cls.classId}:${slot.level}` : 'import:feats';
        selections[key] = [...(selections[key] ?? []), 'feat:' + matchedFeatId];
        const featDef = await db.feats.get(matchedFeatId);
        for (const bonus of payload.ddbFeatBonuses ?? []) {
          if (bonus.featIndex !== i || !featDef?.abilityChoices?.some(choice => choice.from.includes(bonus.ability))) continue;
          const abilityKey = 'feat_ability:' + matchedFeatId;
          selections[abilityKey] = [...(selections[abilityKey] ?? []), bonus.ability + ':+1'];
          const duplicate = customModifiers.findIndex(mod => mod.id === bonus.modifierId);
          if (duplicate >= 0) customModifiers.splice(duplicate, 1);
        }
        continue;
      }
      const asiLevel = unlockedAsiLevels[nextAsiIndex];
      if (primaryClassId && asiLevel !== undefined) {
        selections[`asi:${primaryClassId}:${asiLevel}`] = [`feat:${matchedFeatId}`];
        nextAsiIndex += 1;
      } else {
        const existingOrigin = selections['species:originFeat'] ?? [];
        if (!existingOrigin.includes(matchedFeatId)) {
          selections['species:originFeat'] = [...existingOrigin, matchedFeatId];
        }
      }
    } else {
      customFeatures.push({
        id: generateId('cfeat'),
        name: featName,
        sourceLabel: 'Import (Feat)',
        entries: [`Imported feat: ${featName}`],
      });
    }
  }

  // Spells (separate class prepared/known vs racial/feat bonus vs item-granted spells)
  const preparedSpellIdSet = new Set<string>();
  const knownSpellIdSet = new Set<string>();
  const bonusSpellIdSet = new Set<string>();
  const itemSpellIdSet = new Set<string>();
  const spells = payload.spells ?? [];
  for (let i = 0; i < spells.length; i += 1) {
    const spell = spells[i];
    if (!spell) continue;
    const matchedSpellId = selectionsByKey[`spell:${i}`] ?? null;

    if (matchedSpellId) {
      if (spell.source === 'item') {
        itemSpellIdSet.add(matchedSpellId);
      } else if (spell.source === 'race' || spell.source === 'feat') {
        bonusSpellIdSet.add(matchedSpellId);
        preparedSpellIdSet.add(matchedSpellId);
        knownSpellIdSet.add(matchedSpellId);
      } else {
        knownSpellIdSet.add(matchedSpellId);
        if (spell.prepared !== false || spell.level === 0) {
          preparedSpellIdSet.add(matchedSpellId);
        }
      }
    } else {
      customSpells.push({
        id: generateId('cspell'),
        name: spell.name,
        level: spell.level ?? 1,
        school: spell.school ?? 'evocation',
        castingTime: '1 action',
        range: 'Self',
        duration: 'Instantaneous',
        concentration: false,
        ritual: false,
        entries: [spell.description?.trim() || `Imported spell: ${spell.name}`],
      });
    }
  }
  if (bonusSpellIdSet.size > 0) {
    selections['bonus:spells'] = Array.from(bonusSpellIdSet);
  }
  if (itemSpellIdSet.size > 0) {
    selections['item:spells'] = Array.from(itemSpellIdSet);
  }

  // Inventory (matched -> choices.inventory; unmatched -> custom.items)
  const inventory: InventoryEntry[] = [];
  const rawInventory = payload.inventory ?? [];
  for (let i = 0; i < rawInventory.length; i += 1) {
    const invItem = rawInventory[i];
    if (!invItem) continue;
    const matchedItemId = selectionsByKey[`item:${i}`] ?? null;

    if (matchedItemId) {
      const compItem = itemById.get(matchedItemId);
      const defaultEquipped = compItem
        ? compItem.type === 'weapon' || compItem.type === 'armor' || compItem.type === 'shield'
        : false;
      const effectiveBonusOverride =
        invItem.magicBonus !== undefined && invItem.magicBonus !== compItem?.magicBonus
          ? invItem.magicBonus
          : undefined;
      const keepImportedName =
        effectiveBonusOverride !== undefined ||
        /,\s*\+\d+\b/.test(invItem.name) ||
        /\bmithral\b/i.test(invItem.name) ||
        (compItem !== undefined &&
          normalizeName(invItem.name) !== normalizeName(compItem.name) &&
          invItem.name.trim().length > 0 &&
          /\([^)]+\)/.test(invItem.name));
      const resolvedWeight = invItem.inExtradimensionalContainer ? 0 : invItem.weight;
      inventory.push({
        id: generateId('inv'),
        itemId: matchedItemId,
        name: keepImportedName ? invItem.name : (compItem?.name ?? invItem.name),
        quantity: invItem.quantity ?? 1,
        equipped: invItem.equipped ?? defaultEquipped,
        ...(invItem.attuned !== undefined ? { attuned: invItem.attuned } : {}),
        ...(resolvedWeight !== undefined ? { customWeight: resolvedWeight } : {}),
        ...(effectiveBonusOverride !== undefined ? { magicBonus: effectiveBonusOverride } : {}),
        ...(invItem.description ? { notes: invItem.description } : {}),
      });
    } else {
      customItems.push({
        id: generateId('citem'),
        name: invItem.name,
        type: invItem.type ?? 'gear',
        weight: invItem.inExtradimensionalContainer ? 0 : (invItem.weight ?? 0),
        quantity: invItem.quantity ?? 1,
        equipped: invItem.equipped ?? false,
        ...(invItem.attuned ? { attuned: true } : {}),
        entries: [invItem.description?.trim() || `Imported item: ${invItem.name}`],
      });
    }
  }

  // Custom features from payload
  for (const feat of payload.features ?? []) {
    customFeatures.push({
      id: generateId('cfeat'),
      name: feat.name,
      sourceLabel: feat.source?.trim() || 'Import',
      entries: [feat.description.trim() || feat.name],
    });
  }

  const hasCustomImportedContent =
    customFeatures.length > 0 ||
    customItems.length > 0 ||
    customSpells.length > 0 ||
    customModifiers.length > 0;

  const record: CharacterRecord = {
    id: generateId('char'),
    name: payload.name.trim(),
    edition: payload.edition,
    updatedAt: Date.now(),
    revision: 1,
    rulesConfig: {
      allowedSources: payload.edition === '2024' ? ['XPHB', 'XDMG'] : ['PHB', 'DMG', 'TCE', 'XGE'],
      hpMode: hasExplicitHpRolls ? 'rolled' : 'fixed',
      abilityGenMethod: 'manual',
      useTashaAbilityRules,
      rulesMode: hasCustomImportedContent ? 'campaign' : 'strict',
      ...(payload.ignoreEncumbrance ? { ignoreEncumbrance: true } : {}),
      ...(payload.ignoreCoinWeight ? { ignoreCoinWeight: true } : {}),
    },
    choices: {
      baseAbilities: { ...payload.baseAbilities },
      speciesId,
      backgroundId,
      classes,
      selections,
      preparedSpellIds: Array.from(preparedSpellIdSet),
      ...(knownSpellIdSet.size > preparedSpellIdSet.size
        ? { knownSpellIds: Array.from(knownSpellIdSet) }
        : {}),
      inventory,
      ...(payload.languages && payload.languages.length > 0
        ? { languages: Array.from(new Set(payload.languages)) }
        : {}),
      ...(payload.toolProficiencies && payload.toolProficiencies.length > 0
        ? { toolProficiencies: Array.from(new Set(payload.toolProficiencies)) }
        : {}),
    },
    state: {
      currentHp: payload.currentHp ?? 0,
      tempHp: payload.tempHp ?? 0,
      usedSpellSlots: payload.usedSpellSlots ? { ...payload.usedSpellSlots } : {},
      hitDiceUsed: {},
      deathSaves: {
        successes: 0,
        failures: 0,
      },
      activeConditions: [],
      activeToggles: [],
      currency: {
        cp: payload.currency?.cp ?? 0,
        sp: payload.currency?.sp ?? 0,
        ep: payload.currency?.ep ?? 0,
        gp: payload.currency?.gp ?? 0,
        pp: payload.currency?.pp ?? 0,
      },
      customOverrides: {},
    },
    custom: {
      features: customFeatures,
      items: customItems,
      spells: customSpells,
      modifiers: customModifiers,
    },
  };

  if (payload.currentHp === undefined) {
    const ctx = await loadCompendiumContext(record, db);
    const sheet = computeCharacterSheet(record, ctx);
    record.state.currentHp = sheet.maxHp.value;
  }

  return CharacterRecordSchema.parse(record);
}
