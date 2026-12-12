import * as React from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowUpCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Dices,
  Minus,
  Plus,
  Search,
  Sparkles,
  Swords,
  Wand2,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
  type CompendiumClass,
  type CompendiumFeat,
  type CompendiumSpell,
  type CompendiumSubclass,
  type FeatureEntry,
  type SkillKey,
} from '@/db/schemas';
import { userDb } from '@/db/userDb';
import type { CompendiumContext } from '@/engine/compendiumContext';
import {
  checkFeatEligibility,
  checkMulticlassEligibility,
  getRulesMode,
  type FeatSlotKind,
} from '@/engine/characterValidator';
import {
  ABILITY_LABELS,
  SKILL_LABELS,
} from '@/engine/constants';
import { EntryRenderer } from '@/engine/entryRenderer';
import {
  canonicalSpellKey,
  computeLevelUpSpellDelta,
  getMaxSpellLevelForClass,
} from '@/engine/spellLimits';
import { applyLevelUp, type LevelUpPlan } from '@/features/builder/builderEngine';
import { useRollStore } from '@/features/dice/rollStore';
import type { ActiveCharacterApi } from '@/features/sheet/useActiveCharacter';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/store/appStore';

export interface LevelUpSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  api: ActiveCharacterApi;
}

type AsiDeltas = Record<AbilityKey, number>;

const EMPTY_ASI_DELTAS: AsiDeltas = {
  str: 0,
  dex: 0,
  con: 0,
  int: 0,
  wis: 0,
  cha: 0,
};

const SKILL_KEY_SET = new Set<string>(SKILL_KEYS);
const ABILITY_KEY_SET = new Set<string>(ABILITY_KEYS);

const DEFAULT_FIGHTING_STYLES = [
  'Archery',
  'Defense',
  'Dueling',
  'Great Weapon Fighting',
  'Protection',
  'Two-Weapon Fighting',
] as const;

const DEFAULT_WEAPON_MASTERIES = [
  'Longsword',
  'Greatsword',
  'Rapier',
  'Dagger',
  'Shortbow',
  'Longbow',
  'Quarterstaff',
] as const;

const DEFAULT_LANGUAGES = [
  'Common',
  'Dwarvish',
  'Elvish',
  'Giant',
  'Gnomish',
  'Goblin',
  'Halfling',
  'Orc',
  'Abyssal',
  'Celestial',
  'Draconic',
  'Deep Speech',
  'Infernal',
  'Primordial',
  'Sylvan',
  'Undercommon',
] as const;

const DEFAULT_TOOLS = [
  "Thieves' Tools",
  "Smith's Tools",
  "Alchemist's Supplies",
  "Brewer's Supplies",
  "Calligrapher's Supplies",
  "Carpenter's Tools",
  'Herbalism Kit',
  "Navigator's Tools",
  "Poisoner's Kit",
  "Tinker's Tools",
] as const;

const FEAT_CATEGORY_LABELS: Record<CompendiumFeat['category'], string> = {
  origin: 'Origin',
  general: 'General',
  fightingStyle: 'Fighting Style',
  epicBoon: 'Epic Boon',
  standard: 'Feat',
};

function formatSigned(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`;
}

function getFixedHpGain(hitDie: number): number {
  return Math.floor(hitDie / 2) + 1;
}

function isThirdCasterSubclass(
  subclassDef: CompendiumSubclass | undefined,
  level: number,
  subclassLevel: number,
): boolean {
  if (!subclassDef || level < subclassLevel) return false;
  if (subclassDef.name === 'Arcane Trickster' || subclassDef.name === 'Eldritch Knight') {
    return true;
  }
  for (let lvl = 1; lvl <= level; lvl += 1) {
    const feats = subclassDef.featuresByLevel[String(lvl)];
    if (feats?.some((f) => f.name.toLowerCase() === 'spellcasting' && f.level >= 3)) {
      return true;
    }
  }
  return false;
}

function getFeatAbilityOptions(feat: CompendiumFeat): AbilityKey[] {
  if (!feat.abilityChoices || feat.abilityChoices.length === 0) return [];
  const unique = new Set<AbilityKey>();
  for (const choice of feat.abilityChoices) {
    for (const ability of choice.from) {
      unique.add(ability);
    }
  }
  return Array.from(unique);
}

function collectUnlockedSubclassFeatures(
  subclass: CompendiumSubclass,
  upToLevel: number,
): FeatureEntry[] {
  const result: FeatureEntry[] = [];
  for (let lvl = 1; lvl <= upToLevel; lvl += 1) {
    const features = subclass.featuresByLevel[String(lvl)];
    if (features) {
      result.push(...features);
    }
  }
  return result;
}

function resolveChoiceOptions(
  spec: ChoiceSpec,
  proficientSkills: SkillKey[],
  expertiseSkills: SkillKey[],
  feats: CompendiumFeat[],
  spells: CompendiumSpell[],
): { value: string; label: string; hint?: string }[] {
  if (spec.kind === 'expertise') {
    const profSet = new Set<SkillKey>(proficientSkills);
    const expSet = new Set<SkillKey>(expertiseSkills);
    // RAW: Expertise requires proficiency AND cannot duplicate existing Expertise
    const candidateKeys: SkillKey[] =
      spec.from && spec.from.length > 0
        ? spec.from.filter(
            (v): v is SkillKey =>
              SKILL_KEY_SET.has(v) && profSet.has(v as SkillKey) && !expSet.has(v as SkillKey),
          )
        : proficientSkills.filter((sk) => !expSet.has(sk));

    return candidateKeys.map((sk) => ({
      value: sk,
      label: SKILL_LABELS[sk],
      hint: 'proficient',
    }));
  }

  if (spec.kind === 'skill') {
    const raw = spec.from && spec.from.length > 0 ? spec.from : [...SKILL_KEYS];
    const profSet = new Set<string>(proficientSkills);
    return raw.map((opt) => ({
      value: opt,
      label: SKILL_KEY_SET.has(opt) ? SKILL_LABELS[opt as SkillKey] : opt,
      hint: profSet.has(opt) ? 'already known' : undefined,
    }));
  }

  if (spec.kind === 'ability') {
    const raw = spec.from && spec.from.length > 0 ? spec.from : [...ABILITY_KEYS];
    return raw.map((opt) => ({
      value: opt,
      label: ABILITY_KEY_SET.has(opt) ? ABILITY_LABELS[opt as AbilityKey] : opt,
    }));
  }

  if (spec.kind === 'feat') {
    const featMap = new Map(feats.map((f) => [f.id, f.name]));
    const raw = spec.from && spec.from.length > 0 ? spec.from : feats.map((f) => f.id);
    return raw.map((opt) => ({
      value: opt,
      label: featMap.get(opt) ?? opt,
    }));
  }

  if (spec.kind === 'spell') {
    const spellMap = new Map(spells.map((s) => [s.id, s.name]));
    const raw = spec.from ?? [];
    return raw.map((opt) => ({
      value: opt,
      label: spellMap.get(opt) ?? opt,
    }));
  }

  if (spec.from && spec.from.length > 0) {
    return spec.from.map((opt) => ({ value: opt, label: opt }));
  }

  switch (spec.kind) {
    case 'fightingStyle':
      return DEFAULT_FIGHTING_STYLES.map((opt) => ({ value: opt, label: opt }));
    case 'weaponMastery':
      return DEFAULT_WEAPON_MASTERIES.map((opt) => ({ value: opt, label: opt }));
    case 'language':
      return DEFAULT_LANGUAGES.map((opt) => ({ value: opt, label: opt }));
    case 'tool':
      return DEFAULT_TOOLS.map((opt) => ({ value: opt, label: opt }));
    default:
      return [];
  }
}

interface FeatureChoiceControlProps {
  spec: ChoiceSpec;
  selectedValues: string[];
  onChange: (nextValues: string[]) => void;
  proficientSkills: SkillKey[];
  expertiseSkills: SkillKey[];
  feats: CompendiumFeat[];
  spells: CompendiumSpell[];
}

function FeatureChoiceControl({
  spec,
  selectedValues,
  onChange,
  proficientSkills,
  expertiseSkills,
  feats,
  spells,
}: FeatureChoiceControlProps): React.JSX.Element {
  const options = React.useMemo(
    () => resolveChoiceOptions(spec, proficientSkills, expertiseSkills, feats, spells),
    [spec, proficientSkills, expertiseSkills, feats, spells],
  );

  const toggleOption = (value: string): void => {
    const exists = selectedValues.includes(value);
    if (exists) {
      onChange(selectedValues.filter((v) => v !== value));
      return;
    }
    if (spec.count === 1) {
      onChange([value]);
      return;
    }
    if (selectedValues.length < spec.count) {
      onChange([...selectedValues, value]);
    }
  };

  const isComplete = selectedValues.length >= spec.count;

  return (
    <div className="mt-2.5 space-y-2 rounded-[3px] border border-[var(--fantasy-border-outer)]/70 bg-background/60 p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-foreground">{spec.label}</span>
        <Badge variant={isComplete ? 'emerald' : 'edition2024'}>
          Selected: {selectedValues.length} / {spec.count}
        </Badge>
      </div>

      {options.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          No eligible options found in the loaded compendium.
        </p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {options.map((option) => {
            const active = selectedValues.includes(option.value);
            const disabled =
              !active && spec.count > 1 && selectedValues.length >= spec.count;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                disabled={disabled}
                onClick={() => toggleOption(option.value)}
                className={cn(
                  'fantasy-chip inline-flex min-h-[44px] items-center gap-1.5 px-3 py-1.5 text-xs touch-manipulation',
                  disabled && 'pointer-events-none opacity-45',
                )}
              >
                {active ? <Check className="h-3.5 w-3.5 shrink-0 text-[var(--fantasy-gold)]" /> : null}
                <span>{option.label}</span>
                {option.hint ? (
                  <span className="text-[10px] font-normal text-muted-foreground">
                    ({option.hint})
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * Mobile-first vaul Bottom Sheet guiding the player through leveling up an active character
 * (existing class progression or multiclassing, HP gain, subclass, feature ChoiceSpecs,
 * ASI / Feat, and newly unlocked spells).
 */
export function LevelUpSheet({
  open,
  onOpenChange,
  api,
}: LevelUpSheetProps): React.JSX.Element {
  const { character, ctx, sheet } = api;
  const openEntityByReference = useAppStore((s) => s.openEntityByReference);
  const edition = character?.edition;

  const compendiumData = useLiveQuery(async () => {
    if (!edition) {
      return {
        classes: [] as CompendiumClass[],
        subclasses: [] as CompendiumSubclass[],
        feats: [] as CompendiumFeat[],
        spells: [] as CompendiumSpell[],
      };
    }

    const [classes, subclasses, feats, spells] = await Promise.all([
      compendiumDb.classes.where('edition').equals(edition).toArray(),
      compendiumDb.subclasses.where('edition').equals(edition).toArray(),
      compendiumDb.feats.where('edition').equals(edition).toArray(),
      compendiumDb.spells.where('edition').equals(edition).toArray(),
    ]);

    return {
      classes: classes.sort((a, b) => a.name.localeCompare(b.name)),
      subclasses: subclasses.sort((a, b) => a.name.localeCompare(b.name)),
      feats: feats.sort((a, b) => a.name.localeCompare(b.name)),
      spells: spells.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)),
    };
  }, [edition]);

  const allClasses = React.useMemo(() => {
    const byId = new Map<string, CompendiumClass>();
    for (const cls of Object.values(ctx.classes)) {
      byId.set(cls.id, cls);
    }
    for (const cls of compendiumData?.classes ?? []) {
      byId.set(cls.id, cls);
    }
    return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [ctx.classes, compendiumData?.classes]);

  const allSubclasses = React.useMemo(() => {
    const byId = new Map<string, CompendiumSubclass>();
    for (const sub of Object.values(ctx.subclasses)) {
      byId.set(sub.id, sub);
    }
    for (const sub of compendiumData?.subclasses ?? []) {
      byId.set(sub.id, sub);
    }
    return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [ctx.subclasses, compendiumData?.subclasses]);

  const allFeats = React.useMemo(() => {
    const byId = new Map<string, CompendiumFeat>();
    for (const feat of Object.values(ctx.feats)) {
      byId.set(feat.id, feat);
    }
    for (const feat of compendiumData?.feats ?? []) {
      byId.set(feat.id, feat);
    }
    return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [ctx.feats, compendiumData?.feats]);

  const allSpells = React.useMemo(() => {
    const byId = new Map<string, CompendiumSpell>();
    for (const spell of Object.values(ctx.spells)) {
      byId.set(spell.id, spell);
    }
    for (const spell of compendiumData?.spells ?? []) {
      byId.set(spell.id, spell);
    }
    return Array.from(byId.values()).sort(
      (a, b) => a.level - b.level || a.name.localeCompare(b.name),
    );
  }, [ctx.spells, compendiumData?.spells]);

  const [selectedClassId, setSelectedClassId] = React.useState<string>('');
  const [isNewClass, setIsNewClass] = React.useState<boolean>(false);
  const [showMulticlassList, setShowMulticlassList] = React.useState<boolean>(false);
  const [hpGainRaw, setHpGainRaw] = React.useState<number>(5);
  const [hpInputText, setHpInputText] = React.useState<string>('5');
  const [selectedSubclassId, setSelectedSubclassId] = React.useState<string | undefined>(
    undefined,
  );
  const [asiMode, setAsiMode] = React.useState<'asi' | 'feat'>('asi');
  const [asiDeltas, setAsiDeltas] = React.useState<AsiDeltas>({ ...EMPTY_ASI_DELTAS });
  const [selectedFeatId, setSelectedFeatId] = React.useState<string>('');
  const [selectedFeatAbility, setSelectedFeatAbility] = React.useState<
    AbilityKey | undefined
  >(undefined);
  const [featAbilityDeltas, setFeatAbilityDeltas] = React.useState<AsiDeltas>({
    ...EMPTY_ASI_DELTAS,
  });
  const [featSearch, setFeatSearch] = React.useState<string>('');
  const [featureSelections, setFeatureSelections] = React.useState<
    Record<string, string[]>
  >({});
  const [newlyPreparedSpellIds, setNewlyPreparedSpellIds] = React.useState<string[]>([]);
  const [replaceOldSpellId, setReplaceOldSpellId] = React.useState<string>('');
  const [replaceNewSpellId, setReplaceNewSpellId] = React.useState<string>('');
  const [spellSearch, setSpellSearch] = React.useState<string>('');
  const [spellLevelFilter, setSpellLevelFilter] = React.useState<number | 'all'>('all');
  const [isSubmitting, setIsSubmitting] = React.useState<boolean>(false);
  const [submitError, setSubmitError] = React.useState<string | null>(null);

  const resetFormForClass = React.useCallback(
    (nextClassId: string, nextIsNewClass: boolean, hitDieOverride?: number) => {
      const classDef =
        allClasses.find((c) => c.id === nextClassId) ?? ctx.classes[nextClassId];
      const fixedHp = getFixedHpGain(hitDieOverride ?? classDef?.hitDie ?? 8);
      setSelectedClassId(nextClassId);
      setIsNewClass(nextIsNewClass);
      setHpGainRaw(fixedHp);
      setHpInputText(String(fixedHp));
      setSelectedSubclassId(undefined);
      setAsiMode('asi');
      setAsiDeltas({ ...EMPTY_ASI_DELTAS });
      setSelectedFeatId('');
      setSelectedFeatAbility(undefined);
      setFeatAbilityDeltas({ ...EMPTY_ASI_DELTAS });
      setFeatSearch('');
      setFeatureSelections({});
      setNewlyPreparedSpellIds([]);
      setReplaceOldSpellId('');
      setReplaceNewSpellId('');
      setSpellSearch('');
      setSpellLevelFilter('all');
      setSubmitError(null);
    },
    [allClasses, ctx.classes],
  );

  // Initialize state when drawer opens or character switches
  const prevOpenRef = React.useRef<boolean>(false);
  const prevCharIdRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    const charId = character?.id ?? null;
    const justOpened = open && !prevOpenRef.current;
    const charChangedWhileOpen = open && charId !== prevCharIdRef.current;
    prevOpenRef.current = open;
    prevCharIdRef.current = charId;

    if (!justOpened && !charChangedWhileOpen) return;

    setShowMulticlassList(false);
    if (!character) {
      resetFormForClass('', false, 8);
      return;
    }

    const firstExisting = character.choices.classes[0];
    if (firstExisting) {
      resetFormForClass(firstExisting.classId, false);
    } else if (allClasses[0]) {
      resetFormForClass(allClasses[0].id, true, allClasses[0].hitDie);
    } else {
      resetFormForClass('', false, 8);
    }
  }, [open, character, allClasses, resetFormForClass]);

  const existingClassIds = React.useMemo(
    () => new Set(character?.choices.classes.map((c) => c.classId) ?? []),
    [character?.choices.classes],
  );

  const remainingMulticlasses = React.useMemo(
    () => allClasses.filter((c) => !existingClassIds.has(c.id)),
    [allClasses, existingClassIds],
  );

  const existingClassChoice = React.useMemo(
    () =>
      !isNewClass && character
        ? character.choices.classes.find((c) => c.classId === selectedClassId)
        : undefined,
    [character, isNewClass, selectedClassId],
  );

  const selectedClassDef = React.useMemo(
    () => allClasses.find((c) => c.id === selectedClassId) ?? ctx.classes[selectedClassId],
    [allClasses, ctx.classes, selectedClassId],
  );

  const newLevel = isNewClass ? 1 : (existingClassChoice?.level ?? 0) + 1;
  const hitDie = selectedClassDef?.hitDie ?? 8;
  const fixedHpGain = getFixedHpGain(hitDie);

  const needsSubclass = Boolean(
    selectedClassDef &&
      newLevel >= selectedClassDef.subclassLevel &&
      !existingClassChoice?.subclassId,
  );

  const matchingSubclasses = React.useMemo(
    () => allSubclasses.filter((sub) => sub.classId === selectedClassId),
    [allSubclasses, selectedClassId],
  );

  const activeSubclassId = existingClassChoice?.subclassId ?? selectedSubclassId;
  const activeSubclassDef = React.useMemo(
    () =>
      activeSubclassId
        ? allSubclasses.find((s) => s.id === activeSubclassId) ??
          ctx.subclasses[activeSubclassId]
        : undefined,
    [activeSubclassId, allSubclasses, ctx.subclasses],
  );

  const hasAsi = Boolean(
    selectedClassDef && selectedClassDef.asiLevels.includes(newLevel),
  );

  const selectedFeatDef = React.useMemo(
    () => allFeats.find((f) => f.id === selectedFeatId),
    [allFeats, selectedFeatId],
  );

  const selectedFeatAbilityOptions = React.useMemo(
    () => (selectedFeatDef ? getFeatAbilityOptions(selectedFeatDef) : []),
    [selectedFeatDef],
  );

  const requiredFeatAbilityPoints = React.useMemo(() => {
    if (!selectedFeatDef?.abilityChoices || selectedFeatDef.abilityChoices.length === 0) {
      return 0;
    }
    return selectedFeatDef.abilityChoices.reduce((sum, ch) => sum + Math.max(0, ch.amount), 0);
  }, [selectedFeatDef]);

  const featAbilityTotalSpent = React.useMemo(
    () => ABILITY_KEYS.reduce((sum, key) => sum + featAbilityDeltas[key], 0),
    [featAbilityDeltas],
  );

  // Preview CON modifier accounting for ASI / Feat +CON on this level-up, retroactive CON HP, and flat per-level HP traits
  const previewConDelta = React.useMemo(() => {
    if (!hasAsi) return 0;
    if (asiMode === 'asi') return asiDeltas.con;
    if (asiMode === 'feat') {
      if (requiredFeatAbilityPoints > 1) return featAbilityDeltas.con;
      if (selectedFeatAbility === 'con') {
        const conChoice = selectedFeatDef?.abilityChoices?.find((ch) =>
          ch.from.includes('con'),
        );
        return conChoice?.amount ?? 1;
      }
    }
    return 0;
  }, [
    hasAsi,
    asiMode,
    asiDeltas.con,
    requiredFeatAbilityPoints,
    featAbilityDeltas.con,
    selectedFeatAbility,
    selectedFeatDef,
  ]);

  const baseConScore = sheet?.abilities.con.score ?? 10;
  const oldConMod = Math.floor((baseConScore - 10) / 2);
  const previewConMod = Math.floor((baseConScore + previewConDelta - 10) / 2);
  const retroactiveConHp = (previewConMod - oldConMod) * (sheet?.totalLevel ?? 0);
  const hasDwarvenToughness = Boolean(
    ctx.species &&
      (ctx.species.name.toLowerCase().includes('hill dwarf') ||
        (character?.edition === '2024' && ctx.species.name.toLowerCase() === 'dwarf') ||
        ctx.species.traits.some((t) => t.name.toLowerCase().includes('dwarven toughness'))),
  );
  const hasDraconicResilience = Boolean(
    selectedClassDef?.name.trim().toLowerCase() === 'sorcerer' &&
      activeSubclassDef?.name.toLowerCase().includes('draconic'),
  );
  const bonusHpPerLevel =
    (hasDwarvenToughness ? 1 : 0) + (hasDraconicResilience ? 1 : 0);
  const effectiveHpDieGain =
    character?.rulesConfig.hpMode === 'fixed' ? fixedHpGain : hpGainRaw;
  const previewTotalHpGain =
    Math.max(1, effectiveHpDieGain + previewConMod) +
    retroactiveConHp +
    bonusHpPerLevel;

  const unlockedFeaturesAtLevel = React.useMemo(() => {
    const classFeatures =
      selectedClassDef?.featuresByLevel[String(newLevel)] ?? [];
    const subFeatures =
      activeSubclassDef &&
      selectedClassDef &&
      newLevel >= selectedClassDef.subclassLevel
        ? activeSubclassDef.featuresByLevel[String(newLevel)] ?? []
        : [];
    return [...classFeatures, ...subFeatures];
  }, [selectedClassDef, activeSubclassDef, newLevel]);

  const multiclassSkillSpec = React.useMemo<ChoiceSpec | null>(() => {
    if (!isNewClass || !selectedClassDef) return null;
    const clsLower = selectedClassDef.name.trim().toLowerCase();
    if (clsLower !== 'bard' && clsLower !== 'ranger' && clsLower !== 'rogue') {
      return null;
    }
    return {
      id: `class:mc_skills:${selectedClassDef.id}`,
      label: `Multiclass Skill Proficiency (${selectedClassDef.name})`,
      kind: 'skill',
      count: 1,
      from: clsLower === 'bard' ? [...SKILL_KEYS] : selectedClassDef.skillChoices.from,
      requiredLevel: 1,
    };
  }, [isNewClass, selectedClassDef]);

  const proficientSkills = React.useMemo(() => {
    if (!sheet) return [] as SkillKey[];
    return SKILL_KEYS.filter(
      (sk) =>
        sheet.skills[sk].proficiencyLevel === 'proficient' ||
        sheet.skills[sk].proficiencyLevel === 'expertise',
    );
  }, [sheet]);

  const expertiseSkills = React.useMemo(() => {
    if (!sheet) return [] as SkillKey[];
    return SKILL_KEYS.filter((sk) => sheet.skills[sk].proficiencyLevel === 'expertise');
  }, [sheet]);

  const asiTotalSpent = React.useMemo(
    () => ABILITY_KEYS.reduce((sum, key) => sum + asiDeltas[key], 0),
    [asiDeltas],
  );

  const activeNonRepeatableFeatIds = React.useMemo(() => {
    const ids = new Set<string>();
    if (!character) return ids;
    for (const [key, values] of Object.entries(character.choices.selections)) {
      if (key === 'species:originFeat') {
        for (const val of values) {
          ids.add(val.startsWith('feat:') ? val.slice(5) : val);
        }
      }
      if (key.startsWith('asi:')) {
        for (const val of values) {
          if (val.startsWith('feat:')) {
            ids.add(val.slice(5));
          }
        }
      }
    }
    if (ctx.background?.originFeatId) {
      ids.add(ctx.background.originFeatId);
    }
    return ids;
  }, [character, ctx.background?.originFeatId]);

  const filteredFeats = React.useMemo(() => {
    const q = featSearch.trim().toLowerCase();
    if (!q) return allFeats;
    return allFeats.filter((feat) => {
      const catLabel = FEAT_CATEGORY_LABELS[feat.category].toLowerCase();
      return (
        feat.name.toLowerCase().includes(q) ||
        feat.category.toLowerCase().includes(q) ||
        catLabel.includes(q) ||
        (feat.prerequisite?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [allFeats, featSearch]);

  const isSpellcaster = React.useMemo(() => {
    if (!selectedClassDef) return false;
    if (
      selectedClassDef.casterProgression &&
      selectedClassDef.casterProgression !== 'none'
    ) {
      return true;
    }
    return isThirdCasterSubclass(
      activeSubclassDef,
      newLevel,
      selectedClassDef.subclassLevel,
    );
  }, [selectedClassDef, activeSubclassDef, newLevel]);

  const spellLevelBounds = React.useMemo(() => {
    if (!character || !selectedClassDef || !isSpellcaster) {
      return { prevMax: 0, currentMax: 0 };
    }
    const prevLevel = isNewClass ? 0 : Math.max(0, newLevel - 1);
    const prevMax =
      prevLevel > 0
        ? getMaxSpellLevelForClass(
            selectedClassDef,
            existingClassChoice?.subclassId
              ? allSubclasses.find((s) => s.id === existingClassChoice.subclassId)
              : undefined,
            prevLevel,
            character.edition,
            selectedClassDef.id,
            existingClassChoice?.subclassId,
          )
        : 0;
    const currentMax = getMaxSpellLevelForClass(
      selectedClassDef,
      activeSubclassDef,
      newLevel,
      character.edition,
      selectedClassDef.id,
      activeSubclassDef?.id,
    );
    return { prevMax, currentMax };
  }, [
    character,
    selectedClassDef,
    isSpellcaster,
    isNewClass,
    newLevel,
    existingClassChoice?.subclassId,
    allSubclasses,
    activeSubclassDef,
  ]);

  const alreadyPreparedSet = React.useMemo(
    () =>
      new Set([
        ...(character?.choices.knownSpellIds ?? []),
        ...(character?.choices.preparedSpellIds ?? []),
      ]),
    [character?.choices.knownSpellIds, character?.choices.preparedSpellIds],
  );

  const spellDelta = React.useMemo(() => {
    if (!character || !selectedClassDef) {
      return {
        model: 'none' as const,
        newCantripsAllowed: 0,
        newLeveledSpellsAllowed: 0,
        canReplaceKnownSpell: false,
      };
    }
    const prevLvl = isNewClass ? 0 : Math.max(0, newLevel - 1);
    return computeLevelUpSpellDelta({
      classDef: selectedClassDef,
      subclassDef: activeSubclassDef,
      prevLevel: prevLvl,
      nextLevel: newLevel,
      edition: character.edition,
      classId: selectedClassId,
      subclassId: activeSubclassId,
    });
  }, [
    character,
    selectedClassDef,
    activeSubclassDef,
    isNewClass,
    newLevel,
    selectedClassId,
    activeSubclassId,
  ]);

  const spellByIdMap = React.useMemo(() => {
    const map = new Map<string, CompendiumSpell>();
    for (const sp of Object.values(ctx.spells)) {
      map.set(sp.id, sp);
    }
    for (const sp of allSpells) {
      map.set(sp.id, sp);
    }
    return map;
  }, [ctx.spells, allSpells]);

  const alreadyKnownCanonicalNames = React.useMemo(() => {
    const names = new Set<string>();
    for (const id of alreadyPreparedSet) {
      if (id === replaceOldSpellId) continue;
      const sp = spellByIdMap.get(id);
      if (sp) {
        names.add(canonicalSpellKey(sp.name));
      }
    }
    return names;
  }, [alreadyPreparedSet, replaceOldSpellId, spellByIdMap]);

  const newlySelectedCantripCount = React.useMemo(
    () =>
      newlyPreparedSpellIds.filter((id) => (spellByIdMap.get(id)?.level ?? 1) === 0)
        .length,
    [newlyPreparedSpellIds, spellByIdMap],
  );

  const newlySelectedLeveledCount = React.useMemo(
    () =>
      newlyPreparedSpellIds.filter((id) => (spellByIdMap.get(id)?.level ?? 0) > 0)
        .length,
    [newlyPreparedSpellIds, spellByIdMap],
  );

  const replaceableKnownSpells = React.useMemo(() => {
    if (!spellDelta.canReplaceKnownSpell) return [] as CompendiumSpell[];
    const list: CompendiumSpell[] = [];
    for (const id of alreadyPreparedSet) {
      const sp = spellByIdMap.get(id);
      if (sp && sp.level > 0) {
        list.push(sp);
      }
    }
    return list.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  }, [spellDelta.canReplaceKnownSpell, alreadyPreparedSet, spellByIdMap]);

  const newlyPreparedSet = React.useMemo(
    () => new Set(newlyPreparedSpellIds),
    [newlyPreparedSpellIds],
  );

  const availableClassSpells = React.useMemo(() => {
    if (!isSpellcaster || !selectedClassDef) return [] as CompendiumSpell[];

    const targetClassNames = new Set<string>([
      selectedClassDef.name.trim().toLowerCase(),
    ]);
    if (
      activeSubclassDef?.name === 'Arcane Trickster' ||
      activeSubclassDef?.name === 'Eldritch Knight'
    ) {
      targetClassNames.add('wizard');
    }

    return allSpells.filter((spell) => {
      if (spell.level > spellLevelBounds.currentMax) return false;
      return spell.classes.some((c) => targetClassNames.has(c.trim().toLowerCase()));
    });
  }, [
    isSpellcaster,
    selectedClassDef,
    activeSubclassDef?.name,
    allSpells,
    spellLevelBounds.currentMax,
  ]);

  const filteredClassSpells = React.useMemo(() => {
    const q = spellSearch.trim().toLowerCase();
    return availableClassSpells.filter((spell) => {
      if (spellLevelFilter !== 'all' && spell.level !== spellLevelFilter) {
        return false;
      }
      if (!q) return true;
      return (
        spell.name.toLowerCase().includes(q) ||
        spell.school.toLowerCase().includes(q)
      );
    });
  }, [availableClassSpells, spellLevelFilter, spellSearch]);

  const availableSpellLevelTabs = React.useMemo(() => {
    const levels = new Set<number>();
    for (const sp of availableClassSpells) {
      levels.add(sp.level);
    }
    return Array.from(levels).sort((a, b) => a - b);
  }, [availableClassSpells]);

  const handleRollHp = (): void => {
    if (!character) return;
    const result = useRollStore.getState().rollFormulaAction({
      label: 'Level-Up Hit Points',
      formula: `1d${hitDie}`,
      characterId: character.id,
    });
    const clamped = Math.max(1, Math.min(hitDie, result.total));
    setHpGainRaw(clamped);
    setHpInputText(String(clamped));
  };

  const handleStepHp = (delta: number): void => {
    const next = Math.max(1, Math.min(hitDie, hpGainRaw + delta));
    setHpGainRaw(next);
    setHpInputText(String(next));
  };

  const handleHpInputChange = (raw: string): void => {
    setHpInputText(raw);
    if (raw.trim() === '') return;
    const parsed = Number.parseInt(raw, 10);
    if (Number.isFinite(parsed)) {
      setHpGainRaw(Math.max(1, Math.min(hitDie, parsed)));
    }
  };

  const handleHpInputBlur = (): void => {
    const clamped = Math.max(1, Math.min(hitDie, hpGainRaw));
    setHpGainRaw(clamped);
    setHpInputText(String(clamped));
  };

  const adjustAsiDelta = (ability: AbilityKey, delta: 1 | -1): void => {
    if (!sheet) return;
    const currentScore = sheet.abilities[ability].score;
    const currentDelta = asiDeltas[ability];
    const nextDelta = currentDelta + delta;

    if (nextDelta < 0 || nextDelta > 2) return;
    if (delta > 0) {
      if (asiTotalSpent >= 2) return;
      if (currentScore + nextDelta > 20) return;
    }

    setAsiDeltas((prev) => ({
      ...prev,
      [ability]: nextDelta,
    }));
  };

  const isStrictMode = character ? getRulesMode(character) === 'strict' : true;
  const currentAbilityScores = React.useMemo<Record<AbilityKey, number>>(
    () => ({
      str: sheet?.abilities.str.score ?? character?.choices.baseAbilities.str ?? 10,
      dex: sheet?.abilities.dex.score ?? character?.choices.baseAbilities.dex ?? 10,
      con: sheet?.abilities.con.score ?? character?.choices.baseAbilities.con ?? 10,
      int: sheet?.abilities.int.score ?? character?.choices.baseAbilities.int ?? 10,
      wis: sheet?.abilities.wis.score ?? character?.choices.baseAbilities.wis ?? 10,
      cha: sheet?.abilities.cha.score ?? character?.choices.baseAbilities.cha ?? 10,
    }),
    [sheet, character],
  );

  const nextTotalLevel = (sheet?.totalLevel ?? 0) + 1;
  const featSlotKind: FeatSlotKind =
    character?.edition === '2024' && nextTotalLevel >= 19 ? 'epicBoon' : 'asi';

  const getFeatEligibility = React.useCallback(
    (feat: CompendiumFeat) => {
      if (!character) return { eligible: true, reasons: [] as string[] };
      return checkFeatEligibility(feat, {
        character,
        ctx,
        totalLevel: nextTotalLevel,
        slotKind: featSlotKind,
        abilityScores: currentAbilityScores,
        existingFeatIds: activeNonRepeatableFeatIds,
      });
    },
    [
      character,
      ctx,
      nextTotalLevel,
      featSlotKind,
      currentAbilityScores,
      activeNonRepeatableFeatIds,
    ],
  );

  const handleSelectFeat = (feat: CompendiumFeat): void => {
    if (isStrictMode) {
      const elig = getFeatEligibility(feat);
      if (!elig.eligible) {
        setSubmitError(
          `Cannot select "${feat.name}": ${elig.reasons.join('; ')}`,
        );
        return;
      }
    }
    setSubmitError(null);
    setSelectedFeatId(feat.id);
    const options = getFeatAbilityOptions(feat);
    setSelectedFeatAbility(options.length === 1 ? options[0] : undefined);
    setFeatAbilityDeltas({ ...EMPTY_ASI_DELTAS });
  };

  const adjustFeatAbilityDelta = (ability: AbilityKey, delta: 1 | -1): void => {
    if (!sheet || !selectedFeatDef) return;
    const cap = selectedFeatDef.category === 'epicBoon' ? 30 : 20;
    const currentScore = sheet.abilities[ability].score;
    const currentDelta = featAbilityDeltas[ability];
    const nextDelta = currentDelta + delta;
    if (nextDelta < 0 || nextDelta > Math.min(2, requiredFeatAbilityPoints)) return;
    if (delta > 0) {
      if (featAbilityTotalSpent >= requiredFeatAbilityPoints) return;
      if (currentScore + nextDelta > cap) return;
    }
    setFeatAbilityDeltas((prev) => ({ ...prev, [ability]: nextDelta }));
  };

  const toggleNewSpell = (spellId: string): void => {
    if (alreadyPreparedSet.has(spellId)) return;
    if (spellId === replaceNewSpellId) return;
    const sp = spellByIdMap.get(spellId);
    if (!sp) return;

    setSubmitError(null);
    setNewlyPreparedSpellIds((prev) => {
      if (prev.includes(spellId)) {
        return prev.filter((id) => id !== spellId);
      }
      const spCanon = canonicalSpellKey(sp.name);
      if (alreadyKnownCanonicalNames.has(spCanon)) {
        return prev;
      }
      const selectedCanonical = new Set(
        prev
          .map((id) => spellByIdMap.get(id))
          .filter((s): s is CompendiumSpell => Boolean(s))
          .map((s) => canonicalSpellKey(s.name)),
      );
      if (selectedCanonical.has(spCanon)) {
        return prev;
      }

      if (sp.level === 0) {
        const curCantrips = prev.filter(
          (id) => (spellByIdMap.get(id)?.level ?? 1) === 0,
        ).length;
        if (curCantrips >= spellDelta.newCantripsAllowed) {
          return prev;
        }
      } else if (spellDelta.newLeveledSpellsAllowed !== null) {
        const curLeveled = prev.filter(
          (id) => (spellByIdMap.get(id)?.level ?? 0) > 0,
        ).length;
        if (curLeveled >= spellDelta.newLeveledSpellsAllowed) {
          return prev;
        }
      }
      return [...prev, spellId];
    });
  };

  const handleConfirmLevelUp = async (): Promise<void> => {
    if (!character || !sheet || !selectedClassId || !selectedClassDef) return;

    setIsSubmitting(true);
    setSubmitError(null);

    try {
      if (newlySelectedCantripCount > spellDelta.newCantripsAllowed) {
        setSubmitError(
          `Standard rules allow ${spellDelta.newCantripsAllowed} new cantrip(s) at this level (selected ${newlySelectedCantripCount}).`,
        );
        setIsSubmitting(false);
        return;
      }
      if (
        spellDelta.newLeveledSpellsAllowed !== null &&
        newlySelectedLeveledCount > spellDelta.newLeveledSpellsAllowed
      ) {
        setSubmitError(
          `Standard rules allow ${spellDelta.newLeveledSpellsAllowed} new spell(s) of 1st level or higher at this level (selected ${newlySelectedLeveledCount}).`,
        );
        setIsSubmitting(false);
        return;
      }
      if (
        (replaceOldSpellId && !replaceNewSpellId) ||
        (!replaceOldSpellId && replaceNewSpellId)
      ) {
        setSubmitError(
          'To replace a known spell, choose both the spell to unlearn and its new replacement spell (or clear both).',
        );
        setIsSubmitting(false);
        return;
      }

      // Strict RAW completeness guards before applying level-up
      if (isStrictMode) {
        if (needsSubclass && !selectedSubclassId) {
          setSubmitError(
            `Please choose a ${selectedClassDef.subclassTitle || 'Subclass'} before confirming level-up.`,
          );
          setIsSubmitting(false);
          return;
        }
        if (multiclassSkillSpec) {
          const mcSel = (featureSelections[multiclassSkillSpec.id] ?? []).filter(
            (v) => v.trim().length > 0,
          );
          if (mcSel.length < multiclassSkillSpec.count) {
            setSubmitError(
              `Please choose ${multiclassSkillSpec.count} multiclass skill proficiency for ${selectedClassDef.name}.`,
            );
            setIsSubmitting(false);
            return;
          }
        }
        for (const feat of unlockedFeaturesAtLevel) {
          const spec = feat.choiceSpec;
          if (!spec || spec.kind === 'subclass') continue;
          const sel = (featureSelections[spec.id] ?? []).filter((v) => v.trim().length > 0);
          if (sel.length < spec.count) {
            setSubmitError(
              `Please complete "${feat.name}: ${spec.label}" (${sel.length}/${spec.count} selected).`,
            );
            setIsSubmitting(false);
            return;
          }
        }
        if (hasAsi) {
          if (asiMode === 'asi' && asiTotalSpent !== 2) {
            setSubmitError(
              `Please allocate all 2 Ability Score Improvement points (currently ${asiTotalSpent}/2).`,
            );
            setIsSubmitting(false);
            return;
          }
          if (asiMode === 'feat') {
            if (!selectedFeatId) {
              setSubmitError('Please select a Feat or switch to Ability Score Improvement.');
              setIsSubmitting(false);
              return;
            }
            if (requiredFeatAbilityPoints > 1 && featAbilityTotalSpent !== requiredFeatAbilityPoints) {
              setSubmitError(
                `Please allocate all ${requiredFeatAbilityPoints} ability bonus point(s) for ${selectedFeatDef?.name ?? 'this feat'}.`,
              );
              setIsSubmitting(false);
              return;
            }
            if (requiredFeatAbilityPoints === 1 && !selectedFeatAbility) {
              setSubmitError(
                `Please choose an ability score (+1) for ${selectedFeatDef?.name ?? 'this feat'}.`,
              );
              setIsSubmitting(false);
              return;
            }
          }
        }
      }

      const safeHp =
        character.rulesConfig.hpMode === 'fixed'
          ? fixedHpGain
          : Math.max(1, Math.min(hitDie, hpGainRaw));

      let asiChoice: LevelUpPlan['asiChoice'];
      if (hasAsi) {
        if (asiMode === 'asi' && asiTotalSpent > 0) {
          asiChoice = {
            mode: 'asi',
            deltas: ABILITY_KEYS.filter((k) => asiDeltas[k] > 0).map((k) => ({
              ability: k,
              amount: asiDeltas[k],
            })),
          };
        } else if (asiMode === 'feat' && selectedFeatId) {
          const deltas =
            requiredFeatAbilityPoints > 1
              ? ABILITY_KEYS.filter((k) => featAbilityDeltas[k] > 0).map((k) => ({
                  ability: k,
                  amount: featAbilityDeltas[k],
                }))
              : undefined;
          asiChoice = {
            mode: 'feat',
            featId: selectedFeatId,
            ...(deltas && deltas.length > 0
              ? { featAbilityDeltas: deltas }
              : selectedFeatAbility
                ? { featAbility: selectedFeatAbility }
                : {}),
          };
        }
      }

      const combinedNewSpells =
        replaceOldSpellId && replaceNewSpellId
          ? [...newlyPreparedSpellIds, replaceNewSpellId]
          : newlyPreparedSpellIds;

      const plan: LevelUpPlan = {
        classId: selectedClassId,
        isNewClass,
        hpGainRaw: safeHp,
        ...(needsSubclass && selectedSubclassId
          ? { subclassId: selectedSubclassId }
          : {}),
        ...(asiChoice ? { asiChoice } : {}),
        featureSelections,
        newlyPreparedSpellIds: combinedNewSpells,
        ...(replaceOldSpellId && replaceNewSpellId
          ? { replacedSpellId: replaceOldSpellId }
          : {}),
      };

      const mergedClasses = { ...ctx.classes, [selectedClassDef.id]: selectedClassDef };
      const mergedSubclasses = { ...ctx.subclasses };
      if (activeSubclassDef) {
        mergedSubclasses[activeSubclassDef.id] = activeSubclassDef;
      }

      const mergedFeats = { ...ctx.feats };
      if (selectedFeatDef) {
        mergedFeats[selectedFeatDef.id] = selectedFeatDef;
      }
      for (const feat of allFeats) {
        for (const values of Object.values(featureSelections)) {
          if (values.includes(feat.id) || values.includes(`feat:${feat.id}`)) {
            mergedFeats[feat.id] = feat;
          }
        }
      }

      const mergedSpells = { ...ctx.spells };
      const spellMap = new Map(allSpells.map((s) => [s.id, s]));
      for (const spId of combinedNewSpells) {
        const sp = spellMap.get(spId);
        if (sp) mergedSpells[sp.id] = sp;
      }

      const mergedCtx: CompendiumContext = {
        ...ctx,
        classes: mergedClasses,
        subclasses: mergedSubclasses,
        feats: mergedFeats,
        spells: mergedSpells,
      };

      const updated: CharacterRecord = applyLevelUp(character, plan, mergedCtx);
      await userDb.characters.put(updated);
      onOpenChange(false);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Failed to apply level up.';
      setSubmitError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderHeader = (title: string, description: string): React.JSX.Element => (
    <DrawerHeader>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant={character?.edition === '2024' ? 'edition2024' : 'edition2014'}>
              {character?.edition === '2024' ? '2024 Rules' : '2014 Rules'}
            </Badge>
            {sheet ? (
              <Badge variant="emerald">Lv. {sheet.totalLevel}</Badge>
            ) : null}
          </div>
          <DrawerTitle>{title}</DrawerTitle>
          <DrawerDescription>{description}</DrawerDescription>
        </div>
        <DrawerClose asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Close Level Up"
            className="shrink-0 text-muted-foreground hover:text-foreground"
          >
            <X className="h-5 w-5" />
          </Button>
        </DrawerClose>
      </div>
    </DrawerHeader>
  );

  if (!character || !sheet) {
    return (
      <Drawer open={open} onOpenChange={onOpenChange}>
        <DrawerContent className="md:max-w-md">
          {renderHeader('Level Up', 'No character selected')}
          <DrawerBody className="flex flex-col items-center justify-center text-center">
            <p className="text-sm text-muted-foreground">
              Select or create an active character first to level up.
            </p>
          </DrawerBody>
          <DrawerFooter className="pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <DrawerClose asChild>
              <Button variant="secondary" size="lg" className="w-full">
                Close
              </Button>
            </DrawerClose>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
    );
  }

  if (sheet.totalLevel >= 20) {
    return (
      <Drawer open={open} onOpenChange={onOpenChange}>
        <DrawerContent className="md:max-w-md">
          {renderHeader(
            'Maximum Level',
            `${character.name} has already reached level 20`,
          )}
          <DrawerBody className="flex flex-col items-center justify-center gap-3 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-[3px] border border-[var(--fantasy-border-outer)] bg-[var(--fantasy-accent)]/15 text-[var(--fantasy-gold)]">
              <Sparkles className="h-7 w-7" />
            </div>
            <p className="max-w-sm text-sm text-muted-foreground">
              This character has reached the maximum level of 20 under 5e rules.
              Additional Epic Boons or custom features can be added via Quick Edit.
            </p>
          </DrawerBody>
          <DrawerFooter className="pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <DrawerClose asChild>
              <Button variant="secondary" size="lg" className="w-full">
                Got It
              </Button>
            </DrawerClose>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="h-[90dvh] md:h-[84dvh] md:max-h-[84dvh]">
        {renderHeader(
          `Level Up: ${character.name}`,
          `Level ${sheet.totalLevel} → ${sheet.totalLevel + 1}`,
        )}

        <DrawerBody className="space-y-5 pb-6">
          {/* 1. Class Selection (Existing or Multiclass) */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-fantasy text-xs font-bold uppercase tracking-wider text-[var(--fantasy-gold)]">
                1. Class Selection
              </h3>
              {selectedClassDef ? (
                <Badge variant="class">
                  {selectedClassDef.name} {isNewClass ? '1' : `${newLevel - 1} → ${newLevel}`}
                </Badge>
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {character.choices.classes.map((clsChoice) => {
                const clsDef =
                  allClasses.find((c) => c.id === clsChoice.classId) ??
                  ctx.classes[clsChoice.classId];
                const active = !isNewClass && selectedClassId === clsChoice.classId;
                return (
                  <button
                    key={clsChoice.classId}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      resetFormForClass(clsChoice.classId, false, clsDef?.hitDie)
                    }
                    className={cn(
                      'fantasy-card flex min-h-[48px] items-center justify-between gap-2 rounded-[3px] px-3.5 py-2.5 text-left transition-colors touch-manipulation',
                      active
                        ? 'border-[var(--fantasy-accent)] text-[var(--fantasy-gold)] shadow-sm'
                        : 'text-foreground hover:border-foreground/30',
                    )}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">
                        {clsDef?.name ?? clsChoice.classId} {clsChoice.level} →{' '}
                        {clsChoice.level + 1}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Hit Die d{clsDef?.hitDie ?? 8}
                      </div>
                    </div>
                    {active ? (
                      <Check className="h-4 w-4 shrink-0 text-[var(--fantasy-gold)]" />
                    ) : null}
                  </button>
                );
              })}
            </div>

            {remainingMulticlasses.length > 0 ? (
              <div className="space-y-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowMulticlassList((prev) => !prev)}
                  className="w-full justify-between"
                >
                  <span>Multiclass into New Class</span>
                  {showMulticlassList ? (
                    <ChevronUp className="h-4 w-4 text-muted-foreground" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-muted-foreground" />
                  )}
                </Button>

                {showMulticlassList ? (
                  <div className="fantasy-card grid grid-cols-1 gap-2 rounded-[3px] p-2.5 sm:grid-cols-2">
                    {remainingMulticlasses.map((cls) => {
                      const active = isNewClass && selectedClassId === cls.id;
                      const mcCheck = character
                        ? checkMulticlassEligibility(character, cls, currentAbilityScores, ctx)
                        : { eligible: true, unmetRequirements: [] };
                      const blocked = isStrictMode && !mcCheck.eligible;
                      return (
                        <button
                          key={cls.id}
                          type="button"
                          aria-pressed={active}
                          disabled={blocked}
                          onClick={() => {
                            if (blocked) return;
                            resetFormForClass(cls.id, true, cls.hitDie);
                          }}
                          className={cn(
                            'flex min-h-[44px] items-center justify-between gap-2 rounded-[3px] border px-3 py-2 text-left transition-colors touch-manipulation disabled:cursor-not-allowed disabled:opacity-45',
                            active
                              ? 'border-[var(--fantasy-accent)] bg-[var(--fantasy-accent)]/20 text-[var(--fantasy-gold)]'
                              : 'border-[var(--fantasy-border-outer)]/70 bg-background/60 text-foreground hover:bg-accent/50',
                          )}
                        >
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold">
                              {cls.name} (Lv. 1)
                            </div>
                            <div className="text-xs text-muted-foreground">
                              d{cls.hitDie} • {cls.source}
                            </div>
                            {!mcCheck.eligible ? (
                              <div className="text-[11px] text-amber-300">
                                {mcCheck.unmetRequirements[0]}
                              </div>
                            ) : null}
                          </div>
                          {active ? (
                            <Check className="h-4 w-4 shrink-0 text-[var(--fantasy-gold)]" />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ) : null}
          </section>

          {/* 2. HP Gain */}
          <section className="fantasy-card space-y-2.5 rounded-[3px] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-fantasy text-xs font-bold uppercase tracking-wider text-[var(--fantasy-gold)]">
                2. HP Gain (d{hitDie})
              </h3>
              <Badge variant="emerald">
                Total: +{previewTotalHpGain} HP
              </Badge>
            </div>

            {character.rulesConfig.hpMode === 'fixed' ? (
              <div className="rounded-[3px] border border-[var(--fantasy-border-outer)]/70 bg-background/60 px-3 py-2 text-xs text-muted-foreground">
                Fixed HP mode: <strong className="text-foreground">{fixedHpGain}</strong> +{' '}
                {formatSigned(previewConMod)} CON
                {retroactiveConHp !== 0 ? ` + ${retroactiveConHp} retroactive CON` : ''}
                {bonusHpPerLevel > 0 ? ` + ${bonusHpPerLevel} trait` : ''} ={' '}
                <strong className="text-emerald-300">+{previewTotalHpGain} HP</strong>. (Switch to Rolled HP in Quick Edit to roll hit dice.)
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant={hpGainRaw === fixedHpGain ? 'default' : 'outline'}
                    onClick={() => {
                      setHpGainRaw(fixedHpGain);
                      setHpInputText(String(fixedHpGain));
                    }}
                    className="w-full"
                  >
                    Fixed: {fixedHpGain}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleRollHp}
                    className="w-full"
                  >
                    <Dices className="h-4 w-4 text-[var(--fantasy-gold)]" />
                    <span>Roll 1d{hitDie}</span>
                  </Button>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-[3px] border border-[var(--fantasy-border-outer)]/70 bg-background/60 p-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="icon"
                    aria-label="Decrease Hit Die roll"
                    disabled={hpGainRaw <= 1}
                    onClick={() => handleStepHp(-1)}
                  >
                    <Minus className="h-4 w-4" />
                  </Button>

                  <div className="flex flex-1 items-center justify-center gap-2">
                    <Input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={hitDie}
                      value={hpInputText}
                      onChange={(e) => handleHpInputChange(e.target.value)}
                      onBlur={handleHpInputBlur}
                      aria-label="Hit Die roll value"
                      className="max-w-[96px] text-center font-mono text-base font-bold tabular-nums"
                    />
                    <span className="text-xs font-medium text-muted-foreground">
                      + {formatSigned(previewConMod)} CON
                      {retroactiveConHp !== 0 ? ` + ${retroactiveConHp} retro` : ''}
                      {bonusHpPerLevel > 0 ? ` + ${bonusHpPerLevel} trait` : ''} ={' '}
                      <strong className="text-emerald-300">+{previewTotalHpGain}</strong>
                    </span>
                  </div>

                  <Button
                    type="button"
                    variant="secondary"
                    size="icon"
                    aria-label="Increase Hit Die roll"
                    disabled={hpGainRaw >= hitDie}
                    onClick={() => handleStepHp(1)}
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
              </>
            )}
          </section>

          {/* Dynamic section numbering helper */}
          {(() => {
            return null;
          })()}

          {/* Subclass Selection */}
          {needsSubclass ? (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-fantasy text-xs font-bold uppercase tracking-wider text-[var(--fantasy-gold)]">
                  3. {selectedClassDef?.subclassTitle || 'Choose Subclass'}
                </h3>
                <Badge variant={selectedSubclassId ? 'subclass' : 'edition2024'}>
                  {selectedSubclassId ? 'Selected' : 'Selection Required'}
                </Badge>
              </div>

              {matchingSubclasses.length === 0 ? (
                <div className="fantasy-card rounded-[3px] p-3 text-xs text-muted-foreground">
                  No subclasses found for {selectedClassDef?.name ?? selectedClassId} in the local compendium.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {matchingSubclasses.map((sub) => {
                    const active = selectedSubclassId === sub.id;
                    const unlockedSubFeatures = collectUnlockedSubclassFeatures(
                      sub,
                      newLevel,
                    );

                    return (
                      <div
                        key={sub.id}
                        className={cn(
                          'fantasy-card rounded-[3px] p-3 transition-colors',
                          active && 'border-[var(--fantasy-accent)]',
                        )}
                      >
                        <button
                          type="button"
                          aria-pressed={active}
                          onClick={() => setSelectedSubclassId(sub.id)}
                          className="flex min-h-[44px] w-full items-center justify-between gap-2 text-left touch-manipulation"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-bold text-foreground">
                                {sub.name}
                              </span>
                              <Badge variant="outline">{sub.source}</Badge>
                            </div>
                          </div>
                          <span
                            className={cn(
                              'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border',
                              active
                                ? 'border-[var(--fantasy-accent)] bg-[var(--fantasy-accent)]/25 text-[var(--fantasy-gold)]'
                                : 'border-[var(--fantasy-border-outer)]/70 bg-background text-muted-foreground',
                            )}
                          >
                            {active ? <Check className="h-4 w-4" /> : null}
                          </span>
                        </button>

                        <div className="mt-2 space-y-2 border-t border-[var(--fantasy-border-outer)]/50 pt-2">
                          {sub.entries.length > 0 ? (
                            <EntryRenderer
                              entries={sub.entries}
                              onOpenReference={(ref) => {
                                void openEntityByReference(ref, character.edition);
                              }}
                              rollContextLabel={sub.name}
                              className="text-xs text-foreground/85"
                            />
                          ) : null}

                          {unlockedSubFeatures.length > 0 ? (
                            <div className="space-y-2">
                              {unlockedSubFeatures.map((feat) => (
                                <div
                                  key={feat.id}
                                  className="rounded-[2px] border border-[var(--fantasy-border-outer)]/50 bg-background/60 p-2.5"
                                >
                                  <div className="mb-1 flex items-center justify-between gap-2">
                                    <span className="text-xs font-semibold text-[var(--fantasy-gold)]">
                                      {feat.name}
                                    </span>
                                    <Badge variant="outline">Lv. {feat.level}</Badge>
                                  </div>
                                  <EntryRenderer
                                    entries={feat.entries}
                                    onOpenReference={(ref) => {
                                      void openEntityByReference(ref, character.edition);
                                    }}
                                    rollContextLabel={feat.name}
                                    className="text-xs"
                                  />
                                </div>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          ) : null}

          {/* New Features at newLevel */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-fantasy text-xs font-bold uppercase tracking-wider text-[var(--fantasy-gold)]">
                {needsSubclass ? '4' : '3'}. New Features at Level {newLevel}
              </h3>
              <Badge variant="secondary">{unlockedFeaturesAtLevel.length}</Badge>
            </div>

            {multiclassSkillSpec ? (
              <div className="fantasy-card rounded-[3px] p-3">
                <FeatureChoiceControl
                  spec={multiclassSkillSpec}
                  selectedValues={featureSelections[multiclassSkillSpec.id] ?? []}
                  onChange={(nextValues) =>
                    setFeatureSelections((prev) => ({
                      ...prev,
                      [multiclassSkillSpec.id]: nextValues,
                    }))
                  }
                  proficientSkills={proficientSkills}
                  expertiseSkills={expertiseSkills}
                  feats={allFeats}
                  spells={allSpells}
                />
              </div>
            ) : null}

            {unlockedFeaturesAtLevel.length === 0 ? (
              <div className="fantasy-card rounded-[3px] p-3 text-xs text-muted-foreground">
                No new text features at level {newLevel} for this class (besides spellcasting or ASI progression).
              </div>
            ) : (
              <div className="space-y-2.5">
                {unlockedFeaturesAtLevel.map((feature) => {
                  const spec = feature.choiceSpec;
                  const showSpec = spec && spec.kind !== 'subclass';

                  return (
                    <div
                      key={feature.id}
                      className="fantasy-card rounded-[3px] p-3"
                    >
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <span className="font-fantasy text-sm font-bold text-[var(--fantasy-gold)]">
                          {feature.name}
                        </span>
                        <Badge variant="outline">Lv. {feature.level}</Badge>
                      </div>

                      <EntryRenderer
                        entries={feature.entries}
                        onOpenReference={(ref) => {
                          void openEntityByReference(ref, character.edition);
                        }}
                        rollContextLabel={feature.name}
                        className="text-xs sm:text-sm"
                      />

                      {showSpec ? (
                        <FeatureChoiceControl
                          spec={spec}
                          selectedValues={featureSelections[spec.id] ?? []}
                          onChange={(nextValues) =>
                            setFeatureSelections((prev) => ({
                              ...prev,
                              [spec.id]: nextValues,
                            }))
                          }
                          proficientSkills={proficientSkills}
                          expertiseSkills={expertiseSkills}
                          feats={allFeats}
                          spells={allSpells}
                        />
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* 5. ASI / Feat */}
          {hasAsi ? (
            <section className="fantasy-card space-y-3 rounded-[3px] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-fantasy text-xs font-bold uppercase tracking-wider text-[var(--fantasy-gold)]">
                  {needsSubclass ? '5' : '4'}.{' '}
                  {character.edition === '2024' && nextTotalLevel >= 19
                    ? 'Epic Boon / Ability Score Improvement'
                    : 'Ability Score Improvement / Feat'}
                </h3>
                {asiMode === 'asi' ? (
                  <Badge variant={asiTotalSpent === 2 ? 'emerald' : 'edition2024'}>
                    Allocated: {asiTotalSpent} / 2
                  </Badge>
                ) : (
                  <Badge variant={selectedFeatId ? 'feat' : 'edition2024'}>
                    {selectedFeatDef ? selectedFeatDef.name : 'No feat selected'}
                  </Badge>
                )}
              </div>

              <div
                role="group"
                aria-label="ASI or Feat mode"
                className="grid grid-cols-2 gap-1.5 rounded-[3px] border border-[var(--fantasy-border-outer)]/80 bg-background/80 p-1"
              >
                <button
                  type="button"
                  aria-pressed={asiMode === 'asi'}
                  onClick={() => setAsiMode('asi')}
                  className={cn(
                    'font-fantasy min-h-[44px] rounded-[2px] border px-3 py-1.5 text-xs font-semibold uppercase tracking-wider transition-colors touch-manipulation',
                    asiMode === 'asi'
                      ? 'border-[var(--fantasy-accent)] bg-[var(--fantasy-btn-mid)] text-[var(--fantasy-btn-text)]'
                      : 'border-transparent text-muted-foreground hover:bg-accent/50 hover:text-foreground',
                  )}
                >
                  Ability Score (+2 / +1+1)
                </button>
                <button
                  type="button"
                  aria-pressed={asiMode === 'feat'}
                  onClick={() => setAsiMode('feat')}
                  className={cn(
                    'font-fantasy min-h-[44px] rounded-[2px] border px-3 py-1.5 text-xs font-semibold uppercase tracking-wider transition-colors touch-manipulation',
                    asiMode === 'feat'
                      ? 'border-[var(--fantasy-accent)] bg-[var(--fantasy-btn-mid)] text-[var(--fantasy-btn-text)]'
                      : 'border-transparent text-muted-foreground hover:bg-accent/50 hover:text-foreground',
                  )}
                >
                  Feat
                </button>
              </div>

              {asiMode === 'asi' ? (
                <div className="space-y-2">
                  {ABILITY_KEYS.map((ability) => {
                    const currentScore = sheet.abilities[ability].score;
                    const delta = asiDeltas[ability];
                    const nextScore = currentScore + delta;
                    const canDecrement = delta > 0;
                    const canIncrement =
                      delta < 2 && asiTotalSpent < 2 && nextScore + 1 <= 20;

                    return (
                      <div
                        key={ability}
                        className="flex items-center justify-between gap-2 rounded-[2px] border border-[var(--fantasy-border-outer)]/70 bg-background/60 px-3 py-1.5"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-foreground">
                            {ABILITY_LABELS[ability]}
                          </div>
                          <div className="text-xs text-muted-foreground tabular-nums">
                            {currentScore} →{' '}
                            <span
                              className={cn(
                                'font-bold',
                                delta > 0 ? 'text-emerald-300' : 'text-foreground',
                              )}
                            >
                              {nextScore}
                            </span>{' '}
                            ({formatSigned(Math.floor((nextScore - 10) / 2))})
                            {currentScore >= 20 ? ' • max 20' : ''}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={!canDecrement}
                            onClick={() => adjustAsiDelta(ability, -1)}
                            aria-label={`Decrease ${ABILITY_LABELS[ability]}`}
                            className="fantasy-btn-iron inline-flex h-11 min-h-[44px] w-11 min-w-[44px] items-center justify-center rounded-[2px] transition-all disabled:pointer-events-none disabled:opacity-40"
                          >
                            <Minus className="h-4 w-4" />
                          </button>

                          <span
                            className={cn(
                              'inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[2px] px-2 text-sm font-bold tabular-nums',
                              delta > 0
                                ? 'bg-[var(--fantasy-accent)]/20 text-[var(--fantasy-gold)]'
                                : 'bg-background/70 text-muted-foreground',
                            )}
                          >
                            +{delta}
                          </span>

                          <button
                            type="button"
                            disabled={!canIncrement}
                            onClick={() => adjustAsiDelta(ability, 1)}
                            aria-label={`Increase ${ABILITY_LABELS[ability]}`}
                            className="fantasy-btn-iron inline-flex h-11 min-h-[44px] w-11 min-w-[44px] items-center justify-center rounded-[2px] transition-all disabled:pointer-events-none disabled:opacity-40"
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="relative">
                    <Search
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                    />
                    <Input
                      type="search"
                      value={featSearch}
                      onChange={(e) => setFeatSearch(e.target.value)}
                      placeholder="Search feats..."
                      aria-label="Search feats"
                      className="pl-9 pr-11 text-base"
                    />
                    {featSearch.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => setFeatSearch('')}
                        aria-label="Clear feat search"
                        className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center text-muted-foreground hover:text-foreground"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>

                  <div className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
                    {filteredFeats.length === 0 ? (
                      <p className="py-3 text-center text-xs text-muted-foreground">
                        No matching feats found.
                      </p>
                    ) : (
                      filteredFeats.map((feat) => {
                        const active = selectedFeatId === feat.id;
                        const alreadyTaken =
                          !feat.repeatable && activeNonRepeatableFeatIds.has(feat.id);
                        const elig = getFeatEligibility(feat);
                        const blocked = isStrictMode && !elig.eligible;

                        return (
                          <button
                            key={feat.id}
                            type="button"
                            aria-pressed={active}
                            disabled={blocked}
                            onClick={() => handleSelectFeat(feat)}
                            className={cn(
                              'flex min-h-[44px] w-full items-start justify-between gap-2 rounded-[3px] border px-3 py-2 text-left transition-colors touch-manipulation disabled:cursor-not-allowed disabled:opacity-45',
                              active
                                ? 'border-orange-400 bg-orange-500/15 text-orange-100'
                                : 'border-[var(--fantasy-border-outer)]/70 bg-background/60 text-foreground hover:bg-accent/50',
                            )}
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-sm font-semibold">{feat.name}</span>
                                <Badge variant="feat">
                                  {FEAT_CATEGORY_LABELS[feat.category]}
                                </Badge>
                                {alreadyTaken ? (
                                  <Badge variant="outline">Already taken</Badge>
                                ) : null}
                              </div>
                              {feat.prerequisite ? (
                                <div className="text-[11px] text-muted-foreground">
                                  Prereq: {feat.prerequisite}
                                </div>
                              ) : null}
                              {!elig.eligible ? (
                                <div className="text-[11px] text-amber-300">
                                  {elig.reasons[0]}
                                </div>
                              ) : null}
                            </div>
                            {active ? (
                              <Check className="mt-1 h-4 w-4 shrink-0 text-orange-300" />
                            ) : null}
                          </button>
                        );
                      })
                    )}
                  </div>

                  {selectedFeatDef ? (
                    <div className="space-y-2.5 rounded-[3px] border border-orange-500/35 bg-background/70 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-orange-200">
                          {selectedFeatDef.name}
                        </span>
                        <Badge variant="outline">{selectedFeatDef.source}</Badge>
                      </div>

                      <EntryRenderer
                        entries={selectedFeatDef.entries}
                        onOpenReference={(ref) => {
                          void openEntityByReference(ref, character.edition);
                        }}
                        rollContextLabel={selectedFeatDef.name}
                        className="text-xs"
                      />

                      {selectedFeatAbilityOptions.length > 0 ? (
                        <div className="space-y-1.5 border-t border-[var(--fantasy-border-outer)]/50 pt-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-foreground">
                              Feat Ability Bonus (
                              {requiredFeatAbilityPoints > 1
                                ? `+${requiredFeatAbilityPoints} or +1/+1`
                                : '+1'}
                              )
                            </span>
                            {requiredFeatAbilityPoints > 1 ? (
                              <Badge
                                variant={
                                  featAbilityTotalSpent === requiredFeatAbilityPoints
                                    ? 'emerald'
                                    : 'edition2024'
                                }
                              >
                                {featAbilityTotalSpent} / {requiredFeatAbilityPoints}
                              </Badge>
                            ) : (
                              <Badge
                                variant={selectedFeatAbility ? 'emerald' : 'edition2024'}
                              >
                                {selectedFeatAbility
                                  ? ABILITY_LABELS[selectedFeatAbility]
                                  : 'Select'}
                              </Badge>
                            )}
                          </div>
                          {requiredFeatAbilityPoints > 1 ? (
                            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                              {selectedFeatAbilityOptions.map((ability) => {
                                const cur = sheet.abilities[ability].score;
                                const deltaVal = featAbilityDeltas[ability];
                                const featCap =
                                  selectedFeatDef.category === 'epicBoon' ? 30 : 20;
                                return (
                                  <div
                                    key={ability}
                                    className="flex items-center justify-between gap-2 rounded-[2px] border border-[var(--fantasy-border-outer)]/70 bg-background/60 px-2.5 py-1.5 text-xs"
                                  >
                                    <div>
                                      <span className="font-semibold">
                                        {ABILITY_LABELS[ability]}
                                      </span>{' '}
                                      <span className="text-[11px] text-muted-foreground tabular-nums">
                                        ({cur} → {Math.min(featCap, cur + deltaVal)})
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-1">
                                      <button
                                        type="button"
                                        disabled={deltaVal <= 0}
                                        onClick={() => adjustFeatAbilityDelta(ability, -1)}
                                        aria-label={`Decrease ${ABILITY_LABELS[ability]} feat bonus`}
                                        className="fantasy-btn-iron inline-flex h-8 w-8 items-center justify-center rounded-[2px] disabled:opacity-40"
                                      >
                                        <Minus className="h-3.5 w-3.5" />
                                      </button>
                                      <span className="w-6 text-center font-mono font-bold">
                                        +{deltaVal}
                                      </span>
                                      <button
                                        type="button"
                                        disabled={
                                          featAbilityTotalSpent >= requiredFeatAbilityPoints ||
                                          cur + deltaVal >= featCap
                                        }
                                        onClick={() => adjustFeatAbilityDelta(ability, 1)}
                                        aria-label={`Increase ${ABILITY_LABELS[ability]} feat bonus`}
                                        className="fantasy-btn-iron inline-flex h-8 w-8 items-center justify-center rounded-[2px] disabled:opacity-40"
                                      >
                                        <Plus className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <div className="flex flex-wrap gap-1.5">
                              {selectedFeatAbilityOptions.map((ability) => {
                                const active = selectedFeatAbility === ability;
                                const cur = sheet.abilities[ability].score;
                                const featCap =
                                  selectedFeatDef.category === 'epicBoon' ? 30 : 20;
                                return (
                                  <button
                                    key={ability}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() => setSelectedFeatAbility(ability)}
                                    className="fantasy-chip inline-flex min-h-[44px] items-center gap-1.5 px-3 py-1.5 text-xs touch-manipulation"
                                  >
                                    <span>{ABILITY_LABELS[ability]}</span>
                                    <span className="text-[11px] text-muted-foreground tabular-nums">
                                      ({cur} → {Math.min(featCap, cur + 1)})
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              )}
            </section>
          ) : null}

          {/* 6. New Spells (Casters) */}
          {isSpellcaster ? (
            <section className="fantasy-card space-y-3 rounded-[3px] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-fantasy flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--fantasy-gold)]">
                  <Wand2 className="h-3.5 w-3.5 text-violet-400" />
                  <span>
                    {(needsSubclass ? 4 : 3) + (hasAsi ? 2 : 1)}. New Spells
                  </span>
                </h3>
                <div className="flex flex-wrap items-center gap-1.5">
                  {spellLevelBounds.currentMax > spellLevelBounds.prevMax ? (
                    <Badge variant="spell">
                      Level {spellLevelBounds.currentMax} Spells Unlocked!
                    </Badge>
                  ) : null}
                  <Badge
                    variant={
                      newlySelectedCantripCount === spellDelta.newCantripsAllowed
                        ? 'outline'
                        : 'edition2024'
                    }
                  >
                    Cantrips: {newlySelectedCantripCount} / {spellDelta.newCantripsAllowed}
                  </Badge>
                  {spellDelta.newLeveledSpellsAllowed !== null ? (
                    <Badge
                      variant={
                        newlySelectedLeveledCount === spellDelta.newLeveledSpellsAllowed
                          ? 'emerald'
                          : 'edition2024'
                      }
                    >
                      Spells (1st+): {newlySelectedLeveledCount} / {spellDelta.newLeveledSpellsAllowed}
                    </Badge>
                  ) : (
                    <Badge variant="emerald">
                      Prepared: +{newlySelectedLeveledCount}
                    </Badge>
                  )}
                </div>
              </div>

              {spellLevelBounds.currentMax === 0 && availableClassSpells.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Spells for this class become available at higher levels.
                </p>
              ) : (
                <>
                  {/* Optional Known-Spell Replacement (Bard / Sorcerer / Warlock / Ranger / 3rd-Caster) */}
                  {spellDelta.canReplaceKnownSpell && replaceableKnownSpells.length > 0 ? (
                    <div className="space-y-2 rounded-[3px] border border-[var(--fantasy-border-outer)] bg-black/30 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-fantasy text-xs font-bold uppercase tracking-wider text-[var(--fantasy-gold)]">
                          Replace Known Spell (Optional)
                        </span>
                        {replaceOldSpellId || replaceNewSpellId ? (
                          <button
                            type="button"
                            onClick={() => {
                              setReplaceOldSpellId('');
                              setReplaceNewSpellId('');
                            }}
                            className="text-xs font-semibold text-muted-foreground underline hover:text-foreground"
                          >
                            Clear
                          </button>
                        ) : null}
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        On level up, you may replace one spell you already know with another eligible class spell (up to Lv. {spellLevelBounds.currentMax}).
                      </p>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div className="space-y-1">
                          <label
                            htmlFor="levelup-replace-old"
                            className="block text-[11px] font-semibold text-muted-foreground"
                          >
                            Known spell to unlearn
                          </label>
                          <select
                            id="levelup-replace-old"
                            aria-label="Known spell to unlearn"
                            value={replaceOldSpellId}
                            onChange={(e) => {
                              const nextOld = e.target.value;
                              setReplaceOldSpellId(nextOld);
                              if (!nextOld) setReplaceNewSpellId('');
                            }}
                            className="min-h-[44px] w-full rounded-[2px] border border-[var(--fantasy-border-outer)] bg-[var(--fantasy-surface)] px-2.5 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)]"
                          >
                            <option value="">— Keep all known spells —</option>
                            {replaceableKnownSpells.map((sp) => (
                              <option key={sp.id} value={sp.id}>
                                {sp.name} (Lv. {sp.level})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label
                            htmlFor="levelup-replace-new"
                            className="block text-[11px] font-semibold text-muted-foreground"
                          >
                            Replacement spell
                          </label>
                          <select
                            id="levelup-replace-new"
                            aria-label="Replacement spell"
                            disabled={!replaceOldSpellId}
                            value={replaceNewSpellId}
                            onChange={(e) => setReplaceNewSpellId(e.target.value)}
                            className="min-h-[44px] w-full rounded-[2px] border border-[var(--fantasy-border-outer)] bg-[var(--fantasy-surface)] px-2.5 text-base text-foreground disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)]"
                          >
                            <option value="">— Select replacement —</option>
                            {availableClassSpells
                              .filter(
                                (sp) =>
                                  sp.level > 0 &&
                                  !alreadyPreparedSet.has(sp.id) &&
                                  !newlyPreparedSet.has(sp.id) &&
                                  !alreadyKnownCanonicalNames.has(
                                    canonicalSpellKey(sp.name),
                                  ),
                              )
                              .map((sp) => (
                                <option key={sp.id} value={sp.id}>
                                  {sp.name} (Lv. {sp.level} · {sp.source})
                                </option>
                              ))}
                          </select>
                        </div>
                      </div>
                      {replaceOldSpellId && replaceNewSpellId ? (
                        <div className="rounded-[2px] border border-emerald-500/40 bg-emerald-950/30 px-2.5 py-1.5 text-xs text-emerald-200">
                          Replacing{' '}
                          <strong>{spellByIdMap.get(replaceOldSpellId)?.name}</strong> →{' '}
                          <strong>{spellByIdMap.get(replaceNewSpellId)?.name}</strong>
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  <div className="relative">
                    <Search
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                    />
                    <Input
                      type="search"
                      value={spellSearch}
                      onChange={(e) => setSpellSearch(e.target.value)}
                      placeholder="Search spells..."
                      aria-label="Search new spells"
                      className="pl-9 pr-11 text-base"
                    />
                    {spellSearch.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => setSpellSearch('')}
                        aria-label="Clear spell search"
                        className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center text-muted-foreground hover:text-foreground"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>

                  <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
                    <button
                      type="button"
                      aria-pressed={spellLevelFilter === 'all'}
                      onClick={() => setSpellLevelFilter('all')}
                      className={cn(
                        'min-h-[40px] shrink-0 rounded-[2px] border px-3 py-1 text-xs font-semibold transition-colors touch-manipulation',
                        spellLevelFilter === 'all'
                          ? 'border-violet-400 bg-violet-500/20 text-violet-200'
                          : 'border-[var(--fantasy-border-outer)]/80 bg-[var(--fantasy-surface)] text-foreground/85',
                      )}
                    >
                      All (up to Lv. {spellLevelBounds.currentMax})
                    </button>
                    {availableSpellLevelTabs.map((lvl) => {
                      const active = spellLevelFilter === lvl;
                      const isNewlyUnlocked = lvl > spellLevelBounds.prevMax;
                      return (
                        <button
                          key={lvl}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setSpellLevelFilter(lvl)}
                          className={cn(
                            'min-h-[40px] shrink-0 rounded-[2px] border px-3 py-1 text-xs font-semibold transition-colors touch-manipulation',
                            active
                              ? 'border-violet-400 bg-violet-500/20 text-violet-200'
                              : isNewlyUnlocked
                                ? 'border-amber-500/45 bg-amber-500/10 text-amber-200'
                                : 'border-[var(--fantasy-border-outer)]/80 bg-[var(--fantasy-surface)] text-foreground/85',
                          )}
                        >
                          {lvl === 0 ? 'Cantrip' : `Lv. ${lvl}`}
                          {isNewlyUnlocked ? ' ★' : ''}
                        </button>
                      );
                    })}
                  </div>

                  <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
                    {filteredClassSpells.length === 0 ? (
                      <p className="py-3 text-center text-xs text-muted-foreground">
                        No matching spells found.
                      </p>
                    ) : (
                      filteredClassSpells.map((spell) => {
                        const isBeingUnlearned = spell.id === replaceOldSpellId;
                        const isReplacementPick = spell.id === replaceNewSpellId;
                        const isExisting =
                          (alreadyPreparedSet.has(spell.id) && !isBeingUnlearned) ||
                          alreadyKnownCanonicalNames.has(canonicalSpellKey(spell.name));
                        const isSelectedNew = newlyPreparedSet.has(spell.id);
                        const isChecked =
                          isExisting || isSelectedNew || isReplacementPick;
                        const isNewLvl = spell.level > spellLevelBounds.prevMax;

                        const quotaFullForRow =
                          !isSelectedNew &&
                          (spell.level === 0
                            ? newlySelectedCantripCount >= spellDelta.newCantripsAllowed
                            : spellDelta.newLeveledSpellsAllowed !== null &&
                              newlySelectedLeveledCount >= spellDelta.newLeveledSpellsAllowed);

                        const rowDisabled =
                          isExisting ||
                          isBeingUnlearned ||
                          isReplacementPick ||
                          quotaFullForRow;

                        return (
                          <button
                            key={spell.id}
                            type="button"
                            disabled={rowDisabled}
                            aria-pressed={isChecked}
                            onClick={() => toggleNewSpell(spell.id)}
                            className={cn(
                              'flex min-h-[44px] w-full items-center justify-between gap-2 rounded-[3px] border px-3 py-2 text-left transition-colors touch-manipulation',
                              isBeingUnlearned
                                ? 'border-amber-500/45 bg-amber-950/25 text-amber-200/80 opacity-75'
                                : isExisting || quotaFullForRow
                                  ? 'border-border/50 bg-background/40 text-muted-foreground opacity-60'
                                  : isChecked
                                    ? 'border-violet-400 bg-violet-500/20 text-violet-100'
                                    : 'border-[var(--fantasy-border-outer)]/70 bg-background/60 text-foreground hover:bg-accent/50',
                            )}
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="truncate text-sm font-semibold">
                                  {spell.name}
                                </span>
                                <Badge variant={isNewLvl ? 'edition2024' : 'spell'}>
                                  {spell.level === 0 ? 'Cantrip' : `Lv. ${spell.level}`}
                                </Badge>
                                <Badge variant="outline">{spell.source}</Badge>
                                {isBeingUnlearned ? (
                                  <Badge variant="edition2024">Unlearning</Badge>
                                ) : isReplacementPick ? (
                                  <Badge variant="emerald">Replacement</Badge>
                                ) : isExisting ? (
                                  <Badge variant="outline">Already known</Badge>
                                ) : quotaFullForRow ? (
                                  <Badge variant="outline">
                                    {spell.level === 0 && spellDelta.newCantripsAllowed === 0
                                      ? 'No new cantrip'
                                      : 'Limit reached'}
                                  </Badge>
                                ) : null}
                              </div>
                              <div className="truncate text-[11px] text-muted-foreground">
                                {spell.castingTime} • {spell.range}
                              </div>
                            </div>

                            <span
                              className={cn(
                                'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[2px] border',
                                isChecked && !isBeingUnlearned
                                  ? 'border-violet-400 bg-violet-500/30 text-violet-100'
                                  : 'border-[var(--fantasy-border-outer)]/70 bg-background text-transparent',
                              )}
                            >
                              <Check className="h-3.5 w-3.5" />
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </>
              )}
            </section>
          ) : null}

          {submitError ? (
            <div
              role="alert"
              className="rounded-[3px] border border-red-500/40 bg-red-950/40 px-3.5 py-2.5 text-xs text-red-200"
            >
              {submitError}
            </div>
          ) : null}
        </DrawerBody>

        <DrawerFooter className="pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <Button
            type="button"
            size="lg"
            disabled={!selectedClassId || !selectedClassDef || isSubmitting}
            onClick={() => void handleConfirmLevelUp()}
            className="w-full gap-2 font-bold"
          >
            {isNewClass ? (
              <Swords className="h-5 w-5" />
            ) : (
              <ArrowUpCircle className="h-5 w-5" />
            )}
            <span>Level Up to Lv. {sheet.totalLevel + 1}</span>
          </Button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
