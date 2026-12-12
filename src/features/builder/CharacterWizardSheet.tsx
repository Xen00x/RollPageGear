import * as React from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  Backpack,
  Check,
  ChevronLeft,
  ChevronRight,
  Database,
  Dices,
  Loader2,
  Minus,
  PackagePlus,
  Plus,
  RotateCcw,
  Search,
  Shield,
  Sparkles,
  Swords,
  UserPlus,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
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
import { compendiumDb } from '@/db/compendiumDb';
import {
  ABILITY_KEYS,
  SKILL_KEYS,
  type AbilityKey,
  type CharacterRecord,
  type ChoiceSpec,
  type CompendiumBackground,
  type CompendiumClass,
  type CompendiumFeat,
  type CompendiumItem,
  type CompendiumSpecies,
  type CompendiumSpell,
  type CompendiumSubclass,
  type Edition,
  type FeatureEntry,
  type SkillKey,
} from '@/db/schemas';
import { userDb } from '@/db/userDb';
import { useAppStore } from '@/store/appStore';
import { validateCharacter } from '@/engine/characterValidator';
import { resolvePendingChoices, type PendingChoice } from '@/engine/choiceResolver';
import type { CompendiumContext } from '@/engine/compendiumContext';
import { ABILITY_LABELS, SKILL_LABELS } from '@/engine/constants';
import { computeCharacterSheet } from '@/engine/modifierPipeline';
import {
  buildSpellNameIndex,
  canonicalSpellKey,
  getClassPreparedOrKnownLimit,
  getEffectiveSubclassBonusSpells,
  getEffectiveSubclassExpandedSpellNames,
  getWizardSpellbookExpectedSize,
  hasClassSpellcastingAtLevel,
  resolveBonusSpellRef,
} from '@/engine/spellLimits';
import { AbilityAllocationControl } from '@/features/builder/AbilityAllocationControl';
import {
  adjustPointBuy,
  calculatePointBuySpent,
  canAdjustPointBuy,
  createEmptyWizardDraft,
  draftToPreviewCharacter,
  finalizeWizardDraft,
  getPointBuyCost,
  POINT_BUY_BUDGET,
  POINT_BUY_MIN,
  STANDARD_ARRAY,
  type DraftCurrency,
  type WizardDraft,
} from '@/features/builder/builderEngine';
import {
  clearWizardDraft,
  loadWizardDraft,
  saveWizardDraft,
} from '@/features/builder/wizardDraftStorage';
import { rollFormula } from '@/features/dice/diceEngine';
import { cn } from '@/lib/utils';

export interface CharacterWizardSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (character: CharacterRecord) => void | Promise<void>;
}

interface CompendiumSnapshot {
  species: CompendiumSpecies[];
  backgrounds: CompendiumBackground[];
  classes: CompendiumClass[];
  subclasses: CompendiumSubclass[];
  feats: CompendiumFeat[];
  items: CompendiumItem[];
  spells: CompendiumSpell[];
}

type ItemCategoryFilter = 'all' | 'weapon' | 'armor' | 'gear';

const STEP_META = [
  { index: 0, short: 'Basics', title: 'Character Basics' },
  { index: 1, short: 'Origin', title: 'Species & Background' },
  { index: 2, short: 'Class', title: 'Class, Subclass & Skills' },
  { index: 3, short: 'Abilities', title: 'Ability Scores' },
  { index: 4, short: 'Gear', title: 'Spells & Gear' },
  { index: 5, short: 'Review', title: 'Final Review' },
] as const;

const ABILITY_SHORT: Record<AbilityKey, string> = {
  str: 'STR',
  dex: 'DEX',
  con: 'CON',
  int: 'INT',
  wis: 'WIS',
  cha: 'CHA',
};

const SKILL_KEY_SET = new Set<string>(SKILL_KEYS);
const ABILITY_KEY_SET = new Set<string>(ABILITY_KEYS);

const DEFAULT_LANGUAGE_OPTIONS = [
  'Common',
  'Elvish',
  'Dwarvish',
  'Halfling',
  'Gnomish',
  'Orc',
  'Draconic',
  'Giant',
  'Goblin',
  'Sylvan',
  'Infernal',
  'Celestial',
];

const DEFAULT_TOOL_OPTIONS = [
  "Thieves' Tools",
  "Smith's Tools",
  "Alchemist's Supplies",
  "Herbalism Kit",
  "Calligrapher's Supplies",
  "Navigator's Tools",
  'Disguise Kit',
  'Gaming Set',
  'Musical Instrument',
];

function isSkillKey(value: string): value is SkillKey {
  return SKILL_KEY_SET.has(value);
}

function isAbilityKey(value: string): value is AbilityKey {
  return ABILITY_KEY_SET.has(value);
}

function formatMod(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`;
}

function toRecord<T extends { id: string }>(rows: T[]): Record<string, T> {
  const out: Record<string, T> = {};
  for (const row of rows) {
    out[row.id] = row;
  }
  return out;
}

function formatSkillLabel(skill: string): string {
  return isSkillKey(skill) ? SKILL_LABELS[skill] : skill;
}

function isValidStandardArrayPermutation(abilities: WizardDraft['baseAbilities']): boolean {
  const values = ABILITY_KEYS.map((k) => abilities[k]).sort((a, b) => b - a);
  return (
    values.length === STANDARD_ARRAY.length &&
    values.every((v, idx) => v === STANDARD_ARRAY[idx])
  );
}

function isValidPointBuyRecord(abilities: WizardDraft['baseAbilities']): boolean {
  const allInRange = ABILITY_KEYS.every(
    (k) => abilities[k] >= POINT_BUY_MIN && abilities[k] <= 15,
  );
  return allInRange && calculatePointBuySpent(abilities) <= POINT_BUY_BUDGET;
}

/**
 * Maps each ability key to a distinct slot index in `pool` so duplicate rolled numbers
 * can be assigned independently without colliding.
 */
function resolvePoolSlotAssignment(
  abilities: WizardDraft['baseAbilities'],
  pool: number[],
): Record<AbilityKey, number> {
  const usedIndices = new Set<number>();
  const result: Record<AbilityKey, number> = {
    str: -1,
    dex: -1,
    con: -1,
    int: -1,
    wis: -1,
    cha: -1,
  };

  for (const key of ABILITY_KEYS) {
    const target = abilities[key];
    const idx = pool.findIndex((val, i) => val === target && !usedIndices.has(i));
    if (idx !== -1) {
      usedIndices.add(idx);
      result[key] = idx;
    }
  }

  for (const key of ABILITY_KEYS) {
    if (result[key] !== -1) continue;
    const freeIdx = pool.findIndex((_, i) => !usedIndices.has(i));
    if (freeIdx !== -1) {
      usedIndices.add(freeIdx);
      result[key] = freeIdx;
    }
  }

  return result;
}

type CurrencyDenom = keyof DraftCurrency;

function parseCurrencyLabel(label: string): { denom: CurrencyDenom; amount: number } | null {
  const match = label.trim().match(/^(\d+)\s*(cp|sp|ep|gp|pp)\.?$/i);
  if (!match?.[1] || !match[2]) return null;
  const amount = Number.parseInt(match[1], 10);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return {
    denom: match[2].toLowerCase() as CurrencyDenom,
    amount,
  };
}

export function matchCompendiumItemByEquipmentLabel(
  label: string,
  items: CompendiumItem[],
): { item: CompendiumItem; count: number } | null {
  let trimmed = label.trim();
  if (!trimmed) return null;

  // Never match currency strings against item names
  if (parseCurrencyLabel(trimmed)) {
    return null;
  }

  // Handle legacy "(a) a quarterstaff or (b) a dagger" strings by taking Option (a)
  if (/^\(a\)\s+/i.test(trimmed)) {
    trimmed = trimmed
      .replace(/^\(a\)\s+/i, '')
      .split(/\s+or\s+\(b\)\s+/i)[0]
      ?.trim() ?? '';
  }
  trimmed = trimmed.replace(/^(?:a|an)\s+/i, '').trim();
  if (!trimmed) return null;

  // Quantity formats: "2x Dagger", "2 Daggers", "Arrows (20)"
  let count = 1;
  let rawName = trimmed;

  const multMatch = trimmed.match(/^(\d+)\s*x\s+(.+)$/i);
  const spaceNumMatch = !multMatch ? trimmed.match(/^(\d+)\s+(.+)$/) : null;
  const parenNumMatch =
    !multMatch && !spaceNumMatch ? trimmed.match(/^(.+?)\s*\((\d+)\)$/) : null;

  if (multMatch?.[1] && multMatch[2]) {
    count = Math.max(1, Number.parseInt(multMatch[1], 10));
    rawName = multMatch[2].trim();
  } else if (spaceNumMatch?.[1] && spaceNumMatch[2]) {
    count = Math.max(1, Number.parseInt(spaceNumMatch[1], 10));
    rawName = spaceNumMatch[2].trim();
  } else if (parenNumMatch?.[1] && parenNumMatch[2]) {
    rawName = parenNumMatch[1].trim();
    count = Math.max(1, Number.parseInt(parenNumMatch[2], 10));
  }

  const lowerName = rawName.toLowerCase();
  if (parseCurrencyLabel(lowerName) || /^(cp|sp|ep|gp|pp)$/i.test(lowerName)) {
    return null;
  }

  const baseWithoutParen = lowerName.replace(/\s*\([^)]*\)\s*$/, '').trim();
  const singularName =
    lowerName.endsWith('s') && lowerName.length > 3 ? lowerName.slice(0, -1) : lowerName;

  const candidates = [lowerName, singularName];
  if (baseWithoutParen && baseWithoutParen !== lowerName) {
    candidates.push(baseWithoutParen);
  }
  if (lowerName === 'spellbook') {
    candidates.push('book');
  }

  for (const candidate of candidates) {
    const exact = items.find((item) => item.name.toLowerCase() === candidate);
    if (exact) {
      return { item: exact, count };
    }
  }

  if (baseWithoutParen.length >= 4) {
    const escaped = baseWithoutParen.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const wordRegex = new RegExp(`\\b${escaped}\\b`, 'i');
    const wordMatch = items.find((item) => wordRegex.test(item.name));
    if (wordMatch) {
      return { item: wordMatch, count };
    }
  }

  return null;
}

export function resolveStarterKit(
  selectedClass: CompendiumClass | null,
  selectedBackground: CompendiumBackground | null,
  items: CompendiumItem[],
): { itemIds: string[]; currency: DraftCurrency } {
  const kitIds: string[] = [];
  const currency: DraftCurrency = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
  const rawLabels = [
    ...(selectedClass?.startingEquipment ?? []),
    ...(selectedBackground?.startingEquipment ?? []),
  ];

  for (const label of rawLabels) {
    const parsedCoin = parseCurrencyLabel(label);
    if (parsedCoin) {
      currency[parsedCoin.denom] += parsedCoin.amount;
      continue;
    }
    const matched = matchCompendiumItemByEquipmentLabel(label, items);
    if (!matched) continue;
    for (let i = 0; i < matched.count; i += 1) {
      kitIds.push(matched.item.id);
    }
  }

  if (selectedClass && rawLabels.length === 0) {
    const fallbackWeapon =
      selectedClass.primaryAbilities.includes('dex')
        ? items.find((i) => i.type === 'weapon' && i.name.toLowerCase() === 'rapier') ??
          items.find((i) => i.type === 'weapon' && i.name.toLowerCase() === 'dagger')
        : items.find((i) => i.type === 'weapon' && i.name.toLowerCase() === 'longsword') ??
          items.find((i) => i.type === 'weapon');
    if (fallbackWeapon) kitIds.push(fallbackWeapon.id);

    if (selectedClass.armorProficiencies.length > 0) {
      const profsLower = selectedClass.armorProficiencies.map((p) => p.toLowerCase());
      const preferredArmor = profsLower.some((p) => p.includes('heavy'))
        ? items.find((i) => i.armor?.category === 'heavy')
        : profsLower.some((p) => p.includes('medium'))
          ? items.find((i) => i.armor?.category === 'medium')
          : items.find((i) => i.armor?.category === 'light');
      if (preferredArmor) kitIds.push(preferredArmor.id);
    }

    const isCaster =
      selectedClass.casterProgression !== undefined &&
      selectedClass.casterProgression !== 'none';
    if (isCaster) {
      const focus = items.find(
        (i) =>
          i.name.toLowerCase() === 'component pouch' ||
          i.name.toLowerCase() === 'arcane focus',
      );
      if (focus) kitIds.push(focus.id);
    }
  }

  return { itemIds: kitIds, currency };
}

function getPendingChoiceTargetStep(choice: PendingChoice): number {
  switch (choice.category) {
    case 'species':
    case 'background':
    case 'feat':
      return 1;
    case 'ability':
      return choice.selectionKey.startsWith('feat_ability:') ? 1 : 1;
    case 'class':
    case 'subclass':
    case 'skill':
    case 'featureChoice':
      return 2;
    case 'asi':
      return 2;
  }
}

function firstEntrySnippet(entries: CompendiumClass['entries'] | undefined): string {
  if (!entries || entries.length === 0) return '';
  for (const node of entries) {
    if (typeof node === 'string') {
      return node.replace(
        /\{@([a-zA-Z0-9]+)\s+([^|}]+)(?:\|([^|}]*))?(?:\|([^}]*))?\}/g,
        (_m, rawTag: string, first: string, _second?: string, third?: string) => {
          const tag = rawTag.toLowerCase();
          if (tag === 'filter' || tag === 'book' || tag === 'adventure' || tag === 'link') {
            return first.trim();
          }
          const cleanThird = third?.trim() ?? '';
          if (cleanThird.length > 0 && !cleanThird.includes('=') && !/^\d+$/.test(cleanThird)) {
            return cleanThird;
          }
          return first.trim();
        },
      );
    }
  }
  return '';
}

export function CharacterWizardSheet({
  open,
  onOpenChange,
  onCreated,
}: CharacterWizardSheetProps): React.JSX.Element {
  const [draft, setDraft] = React.useState<WizardDraft>(() => createEmptyWizardDraft('2024'));
  const [restoredFromDraft, setRestoredFromDraft] = React.useState(false);
  const [isHydrated, setIsHydrated] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [lastRollSummary, setLastRollSummary] = React.useState<string | null>(null);
  const syncStatus = useAppStore((s) => s.syncStatus);
  const syncError = useAppStore((s) => s.syncError);
  const manifest = useAppStore((s) => s.manifest);
  const compendiumRevision = useAppStore((s) => s.compendiumRevision);
  const setCompendiumSourceOpen = useAppStore((s) => s.setCompendiumSourceOpen);

  const [speciesSearch, setSpeciesSearch] = React.useState('');
  const [speciesSourceFilter, setSpeciesSourceFilter] = React.useState<string>('all');
  const [backgroundSearch, setBackgroundSearch] = React.useState('');
  const [backgroundSourceFilter, setBackgroundSourceFilter] = React.useState<string>('all');
  const [classSearch, setClassSearch] = React.useState('');
  const [classSourceFilter, setClassSourceFilter] = React.useState<string>('all');
  const [itemSearch, setItemSearch] = React.useState('');
  const [itemFilter, setItemFilter] = React.useState<ItemCategoryFilter>('all');
  const [itemDisplayLimit, setItemDisplayLimit] = React.useState(60);
  const [customChoiceInput, setCustomChoiceInput] = React.useState<Record<string, string>>({});

  const bodyRef = React.useRef<HTMLDivElement | null>(null);
  const userEditedRef = React.useRef(false);
  const suppressAutosaveRef = React.useRef(false);
  const autosaveTimerRef = React.useRef<number | null>(null);

  // Hydrate saved draft when sheet opens (never clobber user input typed before hydration completes)
  React.useEffect(() => {
    if (!open) {
      if (autosaveTimerRef.current !== null) {
        window.clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
      setIsHydrated(false);
      return;
    }

    let cancelled = false;
    suppressAutosaveRef.current = false;
    userEditedRef.current = false;
    setIsHydrated(false);
    setSubmitError(null);

    void loadWizardDraft().then((saved) => {
      if (cancelled) return;
      if (userEditedRef.current) {
        // User already began editing on Step 1 before async draft read resolved; preserve their input
        setRestoredFromDraft(false);
        setIsHydrated(true);
        return;
      }
      if (saved) {
        setDraft(saved);
        setRestoredFromDraft(true);
      } else {
        setDraft(createEmptyWizardDraft('2024'));
        setRestoredFromDraft(false);
      }
      setIsHydrated(true);
    });

    return () => {
      cancelled = true;
    };
  }, [open]);

  // Debounced autosave (~200ms) while open & hydrated (cancelled immediately on Finish/Reset)
  React.useEffect(() => {
    if (!open || !isHydrated || suppressAutosaveRef.current) return;
    if (!restoredFromDraft && !userEditedRef.current) return;

    const timer = window.setTimeout(() => {
      autosaveTimerRef.current = null;
      if (suppressAutosaveRef.current) return;
      void saveWizardDraft(draft);
    }, 200);
    autosaveTimerRef.current = timer;

    return () => {
      window.clearTimeout(timer);
      if (autosaveTimerRef.current === timer) {
        autosaveTimerRef.current = null;
      }
    };
  }, [draft, open, isHydrated, restoredFromDraft]);

  // Scroll body to top when step changes
  React.useEffect(() => {
    bodyRef.current?.parentElement?.scrollTo?.({ top: 0 });
  }, [draft.step]);

  // Load edition-filtered compendium entities via useLiveQuery
  const compendiumData = useLiveQuery<CompendiumSnapshot>(
    async () => {
      const edition = draft.edition;
      const [species, backgrounds, classes, subclasses, feats, items, spells] =
        await Promise.all([
          compendiumDb.species.where('edition').equals(edition).sortBy('name'),
          compendiumDb.backgrounds.where('edition').equals(edition).sortBy('name'),
          compendiumDb.classes.where('edition').equals(edition).sortBy('name'),
          compendiumDb.subclasses.where('edition').equals(edition).sortBy('name'),
          compendiumDb.feats.where('edition').equals(edition).sortBy('name'),
          compendiumDb.items.where('edition').equals(edition).sortBy('name'),
          compendiumDb.spells.where('edition').equals(edition).sortBy('name'),
        ]);
      return { species, backgrounds, classes, subclasses, feats, items, spells };
    },
    [draft.edition, syncStatus, compendiumRevision, manifest?.contentHash],
  );

  const speciesList = compendiumData?.species ?? [];
  const backgroundsList = compendiumData?.backgrounds ?? [];
  const classesList = compendiumData?.classes ?? [];
  const subclassesList = compendiumData?.subclasses ?? [];
  const featsList = compendiumData?.feats ?? [];
  const itemsList = compendiumData?.items ?? [];
  const spellsList = compendiumData?.spells ?? [];

  const speciesById = React.useMemo(() => toRecord(speciesList), [speciesList]);
  const backgroundsById = React.useMemo(() => toRecord(backgroundsList), [backgroundsList]);
  const classesById = React.useMemo(() => toRecord(classesList), [classesList]);
  const subclassesById = React.useMemo(() => toRecord(subclassesList), [subclassesList]);
  const featsById = React.useMemo(() => toRecord(featsList), [featsList]);
  const itemsById = React.useMemo(() => toRecord(itemsList), [itemsList]);
  const spellsById = React.useMemo(() => toRecord(spellsList), [spellsList]);

  const selectedSpecies = draft.speciesId ? (speciesById[draft.speciesId] ?? null) : null;
  const selectedBackground = draft.backgroundId
    ? (backgroundsById[draft.backgroundId] ?? null)
    : null;
  const selectedClass = draft.classId ? (classesById[draft.classId] ?? null) : null;
  const selectedSubclass = draft.subclassId
    ? (subclassesById[draft.subclassId] ?? null)
    : null;

  const ctx = React.useMemo<CompendiumContext>(
    () => ({
      classes: classesById,
      subclasses: subclassesById,
      species: selectedSpecies,
      background: selectedBackground,
      feats: featsById,
      items: itemsById,
      spells: spellsById,
    }),
    [
      classesById,
      subclassesById,
      selectedSpecies,
      selectedBackground,
      featsById,
      itemsById,
      spellsById,
    ],
  );

  const previewCharacter = React.useMemo(
    () => draftToPreviewCharacter(draft, ctx),
    [draft, ctx],
  );
  const previewSheet = React.useMemo(
    () => computeCharacterSheet(previewCharacter, ctx),
    [previewCharacter, ctx],
  );
  const pendingChoices = React.useMemo(
    () => resolvePendingChoices(previewCharacter, ctx),
    [previewCharacter, ctx],
  );

  const updateDraft = React.useCallback(
    (updater: (prev: WizardDraft) => WizardDraft) => {
      userEditedRef.current = true;
      setDraft((prev) => {
        const next = updater(prev);
        return { ...next, updatedAt: Date.now() };
      });
    },
    [],
  );

  const setStep = (step: number): void => {
    const clamped = Math.max(0, Math.min(5, step));
    updateDraft((prev) => ({ ...prev, step: clamped }));
  };

  const handleResetDraft = async (): Promise<void> => {
    if (autosaveTimerRef.current !== null) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    suppressAutosaveRef.current = true;
    await clearWizardDraft();
    userEditedRef.current = false;
    setDraft(createEmptyWizardDraft(draft.edition));
    setRestoredFromDraft(false);
    setSubmitError(null);
    setLastRollSummary(null);
    suppressAutosaveRef.current = false;
  };

  const handleEditionChange = (edition: Edition): void => {
    if (edition === draft.edition) return;
    setSpeciesSearch('');
    setSpeciesSourceFilter('all');
    setBackgroundSearch('');
    setBackgroundSourceFilter('all');
    setClassSearch('');
    setClassSourceFilter('all');
    updateDraft((prev) => ({
      ...prev,
      edition,
      useTashaAbilityRules: false,
      speciesId: null,
      backgroundId: null,
      classId: null,
      subclassId: undefined,
      selections: {},
      preparedSpellIds: [],
      starterItemIds: [],
    }));
  };

  const handleSelectSpecies = (speciesId: string): void => {
    updateDraft((prev) => {
      if (prev.speciesId === speciesId) return prev;
      const nextSelections = { ...prev.selections };
      delete nextSelections['species:originFeat'];
      delete nextSelections['species:ability'];
      delete nextSelections['species:skills'];
      return {
        ...prev,
        speciesId,
        selections: nextSelections,
      };
    });
  };

  const handleSelectBackground = (backgroundId: string): void => {
    const bg = backgroundsById[backgroundId];
    updateDraft((prev) => {
      if (prev.backgroundId === backgroundId) return prev;
      const nextSelections = { ...prev.selections };
      if (bg?.abilityBonusOptions && nextSelections['background:ability']) {
        const allowed = new Set<string>(bg.abilityBonusOptions);
        nextSelections['background:ability'] = nextSelections['background:ability'].filter(
          (token) => {
            const ability = token.split(':')[0]?.trim() ?? '';
            return allowed.has(ability);
          },
        );
      } else {
        delete nextSelections['background:ability'];
      }
      return {
        ...prev,
        backgroundId,
        selections: nextSelections,
      };
    });
  };

  const handleSelectClass = (classId: string): void => {
    updateDraft((prev) => {
      if (prev.classId === classId) return prev;
      const prevClass = prev.classId ? classesById[prev.classId] : undefined;
      const prevSubclass = prev.subclassId ? subclassesById[prev.subclassId] : undefined;
      const nextSelections = { ...prev.selections };

      if (prev.classId) {
        delete nextSelections[`class:skills:${prev.classId}`];
      }
      if (prevClass) {
        for (const features of Object.values(prevClass.featuresByLevel)) {
          for (const feat of features) {
            if (feat.choiceSpec) {
              delete nextSelections[feat.choiceSpec.id];
            }
          }
        }
      }
      if (prevSubclass) {
        for (const features of Object.values(prevSubclass.featuresByLevel)) {
          for (const feat of features) {
            if (feat.choiceSpec) {
              delete nextSelections[feat.choiceSpec.id];
            }
          }
        }
      }

      return {
        ...prev,
        classId,
        subclassId: undefined,
        selections: nextSelections,
        preparedSpellIds: [],
        knownSpellIds: [],
      };
    });
  };

  const updateSelectionKey = (key: string, values: string[]): void => {
    updateDraft((prev) => ({
      ...prev,
      selections: {
        ...prev.selections,
        [key]: values,
      },
    }));
  };

  const handleMethodChange = (method: WizardDraft['abilityGenMethod']): void => {
    updateDraft((prev) => {
      let nextAbilities = { ...prev.baseAbilities };

      if (method === 'pointBuy' && !isValidPointBuyRecord(nextAbilities)) {
        nextAbilities = {
          str: POINT_BUY_MIN,
          dex: POINT_BUY_MIN,
          con: POINT_BUY_MIN,
          int: POINT_BUY_MIN,
          wis: POINT_BUY_MIN,
          cha: POINT_BUY_MIN,
        };
      } else if (
        method === 'standardArray' &&
        !isValidStandardArrayPermutation(nextAbilities)
      ) {
        nextAbilities = {
          str: STANDARD_ARRAY[0],
          dex: STANDARD_ARRAY[1],
          con: STANDARD_ARRAY[2],
          int: STANDARD_ARRAY[3],
          wis: STANDARD_ARRAY[4],
          cha: STANDARD_ARRAY[5],
        };
      }

      return {
        ...prev,
        abilityGenMethod: method,
        baseAbilities: nextAbilities,
      };
    });
  };

  const handleRollAbilityScores = (): void => {
    const rolls = Array.from({ length: 6 }, () =>
      rollFormula({ label: 'Ability Score Roll', formula: '4d6kh3' }),
    );
    const pool = rolls.map((r) => r.total).sort((a, b) => b - a);

    const summary = rolls
      .map((r) => {
        const term = r.terms[0];
        if (!term) return String(r.total);
        return `${r.total} (${term.keptRolls.join('+')})`;
      })
      .join(' · ');
    setLastRollSummary(summary);

    updateDraft((prev) => ({
      ...prev,
      abilityGenMethod: 'rolled',
      rolledPool: pool,
      baseAbilities: {
        str: pool[0] ?? 10,
        dex: pool[1] ?? 10,
        con: pool[2] ?? 10,
        int: pool[3] ?? 10,
        wis: pool[4] ?? 10,
        cha: pool[5] ?? 10,
      },
    }));
  };

  const handleAssignStandardValue = (ability: AbilityKey, nextValue: number): void => {
    updateDraft((prev) => {
      const currentValue = prev.baseAbilities[ability];
      if (currentValue === nextValue) return prev;
      const otherKey = ABILITY_KEYS.find(
        (k) => k !== ability && prev.baseAbilities[k] === nextValue,
      );
      const nextAbilities: WizardDraft['baseAbilities'] = {
        ...prev.baseAbilities,
        [ability]: nextValue,
      };
      if (otherKey) {
        nextAbilities[otherKey] = currentValue;
      }
      return {
        ...prev,
        baseAbilities: nextAbilities,
      };
    });
  };

  const handleAssignRolledSlot = (ability: AbilityKey, nextSlotIdx: number): void => {
    updateDraft((prev) => {
      const pool = prev.rolledPool;
      const nextValue = pool[nextSlotIdx];
      if (nextValue === undefined) return prev;

      const assignment = resolvePoolSlotAssignment(prev.baseAbilities, pool);
      const currentSlotIdx = assignment[ability];
      if (currentSlotIdx === nextSlotIdx) return prev;

      const swapAbility = ABILITY_KEYS.find(
        (k) => k !== ability && assignment[k] === nextSlotIdx,
      );

      const nextAbilities: WizardDraft['baseAbilities'] = {
        ...prev.baseAbilities,
        [ability]: nextValue,
      };
      if (swapAbility && currentSlotIdx >= 0) {
        const oldVal = pool[currentSlotIdx];
        if (oldVal !== undefined) {
          nextAbilities[swapAbility] = oldVal;
        }
      }

      return {
        ...prev,
        baseAbilities: nextAbilities,
      };
    });
  };

  const handleFinish = async (saveAsDraft = false): Promise<void> => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setSubmitError(null);
    // Cancel any pending debounced autosave so the finished hero is never re-saved as a draft
    suppressAutosaveRef.current = true;
    if (autosaveTimerRef.current !== null) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }

    try {
      const rulesMode = draft.rulesMode ?? 'strict';
      const record = finalizeWizardDraft(draft, ctx, undefined, {
        isDraft: saveAsDraft,
        enforceStrictValidation: !saveAsDraft && rulesMode === 'strict',
      });
      await userDb.characters.put(record);
      await clearWizardDraft();
      userEditedRef.current = false;
      setRestoredFromDraft(false);
      setDraft(createEmptyWizardDraft('2024'));
      await onCreated(record);
      onOpenChange(false);
    } catch (err) {
      suppressAutosaveRef.current = false;
      const message =
        err instanceof Error
          ? err.message
          : 'Failed to create character. Please check your selections.';
      setSubmitError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Derived data for Steps 2, 3, 4, 5
  const originFeats = React.useMemo(
    () => featsList.filter((f) => f.category === 'origin'),
    [featsList],
  );

  const backgroundOriginFeat = selectedBackground?.originFeatId
    ? (featsById[selectedBackground.originFeatId] ?? null)
    : null;

  const is2024Human =
    draft.edition === '2024' &&
    selectedSpecies !== null &&
    selectedSpecies.name.trim().toLowerCase() === 'human';

  const classSubclasses = React.useMemo(
    () =>
      selectedClass
        ? subclassesList.filter((sub) => sub.classId === selectedClass.id)
        : [],
    [selectedClass, subclassesList],
  );

  const levelOneFeatureChoices = React.useMemo<
    { feature: FeatureEntry; spec: ChoiceSpec }[]
  >(() => {
    if (!selectedClass) return [];
    const features: FeatureEntry[] = [...(selectedClass.featuresByLevel['1'] ?? [])];
    if (selectedClass.subclassLevel === 1 && selectedSubclass) {
      features.push(...(selectedSubclass.featuresByLevel['1'] ?? []));
    }
    const specs: { feature: FeatureEntry; spec: ChoiceSpec }[] = [];
    for (const feat of features) {
      const spec = feat.choiceSpec;
      if (!spec || spec.kind === 'subclass') continue;
      if ((spec.requiredLevel ?? feat.level) > 1) continue;
      specs.push({ feature: feat, spec });
    }
    return specs;
  }, [selectedClass, selectedSubclass]);

  const hasLevelOneSpellcasting = React.useMemo(
    () =>
      Boolean(
        selectedClass &&
          hasClassSpellcastingAtLevel(
            selectedClass,
            selectedSubclass ?? undefined,
            1,
            draft.edition,
            selectedClass.id,
            selectedSubclass?.id,
          ),
      ),
    [selectedClass, selectedSubclass, draft.edition],
  );

  const classSpells = React.useMemo(() => {
    if (!selectedClass || !hasLevelOneSpellcasting) {
      return { cantrips: [] as CompendiumSpell[], level1: [] as CompendiumSpell[] };
    }
    const classNameLower = selectedClass.name.toLowerCase();
    const expandedNames = getEffectiveSubclassExpandedSpellNames(
      selectedSubclass ?? undefined,
      1,
    );
    const matching = spellsList.filter(
      (s) =>
        s.level <= 1 &&
        (s.classes.some((c) => c.trim().toLowerCase() === classNameLower) ||
          (s.level === 1 && expandedNames.has(canonicalSpellKey(s.name)))),
    );
    return {
      cantrips: matching.filter((s) => s.level === 0),
      level1: matching.filter((s) => s.level === 1),
    };
  }, [selectedClass, selectedSubclass, hasLevelOneSpellcasting, spellsList]);

  const isWizardSelected =
    selectedClass?.name.trim().toLowerCase() === 'wizard';
  const wizardExpectedSpellbook = isWizardSelected ? getWizardSpellbookExpectedSize(1) : 0;
  const wizardMaxPrepared = React.useMemo(() => {
    if (!isWizardSelected || !selectedClass) return 0;
    return (
      getClassPreparedOrKnownLimit(
        selectedClass,
        selectedSubclass ?? undefined,
        1,
        draft.edition,
        previewSheet.abilities.int.modifier,
        selectedClass.id,
        selectedSubclass?.id,
      ) ?? 4
    );
  }, [
    isWizardSelected,
    selectedClass,
    selectedSubclass,
    draft.edition,
    previewSheet.abilities.int.modifier,
  ]);

  const wizardSpellbookIds = React.useMemo(() => {
    const combined = new Set<string>([
      ...(draft.knownSpellIds ?? []),
      ...draft.preparedSpellIds,
    ]);
    return Array.from(combined);
  }, [draft.knownSpellIds, draft.preparedSpellIds]);

  const wizardSpellbookLeveledIds = React.useMemo(
    () =>
      wizardSpellbookIds.filter((id) => {
        const sp = spellsById[id];
        return sp ? sp.level >= 1 : false;
      }),
    [wizardSpellbookIds, spellsById],
  );

  const wizardPreparedLeveledIds = React.useMemo(
    () =>
      draft.preparedSpellIds.filter((id) => {
        const sp = spellsById[id];
        return sp ? sp.level >= 1 : false;
      }),
    [draft.preparedSpellIds, spellsById],
  );

  const subclassBonusLevel1Spells = React.useMemo(() => {
    const effectiveBonus = getEffectiveSubclassBonusSpells(
      selectedSubclass ?? undefined,
      previewCharacter,
    );
    if (!effectiveBonus) return [] as CompendiumSpell[];
    const refs = effectiveBonus['1'] ?? [];
    const byId = new Map<string, CompendiumSpell>(Object.entries(spellsById));
    const byName = buildSpellNameIndex(byId.values());
    const allowCrossEdition = (draft.rulesMode ?? 'strict') !== 'strict';
    const resolved: CompendiumSpell[] = [];
    for (const ref of refs) {
      const match = resolveBonusSpellRef(ref, byId, byName, draft.edition, {
        allowCrossEdition,
      });
      if (match) resolved.push(match);
    }
    return resolved;
  }, [draft.edition, draft.rulesMode, previewCharacter, selectedSubclass, spellsById]);

  const wizardValidation = React.useMemo(
    () =>
      validateCharacter(previewCharacter, ctx, {
        spellsById: new Map(Object.entries(spellsById)),
      }),
    [previewCharacter, ctx, spellsById],
  );
  const canFinalizeStrictRaw =
    Boolean(draft.classId) &&
    ((draft.rulesMode ?? 'strict') !== 'strict' ||
      (wizardValidation.valid && pendingChoices.length === 0));

  const filteredItems = React.useMemo(() => {
    const query = itemSearch.trim().toLowerCase();
    return itemsList.filter((item) => {
      if (itemFilter === 'weapon' && item.type !== 'weapon') return false;
      if (
        itemFilter === 'armor' &&
        item.type !== 'armor' &&
        item.type !== 'shield'
      ) {
        return false;
      }
      if (
        itemFilter === 'gear' &&
        (item.type === 'weapon' || item.type === 'armor' || item.type === 'shield')
      ) {
        return false;
      }
      if (query && !item.name.toLowerCase().includes(query)) return false;
      return true;
    });
  }, [itemsList, itemFilter, itemSearch]);

  const pointBuySpent = calculatePointBuySpent(draft.baseAbilities);
  const pointBuyRemaining = POINT_BUY_BUDGET - pointBuySpent;
  const rolledAssignment = React.useMemo(
    () => resolvePoolSlotAssignment(draft.baseAbilities, draft.rolledPool),
    [draft.baseAbilities, draft.rolledPool],
  );

  const speciesSources = React.useMemo(
    () => Array.from(new Set(speciesList.map((s) => s.source))).sort(),
    [speciesList],
  );
  const filteredSpeciesList = React.useMemo(() => {
    const q = speciesSearch.trim().toLowerCase();
    return speciesList.filter((sp) => {
      if (speciesSourceFilter !== 'all' && sp.source !== speciesSourceFilter) {
        return false;
      }
      if (q && !sp.name.toLowerCase().includes(q) && !sp.source.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [speciesList, speciesSearch, speciesSourceFilter]);

  const backgroundSources = React.useMemo(
    () => Array.from(new Set(backgroundsList.map((b) => b.source))).sort(),
    [backgroundsList],
  );
  const filteredBackgroundsList = React.useMemo(() => {
    const q = backgroundSearch.trim().toLowerCase();
    return backgroundsList.filter((bg) => {
      if (backgroundSourceFilter !== 'all' && bg.source !== backgroundSourceFilter) {
        return false;
      }
      if (q && !bg.name.toLowerCase().includes(q) && !bg.source.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [backgroundsList, backgroundSearch, backgroundSourceFilter]);

  const classSources = React.useMemo(
    () => Array.from(new Set(classesList.map((c) => c.source))).sort(),
    [classesList],
  );
  const filteredClassesList = React.useMemo(() => {
    const q = classSearch.trim().toLowerCase();
    return classesList.filter((cls) => {
      if (classSourceFilter !== 'all' && cls.source !== classSourceFilter) {
        return false;
      }
      if (q && !cls.name.toLowerCase().includes(q) && !cls.source.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [classesList, classSearch, classSourceFilter]);

  const visibleFilteredItems = React.useMemo(
    () => filteredItems.slice(0, itemDisplayLimit),
    [filteredItems, itemDisplayLimit],
  );

  const totalCompendiumEntries = React.useMemo(() => {
    if (!manifest) return 0;
    const c = manifest.counts;
    return (
      c.spell +
      c.class +
      c.subclass +
      c.species +
      c.background +
      c.feat +
      c.item +
      c.rule
    );
  }, [manifest]);

  const sourceLabelRow = useLiveQuery(
    () => compendiumDb.meta.get('sourceLabel'),
    [syncStatus, compendiumRevision, manifest?.contentHash],
  );
  const activeLibraryLabel =
    typeof sourceLabelRow?.value === 'string' && sourceLabelRow.value.trim().length > 0
      ? sourceLabelRow.value
      : 'Core SRD 5.1 & 5.2';

  const currentStepMeta = STEP_META[draft.step] ?? STEP_META[0];
  const isCompendiumLoading =
    syncStatus === 'syncing' || compendiumData === undefined;
  const isCompendiumError = syncStatus === 'error' && speciesList.length === 0;

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="h-[92dvh] max-h-[92dvh] md:h-[86dvh] md:max-h-[86dvh] md:max-w-3xl">
        <DrawerHeader className="space-y-2.5 pb-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-2">
                <UserPlus className="h-5 w-5 shrink-0 text-[var(--fantasy-gold)]" />
                <DrawerTitle className="truncate">
                  Character Creator
                </DrawerTitle>
              </div>
              <DrawerDescription>
                Step {draft.step + 1} of {STEP_META.length} · {currentStepMeta.title}
              </DrawerDescription>
            </div>

            <DrawerClose asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Close Character Creator"
                className="shrink-0 text-muted-foreground hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </Button>
            </DrawerClose>
          </div>

          {/* Compact mobile step selector (< sm) — prevents "ABILIT..." truncation at 390px */}
          <div className="sm:hidden">
            <div
              role="tablist"
              aria-label="Character Creator steps"
              className="grid grid-cols-6 gap-1"
            >
              {STEP_META.map((item) => {
                const isCurrent = draft.step === item.index;
                const isCompleted = draft.step > item.index;
                return (
                  <button
                    key={item.index}
                    type="button"
                    role="tab"
                    aria-selected={isCurrent}
                    aria-label={`Step ${item.index + 1}: ${item.title}`}
                    onClick={() => setStep(item.index)}
                    className={cn(
                      'font-fantasy flex min-h-[36px] items-center justify-center rounded-[2px] border text-xs font-bold transition-colors touch-manipulation',
                      isCurrent
                        ? 'border-[var(--fantasy-accent)] bg-[var(--fantasy-btn-mid)] text-[var(--fantasy-btn-text)]'
                        : isCompleted
                          ? 'border-emerald-500/45 bg-emerald-950/50 text-emerald-200'
                          : 'border-[var(--fantasy-border-outer)]/70 bg-background/60 text-[var(--fantasy-muted)]',
                    )}
                  >
                    {item.index + 1}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Full 6-step labeled progress bar (sm+) */}
          <div
            role="tablist"
            aria-label="Character Creator steps"
            className="hidden grid-cols-6 gap-1 sm:grid"
          >
            {STEP_META.map((item) => {
              const isCurrent = draft.step === item.index;
              const isCompleted = draft.step > item.index;
              return (
                <button
                  key={item.index}
                  type="button"
                  role="tab"
                  aria-selected={isCurrent}
                  onClick={() => setStep(item.index)}
                  className={cn(
                    'font-fantasy flex min-h-[44px] flex-col items-center justify-center rounded-[2px] border px-1 text-[11px] font-bold uppercase tracking-wider transition-colors touch-manipulation',
                    isCurrent
                      ? 'border-[var(--fantasy-accent)] bg-[var(--fantasy-btn-mid)] text-[var(--fantasy-btn-text)]'
                      : isCompleted
                        ? 'border-emerald-500/45 bg-emerald-950/50 text-emerald-200'
                        : 'border-[var(--fantasy-border-outer)]/70 bg-background/60 text-[var(--fantasy-muted)] hover:text-foreground',
                  )}
                >
                  <span className="leading-none">{item.index + 1}</span>
                  <span className="mt-0.5 max-w-full truncate text-[10px] font-medium">
                    {item.short}
                  </span>
                </button>
              );
            })}
          </div>

          {restoredFromDraft && (
            <div className="flex items-center justify-between gap-2 rounded-[2px] border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs text-amber-200">
              <span>Draft restored</span>
              <Button
                type="button"
                variant="ghost"
                onClick={() => void handleResetDraft()}
                className="h-11 min-h-[44px] px-2.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/20 hover:text-amber-100"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </Button>
            </div>
          )}
        </DrawerHeader>

        <DrawerBody className="space-y-4">
          <div ref={bodyRef} className="space-y-4">
          {isCompendiumLoading && draft.step > 0 ? (
            <div
              role="status"
              className="fantasy-card flex flex-col items-center justify-center gap-2.5 rounded-[3px] py-10 text-center"
            >
              <Loader2 className="h-6 w-6 animate-spin text-[var(--fantasy-gold)]" />
              <div className="space-y-0.5">
                <p className="font-fantasy text-sm font-bold text-[var(--fantasy-gold)]">
                  Loading {draft.edition} Compendium...
                </p>
                <p className="text-xs text-muted-foreground">
                  Indexing offline rules library into your browser.
                </p>
              </div>
            </div>
          ) : isCompendiumError && draft.step > 0 ? (
            <div
              role="alert"
              className="space-y-2 rounded-[3px] border border-red-500/45 bg-red-950/35 p-4 text-center text-xs text-red-200"
            >
              <p className="font-semibold">
                Failed to load compendium library: {syncError ?? 'Unknown error'}.
              </p>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setCompendiumSourceOpen(true)}
                className="fantasy-btn-iron min-h-[40px] text-xs"
              >
                Open Compendium Sources
              </Button>
            </div>
          ) : null}

          {/* STEP 1: Basics */}
          {draft.step === 0 && (
            <div className="space-y-5">
              {/* Active Compendium Library Status & Direct Sources Link */}
              <div className="fantasy-card flex flex-wrap items-center justify-between gap-2.5 rounded-[3px] p-3">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--fantasy-gold)]">
                    <Database className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{activeLibraryLabel}</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {isCompendiumLoading ? (
                      <span className="inline-flex items-center gap-1 text-[var(--fantasy-gold)]">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        <span>Loading offline library...</span>
                      </span>
                    ) : syncStatus === 'error' ? (
                      <span className="text-red-300">
                        Library sync error: {syncError ?? 'Check sources'}
                      </span>
                    ) : (
                      <span>
                        {totalCompendiumEntries.toLocaleString()} entries ready offline
                      </span>
                    )}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setCompendiumSourceOpen(true)}
                  className="fantasy-btn-iron min-h-[40px] shrink-0 px-3 text-[11px] font-bold"
                >
                  Sources
                </Button>
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="wizard-char-name"
                  className="block text-sm font-semibold text-foreground"
                >
                  Character Name
                </label>
                <Input
                  id="wizard-char-name"
                  value={draft.name}
                  onChange={(e) =>
                    updateDraft((prev) => ({ ...prev, name: e.target.value }))
                  }
                  placeholder="e.g. Thorvald Ironhide"
                  maxLength={80}
                  className="text-base"
                />
                <p className="text-xs text-muted-foreground">
                  Leave blank to default to &quot;New Hero&quot;.
                </p>
              </div>

              <div className="space-y-2">
                <span className="block text-sm font-semibold text-foreground">
                  Rules Edition
                </span>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleEditionChange('2024')}
                    className={cn(
                      'fantasy-card flex min-h-[72px] flex-col items-start justify-between rounded-[3px] p-3 text-left transition-colors touch-manipulation',
                      draft.edition === '2024'
                        ? 'border-[var(--fantasy-accent)] text-foreground'
                        : 'text-foreground/80 hover:border-foreground/30',
                    )}
                  >
                    <Badge variant="edition2024">2024 Rules</Badge>
                    <span className="mt-2 text-xs text-foreground/85">
                      Background ability bonuses, Origin feats, Weapon Mastery
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleEditionChange('2014')}
                    className={cn(
                      'fantasy-card flex min-h-[72px] flex-col items-start justify-between rounded-[3px] p-3 text-left transition-colors touch-manipulation',
                      draft.edition === '2014'
                        ? 'border-sky-400/80 text-foreground'
                        : 'text-foreground/80 hover:border-foreground/30',
                    )}
                  >
                    <Badge variant="edition2014">2014 Rules</Badge>
                    <span className="mt-2 text-xs text-foreground/85">
                      Classic racial bonuses, subclass at level 1–3
                    </span>
                  </button>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Changing the edition resets your selected species, background, and class.
                </p>
              </div>

              <div className="space-y-2">
                <span className="block text-sm font-semibold text-foreground">
                  Rules Enforcement Mode
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      {
                        id: 'strict',
                        label: 'Strict RAW',
                        desc: 'Official SRD validation',
                      },
                      {
                        id: 'campaign',
                        label: 'Campaign',
                        desc: 'Warns, lets table decide',
                      },
                      {
                        id: 'homebrew',
                        label: 'Homebrew',
                        desc: 'Unrestricted & custom',
                      },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      aria-pressed={draft.rulesMode === mode.id}
                      onClick={() =>
                        updateDraft((prev) => ({ ...prev, rulesMode: mode.id }))
                      }
                      className={cn(
                        'fantasy-card flex min-h-[60px] flex-col items-start justify-center rounded-[3px] p-2.5 text-left transition-colors touch-manipulation',
                        draft.rulesMode === mode.id
                          ? 'border-[var(--fantasy-accent)] text-foreground'
                          : 'text-foreground/80 hover:border-foreground/30',
                      )}
                    >
                      <span className="text-xs font-bold">{mode.label}</span>
                      <span className="mt-0.5 text-[10px] leading-tight text-muted-foreground">
                        {mode.desc}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <span className="block text-sm font-semibold text-foreground">
                  Hit Points on Level Up
                </span>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      updateDraft((prev) => ({ ...prev, hpMode: 'fixed' }))
                    }
                    className={cn(
                      'fantasy-card flex min-h-[56px] flex-col items-start justify-center rounded-[3px] p-3 text-left transition-colors touch-manipulation',
                      draft.hpMode === 'fixed'
                        ? 'border-[var(--fantasy-accent)] text-foreground'
                        : 'text-foreground/80',
                    )}
                  >
                    <span className="text-sm font-semibold">Fixed</span>
                    <span className="text-[11px] text-muted-foreground">
                      Average Hit Die value
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      updateDraft((prev) => ({ ...prev, hpMode: 'rolled' }))
                    }
                    className={cn(
                      'fantasy-card flex min-h-[56px] flex-col items-start justify-center rounded-[3px] p-3 text-left transition-colors touch-manipulation',
                      draft.hpMode === 'rolled'
                        ? 'border-[var(--fantasy-accent)] text-foreground'
                        : 'text-foreground/80',
                    )}
                  >
                    <span className="text-sm font-semibold">Rolled</span>
                    <span className="text-[11px] text-muted-foreground">
                      Roll Hit Die on Level Up
                    </span>
                  </button>
                </div>
              </div>

              {draft.edition === '2014' && (
                <div className="space-y-2">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={draft.useTashaAbilityRules}
                    onClick={() =>
                      updateDraft((prev) => {
                        const nextUseTasha = !prev.useTashaAbilityRules;
                        const nextSelections = { ...prev.selections };
                        if (nextUseTasha) {
                          delete nextSelections['species:ability'];
                        } else {
                          delete nextSelections['tasha:ability'];
                        }
                        return {
                          ...prev,
                          useTashaAbilityRules: nextUseTasha,
                          selections: nextSelections,
                        };
                      })
                    }
                    className={cn(
                      'fantasy-card flex min-h-[56px] w-full items-center justify-between gap-3 rounded-[3px] p-3 text-left transition-colors touch-manipulation',
                      draft.useTashaAbilityRules && 'border-sky-400/80',
                    )}
                  >
                    <div className="space-y-0.5">
                      <div className="text-sm font-semibold text-foreground">
                        Flexible Origin Bonuses (2014)
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Freely assign +2/+1 or +1/+1/+1 instead of fixed species bonuses
                      </div>
                    </div>
                    <span
                      className={cn(
                        'inline-flex h-7 w-12 shrink-0 items-center rounded-full p-1 transition-colors',
                        draft.useTashaAbilityRules ? 'bg-sky-500' : 'bg-slate-700',
                      )}
                    >
                      <span
                        className={cn(
                          'h-5 w-5 rounded-full bg-white transition-transform',
                          draft.useTashaAbilityRules ? 'translate-x-5' : 'translate-x-0',
                        )}
                      />
                    </span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* STEP 2: Origin */}
          {draft.step === 1 && !isCompendiumLoading && !isCompendiumError && (
            <div className="space-y-6">
              {/* Species */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-fantasy text-sm font-bold uppercase tracking-wider text-[var(--fantasy-gold)]">
                    Species ({filteredSpeciesList.length})
                  </h3>
                  {selectedSpecies && (
                    <Badge variant="species">
                      {selectedSpecies.name} ({selectedSpecies.source})
                    </Badge>
                  )}
                </div>

                {speciesList.length > 6 && (
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        value={speciesSearch}
                        onChange={(e) => setSpeciesSearch(e.target.value)}
                        placeholder="Search species (e.g. Elf, Dwarf, Human)..."
                        aria-label="Search species"
                        className="pl-9 text-base"
                      />
                    </div>
                    {speciesSources.length > 1 && (
                      <select
                        aria-label="Filter species by book"
                        value={speciesSourceFilter}
                        onChange={(e) => setSpeciesSourceFilter(e.target.value)}
                        className="min-h-[44px] rounded-[2px] border border-[var(--fantasy-border-outer)] bg-background/85 px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)]"
                      >
                        <option value="all">All Books ({speciesSources.length})</option>
                        {speciesSources.map((src) => (
                          <option key={src} value={src}>
                            {src}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}

                {speciesList.length === 0 ? (
                  <p className="fantasy-card rounded-[3px] p-3 text-sm text-muted-foreground">
                    No species found in compendium for {draft.edition}.
                  </p>
                ) : filteredSpeciesList.length === 0 ? (
                  <p className="fantasy-card rounded-[3px] p-3 text-sm text-muted-foreground">
                    No species match &ldquo;{speciesSearch}&rdquo;. Try clearing search or book filter.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {filteredSpeciesList.map((sp) => {
                      const isSelected = draft.speciesId === sp.id;
                      const fixedBonuses = sp.abilityBonuses
                        ? ABILITY_KEYS.filter((k) => {
                            const val = sp.abilityBonuses?.[k];
                            return typeof val === 'number' && val !== 0;
                          }).map((k) => `${ABILITY_SHORT[k]} +${sp.abilityBonuses?.[k]}`)
                        : [];

                      return (
                        <button
                          key={sp.id}
                          type="button"
                          onClick={() => handleSelectSpecies(sp.id)}
                          className={cn(
                            'fantasy-card flex min-h-[64px] flex-col items-start gap-1.5 rounded-[3px] p-3 text-left transition-colors touch-manipulation',
                            isSelected && 'border-emerald-400/80',
                          )}
                        >
                          <div className="flex w-full items-center justify-between gap-2">
                            <span className="truncate text-sm font-bold text-foreground">
                              {sp.name}
                            </span>
                            <div className="flex shrink-0 items-center gap-1">
                              <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                                {sp.source}
                              </Badge>
                              <Badge
                                variant={sp.edition === '2024' ? 'edition2024' : 'edition2014'}
                                className="px-1.5 py-0 text-[10px]"
                              >
                                {sp.edition}
                              </Badge>
                              {isSelected && (
                                <Check className="h-4 w-4 shrink-0 text-emerald-400" />
                              )}
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-1.5 text-[11px] text-foreground/85">
                            <span className="rounded bg-background/80 px-1.5 py-0.5">
                              Speed {sp.speed} ft.
                            </span>
                            {sp.darkvision ? (
                              <span className="rounded bg-background/80 px-1.5 py-0.5">
                                Darkvision {sp.darkvision} ft.
                              </span>
                            ) : null}
                            {draft.edition === '2014' &&
                              !draft.useTashaAbilityRules &&
                              fixedBonuses.length > 0 && (
                                <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-sky-200">
                                  {fixedBonuses.join(', ')}
                                </span>
                              )}
                          </div>
                          {sp.traits.length > 0 && (
                            <p className="line-clamp-1 text-[11px] text-muted-foreground">
                              {sp.traits.map((t) => t.name).join(' · ')}
                            </p>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Species Skill Choices (e.g. 2024 Human Skillful, 2024 Elf Keen Senses, 2014 Half-Elf) */}
              {selectedSpecies?.skillChoices && selectedSpecies.skillChoices.count > 0 && (
                <section className="space-y-2 rounded-[3px] border border-sky-500/35 bg-sky-500/5 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-semibold text-foreground">
                        {selectedSpecies.name}: Species Skill Choice
                      </h4>
                      <p className="text-xs text-muted-foreground">
                        Choose {selectedSpecies.skillChoices.count} skill
                        {selectedSpecies.skillChoices.count > 1 ? 's' : ''}
                      </p>
                    </div>
                    <Badge variant="outline">
                      {(draft.selections['species:skills'] ?? []).length}/
                      {selectedSpecies.skillChoices.count}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedSpecies.skillChoices.from.map((sk) => {
                      const currentSel = draft.selections['species:skills'] ?? [];
                      const isChecked = currentSel.includes(sk);
                      const atMax =
                        !isChecked &&
                        currentSel.length >= (selectedSpecies.skillChoices?.count ?? 1);
                      return (
                        <button
                          key={sk}
                          type="button"
                          disabled={atMax}
                          onClick={() =>
                            updateSelectionKey(
                              'species:skills',
                              isChecked
                                ? currentSel.filter((s) => s !== sk)
                                : [...currentSel, sk],
                            )
                          }
                          className={cn(
                            'inline-flex min-h-[40px] items-center gap-1 rounded-[2px] border px-2.5 py-1 text-xs font-semibold touch-manipulation disabled:opacity-45',
                            isChecked
                              ? 'border-sky-400 bg-sky-500/20 text-sky-100'
                              : 'border-[var(--fantasy-border-outer)]/80 bg-background/60 text-foreground/85',
                          )}
                        >
                          {isChecked && <Check className="h-3.5 w-3.5" />}
                          <span>{SKILL_LABELS[sk]}</span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* 2024 Human Versatile Origin Feat */}
              {is2024Human && (
                <section className="space-y-2.5 rounded-[3px] border border-emerald-500/35 bg-emerald-500/5 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-semibold text-foreground">
                        Human (Versatile): Origin Feat
                      </h4>
                      <p className="text-xs text-muted-foreground">
                        Choose 1 Origin feat
                      </p>
                    </div>
                    <Badge variant="feat">
                      {(draft.selections['species:originFeat'] ?? []).length > 0
                        ? 'Selected 1/1'
                        : 'Selected 0/1'}
                    </Badge>
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    {originFeats.map((feat) => {
                      const currentSel = draft.selections['species:originFeat'] ?? [];
                      const isChosen =
                        currentSel.includes(feat.id) ||
                        currentSel.includes(`feat:${feat.id}`);
                      const takenByBg =
                        selectedBackground?.originFeatId === feat.id && !feat.repeatable;

                      return (
                        <button
                          key={feat.id}
                          type="button"
                          disabled={takenByBg}
                          onClick={() =>
                            updateSelectionKey(
                              'species:originFeat',
                              isChosen ? [] : [feat.id],
                            )
                          }
                          className={cn(
                            'flex min-h-[48px] items-center justify-between gap-2 rounded-[2px] border px-3 py-2 text-left transition-colors touch-manipulation disabled:opacity-45',
                            isChosen
                              ? 'border-orange-400/80 bg-orange-500/15 text-foreground'
                              : 'border-[var(--fantasy-border-outer)]/80 bg-background/60 text-foreground/85',
                          )}
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-semibold">{feat.name}</div>
                            <div className="line-clamp-1 text-[11px] text-muted-foreground">
                              {takenByBg
                                ? 'Already granted by background'
                                : firstEntrySnippet(feat.entries)}
                            </div>
                          </div>
                          {isChosen && (
                            <Check className="h-4 w-4 shrink-0 text-orange-300" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Backgrounds */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-fantasy text-sm font-bold uppercase tracking-wider text-[var(--fantasy-gold)]">
                    Background ({filteredBackgroundsList.length})
                  </h3>
                  {selectedBackground && (
                    <Badge variant="background">
                      {selectedBackground.name} ({selectedBackground.source})
                    </Badge>
                  )}
                </div>

                {backgroundsList.length > 6 && (
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        value={backgroundSearch}
                        onChange={(e) => setBackgroundSearch(e.target.value)}
                        placeholder="Search backgrounds..."
                        aria-label="Search backgrounds"
                        className="pl-9 text-base"
                      />
                    </div>
                    {backgroundSources.length > 1 && (
                      <select
                        aria-label="Filter backgrounds by book"
                        value={backgroundSourceFilter}
                        onChange={(e) => setBackgroundSourceFilter(e.target.value)}
                        className="min-h-[44px] rounded-[2px] border border-[var(--fantasy-border-outer)] bg-background/85 px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)]"
                      >
                        <option value="all">All Books ({backgroundSources.length})</option>
                        {backgroundSources.map((src) => (
                          <option key={src} value={src}>
                            {src}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}

                {backgroundsList.length === 0 ? (
                  <p className="fantasy-card rounded-[3px] p-3 text-sm text-muted-foreground">
                    No backgrounds found in compendium for {draft.edition}.
                  </p>
                ) : filteredBackgroundsList.length === 0 ? (
                  <p className="fantasy-card rounded-[3px] p-3 text-sm text-muted-foreground">
                    No backgrounds match &ldquo;{backgroundSearch}&rdquo;.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {filteredBackgroundsList.map((bg) => {
                      const isSelected = draft.backgroundId === bg.id;
                      const bgFeat = bg.originFeatId ? featsById[bg.originFeatId] : undefined;

                      return (
                        <button
                          key={bg.id}
                          type="button"
                          onClick={() => handleSelectBackground(bg.id)}
                          className={cn(
                            'fantasy-card flex min-h-[64px] flex-col items-start gap-1.5 rounded-[3px] p-3 text-left transition-colors touch-manipulation',
                            isSelected && 'border-teal-400/80',
                          )}
                        >
                          <div className="flex w-full items-center justify-between gap-2">
                            <span className="truncate text-sm font-bold text-foreground">
                              {bg.name}
                            </span>
                            <div className="flex shrink-0 items-center gap-1">
                              <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                                {bg.source}
                              </Badge>
                              <Badge
                                variant={bg.edition === '2024' ? 'edition2024' : 'edition2014'}
                                className="px-1.5 py-0 text-[10px]"
                              >
                                {bg.edition}
                              </Badge>
                              {isSelected && (
                                <Check className="h-4 w-4 shrink-0 text-teal-400" />
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-1.5 text-[11px]">
                            {bg.skillProficiencies.map((sk) => (
                              <span
                                key={sk}
                                className="rounded bg-background/80 px-1.5 py-0.5 text-foreground/90"
                              >
                                {SKILL_LABELS[sk]}
                              </span>
                            ))}
                            {bgFeat && (
                              <span className="rounded bg-orange-500/20 px-1.5 py-0.5 text-orange-200">
                                Feat: {bgFeat.name}
                              </span>
                            )}
                          </div>

                          {bg.abilityBonusOptions && bg.abilityBonusOptions.length > 0 && (
                            <p className="text-[11px] text-muted-foreground">
                              Bonuses:{' '}
                              {bg.abilityBonusOptions
                                .map((ab) => ABILITY_SHORT[ab])
                                .join(', ')}
                            </p>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* 2024 Background Ability Bonus Allocation */}
              {draft.edition === '2024' && selectedBackground && (
                <AbilityAllocationControl
                  tokens={draft.selections['background:ability'] ?? []}
                  onChange={(tokens) =>
                    updateSelectionKey('background:ability', tokens)
                  }
                  allowedOptions={selectedBackground.abilityBonusOptions}
                  requiredPoints={3}
                  title={`Background Bonuses (${selectedBackground.name})`}
                  subtitle="Allocate +2 / +1 or +1 / +1 / +1 among available ability scores"
                />
              )}

              {/* 2024 Origin Feat ability choices if applicable */}
              {draft.edition === '2024' &&
                backgroundOriginFeat?.abilityChoices &&
                backgroundOriginFeat.abilityChoices.length > 0 && (
                  <AbilityAllocationControl
                    tokens={
                      draft.selections[`feat_ability:${backgroundOriginFeat.id}`] ?? []
                    }
                    onChange={(tokens) =>
                      updateSelectionKey(
                        `feat_ability:${backgroundOriginFeat.id}`,
                        tokens,
                      )
                    }
                    allowedOptions={backgroundOriginFeat.abilityChoices[0]?.from}
                    requiredPoints={backgroundOriginFeat.abilityChoices.reduce(
                      (sum, ch) => sum + ch.amount,
                      0,
                    )}
                    title={`Feat Bonus (${backgroundOriginFeat.name})`}
                  />
                )}

              {/* 2014 Flexible Origin Ability Bonus Allocation */}
              {draft.edition === '2014' && draft.useTashaAbilityRules && (
                <AbilityAllocationControl
                  tokens={draft.selections['tasha:ability'] ?? []}
                  onChange={(tokens) => updateSelectionKey('tasha:ability', tokens)}
                  requiredPoints={3}
                  title="Flexible Origin Bonuses (2014)"
                  subtitle="Allocate +2 / +1 or +1 / +1 / +1 to any ability scores"
                />
              )}

              {/* 2014 Flexible Species Ability Bonus Allocation */}
              {draft.edition === '2014' &&
                !draft.useTashaAbilityRules &&
                selectedSpecies?.abilityBonusFlexible &&
                selectedSpecies.abilityBonusFlexible.length > 0 && (() => {
                  const flexList = selectedSpecies.abilityBonusFlexible;
                  const allowedFlex = selectedSpecies.abilityBonuses
                    ? ABILITY_KEYS.filter(
                        (ab) => (selectedSpecies.abilityBonuses?.[ab] ?? 0) <= 0,
                      )
                    : undefined;
                  const maxPer = Math.max(
                    1,
                    ...flexList.map((item) => Math.abs(item.amount)),
                  );
                  return (
                    <AbilityAllocationControl
                      tokens={draft.selections['species:ability'] ?? []}
                      onChange={(tokens) =>
                        updateSelectionKey('species:ability', tokens)
                      }
                      allowedOptions={
                        allowedFlex && allowedFlex.length > 0 ? allowedFlex : undefined
                      }
                      requiredPoints={flexList.reduce(
                        (sum, item) => sum + item.count * Math.abs(item.amount),
                        0,
                      )}
                      maxPerAbility={maxPer}
                      title={`Flexible Bonuses (${selectedSpecies.name})`}
                      subtitle={
                        maxPer === 1
                          ? 'Choose distinct ability scores (+1 each)'
                          : 'Allocate additional species ability score points'
                      }
                    />
                  );
                })()}
            </div>
          )}

          {/* STEP 3: Class & Skills */}
          {draft.step === 2 && !isCompendiumLoading && !isCompendiumError && (
            <div className="space-y-6">
              {/* Class Picker */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-fantasy text-sm font-bold uppercase tracking-wider text-[var(--fantasy-gold)]">
                    Starting Class ({filteredClassesList.length})
                  </h3>
                  {selectedClass && (
                    <Badge variant="class">
                      {selectedClass.name} ({selectedClass.source})
                    </Badge>
                  )}
                </div>

                {classesList.length > 6 && (
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        value={classSearch}
                        onChange={(e) => setClassSearch(e.target.value)}
                        placeholder="Search classes..."
                        aria-label="Search classes"
                        className="pl-9 text-base"
                      />
                    </div>
                    {classSources.length > 1 && (
                      <select
                        aria-label="Filter classes by book"
                        value={classSourceFilter}
                        onChange={(e) => setClassSourceFilter(e.target.value)}
                        className="min-h-[44px] rounded-[2px] border border-[var(--fantasy-border-outer)] bg-background/85 px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)]"
                      >
                        <option value="all">All Books ({classSources.length})</option>
                        {classSources.map((src) => (
                          <option key={src} value={src}>
                            {src}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {filteredClassesList.map((cls) => {
                    const isSelected = draft.classId === cls.id;
                    const isCaster =
                      cls.casterProgression && cls.casterProgression !== 'none';

                    return (
                      <button
                        key={cls.id}
                        type="button"
                        onClick={() => handleSelectClass(cls.id)}
                        className={cn(
                          'fantasy-card flex min-h-[72px] flex-col items-start gap-1.5 rounded-[3px] p-3 text-left transition-colors touch-manipulation',
                          isSelected && 'border-[var(--fantasy-accent)]',
                        )}
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span className="truncate text-sm font-bold text-foreground">
                            {cls.name}
                          </span>
                          <div className="flex shrink-0 items-center gap-1">
                            <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                              {cls.source}
                            </Badge>
                            <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                              d{cls.hitDie}
                            </Badge>
                            {isSelected && (
                              <Check className="h-4 w-4 text-[var(--fantasy-gold)]" />
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-1.5 text-[11px] text-foreground/85">
                          <span className="rounded bg-background/80 px-1.5 py-0.5">
                            Saves:{' '}
                            {cls.savingThrows
                              .map((a) => ABILITY_SHORT[a])
                              .join(', ')}
                          </span>
                          {isCaster && cls.spellcastingAbility && (
                            <span className="rounded bg-violet-500/20 px-1.5 py-0.5 text-violet-200">
                              Magic: {ABILITY_SHORT[cls.spellcastingAbility]}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Level 1 Subclass (e.g. 2014 Cleric) */}
              {selectedClass && selectedClass.subclassLevel === 1 && (
                <section className="space-y-2.5 rounded-[3px] border border-pink-500/30 bg-pink-500/5 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-semibold text-foreground">
                        {selectedClass.subclassTitle || 'Subclass (Level 1)'}
                      </h4>
                      <p className="text-xs text-muted-foreground">
                        This class chooses its specialization at level 1
                      </p>
                    </div>
                    {selectedSubclass && (
                      <Badge variant="subclass">{selectedSubclass.name}</Badge>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-2">
                    {classSubclasses.map((sub) => {
                      const isChosen = draft.subclassId === sub.id;
                      return (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() =>
                            updateDraft((prev) => ({
                              ...prev,
                              subclassId: sub.id,
                            }))
                          }
                          className={cn(
                            'flex min-h-[52px] items-center justify-between gap-2 rounded-[2px] border px-3 py-2 text-left transition-colors touch-manipulation',
                            isChosen
                              ? 'border-pink-400/80 bg-pink-500/15 text-foreground'
                              : 'border-[var(--fantasy-border-outer)]/80 bg-background/60 text-foreground/85',
                          )}
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-semibold">{sub.name}</div>
                            <div className="line-clamp-1 text-[11px] text-muted-foreground">
                              {firstEntrySnippet(sub.entries)}
                            </div>
                          </div>
                          {isChosen && (
                            <Check className="h-4 w-4 shrink-0 text-pink-300" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Class Starting Skills */}
              {selectedClass && selectedClass.skillChoices.count > 0 && (
                <section className="fantasy-card space-y-2.5 rounded-[3px] p-3">
                  {(() => {
                    const skillKey = `class:skills:${selectedClass.id}`;
                    const selectedSkills = draft.selections[skillKey] ?? [];
                    const maxSkills = selectedClass.skillChoices.count;
                    const bgSkills = new Set(
                      selectedBackground?.skillProficiencies ?? [],
                    );

                    return (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h4 className="font-fantasy text-sm font-semibold text-[var(--fantasy-gold)]">
                              Class Skills ({selectedClass.name})
                            </h4>
                            <p className="text-xs text-muted-foreground">
                              Choose {maxSkills} skill(s) from the class list
                            </p>
                          </div>
                          <Badge
                            variant={
                              selectedSkills.length === maxSkills
                                ? 'emerald'
                                : 'secondary'
                            }
                          >
                            {selectedSkills.length} / {maxSkills}
                          </Badge>
                        </div>

                        {bgSkills.size > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-teal-200">
                            <span className="text-muted-foreground">
                              From background:
                            </span>
                            {Array.from(bgSkills).map((sk) => (
                              <Badge key={sk} variant="background">
                                {SKILL_LABELS[sk]}
                              </Badge>
                            ))}
                          </div>
                        )}

                        <div className="flex flex-wrap gap-2">
                          {selectedClass.skillChoices.from.map((skill) => {
                            const isChecked = selectedSkills.includes(skill);
                            const fromBg = bgSkills.has(skill);
                            const limitReached =
                              !isChecked && selectedSkills.length >= maxSkills;

                            return (
                              <button
                                key={skill}
                                type="button"
                                disabled={limitReached}
                                onClick={() => {
                                  const next = isChecked
                                    ? selectedSkills.filter((s) => s !== skill)
                                    : [...selectedSkills, skill];
                                  updateSelectionKey(skillKey, next);
                                }}
                                className={cn(
                                  'inline-flex min-h-[44px] items-center gap-1.5 rounded-[2px] border px-3 py-1.5 text-xs font-semibold transition-colors touch-manipulation disabled:opacity-40',
                                  isChecked
                                    ? 'border-[var(--fantasy-accent)] bg-[var(--fantasy-accent)]/20 text-[var(--fantasy-gold)]'
                                    : 'border-[var(--fantasy-border-outer)]/80 bg-background/60 text-foreground/85 hover:bg-accent/50',
                                )}
                              >
                                {isChecked && (
                                  <Check className="h-3.5 w-3.5 text-[var(--fantasy-gold)]" />
                                )}
                                <span>{SKILL_LABELS[skill]}</span>
                                {fromBg && (
                                  <span className="rounded bg-teal-500/20 px-1 py-0.5 text-[10px] text-teal-200">
                                    bg
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </>
                    );
                  })()}
                </section>
              )}

              {/* Level 1 Feature ChoiceSpecs (Fighting Style, Expertise, Weapon Mastery, etc.) */}
              {levelOneFeatureChoices.map(({ feature, spec }) => {
                const currentSel = draft.selections[spec.id] ?? [];

                if (spec.kind === 'ability') {
                  const allowedAbilities = spec.from?.filter(isAbilityKey);
                  return (
                    <AbilityAllocationControl
                      key={spec.id}
                      tokens={currentSel}
                      onChange={(tokens) => updateSelectionKey(spec.id, tokens)}
                      allowedOptions={
                        allowedAbilities && allowedAbilities.length > 0
                          ? allowedAbilities
                          : undefined
                      }
                      requiredPoints={spec.count}
                      title={`${feature.name}: ${spec.label}`}
                    />
                  );
                }

                if (spec.kind === 'feat') {
                  const allowedSet = spec.from ? new Set(spec.from) : null;
                  const candidateFeats = featsList.filter((f) =>
                    allowedSet
                      ? allowedSet.has(f.id) || allowedSet.has(f.name)
                      : f.category === 'origin' || f.category === 'general',
                  );
                  return (
                    <section
                      key={spec.id}
                      className="fantasy-card space-y-2.5 rounded-[3px] p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <h4 className="font-fantasy text-sm font-semibold text-[var(--fantasy-gold)]">
                            {feature.name}: {spec.label}
                          </h4>
                          <p className="text-xs text-muted-foreground">
                            Choose {spec.count}
                          </p>
                        </div>
                        <Badge
                          variant={
                            currentSel.length >= spec.count
                              ? 'emerald'
                              : 'secondary'
                          }
                        >
                          {currentSel.length} / {spec.count}
                        </Badge>
                      </div>
                      <div className="grid grid-cols-1 gap-2">
                        {candidateFeats.map((feat) => {
                          const isChecked =
                            currentSel.includes(feat.id) ||
                            currentSel.includes(`feat:${feat.id}`);
                          const limitReached =
                            !isChecked && currentSel.length >= spec.count;
                          return (
                            <button
                              key={feat.id}
                              type="button"
                              disabled={limitReached}
                              onClick={() => {
                                const next = isChecked
                                  ? currentSel.filter(
                                      (v) => v !== feat.id && v !== `feat:${feat.id}`,
                                    )
                                  : [...currentSel, feat.id];
                                updateSelectionKey(spec.id, next);
                              }}
                              className={cn(
                                'flex min-h-[44px] items-center justify-between rounded-[2px] border px-3 py-2 text-left text-xs font-semibold transition-colors touch-manipulation disabled:opacity-40',
                                isChecked
                                  ? 'border-orange-400/80 bg-orange-500/15 text-orange-100'
                                  : 'border-[var(--fantasy-border-outer)]/80 bg-background/60 text-foreground/85',
                              )}
                            >
                              <span>{feat.name}</span>
                              {isChecked && <Check className="h-4 w-4" />}
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  );
                }

                // Resolve chip options for expertise / skill / fightingStyle / weaponMastery / language / tool
                let options: string[] = spec.from ?? [];
                if (options.length === 0) {
                  if (spec.kind === 'expertise') {
                    const classSkills = selectedClass
                      ? (draft.selections[`class:skills:${selectedClass.id}`] ?? [])
                      : [];
                    const bgSkills = selectedBackground?.skillProficiencies ?? [];
                    const speciesFixedSkills = selectedSpecies?.skillProficiencies ?? [];
                    const speciesChosenSkills = draft.selections['species:skills'] ?? [];
                    const extraTools =
                      draft.edition === '2014' &&
                      selectedClass?.name.trim().toLowerCase() === 'rogue'
                        ? ["Thieves' Tools"]
                        : [];
                    const knownSkills = Array.from(
                      new Set([
                        ...bgSkills,
                        ...speciesFixedSkills,
                        ...speciesChosenSkills,
                        ...classSkills,
                        ...extraTools,
                      ]),
                    );
                    options = knownSkills.length > 0 ? knownSkills : [...SKILL_KEYS];
                  } else if (spec.kind === 'skill') {
                    options = [...SKILL_KEYS];
                  } else if (spec.kind === 'language') {
                    options = DEFAULT_LANGUAGE_OPTIONS;
                  } else if (spec.kind === 'tool') {
                    options = DEFAULT_TOOL_OPTIONS;
                  }
                }

                const extraSelected = currentSel.filter((v) => !options.includes(v));
                const allOptions = [...options, ...extraSelected];
                const customInput = customChoiceInput[spec.id] ?? '';

                return (
                  <section
                    key={spec.id}
                    className="fantasy-card space-y-2.5 rounded-[3px] p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="font-fantasy text-sm font-semibold text-[var(--fantasy-gold)]">
                          {feature.name}
                        </h4>
                        <p className="text-xs text-muted-foreground">
                          {spec.label} · pick {spec.count}
                        </p>
                      </div>
                      <Badge
                        variant={
                          currentSel.length >= spec.count ? 'emerald' : 'secondary'
                        }
                      >
                        {currentSel.length} / {spec.count}
                      </Badge>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {allOptions.map((opt) => {
                        const isChecked = currentSel.includes(opt);
                        const limitReached =
                          !isChecked && currentSel.length >= spec.count;
                        const displayLabel =
                          spec.kind === 'skill' || spec.kind === 'expertise'
                            ? formatSkillLabel(opt)
                            : opt;

                        return (
                          <button
                            key={opt}
                            type="button"
                            disabled={limitReached}
                            onClick={() => {
                              const next = isChecked
                                ? currentSel.filter((v) => v !== opt)
                                : [...currentSel, opt];
                              updateSelectionKey(spec.id, next);
                            }}
                            className={cn(
                              'inline-flex min-h-[44px] items-center gap-1.5 rounded-[2px] border px-3 py-1.5 text-xs font-semibold transition-colors touch-manipulation disabled:opacity-40',
                              isChecked
                                ? 'border-[var(--fantasy-accent)] bg-[var(--fantasy-accent)]/20 text-[var(--fantasy-gold)]'
                                : 'border-[var(--fantasy-border-outer)]/80 bg-background/60 text-foreground/85 hover:bg-accent/50',
                            )}
                          >
                            {isChecked && (
                              <Check className="h-3.5 w-3.5 text-[var(--fantasy-gold)]" />
                            )}
                            <span>{displayLabel}</span>
                          </button>
                        );
                      })}
                    </div>

                    {(!spec.from || spec.from.length === 0) &&
                      (spec.kind === 'language' || spec.kind === 'tool') && (
                        <div className="flex gap-2 pt-1">
                          <Input
                            value={customInput}
                            onChange={(e) =>
                              setCustomChoiceInput((prev) => ({
                                ...prev,
                                [spec.id]: e.target.value,
                              }))
                            }
                            placeholder="Custom option..."
                            className="text-base"
                          />
                          <Button
                            type="button"
                            variant="outline"
                            disabled={
                              customInput.trim().length === 0 ||
                              currentSel.length >= spec.count
                            }
                            onClick={() => {
                              const cleaned = customInput.trim();
                              if (!cleaned || currentSel.includes(cleaned)) return;
                              updateSelectionKey(spec.id, [...currentSel, cleaned]);
                              setCustomChoiceInput((prev) => ({
                                ...prev,
                                [spec.id]: '',
                              }));
                            }}
                          >
                            Add
                          </Button>
                        </div>
                      )}
                  </section>
                );
              })}
            </div>
          )}

          {/* STEP 4: Abilities */}
          {draft.step === 3 && (
            <div className="space-y-4">
              {/* Method Switcher */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {(
                  [
                    { id: 'pointBuy', label: 'Point Buy' },
                    { id: 'standardArray', label: 'Standard Array' },
                    { id: 'rolled', label: 'Roll 4d6kh3' },
                    { id: 'manual', label: 'Manual' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    aria-pressed={draft.abilityGenMethod === m.id}
                    onClick={() => handleMethodChange(m.id)}
                    className="fantasy-chip min-h-[44px] px-3 py-2 text-xs touch-manipulation"
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {/* Point Buy Banner */}
              {draft.abilityGenMethod === 'pointBuy' && (
                <div className="fantasy-card flex flex-wrap items-center justify-between gap-2 rounded-[3px] px-3 py-2.5">
                  <div className="space-y-0.5">
                    <div className="text-sm font-semibold text-foreground">
                      Point Buy (8–15)
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Spent {pointBuySpent} of {POINT_BUY_BUDGET}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        'inline-flex min-h-[32px] items-center rounded-[2px] border border-current/25 px-3 py-1 text-xs font-bold tabular-nums',
                        pointBuyRemaining === 0
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-amber-500/20 text-amber-200',
                      )}
                    >
                      Remaining: {pointBuyRemaining} / {POINT_BUY_BUDGET}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() =>
                        updateDraft((prev) => ({
                          ...prev,
                          baseAbilities: {
                            str: POINT_BUY_MIN,
                            dex: POINT_BUY_MIN,
                            con: POINT_BUY_MIN,
                            int: POINT_BUY_MIN,
                            wis: POINT_BUY_MIN,
                            cha: POINT_BUY_MIN,
                          },
                        }))
                      }
                      className="min-h-[44px] px-2.5 text-xs"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reset
                    </Button>
                  </div>
                </div>
              )}

              {/* Standard Array Banner */}
              {draft.abilityGenMethod === 'standardArray' && (
                <div className="fantasy-card rounded-[3px] p-3">
                  <div className="text-sm font-semibold text-foreground">
                    Standard Array: {STANDARD_ARRAY.join(', ')}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Selecting a value automatically swaps it with the other ability score to prevent duplicates.
                  </p>
                </div>
              )}

              {/* Rolled 4d6kh3 Banner */}
              {draft.abilityGenMethod === 'rolled' && (
                <div className="fantasy-card space-y-3 rounded-[3px] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-foreground">
                        Roll 4d6kh3 (6 times)
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Rolls 4d6 and keeps the highest 3 dice
                      </p>
                    </div>
                    <Button
                      type="button"
                      onClick={handleRollAbilityScores}
                      className="min-h-[44px]"
                    >
                      <Dices className="h-4 w-4" />
                      Roll 6× 4d6kh3
                    </Button>
                  </div>

                  {draft.rolledPool.length === 6 ? (
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap gap-1.5">
                        {draft.rolledPool.map((val, idx) => (
                          <span
                            key={`${idx}-${val}`}
                            className="inline-flex min-h-[32px] min-w-[36px] items-center justify-center rounded-[2px] border border-[var(--fantasy-accent)]/50 bg-[var(--fantasy-accent)]/15 px-2.5 text-sm font-bold tabular-nums text-[var(--fantasy-gold)]"
                          >
                            {val}
                          </span>
                        ))}
                      </div>
                      {lastRollSummary && (
                        <p className="text-[11px] text-muted-foreground">
                          Dice: {lastRollSummary}
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-amber-300">
                      Tap &quot;Roll 6× 4d6kh3&quot; to generate your ability score pool.
                    </p>
                  )}
                </div>
              )}

              {/* Manual Banner */}
              {draft.abilityGenMethod === 'manual' && (
                <div className="fantasy-card rounded-[3px] p-3">
                  <div className="text-sm font-semibold text-foreground">
                    Manual Entry (3–20)
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Adjust base scores with &quot;-&quot; and &quot;+&quot; before origin bonuses.
                  </p>
                </div>
              )}

              {/* 6 Ability Rows */}
              <div className="space-y-2">
                {ABILITY_KEYS.map((ab) => {
                  const base = draft.baseAbilities[ab];
                  const computed = previewSheet.abilities[ab];
                  const bonusDelta = computed.score - base;

                  return (
                    <div
                      key={ab}
                      className="fantasy-card flex flex-wrap items-center justify-between gap-2 rounded-[3px] px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-foreground">
                            {ABILITY_LABELS[ab]}
                          </span>
                          <span className="text-[11px] uppercase tracking-wider text-muted-foreground">
                            {ABILITY_SHORT[ab]}
                          </span>
                          {draft.abilityGenMethod === 'pointBuy' && (
                            <span className="text-[11px] text-muted-foreground">
                              ({getPointBuyCost(base)} pts)
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="text-muted-foreground">Base: {base}</span>
                          {bonusDelta !== 0 && (
                            <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-semibold text-emerald-300">
                              {bonusDelta > 0 ? `+${bonusDelta}` : bonusDelta} origin
                            </span>
                          )}
                          <span className="font-bold text-[var(--fantasy-gold)]">
                            → Total: {computed.score} ({formatMod(computed.modifier)})
                          </span>
                        </div>
                      </div>

                      {/* Method-specific controls */}
                      {draft.abilityGenMethod === 'pointBuy' && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            aria-label={`Decrease ${ABILITY_LABELS[ab]}`}
                            disabled={!canAdjustPointBuy(draft.baseAbilities, ab, -1)}
                            onClick={() =>
                              updateDraft((prev) => ({
                                ...prev,
                                baseAbilities: adjustPointBuy(
                                  prev.baseAbilities,
                                  ab,
                                  -1,
                                ),
                              }))
                            }
                            className="fantasy-btn-iron inline-flex h-11 min-h-[44px] w-11 min-w-[44px] items-center justify-center rounded-[2px] transition-all disabled:pointer-events-none disabled:opacity-40"
                          >
                            <Minus className="h-4 w-4" />
                          </button>

                          <span className="inline-flex min-h-[44px] min-w-[40px] items-center justify-center rounded-[2px] bg-background/80 px-2 text-base font-bold tabular-nums text-foreground">
                            {base}
                          </span>

                          <button
                            type="button"
                            aria-label={`Increase ${ABILITY_LABELS[ab]}`}
                            disabled={!canAdjustPointBuy(draft.baseAbilities, ab, 1)}
                            onClick={() =>
                              updateDraft((prev) => ({
                                ...prev,
                                baseAbilities: adjustPointBuy(
                                  prev.baseAbilities,
                                  ab,
                                  1,
                                ),
                              }))
                            }
                            className="fantasy-btn-iron inline-flex h-11 min-h-[44px] w-11 min-w-[44px] items-center justify-center rounded-[2px] transition-all disabled:pointer-events-none disabled:opacity-40"
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                        </div>
                      )}

                      {draft.abilityGenMethod === 'standardArray' && (
                        <select
                          aria-label={`Value for ${ABILITY_LABELS[ab]}`}
                          value={base}
                          onChange={(e) =>
                            handleAssignStandardValue(ab, Number(e.target.value))
                          }
                          className="min-h-[44px] rounded-[2px] border border-[var(--fantasy-border-outer)] bg-background/80 px-3 text-base font-bold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {STANDARD_ARRAY.map((val) => (
                            <option key={val} value={val}>
                              {val}
                            </option>
                          ))}
                        </select>
                      )}

                      {draft.abilityGenMethod === 'rolled' && (
                        <select
                          aria-label={`Roll for ${ABILITY_LABELS[ab]}`}
                          disabled={draft.rolledPool.length !== 6}
                          value={rolledAssignment[ab]}
                          onChange={(e) =>
                            handleAssignRolledSlot(ab, Number(e.target.value))
                          }
                          className="min-h-[44px] rounded-[2px] border border-[var(--fantasy-border-outer)] bg-background/80 px-3 text-base font-bold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
                        >
                          {draft.rolledPool.length === 6 ? (
                            draft.rolledPool.map((val, idx) => (
                              <option key={idx} value={idx}>
                                #{idx + 1}: {val}
                              </option>
                            ))
                          ) : (
                            <option value={-1}>—</option>
                          )}
                        </select>
                      )}

                      {draft.abilityGenMethod === 'manual' && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            aria-label={`Decrease ${ABILITY_LABELS[ab]}`}
                            disabled={base <= 3}
                            onClick={() =>
                              updateDraft((prev) => ({
                                ...prev,
                                baseAbilities: {
                                  ...prev.baseAbilities,
                                  [ab]: Math.max(3, prev.baseAbilities[ab] - 1),
                                },
                              }))
                            }
                            className="fantasy-btn-iron inline-flex h-11 min-h-[44px] w-11 min-w-[44px] items-center justify-center rounded-[2px] transition-all disabled:pointer-events-none disabled:opacity-40"
                          >
                            <Minus className="h-4 w-4" />
                          </button>

                          <span className="inline-flex min-h-[44px] min-w-[40px] items-center justify-center rounded-[2px] bg-background/80 px-2 text-base font-bold tabular-nums text-foreground">
                            {base}
                          </span>

                          <button
                            type="button"
                            aria-label={`Increase ${ABILITY_LABELS[ab]}`}
                            disabled={base >= 20}
                            onClick={() =>
                              updateDraft((prev) => ({
                                ...prev,
                                baseAbilities: {
                                  ...prev.baseAbilities,
                                  [ab]: Math.min(20, prev.baseAbilities[ab] + 1),
                                },
                              }))
                            }
                            className="fantasy-btn-iron inline-flex h-11 min-h-[44px] w-11 min-w-[44px] items-center justify-center rounded-[2px] transition-all disabled:pointer-events-none disabled:opacity-40"
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* STEP 5: Spells & Gear */}
          {draft.step === 4 && !isCompendiumLoading && (
            <div className="space-y-6">
              {/* Spells */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-violet-400" />
                    <h3 className="font-fantasy text-sm font-bold uppercase tracking-wider text-[var(--fantasy-gold)]">
                      Starting Spells
                    </h3>
                  </div>
                  {isWizardSelected ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        variant={
                          wizardSpellbookLeveledIds.length >= wizardExpectedSpellbook
                            ? 'emerald'
                            : 'spell'
                        }
                      >
                        Spellbook: {wizardSpellbookLeveledIds.length} / {wizardExpectedSpellbook}
                      </Badge>
                      <Badge
                        variant={
                          wizardPreparedLeveledIds.length > wizardMaxPrepared
                            ? 'destructive'
                            : 'spell'
                        }
                      >
                        Prepared: {wizardPreparedLeveledIds.length} / {wizardMaxPrepared}
                      </Badge>
                    </div>
                  ) : (
                    <Badge variant="spell">
                      Selected: {draft.preparedSpellIds.length}
                    </Badge>
                  )}
                </div>

                {!selectedClass ? (
                  <p className="fantasy-card rounded-[3px] p-3 text-xs text-muted-foreground">
                    Choose a class in Step 3 to see available spells.
                  </p>
                ) : !hasLevelOneSpellcasting ? (
                  <p className="fantasy-card rounded-[3px] p-3 text-xs text-muted-foreground">
                    {selectedClass.name} ({draft.edition}) does not have Spellcasting at level 1.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {subclassBonusLevel1Spells.length > 0 && (
                      <div className="rounded-[3px] border border-violet-500/30 bg-violet-500/10 p-3">
                        <div className="text-xs font-semibold text-violet-200">
                          Subclass Bonus Spells ({selectedSubclass?.name}) — always prepared:
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {subclassBonusLevel1Spells.map((sp) => (
                            <Badge key={sp.id} variant="spell">
                              {sp.name}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Cantrips */}
                    {classSpells.cantrips.length > 0 && (
                      <div className="space-y-2">
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                          Cantrips (Level 0)
                        </h4>
                        <div className="flex flex-wrap gap-2">
                          {classSpells.cantrips.map((spell) => {
                            const isChecked = draft.preparedSpellIds.includes(spell.id);
                            return (
                              <button
                                key={spell.id}
                                type="button"
                                onClick={() =>
                                  updateDraft((prev) => ({
                                    ...prev,
                                    preparedSpellIds: isChecked
                                      ? prev.preparedSpellIds.filter((id) => id !== spell.id)
                                      : [...prev.preparedSpellIds, spell.id],
                                  }))
                                }
                                className={cn(
                                  'inline-flex min-h-[44px] items-center gap-1.5 rounded-[2px] border px-3 py-1.5 text-xs font-semibold transition-colors touch-manipulation',
                                  isChecked
                                    ? 'border-violet-400/80 bg-violet-500/20 text-violet-100'
                                    : 'border-[var(--fantasy-border-outer)]/80 bg-background/60 text-foreground/85',
                                )}
                              >
                                {isChecked && <Check className="h-3.5 w-3.5" />}
                                <span>{spell.name}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* 1st-level spells */}
                    {classSpells.level1.length > 0 && (
                      <div className="space-y-2">
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                          {isWizardSelected
                            ? `1st-Level Spellbook Spells (Choose ${wizardExpectedSpellbook}; auto-prepares up to ${wizardMaxPrepared})`
                            : '1st-Level Spells'}
                        </h4>
                        <div className="flex flex-wrap gap-2">
                          {classSpells.level1.map((spell) => {
                            const isInBook = isWizardSelected
                              ? wizardSpellbookIds.includes(spell.id)
                              : draft.preparedSpellIds.includes(spell.id);
                            const isPrepared = draft.preparedSpellIds.includes(spell.id);
                            return (
                              <button
                                key={spell.id}
                                type="button"
                                onClick={() =>
                                  updateDraft((prev) => {
                                    if (!isWizardSelected) {
                                      const has = prev.preparedSpellIds.includes(spell.id);
                                      return {
                                        ...prev,
                                        preparedSpellIds: has
                                          ? prev.preparedSpellIds.filter((id) => id !== spell.id)
                                          : [...prev.preparedSpellIds, spell.id],
                                      };
                                    }
                                    const prevBook = Array.from(
                                      new Set([
                                        ...(prev.knownSpellIds ?? []),
                                        ...prev.preparedSpellIds,
                                      ]),
                                    );
                                    if (prevBook.includes(spell.id)) {
                                      return {
                                        ...prev,
                                        knownSpellIds: prevBook.filter((id) => id !== spell.id),
                                        preparedSpellIds: prev.preparedSpellIds.filter(
                                          (id) => id !== spell.id,
                                        ),
                                      };
                                    }
                                    const currentPrepLeveled = prev.preparedSpellIds.filter(
                                      (id) => (spellsById[id]?.level ?? 0) >= 1,
                                    ).length;
                                    const shouldAutoPrepare =
                                      currentPrepLeveled < wizardMaxPrepared;
                                    return {
                                      ...prev,
                                      knownSpellIds: [...prevBook, spell.id],
                                      preparedSpellIds: shouldAutoPrepare
                                        ? [...prev.preparedSpellIds, spell.id]
                                        : prev.preparedSpellIds,
                                    };
                                  })
                                }
                                className={cn(
                                  'inline-flex min-h-[44px] items-center gap-1.5 rounded-[2px] border px-3 py-1.5 text-xs font-semibold transition-colors touch-manipulation',
                                  isInBook
                                    ? 'border-violet-400/80 bg-violet-500/20 text-violet-100'
                                    : 'border-[var(--fantasy-border-outer)]/80 bg-background/60 text-foreground/85',
                                )}
                              >
                                {isInBook && <Check className="h-3.5 w-3.5" />}
                                <span>{spell.name}</span>
                                {isWizardSelected && isInBook && (
                                  <span
                                    className={cn(
                                      'rounded px-1 text-[10px] font-bold',
                                      isPrepared
                                        ? 'bg-emerald-500/25 text-emerald-200'
                                        : 'bg-background/80 text-muted-foreground',
                                    )}
                                  >
                                    {isPrepared ? 'Prep' : 'Book'}
                                  </span>
                                )}
                                {spell.concentration && (
                                  <span className="rounded bg-background/80 px-1 text-[10px] text-muted-foreground">
                                    C
                                  </span>
                                )}
                                {spell.ritual && (
                                  <span className="rounded bg-background/80 px-1 text-[10px] text-muted-foreground">
                                    R
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>

                        {isWizardSelected && wizardSpellbookLeveledIds.length > 0 && (
                          <div className="rounded-[3px] border border-emerald-500/35 bg-emerald-950/20 p-3 space-y-2">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-semibold text-emerald-200">
                                Prepared Today (tap to prepare/unprepare from your Spellbook):
                              </span>
                              <span className="font-mono text-emerald-300">
                                {wizardPreparedLeveledIds.length} / {wizardMaxPrepared}
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {wizardSpellbookLeveledIds.map((spId) => {
                                const sp = spellsById[spId];
                                if (!sp) return null;
                                const isPrep = draft.preparedSpellIds.includes(spId);
                                const atLimit =
                                  !isPrep &&
                                  wizardPreparedLeveledIds.length >= wizardMaxPrepared;
                                return (
                                  <button
                                    key={`prep-${spId}`}
                                    type="button"
                                    disabled={atLimit}
                                    onClick={() =>
                                      updateDraft((prev) => ({
                                        ...prev,
                                        preparedSpellIds: prev.preparedSpellIds.includes(spId)
                                          ? prev.preparedSpellIds.filter((id) => id !== spId)
                                          : [...prev.preparedSpellIds, spId],
                                      }))
                                    }
                                    className={cn(
                                      'inline-flex min-h-[36px] items-center gap-1 rounded-[2px] border px-2.5 py-1 text-xs font-semibold transition-colors touch-manipulation disabled:opacity-45',
                                      isPrep
                                        ? 'border-emerald-400/80 bg-emerald-500/20 text-emerald-100'
                                        : 'border-[var(--fantasy-border-outer)]/80 bg-background/60 text-muted-foreground',
                                    )}
                                  >
                                    {isPrep && <Check className="h-3 w-3" />}
                                    <span>{sp.name}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* Starter Equipment */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Backpack className="h-4 w-4 text-cyan-400" />
                    <h3 className="font-fantasy text-sm font-bold uppercase tracking-wider text-[var(--fantasy-gold)]">
                      Starting Gear
                    </h3>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {(draft.startingCurrency?.gp ?? 0) > 0 ? (
                      <Badge variant="edition2024">
                        Gold: {draft.startingCurrency?.gp} gp
                      </Badge>
                    ) : null}
                    <Badge variant="item">
                      Items: {draft.starterItemIds.length}
                    </Badge>
                  </div>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  disabled={!selectedClass && !selectedBackground}
                  onClick={() => {
                    const kit = resolveStarterKit(
                      selectedClass,
                      selectedBackground,
                      itemsList,
                    );
                    const hasCoins =
                      kit.currency.cp > 0 ||
                      kit.currency.sp > 0 ||
                      kit.currency.ep > 0 ||
                      kit.currency.gp > 0 ||
                      kit.currency.pp > 0;
                    if (kit.itemIds.length === 0 && !hasCoins) return;
                    updateDraft((prev) => {
                      const existingCounts = new Map<string, number>();
                      for (const id of prev.starterItemIds) {
                        existingCounts.set(id, (existingCounts.get(id) ?? 0) + 1);
                      }
                      const kitCounts = new Map<string, number>();
                      for (const id of kit.itemIds) {
                        kitCounts.set(id, (kitCounts.get(id) ?? 0) + 1);
                      }
                      const next = [...prev.starterItemIds];
                      for (const [id, needed] of kitCounts.entries()) {
                        const have = existingCounts.get(id) ?? 0;
                        for (let i = have; i < needed; i += 1) {
                          next.push(id);
                        }
                      }
                      return {
                        ...prev,
                        starterItemIds: next,
                        startingCurrency: kit.currency,
                      };
                    });
                  }}
                  className="w-full min-h-[44px]"
                >
                  <PackagePlus className="h-4 w-4 text-cyan-400" />
                  Add Class Starting Kit
                </Button>

                {draft.starterItemIds.length > 0 && (
                  <div className="fantasy-card flex flex-wrap gap-1.5 rounded-[3px] p-2.5">
                    {Array.from(
                      draft.starterItemIds.reduce((map, id) => {
                        map.set(id, (map.get(id) ?? 0) + 1);
                        return map;
                      }, new Map<string, number>()),
                    ).map(([id, qty]) => {
                      const item = itemsById[id];
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() =>
                            updateDraft((prev) => ({
                              ...prev,
                              starterItemIds: prev.starterItemIds.filter((x) => x !== id),
                            }))
                          }
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[2px] border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 text-xs font-medium text-cyan-100 touch-manipulation"
                        >
                          <span>
                            {item?.name ?? id}
                            {qty > 1 ? ` ×${qty}` : ''}
                          </span>
                          <X className="h-3.5 w-3.5 text-cyan-300" />
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="space-y-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={itemSearch}
                      onChange={(e) => setItemSearch(e.target.value)}
                      placeholder="Search items..."
                      className="pl-9 text-base"
                    />
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: 'all', label: 'All' },
                        { id: 'weapon', label: 'Weapons' },
                        { id: 'armor', label: 'Armor & Shields' },
                        { id: 'gear', label: 'Gear' },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        aria-pressed={itemFilter === tab.id}
                        onClick={() => {
                          setItemFilter(tab.id);
                          setItemDisplayLimit(60);
                        }}
                        className="fantasy-chip min-h-[44px] px-3 text-xs touch-manipulation"
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {/* Single outer scroll area on Gear step (no trapped inner overflow-y box) */}
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {visibleFilteredItems.map((item) => {
                      const isAdded = draft.starterItemIds.includes(item.id);
                      const meta = item.weapon
                        ? `${item.weapon.damage} ${item.weapon.damageType}`
                        : item.armor
                          ? `AC ${item.armor.baseAc}`
                          : item.type;

                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() =>
                            updateDraft((prev) => ({
                              ...prev,
                              starterItemIds: isAdded
                                ? prev.starterItemIds.filter((id) => id !== item.id)
                                : [...prev.starterItemIds, item.id],
                            }))
                          }
                          className={cn(
                            'flex min-h-[44px] items-center justify-between gap-2 rounded-[2px] border px-3 py-1.5 text-left transition-colors touch-manipulation',
                            isAdded
                              ? 'border-cyan-400/80 bg-cyan-500/15 text-foreground'
                              : 'border-[var(--fantasy-border-outer)]/70 bg-background/50 text-foreground/85',
                          )}
                        >
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold">
                              {item.name}
                            </div>
                            <div className="text-[11px] text-muted-foreground">
                              {meta} · {item.source}
                            </div>
                          </div>
                          {isAdded ? (
                            <Check className="h-4 w-4 shrink-0 text-cyan-300" />
                          ) : (
                            <Plus className="h-4 w-4 shrink-0 text-muted-foreground" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                  {visibleFilteredItems.length < filteredItems.length && (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => setItemDisplayLimit((prev) => prev + 60)}
                      className="fantasy-btn-iron min-h-[44px] w-full text-xs"
                    >
                      Show More ({filteredItems.length - visibleFilteredItems.length} remaining)
                    </Button>
                  )}
                </div>
              </section>
            </div>
          )}

          {/* STEP 6: Review */}
          {draft.step === 5 && (
            <div className="space-y-4">
              {/* Summary Header Card */}
              <Card>
                <CardContent className="space-y-3 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="font-fantasy text-lg font-bold text-[var(--fantasy-gold)]">
                        {draft.name.trim() || 'New Hero'}
                      </h3>
                      <p className="text-xs text-foreground/85">
                        {selectedSpecies?.name ?? 'No species'} ·{' '}
                        {selectedBackground?.name ?? 'No background'} ·{' '}
                        {selectedClass
                          ? `${selectedClass.name} 1${selectedSubclass ? ` (${selectedSubclass.name})` : ''}`
                          : 'No class'}
                      </p>
                    </div>
                    <Badge
                      variant={
                        draft.edition === '2024' ? 'edition2024' : 'edition2014'
                      }
                    >
                      {draft.edition === '2024' ? '2024 Rules' : '2014 Rules'}
                    </Badge>
                  </div>

                  {/* Combat KPI Grid */}
                  <div className="grid grid-cols-4 gap-2">
                    <div className="rounded-[2px] border border-[var(--fantasy-border-outer)]/70 bg-background/70 p-2 text-center">
                      <div className="text-[10px] uppercase text-muted-foreground">
                        Max HP
                      </div>
                      <div className="text-base font-bold text-emerald-300 tabular-nums">
                        {previewSheet.maxHp.value}
                      </div>
                    </div>

                    <div className="rounded-[2px] border border-[var(--fantasy-border-outer)]/70 bg-background/70 p-2 text-center">
                      <div className="flex items-center justify-center gap-1 text-[10px] uppercase text-muted-foreground">
                        <Shield className="h-3 w-3" />
                        AC
                      </div>
                      <div className="text-base font-bold text-sky-300 tabular-nums">
                        {previewSheet.armorClass.value}
                      </div>
                    </div>

                    <div className="rounded-[2px] border border-[var(--fantasy-border-outer)]/70 bg-background/70 p-2 text-center">
                      <div className="text-[10px] uppercase text-muted-foreground">
                        Init
                      </div>
                      <div className="text-base font-bold text-[var(--fantasy-gold)] tabular-nums">
                        {formatMod(previewSheet.initiative.bonus)}
                      </div>
                    </div>

                    <div className="rounded-[2px] border border-[var(--fantasy-border-outer)]/70 bg-background/70 p-2 text-center">
                      <div className="text-[10px] uppercase text-muted-foreground">
                        Speed
                      </div>
                      <div className="text-base font-bold text-foreground tabular-nums">
                        {previewSheet.speed.walk} ft.
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* 6 Abilities Preview */}
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                {ABILITY_KEYS.map((ab) => {
                  const computed = previewSheet.abilities[ab];
                  return (
                    <div
                      key={ab}
                      className="fantasy-card flex flex-col items-center rounded-[3px] p-2 text-center"
                    >
                      <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        {ABILITY_SHORT[ab]}
                      </span>
                      <span className="text-lg font-extrabold text-foreground tabular-nums">
                        {computed.score}
                      </span>
                      <span className="rounded bg-primary/15 px-2 py-0.5 text-xs font-bold text-[var(--fantasy-gold)] tabular-nums">
                        {formatMod(computed.modifier)}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Proficient Skills & Equipment/Spells Summary */}
              <Card>
                <CardContent className="space-y-2.5 p-3 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-foreground">
                      Skill Proficiencies:
                    </span>
                    {SKILL_KEYS.filter(
                      (sk) => previewSheet.skills[sk].proficiencyLevel !== 'none',
                    ).map((sk) => (
                      <Badge key={sk} variant="secondary">
                        {SKILL_LABELS[sk]} ({formatMod(previewSheet.skills[sk].bonus)})
                      </Badge>
                    ))}
                  </div>

                  <div className="flex flex-wrap gap-3 text-foreground/85">
                    <span className="inline-flex items-center gap-1">
                      <Swords className="h-3.5 w-3.5 text-rose-300" />
                      Attacks: {previewSheet.attacks.length}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Sparkles className="h-3.5 w-3.5 text-violet-300" />
                      Spells: {draft.preparedSpellIds.length}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Backpack className="h-3.5 w-3.5 text-cyan-300" />
                      Gear: {draft.starterItemIds.length}
                      {(draft.startingCurrency?.gp ?? 0) > 0
                        ? ` (${draft.startingCurrency?.gp} gp)`
                        : ''}
                    </span>
                  </div>
                </CardContent>
              </Card>

              {/* Starting Class Required Guard */}
              {!draft.classId && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[3px] border border-red-500/45 bg-red-950/40 p-3 text-xs text-red-100"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-300" />
                    <div className="space-y-0.5">
                      <div className="font-semibold text-red-200">
                        Starting Class Required
                      </div>
                      <p className="text-red-100/85">
                        Choose a starting Class on Step 3 so your hero has Hit Points, Hit Dice, and class proficiencies.
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setStep(2)}
                    className="fantasy-btn-iron min-h-[40px] shrink-0 px-3 text-xs font-bold"
                  >
                    Choose Class
                  </Button>
                </div>
              )}

              {/* Pending Choices & Strict RAW Validation Banner */}
              {(pendingChoices.length > 0 || !wizardValidation.valid) && (
                <div className="space-y-2 rounded-[3px] border border-amber-500/40 bg-amber-500/10 p-3">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                    <div className="space-y-0.5">
                      <div className="text-sm font-semibold text-amber-200">
                        Pending Choices &amp; RAW Checks ({Math.max(pendingChoices.length, wizardValidation.errors.length)})
                      </div>
                      <p className="text-xs text-amber-100/80">
                        Complete all required selections for a Strict RAW-valid character, or use &ldquo;Save as Draft&rdquo; to continue later.
                      </p>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    {pendingChoices.map((choice) => (
                      <div
                        key={choice.id}
                        className="flex items-center justify-between gap-2 rounded-[2px] border border-amber-500/25 bg-background/60 px-2.5 py-1.5"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-foreground">
                            {choice.label}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {choice.sourceLabel} · {choice.error ?? `${choice.remainingCount} remaining`}
                          </div>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => setStep(getPendingChoiceTargetStep(choice))}
                          className="min-h-[44px] shrink-0 px-2.5 text-xs"
                        >
                          Go
                        </Button>
                      </div>
                    ))}
                    {wizardValidation.errors
                      .filter((err) => err.code !== 'PENDING_CHOICE')
                      .map((err, idx) => (
                        <div
                          key={`${err.code}-${idx}`}
                          className="flex items-center justify-between gap-2 rounded-[2px] border border-red-500/35 bg-red-950/35 px-2.5 py-1.5 text-xs text-red-100"
                        >
                          <span className="min-w-0">{err.message}</span>
                          {err.code.includes('SPELL') || err.code.includes('CANTRIP') ? (
                            <Button
                              type="button"
                              variant="outline"
                              onClick={() => setStep(4)}
                              className="min-h-[36px] shrink-0 px-2 text-xs"
                            >
                              Spells
                            </Button>
                          ) : null}
                        </div>
                      ))}
                  </div>
                </div>
              )}

              {submitError && (
                <div className="rounded-[3px] border border-red-500/40 bg-red-500/15 p-3 text-xs text-red-200">
                  {submitError}
                </div>
              )}
            </div>
          )}
          </div>
        </DrawerBody>

        <DrawerFooter className="flex-row items-center justify-between gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <Button
            type="button"
            variant="secondary"
            disabled={draft.step === 0 || isSubmitting}
            onClick={() => setStep(draft.step - 1)}
            className="min-h-[44px] flex-1"
          >
            <ChevronLeft className="h-4 w-4" />
            Back
          </Button>

          {draft.step < STEP_META.length - 1 ? (
            <Button
              type="button"
              disabled={isCompendiumLoading}
              onClick={() => setStep(draft.step + 1)}
              className="min-h-[44px] flex-1"
            >
              {isCompendiumLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Loading...</span>
                </>
              ) : (
                <>
                  <span>Next</span>
                  <ChevronRight className="h-4 w-4" />
                </>
              )}
            </Button>
          ) : (
            <div className="flex flex-[2] items-center gap-2">
              {!canFinalizeStrictRaw && Boolean(draft.classId) ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={isSubmitting || !draft.classId}
                  onClick={() => void handleFinish(true)}
                  className="min-h-[44px] flex-1 border-amber-500/60 text-amber-200 hover:bg-amber-500/15"
                >
                  Save as Draft
                </Button>
              ) : null}
              <Button
                type="button"
                disabled={isSubmitting || !canFinalizeStrictRaw}
                onClick={() => void handleFinish(false)}
                className="min-h-[44px] flex-1 !bg-none !bg-emerald-600 !border-emerald-500 !text-white hover:!bg-emerald-500 disabled:opacity-50"
              >
                <Check className="h-4 w-4" />
                {isSubmitting
                  ? 'Saving...'
                  : !draft.classId
                    ? 'Select a Class First'
                    : !canFinalizeStrictRaw
                      ? 'Complete RAW Choices'
                      : 'Create Character'}
              </Button>
            </div>
          )}
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
