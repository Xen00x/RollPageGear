import MiniSearch, { type SearchResult } from 'minisearch';
import type { CompendiumDB } from '@/db/compendiumDb';
import type {
  CompendiumBackground,
  CompendiumClass,
  CompendiumEntityType,
  CompendiumFeat,
  CompendiumItem,
  CompendiumRule,
  CompendiumSpecies,
  CompendiumSpell,
  CompendiumSubclass,
  Edition,
  EntryNode,
  FeatureEntry,
  SearchFilters,
  SearchResultItem,
} from '@/db/schemas';

interface IndexedDocument {
  docKey: string;
  id: string;
  entityType: CompendiumEntityType;
  name: string;
  edition: Edition;
  source: string;
  subtitle: string;
  searchText: string;
  tagsText: string;
  snippet?: string;
  spellLevel?: number;
  school?: string;
  classes?: string[];
  category?: string;
  itemType?: string;
  rarity?: string;
}

const INDEXED_FIELDS = [
  'name',
  'subtitle',
  'searchText',
  'tagsText',
  'source',
];

const STORED_FIELDS = [
  'entityType',
  'name',
  'edition',
  'source',
  'subtitle',
  'spellLevel',
  'school',
  'classes',
  'itemType',
  'rarity',
];

const DEFAULT_BOOST = {
  name: 4,
  tagsText: 2,
};

/**
 * Strips 5e.tools inline formatting tags such as `{@damage 8d6}`, `{@spell fireball|phb}`,
 * or `{@condition blinded||Blinded}` down to plain readable text.
 */
function stripInlineTags(text: string): string {
  return text.replace(/\{@([a-zA-Z0-9]+)\s+([^}]+)\}/g, (_match, rawTag: string, body: string) => {
    const tag = rawTag.toLowerCase();
    const parts = body.split('|');
    const first = (parts[0] ?? body).trim();

    if (tag === 'dc') {
      const display = (parts[1] ?? '').trim();
      return display || `DC ${first}`;
    }
    if (tag === 'd20' || tag === 'hit') {
      const display = (parts[1] ?? '').trim();
      if (display) return display;
      const n = Number.parseInt(first, 10);
      return Number.isNaN(n) ? first : n >= 0 ? `+${n}` : `${n}`;
    }
    if (tag === 'quickref') {
      return (parts[4]?.trim() || parts[3]?.trim() || first).trim();
    }
    if (
      tag === 'filter' ||
      tag === 'book' ||
      tag === 'adventure' ||
      tag === 'link' ||
      tag === '5etools' ||
      tag === 'note'
    ) {
      return first;
    }
    if (tag === 'classfeature') {
      return (parts[5]?.trim() || first).trim();
    }
    if (tag === 'subclassfeature') {
      return (parts[7]?.trim() || first).trim();
    }
    if (tag === 'card') {
      return (parts[3]?.trim() || first).trim();
    }
    const isMeta = (s: string): boolean => s.length === 0 || s.includes('=') || /^\d+$/.test(s);
    const display = (parts[2] ?? '').trim();
    if (!isMeta(display)) {
      return display;
    }
    const fifth = (parts[4] ?? '').trim();
    if (!isMeta(fifth)) {
      return fifth;
    }
    return first;
  });
}

const MAX_ENTRY_DEPTH = 24;

function collectEntryStrings(node: EntryNode, out: string[], depth = 0): void {
  if (depth >= MAX_ENTRY_DEPTH) {
    return;
  }

  if (typeof node === 'string') {
    const cleaned = stripInlineTags(node).trim();
    if (cleaned) {
      out.push(cleaned);
    }
    return;
  }

  if (typeof node === 'number' || typeof node === 'boolean') {
    out.push(String(node));
    return;
  }

  if (typeof node !== 'object' || node === null) {
    return;
  }

  if ('name' in node && typeof node.name === 'string' && node.name.trim()) {
    out.push(stripInlineTags(node.name).trim());
  }

  if ('entry' in node && node.entry !== undefined) {
    collectEntryStrings(node.entry, out, depth + 1);
  }

  if ('entries' in node && Array.isArray(node.entries)) {
    for (const child of node.entries) {
      collectEntryStrings(child, out, depth + 1);
    }
  }

  if (node.type === 'list' && 'items' in node && Array.isArray(node.items)) {
    for (const item of node.items) {
      if (typeof item === 'string') {
        collectEntryStrings(item, out, depth + 1);
      } else if (typeof item === 'object' && item !== null) {
        if (typeof item.name === 'string' && item.name.trim()) {
          out.push(stripInlineTags(item.name).trim());
        }
        if ('entry' in item && item.entry !== undefined) {
          collectEntryStrings(item.entry as EntryNode, out, depth + 1);
        }
        if ('entries' in item && Array.isArray(item.entries)) {
          for (const sub of item.entries as EntryNode[]) {
            collectEntryStrings(sub, out, depth + 1);
          }
        }
        if ('type' in item && item.type !== 'item') {
          collectEntryStrings(item as EntryNode, out, depth + 1);
        }
      }
    }
  }

  if (node.type === 'table' && 'rows' in node && Array.isArray(node.rows)) {
    if ('caption' in node && typeof node.caption === 'string') {
      out.push(stripInlineTags(node.caption).trim());
    }
    for (const row of node.rows) {
      const cells = Array.isArray(row) ? row : row.row;
      if (Array.isArray(cells)) {
        for (const cell of cells) {
          collectEntryStrings(cell, out, depth + 1);
        }
      }
    }
  }
}

function extractEntryText(nodes: EntryNode[]): string {
  const parts: string[] = [];
  for (const node of nodes) {
    collectEntryStrings(node, parts);
  }
  return parts.join(' ');
}

function buildSnippet(text: string, maxLength = 140): string | undefined {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) {
    return undefined;
  }
  if (normalized.length <= maxLength) {
    return normalized;
  }
  return `${normalized.slice(0, maxLength - 1).trimEnd()}…`;
}

function extractFeaturesText(
  featuresByLevel: Record<string, FeatureEntry[]>,
): string {
  const parts: string[] = [];
  for (const levelFeatures of Object.values(featuresByLevel)) {
    for (const feature of levelFeatures) {
      parts.push(feature.name);
      const body = extractEntryText(feature.entries);
      if (body) {
        parts.push(body);
      }
    }
  }
  return parts.join(' ');
}

function capitalize(value: string): string {
  if (!value) {
    return value;
  }
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function spellToDoc(spell: CompendiumSpell): IndexedDocument {
  const levelLabel = spell.level === 0 ? 'Cantrip' : `Level ${spell.level}`;
  const subtitle = `${levelLabel} • ${capitalize(spell.school)}`;
  const searchText = extractEntryText([
    ...spell.entries,
    ...(spell.higherLevel ?? []),
  ]);
  const tags = [
    ...spell.tags,
    ...spell.classes,
    spell.school,
    spell.concentration ? 'concentration' : '',
    spell.ritual ? 'ritual' : '',
  ].filter(Boolean);

  return {
    docKey: `spell:${spell.id}`,
    id: spell.id,
    entityType: 'spell',
    name: spell.name,
    edition: spell.edition,
    source: spell.source,
    subtitle,
    searchText,
    tagsText: tags.join(' '),
    snippet: buildSnippet(searchText),
    spellLevel: spell.level,
    school: spell.school,
    classes: spell.classes,
  };
}

function classToDoc(cls: CompendiumClass): IndexedDocument {
  const subtitle = `Class • d${cls.hitDie}`;
  const searchText = [
    extractEntryText(cls.entries),
    extractFeaturesText(cls.featuresByLevel),
  ]
    .filter(Boolean)
    .join(' ');

  return {
    docKey: `class:${cls.id}`,
    id: cls.id,
    entityType: 'class',
    name: cls.name,
    edition: cls.edition,
    source: cls.source,
    subtitle,
    searchText,
    tagsText: [
      cls.name,
      ...cls.primaryAbilities,
      ...cls.armorProficiencies,
      ...cls.weaponProficiencies,
    ].join(' '),
    snippet: buildSnippet(searchText),
    classes: [cls.name],
  };
}

function subclassToDoc(sub: CompendiumSubclass): IndexedDocument {
  const subtitle = `${sub.className} Subclass`;
  const searchText = [
    extractEntryText(sub.entries),
    extractFeaturesText(sub.featuresByLevel),
  ]
    .filter(Boolean)
    .join(' ');

  return {
    docKey: `subclass:${sub.id}`,
    id: sub.id,
    entityType: 'subclass',
    name: sub.name,
    edition: sub.edition,
    source: sub.source,
    subtitle,
    searchText,
    tagsText: [sub.className, sub.shortName].join(' '),
    snippet: buildSnippet(searchText),
    classes: [sub.className],
  };
}

function speciesToDoc(sp: CompendiumSpecies): IndexedDocument {
  const subtitle = `Species • ${sp.speed} ft.`;
  const traitsText = sp.traits
    .map((t) => `${t.name} ${extractEntryText(t.entries)}`)
    .join(' ');
  const searchText = [extractEntryText(sp.entries), traitsText]
    .filter(Boolean)
    .join(' ');

  return {
    docKey: `species:${sp.id}`,
    id: sp.id,
    entityType: 'species',
    name: sp.name,
    edition: sp.edition,
    source: sp.source,
    subtitle,
    searchText,
    tagsText: [...sp.languages, ...sp.traits.map((t) => t.name)].join(' '),
    snippet: buildSnippet(searchText),
  };
}

function backgroundToDoc(bg: CompendiumBackground): IndexedDocument {
  const subtitle = bg.featureName
    ? `Background • ${bg.featureName}`
    : 'Background';
  const searchText = [
    extractEntryText(bg.entries),
    bg.startingEquipment.join(' '),
  ]
    .filter(Boolean)
    .join(' ');

  return {
    docKey: `background:${bg.id}`,
    id: bg.id,
    entityType: 'background',
    name: bg.name,
    edition: bg.edition,
    source: bg.source,
    subtitle,
    searchText,
    tagsText: [
      ...bg.skillProficiencies,
      ...bg.toolProficiencies,
      bg.featureName ?? '',
    ]
      .filter(Boolean)
      .join(' '),
    snippet: buildSnippet(searchText),
  };
}

function formatEnumLabel(value: string): string {
  return value
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[-_]+/g, ' ')
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function featToDoc(feat: CompendiumFeat): IndexedDocument {
  const categoryLabel = formatEnumLabel(feat.category);
  const subtitle = `Feat • ${categoryLabel}`;
  const searchText = extractEntryText(feat.entries);

  return {
    docKey: `feat:${feat.id}`,
    id: feat.id,
    entityType: 'feat',
    name: feat.name,
    edition: feat.edition,
    source: feat.source,
    subtitle,
    searchText,
    tagsText: [feat.category, categoryLabel, feat.prerequisite ?? ''].filter(Boolean).join(' '),
    snippet: buildSnippet(searchText),
    category: feat.category,
  };
}

function itemToDoc(item: CompendiumItem): IndexedDocument {
  const raritySuffix = item.rarity !== 'none' ? ` • ${formatEnumLabel(item.rarity)}` : '';
  const subtitle = `${formatEnumLabel(item.type)}${raritySuffix}`;
  const searchText = extractEntryText(item.entries);

  return {
    docKey: `item:${item.id}`,
    id: item.id,
    entityType: 'item',
    name: item.name,
    edition: item.edition,
    source: item.source,
    subtitle,
    searchText,
    tagsText: [
      item.type,
      item.rarity,
      ...(item.weapon?.properties ?? []),
      item.weapon?.mastery ?? '',
    ]
      .filter(Boolean)
      .join(' '),
    snippet: buildSnippet(searchText),
    itemType: item.type,
    rarity: item.rarity,
  };
}

function ruleToDoc(rule: CompendiumRule): IndexedDocument {
  const subtitle = `Rule • ${capitalize(rule.category)}`;
  const searchText = extractEntryText(rule.entries);

  return {
    docKey: `rule:${rule.id}`,
    id: rule.id,
    entityType: 'rule',
    name: rule.name,
    edition: rule.edition,
    source: rule.source,
    subtitle,
    searchText,
    tagsText: rule.category,
    snippet: buildSnippet(searchText),
    category: rule.category,
  };
}

function matchesFilters(doc: IndexedDocument, filters?: SearchFilters): boolean {
  if (!filters) {
    return true;
  }

  if (filters.edition && filters.edition !== 'all' && doc.edition !== filters.edition) {
    return false;
  }

  if (
    filters.entityTypes &&
    filters.entityTypes.length > 0 &&
    !filters.entityTypes.includes(doc.entityType)
  ) {
    return false;
  }

  if (
    filters.spellLevel !== undefined &&
    (doc.entityType !== 'spell' || doc.spellLevel !== filters.spellLevel)
  ) {
    return false;
  }

  if (
    filters.source !== undefined &&
    filters.source.trim() !== '' &&
    doc.source.trim().toLowerCase() !== filters.source.trim().toLowerCase()
  ) {
    return false;
  }

  if (
    filters.school !== undefined &&
    (doc.entityType !== 'spell' || doc.school !== filters.school)
  ) {
    return false;
  }

  if (filters.className !== undefined && filters.className.trim() !== '') {
    const targetClass = filters.className.trim().toLowerCase();
    const hasClass =
      doc.classes?.some((cls) => cls.toLowerCase() === targetClass) ?? false;
    if (!hasClass) {
      return false;
    }
  }

  if (
    filters.itemType !== undefined &&
    (doc.entityType !== 'item' || doc.itemType !== filters.itemType)
  ) {
    return false;
  }

  if (
    filters.rarity !== undefined &&
    (doc.entityType !== 'item' || doc.rarity !== filters.rarity)
  ) {
    return false;
  }

  return true;
}

function toSearchResultItem(
  doc: IndexedDocument,
  score: number,
): SearchResultItem {
  return {
    id: doc.id,
    entityType: doc.entityType,
    name: doc.name,
    source: doc.source,
    edition: doc.edition,
    subtitle: doc.subtitle,
    score,
    snippet: doc.snippet,
    level: doc.spellLevel,
    school: doc.school,
    category: doc.category,
    itemType: doc.itemType,
    rarity: doc.rarity,
  };
}

/**
 * In-memory MiniSearch wrapper over all 8 `dnd_compendium` entity tables.
 * Supports prefix + fuzzy full-text search, AND->OR fallback, and structured filtering.
 */
export class CompendiumSearchIndex {
  private miniSearch: MiniSearch<IndexedDocument>;
  private documents: IndexedDocument[] = [];
  private docByKey = new Map<string, IndexedDocument>();

  constructor() {
    this.miniSearch = this.createMiniSearch();
  }

  private createMiniSearch(): MiniSearch<IndexedDocument> {
    return new MiniSearch<IndexedDocument>({
      idField: 'docKey',
      fields: INDEXED_FIELDS,
      storeFields: STORED_FIELDS,
      searchOptions: {
        boost: DEFAULT_BOOST,
      },
    });
  }

  /**
   * Reads all 8 entity tables from `db` and rebuilds the MiniSearch index.
   * Returns the total number of indexed documents.
   */
  async buildFromDatabase(db: CompendiumDB): Promise<number> {
    const [
      spells,
      classes,
      subclasses,
      species,
      backgrounds,
      feats,
      items,
      rules,
    ] = await Promise.all([
      db.spells.toArray(),
      db.classes.toArray(),
      db.subclasses.toArray(),
      db.species.toArray(),
      db.backgrounds.toArray(),
      db.feats.toArray(),
      db.items.toArray(),
      db.rules.toArray(),
    ]);

    const rawDocs: IndexedDocument[] = [
      ...spells.map(spellToDoc),
      ...classes.map(classToDoc),
      ...subclasses.map(subclassToDoc),
      ...species.map(speciesToDoc),
      ...backgrounds.map(backgroundToDoc),
      ...feats.map(featToDoc),
      ...items.map(itemToDoc),
      ...rules.map(ruleToDoc),
    ];

    rawDocs.sort((a, b) => {
      const nameCmp = a.name.localeCompare(b.name);
      if (nameCmp !== 0) {
        return nameCmp;
      }
      const editionCmp = a.edition.localeCompare(b.edition);
      if (editionCmp !== 0) {
        return editionCmp;
      }
      return a.docKey.localeCompare(b.docKey);
    });

    const nextMap = new Map<string, IndexedDocument>();
    const docs: IndexedDocument[] = [];
    for (const doc of rawDocs) {
      if (nextMap.has(doc.docKey)) {
        continue;
      }
      nextMap.set(doc.docKey, doc);
      docs.push(doc);
    }

    const nextMiniSearch = this.createMiniSearch();
    nextMiniSearch.addAll(docs);

    this.miniSearch = nextMiniSearch;
    this.documents = docs;
    this.docByKey = nextMap;

    return docs.length;
  }

  get totalIndexed(): number {
    return this.documents.length;
  }

  /**
   * Searches indexed compendium entities with optional structured filters.
   * When `query` is empty/whitespace, returns filtered entities sorted alphabetically.
   */
  search(
    query: string,
    filters?: SearchFilters,
  ): { results: SearchResultItem[]; totalMatches: number; totalIndexed: number } {
    const limit = filters?.limit ?? 50;
    const totalIndexed = this.documents.length;
    const trimmed = query.trim();

    if (!trimmed) {
      const browsed: SearchResultItem[] = [];
      let totalMatches = 0;
      for (const doc of this.documents) {
        if (matchesFilters(doc, filters)) {
          totalMatches += 1;
          if (browsed.length < limit) {
            browsed.push(toSearchResultItem(doc, 1));
          }
        }
      }
      return { results: browsed, totalMatches, totalIndexed };
    }

    const filterFn = (result: SearchResult): boolean => {
      const doc = this.docByKey.get(String(result.id));
      if (!doc) {
        return false;
      }
      return matchesFilters(doc, filters);
    };

    const baseSearchOptions = {
      prefix: true,
      fuzzy: (term: string) => (term.length >= 4 ? 0.2 : false),
      boost: DEFAULT_BOOST,
      filter: filterFn,
    };

    let rawResults = this.miniSearch.search(trimmed, {
      ...baseSearchOptions,
      combineWith: 'AND',
    });

    // Secondary fuzzy tolerance pass for 2-character typos (e.g. "firbal" -> "Fireball"),
    // still requiring ALL query tokens (`AND`).
    if (rawResults.length === 0) {
      rawResults = this.miniSearch.search(trimmed, {
        ...baseSearchOptions,
        fuzzy: (term: string) => (term.length >= 4 ? 0.35 : false),
        combineWith: 'AND',
      });
    }

    // Space-separated multi-word queries (e.g. "fireball xyznonexistent"): fall back to OR
    // strictly on title/tags for meaningful tokens (>= 3 chars), never splitting single
    // hyphenated tokens like "zzqa-no-match-20261209" into common description stopwords.
    if (rawResults.length === 0 && /\s/.test(trimmed)) {
      const meaningfulWords = trimmed
        .split(/\s+/)
        .map((w) => w.replace(/[^a-zA-Z0-9']/g, ''))
        .filter((w) => w.length >= 3);
      if (meaningfulWords.length > 0) {
        rawResults = this.miniSearch.search(meaningfulWords.join(' '), {
          fields: ['name', 'tagsText'],
          prefix: true,
          fuzzy: (term: string) => (term.length >= 4 ? 0.2 : false),
          boost: DEFAULT_BOOST,
          filter: filterFn,
          combineWith: 'OR',
        });
      }
    }

    const results: SearchResultItem[] = [];
    let totalMatches = 0;
    for (const hit of rawResults) {
      const doc = this.docByKey.get(String(hit.id));
      if (!doc) {
        continue;
      }
      totalMatches += 1;
      if (results.length < limit) {
        results.push(toSearchResultItem(doc, hit.score));
      }
    }

    return { results, totalMatches, totalIndexed };
  }
}
