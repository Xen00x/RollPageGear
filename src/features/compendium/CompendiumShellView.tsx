import * as React from 'react';
import { BookOpen, ChevronDown, ChevronRight, Database, Loader2, Search, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { compendiumClient } from '@/db/compendiumClient';
import { compendiumDb } from '@/db/compendiumDb';
import type {
  CompendiumEntityType,
  ItemRarity,
  ItemType,
  SearchResultItem,
} from '@/db/schemas';
import { cn } from '@/lib/utils';
import { useAppStore, type EditionFilter } from '@/store/appStore';

interface CategoryOption {
  id: 'all' | CompendiumEntityType;
  label: string;
}

const PAGE_SIZE = 80;

const CATEGORIES: CategoryOption[] = [
  { id: 'all', label: 'All' },
  { id: 'spell', label: 'Spells' },
  { id: 'class', label: 'Classes' },
  { id: 'subclass', label: 'Subclasses' },
  { id: 'species', label: 'Species' },
  { id: 'background', label: 'Backgrounds' },
  { id: 'feat', label: 'Feats' },
  { id: 'item', label: 'Items' },
  { id: 'rule', label: 'Rules' },
];

const EDITION_OPTIONS: { id: EditionFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: '2024', label: '2024 Rules' },
  { id: '2014', label: '2014 Rules' },
];

const SPELL_LEVEL_CHIPS: { value: number | undefined; label: string }[] = [
  { value: undefined, label: 'All Levels' },
  { value: 0, label: 'Cantrip' },
  { value: 1, label: '1st' },
  { value: 2, label: '2nd' },
  { value: 3, label: '3rd' },
  { value: 4, label: '4th' },
  { value: 5, label: '5th' },
  { value: 6, label: '6th' },
  { value: 7, label: '7th' },
  { value: 8, label: '8th' },
  { value: 9, label: '9th' },
];

const ITEM_TYPE_CHIPS: { value: ItemType | undefined; label: string }[] = [
  { value: undefined, label: 'All' },
  { value: 'weapon', label: 'Weapons' },
  { value: 'armor', label: 'Armor' },
  { value: 'shield', label: 'Shields' },
  { value: 'potion', label: 'Potions' },
  { value: 'wondrous', label: 'Wondrous' },
  { value: 'gear', label: 'Gear' },
];

const ITEM_RARITY_CHIPS: { value: ItemRarity | undefined; label: string }[] = [
  { value: undefined, label: 'Any Rarity' },
  { value: 'common', label: 'Common' },
  { value: 'uncommon', label: 'Uncommon' },
  { value: 'rare', label: 'Rare' },
  { value: 'veryRare', label: 'Very Rare' },
  { value: 'legendary', label: 'Legendary' },
  { value: 'artifact', label: 'Artifact' },
];

const BASE_SPELL_CLASSES = [
  'Bard',
  'Cleric',
  'Druid',
  'Paladin',
  'Ranger',
  'Sorcerer',
  'Warlock',
  'Wizard',
] as const;

const TYPE_LABEL_MAP: Record<CompendiumEntityType, string> = {
  spell: 'Spell',
  class: 'Class',
  subclass: 'Subclass',
  species: 'Species',
  background: 'Background',
  feat: 'Feat',
  item: 'Item',
  rule: 'Rule',
};

interface SearchSnapshot {
  filterBaseKey: string;
  results: SearchResultItem[];
  totalMatches: number;
  totalIndexed: number;
}

export function CompendiumShellView(): React.JSX.Element {
  const editionFilter = useAppStore((s) => s.editionFilter);
  const setEditionFilter = useAppStore((s) => s.setEditionFilter);
  const syncStatus = useAppStore((s) => s.syncStatus);
  const syncError = useAppStore((s) => s.syncError);
  const openEntityPreview = useAppStore((s) => s.openEntityPreview);
  const setCompendiumSourceOpen = useAppStore((s) => s.setCompendiumSourceOpen);
  const compendiumRevision = useAppStore((s) => s.compendiumRevision);

  const [query, setQuery] = React.useState('');
  const [debouncedQuery, setDebouncedQuery] = React.useState('');
  const [selectedCategory, setSelectedCategory] = React.useState<'all' | CompendiumEntityType>('all');
  const [sourceFilter, setSourceFilter] = React.useState<string>('');
  const [availableSources, setAvailableSources] = React.useState<string[]>([]);
  const [availableSpellClasses, setAvailableSpellClasses] = React.useState<string[]>([
    ...BASE_SPELL_CLASSES,
  ]);
  const [spellLevelFilter, setSpellLevelFilter] = React.useState<number | undefined>(undefined);
  const [spellClassFilter, setSpellClassFilter] = React.useState<string>('');
  const [itemTypeFilter, setItemTypeFilter] = React.useState<ItemType | undefined>(undefined);
  const [itemRarityFilter, setItemRarityFilter] = React.useState<ItemRarity | undefined>(undefined);
  const [visibleLimit, setVisibleLimit] = React.useState<number>(PAGE_SIZE);

  React.useEffect(() => {
    if (syncStatus === 'syncing' || syncStatus === 'idle') return;
    let cancelled = false;
    void Promise.all([
      compendiumDb.spells.toArray(),
      compendiumDb.classes.toArray(),
      compendiumDb.subclasses.toArray(),
      compendiumDb.items.toArray(),
      compendiumDb.feats.toArray(),
    ])
      .then(([spells, classes, subclasses, items, feats]) => {
        if (cancelled) return;
        const srcSet = new Set<string>();
        const spellClsSet = new Set<string>(BASE_SPELL_CLASSES);
        for (const list of [spells, classes, subclasses, items, feats]) {
          for (const rec of list) {
            if (rec.source && rec.source.trim().length > 0) {
              srcSet.add(rec.source.trim());
            }
          }
        }
        for (const sp of spells) {
          for (const cls of sp.classes) {
            if (cls.trim().length > 0) spellClsSet.add(cls.trim());
          }
        }
        const sortedSources = Array.from(srcSet).sort((a, b) => a.localeCompare(b));
        setAvailableSources(sortedSources);
        setAvailableSpellClasses(Array.from(spellClsSet).sort((a, b) => a.localeCompare(b)));
        setSourceFilter((prev) => (prev && !srcSet.has(prev) ? '' : prev));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [compendiumRevision, syncStatus]);

  const [snapshot, setSnapshot] = React.useState<SearchSnapshot | null>(null);
  const [isFetchingMore, setIsFetchingMore] = React.useState(false);
  const [searchError, setSearchError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (query === debouncedQuery) return;
    const timerId = window.setTimeout(() => {
      setDebouncedQuery(query);
      setVisibleLimit(PAGE_SIZE);
    }, 100);

    return () => window.clearTimeout(timerId);
  }, [query, debouncedQuery]);

  // Reset pagination whenever structured filters change
  React.useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [
    compendiumRevision,
    editionFilter,
    itemRarityFilter,
    itemTypeFilter,
    selectedCategory,
    sourceFilter,
    spellClassFilter,
    spellLevelFilter,
  ]);

  const activeFilterBaseKey = React.useMemo(
    () =>
      [
        compendiumRevision,
        debouncedQuery,
        editionFilter,
        sourceFilter,
        selectedCategory,
        selectedCategory === 'spell' ? String(spellLevelFilter ?? '') : '',
        selectedCategory === 'spell' ? spellClassFilter : '',
        selectedCategory === 'item' ? String(itemTypeFilter ?? '') : '',
        selectedCategory === 'item' ? String(itemRarityFilter ?? '') : '',
      ].join('|'),
    [
      compendiumRevision,
      debouncedQuery,
      editionFilter,
      itemRarityFilter,
      itemTypeFilter,
      selectedCategory,
      sourceFilter,
      spellClassFilter,
      spellLevelFilter,
    ],
  );

  React.useEffect(() => {
    if (syncStatus === 'syncing' || syncStatus === 'idle') {
      return;
    }

    let cancelled = false;
    setIsFetchingMore(true);
    setSearchError(null);

    compendiumClient
      .search(debouncedQuery, {
        edition: editionFilter,
        source: sourceFilter || undefined,
        entityTypes: selectedCategory === 'all' ? undefined : [selectedCategory],
        spellLevel: selectedCategory === 'spell' ? spellLevelFilter : undefined,
        className: selectedCategory === 'spell' && spellClassFilter ? spellClassFilter : undefined,
        itemType: selectedCategory === 'item' ? itemTypeFilter : undefined,
        rarity: selectedCategory === 'item' ? itemRarityFilter : undefined,
        limit: visibleLimit,
      })
      .then((response) => {
        if (cancelled) return;
        setSnapshot({
          filterBaseKey: activeFilterBaseKey,
          results: response.results,
          totalMatches: response.totalMatches,
          totalIndexed: response.totalIndexed,
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : 'Search failed';
        setSearchError(message);
      })
      .finally(() => {
        if (!cancelled) {
          setIsFetchingMore(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    activeFilterBaseKey,
    debouncedQuery,
    editionFilter,
    itemRarityFilter,
    itemTypeFilter,
    selectedCategory,
    sourceFilter,
    spellClassFilter,
    spellLevelFilter,
    syncStatus,
    visibleLimit,
  ]);

  const isQueryPending = query !== debouncedQuery;
  const isFilterRefreshing =
    syncStatus === 'syncing' ||
    syncStatus === 'idle' ||
    isQueryPending ||
    (snapshot?.filterBaseKey !== activeFilterBaseKey && !searchError);

  const results =
    snapshot?.filterBaseKey === activeFilterBaseKey ? snapshot.results : [];
  const totalMatches =
    snapshot?.filterBaseKey === activeFilterBaseKey ? snapshot.totalMatches : 0;
  const totalIndexed = snapshot?.totalIndexed ?? 0;
  const remainingMatches = Math.max(0, totalMatches - results.length);

  return (
    <div className="space-y-3">
      <div className="space-y-2.5">
        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--fantasy-muted)]"
          />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search spells, classes, items, rules..."
            aria-label="Search compendium"
            className="rounded-[2px] pl-9 pr-11 text-base"
          />
          {query.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setDebouncedQuery('');
                setVisibleLimit(PAGE_SIZE);
              }}
              aria-label="Clear search"
              className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-[2px] text-[var(--fantasy-muted)] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)]"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>

        {/* Unified Edition Filter (consistent font & casing across all states) */}
        <div
          role="group"
          aria-label="Edition Filter"
          className="fantasy-card fantasy-card-compact grid grid-cols-3 gap-1 rounded-[3px] p-1"
        >
          {EDITION_OPTIONS.map((option) => {
            const active = editionFilter === option.id;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={active}
                onClick={() => setEditionFilter(option.id)}
                className={cn(
                  'font-fantasy min-h-[40px] rounded-[2px] border px-2 py-1.5 text-xs font-semibold uppercase tracking-wider transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)] touch-manipulation',
                  active
                    ? 'border-[var(--fantasy-accent)] bg-[var(--fantasy-btn-mid)] text-[var(--fantasy-btn-text)] shadow-[inset_0_1px_0_rgba(255,244,214,0.18)]'
                    : 'border-transparent text-[var(--fantasy-muted)] hover:bg-white/5 hover:text-foreground',
                )}
              >
                {option.label}
              </button>
            );
          })}
        </div>

        {/* Category Strip with edge scroll gradient cue */}
        <div className="relative -mx-3">
          <div
            role="group"
            aria-label="Compendium Categories"
            className="no-scrollbar flex gap-1.5 overflow-x-auto px-3 pr-8 pb-0.5"
          >
            {CATEGORIES.map((category) => {
              const active = selectedCategory === category.id;
              return (
                <button
                  key={category.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedCategory(category.id)}
                  className="fantasy-chip min-h-[40px] shrink-0 px-3.5 py-1.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)] touch-manipulation"
                >
                  {category.label}
                </button>
              );
            })}
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-[var(--dnd-bg)] to-transparent"
          />
        </div>

        {selectedCategory === 'spell' ? (
          <div className="space-y-2">
            <div className="relative -mx-3">
              <div
                role="group"
                aria-label="Filter by spell level"
                className="no-scrollbar flex gap-1.5 overflow-x-auto px-3 pr-8 pb-0.5"
              >
                {SPELL_LEVEL_CHIPS.map((chip) => {
                  const active = spellLevelFilter === chip.value;
                  return (
                    <button
                      key={chip.label}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSpellLevelFilter(chip.value)}
                      className="fantasy-chip min-h-[38px] shrink-0 px-3 py-1 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)] touch-manipulation"
                    >
                      {chip.label}
                    </button>
                  );
                })}
              </div>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-[var(--dnd-bg)] to-transparent"
              />
            </div>
            <div className="relative -mx-3">
              <div
                role="group"
                aria-label="Filter by spell class"
                className="no-scrollbar flex gap-1.5 overflow-x-auto px-3 pr-8 pb-0.5"
              >
                <button
                  type="button"
                  aria-pressed={spellClassFilter === ''}
                  onClick={() => setSpellClassFilter('')}
                  className="fantasy-chip min-h-[34px] shrink-0 px-2.5 py-1 text-[11px] touch-manipulation"
                >
                  All Classes
                </button>
                {availableSpellClasses.map((clsName) => (
                  <button
                    key={clsName}
                    type="button"
                    aria-pressed={spellClassFilter === clsName}
                    onClick={() =>
                      setSpellClassFilter((prev) => (prev === clsName ? '' : clsName))
                    }
                    className="fantasy-chip min-h-[34px] shrink-0 px-2.5 py-1 text-[11px] touch-manipulation"
                  >
                    {clsName}
                  </button>
                ))}
              </div>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-[var(--dnd-bg)] to-transparent"
              />
            </div>
          </div>
        ) : null}

        {selectedCategory === 'item' ? (
          <div className="space-y-2">
            <div className="relative -mx-3">
              <div
                role="group"
                aria-label="Filter by item type"
                className="no-scrollbar flex gap-1.5 overflow-x-auto px-3 pr-8 pb-0.5"
              >
                {ITEM_TYPE_CHIPS.map((chip) => {
                  const active = itemTypeFilter === chip.value;
                  return (
                    <button
                      key={chip.label}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setItemTypeFilter(chip.value)}
                      className="fantasy-chip min-h-[38px] shrink-0 px-3 py-1 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)] touch-manipulation"
                    >
                      {chip.label}
                    </button>
                  );
                })}
              </div>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-[var(--dnd-bg)] to-transparent"
              />
            </div>
            <div className="relative -mx-3">
              <div
                role="group"
                aria-label="Filter by item rarity"
                className="no-scrollbar flex gap-1.5 overflow-x-auto px-3 pr-8 pb-0.5"
              >
                {ITEM_RARITY_CHIPS.map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    aria-pressed={itemRarityFilter === chip.value}
                    onClick={() => setItemRarityFilter(chip.value)}
                    className="fantasy-chip min-h-[34px] shrink-0 px-2.5 py-1 text-[11px] touch-manipulation"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-[var(--dnd-bg)] to-transparent"
              />
            </div>
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--fantasy-muted)]">
        <div role="status" aria-live="polite" className="flex min-w-0 flex-1 items-center gap-2">
          {syncStatus === 'syncing' ? (
            <span className="inline-flex items-center gap-1.5 text-[var(--fantasy-gold)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Indexing compendium...</span>
            </span>
          ) : isFilterRefreshing ? (
            <span className="inline-flex items-center gap-1.5 text-[var(--fantasy-gold)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Updating results...</span>
            </span>
          ) : (
            <span className="truncate">
              {totalMatches === 0
                ? `Found: 0 matches${totalIndexed > 0 ? ` (${totalIndexed.toLocaleString()} in library)` : ''}`
                : results.length < totalMatches
                  ? `Showing ${results.length} of ${totalMatches.toLocaleString()} matches (${totalIndexed.toLocaleString()} in library)`
                  : `Showing ${totalMatches.toLocaleString()} of ${totalMatches.toLocaleString()} matches${totalIndexed > 0 ? ` (${totalIndexed.toLocaleString()} in library)` : ''}`}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {availableSources.length > 1 ? (
            <select
              aria-label="Filter by source book"
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="h-[36px] max-w-[140px] rounded-[2px] border border-[var(--fantasy-border-outer)] bg-[var(--fantasy-surface)] px-2 text-[11px] font-semibold text-foreground"
            >
              <option value="">All Books</option>
              {availableSources.map((src) => (
                <option key={src} value={src}>
                  {src}
                </option>
              ))}
            </select>
          ) : null}
          <button
            type="button"
            onClick={() => setCompendiumSourceOpen(true)}
            className="fantasy-btn-iron inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-[2px] px-2.5 text-[11px] font-bold touch-manipulation"
          >
            <Database className="h-3.5 w-3.5 text-[var(--fantasy-gold)]" />
            <span>Sources</span>
          </button>
        </div>
      </div>

      {syncStatus === 'error' ? (
        <Card className="border-red-500/45 bg-red-950/30 p-4 text-sm text-red-200">
          Failed to sync compendium: {syncError ?? 'unknown error'}.
        </Card>
      ) : null}

      {searchError ? (
        <Card className="border-red-500/45 bg-red-950/30 p-4 text-sm text-red-200">
          Search error: {searchError}
        </Card>
      ) : null}

      {isFilterRefreshing ? (
        <Card className="flex flex-col items-center gap-2 p-8 text-center">
          <Loader2 className="h-6 w-6 animate-spin text-[var(--fantasy-gold)]" />
          <p className="font-fantasy text-sm font-semibold text-[var(--fantasy-gold)]">
            {syncStatus === 'syncing'
              ? 'Loading local compendium into IndexedDB...'
              : 'Loading matching entries...'}
          </p>
        </Card>
      ) : results.length === 0 ? (
        <Card className="flex flex-col items-center gap-2 p-8 text-center">
          <BookOpen className="h-7 w-7 text-[var(--fantasy-muted)]" />
          <p className="font-fantasy text-sm font-semibold text-[var(--fantasy-gold)]">
            No Entries Found
          </p>
          <p className="text-xs text-[var(--fantasy-muted)]">
            Try adjusting your search query, rules edition, or category filter.
          </p>
        </Card>
      ) : (
        <div className="space-y-3 pb-2">
          <ul className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {results.map((item) => (
              <li key={`${item.entityType}-${item.id}`}>
                <button
                  type="button"
                  onClick={() => openEntityPreview(item.entityType, item.id)}
                  className="fantasy-card flex min-h-[60px] w-full items-center justify-between gap-3 rounded-[3px] px-3.5 py-2.5 text-left transition-all hover:border-[var(--fantasy-accent)] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)]"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-fantasy truncate text-sm font-bold text-[var(--fantasy-gold)]">
                        {item.name}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant={item.entityType}>
                        {TYPE_LABEL_MAP[item.entityType]}
                      </Badge>
                      <Badge
                        variant={
                          item.edition === '2024' ? 'edition2024' : 'edition2014'
                        }
                      >
                        {item.edition}
                      </Badge>
                      <Badge variant="outline">{item.source}</Badge>
                      {item.subtitle ? (
                        <span className="truncate text-xs text-[var(--fantasy-muted)]">
                          {item.subtitle}
                        </span>
                      ) : null}
                    </div>
                    {item.snippet ? (
                      <p className="line-clamp-2 text-xs text-[var(--fantasy-muted)]">
                        {item.snippet}
                      </p>
                    ) : null}
                  </div>
                  <ChevronRight
                    aria-hidden="true"
                    className="h-4 w-4 shrink-0 text-[var(--fantasy-muted)]"
                  />
                </button>
              </li>
            ))}
          </ul>

          {remainingMatches > 0 ? (
            <div className="flex flex-col gap-2 pt-1 sm:flex-row">
              <Button
                type="button"
                variant="secondary"
                disabled={isFetchingMore}
                onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
                className="fantasy-btn-iron min-h-[44px] flex-1 gap-2 rounded-[2px] text-xs font-bold"
              >
                {isFetchingMore ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ChevronDown className="h-4 w-4" />
                )}
                <span>
                  Load {Math.min(PAGE_SIZE, remainingMatches)} More ({results.length} / {totalMatches.toLocaleString()})
                </span>
              </Button>
              {remainingMatches > PAGE_SIZE ? (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={isFetchingMore}
                  onClick={() => setVisibleLimit(totalMatches)}
                  className="fantasy-btn-iron min-h-[44px] shrink-0 rounded-[2px] px-4 text-xs font-bold"
                >
                  Show All ({totalMatches.toLocaleString()})
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
