import * as React from 'react';
import { createPortal } from 'react-dom';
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

  interface DragGearPayload {
    kind: 'inventory' | 'custom';
    id: string;
    name: string;
    typeLabel?: string;
    rarityLabel?: string;
    weightLabel: string;
    quantity: number;
    initialEquipped: boolean;
    isCustom?: boolean;
    width: number;
    offsetX: number;
    offsetY: number;
    initialX: number;
    initialY: number;
  }

  interface PreviewGearOrder {
    kind: 'inventory' | 'custom';
    ids: string[];
    targetEquipped: boolean;
  }

  const [activeDrag, setActiveDrag] = React.useState<DragGearPayload | null>(null);
  const [previewOrder, setPreviewOrder] = React.useState<PreviewGearOrder | null>(null);

  const cardNodesRef = React.useRef<Map<string, HTMLElement>>(new Map());
  const pendingFlipRectsRef = React.useRef<Map<string, DOMRect> | null>(null);
  const overlayRef = React.useRef<HTMLDivElement | null>(null);
  const lastSwapRef = React.useRef<{ key: string; time: number }>({ key: '', time: 0 });
  const autoScrollRafRef = React.useRef<number | null>(null);
  const activeDragRef = React.useRef<{
    payload: DragGearPayload;
    ids: string[];
    initialIds: string[];
    initialEquippedById: Map<string, boolean>;
    targetEquipped: boolean;
    clientY: number;
  } | null>(null);
  const pendingDragRef = React.useRef<{
    pointerId: number;
    pointerType: string;
    startX: number;
    startY: number;
    threshold: number;
    payload: DragGearPayload;
    initialIds: string[];
    initialEquippedById: Map<string, boolean>;
  } | null>(null);
  const apiRef = React.useRef(api);
  apiRef.current = api;

  const registerCardNode = React.useCallback((key: string, el: HTMLElement | null) => {
    if (el) {
      cardNodesRef.current.set(key, el);
    } else {
      cardNodesRef.current.delete(key);
    }
  }, []);

  const captureFlipRects = React.useCallback(() => {
    const rects = new Map<string, DOMRect>();
    cardNodesRef.current.forEach((el, key) => {
      rects.set(key, el.getBoundingClientRect());
    });
    pendingFlipRectsRef.current = rects;
  }, []);

  React.useLayoutEffect(() => {
    const prevRects = pendingFlipRectsRef.current;
    if (!prevRects || prevRects.size === 0) return;
    pendingFlipRectsRef.current = null;

    const activeKey = activeDragRef.current
      ? `${activeDragRef.current.payload.kind}:${activeDragRef.current.payload.id}`
      : null;

    cardNodesRef.current.forEach((el, key) => {
      if (key === activeKey) return;
      const prev = prevRects.get(key);
      if (!prev) return;
      const next = el.getBoundingClientRect();
      const dx = prev.left - next.left;
      const dy = prev.top - next.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;

      el.style.transition = 'none';
      el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
      void el.getBoundingClientRect();
      el.style.transition = 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)';
      el.style.transform = '';
    });
  }, [previewOrder]);

  const stopAutoScroll = React.useCallback(() => {
    if (autoScrollRafRef.current !== null) {
      window.cancelAnimationFrame(autoScrollRafRef.current);
      autoScrollRafRef.current = null;
    }
  }, []);

  const startAutoScrollLoop = React.useCallback(() => {
    if (autoScrollRafRef.current !== null) return;
    const step = (): void => {
      const drag = activeDragRef.current;
      if (!drag) {
        autoScrollRafRef.current = null;
        return;
      }
      const scrollEl = document.querySelector<HTMLElement>('main');
      if (scrollEl) {
        const rect = scrollEl.getBoundingClientRect();
        const edge = 72;
        let delta = 0;
        if (drag.clientY < rect.top + edge) {
          const ratio = Math.max(0, (rect.top + edge - drag.clientY) / edge);
          delta = -Math.ceil(ratio * 14);
        } else if (drag.clientY > rect.bottom - edge) {
          const ratio = Math.max(0, (drag.clientY - (rect.bottom - edge)) / edge);
          delta = Math.ceil(ratio * 14);
        }
        if (delta !== 0) {
          scrollEl.scrollTop += delta;
        }
      }
      autoScrollRafRef.current = window.requestAnimationFrame(step);
    };
    autoScrollRafRef.current = window.requestAnimationFrame(step);
  }, []);

  const cleanupDragSession = React.useCallback(() => {
    stopAutoScroll();
    pendingDragRef.current = null;
    activeDragRef.current = null;
    pendingFlipRectsRef.current = null;
    setActiveDrag(null);
    setPreviewOrder(null);
    if (typeof document !== 'undefined') {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    }
  }, [stopAutoScroll]);

  React.useEffect(() => {
    const activatePendingDrag = (clientX: number, clientY: number): void => {
      const pending = pendingDragRef.current;
      if (!pending) return;
      pendingDragRef.current = null;

      const x = clientX - pending.payload.offsetX;
      const y = clientY - pending.payload.offsetY;
      const startedPayload: DragGearPayload = {
        ...pending.payload,
        initialX: x,
        initialY: y,
      };

      activeDragRef.current = {
        payload: startedPayload,
        ids: [...pending.initialIds],
        initialIds: [...pending.initialIds],
        initialEquippedById: pending.initialEquippedById,
        targetEquipped: startedPayload.initialEquipped,
        clientY,
      };
      lastSwapRef.current = { key: '', time: 0 };
      setActiveDrag(startedPayload);
      setPreviewOrder({
        kind: startedPayload.kind,
        ids: [...pending.initialIds],
        targetEquipped: startedPayload.initialEquipped,
      });
      if (typeof document !== 'undefined') {
        document.body.style.cursor = 'grabbing';
        document.body.style.userSelect = 'none';
      }
      if (
        pending.pointerType !== 'mouse' &&
        typeof navigator !== 'undefined' &&
        typeof navigator.vibrate === 'function'
      ) {
        navigator.vibrate(10);
      }
      startAutoScrollLoop();
    };

    const handleWindowPointerMove = (event: PointerEvent): void => {
      if (pendingDragRef.current) {
        if (event.pointerId !== pendingDragRef.current.pointerId) return;
        const dist = Math.hypot(
          event.clientX - pendingDragRef.current.startX,
          event.clientY - pendingDragRef.current.startY,
        );
        if (dist < pendingDragRef.current.threshold) return;
        event.preventDefault();
        activatePendingDrag(event.clientX, event.clientY);
      }

      const drag = activeDragRef.current;
      if (!drag) return;
      event.preventDefault();

      const x = event.clientX - drag.payload.offsetX;
      const y = event.clientY - drag.payload.offsetY;
      drag.clientY = event.clientY;
      if (overlayRef.current) {
        overlayRef.current.style.transform = `translate3d(${x}px, ${y}px, 0) scale(1.025) rotate(0.65deg)`;
      }

      const hit =
        typeof document.elementFromPoint === 'function'
          ? document.elementFromPoint(event.clientX, event.clientY)
          : null;
      const cardEl = hit?.closest<HTMLElement>('[data-gear-card-key]') ?? null;
      const sectionEl = hit?.closest<HTMLElement>('[data-gear-section]') ?? null;
      const overCardKey = cardEl?.dataset.gearCardKey ?? null;
      const overSection =
        (sectionEl?.dataset.gearSection as 'equipped' | 'unequipped' | undefined) ?? null;

      const selfKey = `${drag.payload.kind}:${drag.payload.id}`;
      const now = performance.now();

      if (overCardKey && overCardKey !== selfKey && cardEl) {
        const [overKind, ...rest] = overCardKey.split(':');
        const overId = rest.join(':');
        if (overKind === drag.payload.kind && overId) {
          if (
            lastSwapRef.current.key === overCardKey &&
            now - lastSwapRef.current.time < 170
          ) {
            return;
          }
          const nextEquipped =
            overSection === 'equipped'
              ? true
              : overSection === 'unequipped'
                ? false
                : drag.targetEquipped;
          const nextIds = [...drag.ids];
          const fromIdx = nextIds.indexOf(drag.payload.id);
          const origTargetIdx = nextIds.indexOf(overId);
          if (fromIdx !== -1 && origTargetIdx !== -1) {
            nextIds.splice(fromIdx, 1);
            const newTargetIdx = nextIds.indexOf(overId);
            const crossSection = nextEquipped !== drag.targetEquipped;
            let insertAt: number;
            if (crossSection) {
              const targetRect = cardEl.getBoundingClientRect();
              const insertAfter =
                targetRect.height > 0
                  ? event.clientY > targetRect.top + targetRect.height / 2
                  : false;
              insertAt = insertAfter ? newTargetIdx + 1 : newTargetIdx;
            } else {
              insertAt = fromIdx < origTargetIdx ? newTargetIdx + 1 : newTargetIdx;
            }
            nextIds.splice(insertAt, 0, drag.payload.id);

            const orderChanged =
              nextEquipped !== drag.targetEquipped ||
              nextIds.some((id, i) => id !== drag.ids[i]);
            if (orderChanged) {
              captureFlipRects();
              drag.ids = nextIds;
              drag.targetEquipped = nextEquipped;
              lastSwapRef.current = { key: overCardKey, time: now };
              setPreviewOrder({
                kind: drag.payload.kind,
                ids: nextIds,
                targetEquipped: nextEquipped,
              });
            }
          }
          return;
        }
      }

      if (overSection) {
        const nextEquipped = overSection === 'equipped';
        if (nextEquipped !== drag.targetEquipped) {
          const secSwapKey = `section:${overSection}`;
          if (
            lastSwapRef.current.key === secSwapKey &&
            now - lastSwapRef.current.time < 170
          ) {
            return;
          }
          const nextIds = drag.ids
            .filter((id) => id !== drag.payload.id)
            .concat(drag.payload.id);
          captureFlipRects();
          drag.ids = nextIds;
          drag.targetEquipped = nextEquipped;
          lastSwapRef.current = { key: secSwapKey, time: now };
          setPreviewOrder({
            kind: drag.payload.kind,
            ids: nextIds,
            targetEquipped: nextEquipped,
          });
        }
      }
    };

    const handleWindowPointerUp = (): void => {
      if (pendingDragRef.current) {
        pendingDragRef.current = null;
        return;
      }
      const drag = activeDragRef.current;
      if (!drag) return;

      const { payload, ids, initialIds, initialEquippedById, targetEquipped } = drag;
      cleanupDragSession();

      const orderChanged =
        targetEquipped !== payload.initialEquipped ||
        ids.some((id, i) => id !== initialIds[i]);
      if (!orderChanged) return;

      const sectionIds = ids.filter((id) => {
        const eq =
          id === payload.id ? targetEquipped : Boolean(initialEquippedById.get(id));
        return eq === targetEquipped;
      });
      const myIdx = sectionIds.indexOf(payload.id);
      const nextId = myIdx >= 0 ? (sectionIds[myIdx + 1] ?? null) : null;
      const prevId = myIdx > 0 ? (sectionIds[myIdx - 1] ?? null) : null;

      if (payload.kind === 'inventory') {
        const reorder = apiRef.current.reorderInventoryItem;
        if (!reorder) return;
        const promise = nextId
          ? reorder(payload.id, nextId, { targetEquipped, position: 'before' })
          : prevId
            ? reorder(payload.id, prevId, { targetEquipped, position: 'after' })
            : reorder(payload.id, null, { targetEquipped });
        void promise.then((res) => {
          if (res && res.message) {
            setGearFeedback({ message: res.message, isError: !res.ok });
          }
        });
      } else {
        const reorderCustom = apiRef.current.reorderCustomItem;
        if (!reorderCustom) return;
        if (nextId) {
          void reorderCustom(payload.id, nextId, { targetEquipped, position: 'before' });
        } else if (prevId) {
          void reorderCustom(payload.id, prevId, { targetEquipped, position: 'after' });
        } else {
          void reorderCustom(payload.id, null, { targetEquipped });
        }
      }
    };

    const handleWindowKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && (activeDragRef.current || pendingDragRef.current)) {
        event.preventDefault();
        cleanupDragSession();
      }
    };

    window.addEventListener('pointermove', handleWindowPointerMove, { passive: false });
    window.addEventListener('pointerup', handleWindowPointerUp);
    window.addEventListener('pointercancel', cleanupDragSession);
    window.addEventListener('keydown', handleWindowKeyDown);
    return () => {
      window.removeEventListener('pointermove', handleWindowPointerMove);
      window.removeEventListener('pointerup', handleWindowPointerUp);
      window.removeEventListener('pointercancel', cleanupDragSession);
      window.removeEventListener('keydown', handleWindowKeyDown);
      cleanupDragSession();
    };
  }, [captureFlipRects, cleanupDragSession, startAutoScrollLoop]);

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

  const displayInventory = (() => {
    if (!previewOrder || previewOrder.kind !== 'inventory' || !activeDrag) {
      return filteredInventory;
    }
    const byId = new Map(filteredInventory.map((e) => [e.id, e]));
    const ordered: typeof filteredInventory = [];
    for (const id of previewOrder.ids) {
      const item = byId.get(id);
      if (!item) continue;
      ordered.push(
        id === activeDrag.id
          ? { ...item, equipped: previewOrder.targetEquipped }
          : item,
      );
      byId.delete(id);
    }
    byId.forEach((item) => ordered.push(item));
    return ordered;
  })();

  const displayCustomItems = (() => {
    if (!previewOrder || previewOrder.kind !== 'custom' || !activeDrag) {
      return filteredCustomItems;
    }
    const byId = new Map(filteredCustomItems.map((i) => [i.id, i]));
    const ordered: typeof filteredCustomItems = [];
    for (const id of previewOrder.ids) {
      const item = byId.get(id);
      if (!item) continue;
      ordered.push(
        id === activeDrag.id
          ? { ...item, equipped: previewOrder.targetEquipped }
          : item,
      );
      byId.delete(id);
    }
    byId.forEach((item) => ordered.push(item));
    return ordered;
  })();

  const equippedInventory = displayInventory.filter((e) => e.equipped);
  const unequippedInventory = displayInventory.filter((e) => !e.equipped);
  const equippedCustomItems = displayCustomItems.filter((i) => i.equipped);
  const unequippedCustomItems = displayCustomItems.filter((i) => !i.equipped);

  const equippedTotalCount = equippedInventory.length + equippedCustomItems.length;
  const unequippedTotalCount = unequippedInventory.length + unequippedCustomItems.length;

  const beginCardDrag = (
    event: React.PointerEvent<HTMLElement>,
    source: {
      kind: 'inventory' | 'custom';
      id: string;
      name: string;
      typeLabel?: string;
      rarityLabel?: string;
      weightLabel: string;
      quantity: number;
      equipped: boolean;
      isCustom?: boolean;
    },
    fromHandle: boolean,
  ): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (!fromHandle) {
      // On touch/pen, allow native page scroll across cards; only handle initiates drag
      if (event.pointerType !== 'mouse') return;
      const targetEl = event.target as HTMLElement | null;
      if (targetEl?.closest('button, a, input, select, textarea')) return;
    }

    const cardKey = `${source.kind}:${source.id}`;
    const cardEl =
      cardNodesRef.current.get(cardKey) ??
      (event.currentTarget.closest<HTMLElement>('[data-gear-card-key]') as HTMLElement | null);
    const rect = cardEl?.getBoundingClientRect();
    const width = rect && rect.width > 0 ? rect.width : 320;
    const offsetX = rect && rect.width > 0 ? event.clientX - rect.left : width / 2;
    const offsetY = rect && rect.height > 0 ? event.clientY - rect.top : 24;

    const initialIds =
      source.kind === 'inventory'
        ? filteredInventory.map((e) => e.id)
        : filteredCustomItems.map((i) => i.id);
    const initialEquippedById = new Map<string, boolean>(
      source.kind === 'inventory'
        ? filteredInventory.map((e) => [e.id, e.equipped])
        : filteredCustomItems.map((i) => [i.id, i.equipped]),
    );

    const payload: DragGearPayload = {
      kind: source.kind,
      id: source.id,
      name: source.name,
      typeLabel: source.typeLabel,
      rarityLabel: source.rarityLabel,
      weightLabel: source.weightLabel,
      quantity: source.quantity,
      initialEquipped: source.equipped,
      isCustom: source.isCustom,
      width,
      offsetX,
      offsetY,
      initialX: event.clientX - offsetX,
      initialY: event.clientY - offsetY,
    };

    const isTouchLike = event.pointerType !== 'mouse';
    if (fromHandle && isTouchLike) {
      event.preventDefault();
      // Immediately lift card under finger for crisp tactile feedback
      activeDragRef.current = {
        payload,
        ids: [...initialIds],
        initialIds: [...initialIds],
        initialEquippedById,
        targetEquipped: source.equipped,
        clientY: event.clientY,
      };
      lastSwapRef.current = { key: '', time: 0 };
      setActiveDrag(payload);
      setPreviewOrder({
        kind: source.kind,
        ids: [...initialIds],
        targetEquipped: source.equipped,
      });
      if (typeof document !== 'undefined') {
        document.body.style.userSelect = 'none';
      }
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(10);
      }
      startAutoScrollLoop();
      return;
    }

    if (fromHandle) {
      event.preventDefault();
    }
    pendingDragRef.current = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      startX: event.clientX,
      startY: event.clientY,
      threshold: fromHandle ? 3 : 6,
      payload,
      initialIds,
      initialEquippedById,
    };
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
    captureFlipRects();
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
    captureFlipRects();
    await api.reorderCustomItem(source.id, neighbor.id, {
      targetEquipped: source.equipped,
    });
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
            .filter((sec) => sec.visible && (sec.total > 0 || activeDrag !== null))
            .map((section) => {
              const isActiveDropSection =
                activeDrag !== null &&
                previewOrder !== null &&
                previewOrder.targetEquipped === section.targetEquipped;

              return (
                <section
                  key={section.key}
                  aria-label={section.title}
                  data-gear-section={section.key}
                  className="space-y-2.5"
                >
                  {/* Flat section heading + horizontal divider line */}
                  <div className="flex items-center gap-2.5 px-0.5">
                    <h3
                      className={cn(
                        'font-fantasy shrink-0 text-xs font-semibold uppercase tracking-widest transition-colors duration-200',
                        isActiveDropSection
                          ? 'text-[var(--fantasy-gold)] drop-shadow-[0_0_8px_var(--fantasy-accent-glow)]'
                          : 'text-[var(--fantasy-gold)]',
                      )}
                    >
                      {section.title} ({section.total})
                    </h3>
                    <div
                      className={cn(
                        'h-px flex-1 transition-colors duration-200',
                        isActiveDropSection
                          ? 'bg-[var(--fantasy-gold)]/70'
                          : 'bg-[var(--fantasy-border-outer)]/75',
                      )}
                    />
                  </div>

                  {section.total === 0 ? (
                    <div
                      className={cn(
                        'rounded-[3px] border border-dashed px-3 py-5 text-center text-xs transition-colors duration-200',
                        isActiveDropSection
                          ? 'border-[var(--fantasy-gold)]/70 bg-[var(--fantasy-accent)]/10 text-[var(--fantasy-gold)]'
                          : 'border-[var(--fantasy-border-outer)]/70 text-[var(--fantasy-muted)]',
                      )}
                    >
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
                        const isDraggingSelf =
                          activeDrag?.kind === 'inventory' &&
                          activeDrag.id === entry.id;
                        const canReorderInv = Boolean(api.reorderInventoryItem);
                        const dragSource = {
                          kind: 'inventory' as const,
                          id: entry.id,
                          name: entry.name,
                          typeLabel: compItem ? ITEM_TYPE_LABELS[compItem.type] : undefined,
                          rarityLabel:
                            compItem && compItem.rarity !== 'none'
                              ? ITEM_RARITY_LABELS[compItem.rarity]
                              : undefined,
                          weightLabel: `${formatWeight(totalItemWeight)} lb`,
                          quantity: entry.quantity,
                          equipped: entry.equipped,
                        };
                        const isSwitchingSection =
                          isDraggingSelf &&
                          previewOrder !== null &&
                          previewOrder.targetEquipped !== activeDrag.initialEquipped;

                        return (
                          <Card
                            key={entry.id}
                            ref={(el) => registerCardNode(cardKey, el)}
                            data-gear-card-key={cardKey}
                            onPointerDown={
                              canReorderInv
                                ? (e) => beginCardDrag(e, dragSource, false)
                                : undefined
                            }
                            className={cn(
                              'group relative rounded-[3px] p-3',
                              canReorderInv && !isDraggingSelf && 'md:cursor-grab',
                              isDraggingSelf &&
                                'border-dashed border-[var(--fantasy-gold)]/65 bg-[var(--fantasy-accent)]/[0.08] shadow-[inset_0_0_22px_var(--fantasy-accent-glow)]',
                            )}
                          >
                            {isDraggingSelf ? (
                              <div
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-0 flex items-center justify-center"
                              >
                                <span className="font-fantasy text-[11px] font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]/85">
                                  {isSwitchingSection
                                    ? section.targetEquipped
                                      ? 'Drop to equip here'
                                      : 'Drop to unequip here'
                                    : 'Drop here'}
                                </span>
                              </div>
                            ) : null}
                            <div
                              className={cn(
                                'space-y-2.5',
                                isDraggingSelf && 'pointer-events-none invisible',
                              )}
                            >
                              <div className="flex items-start justify-between gap-1.5">
                                {canReorderInv ? (
                                  <button
                                    type="button"
                                    aria-label={`Drag to reorder ${entry.name}`}
                                    title="Drag to reorder or move between Equipped and Unequipped"
                                    onPointerDown={(e) =>
                                      beginCardDrag(e, dragSource, true)
                                    }
                                    className="mt-1 flex min-h-[40px] w-7 shrink-0 cursor-grab items-center justify-center rounded-[2px] text-[var(--fantasy-muted)]/65 transition-colors hover:bg-white/5 hover:text-[var(--fantasy-gold)] active:cursor-grabbing touch-none"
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
                                          className="flex h-8 w-7 items-center justify-center rounded-[2px] text-[var(--fantasy-muted)] opacity-45 transition-opacity hover:bg-white/5 hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100 disabled:opacity-20 touch-manipulation"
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
                                          className="flex h-8 w-7 items-center justify-center rounded-[2px] text-[var(--fantasy-muted)] opacity-45 transition-opacity hover:bg-white/5 hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100 disabled:opacity-20 touch-manipulation"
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
                        const isDraggingSelf =
                          activeDrag?.kind === 'custom' &&
                          activeDrag.id === customItem.id;
                        const canReorderCustom = Boolean(api.reorderCustomItem);
                        const dragSource = {
                          kind: 'custom' as const,
                          id: customItem.id,
                          name: customItem.name,
                          typeLabel: ITEM_TYPE_LABELS[customItem.type],
                          weightLabel: `${formatWeight(customItem.weight * customItem.quantity)} lb`,
                          quantity: customItem.quantity,
                          equipped: customItem.equipped,
                          isCustom: true,
                        };
                        const isSwitchingSection =
                          isDraggingSelf &&
                          previewOrder !== null &&
                          previewOrder.targetEquipped !== activeDrag.initialEquipped;

                        return (
                          <Card
                            key={`custom-${customItem.id}`}
                            ref={(el) => registerCardNode(cardKey, el)}
                            data-gear-card-key={cardKey}
                            onPointerDown={
                              canReorderCustom
                                ? (e) => beginCardDrag(e, dragSource, false)
                                : undefined
                            }
                            className={cn(
                              'group relative rounded-[3px] p-3',
                              canReorderCustom && !isDraggingSelf && 'md:cursor-grab',
                              isDraggingSelf &&
                                'border-dashed border-[var(--fantasy-gold)]/65 bg-[var(--fantasy-accent)]/[0.08] shadow-[inset_0_0_22px_var(--fantasy-accent-glow)]',
                            )}
                          >
                            {isDraggingSelf ? (
                              <div
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-0 flex items-center justify-center"
                              >
                                <span className="font-fantasy text-[11px] font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]/85">
                                  {isSwitchingSection
                                    ? section.targetEquipped
                                      ? 'Drop to equip here'
                                      : 'Drop to unequip here'
                                    : 'Drop here'}
                                </span>
                              </div>
                            ) : null}
                            <div
                              className={cn(
                                'space-y-2.5',
                                isDraggingSelf && 'pointer-events-none invisible',
                              )}
                            >
                              <div className="flex items-start justify-between gap-1.5">
                                {canReorderCustom ? (
                                  <button
                                    type="button"
                                    aria-label={`Drag to reorder ${customItem.name}`}
                                    title="Drag to reorder or move between Equipped and Unequipped"
                                    onPointerDown={(e) =>
                                      beginCardDrag(e, dragSource, true)
                                    }
                                    className="mt-1 flex min-h-[40px] w-7 shrink-0 cursor-grab items-center justify-center rounded-[2px] text-[var(--fantasy-muted)]/65 transition-colors hover:bg-white/5 hover:text-[var(--fantasy-gold)] active:cursor-grabbing touch-none"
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
                                            className="flex h-8 w-7 items-center justify-center rounded-[2px] text-[var(--fantasy-muted)] opacity-45 transition-opacity hover:bg-white/5 hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100 disabled:opacity-20 touch-manipulation"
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
                                            className="flex h-8 w-7 items-center justify-center rounded-[2px] text-[var(--fantasy-muted)] opacity-45 transition-opacity hover:bg-white/5 hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100 disabled:opacity-20 touch-manipulation"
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

      {/* Live Floating Drag Overlay (follows cursor/finger at 60fps via transform) */}
      {activeDrag && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={overlayRef}
              aria-hidden="true"
              data-gear-drag-overlay="true"
              style={{
                width: `${activeDrag.width}px`,
                transform: `translate3d(${activeDrag.initialX}px, ${activeDrag.initialY}px, 0) scale(1.025) rotate(0.65deg)`,
              }}
              className="pointer-events-none fixed left-0 top-0 z-50 will-change-transform"
            >
              <div className="fantasy-card rounded-[3px] border border-[var(--fantasy-gold)]/80 bg-[var(--fantasy-surface)]/95 p-3 shadow-[0_22px_48px_rgba(0,0,0,0.82),0_0_24px_var(--fantasy-accent-glow)] backdrop-blur-md">
                <div className="flex items-start gap-2">
                  <div className="mt-1 flex h-8 w-6 shrink-0 items-center justify-center text-[var(--fantasy-gold)]">
                    <GripVertical className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold text-foreground">
                        {activeDrag.name}
                      </span>
                      {previewOrder &&
                      previewOrder.targetEquipped !== activeDrag.initialEquipped ? (
                        <Badge
                          variant={previewOrder.targetEquipped ? 'emerald' : 'secondary'}
                          className="shrink-0 rounded-[2px] px-1.5 py-0 text-[10px] font-bold uppercase tracking-wider"
                        >
                          {previewOrder.targetEquipped ? '→ Equip' : '→ Unequip'}
                        </Badge>
                      ) : (
                        <Badge
                          variant={activeDrag.initialEquipped ? 'emerald' : 'secondary'}
                          className="shrink-0 rounded-[2px] px-1.5 py-0 text-[10px]"
                        >
                          {activeDrag.initialEquipped ? 'Equipped' : 'Unequipped'}
                        </Badge>
                      )}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {activeDrag.isCustom ? <Badge variant="outline">Custom</Badge> : null}
                      {activeDrag.typeLabel ? (
                        <Badge variant="item">{activeDrag.typeLabel}</Badge>
                      ) : null}
                      {activeDrag.rarityLabel ? (
                        <Badge variant="outline">{activeDrag.rarityLabel}</Badge>
                      ) : null}
                      <Badge variant="secondary" className="font-mono">
                        {activeDrag.weightLabel}
                      </Badge>
                      {activeDrag.quantity > 1 ? (
                        <Badge variant="secondary" className="font-mono">
                          ×{activeDrag.quantity}
                        </Badge>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
