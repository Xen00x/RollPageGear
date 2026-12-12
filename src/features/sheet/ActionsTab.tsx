import * as React from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Dices,
  Flame,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Swords,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { getRulesMode } from '@/engine/characterValidator';
import { TOGGLE_DEFINITIONS } from '@/engine/constants';
import { EntryRenderer, resolveCompendiumReference } from '@/engine/entryRenderer';
import { QuickRollModeToggle } from '@/features/dice/QuickRollModeToggle';
import { useRollStore } from '@/features/dice/rollStore';
import { EmptyCharacterState } from '@/features/sheet/EmptyCharacterState';
import { ClassResourceTracker } from '@/features/sheet/ClassResourceTracker';
import type { ActiveCharacterApi } from '@/features/sheet/useActiveCharacter';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/store/appStore';
import type { EntryNode } from '@/types/entries';

export interface ActionsTabProps {
  api: ActiveCharacterApi;
}

type FeatureCategory = 'all' | 'class' | 'subclass' | 'origin' | 'feat' | 'custom';

interface DisplayFeatureItem {
  id: string;
  name: string;
  category: Exclude<FeatureCategory, 'all'>;
  sourceBadge: string;
  entries: EntryNode[];
}

interface StandardActionDef {
  key: string;
  label: string;
  summary: string;
}

const STANDARD_ACTIONS_2014: readonly StandardActionDef[] = [
  {
    key: 'attack',
    label: 'Attack',
    summary: 'Make a melee or ranged weapon attack, or an Unarmed Strike (including Grapple/Shove as special melee attacks).',
  },
  {
    key: 'cast_spell',
    label: 'Cast a Spell',
    summary: 'Cast a spell with a casting time of 1 action. (Bonus Action spell limits other spells that turn to 1-action cantrips.)',
  },
  {
    key: 'dash',
    label: 'Dash',
    summary: 'Gain extra movement for the current turn equal to your speed.',
  },
  {
    key: 'disengage',
    label: 'Disengage',
    summary: 'Your movement does not provoke Opportunity Attacks for the rest of the turn.',
  },
  {
    key: 'dodge',
    label: 'Dodge',
    summary:
      'Attack rolls against you have Disadvantage, and you make Dexterity saves with Advantage.',
  },
  {
    key: 'grapple',
    label: 'Grapple (Contested)',
    summary:
      '2014: Replace one attack with Strength (Athletics) contested by target’s Athletics or Acrobatics.',
  },
  {
    key: 'shove',
    label: 'Shove (Contested)',
    summary:
      '2014: Replace one attack with Strength (Athletics) contested by target’s Athletics or Acrobatics to knock Prone or push 5 ft.',
  },
  {
    key: 'help',
    label: 'Help',
    summary:
      'Grant Advantage to an ally on an ability check or on their next attack roll against a target within 5 ft.',
  },
  {
    key: 'hide',
    label: 'Hide',
    summary: 'Make a Dexterity (Stealth) check contested by creatures’ Passive Perception.',
  },
  {
    key: 'ready',
    label: 'Ready',
    summary:
      'Prepare an action or movement to trigger using your Reaction when a specified condition occurs.',
  },
  {
    key: 'search',
    label: 'Search',
    summary: 'Make a Wisdom (Perception) or Intelligence (Investigation) check to find something.',
  },
  {
    key: 'use_object',
    label: 'Use an Object',
    summary: 'Interact with a second object or activate a non-magical object requiring your action.',
  },
];

const STANDARD_ACTIONS_2024: readonly StandardActionDef[] = [
  {
    key: 'attack',
    label: 'Attack',
    summary: 'Make an attack with a weapon or an Unarmed Strike (Damage, Grapple, or Shove).',
  },
  {
    key: 'magic',
    label: 'Magic',
    summary: 'Cast a spell, use a magic item, or use a magical feature. (At most one spell slot spent per turn.)',
  },
  {
    key: 'utilize',
    label: 'Utilize',
    summary: 'Use a non-magical object that requires an action or interact with a second object on your turn.',
  },
  {
    key: 'dash',
    label: 'Dash',
    summary: 'Gain extra movement for the current turn equal to your Speed.',
  },
  {
    key: 'disengage',
    label: 'Disengage',
    summary: 'Your movement doesn’t provoke Opportunity Attacks for the rest of the current turn.',
  },
  {
    key: 'dodge',
    label: 'Dodge',
    summary:
      'Until the start of your next turn, attack rolls against you have Disadvantage and you have Advantage on Dexterity saves.',
  },
  {
    key: 'help',
    label: 'Help',
    summary:
      'Assist an ally’s Ability Check (requires proficiency) or distract a foe within 5 ft. for Advantage on the next attack roll.',
  },
  {
    key: 'hide',
    label: 'Hide (DC 15)',
    summary:
      '2024: Succeed on a DC 15 Dexterity (Stealth) check while heavily obscured or behind 3/4/total cover to gain Invisible.',
  },
  {
    key: 'influence',
    label: 'Influence',
    summary: 'Make a Charisma (Deception, Intimidation, Performance, or Persuasion) or Wisdom (Animal Handling) check to alter an NPC’s attitude.',
  },
  {
    key: 'ready',
    label: 'Ready',
    summary:
      'Wait for a particular circumstance before acting using your Reaction (requires Concentration if readying a spell).',
  },
  {
    key: 'search',
    label: 'Search',
    summary: 'Make a Wisdom (Insight, Medicine, Perception, or Survival) check to discern something not obvious.',
  },
  {
    key: 'study',
    label: 'Study',
    summary: 'Make an Intelligence (Arcana, History, Investigation, Nature, or Religion) check to study memory, a book, or a clue.',
  },
  {
    key: 'grapple_shove',
    label: 'Grapple / Shove (Save)',
    summary:
      '2024 Unarmed Strike option: target makes a STR or DEX Saving Throw vs DC (8 + STR mod + PB) instead of a contested check.',
  },
];

const WEAPON_MASTERY_FALLBACK: Record<string, string> = {
  sap: 'Sap: On a hit, the target has Disadvantage on its next attack roll before the start of your next turn.',
  graze: 'Graze: If your attack misses, deal damage equal to the ability modifier used to make the attack.',
  vex: 'Vex: On a hit, you gain Advantage on your next attack roll against that creature before the end of your next turn.',
  nick: 'Nick: You can make the extra attack of the Light property as part of the Attack action instead of a Bonus Action.',
  slow: 'Slow: On a hit, the target’s speed is reduced by 10 feet until the start of your next turn.',
  topple:
    'Topple: On a hit, force the target to succeed on a Constitution saving throw (DC 8 + PB + ability mod) or fall Prone.',
  push: 'Push: On a hit, push a Large or smaller creature up to 10 feet straight away from you.',
  cleave:
    'Cleave (1/turn): On a hit, make a melee attack roll with this weapon against a second creature within 5 feet (do not add your ability modifier to the damage unless that modifier is negative).',
};

const FEATURE_CATEGORY_LABELS: Record<FeatureCategory, string> = {
  all: 'All',
  class: 'Class',
  subclass: 'Subclass',
  origin: 'Origin',
  feat: 'Feats',
  custom: 'Custom',
};

function formatMod(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`;
}

export function ActionsTab({ api }: ActionsTabProps): React.JSX.Element {
  const openEntityPreview = useAppStore((s) => s.openEntityPreview);
  const openEntityByReference = useAppStore((s) => s.openEntityByReference);

  const [critMode, setCritMode] = React.useState(false);
  const [featureFilter, setFeatureFilter] = React.useState<FeatureCategory>('all');
  const [featureQuery, setFeatureQuery] = React.useState('');
  const [expandedFeatureIds, setExpandedFeatureIds] = React.useState<Record<string, boolean>>({});
  const [activeMasteryInfo, setActiveMasteryInfo] = React.useState<{
    name: string;
    description: string;
  } | null>(null);
  const [fallbackActionInfo, setFallbackActionInfo] = React.useState<StandardActionDef | null>(
    null,
  );

  const { character, ctx, sheet, isLoading } = api;

  const features = React.useMemo<DisplayFeatureItem[]>(() => {
    if (!character) return [];

    const items: DisplayFeatureItem[] = [];

    const SUBCLASS_PLACEHOLDER_RE =
      /^(arcane tradition|martial archetype|roguish archetype|sacred oath|monastic tradition|primal path|bard college|divine domain|druid circle|ranger archetype|sorcerous origin|otherworldly patron|artificer specialist|subclass)\s+feature$/i;

    const formatAsiPick = (tokens: string[] | undefined): string => {
      if (!tokens || tokens.length === 0) return 'Pending selection';
      return tokens
        .map((tok) => {
          if (tok.startsWith('feat:')) {
            const fid = tok.slice(5);
            return ctx.feats[fid]?.name ?? fid.replace(/_[a-z0-9]+$/i, '').replace(/-/g, ' ');
          }
          const [ab, amt] = tok.split(':');
          if (ab && amt) {
            const n = Number(amt);
            return `${ab.toUpperCase()} ${Number.isFinite(n) && n > 0 ? `+${n}` : amt}`;
          }
          return tok.toUpperCase();
        })
        .join(', ');
    };

    // 1. Class & Subclass features up to class level
    for (const classChoice of character.choices.classes) {
      const cls = ctx.classes[classChoice.classId];
      if (cls) {
        const subTitleLower = cls.subclassTitle?.trim().toLowerCase();
        const asiLevelsSummary: Array<{ level: number; pick: string }> = [];
        const entriesByLevel = Object.entries(cls.featuresByLevel).sort(
          ([a], [b]) => Number(a) - Number(b),
        );
        for (const [lvlKey, list] of entriesByLevel) {
          const lvl = Number(lvlKey);
          if (!Number.isFinite(lvl) || lvl > classChoice.level) continue;
          for (const feat of list) {
            const nameLower = feat.name.trim().toLowerCase();
            // Collapse repeated Ability Score Improvement cards into a single summary entry
            if (nameLower === 'ability score improvement') {
              const sel = character.choices.selections[`asi:${cls.id}:${lvl}`];
              asiLevelsSummary.push({ level: lvl, pick: formatAsiPick(sel) });
              continue;
            }
            // Hide empty subclass-slot placeholder stubs when a subclass is already selected
            if (
              classChoice.subclassId &&
              (SUBCLASS_PLACEHOLDER_RE.test(nameLower) ||
                (subTitleLower && nameLower === `${subTitleLower} feature`))
            ) {
              continue;
            }
            items.push({
              id: `cls-${cls.id}-${feat.id}`,
              name: feat.name,
              category: 'class',
              sourceBadge: `${cls.name} • Lv. ${lvl}`,
              entries: feat.entries,
            });
          }
        }
        if (asiLevelsSummary.length > 0) {
          items.push({
            id: `cls-${cls.id}-asi-summary`,
            name:
              asiLevelsSummary.length === 1
                ? 'Ability Score Improvement'
                : `Ability Score Improvements (${asiLevelsSummary.length})`,
            category: 'class',
            sourceBadge: `${cls.name} • Lv. ${asiLevelsSummary.map((a) => a.level).join(', ')}`,
            entries: [
              {
                type: 'list',
                items: asiLevelsSummary.map((a) => `Level ${a.level}: ${a.pick}`),
              },
            ],
          });
        }
      }

      if (classChoice.subclassId) {
        const sub = ctx.subclasses[classChoice.subclassId];
        if (sub) {
          const entriesByLevel = Object.entries(sub.featuresByLevel).sort(
            ([a], [b]) => Number(a) - Number(b),
          );
          for (const [lvlKey, list] of entriesByLevel) {
            const lvl = Number(lvlKey);
            if (!Number.isFinite(lvl) || lvl > classChoice.level) continue;
            for (const feat of list) {
              items.push({
                id: `sub-${sub.id}-${feat.id}`,
                name: feat.name,
                category: 'subclass',
                sourceBadge: `${sub.shortName} • Lv. ${lvl}`,
                entries: feat.entries,
              });
            }
          }
        }
      }
    }

    // 2. Species traits & Background
    if (ctx.species) {
      ctx.species.traits.forEach((trait, idx) => {
        items.push({
          id: `sp-${ctx.species?.id ?? 'sp'}-${idx}-${trait.name}`,
          name: trait.name,
          category: 'origin',
          sourceBadge: ctx.species?.name ?? 'Species',
          entries: trait.entries,
        });
      });
    }

    if (ctx.background && ctx.background.entries.length > 0) {
      items.push({
        id: `bg-${ctx.background.id}`,
        name: ctx.background.featureName ?? ctx.background.name,
        category: 'origin',
        sourceBadge: `Background: ${ctx.background.name}`,
        entries: ctx.background.entries,
      });
    }

    // 3. Feats loaded in CompendiumContext
    for (const feat of Object.values(ctx.feats)) {
      items.push({
        id: `feat-${feat.id}`,
        name: feat.name,
        category: 'feat',
        sourceBadge: 'Feat',
        entries: feat.entries,
      });
    }

    // 4. Custom features
    for (const customFeat of character.custom.features) {
      items.push({
        id: `custom-${customFeat.id}`,
        name: customFeat.name,
        category: 'custom',
        sourceBadge: customFeat.sourceLabel ?? 'Custom Feature',
        entries: customFeat.entries,
      });
    }

    return items;
  }, [character, ctx]);

  if (!character || !sheet) {
    return (
      <EmptyCharacterState
        isLoading={isLoading}
        loadingTitle="Loading Actions..."
        loadingDescription="Computing attacks, resources, and class features."
        hasCharacters={api.characters.length > 0}
      />
    );
  }

  const activeToggleSet = new Set(character.state.activeToggles);
  const rulesMode = getRulesMode(character);
  const isStrict = rulesMode === 'strict';
  const hasRecklessFeature = character.choices.classes.some((c) => {
    const clsName = (ctx.classes[c.classId]?.name ?? c.classId).toLowerCase();
    return clsName.includes('barbarian') && c.level >= 2;
  });
  const hasReckless =
    activeToggleSet.has('reckless_attack') && (!isStrict || hasRecklessFeature);
  const hasRogueLevels = character.choices.classes.some((c) =>
    (ctx.classes[c.classId]?.name ?? c.classId).toLowerCase().includes('rogue'),
  );
  const hasNickMastery = sheet.attacks.some(
    (a) => a.mastery?.trim().toLowerCase() === 'nick',
  );
  const hasCleaveMastery = sheet.attacks.some(
    (a) => a.mastery?.trim().toLowerCase() === 'cleave',
  );
  const hasSpellcasting = sheet.spellcasting.classes.length > 0;
  const activeConditionSet = new Set(
    character.state.activeConditions.map((c) => c.trim().toLowerCase()),
  );
  const hasConditionAttackDisadv =
    activeConditionSet.has('poisoned') ||
    activeConditionSet.has('blinded') ||
    activeConditionSet.has('frightened') ||
    activeConditionSet.has('prone') ||
    activeConditionSet.has('restrained') ||
    (character.edition === '2014' && sheet.exhaustionLevel >= 3);
  const hasInvisibleAdv = activeConditionSet.has('invisible');
  const hasBless = activeToggleSet.has('bless');
  const turnState = character.state.turnState ?? {};
  const standardActions =
    character.edition === '2024' ? STANDARD_ACTIONS_2024 : STANDARD_ACTIONS_2014;
  const movementUsed = turnState.movementUsed ?? 0;
  const movementRemaining = Math.max(0, sheet.speed.walk - movementUsed);

  const normalizedFeatureQuery = featureQuery.trim().toLowerCase();
  const filteredFeatures = features.filter((item) => {
    if (featureFilter !== 'all' && item.category !== featureFilter) {
      return false;
    }
    if (!normalizedFeatureQuery) return true;
    return (
      item.name.toLowerCase().includes(normalizedFeatureQuery) ||
      item.sourceBadge.toLowerCase().includes(normalizedFeatureQuery)
    );
  });
  const allFilteredExpanded =
    filteredFeatures.length > 0 &&
    filteredFeatures.every((item) => Boolean(expandedFeatureIds[item.id]));

  const toggleFeatureExpanded = (featureId: string): void => {
    setExpandedFeatureIds((prev) => ({
      ...prev,
      [featureId]: !prev[featureId],
    }));
  };

  const handleOpenMasteryRule = async (mastery: string): Promise<void> => {
    const resolved = await resolveCompendiumReference(
      {
        kind: 'rule',
        name: mastery,
        displayText: mastery,
      },
      character.edition,
    );
    if (resolved) {
      openEntityPreview(resolved.entityType, resolved.entityId);
      setActiveMasteryInfo(null);
      return;
    }

    const fallback =
      WEAPON_MASTERY_FALLBACK[mastery.trim().toLowerCase()] ??
      `2024 Weapon Mastery Property: ${mastery}.`;

    setActiveMasteryInfo((prev) =>
      prev?.name === mastery ? null : { name: mastery, description: fallback },
    );
  };

  const handleOpenStandardAction = async (action: StandardActionDef): Promise<void> => {
    const ref = {
      kind: 'rule' as const,
      name: action.label,
      displayText: action.label,
    };
    const resolved = await resolveCompendiumReference(ref, character.edition);
    if (resolved) {
      setFallbackActionInfo(null);
      await openEntityByReference(ref, character.edition);
      return;
    }
    setFallbackActionInfo((prev) => (prev?.key === action.key ? null : action));
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start lg:gap-5">
      <div className="space-y-4 lg:col-span-6">
        {/* Turn Economy Tracker (A-01) */}
        <section aria-label="Turn Economy" className="fantasy-card space-y-2.5 rounded-[3px] p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-fantasy text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
                Turn Economy ({character.edition})
              </span>
              <Badge variant="outline" className="font-mono text-[10px]">
                Move: {movementRemaining}/{sheet.speed.walk} ft.
              </Badge>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void api.resetTurnState?.()}
              className="fantasy-btn-iron min-h-[34px] gap-1 px-2.5 text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Next Turn</span>
            </Button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { key: 'actionUsed', label: 'Action' },
                { key: 'bonusActionUsed', label: 'Bonus Action' },
                { key: 'reactionUsed', label: 'Reaction' },
                ...(hasRogueLevels
                  ? [{ key: 'sneakAttackUsed' as const, label: 'Sneak Attack (1/turn)' }]
                  : []),
                ...(character.edition === '2024'
                  ? [
                      ...(hasNickMastery
                        ? [{ key: 'nickUsed' as const, label: 'Nick (1/turn)' }]
                        : []),
                      ...(hasCleaveMastery
                        ? [{ key: 'cleaveUsed' as const, label: 'Cleave (1/turn)' }]
                        : []),
                      ...(hasSpellcasting
                        ? [{ key: 'spellSlotSpentThisTurn' as const, label: 'Spell Slot (1/turn)' }]
                        : []),
                    ]
                  : []),
              ] as {
                key:
                  | 'actionUsed'
                  | 'bonusActionUsed'
                  | 'reactionUsed'
                  | 'sneakAttackUsed'
                  | 'nickUsed'
                  | 'cleaveUsed'
                  | 'spellSlotSpentThisTurn';
                label: string;
              }[]
            ).map((item) => {
              const used = Boolean(turnState[item.key]);
              return (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={used}
                  onClick={() => void api.updateTurnState?.({ [item.key]: !used })}
                  className={cn(
                    'inline-flex min-h-[36px] items-center rounded-[2px] border px-2.5 text-xs font-semibold transition-colors touch-manipulation',
                    used
                      ? 'border-red-500/60 bg-red-950/45 text-red-200 line-through'
                      : 'border-[var(--fantasy-border-outer)]/80 bg-background/60 text-foreground',
                  )}
                >
                  {item.label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() =>
                void api.updateTurnState?.({
                  movementUsed: Math.min(sheet.speed.walk, movementUsed + 5),
                })
              }
              disabled={movementRemaining <= 0}
              className="fantasy-btn-iron inline-flex min-h-[36px] items-center rounded-[2px] px-2.5 font-mono text-xs font-semibold disabled:opacity-40 touch-manipulation"
            >
              -5 ft.
            </button>
          </div>
          {turnState.concentratingSpell ? (
            <div className="flex items-center justify-between gap-2 rounded-[2px] border border-violet-500/55 bg-violet-950/45 px-2.5 py-1.5 text-xs text-violet-100">
              <button
                type="button"
                onClick={() =>
                  void openEntityByReference(
                    {
                      kind: 'spell',
                      name: turnState.concentratingSpell as string,
                      displayText: turnState.concentratingSpell as string,
                    },
                    character.edition,
                  )
                }
                className="inline-flex min-w-0 flex-1 items-center gap-1.5 text-left hover:underline"
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-violet-300" />
                <span className="truncate">
                  Concentrating: <strong>{turnState.concentratingSpell}</strong>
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
        </section>

        {/* Weapon Attacks & Crit Mode Header */}
      <section aria-label="Weapon Attacks" className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Swords className="h-4 w-4 text-[var(--fantasy-gold)]" />
            <h2 className="font-fantasy text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
              Attacks ({sheet.attacks.length})
            </h2>
          </div>

          <div className="flex items-center gap-1.5">
            <QuickRollModeToggle />
            {/* Crit Toggle Button */}
            <button
              type="button"
              aria-pressed={critMode}
              onClick={() => setCritMode((prev) => !prev)}
              className={cn(
                'inline-flex min-h-[38px] items-center gap-1.5 px-3 text-xs transition-all touch-manipulation',
                critMode ? 'fantasy-btn-danger' : 'fantasy-btn-iron',
              )}
            >
              <Flame className={cn('h-3.5 w-3.5', critMode ? 'text-red-200' : 'text-[var(--fantasy-gold)]')} />
              <span>{critMode ? 'Crit ×2' : 'Normal'}</span>
            </button>
          </div>
        </div>

        {activeMasteryInfo ? (
          <div className="fantasy-card rounded-[3px] border-[var(--fantasy-accent)]/60 p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-fantasy font-bold text-[var(--fantasy-gold)]">
                Weapon Mastery: {activeMasteryInfo.name}
              </span>
              <button
                type="button"
                onClick={() => setActiveMasteryInfo(null)}
                className="min-h-[32px] px-2 text-xs font-semibold text-[var(--fantasy-gold)] hover:underline"
              >
                Hide
              </button>
            </div>
            <p className="mt-1 leading-relaxed text-foreground/90">
              {activeMasteryInfo.description}
            </p>
          </div>
        ) : null}

        <div className="space-y-2.5">
          {sheet.attacks.map((attack) => {
            const useRecklessAdv =
              hasReckless && !attack.isRanged && attack.ability === 'str';
            const attackMetaParts = [
              attack.range,
              attack.damageType,
              ...attack.properties,
            ].filter((p) => p.trim().length > 0);

            return (
              <Card key={attack.id}>
                <CardContent className="space-y-3 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {attack.itemId ? (
                          <button
                            type="button"
                            onClick={() => {
                              if (attack.itemId) {
                                openEntityPreview('item', attack.itemId);
                              }
                            }}
                            className="font-fantasy inline-flex items-center gap-1 text-left text-base font-bold text-[var(--fantasy-gold)] underline decoration-[var(--fantasy-accent)]/60 decoration-dotted underline-offset-4 hover:brightness-110 touch-manipulation"
                          >
                            <span>{attack.name}</span>
                          </button>
                        ) : (
                          <span className="font-fantasy text-base font-bold text-[var(--fantasy-gold)]">
                            {attack.name}
                          </span>
                        )}

                        {attack.mastery ? (
                          <button
                            type="button"
                            onClick={() => {
                              if (attack.mastery) {
                                void handleOpenMasteryRule(attack.mastery);
                              }
                            }}
                            className="font-fantasy inline-flex min-h-[28px] items-center gap-1 rounded-[2px] border border-[var(--fantasy-accent)]/55 bg-[var(--fantasy-accent-glow)] px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--fantasy-gold)] hover:brightness-110 touch-manipulation"
                          >
                            <Sparkles className="h-3 w-3" />
                            <span>Mastery: {attack.mastery}</span>
                          </button>
                        ) : null}
                      </div>

                      <p className="text-xs text-[var(--fantasy-muted)]">
                        {attackMetaParts.join(' • ')}
                        {!attack.proficient ? ' • Non-Proficient' : ''}
                      </p>
                    </div>
                    {attack.canChooseAbility ? (
                      <div
                        role="group"
                        aria-label={`Attack ability for ${attack.name}`}
                        className="flex shrink-0 items-center gap-1"
                      >
                        {(attack.allowedAbilities ?? (['str', 'dex'] as const)).map((ab) => {
                          const selected = attack.ability === ab;
                          return (
                            <button
                              key={ab}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => void api.setWeaponAbilityOverride?.(attack.id, ab)}
                              className={cn(
                                'min-h-[32px] rounded-[2px] border px-2 font-mono text-[11px] font-bold uppercase touch-manipulation',
                                selected
                                  ? 'border-[var(--fantasy-accent)] bg-[var(--fantasy-accent)]/25 text-[var(--fantasy-gold)]'
                                  : 'border-[var(--fantasy-border-outer)]/70 bg-background/50 text-[var(--fantasy-muted)]',
                              )}
                            >
                              {ab}
                            </button>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>

                  {/* Two >= 44px tactile roll buttons */}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const hasAdv = useRecklessAdv || hasInvisibleAdv;
                        const hasDisadv =
                          hasConditionAttackDisadv || Boolean(attack.attackDisadvantage);
                        const effectiveAdv =
                          hasAdv && !hasDisadv
                            ? 'advantage'
                            : hasDisadv && !hasAdv
                              ? 'disadvantage'
                              : undefined;
                        const blessRoll = hasBless
                          ? Math.floor(Math.random() * 4) + 1
                          : 0;
                        useRollStore.getState().rollCheckAction({
                          label:
                            blessRoll > 0
                              ? `${attack.name}: Attack (+${blessRoll} Bless)`
                              : `${attack.name}: Attack`,
                          bonus: attack.attackBonus + blessRoll,
                          advantageMode: effectiveAdv,
                          critThreshold: attack.critThreshold,
                          characterId: character.id,
                        });
                      }}
                      className="fantasy-btn-primary flex min-h-[44px] items-center justify-between rounded-[2px] px-3 transition-all active:scale-[0.98] touch-manipulation"
                    >
                      <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide">
                        <Dices className="h-4 w-4" />
                        <span>Attack {formatMod(attack.attackBonus)}</span>
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        useRollStore.getState().rollFormulaAction({
                          label: `${attack.name}: Damage`,
                          formula: attack.damageFormula,
                          critical: critMode,
                          characterId: character.id,
                        })
                      }
                      className="fantasy-btn-danger flex min-h-[44px] items-center justify-between rounded-[2px] px-3 transition-all active:scale-[0.98] touch-manipulation"
                    >
                      <span className="text-xs font-bold uppercase tracking-wide">
                        {critMode ? 'Crit ×2' : 'Damage'}
                      </span>
                      <span className="font-mono text-sm font-bold">
                        {attack.damageFormula}
                      </span>
                    </button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>

      {/* Class Resources Interactive Section */}
      <ClassResourceTracker
        resources={sheet.resources}
        keyPrefix="actions"
        onTogglePip={api.toggleResourceUse}
        onAdjustRemaining={api.adjustResourceRemaining}
      />

      {/* Active Combat Toggles */}
      <section aria-label="Combat Toggles" className="space-y-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[var(--fantasy-gold)]" />
          <h3 className="font-fantasy text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
            Combat Toggles
          </h3>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {Object.values(TOGGLE_DEFINITIONS).map((toggle) => {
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
      </section>

      </div>
      <div className="space-y-4 lg:col-span-6">
        {/* Class, Subclass, Species, Feat & Custom Features */}
      <section aria-label="Features and Traits" className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-fantasy text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
            Features &amp; Traits ({filteredFeatures.length})
          </h3>
          {filteredFeatures.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                if (allFilteredExpanded) {
                  setExpandedFeatureIds({});
                } else {
                  const next: Record<string, boolean> = {};
                  for (const item of filteredFeatures) {
                    next[item.id] = true;
                  }
                  setExpandedFeatureIds(next);
                }
              }}
              className="min-h-[32px] px-2 text-xs font-semibold text-[var(--fantasy-gold)] hover:underline touch-manipulation"
            >
              {allFilteredExpanded ? 'Collapse All' : 'Expand All'}
            </button>
          ) : null}
        </div>

        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fantasy-muted)]"
          />
          <Input
            type="search"
            value={featureQuery}
            onChange={(e) => setFeatureQuery(e.target.value)}
            placeholder="Filter features & traits..."
            aria-label="Filter features and traits"
            className="min-h-[40px] pl-8 pr-10 text-sm"
          />
          {featureQuery.length > 0 ? (
            <button
              type="button"
              onClick={() => setFeatureQuery('')}
              aria-label="Clear features filter"
              className="absolute right-0 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center text-[var(--fantasy-muted)] hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(FEATURE_CATEGORY_LABELS) as FeatureCategory[]).map((cat) => {
            const selected = featureFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                aria-pressed={selected}
                onClick={() => setFeatureFilter(cat)}
                className="fantasy-chip min-h-[36px] px-3 text-xs touch-manipulation"
              >
                {FEATURE_CATEGORY_LABELS[cat]}
              </button>
            );
          })}
        </div>

        {filteredFeatures.length === 0 ? (
          <Card>
            <CardContent className="py-6 text-center text-sm text-[var(--fantasy-muted)]">
              No features in the selected category.
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-2">
            {filteredFeatures.map((feature) => {
              const expanded = Boolean(expandedFeatureIds[feature.id]);
              return (
                <div
                  key={feature.id}
                  className="fantasy-card overflow-hidden rounded-[3px]"
                >
                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => toggleFeatureExpanded(feature.id)}
                    className="flex min-h-[48px] w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-white/5 touch-manipulation"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-fantasy truncate text-sm font-bold text-[var(--fantasy-gold)]">
                        {feature.name}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Badge variant="outline" className="text-[10px]">
                          {feature.sourceBadge}
                        </Badge>
                      </div>
                    </div>

                    {expanded ? (
                      <ChevronUp className="h-4 w-4 shrink-0 text-[var(--fantasy-muted)]" />
                    ) : (
                      <ChevronDown className="h-4 w-4 shrink-0 text-[var(--fantasy-muted)]" />
                    )}
                  </button>

                  {expanded ? (
                    <div className="border-t border-[var(--fantasy-border-outer)]/60 bg-black/30 px-3.5 py-3">
                      <EntryRenderer
                        entries={feature.entries}
                        rollContextLabel={feature.name}
                        onOpenReference={(ref) =>
                          void openEntityByReference(ref, character.edition)
                        }
                      />
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Standard Combat Actions */}
      <section aria-label="Standard Combat Actions" className="space-y-2.5">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-[var(--fantasy-gold)]" />
          <h3 className="font-fantasy text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
            Standard Combat Actions
          </h3>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {standardActions.map((action) => (
            <button
              key={action.key}
              type="button"
              onClick={() => void handleOpenStandardAction(action)}
              className="fantasy-card flex min-h-[44px] items-center justify-between gap-2 rounded-[3px] px-3 py-2 text-left transition-all hover:border-[var(--fantasy-accent)] active:scale-[0.98] touch-manipulation"
            >
              <span className="font-fantasy truncate text-xs font-bold text-foreground">
                {action.label}
              </span>
              <BookOpen className="h-3.5 w-3.5 shrink-0 text-[var(--fantasy-gold)]" />
            </button>
          ))}
        </div>

        {fallbackActionInfo ? (
          <div className="fantasy-card rounded-[3px] border-[var(--fantasy-accent)]/60 p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-fantasy font-bold text-[var(--fantasy-gold)]">
                {fallbackActionInfo.label}
              </span>
              <button
                type="button"
                onClick={() => setFallbackActionInfo(null)}
                className="min-h-[32px] px-2 text-xs font-semibold text-[var(--fantasy-gold)] hover:underline"
              >
                Close
              </button>
            </div>
            <p className="mt-1 leading-relaxed text-foreground/90">
              {fallbackActionInfo.summary}
            </p>
          </div>
        ) : null}
      </section>
      </div>
    </div>
  );
}
