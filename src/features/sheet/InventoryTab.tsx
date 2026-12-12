import * as React from 'react';
import {
  Backpack,
  Check,
  ChevronDown,
  ChevronUp,
  Coins,
  GripVertical,
  Loader2,
  Minus,
  Plus,
  Search,
  Shield,
  Sparkles,
  Trash2,
  Weight,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Drawer,
  DrawerBody,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer';
import { Input } from '@/components/ui/input';
import { compendiumClient } from '@/db/compendiumClient';
import { compendiumDb } from '@/db/compendiumDb';
import { EmptyCharacterState } from '@/features/sheet/EmptyCharacterState';
import type {
  CharacterRecord,
  ItemRarity,
  ItemType,
  SearchResultItem,
} from '@/db/schemas';
import type { ActiveCharacterApi } from '@/features/sheet/useActiveCharacter';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/store/appStore';

export interface InventoryTabProps {
  api: ActiveCharacterApi;
}

type InventoryFilter = 'all' | 'equipped' | 'weaponsArmor' | 'gear';

const FILTER_OPTIONS: { id: InventoryFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'equipped', label: 'Equipped' },
  { id: 'weaponsArmor', label: 'Weapons & Armor' },
  { id: 'gear', label: 'Gear' },
];

const ITEM_TYPE_LABELS: Record<ItemType, string> = {
  weapon: 'Weapon',
  armor: 'Armor',
  shield: 'Shield',
  gear: 'Gear',
  potion: 'Potion',
  wondrous: 'Wondrous Item',
  ring: 'Ring',
  wand: 'Wand',
  tool: 'Tool',
  ammunition: 'Ammunition',
};

const ITEM_RARITY_LABELS: Record<ItemRarity, string> = {
  none: 'Common',
  common: 'Common',
  uncommon: 'Uncommon',
  rare: 'Rare',
  veryRare: 'Very Rare',
  legendary: 'Legendary',
  artifact: 'Artifact',
};

const WEAPON_ARMOR_TYPES = new Set<ItemType>(['weapon', 'armor', 'shield']);

type CurrencyKey = keyof CharacterRecord['state']['currency'];

const CURRENCY_FIELDS: { key: CurrencyKey; label: string; color: string }[] = [
  { key: 'pp', label: 'PP', color: 'text-slate-200' },
  { key: 'gp', label: 'GP', color: 'text-[var(--fantasy-gold)]' },
  { key: 'ep', label: 'EP', color: 'text-cyan-300' },
  { key: 'sp', label: 'SP', color: 'text-slate-300' },
  { key: 'cp', label: 'CP', color: 'text-orange-300' },
];

function formatWeight(weight: number): string {
  const rounded = Math.round(weight * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}` : rounded.toFixed(1);
}

const PICKER_TYPE_CHIPS: { value: ItemType | undefined; label: string }[] = [
  { value: undefined, label: 'All Types' },
  { value: 'weapon', label: 'Weapons' },
  { value: 'armor', label: 'Armor' },
  { value: 'shield', label: 'Shields' },
  { value: 'potion', label: 'Potions' },
  { value: 'wondrous', label: 'Wondrous' },
  { value: 'gear', label: 'Gear' },
];

const PICKER_RARITY_CHIPS: { value: ItemRarity | undefined; label: string }[] = [
  { value: undefined, label: 'Any Rarity' },
  { value: 'common', label: 'Common' },
  { value: 'uncommon', label: 'Uncommon' },
  { value: 'rare', label: 'Rare' },
  { value: 'veryRare', label: 'Very Rare' },
  { value: 'legendary', label: 'Legendary' },
];

type CurrencyMode = 'set' | 'add' | 'spend';

export function InventoryTab({ api }: InventoryTabProps): React.JSX.Element {
  const { character, ctx, sheet, isLoading } = api;
  const openEntityPreview = useAppStore((s) => s.openEntityPreview);

  const [filter, setFilter] = React.useState<InventoryFilter>('all');
  const [gearFeedback, setGearFeedback] = React.useState<{
    message: string;
    isError: boolean;
  } | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = React.useState<string | null>(null);
  const [isCurrencyOpen, setIsCurrencyOpen] = React.useState(false);
  const [currencyMode, setCurrencyMode] = React.useState<CurrencyMode>('set');
  const [currencyDraft, setCurrencyDraft] = React.useState<Record<CurrencyKey, string>>({
    pp: '0',
    gp: '0',
    ep: '0',
    sp: '0',
    cp: '0',
  });
  const [isSavingCurrency, setIsSavingCurrency] = React.useState(false);

  const [isPickerOpen, setIsPickerOpen] = React.useState(false);
  const [pickerQuery, setPickerQuery] = React.useState('');
  const [debouncedPickerQuery, setDebouncedPickerQuery] = React.useState('');
  const [pickerTypeFilter, setPickerTypeFilter] = React.useState<ItemType | undefined>(undefined);
  const [pickerRarityFilter, setPickerRarityFilter] = React.useState<ItemRarity | undefined>(undefined);
  const [pickerResults, setPickerResults] = React.useState<SearchResultItem[]>([]);
  const [isSearchingItems, setIsSearchingItems] = React.useState(false);
  const [addingItemId, setAddingItemId] = React.useState<string | null>(null);
  const [addedNotice, setAddedNotice] = React.useState<string | null>(null);

  const [isCustomItemOpen, setIsCustomItemOpen] = React.useState(false);
  const [customName, setCustomName] = React.useState('');
  const [customType, setCustomType] = React.useState<ItemType>('gear');
  const [customWeight, setCustomWeight] = React.useState('1');
  const [customQty, setCustomQty] = React.useState('1');
  const [customNotes, setCustomNotes] = React.useState('');

  type DragGearItem = { kind: 'inventory' | 'custom'; id: string; equipped: boolean };
  const [draggingGear, setDraggingGear] = React.useState<DragGearItem | null>(null);
  const [dragOverCardKey, setDragOverCardKey] = React.useState<string | null>(null);
  const [dragOverSection, setDragOverSection] = React.useState<'equipped' | 'unequipped' | null>(null);
  const touchDragRef = React.useRef<{
    item: DragGearItem;
    overCardKey: string | null;
    overSection: 'equipped' | 'unequipped' | null;
  } | null>(null);

  React.useEffect(() => {
    if (!gearFeedback) return;
    const timer = window.setTimeout(() => setGearFeedback(null), 4500);
    return () => window.clearTimeout(timer);
  }, [gearFeedback]);

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedPickerQuery(pickerQuery);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [pickerQuery]);

  React.useEffect(() => {
    if (!isPickerOpen || !character) return;
    let cancelled = false;
    setIsSearchingItems(true);

    compendiumClient
      .search(debouncedPickerQuery, {
        entityTypes: ['item'],
        edition: character.edition,
        itemType: pickerTypeFilter,
        rarity: pickerRarityFilter,
        limit: 80,
      })
      .then((res) => {
        if (!cancelled) {
          setPickerResults(res.results);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPickerResults([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsSearchingItems(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [character, debouncedPickerQuery, isPickerOpen, pickerRarityFilter, pickerTypeFilter]);

  React.useEffect(() => {
    if (!addedNotice) return;
    const timer = window.setTimeout(() => setAddedNotice(null), 2400);
    return () => window.clearTimeout(timer);
  }, [addedNotice]);

  if (!character || !sheet) {
    return (
      <EmptyCharacterState
        isLoading={isLoading}
        loadingTitle="Loading Gear..."
        loadingDescription="Calculating encumbrance, currency, and attuned equipment."
        hasCharacters={api.characters.length > 0}
      />
    );
  }

  const attunedCount = sheet.attunement.used;
  const maxAttunement = sheet.attunement.max;

  const encumbranceIgnored = Boolean(sheet.encumbrance.ignored);
  const weightPercent =
    sheet.encumbrance.carryCapacity > 0
      ? Math.min(
          100,
          Math.round(
            (sheet.encumbrance.totalWeight / sheet.encumbrance.carryCapacity) * 100,
          ),
        )
      : 0;
  const isOverEncumbered =
    !encumbranceIgnored &&
    sheet.encumbrance.totalWeight > sheet.encumbrance.carryCapacity;

  const filteredInventory = character.choices.inventory.filter((entry) => {
    const compItem = entry.itemId ? ctx.items[entry.itemId] : undefined;
    switch (filter) {
      case 'all':
        return true;
      case 'equipped':
        return entry.equipped;
      case 'weaponsArmor':
        return compItem ? WEAPON_ARMOR_TYPES.has(compItem.type) : false;
      case 'gear':
        return compItem ? !WEAPON_ARMOR_TYPES.has(compItem.type) : true;
    }
  });

  const filteredCustomItems = character.custom.items.filter((item) => {
    switch (filter) {
      case 'all':
        return true;
      case 'equipped':
        return item.equipped;
      case 'weaponsArmor':
        return WEAPON_ARMOR_TYPES.has(item.type);
      case 'gear':
        return !WEAPON_ARMOR_TYPES.has(item.type);
    }
  });

  const equippedInventory = filteredInventory.filter((e) => e.equipped);
  const unequippedInventory = filteredInventory.filter((e) => !e.equipped);
  const equippedCustomItems = filteredCustomItems.filter((i) => i.equipped);
  const unequippedCustomItems = filteredCustomItems.filter((i) => !i.equipped);

  const equippedTotalCount = equippedInventory.length + equippedCustomItems.length;
  const unequippedTotalCount = unequippedInventory.length + unequippedCustomItems.length;

  const clearDragState = (): void => {
    setDraggingGear(null);
    setDragOverCardKey(null);
    setDragOverSection(null);
    touchDragRef.current = null;
  };

  const commitGearDrop = async (
    source: DragGearItem,
    targetKind: 'inventory' | 'custom' | null,
    targetId: string | null,
    targetEquipped: boolean,
  ): Promise<void> => {
    clearDragState();
    if (source.kind === 'inventory') {
      if (!api.reorderInventoryItem) return;
      const effectiveTargetId = targetKind === 'inventory' ? targetId : null;
      if (effectiveTargetId === source.id && source.equipped === targetEquipped) return;
      const res = await api.reorderInventoryItem(source.id, effectiveTargetId, {
        targetEquipped,
      });
      if (res && res.message) {
        setGearFeedback({ message: res.message, isError: !res.ok });
      }
    } else if (source.kind === 'custom') {
      if (!api.reorderCustomItem) return;
      const effectiveTargetId = targetKind === 'custom' ? targetId : null;
      if (effectiveTargetId === source.id && source.equipped === targetEquipped) return;
      await api.reorderCustomItem(source.id, effectiveTargetId, {
        targetEquipped,
      });
    }
  };

  const handleMoveInventoryAdjacent = async (
    listInSection: typeof equippedInventory,
    index: number,
    delta: -1 | 1,
  ): Promise<void> => {
    if (!api.reorderInventoryItem) return;
    const source = listInSection[index];
    const neighbor = listInSection[index + delta];
    if (!source || !neighbor) return;
    await api.reorderInventoryItem(source.id, neighbor.id, {
      targetEquipped: source.equipped,
    });
  };

  const handleMoveCustomAdjacent = async (
    listInSection: typeof equippedCustomItems,
    index: number,
    delta: -1 | 1,
  ): Promise<void> => {
    if (!api.reorderCustomItem) return;
    const source = listInSection[index];
    const neighbor = listInSection[index + delta];
    if (!source || !neighbor) return;
    await api.reorderCustomItem(source.id, neighbor.id, {
      targetEquipped: source.equipped,
    });
  };

  const handleHandlePointerDown = (
    event: React.PointerEvent<HTMLButtonElement>,
    item: DragGearItem,
  ): void => {
    // Only engage custom pointer-based dragging for touch/pen (desktop uses native HTML5 drag)
    if (event.pointerType === 'mouse') return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    touchDragRef.current = { item, overCardKey: null, overSection: null };
    setDraggingGear(item);
  };

  const handleHandlePointerMove = (
    event: React.PointerEvent<HTMLButtonElement>,
  ): void => {
    const active = touchDragRef.current;
    if (!active || event.pointerType === 'mouse') return;
    event.preventDefault();
    const el = document.elementFromPoint(event.clientX, event.clientY);
    const cardEl = el?.closest<HTMLElement>('[data-gear-card-key]');
    const secEl = el?.closest<HTMLElement>('[data-gear-section]');
    const nextCardKey = cardEl?.dataset.gearCardKey ?? null;
    const nextSection =
      (secEl?.dataset.gearSection as 'equipped' | 'unequipped' | undefined) ?? null;
    active.overCardKey = nextCardKey;
    active.overSection = nextSection;
    setDragOverCardKey(nextCardKey);
    setDragOverSection(nextSection);
  };

  const handleHandlePointerUp = (
    event: React.PointerEvent<HTMLButtonElement>,
  ): void => {
    const active = touchDragRef.current;
    if (!active || event.pointerType === 'mouse') return;
    const { item, overCardKey, overSection } = active;
    if (overCardKey) {
      const [kindStr, ...rest] = overCardKey.split(':');
      const targetId = rest.join(':');
      const targetKind = kindStr === 'custom' ? 'custom' : 'inventory';
      const targetEquipped =
        overSection === 'equipped'
          ? true
          : overSection === 'unequipped'
            ? false
            : item.equipped;
      void commitGearDrop(item, targetKind, targetId, targetEquipped);
      return;
    }
    if (overSection) {
      void commitGearDrop(item, null, null, overSection === 'equipped');
      return;
    }
    clearDragState();
  };

  const openCurrencyDrawer = (mode: CurrencyMode = 'set'): void => {
    const c = character.state.currency;
    setCurrencyMode(mode);
    setCurrencyDraft(
      mode === 'set'
        ? {
            pp: String(c.pp),
            gp: String(c.gp),
            ep: String(c.ep),
            sp: String(c.sp),
            cp: String(c.cp),
          }
        : { pp: '0', gp: '0', ep: '0', sp: '0', cp: '0' },
    );
    setIsCurrencyOpen(true);
  };

  const handleSwitchCurrencyMode = (nextMode: CurrencyMode): void => {
    setCurrencyMode(nextMode);
    if (nextMode === 'set') {
      const c = character.state.currency;
      setCurrencyDraft({
        pp: String(c.pp),
        gp: String(c.gp),
        ep: String(c.ep),
        sp: String(c.sp),
        cp: String(c.cp),
      });
    } else {
      setCurrencyDraft({ pp: '0', gp: '0', ep: '0', sp: '0', cp: '0' });
    }
  };

  const handleSaveCurrency = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setIsSavingCurrency(true);
    try {
      const parseCoin = (raw: string): number => {
        const parsed = Number.parseInt(raw, 10);
        return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
      };
      const cur = character.state.currency;
      const computeNext = (key: CurrencyKey): number => {
        const delta = parseCoin(currencyDraft[key]);
        if (currencyMode === 'add') return cur[key] + delta;
        if (currencyMode === 'spend') return Math.max(0, cur[key] - delta);
        return delta;
      };
      await api.updateCurrency({
        pp: computeNext('pp'),
        gp: computeNext('gp'),
        ep: computeNext('ep'),
        sp: computeNext('sp'),
        cp: computeNext('cp'),
      });
      setIsCurrencyOpen(false);
    } finally {
      setIsSavingCurrency(false);
    }
  };

  const handleCreateCustomItem = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    const trimmed = customName.trim();
    if (!trimmed || !api.addCustomItem) return;
    const weight = Number.parseFloat(customWeight);
    const qty = Number.parseInt(customQty, 10);
    await api.addCustomItem({
      name: trimmed,
      type: customType,
      weight: Number.isFinite(weight) && weight >= 0 ? weight : 0,
      quantity: Number.isFinite(qty) && qty >= 1 ? qty : 1,
      equipped: false,
      entries: customNotes.trim() ? [customNotes.trim()] : [],
    });
    setCustomName('');
    setCustomWeight('1');
    setCustomQty('1');
    setCustomNotes('');
    setIsCustomItemOpen(false);
    setGearFeedback({ message: `Added custom item: ${trimmed}`, isError: false });
  };

  const handlePickItem = async (result: SearchResultItem): Promise<void> => {
    setAddingItemId(result.id);
    try {
      const fullItem = await compendiumDb.items.get(result.id);
      if (fullItem) {
        await api.addCompendiumItem(fullItem);
        setAddedNotice(`Added: ${fullItem.name}`);
      }
    } finally {
      setAddingItemId(null);
    }
  };

  return (
    <div className="space-y-4 pb-2">
      {/* Encumbrance & Currency (header outside frame, flat divided rows — no nested boxes) */}
      <section aria-label="Inventory and Gear" className="space-y-2">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <div className="flex items-center gap-2">
            <Backpack className="h-4 w-4 text-[var(--fantasy-gold)]" />
            <h2 className="font-fantasy text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
              Inventory &amp; Gear
            </h2>
          </div>
          <Badge
            variant={
              attunedCount > maxAttunement
                ? 'destructive'
                : attunedCount === maxAttunement
                  ? 'default'
                  : 'secondary'
            }
            className="rounded-[2px] font-mono"
          >
            Attuned: {attunedCount} / {maxAttunement}
          </Badge>
        </div>

        <div className="fantasy-card divide-y divide-[var(--fantasy-border-outer)]/60 overflow-hidden rounded-[3px]">
          {/* Weight Progress Row */}
          <div className="space-y-1.5 px-3.5 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-foreground/90">
                <Weight className="h-3.5 w-3.5 text-[var(--fantasy-muted)]" />
                Weight Carried
              </span>
              <div className="flex items-center gap-2">
                {!encumbranceIgnored ? (
                  <span
                    className={cn(
                      'font-mono font-semibold',
                      isOverEncumbered ? 'text-red-400' : 'text-foreground',
                    )}
                  >
                    {formatWeight(sheet.encumbrance.totalWeight)} /{' '}
                    {sheet.encumbrance.carryCapacity} lb
                  </span>
                ) : (
                  <span className="font-mono text-[11px] text-[var(--fantasy-muted)]">
                    {formatWeight(sheet.encumbrance.totalWeight)} lb (Ignored)
                  </span>
                )}
                {api.updateRulesConfig ? (
                  <button
                    type="button"
                    aria-pressed={encumbranceIgnored}
                    onClick={() =>
                      void api.updateRulesConfig?.({
                        ignoreEncumbrance: !encumbranceIgnored,
                      })
                    }
                    className={cn(
                      'rounded-[2px] border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider transition-colors touch-manipulation',
                      encumbranceIgnored
                        ? 'border-[var(--fantasy-accent)] bg-[var(--fantasy-accent)]/20 text-[var(--fantasy-gold)]'
                        : 'border-[var(--fantasy-border-outer)] text-[var(--fantasy-muted)] hover:text-foreground',
                    )}
                  >
                    {encumbranceIgnored ? 'No Encumbrance' : 'Track Weight'}
                  </button>
                ) : null}
              </div>
            </div>
            {!encumbranceIgnored ? (
              <>
                <div
                  role="progressbar"
                  aria-label="Encumbrance"
                  aria-valuenow={Math.round(sheet.encumbrance.totalWeight)}
                  aria-valuemin={0}
                  aria-valuemax={sheet.encumbrance.carryCapacity}
                  className="h-2.5 w-full overflow-hidden rounded-full bg-black/55"
                >
                  <div
                    className={cn(
                      'h-full rounded-full transition-all',
                      isOverEncumbered
                        ? 'bg-red-500'
                        : weightPercent > 75
                          ? 'bg-amber-400'
                          : 'bg-[var(--fantasy-accent)]',
                    )}
                    style={{ width: `${weightPercent}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-[var(--fantasy-muted)]">
                  <span>Encumbrance</span>
                  <span>{isOverEncumbered ? 'Overencumbered' : `${weightPercent}% capacity`}</span>
                </div>
              </>
            ) : null}
          </div>

          {/* Tappable Coin Purse Row (horizontal strip with hairline dividers) */}
          <button
            type="button"
            onClick={() => openCurrencyDrawer('set')}
            aria-label="Edit coin purse"
            className="w-full px-3.5 py-3 text-left transition-colors touch-manipulation hover:bg-white/[0.03] active:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <div className="mb-2 flex items-center justify-between text-xs text-[var(--fantasy-muted)]">
              <span className="inline-flex items-center gap-1.5 font-medium text-[var(--fantasy-gold)]">
                <Coins className="h-3.5 w-3.5" />
                Coin Purse
              </span>
              <span>Tap to edit</span>
            </div>
            <div className="grid grid-cols-5 divide-x divide-[var(--fantasy-border-outer)]/50">
              {CURRENCY_FIELDS.map((coin) => (
                <div
                  key={coin.key}
                  className="px-1 py-0.5 text-center"
                >
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--fantasy-muted)]">
                    {coin.label}
                  </div>
                  <div className={cn('font-mono text-sm font-bold tabular-nums', coin.color)}>
                    {character.state.currency[coin.key]}
                  </div>
                </div>
              ))}
            </div>
          </button>
        </div>
      </section>

      {/* Filter Pills + Add Item Button */}
      <div className="flex flex-col gap-2">
        <div
          role="group"
          aria-label="Filter inventory"
          className="no-scrollbar -mx-3 flex gap-1.5 overflow-x-auto px-3 pb-0.5"
        >
          {FILTER_OPTIONS.map((opt) => {
            const active = filter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(opt.id)}
                className="fantasy-chip min-h-[44px] shrink-0 px-3.5 py-1.5 text-xs touch-manipulation"
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Button
            type="button"
            onClick={() => {
              setPickerQuery('');
              setPickerTypeFilter(undefined);
              setPickerRarityFilter(undefined);
              setAddedNotice(null);
              setIsPickerOpen(true);
            }}
            className="fantasy-btn-primary min-h-[44px] w-full rounded-[2px]"
          >
            <Plus className="h-4 w-4" />
            Add Item
          </Button>
          {api.addCustomItem ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => setIsCustomItemOpen(true)}
              className="fantasy-btn-iron min-h-[44px] w-full rounded-[2px]"
            >
              <Sparkles className="h-4 w-4 text-[var(--fantasy-gold)]" />
              Add Custom Item
            </Button>
          ) : null}
        </div>
      </div>

      {gearFeedback ? (
        <div
          role={gearFeedback.isError ? 'alert' : 'status'}
          className={cn(
            'flex items-start justify-between gap-2 rounded-[3px] border px-3 py-2 text-xs',
            gearFeedback.isError
              ? 'border-red-500/55 bg-red-950/45 text-red-100'
              : 'border-emerald-500/50 bg-emerald-950/35 text-emerald-100',
          )}
        >
          <span>{gearFeedback.message}</span>
          <button
            type="button"
            aria-label="Dismiss gear notice"
            onClick={() => setGearFeedback(null)}
            className="shrink-0 opacity-80 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {/* Inventory Items List — separated into Equipped and Unequipped by flat horizontal rule + heading */}
      {filteredInventory.length === 0 && filteredCustomItems.length === 0 ? (
        <Card className="p-6 text-center text-sm text-[var(--fantasy-muted)]">
          No items match the selected filter.
        </Card>
      ) : (
        <div className="space-y-5">
          {(
            [
              {
                key: 'equipped' as const,
                title: 'Equipped',
                targetEquipped: true,
                invList: equippedInventory,
                customList: equippedCustomItems,
                total: equippedTotalCount,
                visible: true,
              },
              {
                key: 'unequipped' as const,
                title: 'Unequipped',
                targetEquipped: false,
                invList: unequippedInventory,
                customList: unequippedCustomItems,
                total: unequippedTotalCount,
                visible: filter !== 'equipped',
              },
            ] as const
          )
            .filter((sec) => sec.visible && (sec.total > 0 || draggingGear !== null))
            .map((section) => {
              const isDropTargetSection =
                draggingGear !== null && dragOverSection === section.key;

              return (
                <section
                  key={section.key}
                  aria-label={section.title}
                  data-gear-section={section.key}
                  onDragOver={(event) => {
                    if (!draggingGear) return;
                    event.preventDefault();
                    if (dragOverSection !== section.key) {
                      setDragOverSection(section.key);
                    }
                  }}
                  onDrop={(event) => {
                    if (!draggingGear) return;
                    event.preventDefault();
                    void commitGearDrop(draggingGear, null, null, section.targetEquipped);
                  }}
                  className={cn(
                    'space-y-2.5 transition-colors',
                    isDropTargetSection && 'rounded-[3px] ring-1 ring-[var(--fantasy-gold)]/55 ring-offset-2 ring-offset-transparent',
                  )}
                >
                  {/* Flat section heading + horizontal divider line */}
                  <div className="flex items-center gap-2.5 px-0.5">
                    <h3 className="font-fantasy shrink-0 text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
                      {section.title} ({section.total})
                    </h3>
                    <div className="h-px flex-1 bg-[var(--fantasy-border-outer)]/75" />
                  </div>

                  {section.total === 0 ? (
                    <div className="rounded-[3px] border border-dashed border-[var(--fantasy-border-outer)]/70 px-3 py-4 text-center text-xs text-[var(--fantasy-muted)]">
                      Drop an item here to {section.targetEquipped ? 'equip' : 'unequip'} it
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                      {section.invList.map((entry, idx) => {
                        const compItem = entry.itemId ? ctx.items[entry.itemId] : undefined;
                        const unitWeight = entry.customWeight ?? compItem?.weight ?? 0;
                        const totalItemWeight = unitWeight * entry.quantity;
                        const canAttune =
                          Boolean(compItem?.attunement) || Boolean(entry.attuned);
                        const cardKey = `inventory:${entry.id}`;
                        const dragItem: DragGearItem = {
                          kind: 'inventory',
                          id: entry.id,
                          equipped: entry.equipped,
                        };
                        const isDraggingSelf =
                          draggingGear?.kind === 'inventory' &&
                          draggingGear.id === entry.id;
                        const isDropTarget =
                          dragOverCardKey === cardKey && !isDraggingSelf;
                        const canReorderInv = Boolean(api.reorderInventoryItem);

                        return (
                          <Card
                            key={entry.id}
                            data-gear-card-key={cardKey}
                            draggable={canReorderInv}
                            onDragStart={(event) => {
                              if (!canReorderInv) return;
                              event.dataTransfer.effectAllowed = 'move';
                              event.dataTransfer.setData('text/plain', cardKey);
                              setDraggingGear(dragItem);
                            }}
                            onDragOver={(event) => {
                              if (!draggingGear) return;
                              event.preventDefault();
                              event.stopPropagation();
                              if (dragOverCardKey !== cardKey) setDragOverCardKey(cardKey);
                              if (dragOverSection !== section.key)
                                setDragOverSection(section.key);
                            }}
                            onDrop={(event) => {
                              if (!draggingGear) return;
                              event.preventDefault();
                              event.stopPropagation();
                              void commitGearDrop(
                                draggingGear,
                                'inventory',
                                entry.id,
                                section.targetEquipped,
                              );
                            }}
                            onDragEnd={clearDragState}
                            className={cn(
                              'rounded-[3px] p-3 transition-all',
                              isDraggingSelf && 'opacity-50',
                              isDropTarget &&
                                'ring-2 ring-[var(--fantasy-gold)]/85',
                            )}
                          >
                            <div className="space-y-2.5">
                              <div className="flex items-start justify-between gap-1.5">
                                {canReorderInv ? (
                                  <button
                                    type="button"
                                    aria-label={`Drag to reorder ${entry.name}`}
                                    title="Drag to reorder or move between Equipped and Unequipped"
                                    onPointerDown={(e) =>
                                      handleHandlePointerDown(e, dragItem)
                                    }
                                    onPointerMove={handleHandlePointerMove}
                                    onPointerUp={handleHandlePointerUp}
                                    onPointerCancel={clearDragState}
                                    className="mt-1 flex min-h-[36px] w-6 shrink-0 cursor-grab items-center justify-center rounded-[2px] text-[var(--fantasy-muted)]/75 hover:bg-white/5 hover:text-[var(--fantasy-gold)] active:cursor-grabbing touch-none"
                                  >
                                    <GripVertical className="h-4 w-4" />
                                  </button>
                                ) : null}

                                {entry.itemId ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openEntityPreview('item', entry.itemId as string)
                                    }
                                    className="min-h-[44px] min-w-0 flex-1 rounded-[2px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                  >
                                    <div className="truncate text-sm font-semibold text-foreground underline-offset-2 hover:underline">
                                      {entry.name}
                                    </div>
                                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                      {compItem ? (
                                        <Badge variant="item">
                                          {ITEM_TYPE_LABELS[compItem.type]}
                                        </Badge>
                                      ) : null}
                                      {compItem && compItem.rarity !== 'none' ? (
                                        <Badge variant="outline">
                                          {ITEM_RARITY_LABELS[compItem.rarity]}
                                        </Badge>
                                      ) : null}
                                      <Badge variant="secondary" className="font-mono">
                                        {formatWeight(totalItemWeight)} lb
                                      </Badge>
                                    </div>
                                  </button>
                                ) : (
                                  <div className="min-w-0 flex-1">
                                    <div className="truncate text-sm font-semibold text-foreground">
                                      {entry.name}
                                    </div>
                                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                      <Badge variant="secondary" className="font-mono">
                                        {formatWeight(totalItemWeight)} lb
                                      </Badge>
                                    </div>
                                  </div>
                                )}

                                {pendingDeleteId === entry.id ? (
                                  <div className="flex shrink-0 items-center gap-1">
                                    <Button
                                      type="button"
                                      size="sm"
                                      aria-label={`Confirm delete ${entry.name}`}
                                      onClick={() => {
                                        setPendingDeleteId(null);
                                        void api.removeInventoryItem(entry.id);
                                      }}
                                      className="fantasy-btn-danger min-h-[36px] rounded-[2px] px-2 text-[11px] font-bold"
                                    >
                                      Delete
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="secondary"
                                      aria-label={`Cancel delete ${entry.name}`}
                                      onClick={() => setPendingDeleteId(null)}
                                      className="fantasy-btn-iron min-h-[36px] rounded-[2px] px-2 text-[11px]"
                                    >
                                      Cancel
                                    </Button>
                                  </div>
                                ) : (
                                  <div className="flex shrink-0 items-center gap-0.5">
                                    {canReorderInv && section.invList.length > 1 ? (
                                      <>
                                        <button
                                          type="button"
                                          aria-label={`Move ${entry.name} up`}
                                          disabled={idx === 0}
                                          onClick={() =>
                                            void handleMoveInventoryAdjacent(
                                              section.invList,
                                              idx,
                                              -1,
                                            )
                                          }
                                          className="flex h-8 w-7 items-center justify-center rounded-[2px] text-[var(--fantasy-muted)] hover:bg-white/5 hover:text-foreground disabled:opacity-25 touch-manipulation"
                                        >
                                          <ChevronUp className="h-3.5 w-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          aria-label={`Move ${entry.name} down`}
                                          disabled={idx === section.invList.length - 1}
                                          onClick={() =>
                                            void handleMoveInventoryAdjacent(
                                              section.invList,
                                              idx,
                                              1,
                                            )
                                          }
                                          className="flex h-8 w-7 items-center justify-center rounded-[2px] text-[var(--fantasy-muted)] hover:bg-white/5 hover:text-foreground disabled:opacity-25 touch-manipulation"
                                        >
                                          <ChevronDown className="h-3.5 w-3.5" />
                                        </button>
                                      </>
                                    ) : null}
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon"
                                      aria-label={`Delete ${entry.name}`}
                                      onClick={() => setPendingDeleteId(entry.id)}
                                      className="shrink-0 text-[var(--fantasy-muted)] hover:text-red-400"
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  </div>
                                )}
                              </div>

                              {/* Controls row: Equip / Attune / Quantity */}
                              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--fantasy-border-outer)]/60 pt-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <button
                                    type="button"
                                    aria-pressed={entry.equipped}
                                    onClick={async () => {
                                      const res = await api.toggleEquipItem(entry.id);
                                      if (res && res.message) {
                                        setGearFeedback({
                                          message: res.message,
                                          isError: !res.ok,
                                        });
                                      }
                                    }}
                                    className={cn(
                                      'inline-flex min-h-[44px] items-center gap-1.5 px-2.5 py-1 text-xs transition-all touch-manipulation',
                                      entry.equipped
                                        ? 'fantasy-btn-emerald'
                                        : 'fantasy-btn-iron',
                                    )}
                                  >
                                    {entry.equipped ? (
                                      <Check className="h-3.5 w-3.5 text-emerald-300" />
                                    ) : (
                                      <Shield className="h-3.5 w-3.5" />
                                    )}
                                    <span>{entry.equipped ? 'Equipped' : 'Equip'}</span>
                                  </button>

                                  {canAttune ? (
                                    <button
                                      type="button"
                                      aria-pressed={Boolean(entry.attuned)}
                                      onClick={async () => {
                                        const res = await api.toggleAttuneItem(entry.id);
                                        if (res && res.message) {
                                          setGearFeedback({
                                            message: res.message,
                                            isError: !res.ok,
                                          });
                                        }
                                      }}
                                      className={cn(
                                        'inline-flex min-h-[44px] items-center gap-1.5 px-2.5 py-1 text-xs transition-all touch-manipulation',
                                        entry.attuned
                                          ? 'fantasy-btn-arcane'
                                          : 'fantasy-btn-iron',
                                      )}
                                    >
                                      <Sparkles
                                        className={cn(
                                          'h-3.5 w-3.5',
                                          entry.attuned
                                            ? 'text-violet-200'
                                            : 'text-[var(--fantasy-gold)]',
                                        )}
                                      />
                                      <span>{entry.attuned ? 'Attuned' : 'Attune'}</span>
                                    </button>
                                  ) : null}
                                </div>

                                {/* Quantity Stepper */}
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    aria-label={`Decrease quantity of ${entry.name}`}
                                    onClick={() =>
                                      void api.setItemQuantity(
                                        entry.id,
                                        Math.max(0, entry.quantity - 1),
                                      )
                                    }
                                    disabled={entry.quantity <= 0}
                                    className="fantasy-btn-iron flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[2px] transition-colors disabled:opacity-40 touch-manipulation"
                                  >
                                    <Minus className="h-4 w-4" />
                                  </button>
                                  <span className="min-w-[2.25rem] text-center font-mono text-sm font-bold text-foreground">
                                    {entry.quantity}
                                  </span>
                                  <button
                                    type="button"
                                    aria-label={`Increase quantity of ${entry.name}`}
                                    onClick={() =>
                                      void api.setItemQuantity(
                                        entry.id,
                                        entry.quantity + 1,
                                      )
                                    }
                                    className="fantasy-btn-iron flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[2px] transition-colors touch-manipulation"
                                  >
                                    <Plus className="h-4 w-4" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          </Card>
                        );
                      })}

                      {section.customList.map((customItem, idx) => {
                        const customDelKey = `custom:${customItem.id}`;
                        const cardKey = `custom:${customItem.id}`;
                        const dragItem: DragGearItem = {
                          kind: 'custom',
                          id: customItem.id,
                          equipped: customItem.equipped,
                        };
                        const isDraggingSelf =
                          draggingGear?.kind === 'custom' &&
                          draggingGear.id === customItem.id;
                        const isDropTarget =
                          dragOverCardKey === cardKey && !isDraggingSelf;
                        const canReorderCustom = Boolean(api.reorderCustomItem);

                        return (
                          <Card
                            key={`custom-${customItem.id}`}
                            data-gear-card-key={cardKey}
                            draggable={canReorderCustom}
                            onDragStart={(event) => {
                              if (!canReorderCustom) return;
                              event.dataTransfer.effectAllowed = 'move';
                              event.dataTransfer.setData('text/plain', cardKey);
                              setDraggingGear(dragItem);
                            }}
                            onDragOver={(event) => {
                              if (!draggingGear) return;
                              event.preventDefault();
                              event.stopPropagation();
                              if (dragOverCardKey !== cardKey) setDragOverCardKey(cardKey);
                              if (dragOverSection !== section.key)
                                setDragOverSection(section.key);
                            }}
                            onDrop={(event) => {
                              if (!draggingGear) return;
                              event.preventDefault();
                              event.stopPropagation();
                              void commitGearDrop(
                                draggingGear,
                                'custom',
                                customItem.id,
                                section.targetEquipped,
                              );
                            }}
                            onDragEnd={clearDragState}
                            className={cn(
                              'rounded-[3px] p-3 transition-all',
                              isDraggingSelf && 'opacity-50',
                              isDropTarget &&
                                'ring-2 ring-[var(--fantasy-gold)]/85',
                            )}
                          >
                            <div className="space-y-2.5">
                              <div className="flex items-start justify-between gap-1.5">
                                {canReorderCustom ? (
                                  <button
                                    type="button"
                                    aria-label={`Drag to reorder ${customItem.name}`}
                                    title="Drag to reorder or move between Equipped and Unequipped"
                                    onPointerDown={(e) =>
                                      handleHandlePointerDown(e, dragItem)
                                    }
                                    onPointerMove={handleHandlePointerMove}
                                    onPointerUp={handleHandlePointerUp}
                                    onPointerCancel={clearDragState}
                                    className="mt-1 flex min-h-[36px] w-6 shrink-0 cursor-grab items-center justify-center rounded-[2px] text-[var(--fantasy-muted)]/75 hover:bg-white/5 hover:text-[var(--fantasy-gold)] active:cursor-grabbing touch-none"
                                  >
                                    <GripVertical className="h-4 w-4" />
                                  </button>
                                ) : null}

                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="truncate text-sm font-semibold text-foreground">
                                      {customItem.name}
                                    </span>
                                    <Badge variant="outline">Custom</Badge>
                                    {customItem.attuned ? (
                                      <Badge variant="default">Attuned</Badge>
                                    ) : null}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <Badge variant="item">
                                      {ITEM_TYPE_LABELS[customItem.type]}
                                    </Badge>
                                    <Badge variant="secondary" className="font-mono">
                                      {formatWeight(customItem.weight * customItem.quantity)}{' '}
                                      lb
                                    </Badge>
                                  </div>
                                  {customItem.entries.length > 0 &&
                                  typeof customItem.entries[0] === 'string' ? (
                                    <p className="text-xs text-[var(--fantasy-muted)]">
                                      {customItem.entries[0]}
                                    </p>
                                  ) : null}
                                </div>

                                {api.removeCustomItem ? (
                                  pendingDeleteId === customDelKey ? (
                                    <div className="flex shrink-0 items-center gap-1">
                                      <Button
                                        type="button"
                                        size="sm"
                                        aria-label={`Confirm delete ${customItem.name}`}
                                        onClick={() => {
                                          setPendingDeleteId(null);
                                          void api.removeCustomItem?.(customItem.id);
                                        }}
                                        className="fantasy-btn-danger min-h-[36px] rounded-[2px] px-2 text-[11px] font-bold"
                                      >
                                        Delete
                                      </Button>
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant="secondary"
                                        onClick={() => setPendingDeleteId(null)}
                                        className="fantasy-btn-iron min-h-[36px] rounded-[2px] px-2 text-[11px]"
                                      >
                                        Cancel
                                      </Button>
                                    </div>
                                  ) : (
                                    <div className="flex shrink-0 items-center gap-0.5">
                                      {canReorderCustom && section.customList.length > 1 ? (
                                        <>
                                          <button
                                            type="button"
                                            aria-label={`Move ${customItem.name} up`}
                                            disabled={idx === 0}
                                            onClick={() =>
                                              void handleMoveCustomAdjacent(
                                                section.customList,
                                                idx,
                                                -1,
                                              )
                                            }
                                            className="flex h-8 w-7 items-center justify-center rounded-[2px] text-[var(--fantasy-muted)] hover:bg-white/5 hover:text-foreground disabled:opacity-25 touch-manipulation"
                                          >
                                            <ChevronUp className="h-3.5 w-3.5" />
                                          </button>
                                          <button
                                            type="button"
                                            aria-label={`Move ${customItem.name} down`}
                                            disabled={idx === section.customList.length - 1}
                                            onClick={() =>
                                              void handleMoveCustomAdjacent(
                                                section.customList,
                                                idx,
                                                1,
                                              )
                                            }
                                            className="flex h-8 w-7 items-center justify-center rounded-[2px] text-[var(--fantasy-muted)] hover:bg-white/5 hover:text-foreground disabled:opacity-25 touch-manipulation"
                                          >
                                            <ChevronDown className="h-3.5 w-3.5" />
                                          </button>
                                        </>
                                      ) : null}
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        aria-label={`Delete ${customItem.name}`}
                                        onClick={() => setPendingDeleteId(customDelKey)}
                                        className="shrink-0 text-[var(--fantasy-muted)] hover:text-red-400"
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </Button>
                                    </div>
                                  )
                                ) : null}
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--fantasy-border-outer)]/60 pt-2">
                                {api.toggleEquipCustomItem ? (
                                  <button
                                    type="button"
                                    aria-pressed={customItem.equipped}
                                    onClick={() =>
                                      void api.toggleEquipCustomItem?.(customItem.id)
                                    }
                                    className={cn(
                                      'inline-flex min-h-[40px] items-center gap-1.5 px-2.5 py-1 text-xs transition-all touch-manipulation',
                                      customItem.equipped
                                        ? 'fantasy-btn-emerald'
                                        : 'fantasy-btn-iron',
                                    )}
                                  >
                                    {customItem.equipped ? (
                                      <Check className="h-3.5 w-3.5 text-emerald-300" />
                                    ) : (
                                      <Shield className="h-3.5 w-3.5" />
                                    )}
                                    <span>
                                      {customItem.equipped ? 'Equipped' : 'Equip'}
                                    </span>
                                  </button>
                                ) : null}

                                {api.setCustomItemQuantity ? (
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      aria-label={`Decrease quantity of ${customItem.name}`}
                                      disabled={customItem.quantity <= 0}
                                      onClick={() =>
                                        void api.setCustomItemQuantity?.(
                                          customItem.id,
                                          Math.max(0, customItem.quantity - 1),
                                        )
                                      }
                                      className="fantasy-btn-iron flex min-h-[40px] min-w-[40px] items-center justify-center rounded-[2px] disabled:opacity-40 touch-manipulation"
                                    >
                                      <Minus className="h-3.5 w-3.5" />
                                    </button>
                                    <span className="min-w-[2rem] text-center font-mono text-sm font-bold text-foreground">
                                      {customItem.quantity}
                                    </span>
                                    <button
                                      type="button"
                                      aria-label={`Increase quantity of ${customItem.name}`}
                                      onClick={() =>
                                        void api.setCustomItemQuantity?.(
                                          customItem.id,
                                          customItem.quantity + 1,
                                        )
                                      }
                                      className="fantasy-btn-iron flex min-h-[40px] min-w-[40px] items-center justify-center rounded-[2px] touch-manipulation"
                                    >
                                      <Plus className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                ) : null}
                              </div>
                            </div>
                          </Card>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
        </div>
      )}

      {/* Coin Purse Vaul Drawer */}
      <Drawer open={isCurrencyOpen} onOpenChange={setIsCurrencyOpen}>
        <DrawerContent>
          <DrawerHeader>
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Coins className="h-5 w-5 text-[var(--fantasy-gold)]" />
                  <DrawerTitle>Coin Purse</DrawerTitle>
                </div>
                <DrawerDescription>
                  Update your character&apos;s coins
                </DrawerDescription>
              </div>
              <DrawerClose asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Close coin purse"
                  className="shrink-0 text-[var(--fantasy-muted)] hover:text-foreground"
                >
                  <X className="h-5 w-5" />
                </Button>
              </DrawerClose>
            </div>
          </DrawerHeader>

          <form
            className="flex min-h-0 flex-1 flex-col"
            onSubmit={(e) => void handleSaveCurrency(e)}
          >
            <DrawerBody className="space-y-3">
              <div
                role="group"
                aria-label="Coin operation mode"
                className="grid grid-cols-3 gap-1 rounded-[3px] border border-[var(--fantasy-border-outer)] bg-black/40 p-1"
              >
                {(
                  [
                    { id: 'set', label: 'Set Exact' },
                    { id: 'add', label: '+ Add Loot' },
                    { id: 'spend', label: '− Spend' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={currencyMode === tab.id}
                    onClick={() => handleSwitchCurrencyMode(tab.id)}
                    className={cn(
                      'font-fantasy min-h-[38px] rounded-[2px] border px-2 text-xs font-bold uppercase tracking-wider transition-colors touch-manipulation',
                      currencyMode === tab.id
                        ? 'border-[var(--fantasy-accent)] bg-[var(--fantasy-btn-mid)] text-[var(--fantasy-btn-text)]'
                        : 'border-transparent text-[var(--fantasy-muted)] hover:text-foreground',
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {CURRENCY_FIELDS.map((coin) => (
                  <label key={coin.key} className="space-y-1">
                    <span
                      className={cn(
                        'flex items-center justify-between text-xs font-semibold uppercase tracking-wider',
                        coin.color,
                      )}
                    >
                      <span>{coin.label}</span>
                      {currencyMode !== 'set' ? (
                        <span className="font-mono text-[10px] text-[var(--fantasy-muted)]">
                          now: {character.state.currency[coin.key]}
                        </span>
                      ) : null}
                    </span>
                    <Input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={currencyDraft[coin.key]}
                      onChange={(e) => {
                        const digitsOnly = e.target.value.replace(/[^0-9]/g, '');
                        setCurrencyDraft((prev) => ({
                          ...prev,
                          [coin.key]: digitsOnly,
                        }));
                      }}
                      className="min-h-[44px] font-mono text-base"
                    />
                  </label>
                ))}
              </div>
            </DrawerBody>

            <DrawerFooter>
              <Button
                type="submit"
                disabled={isSavingCurrency}
                className="fantasy-btn-primary w-full"
              >
                {isSavingCurrency
                  ? 'Saving...'
                  : currencyMode === 'add'
                    ? 'Add Coins'
                    : currencyMode === 'spend'
                      ? 'Spend Coins'
                      : 'Save Coins'}
              </Button>
            </DrawerFooter>
          </form>
        </DrawerContent>
      </Drawer>

      {/* Item Picker Vaul Drawer */}
      <Drawer open={isPickerOpen} onOpenChange={setIsPickerOpen}>
        <DrawerContent className="h-[85dvh] md:h-[76dvh] md:max-h-[76dvh]">
          <DrawerHeader>
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <DrawerTitle>Add Item</DrawerTitle>
                <DrawerDescription>
                  Search compendium items ({character.edition})
                </DrawerDescription>
              </div>
              <DrawerClose asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Close item picker"
                  className="shrink-0 text-[var(--fantasy-muted)] hover:text-foreground"
                >
                  <X className="h-5 w-5" />
                </Button>
              </DrawerClose>
            </div>
          </DrawerHeader>

          <DrawerBody className="space-y-3">
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--fantasy-muted)]"
              />
              <Input
                type="search"
                value={pickerQuery}
                onChange={(e) => setPickerQuery(e.target.value)}
                placeholder="Search weapons, armor, potions..."
                aria-label="Search compendium items"
                className="min-h-[44px] pl-9 pr-11 text-base"
              />
              {pickerQuery.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setPickerQuery('')}
                  aria-label="Clear item search"
                  className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-[2px] text-[var(--fantasy-muted)] hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
                {PICKER_TYPE_CHIPS.map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    aria-pressed={pickerTypeFilter === chip.value}
                    onClick={() => setPickerTypeFilter(chip.value)}
                    className="fantasy-chip min-h-[34px] shrink-0 px-2.5 text-[11px] touch-manipulation"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
              <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
                {PICKER_RARITY_CHIPS.map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    aria-pressed={pickerRarityFilter === chip.value}
                    onClick={() => setPickerRarityFilter(chip.value)}
                    className="fantasy-chip min-h-[34px] shrink-0 px-2.5 text-[11px] touch-manipulation"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>

            {addedNotice ? (
              <div
                role="status"
                className="rounded-[2px] border border-emerald-500/35 bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-200"
              >
                {addedNotice}
              </div>
            ) : null}

            {isSearchingItems && pickerResults.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-8 text-sm text-[var(--fantasy-muted)]">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--fantasy-gold)]" />
                <span>Searching items...</span>
              </div>
            ) : pickerResults.length === 0 ? (
              <p className="py-8 text-center text-sm text-[var(--fantasy-muted)]">
                No items found.
              </p>
            ) : (
              <ul className="space-y-2 pb-2">
                {pickerResults.map((item) => {
                  const isAdding = addingItemId === item.id;
                  return (
                    <li
                      key={item.id}
                      className="fantasy-card flex items-center justify-between gap-2 rounded-[3px] p-2.5"
                    >
                      <button
                        type="button"
                        onClick={() => openEntityPreview('item', item.id)}
                        className="min-h-[44px] min-w-0 flex-1 rounded-[2px] px-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <div className="truncate text-sm font-semibold text-foreground">
                          {item.name}
                        </div>
                        <div className="truncate text-xs text-[var(--fantasy-muted)]">
                          {item.subtitle} • {item.source}
                        </div>
                      </button>

                      <Button
                        type="button"
                        size="sm"
                        disabled={isAdding}
                        onClick={() => void handlePickItem(item)}
                        className="fantasy-btn-primary min-h-[44px] shrink-0 gap-1 px-3"
                      >
                        {isAdding ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Plus className="h-4 w-4" />
                        )}
                        <span>Add</span>
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </DrawerBody>
        </DrawerContent>
      </Drawer>

      {/* Create Custom Item Drawer */}
      <Drawer open={isCustomItemOpen} onOpenChange={setIsCustomItemOpen}>
        <DrawerContent>
          <DrawerHeader>
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <DrawerTitle>Add Custom Item</DrawerTitle>
                <DrawerDescription>
                  Create a homebrew or campaign item directly in your inventory
                </DrawerDescription>
              </div>
              <DrawerClose asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Close custom item form"
                  className="shrink-0 text-[var(--fantasy-muted)] hover:text-foreground"
                >
                  <X className="h-5 w-5" />
                </Button>
              </DrawerClose>
            </div>
          </DrawerHeader>

          <form
            className="flex min-h-0 flex-1 flex-col"
            onSubmit={(e) => void handleCreateCustomItem(e)}
          >
            <DrawerBody className="space-y-3">
              <label className="block space-y-1">
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--fantasy-muted)]">
                  Item Name
                </span>
                <Input
                  type="text"
                  required
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="e.g. Signet Ring of Waterdeep"
                  className="min-h-[44px]"
                />
              </label>

              <div className="grid grid-cols-3 gap-2">
                <label className="space-y-1">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[var(--fantasy-muted)]">
                    Type
                  </span>
                  <select
                    value={customType}
                    onChange={(e) => setCustomType(e.target.value as ItemType)}
                    className="h-[44px] w-full rounded-[2px] border border-[var(--fantasy-border-outer)] bg-black/40 px-2 text-sm text-foreground"
                  >
                    {(Object.keys(ITEM_TYPE_LABELS) as ItemType[]).map((t) => (
                      <option key={t} value={t}>
                        {ITEM_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[var(--fantasy-muted)]">
                    Weight (lb)
                  </span>
                  <Input
                    type="number"
                    min={0}
                    step="0.1"
                    value={customWeight}
                    onChange={(e) => setCustomWeight(e.target.value)}
                    className="min-h-[44px] font-mono"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[var(--fantasy-muted)]">
                    Qty
                  </span>
                  <Input
                    type="number"
                    min={1}
                    value={customQty}
                    onChange={(e) => setCustomQty(e.target.value)}
                    className="min-h-[44px] font-mono"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--fantasy-muted)]">
                  Description / Notes (optional)
                </span>
                <textarea
                  rows={3}
                  value={customNotes}
                  onChange={(e) => setCustomNotes(e.target.value)}
                  placeholder="Properties, charges, story notes..."
                  className="w-full rounded-[2px] border border-[var(--fantasy-border-outer)] bg-black/35 px-2.5 py-2 text-sm text-foreground"
                />
              </label>
            </DrawerBody>

            <DrawerFooter>
              <Button
                type="submit"
                disabled={customName.trim().length === 0}
                className="fantasy-btn-primary w-full"
              >
                Create Custom Item
              </Button>
            </DrawerFooter>
          </form>
        </DrawerContent>
      </Drawer>
    </div>
  );
}
