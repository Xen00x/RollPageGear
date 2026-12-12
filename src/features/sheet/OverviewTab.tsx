import * as React from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Flame,
  Heart,
  HeartPulse,
  Info,
  Languages,
  NotebookPen,
  Pencil,
  Shield,
  Skull,
  Sparkles,
  Swords,
  TrendingUp,
  Wind,
  X,
  Zap,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  ABILITY_KEYS,
  SKILL_KEYS,
  type AbilityKey,
  type CharacterNotes,
  type SkillKey,
} from '@/db/schemas';
import {
  ABILITY_LABELS,
  SKILL_LABELS,
  TOGGLE_DEFINITIONS,
  type ToggleId,
} from '@/engine/constants';
import type { BreakdownItem } from '@/engine/modifierPipeline';
import { QuickRollModeToggle } from '@/features/dice/QuickRollModeToggle';
import { useRollStore } from '@/features/dice/rollStore';
import { ConditionsSheet } from '@/features/sheet/ConditionsSheet';
import { ClassResourceTracker } from '@/features/sheet/ClassResourceTracker';
import { EmptyCharacterState } from '@/features/sheet/EmptyCharacterState';
import { HpManagerSheet } from '@/features/sheet/HpManagerSheet';
import { RestSheet } from '@/features/sheet/RestSheet';
import { StatBreakdownSheet } from '@/features/sheet/StatBreakdownSheet';
import type { ActiveCharacterApi } from '@/features/sheet/useActiveCharacter';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/store/appStore';

export interface OverviewTabProps {
  api: ActiveCharacterApi;
}

const ABILITY_SHORT: Record<AbilityKey, string> = {
  str: 'STR',
  dex: 'DEX',
  con: 'CON',
  int: 'INT',
  wis: 'WIS',
  cha: 'CHA',
};

const CONDITION_LABELS: Record<string, string> = {
  blinded: 'Blinded',
  charmed: 'Charmed',
  deafened: 'Deafened',
  frightened: 'Frightened',
  grappled: 'Grappled',
  incapacitated: 'Incapacitated',
  invisible: 'Invisible',
  paralyzed: 'Paralyzed',
  petrified: 'Petrified',
  poisoned: 'Poisoned',
  prone: 'Prone',
  restrained: 'Restrained',
  stunned: 'Stunned',
  unconscious: 'Unconscious',
};

const FEATURED_TOGGLE_IDS: readonly ToggleId[] = [
  'shield_spell',
  'bless',
  'mage_armor',
  'two_handed',
  'haste',
  'rage',
];

function formatMod(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`;
}

function formatEntitySlugFallback(slug: string): string {
  const cleaned = slug
    .replace(/_(?:[a-z0-9-]+_)?(x?phb|dmg|xdmg|tce|xge|bmt|ftd|idrotf)$/i, '')
    .replace(/_/g, ' ')
    .replace(/-/g, ' ')
    .trim();
  if (!cleaned) return slug;
  return cleaned.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function resolveAdvantageOverride(
  advantage: boolean,
  disadvantage: boolean,
): 'advantage' | 'disadvantage' | undefined {
  if (advantage && !disadvantage) return 'advantage';
  if (disadvantage && !advantage) return 'disadvantage';
  return undefined;
}

interface BreakdownState {
  title: string;
  totalLabel: string;
  sources: BreakdownItem[];
}

function ProficiencyDot({
  level,
}: {
  level: 'none' | 'half' | 'proficient' | 'expertise';
}): React.JSX.Element {
  if (level === 'expertise') {
    return (
      <span
        aria-hidden="true"
        className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 border-[var(--fantasy-gold)] bg-[var(--fantasy-accent-glow)]"
      >
        <span className="h-2 w-2 rounded-full bg-[var(--fantasy-gold)]" />
      </span>
    );
  }
  if (level === 'proficient') {
    return (
      <span
        aria-hidden="true"
        className="h-3.5 w-3.5 shrink-0 rounded-full border border-[var(--fantasy-gold)] bg-[var(--fantasy-accent)] shadow-[0_0_6px_var(--fantasy-accent-glow)]"
      />
    );
  }
  if (level === 'half') {
    return (
      <span
        aria-hidden="true"
        className="relative h-3.5 w-3.5 shrink-0 overflow-hidden rounded-full border border-[var(--fantasy-gold)]/85 bg-black/50"
      >
        <span className="absolute inset-y-0 left-0 w-1/2 bg-[var(--fantasy-gold)]" />
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className="h-3.5 w-3.5 shrink-0 rounded-full border border-[var(--fantasy-border-outer)] bg-transparent"
    />
  );
}

function ShieldAcEmblem({
  ac,
  stealthDisadvantage,
  onClick,
}: {
  ac: number;
  stealthDisadvantage: boolean;
  onClick: () => void;
}): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`AC ${ac}${stealthDisadvantage ? ' Stealth Dis.' : ''} — View Armor Class breakdown`}
      className="group flex min-h-[100px] w-[88px] shrink-0 flex-col items-center justify-center gap-1 transition-transform active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)] touch-manipulation"
    >
      <div className="relative flex items-center justify-center">
        <svg
          viewBox="0 0 100 116"
          aria-hidden="true"
          className="h-[92px] w-[80px] drop-shadow-[0_6px_14px_rgba(0,0,0,0.65)] transition-transform group-hover:scale-[1.03]"
        >
          <defs>
            <linearGradient id="acShieldFill" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="var(--fantasy-card-top)" />
              <stop offset="100%" stopColor="var(--fantasy-card-bottom)" />
            </linearGradient>
          </defs>
          <path
            d="M50 4 L92 18 V54 C92 82 72 102 50 112 C28 102 8 82 8 54 V18 Z"
            fill="url(#acShieldFill)"
            stroke="var(--fantasy-gold)"
            strokeWidth="3.5"
          />
          <path
            d="M50 10 L86 22 V53 C86 77 69 95 50 105 C31 95 14 77 14 53 V22 Z"
            fill="none"
            stroke="var(--fantasy-accent)"
            strokeWidth="1.75"
            strokeOpacity="0.85"
          />
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center pb-1.5">
          <span className="text-[10px] font-bold uppercase tracking-widest text-[var(--fantasy-muted)]">
            AC
          </span>
          <span className="font-fantasy text-2xl font-extrabold leading-none text-[var(--fantasy-gold)]">
            {ac}
          </span>
        </div>
      </div>
      {stealthDisadvantage ? (
        <span className="whitespace-nowrap rounded-[2px] border border-amber-500/45 bg-amber-950/60 px-1.5 py-0.5 text-[9px] font-bold uppercase leading-none tracking-wider text-amber-200">
          Stealth Dis.
        </span>
      ) : null}
    </button>
  );
}

export function OverviewTab({ api }: OverviewTabProps): React.JSX.Element {
  const setLevelUpOpen = useAppStore((s) => s.setLevelUpOpen);
  const setQuickEditOpen = useAppStore((s) => s.setQuickEditOpen);
  const openEntityByReference = useAppStore((s) => s.openEntityByReference);

  const [hpSheetOpen, setHpSheetOpen] = React.useState(false);
  const [hpSheetMode, setHpSheetMode] = React.useState<'heal' | 'damage' | null>(null);
  const [restSheetOpen, setRestSheetOpen] = React.useState(false);
  const [conditionsSheetOpen, setConditionsSheetOpen] = React.useState(false);
  const [breakdown, setBreakdown] = React.useState<BreakdownState | null>(null);
  const [skillFilter, setSkillFilter] = React.useState<'all' | 'proficient'>('all');
  const [showAllToggles, setShowAllToggles] = React.useState(false);
  const [notesExpanded, setNotesExpanded] = React.useState(false);
  const [notesDraft, setNotesDraft] = React.useState<CharacterNotes>({});
  const [notesSavedHint, setNotesSavedHint] = React.useState(false);

  const { character, characters, ctx, sheet, pendingChoices, isLoading } = api;

  React.useEffect(() => {
    setNotesDraft(character?.notes ?? {});
  }, [character?.id, character?.notes]);

  const openHpManager = (mode: 'heal' | 'damage' | null): void => {
    setHpSheetMode(mode);
    setHpSheetOpen(true);
  };

  const handleSaveNotesField = async (
    field: keyof CharacterNotes,
    value: string,
  ): Promise<void> => {
    if (!api.updateNotes) return;
    if ((character?.notes?.[field] ?? '') === value) return;
    await api.updateNotes({ [field]: value });
    setNotesSavedHint(true);
    window.setTimeout(() => setNotesSavedHint(false), 1800);
  };

  if (!character || !sheet) {
    return (
      <EmptyCharacterState
        isLoading={isLoading}
        loadingTitle="Loading Character..."
        loadingDescription="Calculating ability scores and compendium traits."
        hasCharacters={characters.length > 0}
      />
    );
  }

  const classSummary =
    character.choices.classes
      .map((entry) => {
        const clsName =
          ctx.classes[entry.classId]?.name ?? formatEntitySlugFallback(entry.classId);
        const subDef = entry.subclassId
          ? ctx.subclasses[entry.subclassId]
          : undefined;
        const subName = entry.subclassId
          ? subDef?.name ??
            subDef?.shortName ??
            formatEntitySlugFallback(entry.subclassId)
          : undefined;
        const levelSuffix =
          character.choices.classes.length > 1 ? ` ${entry.level}` : '';
        return subName
          ? `${clsName}${levelSuffix} (${subName})`
          : `${clsName}${levelSuffix}`;
      })
      .join(' / ') || 'No Class';

  const speciesLabel =
    ctx.species?.name ??
    (character.choices.speciesId
      ? formatEntitySlugFallback(character.choices.speciesId)
      : null);

  const heroSubtitle = [
    `Lv. ${sheet.totalLevel}`,
    classSummary,
    speciesLabel,
    character.edition,
  ]
    .filter((part): part is string => Boolean(part && part.trim().length > 0))
    .join(' • ');

  const currentHp = character.state.currentHp;
  const maxHp = sheet.maxHp.value;
  const tempHp = character.state.tempHp;
  const hpPct =
    maxHp > 0 ? Math.max(0, Math.min(100, Math.round((currentHp / maxHp) * 100))) : 0;

  const hasRecoverableOnRest =
    currentHp < maxHp ||
    sheet.spellcasting.slots.some((slot) => slot.used > 0) ||
    (sheet.spellcasting.pactSlots !== null && sheet.spellcasting.pactSlots.used > 0) ||
    sheet.resources.some((res) => res.used > 0) ||
    sheet.hitDice.some((hd) => hd.used > 0) ||
    sheet.exhaustionLevel > 0;

  const activeToggleSet = new Set(character.state.activeToggles);
  const visibleToggles = showAllToggles
    ? Object.values(TOGGLE_DEFINITIONS)
    : Object.values(TOGGLE_DEFINITIONS).filter(
        (t) => FEATURED_TOGGLE_IDS.includes(t.id) || activeToggleSet.has(t.id),
      );

  const conditionChips = sheet.activeConditions.filter(
    (c) => !c.trim().toLowerCase().startsWith('exhaustion'),
  );

  const displayedSkills: SkillKey[] =
    skillFilter === 'proficient'
      ? SKILL_KEYS.filter((sk) => sheet.skills[sk].proficiencyLevel !== 'none')
      : [...SKILL_KEYS];

  const handleRollAbility = (ab: AbilityKey): void => {
    const ability = sheet.abilities[ab];
    const guidanceRoll = activeToggleSet.has('guidance')
      ? Math.floor(Math.random() * 4) + 1
      : 0;
    useRollStore.getState().rollCheckAction({
      label:
        guidanceRoll > 0
          ? `${ABILITY_LABELS[ab]} (+${guidanceRoll} Guidance)`
          : ABILITY_LABELS[ab],
      bonus: ability.checkBonus + guidanceRoll,
      advantageMode: resolveAdvantageOverride(
        Boolean(ability.checkAdvantage),
        ability.checkDisadvantage,
      ),
      characterId: character.id,
    });
  };

  const handleRollSave = (ab: AbilityKey): void => {
    const save = sheet.saves[ab];
    const blessRoll = activeToggleSet.has('bless')
      ? Math.floor(Math.random() * 4) + 1
      : 0;
    useRollStore.getState().rollCheckAction({
      label:
        blessRoll > 0
          ? `${ABILITY_LABELS[ab]} Save (+${blessRoll} Bless)`
          : `${ABILITY_LABELS[ab]} Save`,
      bonus: save.bonus + blessRoll,
      advantageMode: resolveAdvantageOverride(save.advantage, save.disadvantage),
      characterId: character.id,
    });
  };

  const handleRollInitiative = (): void => {
    useRollStore.getState().rollCheckAction({
      label: 'Initiative',
      bonus: sheet.initiative.bonus,
      advantageMode: resolveAdvantageOverride(
        sheet.initiative.advantage,
        Boolean(sheet.initiative.disadvantage),
      ),
      characterId: character.id,
    });
  };

  const handleRollSkill = (sk: SkillKey): void => {
    const skill = sheet.skills[sk];
    const guidanceRoll = activeToggleSet.has('guidance')
      ? Math.floor(Math.random() * 4) + 1
      : 0;
    useRollStore.getState().rollCheckAction({
      label:
        guidanceRoll > 0
          ? `${SKILL_LABELS[sk]} (+${guidanceRoll} Guidance)`
          : SKILL_LABELS[sk],
      bonus: skill.bonus + guidanceRoll,
      advantageMode: resolveAdvantageOverride(skill.advantage, skill.disadvantage),
      minRoll: skill.minRoll,
      characterId: character.id,
    });
  };

  const handleOpenConditionRule = (rawKey: string): void => {
    const normalized = rawKey.trim().toLowerCase();
    const labelEn = CONDITION_LABELS[normalized] ?? rawKey;
    void openEntityByReference(
      {
        kind: 'condition',
        name: labelEn,
        displayText: labelEn,
      },
      character.edition,
    );
  };

  const hasProficiencies =
    sheet.proficiencies.armor.length > 0 ||
    sheet.proficiencies.weapons.length > 0 ||
    sheet.proficiencies.tools.length > 0 ||
    sheet.proficiencies.languages.length > 0;

  const concentratingSpell = character.state.turnState?.concentratingSpell ?? null;
  const saveDefenseNotes = Array.from(
    new Set(ABILITY_KEYS.flatMap((ab) => sheet.saves[ab].notes)),
  );
  const hasDefensesCard =
    sheet.resistances.length > 0 ||
    sheet.immunities.length > 0 ||
    saveDefenseNotes.length > 0 ||
    Boolean(sheet.armorClass.wearingNonProficientArmor);
  const hasAnyNotes = Object.values(notesDraft).some(
    (v) => typeof v === 'string' && v.trim().length > 0,
  );

  return (
    <div className="space-y-4">
      {/* Compact Hero Banner */}
      <Card className="rounded-[3px]">
        <CardContent className="space-y-2 p-3">
          <div className="flex items-start justify-between gap-2.5">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <h2 className="font-display font-fantasy truncate text-xl font-bold tracking-wide text-[var(--fantasy-gold)]">
                  {character.name}
                </h2>
                {character.isDraft ? (
                  <Badge variant="edition2024" className="text-[10px]">
                    Draft
                  </Badge>
                ) : null}
                <Badge
                  variant={sheet.rulesMode === 'strict' ? 'outline' : 'feat'}
                  className="text-[10px]"
                >
                  {sheet.rulesMode === 'strict'
                    ? 'Strict RAW'
                    : sheet.rulesMode === 'campaign'
                      ? 'Campaign'
                      : 'Homebrew'}
                </Badge>
              </div>
              <p className="text-xs font-medium leading-snug text-[var(--fantasy-muted)]">
                {heroSubtitle}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                type="button"
                disabled={sheet.totalLevel >= 20}
                onClick={() => setLevelUpOpen(true)}
                className="fantasy-btn-primary min-h-[40px] gap-1 rounded-[2px] px-2.5 text-xs font-bold disabled:opacity-45"
              >
                <TrendingUp className="h-3.5 w-3.5 shrink-0" />
                <span>Lv +1</span>
              </Button>

              <Button
                type="button"
                variant="secondary"
                onClick={() => setQuickEditOpen(true)}
                className="fantasy-btn-iron min-h-[40px] gap-1 rounded-[2px] px-2.5 text-xs font-bold"
              >
                <Pencil className="h-3.5 w-3.5 shrink-0" />
                <span>Edit</span>
              </Button>
            </div>
          </div>

          {pendingChoices.length > 0 ? (
            <button
              type="button"
              onClick={() => setQuickEditOpen(true)}
              className="flex w-full items-center justify-between gap-2 rounded-[2px] border border-red-500/45 bg-red-950/45 px-2.5 py-1.5 text-xs font-semibold text-red-200 transition-colors hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)] touch-manipulation"
            >
              <span className="inline-flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-300" />
                <span>Pending choices: {pendingChoices.length}</span>
              </span>
              <span className="text-[11px] text-red-300/90">
                Resolve →<span className="sr-only"> Open Quick Edit</span>
              </span>
            </button>
          ) : null}
        </CardContent>
      </Card>

      {/* Responsive Sheet Body: 1 column on phones, 2 balanced columns on landscape tablets & desktop PCs */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start lg:gap-5">
        <div className="space-y-4 lg:col-span-7">
          {/* Combat Vitals Card */}
      <section aria-label="Combat Vitals">
        <div className="fantasy-card space-y-3 rounded-[3px] p-3.5">
          <div className="flex items-center gap-3">
            <ShieldAcEmblem
              ac={sheet.armorClass.value}
              stealthDisadvantage={sheet.armorClass.stealthDisadvantage}
              onClick={() =>
                setBreakdown({
                  title: 'Armor Class (AC)',
                  totalLabel: `AC ${sheet.armorClass.value}`,
                  sources: sheet.armorClass.sources,
                })
              }
            />

            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex items-start justify-between gap-1.5">
                <button
                  type="button"
                  onClick={() => openHpManager(null)}
                  className="min-w-0 flex-1 rounded-[2px] px-1 py-0.5 text-left transition-colors hover:bg-white/5 touch-manipulation"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5">
                      <Heart className="h-4 w-4 text-red-400" />
                      <span className="font-fantasy text-xs font-bold uppercase tracking-wider text-[var(--fantasy-gold)]">
                        Hit Points
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {tempHp > 0 ? (
                        <Badge variant="edition2014" className="font-mono">
                          +{tempHp} Temp
                        </Badge>
                      ) : null}
                      <span className="font-mono text-lg font-extrabold text-foreground">
                        {currentHp}
                        <span className="text-sm font-normal text-[var(--fantasy-muted)]">
                          {' '}
                          / {maxHp}
                        </span>
                      </span>
                      <span className="sr-only"> — Open HP Manager</span>
                    </div>
                  </div>

                  <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full border border-black/50 bg-black/50">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#7f1d1d] via-[#b92b27] to-[#ef4444] transition-all duration-200"
                      style={{ width: `${hpPct}%` }}
                    />
                  </div>
                </button>

                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Max HP Breakdown"
                  onClick={() =>
                    setBreakdown({
                      title: 'Maximum Hit Points',
                      totalLabel: `${maxHp} HP`,
                      sources: sheet.maxHp.sources,
                    })
                  }
                  className="h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 text-[var(--fantasy-muted)] hover:text-[var(--fantasy-gold)]"
                >
                  <Info className="h-4 w-4" />
                </Button>
              </div>

              {currentHp === 0 || sheet.lifeStatus === 'dead' ? (
                <button
                  type="button"
                  onClick={() => openHpManager(null)}
                  className="font-fantasy flex w-full items-center justify-center gap-1.5 rounded-[2px] border border-red-500/60 bg-red-950/60 px-2.5 py-1.5 text-xs font-bold uppercase tracking-wider text-red-200"
                >
                  <Skull className="h-3.5 w-3.5" />
                  <span>
                    {sheet.lifeStatus === 'dead'
                      ? 'Dead — Open HP Manager'
                      : sheet.lifeStatus === 'stable'
                        ? 'Stable (0 HP) — Death Saves: 3 Succ'
                        : `Dying — Death Saves: ${character.state.deathSaves.successes} Succ / ${character.state.deathSaves.failures} Fail`}
                  </span>
                </button>
              ) : null}

              {concentratingSpell ? (
                <div className="flex items-center justify-between gap-2 rounded-[2px] border border-violet-500/55 bg-violet-950/45 px-2.5 py-1 text-xs text-violet-100">
                  <button
                    type="button"
                    onClick={() =>
                      void openEntityByReference(
                        {
                          kind: 'spell',
                          name: concentratingSpell,
                          displayText: concentratingSpell,
                        },
                        character.edition,
                      )
                    }
                    className="inline-flex min-w-0 flex-1 items-center gap-1.5 text-left hover:underline"
                  >
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-violet-300" />
                    <span className="truncate">
                      Conc: <strong>{concentratingSpell}</strong>
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label="Drop Concentration"
                    onClick={() => void api.updateTurnState?.({ concentratingSpell: null })}
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[2px] text-violet-200 hover:bg-white/10"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : null}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => openHpManager('heal')}
                  className="fantasy-btn-primary inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-[2px] px-2.5 text-xs font-bold transition-all active:scale-[0.98]"
                >
                  <HeartPulse className="h-3.5 w-3.5" />
                  <span>Heal</span>
                </button>
                <button
                  type="button"
                  onClick={() => openHpManager('damage')}
                  className="fantasy-btn-danger inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-[2px] px-2.5 text-xs font-bold transition-all active:scale-[0.98]"
                >
                  <Swords className="h-3.5 w-3.5" />
                  <span>Damage</span>
                </button>
              </div>
            </div>
          </div>

          {/* 5-Item Compact Vitals Row: Init, Speed, Prof, Insp, Rest */}
          <div className="grid grid-cols-5 gap-1.5 border-t border-[var(--fantasy-border-outer)]/70 pt-2.5">
            <button
              type="button"
              onClick={handleRollInitiative}
              className="flex min-h-[56px] flex-col items-center justify-center gap-0.5 rounded-[2px] border border-[var(--fantasy-border-outer)] bg-black/30 px-1 py-1.5 text-center transition-colors hover:border-[var(--fantasy-accent)] active:scale-[0.97] touch-manipulation"
            >
              <span className="flex items-center gap-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--fantasy-muted)]">
                <Zap className="h-3 w-3 text-[var(--fantasy-gold)]" />
                Init
              </span>
              <span className="font-fantasy flex items-center gap-1 text-base font-extrabold leading-none text-[var(--fantasy-gold)]">
                <span>{formatMod(sheet.initiative.bonus)}</span>
                {sheet.initiative.advantage && !sheet.initiative.disadvantage ? (
                  <span className="rounded bg-emerald-500/20 px-1 py-0.5 font-mono text-[9px] font-bold text-emerald-300">
                    ADV
                  </span>
                ) : sheet.initiative.disadvantage && !sheet.initiative.advantage ? (
                  <span className="rounded bg-red-500/20 px-1 py-0.5 font-mono text-[9px] font-bold text-red-300">
                    DIS
                  </span>
                ) : null}
              </span>
              <span className="sr-only"> — Roll Initiative</span>
            </button>

            <button
              type="button"
              onClick={() =>
                setBreakdown({
                  title: 'Walking Speed',
                  totalLabel: `${sheet.speed.walk} ft.`,
                  sources: sheet.speed.sources,
                })
              }
              className="flex min-h-[56px] flex-col items-center justify-center gap-0.5 rounded-[2px] border border-[var(--fantasy-border-outer)] bg-black/30 px-1 py-1.5 text-center transition-colors hover:border-[var(--fantasy-accent)] active:scale-[0.97] touch-manipulation"
            >
              <span className="flex items-center gap-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--fantasy-muted)]">
                <Wind className="h-3 w-3 text-emerald-400" />
                Speed
              </span>
              <span className="font-mono text-sm font-bold leading-none text-foreground">
                {sheet.speed.walk}
                <span className="text-[10px] font-normal text-[var(--fantasy-muted)]">ft</span>
              </span>
              <span className="sr-only"> — View breakdown</span>
            </button>

            <div className="flex min-h-[56px] flex-col items-center justify-center gap-0.5 rounded-[2px] border border-[var(--fantasy-border-outer)] bg-black/30 px-1 py-1.5 text-center">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--fantasy-muted)]">
                Prof
              </span>
              <span className="font-fantasy text-base font-extrabold leading-none text-[var(--fantasy-gold)]">
                +{sheet.proficiencyBonus}
              </span>
            </div>

            <button
              type="button"
              aria-pressed={character.state.heroicInspiration}
              onClick={() => void api.toggleHeroicInspiration?.()}
              className={cn(
                'flex min-h-[56px] flex-col items-center justify-center gap-0.5 rounded-[2px] border px-1 py-1.5 text-center transition-all active:scale-[0.97] touch-manipulation',
                character.state.heroicInspiration
                  ? 'border-[var(--fantasy-gold)] bg-[var(--fantasy-accent-glow)] text-[var(--fantasy-gold)] shadow-[0_0_12px_var(--fantasy-accent-glow)]'
                  : 'border-[var(--fantasy-border-outer)] bg-black/30 text-[var(--fantasy-muted)] hover:border-[var(--fantasy-gold)]/50',
              )}
            >
              <Sparkles
                className={cn(
                  'h-4 w-4',
                  character.state.heroicInspiration
                    ? 'text-[var(--fantasy-gold)]'
                    : 'text-[var(--fantasy-muted)]',
                )}
              />
              <span className="text-[10px] font-bold uppercase tracking-wider">Insp</span>
              <span className="sr-only">
                {' '}— Heroic Inspiration: {character.state.heroicInspiration ? 'Active' : 'Inactive'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setRestSheetOpen(true)}
              title={
                hasRecoverableOnRest
                  ? 'Rest to recover HP, spell slots, or class resources'
                  : 'Short or Long Rest'
              }
              data-rest-needed={hasRecoverableOnRest ? 'true' : 'false'}
              className={cn(
                'fantasy-btn-iron flex min-h-[56px] flex-col items-center justify-center gap-0.5 rounded-[2px] px-1 py-1.5 text-center transition-all active:scale-[0.97] touch-manipulation',
                hasRecoverableOnRest && 'fantasy-btn-rest-ready',
              )}
            >
              <Flame
                className={cn(
                  'h-4 w-4 transition-colors',
                  hasRecoverableOnRest
                    ? 'text-amber-300 drop-shadow-[0_0_6px_rgba(251,191,36,0.7)]'
                    : 'text-[var(--fantasy-gold)]',
                )}
              />
              <span
                className={cn(
                  'text-[10px] font-bold uppercase tracking-wider',
                  hasRecoverableOnRest
                    ? 'text-amber-200'
                    : 'text-[var(--fantasy-gold)]',
                )}
              >
                Rest
              </span>
              <span className="sr-only">
                {' '}— Open Short or Long Rest{hasRecoverableOnRest ? ' (recovery available)' : ''}
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* Class Resources Card */}
      <ClassResourceTracker
        resources={sheet.resources}
        keyPrefix="overview"
        onTogglePip={api.toggleResourceUse}
        onAdjustRemaining={api.adjustResourceRemaining}
      />

      {/* 6 Ability Score Cartouches (3x2 grid) */}
      <section aria-label="Ability Scores" className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
          <h3 className="font-fantasy text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
            Ability Scores (Tap to Roll)
          </h3>
          <QuickRollModeToggle />
        </div>
        <div className="grid grid-cols-3 gap-2 md:grid-cols-6">
          {ABILITY_KEYS.map((ab) => {
            const ability = sheet.abilities[ab];
            return (
              <div
                key={ab}
                className="fantasy-notched relative flex flex-col items-center pb-2.5 pt-1.5"
              >
                <div className="flex w-full items-center justify-between px-2.5">
                  <span className="font-fantasy text-[11px] font-bold uppercase tracking-wider text-[var(--fantasy-gold)]">
                    {ABILITY_SHORT[ab]}
                  </span>
                  <button
                    type="button"
                    aria-label={`${ABILITY_LABELS[ab]} breakdown`}
                    onClick={() =>
                      setBreakdown({
                        title: ABILITY_LABELS[ab],
                        totalLabel: `${ability.score} (${formatMod(ability.modifier)})`,
                        sources: ability.sources,
                      })
                    }
                    className="flex min-h-[44px] min-w-[44px] -mr-2 -mt-1 items-center justify-center rounded-md text-[var(--fantasy-muted)] transition-colors hover:text-[var(--fantasy-gold)] touch-manipulation"
                  >
                    <Info className="h-3.5 w-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => handleRollAbility(ab)}
                  className="flex min-h-[64px] w-full flex-col items-center justify-center gap-1 px-2 transition-colors hover:bg-white/5 active:scale-[0.97] touch-manipulation"
                >
                  <span className="sr-only">Roll {ABILITY_LABELS[ab]} check </span>
                  <span className="font-fantasy text-2xl font-extrabold leading-none text-[var(--fantasy-gold)]">
                    {formatMod(ability.modifier)}
                  </span>
                  <span className="rounded-[2px] border border-[var(--fantasy-border-outer)] bg-black/50 px-3 py-0.5 font-mono text-xs font-bold text-foreground">
                    {ability.score}
                  </span>
                  {ability.checkBonus !== ability.modifier ? (
                    <span className="font-mono text-[10px] font-semibold leading-none text-emerald-300">
                      Chk {formatMod(ability.checkBonus)}
                    </span>
                  ) : null}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Saving Throws (2x3 grid) */}
      <section aria-label="Saving Throws" className="space-y-2">
        <h3 className="font-fantasy px-0.5 text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
          Saving Throws
        </h3>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {ABILITY_KEYS.map((ab) => {
            const save = sheet.saves[ab];
            return (
              <button
                key={`save-${ab}`}
                type="button"
                onClick={() => handleRollSave(ab)}
                className={cn(
                  'fantasy-card flex min-h-[44px] items-center justify-between gap-2 rounded-[3px] px-3 py-2 text-left transition-all active:scale-[0.98] touch-manipulation',
                  save.proficient
                    ? 'border-[var(--fantasy-accent)] bg-[var(--fantasy-accent-glow)]/35'
                    : 'hover:border-[var(--fantasy-gold)]/45',
                )}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <ProficiencyDot level={save.proficient ? 'proficient' : 'none'} />
                  <span className="truncate text-xs font-semibold text-foreground">
                    {ABILITY_LABELS[ab]}
                    <span className="sr-only"> Save</span>
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {save.advantage && !save.disadvantage ? (
                    <span className="text-[10px] font-bold text-emerald-400">ADV</span>
                  ) : null}
                  {save.disadvantage && !save.advantage ? (
                    <span className="text-[10px] font-bold text-red-400">DIS</span>
                  ) : null}
                  <span className="font-mono text-sm font-bold text-[var(--fantasy-gold)]">
                    {formatMod(save.bonus)}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Active Conditions & Combat Toggles (header outside frame for consistency) */}
      <section aria-label="Conditions and Combat Toggles" className="space-y-2">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <div className="flex items-center gap-2">
            <h3 className="font-fantasy text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
              Conditions
            </h3>
            {conditionChips.length > 0 || sheet.exhaustionLevel > 0 ? (
              <Badge variant="destructive">
                {conditionChips.length + (sheet.exhaustionLevel > 0 ? 1 : 0)}
              </Badge>
            ) : null}
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setConditionsSheetOpen(true)}
            className="min-h-[38px] rounded-[2px] px-3 text-xs font-semibold"
          >
            Manage Conditions
          </Button>
        </div>

        <div className="fantasy-card divide-y divide-[var(--fantasy-border-outer)]/60 rounded-[3px]">
          <div className="px-3.5 py-3">
            {conditionChips.length > 0 || sheet.exhaustionLevel > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {sheet.exhaustionLevel > 0 ? (
                  <button
                    type="button"
                    onClick={() => handleOpenConditionRule('Exhaustion')}
                    className="font-fantasy inline-flex min-h-[36px] items-center gap-1.5 rounded-[2px] border border-amber-500/50 bg-amber-950/60 px-2.5 text-xs font-bold uppercase tracking-wider text-amber-200 transition-colors hover:brightness-110 touch-manipulation"
                  >
                    <span>Exhaustion {sheet.exhaustionLevel}</span>
                  </button>
                ) : null}
                {conditionChips.map((condKey) => {
                  const normalized = condKey.trim().toLowerCase();
                  const labelEn = CONDITION_LABELS[normalized] ?? condKey;
                  return (
                    <button
                      key={normalized}
                      type="button"
                      onClick={() => handleOpenConditionRule(condKey)}
                      className="font-fantasy inline-flex min-h-[36px] items-center rounded-[2px] border border-red-500/50 bg-red-950/60 px-2.5 text-xs font-bold uppercase tracking-wider text-red-200 transition-colors hover:brightness-110 touch-manipulation"
                    >
                      {labelEn}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-[var(--fantasy-muted)]">No active conditions.</p>
            )}
          </div>

          {/* Quick Combat Toggles */}
          <div className="space-y-2 px-3.5 py-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-fantasy text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
                <Sparkles className="h-3.5 w-3.5 text-[var(--fantasy-gold)]" />
                <span>Combat Toggles</span>
              </div>
              <button
                type="button"
                onClick={() => setShowAllToggles((prev) => !prev)}
                className="min-h-[36px] px-2 text-xs font-semibold text-[var(--fantasy-gold)] hover:underline touch-manipulation"
              >
                {showAllToggles ? 'Show Fewer' : 'Show All'}
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {visibleToggles.map((toggle) => {
                const active = activeToggleSet.has(toggle.id);
                return (
                  <button
                    key={toggle.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => void api.toggleActiveToggle(toggle.id)}
                    className="fantasy-chip inline-flex min-h-[44px] items-center px-3 text-xs touch-manipulation"
                  >
                    {toggle.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

        </div>
        <div className="space-y-4 lg:col-span-5">
          {/* Passive Senses Strip */}
      <section aria-label="Passive Senses" className="grid grid-cols-3 gap-2">
        <div className="fantasy-card fantasy-card-compact rounded-[3px] px-2.5 py-2 text-center">
          <div className="truncate text-[10px] font-bold uppercase tracking-wide text-[var(--fantasy-muted)]">
            Passive Perception
          </div>
          <div className="font-fantasy text-lg font-extrabold text-[var(--fantasy-gold)]">
            {sheet.passivePerception}
          </div>
        </div>
        <div className="fantasy-card fantasy-card-compact rounded-[3px] px-2.5 py-2 text-center">
          <div className="truncate text-[10px] font-bold uppercase tracking-wide text-[var(--fantasy-muted)]">
            Passive Investig.
          </div>
          <div className="font-fantasy text-lg font-extrabold text-[var(--fantasy-gold)]">
            {sheet.passiveInvestigation}
          </div>
        </div>
        <div className="fantasy-card fantasy-card-compact rounded-[3px] px-2.5 py-2 text-center">
          <div className="truncate text-[10px] font-bold uppercase tracking-wide text-[var(--fantasy-muted)]">
            Passive Insight
          </div>
          <div className="font-fantasy text-lg font-extrabold text-[var(--fantasy-gold)]">
            {sheet.passiveInsight}
          </div>
        </div>
      </section>

      {/* 18 Skills List */}
      <section aria-label="Skills" className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-fantasy px-0.5 text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
            Skills ({displayedSkills.length})
          </h3>
          <div className="inline-flex rounded-[2px] border border-[var(--fantasy-border-outer)] bg-black/35 p-0.5">
            <button
              type="button"
              aria-pressed={skillFilter === 'all'}
              onClick={() => setSkillFilter('all')}
              className={cn(
                'font-fantasy min-h-[36px] rounded-[2px] border px-3 text-xs font-semibold uppercase tracking-wider transition-colors touch-manipulation',
                skillFilter === 'all'
                  ? 'border-[var(--fantasy-accent)] bg-[var(--fantasy-btn-mid)] text-[var(--fantasy-btn-text)]'
                  : 'border-transparent text-[var(--fantasy-muted)] hover:text-foreground',
              )}
            >
              All
            </button>
            <button
              type="button"
              aria-pressed={skillFilter === 'proficient'}
              onClick={() => setSkillFilter('proficient')}
              className={cn(
                'font-fantasy min-h-[36px] rounded-[2px] border px-3 text-xs font-semibold uppercase tracking-wider transition-colors touch-manipulation',
                skillFilter === 'proficient'
                  ? 'border-[var(--fantasy-accent)] bg-[var(--fantasy-btn-mid)] text-[var(--fantasy-btn-text)]'
                  : 'border-transparent text-[var(--fantasy-muted)] hover:text-foreground',
              )}
            >
              Proficient
            </button>
          </div>
        </div>

        <div className="fantasy-card divide-y divide-[var(--fantasy-border-outer)]/60 overflow-hidden rounded-[3px]">
          {displayedSkills.length === 0 ? (
            <p className="py-6 text-center text-sm text-[var(--fantasy-muted)]">
              No proficient skills found.
            </p>
          ) : (
            displayedSkills.map((sk) => {
              const skill = sheet.skills[sk];
              return (
                <button
                  key={sk}
                  type="button"
                  onClick={() => handleRollSkill(sk)}
                  className="flex min-h-[44px] w-full items-center justify-between gap-3 px-3.5 py-2 text-left transition-colors hover:bg-white/5 active:bg-white/10 touch-manipulation"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <ProficiencyDot level={skill.proficiencyLevel} />
                    <span className="truncate text-sm font-medium text-foreground">
                      <span className="sr-only">Skill: </span>
                      {SKILL_LABELS[sk]}
                    </span>
                    <span className="shrink-0 text-[11px] font-semibold uppercase text-[var(--fantasy-muted)]">
                      {ABILITY_SHORT[skill.ability]}
                    </span>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {skill.minRoll !== undefined ? (
                      <Badge variant="default" className="px-1.5 py-0 text-[10px]">
                        Min {skill.minRoll}
                      </Badge>
                    ) : null}
                    {skill.advantage && !skill.disadvantage ? (
                      <Badge variant="emerald">Adv</Badge>
                    ) : null}
                    {skill.disadvantage && !skill.advantage ? (
                      <Badge variant="destructive">Disadv</Badge>
                    ) : null}
                    <span className="min-w-[2.75rem] rounded-md border border-[var(--fantasy-border-outer)] bg-black/45 px-2 py-1 text-center font-mono text-sm font-bold text-[var(--fantasy-gold)]">
                      {formatMod(skill.bonus)}
                    </span>
                  </div>
                </button>
              );
            })
          )}
          {(sheet.toolChecks ?? []).length > 0 ? (
            <>
              <div className="flex items-center justify-between bg-black/30 px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-widest text-[var(--fantasy-muted)]">
                <span>Tool Checks</span>
                {sheet.hasToolExpertise ? (
                  <span className="text-[var(--fantasy-gold)]">Tool Expertise (2×PB)</span>
                ) : null}
              </div>
              {(sheet.toolChecks ?? []).map((tool) => (
                <button
                  key={`tool-${tool.name}`}
                  type="button"
                  onClick={() =>
                    useRollStore.getState().rollCheckAction({
                      label: tool.name,
                      bonus: tool.bonus,
                      characterId: character.id,
                    })
                  }
                  className="flex min-h-[44px] w-full items-center justify-between gap-3 px-3.5 py-2 text-left transition-colors hover:bg-white/5 active:bg-white/10 touch-manipulation"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <ProficiencyDot level={tool.proficiencyLevel} />
                    <span className="truncate text-sm font-medium text-foreground">
                      <span className="sr-only">Tool: </span>
                      {tool.name}
                    </span>
                    <span className="shrink-0 text-[11px] font-semibold uppercase text-[var(--fantasy-muted)]">
                      {ABILITY_SHORT[tool.ability]}
                    </span>
                  </div>
                  <span className="min-w-[2.75rem] rounded-md border border-[var(--fantasy-border-outer)] bg-black/45 px-2 py-1 text-center font-mono text-sm font-bold text-[var(--fantasy-gold)]">
                    {formatMod(tool.bonus)}
                  </span>
                </button>
              ))}
            </>
          ) : null}
        </div>
      </section>

      {/* Defenses, Resistances & Immunities */}
      {hasDefensesCard ? (
        <section aria-label="Defenses and Resistances" className="space-y-2">
          <div className="flex items-center gap-1.5 px-0.5">
            <Shield className="h-3.5 w-3.5 text-[var(--fantasy-gold)]" />
            <h3 className="font-fantasy text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
              Defenses &amp; Resistances
            </h3>
          </div>
          <div className="fantasy-card space-y-2 rounded-[3px] p-3.5 text-xs">
            {sheet.armorClass.wearingNonProficientArmor ? (
              <div className="rounded-[2px] border border-red-500/50 bg-red-950/40 px-2.5 py-1.5 text-red-200">
                <strong>Non-Proficient Armor:</strong> Disadvantage on STR/DEX checks, saves, and attacks; cannot cast spells.
              </div>
            ) : null}
            {sheet.resistances.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-bold uppercase tracking-wider text-[var(--fantasy-muted)]">
                  Resist:
                </span>
                {sheet.resistances.map((r) => (
                  <Badge key={`res-${r}`} variant="edition2014">
                    {r}
                  </Badge>
                ))}
              </div>
            ) : null}
            {sheet.immunities.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-bold uppercase tracking-wider text-[var(--fantasy-muted)]">
                  Immune:
                </span>
                {sheet.immunities.map((im) => (
                  <Badge key={`imm-${im}`} variant="emerald">
                    {im}
                  </Badge>
                ))}
              </div>
            ) : null}
            {saveDefenseNotes.length > 0 ? (
              <ul className="space-y-1 text-foreground/90">
                {saveDefenseNotes.map((note) => (
                  <li key={note} className="leading-snug">
                    • {note}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* Proficiencies & Languages Card */}
      {hasProficiencies ? (
        <section aria-label="Proficiencies and Languages" className="space-y-2">
          <div className="flex items-center gap-1.5 px-0.5">
            <Languages className="h-3.5 w-3.5 text-[var(--fantasy-gold)]" />
            <h3 className="font-fantasy text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
              Proficiencies &amp; Languages
            </h3>
          </div>
          <div className="fantasy-card space-y-2.5 rounded-[3px] p-3.5 text-xs">
            {sheet.proficiencies.armor.length > 0 ? (
              <div>
                <span className="font-bold uppercase tracking-wider text-[var(--fantasy-muted)]">
                  Armor:{' '}
                </span>
                <span className="text-foreground">
                  {sheet.proficiencies.armor.join(', ')}
                </span>
              </div>
            ) : null}
            {sheet.proficiencies.weapons.length > 0 ? (
              <div>
                <span className="font-bold uppercase tracking-wider text-[var(--fantasy-muted)]">
                  Weapons:{' '}
                </span>
                <span className="text-foreground">
                  {sheet.proficiencies.weapons.join(', ')}
                </span>
              </div>
            ) : null}
            {sheet.proficiencies.tools.length > 0 ? (
              <div>
                <span className="font-bold uppercase tracking-wider text-[var(--fantasy-muted)]">
                  Tools{sheet.hasToolExpertise ? ' (Expertise)' : ''}:{' '}
                </span>
                <span className="text-foreground">
                  {sheet.proficiencies.tools.join(', ')}
                </span>
              </div>
            ) : null}
            {sheet.proficiencies.languages.length > 0 ? (
              <div>
                <span className="font-bold uppercase tracking-wider text-[var(--fantasy-muted)]">
                  Languages:{' '}
                </span>
                <span className="text-foreground">
                  {sheet.proficiencies.languages.join(', ')}
                </span>
              </div>
            ) : null}
          </div>
        </section>
      ) : null}
      {/* Character Notes & Bio */}
      <section aria-label="Character Notes and Bio" className="space-y-2">
        <div className="fantasy-card overflow-hidden rounded-[3px]">
          <button
            type="button"
            aria-expanded={notesExpanded}
            onClick={() => setNotesExpanded((prev) => !prev)}
            className="flex min-h-[48px] w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors hover:bg-white/5 touch-manipulation"
          >
            <div className="flex items-center gap-2">
              <NotebookPen className="h-4 w-4 text-[var(--fantasy-gold)]" />
              <span className="font-fantasy text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
                Notes &amp; Bio
              </span>
              {hasAnyNotes && !notesExpanded ? (
                <Badge variant="outline" className="text-[10px]">
                  Saved
                </Badge>
              ) : null}
              {notesSavedHint ? (
                <span className="text-[11px] font-medium text-emerald-300">Saved</span>
              ) : null}
            </div>
            {notesExpanded ? (
              <ChevronUp className="h-4 w-4 text-[var(--fantasy-muted)]" />
            ) : (
              <ChevronDown className="h-4 w-4 text-[var(--fantasy-muted)]" />
            )}
          </button>

          {notesExpanded ? (
            <div className="space-y-3 border-t border-[var(--fantasy-border-outer)]/60 p-3.5 text-xs">
              {(
                [
                  {
                    key: 'sessionNotes',
                    label: 'Session Notes & Reminders',
                    placeholder: 'Current quest clues, NPC names, debts, tactical notes...',
                    rows: 3,
                  },
                  {
                    key: 'questsAndLoot',
                    label: 'Quests & Camp Stash',
                    placeholder: 'Active quests, mounts, wagon/inn storage...',
                    rows: 2,
                  },
                  {
                    key: 'alliesAndOrgs',
                    label: 'Allies, Party & Factions',
                    placeholder: 'Contacts, patrons, guild affiliations...',
                    rows: 2,
                  },
                  {
                    key: 'backstory',
                    label: 'Personality, Ideals & Backstory',
                    placeholder: 'Traits, bonds, flaws, character history...',
                    rows: 3,
                  },
                  {
                    key: 'appearance',
                    label: 'Appearance',
                    placeholder: 'Age, height, distinguishing marks, attire...',
                    rows: 2,
                  },
                ] as const
              ).map((field) => (
                <label key={field.key} className="block space-y-1">
                  <span className="font-semibold uppercase tracking-wider text-[var(--fantasy-muted)]">
                    {field.label}
                  </span>
                  <textarea
                    rows={field.rows}
                    value={notesDraft[field.key] ?? ''}
                    onChange={(e) =>
                      setNotesDraft((prev) => ({ ...prev, [field.key]: e.target.value }))
                    }
                    onBlur={(e) => void handleSaveNotesField(field.key, e.target.value)}
                    placeholder={field.placeholder}
                    className="w-full rounded-[2px] border border-[var(--fantasy-border-outer)] bg-black/35 px-2.5 py-2 text-sm text-foreground placeholder:text-[var(--fantasy-muted)]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)]"
                  />
                </label>
              ))}
            </div>
          ) : null}
        </div>
      </section>
        </div>
      </div>

      {/* Bottom Sheets */}
      <HpManagerSheet
        open={hpSheetOpen}
        onOpenChange={setHpSheetOpen}
        initialMode={hpSheetMode}
        characterId={character.id}
        currentHp={currentHp}
        maxHp={maxHp}
        tempHp={tempHp}
        deathSaves={character.state.deathSaves}
        lifeStatus={sheet.lifeStatus}
        concentratingSpell={character.state.turnState?.concentratingSpell ?? null}
        conSaveBonus={sheet.saves.con.bonus}
        onRollConSave={(dc) => {
          const conSave = sheet.saves.con;
          useRollStore.getState().rollCheckAction({
            label: `Concentration Save (DC ${dc})`,
            bonus: conSave.bonus,
            advantageMode: resolveAdvantageOverride(conSave.advantage, conSave.disadvantage),
            characterId: character.id,
          });
        }}
        onDropConcentration={() =>
          api.updateTurnState?.({ concentratingSpell: null })
        }
        onApplyDamage={api.applyDamage}
        onApplyHeal={api.applyHeal}
        onSetTempHp={api.setTempHp}
        onSetDeathSaves={api.setDeathSaves}
      />

      <RestSheet
        open={restSheetOpen}
        onOpenChange={setRestSheetOpen}
        edition={character.edition}
        hitDice={sheet.hitDice}
        conModifier={sheet.abilities.con.modifier}
        hasPactSlots={sheet.spellcasting.pactSlots !== null}
        exhaustionLevel={sheet.exhaustionLevel}
        resources={sheet.resources}
        hasResourceful={Boolean(sheet.hasResourceful)}
        onShortRest={api.performShortRest}
        onLongRest={api.performLongRest}
      />

      <ConditionsSheet
        open={conditionsSheetOpen}
        onOpenChange={setConditionsSheetOpen}
        edition={character.edition}
        activeConditions={sheet.activeConditions}
        exhaustionLevel={sheet.exhaustionLevel}
        onToggleCondition={api.toggleCondition}
        onSetExhaustionLevel={api.setExhaustionLevel}
      />

      <StatBreakdownSheet
        open={breakdown !== null}
        onOpenChange={(open) => {
          if (!open) setBreakdown(null);
        }}
        title={breakdown?.title ?? ''}
        totalLabel={breakdown?.totalLabel ?? ''}
        sources={breakdown?.sources ?? []}
      />
    </div>
  );
}
