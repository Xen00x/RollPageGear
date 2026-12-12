import * as React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Minus,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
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
  type CompendiumBackground,
  type CompendiumClass,
  type CompendiumFeat,
  type CompendiumSpecies,
  type CompendiumSubclass,
  type CustomFeature,
  type RulesMode,
  type SkillKey,
  type StatModifier,
} from '@/db/schemas';
import { userDb } from '@/db/userDb';
import {
  checkFeatEligibility,
  checkMulticlassEligibility,
  getRulesMode,
  type FeatSlotKind,
} from '@/engine/characterValidator';
import type { PendingChoice } from '@/engine/choiceResolver';
import { ABILITY_LABELS, SKILL_LABELS } from '@/engine/constants';
import { computeCharacterSheet, type ComputedCharacterSheet } from '@/engine/modifierPipeline';
import { validateAbilityBonusAllocation } from '@/features/builder/builderEngine';
import { AbilityAllocationControl } from '@/features/builder/AbilityAllocationControl';
import type { ActiveCharacterApi } from '@/features/sheet/useActiveCharacter';
import { cn } from '@/lib/utils';

export interface QuickEditSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  api: ActiveCharacterApi;
}

type QuickEditTab = 'basic' | 'choices' | 'overrides' | 'homebrew';

type OverrideKey =
  | 'ac'
  | 'maxHp'
  | 'initiative'
  | 'speed'
  | 'spellSaveDc'
  | 'spellAttackBonus'
  | `ability.${AbilityKey}`;

interface OverrideRowDef {
  key: OverrideKey;
  label: string;
  getAutoValue: (autoSheet: ComputedCharacterSheet) => number | null;
}

const OVERRIDE_ROWS: readonly OverrideRowDef[] = [
  {
    key: 'ac',
    label: 'AC (Armor Class)',
    getAutoValue: (s) => s.armorClass.value,
  },
  {
    key: 'maxHp',
    label: 'Max HP',
    getAutoValue: (s) => s.maxHp.value,
  },
  {
    key: 'initiative',
    label: 'Initiative',
    getAutoValue: (s) => s.initiative.bonus,
  },
  {
    key: 'speed',
    label: 'Speed (ft.)',
    getAutoValue: (s) => s.speed.walk,
  },
  {
    key: 'spellSaveDc',
    label: 'Spell Save DC',
    getAutoValue: (s) => s.spellcasting.primarySaveDc,
  },
  {
    key: 'spellAttackBonus',
    label: 'Spell Attack Bonus',
    getAutoValue: (s) => s.spellcasting.primaryAttackBonus,
  },
  ...ABILITY_KEYS.map(
    (ab): OverrideRowDef => ({
      key: `ability.${ab}`,
      label: `${ABILITY_LABELS[ab]} (Total)`,
      getAutoValue: (s) => s.abilities[ab].score,
    }),
  ),
];

type HomebrewTarget =
  | 'ac'
  | 'maxHp'
  | 'initiative'
  | 'speed'
  | 'save.all'
  | `ability.${AbilityKey}`;

const HOMEBREW_TARGET_OPTIONS: readonly { value: HomebrewTarget; label: string }[] = [
  { value: 'ac', label: 'AC (ac)' },
  { value: 'maxHp', label: 'Max HP (maxHp)' },
  { value: 'initiative', label: 'Initiative (initiative)' },
  { value: 'speed', label: 'Speed (speed)' },
  { value: 'save.all', label: 'All Saving Throws (save.all)' },
  ...ABILITY_KEYS.map((ab) => ({
    value: `ability.${ab}` as const,
    label: `${ABILITY_LABELS[ab]} (ability.${ab})`,
  })),
];

type HomebrewOperation = 'add' | 'set' | 'min';

const HOMEBREW_OPERATION_OPTIONS: readonly { value: HomebrewOperation; label: string }[] = [
  { value: 'add', label: 'Add (+)' },
  { value: 'set', label: 'Set (=)' },
  { value: 'min', label: 'Minimum (min)' },
];

const ABILITY_KEY_SET = new Set<string>(ABILITY_KEYS);
const SKILL_KEY_SET = new Set<string>(SKILL_KEYS);

function generateCustomId(prefix: string): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return `${prefix}-${globalThis.crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function mutateCharacterInDb(
  characterId: string,
  mutator: (prev: CharacterRecord) => CharacterRecord,
): Promise<void> {
  await userDb.transaction('rw', userDb.characters, async () => {
    const latest = await userDb.characters.get(characterId);
    if (!latest) return;
    const next = mutator(latest);
    await userDb.characters.put({
      ...next,
      updatedAt: Date.now(),
      revision: latest.revision + 1,
    });
  });
}

function formatSigned(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`;
}

function getOptionLabel(option: string): string {
  if (SKILL_KEY_SET.has(option)) {
    return SKILL_LABELS[option as SkillKey];
  }
  if (ABILITY_KEY_SET.has(option)) {
    return ABILITY_LABELS[option as AbilityKey];
  }
  return option;
}

function extractClassIdForSubclassChoice(choice: PendingChoice): string {
  if (choice.id.startsWith('subclass:')) {
    return choice.id.slice('subclass:'.length);
  }
  const match = choice.selectionKey.match(/^classes\.(.+)\.subclassId$/);
  return match?.[1] ?? choice.selectionKey;
}

// ---------------------------------------------------------------------------
// Tab 1: Basic Info & Base Abilities
// ---------------------------------------------------------------------------

interface BasicTabProps {
  character: CharacterRecord;
  sheet: ComputedCharacterSheet;
  api: ActiveCharacterApi;
}

function QuickEditBasicTab({ character, sheet, api }: BasicTabProps): React.JSX.Element {
  const [nameDraft, setNameDraft] = React.useState(character.name);
  const [nameSavedHint, setNameSavedHint] = React.useState(false);
  const [availableClasses, setAvailableClasses] = React.useState<CompendiumClass[]>([]);
  const [availableSubclasses, setAvailableSubclasses] = React.useState<CompendiumSubclass[]>([]);
  const [addMulticlassId, setAddMulticlassId] = React.useState<string>('');

  React.useEffect(() => {
    setNameDraft(character.name);
  }, [character.id, character.name]);

  React.useEffect(() => {
    let cancelled = false;
    void Promise.all([
      compendiumDb.classes.where('edition').equals(character.edition).toArray(),
      compendiumDb.subclasses.where('edition').equals(character.edition).toArray(),
    ]).then(([clsList, subList]) => {
      if (cancelled) return;
      const sortedClasses = [...clsList].sort((a, b) => a.name.localeCompare(b.name));
      const sortedSubs = [...subList].sort((a, b) => a.name.localeCompare(b.name));
      setAvailableClasses(sortedClasses);
      setAvailableSubclasses(sortedSubs);
    });
    return () => {
      cancelled = true;
    };
  }, [character.edition]);

  const classMap = React.useMemo(() => {
    const map = new Map<string, CompendiumClass>();
    for (const c of availableClasses) {
      map.set(c.id, c);
    }
    return map;
  }, [availableClasses]);

  const takenClassIds = React.useMemo(
    () => new Set(character.choices.classes.map((c) => c.classId)),
    [character.choices.classes],
  );

  const untakenClasses = React.useMemo(
    () => availableClasses.filter((c) => !takenClassIds.has(c.id)),
    [availableClasses, takenClassIds],
  );

  React.useEffect(() => {
    if (
      untakenClasses.length > 0 &&
      (!addMulticlassId || !untakenClasses.some((c) => c.id === addMulticlassId))
    ) {
      setAddMulticlassId(untakenClasses[0]!.id);
    } else if (untakenClasses.length === 0) {
      setAddMulticlassId('');
    }
  }, [untakenClasses, addMulticlassId]);

  const totalClassLevel = character.choices.classes.reduce((sum, c) => sum + c.level, 0);

  const handleAdjustClassLevel = async (classIndex: number, delta: 1 | -1): Promise<void> => {
    await mutateCharacterInDb(character.id, (prev) => {
      const target = prev.choices.classes[classIndex];
      if (!target) return prev;
      const currentTotal = prev.choices.classes.reduce((sum, c) => sum + c.level, 0);
      if (delta === 1 && currentTotal >= 20) return prev;
      if (delta === -1 && target.level <= 1) return prev;

      const nextLevel = target.level + delta;
      const clsDef = classMap.get(target.classId);
      const unlockLevel = clsDef?.subclassLevel ?? 3;
      const nextSubclassId = nextLevel < unlockLevel ? undefined : target.subclassId;
      const hitDie = clsDef?.hitDie ?? 8;
      const fixedGain = Math.floor(hitDie / 2) + 1;

      const nextHpPerLevel =
        delta === 1
          ? [...target.hpPerLevel, fixedGain]
          : target.hpPerLevel.slice(0, nextLevel);

      const nextClasses = prev.choices.classes.map((c, idx) =>
        idx === classIndex
          ? {
              ...c,
              level: nextLevel,
              hpPerLevel: nextHpPerLevel,
              subclassId: nextSubclassId,
            }
          : c,
      );

      return {
        ...prev,
        choices: {
          ...prev.choices,
          classes: nextClasses,
        },
      };
    });
  };

  const handleChangeClassId = async (classIndex: number, nextClassId: string): Promise<void> => {
    if (!nextClassId) return;
    await mutateCharacterInDb(character.id, (prev) => {
      const target = prev.choices.classes[classIndex];
      if (!target || target.classId === nextClassId) return prev;
      const nextClasses = prev.choices.classes.map((c, idx) =>
        idx === classIndex
          ? {
              ...c,
              classId: nextClassId,
              subclassId: undefined,
            }
          : c,
      );
      return {
        ...prev,
        choices: {
          ...prev.choices,
          classes: nextClasses,
        },
      };
    });
  };

  const handleChangeSubclassId = async (
    classIndex: number,
    nextSubclassId: string,
  ): Promise<void> => {
    await mutateCharacterInDb(character.id, (prev) => {
      const target = prev.choices.classes[classIndex];
      if (!target) return prev;
      const nextClasses = prev.choices.classes.map((c, idx) =>
        idx === classIndex
          ? {
              ...c,
              subclassId: nextSubclassId.trim().length > 0 ? nextSubclassId : undefined,
            }
          : c,
      );
      return {
        ...prev,
        choices: {
          ...prev.choices,
          classes: nextClasses,
        },
      };
    });
  };

  const rulesMode = getRulesMode(character);
  const selectedMulticlassDef = addMulticlassId ? classMap.get(addMulticlassId) : undefined;
  const multiclassElig = React.useMemo(() => {
    if (!addMulticlassId) return { eligible: true, unmetRequirements: [] as string[] };
    const abilityScores: Record<AbilityKey, number> = {
      str: sheet.abilities.str.score,
      dex: sheet.abilities.dex.score,
      con: sheet.abilities.con.score,
      int: sheet.abilities.int.score,
      wis: sheet.abilities.wis.score,
      cha: sheet.abilities.cha.score,
    };
    return checkMulticlassEligibility(
      character,
      selectedMulticlassDef ?? addMulticlassId,
      abilityScores,
      {
        ...api.ctx,
        classes: {
          ...api.ctx.classes,
          ...(selectedMulticlassDef ? { [selectedMulticlassDef.id]: selectedMulticlassDef } : {}),
        },
      },
    );
  }, [addMulticlassId, character, sheet.abilities, api.ctx, selectedMulticlassDef]);

  const handleAddMulticlass = async (): Promise<void> => {
    if (!addMulticlassId || totalClassLevel >= 20) return;
    if (rulesMode === 'strict' && !multiclassElig.eligible) return;
    await mutateCharacterInDb(character.id, (prev) => {
      const currentTotal = prev.choices.classes.reduce((sum, c) => sum + c.level, 0);
      if (currentTotal >= 20) return prev;
      if (prev.choices.classes.some((c) => c.classId === addMulticlassId)) return prev;

      const clsDef = classMap.get(addMulticlassId);
      const hitDie = clsDef?.hitDie ?? 8;
      const fixedGain = Math.floor(hitDie / 2) + 1;

      return {
        ...prev,
        choices: {
          ...prev.choices,
          classes: [
            ...prev.choices.classes,
            {
              classId: addMulticlassId,
              level: 1,
              hpPerLevel: [fixedGain],
            },
          ],
        },
      };
    });
  };

  const handleRemoveMulticlass = async (classIndex: number): Promise<void> => {
    await mutateCharacterInDb(character.id, (prev) => {
      if (prev.choices.classes.length <= 1) return prev;
      const nextClasses = prev.choices.classes.filter((_, idx) => idx !== classIndex);
      return {
        ...prev,
        choices: {
          ...prev.choices,
          classes: nextClasses,
        },
      };
    });
  };

  const handleSaveName = async (): Promise<void> => {
    const trimmed = nameDraft.trim();
    if (!trimmed || trimmed === character.name) {
      if (!trimmed) {
        setNameDraft(character.name);
      }
      return;
    }
    await mutateCharacterInDb(character.id, (prev) => ({
      ...prev,
      name: trimmed,
    }));
    setNameSavedHint(true);
    window.setTimeout(() => setNameSavedHint(false), 1500);
  };

  const handleHpModeChange = async (hpMode: 'fixed' | 'rolled'): Promise<void> => {
    if (character.rulesConfig.hpMode === hpMode) return;
    await mutateCharacterInDb(character.id, (prev) => ({
      ...prev,
      rulesConfig: {
        ...prev.rulesConfig,
        hpMode,
      },
    }));
  };

  const handleRulesModeChange = async (nextMode: RulesMode): Promise<void> => {
    if (getRulesMode(character) === nextMode) return;
    await api.setRulesMode?.(nextMode);
  };

  const handleClearDraft = async (): Promise<void> => {
    if (!character.isDraft) return;
    await mutateCharacterInDb(character.id, (prev) => ({
      ...prev,
      isDraft: false,
    }));
  };

  const handleToggleTasha = async (): Promise<void> => {
    if (character.edition !== '2014') return;
    await mutateCharacterInDb(character.id, (prev) => ({
      ...prev,
      rulesConfig: {
        ...prev.rulesConfig,
        useTashaAbilityRules: !prev.rulesConfig.useTashaAbilityRules,
      },
    }));
  };

  const handleAdjustBaseAbility = async (
    key: AbilityKey,
    delta: 1 | -1,
  ): Promise<void> => {
    await mutateCharacterInDb(character.id, (prev) => {
      const current = prev.choices.baseAbilities[key];
      const nextScore = Math.max(3, Math.min(20, current + delta));
      if (nextScore === current) return prev;
      return {
        ...prev,
        choices: {
          ...prev.choices,
          baseAbilities: {
            ...prev.choices.baseAbilities,
            [key]: nextScore,
          },
        },
      };
    });
  };

  const nameChanged = nameDraft.trim().length > 0 && nameDraft.trim() !== character.name;

  return (
    <div className="space-y-4">
      {/* Name */}
      <div className="fantasy-card space-y-2 rounded-[3px] p-3">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="quick-edit-name"
            className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
          >
            Character Name
          </label>
          {nameSavedHint ? (
            <span className="text-xs font-medium text-emerald-400">Saved</span>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <Input
            id="quick-edit-name"
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            onBlur={() => void handleSaveName()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleSaveName();
              }
            }}
            placeholder="Enter name"
            className="text-base"
          />
          <Button
            type="button"
            variant={nameChanged ? 'default' : 'outline'}
            disabled={!nameChanged}
            onClick={() => void handleSaveName()}
            className="min-h-[44px] shrink-0 px-3.5"
          >
            Save
          </Button>
        </div>
      </div>

      {/* Classes & Multiclass */}
      <div className="fantasy-card space-y-3 rounded-[3px] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Classes &amp; Multiclass
          </div>
          <Badge variant="outline" className="font-mono text-[11px]">
            Total Lv. {totalClassLevel} / 20
          </Badge>
        </div>

        <div className="space-y-2.5">
          {character.choices.classes.map((clsEntry, idx) => {
            const clsDef = classMap.get(clsEntry.classId);
            const unlockLevel = clsDef?.subclassLevel ?? 3;
            const matchingSubs = availableSubclasses.filter(
              (sub) => sub.classId === clsEntry.classId,
            );
            const classOptions = availableClasses.filter(
              (c) => c.id === clsEntry.classId || !takenClassIds.has(c.id),
            );

            return (
              <div
                key={`${clsEntry.classId}-${idx}`}
                className="space-y-2 rounded-[3px] border border-[var(--fantasy-border-outer)] bg-black/30 p-2.5"
              >
                <div className="flex items-center gap-2">
                  <select
                    aria-label={`Class slot ${idx + 1}`}
                    value={clsEntry.classId}
                    onChange={(e) => void handleChangeClassId(idx, e.target.value)}
                    className="min-h-[44px] min-w-0 flex-1 rounded-[2px] border border-[var(--fantasy-border-outer)] bg-[var(--fantasy-surface)] px-2.5 text-base font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)]"
                  >
                    {!classMap.has(clsEntry.classId) ? (
                      <option value={clsEntry.classId}>{clsEntry.classId}</option>
                    ) : null}
                    {classOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.name}
                      </option>
                    ))}
                  </select>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={clsEntry.level <= 1}
                      aria-label={`Decrease level in ${clsDef?.name ?? clsEntry.classId}`}
                      onClick={() => void handleAdjustClassLevel(idx, -1)}
                      className="fantasy-btn-iron inline-flex h-11 w-10 items-center justify-center rounded-[2px] disabled:pointer-events-none disabled:opacity-40 touch-manipulation"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <span className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[2px] border border-[var(--fantasy-border-outer)] bg-black/50 px-1.5 font-mono text-sm font-bold text-[var(--fantasy-gold)]">
                      Lv.{clsEntry.level}
                    </span>
                    <button
                      type="button"
                      disabled={totalClassLevel >= 20}
                      aria-label={`Increase level in ${clsDef?.name ?? clsEntry.classId}`}
                      onClick={() => void handleAdjustClassLevel(idx, 1)}
                      className="fantasy-btn-iron inline-flex h-11 w-10 items-center justify-center rounded-[2px] disabled:pointer-events-none disabled:opacity-40 touch-manipulation"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>

                  {character.choices.classes.length > 1 ? (
                    <button
                      type="button"
                      aria-label={`Remove ${clsDef?.name ?? clsEntry.classId}`}
                      onClick={() => void handleRemoveMulticlass(idx)}
                      className="inline-flex h-11 w-10 shrink-0 items-center justify-center rounded-[2px] border border-red-500/40 bg-red-950/35 text-red-300 transition-colors hover:bg-red-950/60 touch-manipulation"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  ) : null}
                </div>

                {/* Subclass Picker */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>Subclass</span>
                    {clsEntry.level < unlockLevel ? (
                      <span>Unlocks at Lv. {unlockLevel}</span>
                    ) : null}
                  </div>
                  <select
                    aria-label={`Subclass for ${clsDef?.name ?? clsEntry.classId}`}
                    value={clsEntry.subclassId ?? ''}
                    disabled={clsEntry.level < unlockLevel}
                    onChange={(e) => void handleChangeSubclassId(idx, e.target.value)}
                    className="min-h-[44px] w-full rounded-[2px] border border-[var(--fantasy-border-outer)] bg-[var(--fantasy-surface)] px-2.5 text-base text-foreground disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)]"
                  >
                    <option value="">
                      {clsEntry.level < unlockLevel
                        ? `Available at Level ${unlockLevel}`
                        : '— Select Subclass —'}
                    </option>
                    {clsEntry.subclassId &&
                    !matchingSubs.some((s) => s.id === clsEntry.subclassId) ? (
                      <option value={clsEntry.subclassId}>{clsEntry.subclassId}</option>
                    ) : null}
                    {matchingSubs.map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        {sub.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            );
          })}
        </div>

        {/* Add Multiclass */}
        {totalClassLevel < 20 && untakenClasses.length > 0 ? (
          <div className="space-y-1.5 border-t border-[var(--fantasy-border-outer)]/60 pt-2.5">
            <div className="flex items-center gap-2">
              <select
                aria-label="Choose class to multiclass into"
                value={addMulticlassId}
                onChange={(e) => setAddMulticlassId(e.target.value)}
                className="min-h-[44px] min-w-0 flex-1 rounded-[2px] border border-[var(--fantasy-border-outer)] bg-[var(--fantasy-surface)] px-2.5 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)]"
              >
                {untakenClasses.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.name}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                disabled={rulesMode === 'strict' && !multiclassElig.eligible}
                onClick={() => void handleAddMulticlass()}
                className="fantasy-btn-primary min-h-[44px] shrink-0 gap-1 rounded-[2px] px-3 text-xs font-bold disabled:opacity-45"
              >
                <Plus className="h-4 w-4" />
                <span>Multiclass</span>
              </Button>
            </div>
            {!multiclassElig.eligible ? (
              <p className="text-[11px] text-amber-300">
                {multiclassElig.unmetRequirements[0]}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Rules Config */}
      <div className="fantasy-card space-y-3 rounded-[3px] p-3">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Rules Mode
            </div>
            {character.isDraft ? (
              <Button
                type="button"
                variant="outline"
                disabled={rulesMode === 'strict' && Boolean(api.validation && !api.validation.valid)}
                onClick={() => void handleClearDraft()}
                className="min-h-[32px] px-2.5 text-[11px]"
              >
                Mark Ready
              </Button>
            ) : null}
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                { id: 'strict', label: 'Strict RAW' },
                { id: 'campaign', label: 'Campaign' },
                { id: 'homebrew', label: 'Homebrew' },
              ] as const
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                aria-pressed={rulesMode === mode.id}
                onClick={() => void handleRulesModeChange(mode.id)}
                className="fantasy-chip min-h-[44px] px-2 text-xs touch-manipulation"
              >
                {mode.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5 border-t border-[var(--fantasy-border-outer)]/60 pt-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Level-Up HP Mode
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              aria-pressed={character.rulesConfig.hpMode === 'fixed'}
              onClick={() => void handleHpModeChange('fixed')}
              className="fantasy-chip min-h-[44px] px-3 text-xs touch-manipulation"
            >
              Fixed
            </button>
            <button
              type="button"
              aria-pressed={character.rulesConfig.hpMode === 'rolled'}
              onClick={() => void handleHpModeChange('rolled')}
              className="fantasy-chip min-h-[44px] px-3 text-xs touch-manipulation"
            >
              Rolled
            </button>
          </div>
        </div>

        {character.edition === '2014' ? (
          <div className="flex items-center justify-between gap-3 border-t border-[var(--fantasy-border-outer)]/60 pt-3">
            <div className="min-w-0 space-y-0.5">
              <div className="text-sm font-semibold text-foreground">
                Flexible Origin Bonuses (2014)
              </div>
              <p className="text-xs text-muted-foreground">
                Reassign species ability bonuses (+2/+1 or +1/+1/+1)
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={character.rulesConfig.useTashaAbilityRules}
              onClick={() => void handleToggleTasha()}
              className={cn(
                'min-h-[44px] shrink-0 px-3.5 text-xs transition-colors touch-manipulation',
                character.rulesConfig.useTashaAbilityRules
                  ? 'fantasy-btn-emerald'
                  : 'fantasy-btn-iron',
              )}
            >
              {character.rulesConfig.useTashaAbilityRules ? 'On' : 'Off'}
            </button>
          </div>
        ) : (
          <p className="border-t border-[var(--fantasy-border-outer)]/60 pt-2.5 text-xs text-muted-foreground">
            2024 rules: ability bonuses are granted by Background.
          </p>
        )}
      </div>

      {/* Base Abilities */}
      <div className="fantasy-card space-y-2 rounded-[3px] p-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Base Abilities (3–20)
          </h3>
          <span className="text-[11px] text-muted-foreground">Total in parentheses</span>
        </div>

        <div className="space-y-2">
          {ABILITY_KEYS.map((ab) => {
            const baseVal = character.choices.baseAbilities[ab];
            const computed = sheet.abilities[ab];
            return (
              <div
                key={ab}
                className="flex items-center justify-between gap-2 rounded-[2px] border border-[var(--fantasy-border-outer)]/70 bg-background/50 px-3 py-1.5"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-foreground">
                    {ABILITY_LABELS[ab]}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Total: <span className="font-mono font-semibold text-[var(--fantasy-gold)]">{computed.score}</span>{' '}
                    ({formatSigned(computed.modifier)})
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={baseVal <= 3}
                    aria-label={`Decrease base ${ABILITY_LABELS[ab]}`}
                    onClick={() => void handleAdjustBaseAbility(ab, -1)}
                    className="fantasy-btn-iron inline-flex h-11 min-h-[44px] w-11 min-w-[44px] items-center justify-center rounded-[2px] transition-all disabled:pointer-events-none disabled:opacity-40 touch-manipulation"
                  >
                    <Minus className="h-4 w-4" />
                  </button>

                  <span className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[2px] bg-background/80 px-2 font-mono text-base font-bold text-foreground tabular-nums">
                    {baseVal}
                  </span>

                  <button
                    type="button"
                    disabled={baseVal >= 20}
                    aria-label={`Increase base ${ABILITY_LABELS[ab]}`}
                    onClick={() => void handleAdjustBaseAbility(ab, 1)}
                    className="fantasy-btn-iron inline-flex h-11 min-h-[44px] w-11 min-w-[44px] items-center justify-center rounded-[2px] transition-all disabled:pointer-events-none disabled:opacity-40 touch-manipulation"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tab 2: Pending Choices Resolution
// ---------------------------------------------------------------------------

interface ChoicesTabProps {
  character: CharacterRecord;
  pendingChoices: PendingChoice[];
  api: ActiveCharacterApi;
}

interface ChoiceCardProps {
  choice: PendingChoice;
  character: CharacterRecord;
  api: ActiveCharacterApi;
  feats: CompendiumFeat[];
  subclassesByClass: Record<string, CompendiumSubclass[]>;
  speciesList: CompendiumSpecies[];
  backgroundList: CompendiumBackground[];
  classList: CompendiumClass[];
}

function PendingChoiceCard({
  choice,
  character,
  api,
  feats,
  subclassesByClass,
  speciesList,
  backgroundList,
  classList,
}: ChoiceCardProps): React.JSX.Element {
  const [asiMode, setAsiMode] = React.useState<'asi' | 'feat'>(() => {
    const existing = character.choices.selections[choice.selectionKey] ?? [];
    return existing.some((t) => t.startsWith('feat:')) ? 'feat' : 'asi';
  });
  const [customOptionText, setCustomOptionText] = React.useState('');
  const [featSearch, setFeatSearch] = React.useState('');

  const currentTokens = character.choices.selections[choice.selectionKey] ?? [];

  const updateSelectionTokens = async (tokens: string[]): Promise<void> => {
    await api.updateChoices((prev) => ({
      ...prev,
      selections: {
        ...prev.selections,
        [choice.selectionKey]: tokens,
      },
    }));
  };

  const toggleChipToken = async (token: string): Promise<void> => {
    const exists = currentTokens.includes(token);
    if (exists) {
      await updateSelectionTokens(currentTokens.filter((t) => t !== token));
      return;
    }
    if (choice.requiredCount === 1) {
      await updateSelectionTokens([token]);
      return;
    }
    if (currentTokens.length >= choice.requiredCount) {
      return;
    }
    await updateSelectionTokens([...currentTokens, token]);
  };

  // 1. Ability allocation choices
  if (choice.category === 'ability') {
    const allowedOptions = choice.options?.filter((opt): opt is AbilityKey =>
      ABILITY_KEY_SET.has(opt),
    );
    const isSpeciesFlexible = choice.selectionKey === 'species:ability';
    const speciesFlexMaxPer =
      isSpeciesFlexible && api.ctx.species?.abilityBonusFlexible?.length
        ? Math.max(
            1,
            ...api.ctx.species.abilityBonusFlexible.map((f) => Math.abs(f.amount)),
          )
        : undefined;
    return (
      <AbilityAllocationControl
        tokens={currentTokens}
        onChange={(nextTokens) => void updateSelectionTokens(nextTokens)}
        allowedOptions={allowedOptions}
        requiredPoints={choice.requiredCount}
        maxPerAbility={speciesFlexMaxPer}
        title={choice.label}
        subtitle={choice.sourceLabel}
      />
    );
  }

  // 2. Subclass selection
  if (choice.category === 'subclass') {
    const classId = extractClassIdForSubclassChoice(choice);
    const matchingSubclasses = subclassesByClass[classId] ?? [];

    const handleSelectSubclass = async (subclassId: string): Promise<void> => {
      await api.updateChoices((prev) => ({
        ...prev,
        classes: prev.classes.map((cls) =>
          cls.classId === classId ? { ...cls, subclassId } : cls,
        ),
      }));
    };

    return (
      <div className="fantasy-card space-y-2.5 rounded-[3px] p-3">
        <div>
          <h4 className="font-fantasy text-sm font-semibold text-[var(--fantasy-gold)]">{choice.label}</h4>
          <p className="text-xs text-muted-foreground">
            {choice.sourceLabel} • Remaining: {choice.remainingCount}
          </p>
        </div>
        {matchingSubclasses.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            No subclasses found for this class in the local compendium.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {matchingSubclasses.map((sub) => (
              <button
                key={sub.id}
                type="button"
                onClick={() => void handleSelectSubclass(sub.id)}
                className="flex min-h-[44px] flex-col items-start justify-center rounded-[2px] border border-[var(--fantasy-border-outer)] bg-background/60 px-3 py-2 text-left transition-colors hover:border-[var(--fantasy-accent)] hover:bg-[var(--fantasy-accent)]/10 touch-manipulation"
              >
                <span className="text-sm font-semibold text-foreground">{sub.name}</span>
                <span className="text-[11px] text-muted-foreground">
                  {sub.shortName} • {sub.source}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  // 3. Species / Background / Starting Class if missing
  if (
    choice.category === 'species' ||
    choice.category === 'background' ||
    choice.category === 'class'
  ) {
    const handlePickSpecies = async (speciesId: string): Promise<void> => {
      await api.updateChoices((prev) => ({ ...prev, speciesId }));
    };
    const handlePickBackground = async (backgroundId: string): Promise<void> => {
      await api.updateChoices((prev) => ({ ...prev, backgroundId }));
    };
    const handlePickClass = async (cls: CompendiumClass): Promise<void> => {
      await api.updateChoices((prev) => ({
        ...prev,
        classes: [
          {
            classId: cls.id,
            level: 1,
            hpPerLevel: [cls.hitDie],
          },
        ],
      }));
    };

    const items =
      choice.category === 'species'
        ? speciesList
        : choice.category === 'background'
          ? backgroundList
          : classList;

    return (
      <div className="fantasy-card space-y-2.5 rounded-[3px] p-3">
        <div>
          <h4 className="font-fantasy text-sm font-semibold text-[var(--fantasy-gold)]">{choice.label}</h4>
          <p className="text-xs text-muted-foreground">{choice.sourceLabel}</p>
        </div>
        {items.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Compendium data is still loading or empty.
          </p>
        ) : (
          <div className="flex max-h-48 flex-wrap gap-2 overflow-y-auto pr-1">
            {choice.category === 'species' &&
              speciesList.map((sp) => (
                <button
                  key={sp.id}
                  type="button"
                  onClick={() => void handlePickSpecies(sp.id)}
                  className="inline-flex min-h-[44px] items-center rounded-[2px] border border-[var(--fantasy-border-outer)] bg-background/60 px-3 text-xs font-semibold text-foreground hover:border-[var(--fantasy-accent)] hover:bg-[var(--fantasy-accent)]/10 touch-manipulation"
                >
                  {sp.name}
                </button>
              ))}
            {choice.category === 'background' &&
              backgroundList.map((bg) => (
                <button
                  key={bg.id}
                  type="button"
                  onClick={() => void handlePickBackground(bg.id)}
                  className="inline-flex min-h-[44px] items-center rounded-[2px] border border-[var(--fantasy-border-outer)] bg-background/60 px-3 text-xs font-semibold text-foreground hover:border-[var(--fantasy-accent)] hover:bg-[var(--fantasy-accent)]/10 touch-manipulation"
                >
                  {bg.name}
                </button>
              ))}
            {choice.category === 'class' &&
              classList.map((cls) => (
                <button
                  key={cls.id}
                  type="button"
                  onClick={() => void handlePickClass(cls)}
                  className="inline-flex min-h-[44px] items-center rounded-[2px] border border-[var(--fantasy-border-outer)] bg-background/60 px-3 text-xs font-semibold text-foreground hover:border-[var(--fantasy-accent)] hover:bg-[var(--fantasy-accent)]/10 touch-manipulation"
                >
                  {cls.name} (d{cls.hitDie})
                </button>
              ))}
          </div>
        )}
      </div>
    );
  }

  // 4. ASI or Feat choice
  if (choice.category === 'asi') {
    const queryLower = featSearch.trim().toLowerCase();
    const filteredFeats = feats.filter((f) => {
      if (!queryLower) return true;
      return f.name.toLowerCase().includes(queryLower);
    });
    const isStrict = getRulesMode(character) === 'strict';
    const totalLvl =
      api.sheet?.totalLevel ??
      character.choices.classes.reduce((sum, c) => sum + c.level, 0);
    const slotKind: FeatSlotKind =
      character.edition === '2024' && totalLvl >= 19 ? 'epicBoon' : 'asi';
    const abilityScores: Record<AbilityKey, number> = {
      str: api.sheet?.abilities.str.score ?? character.choices.baseAbilities.str,
      dex: api.sheet?.abilities.dex.score ?? character.choices.baseAbilities.dex,
      con: api.sheet?.abilities.con.score ?? character.choices.baseAbilities.con,
      int: api.sheet?.abilities.int.score ?? character.choices.baseAbilities.int,
      wis: api.sheet?.abilities.wis.score ?? character.choices.baseAbilities.wis,
      cha: api.sheet?.abilities.cha.score ?? character.choices.baseAbilities.cha,
    };
    const existingFeatIds = new Set<string>();
    if (api.ctx.background?.originFeatId) existingFeatIds.add(api.ctx.background.originFeatId);
    for (const [k, vals] of Object.entries(character.choices.selections)) {
      if (k === choice.selectionKey) continue;
      if (k === 'species:originFeat' || k.startsWith('asi:')) {
        for (const v of vals) {
          if (v.startsWith('feat:')) existingFeatIds.add(v.slice(5));
          else if (k === 'species:originFeat') existingFeatIds.add(v);
        }
      }
    }

    return (
      <div className="fantasy-card space-y-3 rounded-[3px] p-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h4 className="font-fantasy text-sm font-semibold text-[var(--fantasy-gold)]">{choice.label}</h4>
            <p className="text-xs text-muted-foreground">{choice.sourceLabel}</p>
          </div>
          <div className="inline-flex rounded-[2px] border border-[var(--fantasy-border-outer)] bg-background/70 p-0.5">
            <button
              type="button"
              onClick={() => setAsiMode('asi')}
              className={cn(
                'font-fantasy min-h-[36px] rounded-[2px] border px-2.5 text-xs font-semibold uppercase tracking-wider transition-colors touch-manipulation',
                asiMode === 'asi'
                  ? 'border-[var(--fantasy-accent)] bg-[var(--fantasy-btn-mid)] text-[var(--fantasy-btn-text)]'
                  : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              +2 / +1+1
            </button>
            <button
              type="button"
              onClick={() => setAsiMode('feat')}
              className={cn(
                'font-fantasy min-h-[36px] rounded-[2px] border px-2.5 text-xs font-semibold uppercase tracking-wider transition-colors touch-manipulation',
                asiMode === 'feat'
                  ? 'border-[var(--fantasy-accent)] bg-[var(--fantasy-btn-mid)] text-[var(--fantasy-btn-text)]'
                  : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              Feat
            </button>
          </div>
        </div>

        {asiMode === 'asi' ? (
          <AbilityAllocationControl
            tokens={currentTokens.filter((t) => !t.startsWith('feat:'))}
            onChange={(nextTokens) => void updateSelectionTokens(nextTokens)}
            requiredPoints={2}
          />
        ) : (
          <div className="space-y-2">
            <Input
              value={featSearch}
              onChange={(e) => setFeatSearch(e.target.value)}
              placeholder="Search feats..."
              className="text-base"
            />
            <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
              {filteredFeats.length === 0 ? (
                <p className="py-3 text-center text-xs text-muted-foreground">
                  No feats found.
                </p>
              ) : (
                filteredFeats.map((feat) => {
                  const token = `feat:${feat.id}`;
                  const selected = currentTokens.includes(token);
                  const elig = checkFeatEligibility(feat, {
                    character,
                    ctx: api.ctx,
                    totalLevel: totalLvl,
                    slotKind,
                    abilityScores,
                    existingFeatIds,
                  });
                  const blocked = isStrict && !elig.eligible;
                  return (
                    <button
                      key={feat.id}
                      type="button"
                      disabled={blocked}
                      onClick={() => void updateSelectionTokens([token])}
                      className={cn(
                        'flex min-h-[44px] w-full items-start justify-between gap-2 rounded-[2px] border px-3 py-2 text-left transition-colors touch-manipulation disabled:cursor-not-allowed disabled:opacity-45',
                        selected
                          ? 'border-[var(--fantasy-accent)] bg-[var(--fantasy-accent)]/15 text-[var(--fantasy-gold)]'
                          : 'border-[var(--fantasy-border-outer)] bg-background/60 text-foreground hover:border-foreground/40',
                      )}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium">{feat.name}</div>
                        {!elig.eligible ? (
                          <div className="text-[11px] text-amber-300">{elig.reasons[0]}</div>
                        ) : null}
                      </div>
                      <Badge variant="outline" className="shrink-0">
                        {feat.category}
                      </Badge>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // 5. Feat choice (e.g. Human Versatile originFeat or featureChoice with kind === 'feat')
  if (choice.category === 'feat') {
    const isOriginFeatOnly = choice.selectionKey === 'species:originFeat';
    const allowedSet =
      choice.options && choice.options.length > 0
        ? new Set(choice.options.map((o) => o.toLowerCase()))
        : null;
    const candidateFeats = feats.filter((f) => {
      if (isOriginFeatOnly && f.category !== 'origin') return false;
      if (allowedSet) {
        return (
          allowedSet.has(f.id.toLowerCase()) || allowedSet.has(f.name.toLowerCase())
        );
      }
      return true;
    });
    const listToShow = candidateFeats.length > 0 ? candidateFeats : feats;
    const queryLower = featSearch.trim().toLowerCase();
    const visibleFeats = queryLower
      ? listToShow.filter((f) => f.name.toLowerCase().includes(queryLower))
      : listToShow;

    return (
      <div className="fantasy-card space-y-2.5 rounded-[3px] p-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h4 className="font-fantasy text-sm font-semibold text-[var(--fantasy-gold)]">{choice.label}</h4>
            <p className="text-xs text-muted-foreground">{choice.sourceLabel}</p>
          </div>
          <Badge variant="outline" className="shrink-0">
            {choice.selectedCount}/{choice.requiredCount}
          </Badge>
        </div>

        <Input
          value={featSearch}
          onChange={(e) => setFeatSearch(e.target.value)}
          placeholder="Filter feats..."
          className="text-base"
        />

        <div className="flex max-h-52 flex-wrap gap-2 overflow-y-auto pr-1">
          {visibleFeats.map((feat) => {
            const token = `feat:${feat.id}`;
            const selected =
              currentTokens.includes(token) || currentTokens.includes(feat.id);
            return (
              <button
                key={feat.id}
                type="button"
                aria-pressed={selected}
                onClick={() => void toggleChipToken(token)}
                className="fantasy-chip inline-flex min-h-[44px] items-center gap-1.5 px-3 text-xs touch-manipulation"
              >
                <span>{feat.name}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  // 6. Skill & FeatureChoice toggleable option chips (plus custom entry fallback if options empty)
  const rawOptions =
    choice.options && choice.options.length > 0
      ? choice.options
      : choice.category === 'skill'
        ? [...SKILL_KEYS]
        : [];

  return (
    <div className="fantasy-card space-y-2.5 rounded-[3px] p-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h4 className="font-fantasy text-sm font-semibold text-[var(--fantasy-gold)]">{choice.label}</h4>
          <p className="text-xs text-muted-foreground">{choice.sourceLabel}</p>
        </div>
        <Badge variant="outline" className="shrink-0">
          {choice.selectedCount}/{choice.requiredCount}
        </Badge>
      </div>

      {rawOptions.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {rawOptions.map((opt) => {
            const selected = currentTokens.includes(opt);
            const disabled = !selected && currentTokens.length >= choice.requiredCount;
            return (
              <button
                key={opt}
                type="button"
                disabled={disabled}
                aria-pressed={selected}
                onClick={() => void toggleChipToken(opt)}
                className="fantasy-chip inline-flex min-h-[44px] items-center px-3 text-xs disabled:opacity-45 touch-manipulation"
              >
                {getOptionLabel(opt)}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="space-y-2">
          {currentTokens.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {currentTokens.map((token) => (
                <button
                  key={token}
                  type="button"
                  onClick={() => void toggleChipToken(token)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[2px] border border-[var(--fantasy-accent)] bg-[var(--fantasy-accent)]/20 px-3 text-xs font-semibold text-[var(--fantasy-gold)] touch-manipulation"
                >
                  <span>{token}</span>
                  <X className="h-3.5 w-3.5" />
                </button>
              ))}
            </div>
          ) : null}
          <div className="flex items-center gap-2">
            <Input
              value={customOptionText}
              onChange={(e) => setCustomOptionText(e.target.value)}
              placeholder="Enter value..."
              className="text-base"
            />
            <Button
              type="button"
              variant="outline"
              disabled={
                !customOptionText.trim() ||
                currentTokens.length >= choice.requiredCount
              }
              onClick={() => {
                const val = customOptionText.trim();
                if (!val) return;
                void toggleChipToken(val);
                setCustomOptionText('');
              }}
              className="min-h-[44px] shrink-0 px-3.5"
            >
              Add
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function CompletedSlot({ slotKey, label, character, feats, api }: {
  slotKey: string; label: string; character: CharacterRecord; feats: CompendiumFeat[]; api: ActiveCharacterApi;
}): React.JSX.Element {
  const saved = character.choices.selections[slotKey] ?? [];
  const savedId = saved.find(t => t.startsWith('feat:'))?.slice(5);
  const [editing, setEditing] = React.useState(false);
  const [featId, setFeatId] = React.useState('');
  const [points, setPoints] = React.useState<string[]>([]);
  const [error, setError] = React.useState('');
  const feat = feats.find(f => f.id === featId);
  const options = feat?.abilityChoices?.flatMap(ch => ch.from);
  const required = feat ? (feat.abilityChoices ?? []).reduce((n, ch) => n + ch.amount, 0) : 2;
  const valid = (!featId || !!feat) && (!required || validateAbilityBonusAllocation(points, options, required).valid);
  const context = feat ? { ...api.ctx, feats: { ...api.ctx.feats, [feat.id]: feat } } : api.ctx;

  function apply(record: CharacterRecord): CharacterRecord {
    const selections = { ...record.choices.selections, [slotKey]: featId ? ['feat:' + featId] : points };
    if (savedId && savedId !== featId && api.ctx.background?.originFeatId !== savedId &&
        !Object.values(selections).some(values => values.includes('feat:' + savedId) || values.includes(savedId))) {
      delete selections['feat_ability:' + savedId];
    }
    if (feat && required) selections['feat_ability:' + feat.id] = points;
    return { ...record, choices: { ...record.choices, selections } };
  }
  const preview = editing && valid ? computeCharacterSheet(apply(character), context) : null;
  const oldName = savedId ? api.ctx.feats[savedId]?.name ?? savedId : saved.join(', ').replaceAll(':', ' ').toUpperCase();
  return <section className="fantasy-card space-y-3 rounded-[3px] p-3">
    <div className="flex items-center justify-between gap-2">
      <div><p className="text-xs text-muted-foreground">{label}</p><h4 className="font-fantasy text-[var(--fantasy-gold)]">{oldName}</h4></div>
      {!editing && <Button variant="outline" aria-label={'Replace ' + oldName + ' at ' + label} onClick={() => {
        setFeatId(savedId ?? ''); setPoints(savedId ? character.choices.selections['feat_ability:' + savedId] ?? [] : saved);
        setError(''); setEditing(true);
      }}>Replace</Button>}
    </div>
    {editing && <>
      <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground">Replacement
        <select className="mt-1 block min-h-[44px] w-full rounded-[2px] border border-[var(--fantasy-border-outer)] bg-background/80 px-2.5 text-base font-normal normal-case tracking-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)]" value={featId} onChange={event => {
          const id = event.target.value;
          const choices = feats.find(f => f.id === id)?.abilityChoices;
          setFeatId(id);
          setPoints(choices?.length === 1 && choices[0]?.from.length === 1 ? [choices[0].from[0] + ':+' + choices[0].amount] : []);
        }}>
          <option value="">Ability Score Improvement</option>
          {feats.map(f => <option key={f.id} value={f.id}>{f.name} ({f.source})</option>)}
        </select>
      </label>
      {required > 0 && <AbilityAllocationControl tokens={points} onChange={setPoints} requiredPoints={required} allowedOptions={options} />}
      {preview && api.sheet && <div aria-live="polite" className="rounded-[2px] border border-[var(--fantasy-border-outer)] bg-black/30 p-2.5 text-xs text-foreground">
        <p>Max HP {api.sheet.maxHp.value} &rarr; {preview.maxHp.value}</p>
        {ABILITY_KEYS.filter(ab => api.sheet!.abilities[ab].score !== preview.abilities[ab].score).map(ab =>
          <p key={ab}>{ABILITY_LABELS[ab]} {api.sheet!.abilities[ab].score} &rarr; {preview.abilities[ab].score}</p>)}
      </div>}
      {error && <p role="alert" className="rounded-[2px] border border-red-500/45 bg-red-950/40 px-2.5 py-2 text-xs text-red-200">{error}</p>}
      <div className="flex gap-2">
        <Button variant="secondary" onClick={() => setEditing(false)}>Cancel</Button>
        <Button disabled={!preview} onClick={async () => {
          try {
            await mutateCharacterInDb(character.id, latest => {
              if (latest.revision !== character.revision) throw new Error('Character changed. Review the current selection.');
              const next = apply(latest);
              const maxHp = computeCharacterSheet(next, context).maxHp.value;
              return { ...next, state: { ...next.state, currentHp: Math.min(next.state.currentHp, maxHp) } };
            });
            setEditing(false);
          } catch (e) { setError(e instanceof Error ? e.message : 'Could not save this choice.'); }
        }}>Save replacement</Button>
      </div>
    </>}
  </section>;
}

function QuickEditChoicesTab({
  character,
  pendingChoices,
  api,
}: ChoicesTabProps): React.JSX.Element {
  const [feats, setFeats] = React.useState<CompendiumFeat[]>([]);
  const [subclassesByClass, setSubclassesByClass] = React.useState<
    Record<string, CompendiumSubclass[]>
  >({});
  const [speciesList, setSpeciesList] = React.useState<CompendiumSpecies[]>([]);
  const [backgroundList, setBackgroundList] = React.useState<CompendiumBackground[]>([]);
  const [classList, setClassList] = React.useState<CompendiumClass[]>([]);

  const completed = character.choices.classes.flatMap(cls => {
    const def = api.ctx.classes[cls.classId];
    return (def?.asiLevels ?? []).filter(level => level <= cls.level).flatMap(level => {
      const key = `asi:${cls.classId}:${level}`;
      return character.choices.selections[key]?.length && !pendingChoices.some(c => c.selectionKey === key)
        ? [{ key, label: `${def!.name} (Lv. ${level})` }] : [];
    });
  });
  const needsFeats = completed.length > 0 || pendingChoices.some(
    (c) => c.category === 'feat' || c.category === 'asi',
  );
  const subclassClassIds = React.useMemo(
    () =>
      pendingChoices
        .filter((c) => c.category === 'subclass')
        .map(extractClassIdForSubclassChoice),
    [pendingChoices],
  );
  const needsSpecies = pendingChoices.some((c) => c.category === 'species');
  const needsBackgrounds = pendingChoices.some((c) => c.category === 'background');
  const needsClasses = pendingChoices.some((c) => c.category === 'class');

  React.useEffect(() => {
    if (!needsFeats) return;
    let cancelled = false;
    void compendiumDb.feats
      .where('edition')
      .equals(character.edition)
      .toArray()
      .then((rows) => {
        if (cancelled) return;
        rows.sort((a, b) => a.name.localeCompare(b.name));
        setFeats(rows);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [character.edition, needsFeats]);

  React.useEffect(() => {
    if (subclassClassIds.length === 0) return;
    let cancelled = false;
    void Promise.all(
      subclassClassIds.map(async (classId) => {
        const rows = await compendiumDb.subclasses
          .where('classId')
          .equals(classId)
          .toArray();
        rows.sort((a, b) => a.name.localeCompare(b.name));
        return [classId, rows] as const;
      }),
    )
      .then((entries) => {
        if (cancelled) return;
        setSubclassesByClass(Object.fromEntries(entries));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [subclassClassIds]);

  React.useEffect(() => {
    if (!needsSpecies && !needsBackgrounds && !needsClasses) return;
    let cancelled = false;
    void Promise.all([
      needsSpecies
        ? compendiumDb.species.where('edition').equals(character.edition).toArray()
        : Promise.resolve([]),
      needsBackgrounds
        ? compendiumDb.backgrounds.where('edition').equals(character.edition).toArray()
        : Promise.resolve([]),
      needsClasses
        ? compendiumDb.classes.where('edition').equals(character.edition).toArray()
        : Promise.resolve([]),
    ])
      .then(([sp, bg, cls]) => {
        if (cancelled) return;
        setSpeciesList(sp.sort((a, b) => a.name.localeCompare(b.name)));
        setBackgroundList(bg.sort((a, b) => a.name.localeCompare(b.name)));
        setClassList(cls.sort((a, b) => a.name.localeCompare(b.name)));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [character.edition, needsSpecies, needsBackgrounds, needsClasses]);

  if (pendingChoices.length === 0 && completed.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 rounded-[3px] border border-emerald-500/35 bg-emerald-500/10 px-4 py-8 text-center">
        <CheckCircle2 className="h-8 w-8 text-emerald-400" />
        <h3 className="font-fantasy text-base font-bold text-emerald-200">
          All Choices Complete
        </h3>
        <p className="text-xs text-emerald-300/80">
          This character has no pending features, subclasses, or ability score choices.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {completed.map(slot => <CompletedSlot key={character.id + slot.key} slotKey={slot.key} label={slot.label} character={character} api={api} feats={feats} />)}
      {pendingChoices.map((choice) => (
        <PendingChoiceCard
          key={choice.id}
          choice={choice}
          character={character}
          api={api}
          feats={feats}
          subclassesByClass={subclassesByClass}
          speciesList={speciesList}
          backgroundList={backgroundList}
          classList={classList}
        />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tab 3: Manual Overrides (state.customOverrides)
// ---------------------------------------------------------------------------

interface OverridesTabProps {
  character: CharacterRecord;
  autoSheet: ComputedCharacterSheet;
  api: ActiveCharacterApi;
}

function QuickEditOverridesTab({
  character,
  autoSheet,
  api,
}: OverridesTabProps): React.JSX.Element {
  const [drafts, setDrafts] = React.useState<Record<string, string>>({});

  React.useEffect(() => {
    const next: Record<string, string> = {};
    for (const row of OVERRIDE_ROWS) {
      const existing = character.state.customOverrides[row.key];
      next[row.key] = existing !== undefined ? String(existing) : '';
    }
    setDrafts(next);
  }, [character.id, character.state.customOverrides]);

  const handleSaveOverride = async (key: OverrideKey): Promise<void> => {
    const raw = (drafts[key] ?? '').trim();
    if (!raw) {
      await handleResetOverride(key);
      return;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;
    const rounded = Math.trunc(parsed);

    await api.updateState((prev) => ({
      ...prev,
      customOverrides: {
        ...prev.customOverrides,
        [key]: rounded,
      },
    }));
  };

  const handleResetOverride = async (key: OverrideKey): Promise<void> => {
    await api.updateState((prev) => {
      const nextOverrides = { ...prev.customOverrides };
      delete nextOverrides[key];
      return {
        ...prev,
        customOverrides: nextOverrides,
      };
    });
    setDrafts((prev) => ({ ...prev, [key]: '' }));
  };

  return (
    <div className="space-y-2.5">
      <p className="text-xs text-muted-foreground">
        Manual overrides replace automatic calculations. Tap × to restore automatic calculation.
      </p>

      {OVERRIDE_ROWS.map((row) => {
        const autoValue = row.getAutoValue(autoSheet);
        const currentOverride = character.state.customOverrides[row.key];
        const hasOverride = currentOverride !== undefined;
        const inputVal = drafts[row.key] ?? '';
        const parsedInput = inputVal.trim() !== '' ? Number(inputVal.trim()) : null;
        const isDirty =
          parsedInput !== null &&
          Number.isFinite(parsedInput) &&
          Math.trunc(parsedInput) !== currentOverride;

        return (
          <div
            key={row.key}
            className={cn(
              'fantasy-card flex flex-col gap-2 rounded-[3px] p-3 sm:flex-row sm:items-center sm:justify-between',
              hasOverride && 'border-[var(--fantasy-accent)]/70',
            )}
          >
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-foreground">{row.label}</span>
                {hasOverride ? (
                  <Badge variant="edition2024" className="text-[10px]">
                    Override
                  </Badge>
                ) : null}
              </div>
              <div className="text-xs text-muted-foreground">
                Auto:{' '}
                <span className="font-mono font-semibold text-foreground">
                  {autoValue !== null ? autoValue : '—'}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <Input
                type="number"
                inputMode="numeric"
                aria-label={`Override: ${row.label}`}
                value={inputVal}
                placeholder={autoValue !== null ? String(autoValue) : '—'}
                onChange={(e) =>
                  setDrafts((prev) => ({ ...prev, [row.key]: e.target.value }))
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleSaveOverride(row.key);
                  }
                }}
                className="w-24 text-base font-mono"
              />
              <Button
                type="button"
                variant={isDirty ? 'default' : 'outline'}
                disabled={!isDirty}
                onClick={() => void handleSaveOverride(row.key)}
                className="min-h-[44px] px-3 text-xs"
              >
                Save
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={!hasOverride}
                aria-label={`Reset override ${row.label}`}
                onClick={() => void handleResetOverride(row.key)}
                className="min-h-[44px] min-w-[44px] shrink-0 text-muted-foreground hover:text-red-400 disabled:opacity-30"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tab 4: Homebrew (custom.features & custom.modifiers)
// ---------------------------------------------------------------------------

interface HomebrewTabProps {
  character: CharacterRecord;
}

function QuickEditHomebrewTab({ character }: HomebrewTabProps): React.JSX.Element {
  // Feature form
  const [featureName, setFeatureName] = React.useState('');
  const [featureSource, setFeatureSource] = React.useState('');
  const [featureDesc, setFeatureDesc] = React.useState('');

  // Modifier form
  const [modTarget, setModTarget] = React.useState<HomebrewTarget>('ac');
  const [modOp, setModOp] = React.useState<HomebrewOperation>('add');
  const [modValue, setModValue] = React.useState('1');
  const [modSource, setModSource] = React.useState('');

  const handleAddFeature = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    const name = featureName.trim();
    if (!name) return;

    const newFeature: CustomFeature = {
      id: generateCustomId('cfeat'),
      name,
      ...(featureSource.trim() ? { sourceLabel: featureSource.trim() } : {}),
      entries: featureDesc.trim() ? [featureDesc.trim()] : [],
    };

    await mutateCharacterInDb(character.id, (prev) => ({
      ...prev,
      custom: {
        ...prev.custom,
        features: [...prev.custom.features, newFeature],
      },
    }));

    setFeatureName('');
    setFeatureSource('');
    setFeatureDesc('');
  };

  const handleDeleteFeature = async (featureId: string): Promise<void> => {
    await mutateCharacterInDb(character.id, (prev) => ({
      ...prev,
      custom: {
        ...prev.custom,
        features: prev.custom.features.filter((f) => f.id !== featureId),
      },
    }));
  };

  const handleAddModifier = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    const parsedValue = Number(modValue.trim());
    if (!Number.isFinite(parsedValue)) return;

    const newMod: StatModifier = {
      id: generateCustomId('cmod'),
      target: modTarget,
      operation: modOp,
      value: Math.trunc(parsedValue),
      sourceLabel: modSource.trim() || 'Homebrew',
    };

    await mutateCharacterInDb(character.id, (prev) => ({
      ...prev,
      custom: {
        ...prev.custom,
        modifiers: [...prev.custom.modifiers, newMod],
      },
    }));

    setModValue('1');
    setModSource('');
  };

  const handleDeleteModifier = async (modId: string): Promise<void> => {
    await mutateCharacterInDb(character.id, (prev) => ({
      ...prev,
      custom: {
        ...prev.custom,
        modifiers: prev.custom.modifiers.filter((m) => m.id !== modId),
      },
    }));
  };

  return (
    <div className="space-y-5">
      {/* Custom Modifiers */}
      <section className="fantasy-card space-y-3 rounded-[3px] p-3">
        <div className="flex items-center justify-between">
          <h3 className="font-fantasy text-xs font-semibold uppercase tracking-wider text-[var(--fantasy-gold)]">
            Custom Modifiers ({character.custom.modifiers.length})
          </h3>
          <Sparkles className="h-4 w-4 text-[var(--fantasy-gold)]" />
        </div>

        {character.custom.modifiers.length > 0 ? (
          <div className="space-y-2">
            {character.custom.modifiers.map((mod) => (
              <div
                key={mod.id}
                className="flex items-center justify-between gap-2 rounded-[2px] border border-[var(--fantasy-border-outer)]/70 bg-background/50 px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-foreground">
                    {mod.sourceLabel}
                  </div>
                  <div className="font-mono text-xs text-[var(--fantasy-gold)]">
                    {mod.target} • {mod.operation} {mod.value ?? ''}
                  </div>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Delete modifier ${mod.sourceLabel}`}
                  onClick={() => void handleDeleteModifier(mod.id)}
                  className="min-h-[44px] min-w-[44px] shrink-0 text-muted-foreground hover:text-red-400"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">No custom modifiers yet.</p>
        )}

        <form onSubmit={(e) => void handleAddModifier(e)} className="space-y-2 border-t border-[var(--fantasy-border-outer)]/60 pt-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <select
              aria-label="Modifier target"
              value={modTarget}
              onChange={(e) => setModTarget(e.target.value as HomebrewTarget)}
              className="min-h-[44px] w-full rounded-[2px] border border-[var(--fantasy-border-outer)] bg-background/80 px-3 py-2 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {HOMEBREW_TARGET_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Modifier operation"
              value={modOp}
              onChange={(e) => setModOp(e.target.value as HomebrewOperation)}
              className="min-h-[44px] w-full rounded-[2px] border border-[var(--fantasy-border-outer)] bg-background/80 px-3 py-2 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {HOMEBREW_OPERATION_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Input
              type="number"
              inputMode="numeric"
              aria-label="Modifier value"
              value={modValue}
              onChange={(e) => setModValue(e.target.value)}
              placeholder="Value"
              className="text-base font-mono"
            />
            <Input
              aria-label="Modifier source"
              value={modSource}
              onChange={(e) => setModSource(e.target.value)}
              placeholder="Source (e.g. Blessing)"
              className="text-base sm:col-span-2"
            />
          </div>

          <Button
            type="submit"
            variant="outline"
            disabled={!modValue.trim() || !Number.isFinite(Number(modValue.trim()))}
            className="min-h-[44px] w-full gap-1.5"
          >
            <Plus className="h-4 w-4" />
            <span>Add Modifier</span>
          </Button>
        </form>
      </section>

      {/* Custom Features */}
      <section className="fantasy-card space-y-3 rounded-[3px] p-3">
        <h3 className="font-fantasy text-xs font-semibold uppercase tracking-wider text-[var(--fantasy-gold)]">
          Custom Features ({character.custom.features.length})
        </h3>

        {character.custom.features.length > 0 ? (
          <div className="space-y-2">
            {character.custom.features.map((feat) => (
              <div
                key={feat.id}
                className="flex items-start justify-between gap-2 rounded-[2px] border border-[var(--fantasy-border-outer)]/70 bg-background/50 px-3 py-2"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-semibold text-foreground">{feat.name}</span>
                    {feat.sourceLabel ? (
                      <Badge variant="outline">{feat.sourceLabel}</Badge>
                    ) : null}
                  </div>
                  {typeof feat.entries[0] === 'string' && feat.entries[0] ? (
                    <p className="text-xs text-muted-foreground">{feat.entries[0]}</p>
                  ) : null}
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Delete feature ${feat.name}`}
                  onClick={() => void handleDeleteFeature(feat.id)}
                  className="min-h-[44px] min-w-[44px] shrink-0 text-muted-foreground hover:text-red-400"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">No custom features yet.</p>
        )}

        <form onSubmit={(e) => void handleAddFeature(e)} className="space-y-2 border-t border-[var(--fantasy-border-outer)]/60 pt-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Input
              aria-label="Feature name"
              value={featureName}
              onChange={(e) => setFeatureName(e.target.value)}
              placeholder="Feature name *"
              className="text-base"
            />
            <Input
              aria-label="Feature source"
              value={featureSource}
              onChange={(e) => setFeatureSource(e.target.value)}
              placeholder="Source (optional)"
              className="text-base"
            />
          </div>
          <textarea
            aria-label="Feature description"
            value={featureDesc}
            onChange={(e) => setFeatureDesc(e.target.value)}
            placeholder="Feature description..."
            rows={3}
            className="w-full rounded-[2px] border border-[var(--fantasy-border-outer)] bg-background/80 px-3 py-2 text-base text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <Button
            type="submit"
            variant="outline"
            disabled={!featureName.trim()}
            className="min-h-[44px] w-full gap-1.5"
          >
            <Plus className="h-4 w-4" />
            <span>Add Feature</span>
          </Button>
        </form>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main QuickEditSheet Component
// ---------------------------------------------------------------------------

export function QuickEditSheet({
  open,
  onOpenChange,
  api,
}: QuickEditSheetProps): React.JSX.Element {
  const { character, ctx, sheet, pendingChoices } = api;
  const [activeTab, setActiveTab] = React.useState<QuickEditTab>('basic');

  const autoSheet = React.useMemo(() => {
    if (!character) return null;
    if (Object.keys(character.state.customOverrides).length === 0) {
      return sheet;
    }
    return computeCharacterSheet(
      {
        ...character,
        state: {
          ...character.state,
          customOverrides: {},
        },
      },
      ctx,
    );
  }, [character, ctx, sheet]);

  const tabs: { id: QuickEditTab; label: string; count?: number }[] = [
    { id: 'basic', label: 'Basic' },
    {
      id: 'choices',
      label: 'Choices',
      count: pendingChoices.length > 0 ? pendingChoices.length : undefined,
    },
    { id: 'overrides', label: 'Overrides' },
    { id: 'homebrew', label: 'Homebrew' },
  ];

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="h-[90dvh] md:h-[84dvh] md:max-h-[84dvh]">
        <DrawerHeader>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2">
                <Pencil className="h-5 w-5 text-[var(--fantasy-gold)]" />
                <DrawerTitle>Quick Edit</DrawerTitle>
              </div>
              <DrawerDescription className="truncate">
                {character ? character.name : 'No character selected'}
              </DrawerDescription>
            </div>

            <DrawerClose asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close Quick Edit"
                className="min-h-[44px] min-w-[44px] shrink-0 text-muted-foreground hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </Button>
            </DrawerClose>
          </div>

          <div
            role="tablist"
            aria-label="Quick Edit sections"
            className="mt-2 grid grid-cols-4 gap-1.5"
          >
            {tabs.map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    'font-fantasy flex min-h-[44px] items-center justify-center gap-1 rounded-[2px] border px-1.5 text-xs font-bold uppercase tracking-wider transition-colors touch-manipulation',
                    selected
                      ? 'border-[var(--fantasy-accent)] bg-[var(--fantasy-btn-mid)] text-[var(--fantasy-btn-text)] shadow-[inset_0_1px_0_rgba(255,244,214,0.18)]'
                      : 'border-[var(--fantasy-border-outer)] bg-[var(--fantasy-surface)]/70 text-[var(--fantasy-muted)] hover:text-foreground',
                  )}
                >
                  <span className="truncate">{tab.label}</span>
                  {tab.count !== undefined ? (
                    <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-[2px] bg-red-600 px-1 font-mono text-[10px] font-bold text-white">
                      {tab.count}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </DrawerHeader>

        <DrawerBody>
          {!character || !sheet || !autoSheet ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
              <AlertTriangle className="h-7 w-7 text-[var(--fantasy-gold)]" />
              <p className="text-sm text-muted-foreground">No active character to edit.</p>
            </div>
          ) : activeTab === 'basic' ? (
            <QuickEditBasicTab character={character} sheet={sheet} api={api} />
          ) : activeTab === 'choices' ? (
            <QuickEditChoicesTab
              character={character}
              pendingChoices={pendingChoices}
              api={api}
            />
          ) : activeTab === 'overrides' ? (
            <QuickEditOverridesTab
              character={character}
              autoSheet={autoSheet}
              api={api}
            />
          ) : (
            <QuickEditHomebrewTab character={character} />
          )}
        </DrawerBody>

        <DrawerFooter className="pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <DrawerClose asChild>
            <Button type="button" variant="secondary" className="min-h-[44px] w-full">
              Done
            </Button>
          </DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
