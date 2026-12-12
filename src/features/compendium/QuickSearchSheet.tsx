import * as React from 'react';
import { ChevronRight, Loader2, Search, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Drawer,
  DrawerBody,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer';
import { Input } from '@/components/ui/input';
import { compendiumClient } from '@/db/compendiumClient';
import type { CompendiumEntityType, Edition, SearchResultItem } from '@/db/schemas';
import { useAppStore } from '@/store/appStore';

export interface QuickSearchSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  preferredEdition?: Edition;
}

const TYPE_LABELS: Record<CompendiumEntityType, string> = {
  spell: 'Spell',
  class: 'Class',
  subclass: 'Subclass',
  species: 'Species',
  background: 'Background',
  feat: 'Feat',
  item: 'Item',
  rule: 'Rule',
};

export function QuickSearchSheet({
  open,
  onOpenChange,
  preferredEdition,
}: QuickSearchSheetProps): React.JSX.Element {
  const openEntityPreview = useAppStore((s) => s.openEntityPreview);
  const [query, setQuery] = React.useState('');
  const [editionOnly, setEditionOnly] = React.useState<boolean>(Boolean(preferredEdition));
  const [results, setResults] = React.useState<SearchResultItem[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [activeIndex, setActiveIndex] = React.useState(0);
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (!open) {
      setQuery('');
      setActiveIndex(0);
      return;
    }
    setEditionOnly(Boolean(preferredEdition));
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 50);
    return () => window.clearTimeout(timer);
  }, [open, preferredEdition]);

  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setLoading(true);
      compendiumClient
        .search(query, {
          edition: editionOnly && preferredEdition ? preferredEdition : 'all',
          limit: 20,
        })
        .then((res) => {
          if (!cancelled) {
            setResults(res.results);
            setActiveIndex(0);
          }
        })
        .catch(() => {
          if (!cancelled) setResults([]);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 80);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [editionOnly, open, preferredEdition, query]);

  const handleSelect = (item: SearchResultItem): void => {
    onOpenChange(false);
    openEntityPreview(item.entityType, item.id);
  };

  const handleInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => (results.length > 0 ? (prev + 1) % results.length : 0));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) =>
        results.length > 0 ? (prev - 1 + results.length) % results.length : 0,
      );
    } else if (event.key === 'Enter' && results[activeIndex]) {
      event.preventDefault();
      handleSelect(results[activeIndex]!);
    }
  };

  return (
    <Drawer direction="top" open={open} onOpenChange={onOpenChange}>
      <DrawerContent
        desktopCenter
        className="md:top-[12vh] md:bottom-auto md:my-0 md:max-h-[76dvh] md:max-w-2xl"
      >
        <DrawerHeader>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Search className="h-4 w-4 text-[var(--fantasy-gold)]" />
              <DrawerTitle className="text-base">Quick Compendium Search</DrawerTitle>
            </div>
            <div className="flex items-center gap-1.5">
              {preferredEdition ? (
                <button
                  type="button"
                  aria-pressed={editionOnly}
                  onClick={() => setEditionOnly((prev) => !prev)}
                  className="fantasy-chip min-h-[32px] px-2.5 text-[10px]"
                >
                  {editionOnly ? `${preferredEdition} Only` : 'All Editions'}
                </button>
              ) : null}
              <DrawerClose asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Close Quick Search"
                  className="shrink-0 text-[var(--fantasy-muted)] hover:text-foreground"
                >
                  <X className="h-5 w-5" />
                </Button>
              </DrawerClose>
            </div>
          </div>
          <DrawerDescription className="sr-only">
            Search spells, rules, conditions, feats, and items from anywhere
          </DrawerDescription>
        </DrawerHeader>

        <DrawerBody className="space-y-3">
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--fantasy-muted)]"
            />
            <Input
              ref={inputRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleInputKeyDown}
              placeholder="Jump to spell, condition, item, feat, rule..."
              aria-label="Quick search compendium"
              className="min-h-[44px] pl-9 pr-11 text-base"
            />
            {query.length > 0 ? (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear quick search"
                className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center text-[var(--fantasy-muted)] hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            ) : null}
          </div>

          {loading && results.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-6 text-xs text-[var(--fantasy-muted)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--fantasy-gold)]" />
              <span>Searching...</span>
            </div>
          ) : results.length === 0 ? (
            <p className="py-6 text-center text-xs text-[var(--fantasy-muted)]">
              No matching compendium entries found.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {results.map((item, idx) => (
                <li key={`${item.entityType}-${item.id}`}>
                  <button
                    type="button"
                    onClick={() => handleSelect(item)}
                    className={`fantasy-card fantasy-card-compact flex min-h-[48px] w-full items-center justify-between gap-2 rounded-[3px] px-3 py-2 text-left transition-colors ${
                      idx === activeIndex
                        ? 'border-[var(--fantasy-accent)] bg-white/5'
                        : 'hover:border-[var(--fantasy-accent)]/70'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-fantasy truncate text-sm font-bold text-[var(--fantasy-gold)]">
                          {item.name}
                        </span>
                        <Badge variant={item.entityType} className="text-[10px]">
                          {TYPE_LABELS[item.entityType]}
                        </Badge>
                        <Badge
                          variant={item.edition === '2024' ? 'edition2024' : 'edition2014'}
                          className="text-[10px]"
                        >
                          {item.edition}
                        </Badge>
                        <Badge variant="outline" className="text-[10px]">
                          {item.source}
                        </Badge>
                      </div>
                      {item.subtitle ? (
                        <p className="truncate text-xs text-[var(--fantasy-muted)]">
                          {item.subtitle}
                        </p>
                      ) : null}
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-[var(--fantasy-muted)]" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </DrawerBody>
      </DrawerContent>
    </Drawer>
  );
}
