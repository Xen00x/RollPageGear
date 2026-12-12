import * as React from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Backpack, Check, ChevronLeft, Sparkles, X } from 'lucide-react';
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
import { compendiumDb } from '@/db/compendiumDb';
import type {
  CompendiumBackground,
  CompendiumClass,
  CompendiumEntity,
  CompendiumEntityType,
  CompendiumFeat,
  CompendiumItem,
  CompendiumRule,
  CompendiumSpecies,
  CompendiumSpell,
  CompendiumSubclass,
} from '@/db/schemas';
import { EntryRenderer, resolveCompendiumReference } from '@/engine/entryRenderer';
import type { TagReference, TagRollAction } from '@/engine/tagParser';
import { useRollStore } from '@/features/dice/rollStore';

export interface EntityPreviewTarget {
  entityType: CompendiumEntityType;
  entityId: string;
}

export interface EntityPreviewQuickAddProps {
  characterName: string;
  onAddItem?: (item: CompendiumItem) => Promise<void> | void;
  onAddSpell?: (spell: CompendiumSpell) => Promise<void> | void;
}

export interface EntityPreviewSheetProps {
  target: EntityPreviewTarget | null;
  onClose: () => void;
  quickAdd?: EntityPreviewQuickAddProps | null;
}

type LoadedPreviewRecord =
  | { entityType: 'spell'; entity: CompendiumSpell }
  | { entityType: 'class'; entity: CompendiumClass }
  | { entityType: 'subclass'; entity: CompendiumSubclass }
  | { entityType: 'species'; entity: CompendiumSpecies }
  | { entityType: 'background'; entity: CompendiumBackground }
  | { entityType: 'feat'; entity: CompendiumFeat }
  | { entityType: 'item'; entity: CompendiumItem }
  | { entityType: 'rule'; entity: CompendiumRule };

const ENTITY_TYPE_LABELS: Record<CompendiumEntityType, string> = {
  spell: 'Spell',
  class: 'Class',
  subclass: 'Subclass',
  species: 'Species',
  background: 'Background',
  feat: 'Feat',
  item: 'Item',
  rule: 'Rule',
};

const SPELL_SCHOOL_LABELS: Record<CompendiumSpell['school'], string> = {
  abjuration: 'Abjuration',
  conjuration: 'Conjuration',
  divination: 'Divination',
  enchantment: 'Enchantment',
  evocation: 'Evocation',
  illusion: 'Illusion',
  necromancy: 'Necromancy',
  transmutation: 'Transmutation',
};

const ITEM_RARITY_LABELS: Record<CompendiumItem['rarity'], string> = {
  none: 'Common',
  common: 'Common',
  uncommon: 'Uncommon',
  rare: 'Rare',
  veryRare: 'Very Rare',
  legendary: 'Legendary',
  artifact: 'Artifact',
};

function formatFeatCategory(category: string): string {
  switch (category) {
    case 'origin':
      return 'Origin';
    case 'general':
      return 'General';
    case 'fightingStyle':
      return 'Fighting Style';
    case 'epicBoon':
      return 'Epic Boon';
    default:
      return category
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/^./, (c) => c.toUpperCase());
  }
}

function formatSlugLabel(id: string): string {
  return id
    .replace(/_(?:[a-z0-9-]+_)?(x?phb|dmg|xdmg|tce|xge|srd)$/i, '')
    .replace(/[-_]+/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatItemType(type: string): string {
  return type
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/^./, (c) => c.toUpperCase());
}

function formatCoins(valueCp: number): string {
  if (valueCp <= 0) return '—';
  if (valueCp >= 100 && valueCp % 100 === 0) return `${valueCp / 100} gp`;
  if (valueCp >= 10 && valueCp % 10 === 0) return `${valueCp / 10} sp`;
  return `${valueCp} cp`;
}

function formatSpellLevel(level: number): string {
  return level === 0 ? 'Cantrip' : `Level ${level}`;
}

function formatComponents(c: CompendiumSpell['components']): string {
  const flags: string[] = [];
  if (c.verbal) flags.push('V');
  if (c.somatic) flags.push('S');
  if (c.material) flags.push(`M (${c.material})`);
  return flags.join(', ') || '—';
}

async function loadEntityByTarget(
  target: EntityPreviewTarget,
): Promise<LoadedPreviewRecord | null> {
  switch (target.entityType) {
    case 'spell': {
      const entity = await compendiumDb.spells.get(target.entityId);
      return entity ? { entityType: 'spell', entity } : null;
    }
    case 'class': {
      const entity = await compendiumDb.classes.get(target.entityId);
      return entity ? { entityType: 'class', entity } : null;
    }
    case 'subclass': {
      const entity = await compendiumDb.subclasses.get(target.entityId);
      return entity ? { entityType: 'subclass', entity } : null;
    }
    case 'species': {
      const entity = await compendiumDb.species.get(target.entityId);
      return entity ? { entityType: 'species', entity } : null;
    }
    case 'background': {
      const entity = await compendiumDb.backgrounds.get(target.entityId);
      return entity ? { entityType: 'background', entity } : null;
    }
    case 'feat': {
      const entity = await compendiumDb.feats.get(target.entityId);
      return entity ? { entityType: 'feat', entity } : null;
    }
    case 'item': {
      const entity = await compendiumDb.items.get(target.entityId);
      return entity ? { entityType: 'item', entity } : null;
    }
    case 'rule': {
      const entity = await compendiumDb.rules.get(target.entityId);
      return entity ? { entityType: 'rule', entity } : null;
    }
  }
}

function StatGrid({
  rows,
}: {
  rows: { label: string; value: string }[];
}): React.JSX.Element {
  return (
    <dl className="fantasy-card grid grid-cols-2 gap-2.5 rounded-[3px] p-3">
      {rows.map((row) => (
        <div key={row.label} className="min-w-0">
          <dt className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fantasy-muted)]">
            {row.label}
          </dt>
          <dd className="mt-0.5 break-words text-sm font-medium text-foreground">
            {row.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function renderMetadata(record: LoadedPreviewRecord): React.JSX.Element {
  switch (record.entityType) {
    case 'spell': {
      const s = record.entity;
      return (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            <Badge variant="spell">{formatSpellLevel(s.level)}</Badge>
            <Badge variant="secondary">{SPELL_SCHOOL_LABELS[s.school]}</Badge>
            {s.concentration ? <Badge variant="destructive">Concentration</Badge> : null}
            {s.ritual ? <Badge variant="emerald">Ritual</Badge> : null}
          </div>
          <StatGrid
            rows={[
              { label: 'Casting Time', value: s.castingTime },
              { label: 'Range', value: s.range },
              { label: 'Components', value: formatComponents(s.components) },
              { label: 'Duration', value: s.duration },
              {
                label: 'Classes',
                value: s.classes.length > 0 ? s.classes.join(', ') : '—',
              },
            ]}
          />
        </div>
      );
    }
    case 'class': {
      const c = record.entity;
      return (
        <StatGrid
          rows={[
            { label: 'Hit Die', value: `d${c.hitDie}` },
            {
              label: 'Saving Throws',
              value: c.savingThrows.map((a) => a.toUpperCase()).join(', ') || '—',
            },
            {
              label: 'Primary Abilities',
              value: c.primaryAbilities.map((a) => a.toUpperCase()).join(', ') || '—',
            },
            {
              label: c.subclassTitle,
              value: `Level ${c.subclassLevel}`,
            },
            {
              label: 'Spellcasting',
              value:
                c.casterProgression && c.casterProgression !== 'none'
                  ? `${c.casterProgression}${c.spellcastingAbility ? ` (${c.spellcastingAbility.toUpperCase()})` : ''}`
                  : 'None',
            },
            {
              label: 'Skill Choices',
              value: `${c.skillChoices.count} of ${c.skillChoices.from.length}`,
            },
          ]}
        />
      );
    }
    case 'subclass': {
      const sc = record.entity;
      return (
        <StatGrid
          rows={[
            { label: 'Base Class', value: sc.className },
            { label: 'Short Name', value: sc.shortName },
          ]}
        />
      );
    }
    case 'species': {
      const sp = record.entity;
      const bonusSummary = sp.abilityBonuses
        ? Object.entries(sp.abilityBonuses)
            .filter((entry): entry is [string, number] => typeof entry[1] === 'number')
            .map(([k, v]) => `${k.toUpperCase()} +${v}`)
            .join(', ')
        : sp.abilityBonusFlexible && sp.abilityBonusFlexible.length > 0
          ? sp.abilityBonusFlexible
              .map((item) => `${item.count}× +${item.amount}`)
              .join(', ')
          : 'By Background (2024)';

      return (
        <StatGrid
          rows={[
            { label: 'Speed', value: `${sp.speed} ft.` },
            { label: 'Size', value: sp.size.join(' / ') },
            {
              label: 'Darkvision',
              value: sp.darkvision ? `${sp.darkvision} ft.` : 'None',
            },
            { label: 'Ability Bonuses', value: bonusSummary },
            {
              label: 'Languages',
              value: sp.languages.length > 0 ? sp.languages.join(', ') : '—',
            },
          ]}
        />
      );
    }
    case 'background': {
      const bg = record.entity;
      return (
        <StatGrid
          rows={[
            {
              label: 'Skills',
              value: bg.skillProficiencies.join(', ') || '—',
            },
            {
              label: 'Tools',
              value: bg.toolProficiencies.join(', ') || '—',
            },
            {
              label: 'Origin Feat',
              value: bg.originFeatId
                ? formatSlugLabel(bg.originFeatId)
                : bg.featureName ?? '—',
            },
            {
              label: 'Ability Scores (2024)',
              value: bg.abilityBonusOptions
                ? bg.abilityBonusOptions.map((a) => a.toUpperCase()).join(', ')
                : '—',
            },
          ]}
        />
      );
    }
    case 'feat': {
      const feat = record.entity;
      return (
        <StatGrid
          rows={[
            { label: 'Category', value: formatFeatCategory(feat.category) },
            { label: 'Prerequisite', value: feat.prerequisite ?? 'None' },
            { label: 'Repeatable', value: feat.repeatable ? 'Yes' : 'No' },
          ]}
        />
      );
    }
    case 'item': {
      const item = record.entity;
      const rows: { label: string; value: string }[] = [
        { label: 'Type', value: formatItemType(item.type) },
        { label: 'Rarity', value: ITEM_RARITY_LABELS[item.rarity] },
        { label: 'Weight', value: `${item.weight} lb.` },
        { label: 'Cost', value: formatCoins(item.valueCp) },
      ];
      if (item.attunement) {
        rows.push({
          label: 'Attunement',
          value: typeof item.attunement === 'string' ? item.attunement : 'Required',
        });
      }
      if (item.weapon) {
        rows.push({
          label: 'Damage',
          value: `${item.weapon.damage} ${item.weapon.damageType}`,
        });
        if (item.weapon.mastery) {
          rows.push({ label: 'Mastery', value: item.weapon.mastery });
        }
        if (item.weapon.properties.length > 0) {
          rows.push({
            label: 'Properties',
            value: item.weapon.properties.join(', '),
          });
        }
      }
      if (item.armor) {
        rows.push({ label: 'Base AC', value: `${item.armor.baseAc}` });
        if (item.armor.strRequirement) {
          rows.push({
            label: 'Str Req.',
            value: `${item.armor.strRequirement}`,
          });
        }
      }
      return <StatGrid rows={rows} />;
    }
    case 'rule': {
      return (
        <StatGrid
          rows={[{ label: 'Rule Category', value: record.entity.category }]}
        />
      );
    }
  }
}

interface InteractiveRendererHandlers {
  onOpenReference: (ref: TagReference) => void;
  onRollDice: (roll: TagRollAction) => void;
  rollContextLabel: string;
}

function renderAdditionalSections(
  record: LoadedPreviewRecord,
  handlers: InteractiveRendererHandlers,
): React.JSX.Element | null {
  if (record.entityType === 'spell' && record.entity.higherLevel?.length) {
    const firstNode = record.entity.higherLevel[0];
    const hasOwnHeading =
      typeof firstNode === 'object' &&
      firstNode !== null &&
      !Array.isArray(firstNode) &&
      'name' in firstNode &&
      typeof firstNode.name === 'string' &&
      firstNode.name.trim().length > 0;
    return (
      <div className="space-y-1.5 rounded-[3px] border border-[var(--fantasy-accent)]/45 bg-[var(--fantasy-accent-glow)]/40 p-3">
        {!hasOwnHeading ? (
          <h4 className="font-fantasy text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
            At Higher Levels
          </h4>
        ) : null}
        <EntryRenderer
          entries={record.entity.higherLevel}
          onOpenReference={handlers.onOpenReference}
          onRollDice={handlers.onRollDice}
          rollContextLabel={handlers.rollContextLabel}
        />
      </div>
    );
  }

  if (record.entityType === 'species' && record.entity.traits.length > 0) {
    return (
      <div className="space-y-3">
        <h4 className="font-fantasy text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
          Species Traits
        </h4>
        {record.entity.traits.map((trait) => (
          <div
            key={trait.name}
            className="fantasy-card space-y-1 rounded-[3px] p-3"
          >
            <h5 className="font-fantasy text-sm font-bold text-[var(--fantasy-gold)]">
              {trait.name}
            </h5>
            <EntryRenderer
              entries={trait.entries}
              onOpenReference={handlers.onOpenReference}
              onRollDice={handlers.onRollDice}
              rollContextLabel={`${handlers.rollContextLabel}: ${trait.name}`}
            />
          </div>
        ))}
      </div>
    );
  }

  if (
    record.entityType === 'class' ||
    record.entityType === 'subclass'
  ) {
    const levels = Object.keys(record.entity.featuresByLevel).sort(
      (a, b) => Number(a) - Number(b),
    );
    if (levels.length === 0) return null;

    return (
      <div className="space-y-3">
        <h4 className="font-fantasy text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
          Features by Level
        </h4>
        {levels.map((lvl) => {
          const features = record.entity.featuresByLevel[lvl] ?? [];
          if (features.length === 0) return null;
          return (
            <div key={lvl} className="space-y-2">
              <div className="font-fantasy text-xs font-bold uppercase tracking-wider text-[var(--fantasy-gold)]">
                Level {lvl}
              </div>
              {features.map((feat) => (
                <div
                  key={feat.id}
                  className="fantasy-card space-y-1 rounded-[3px] p-3"
                >
                  <div className="font-fantasy text-sm font-semibold text-foreground">
                    {feat.name}
                  </div>
                  <EntryRenderer
                    entries={feat.entries}
                    onOpenReference={handlers.onOpenReference}
                    onRollDice={handlers.onRollDice}
                    rollContextLabel={feat.name}
                  />
                </div>
              ))}
            </div>
          );
        })}
      </div>
    );
  }

  if (
    record.entityType === 'background' &&
    record.entity.startingEquipment.length > 0
  ) {
    return (
      <div className="fantasy-card space-y-1.5 rounded-[3px] p-3">
        <h4 className="font-fantasy text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
          Starting Equipment
        </h4>
        <EntryRenderer
          entries={[{ type: 'list', items: record.entity.startingEquipment }]}
          onOpenReference={handlers.onOpenReference}
          onRollDice={handlers.onRollDice}
          rollContextLabel={handlers.rollContextLabel}
        />
      </div>
    );
  }

  return null;
}

export function EntityPreviewSheet({
  target,
  onClose,
  quickAdd = null,
}: EntityPreviewSheetProps): React.JSX.Element {
  const [navStack, setNavStack] = React.useState<
    Array<{ target: EntityPreviewTarget; fromName?: string }>
  >([]);
  const [refNotice, setRefNotice] = React.useState<string | null>(null);
  const [quickAddFeedback, setQuickAddFeedback] = React.useState<string | null>(null);

  React.useEffect(() => {
    setNavStack([]);
    setRefNotice(null);
    setQuickAddFeedback(null);
  }, [target?.entityType, target?.entityId]);

  const topStackEntry = navStack.length > 0 ? navStack[navStack.length - 1] : undefined;
  const activeTarget: EntityPreviewTarget | null = topStackEntry?.target ?? target;

  const loaded = useLiveQuery(async () => {
    if (!activeTarget) return null;
    return loadEntityByTarget(activeTarget);
  }, [activeTarget?.entityType, activeTarget?.entityId]);

  const entity: CompendiumEntity | null = loaded?.entity ?? null;
  const isOpen = target !== null;

  const handleOpenReference = React.useCallback(
    async (ref: TagReference) => {
      setRefNotice(null);
      const resolved = await resolveCompendiumReference(ref, entity?.edition);
      if (!resolved) {
        setRefNotice(
          `Entry "${ref.displayText}" was not found in the local compendium.`,
        );
        return;
      }

      if (
        activeTarget &&
        resolved.entityType === activeTarget.entityType &&
        resolved.entityId === activeTarget.entityId
      ) {
        return;
      }

      setNavStack((prev) => [
        ...prev,
        { target: resolved, fromName: entity?.name },
      ]);
    },
    [activeTarget, entity?.edition],
  );

  const handleRollDice = React.useCallback(
    (roll: TagRollAction) => {
      const label =
        roll.label ??
        entity?.name ??
        (roll.kind === 'hit' ? 'Attack Roll' : 'Damage Roll');

      if (roll.kind === 'damage') {
        useRollStore.getState().rollFormulaAction({
          label,
          formula: roll.formula,
        });
      } else {
        useRollStore.getState().rollCheckAction({
          label,
          bonus: roll.bonus,
        });
      }
    },
    [entity?.name],
  );

  const handleBack = React.useCallback(() => {
    setRefNotice(null);
    setNavStack((prev) => prev.slice(0, -1));
  }, []);

  return (
    <Drawer
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DrawerContent desktopCenter>
        <DrawerHeader>
          {navStack.length > 0 ? (
            <div className="mb-1 flex items-center">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleBack}
                className="-ml-2 min-h-[44px] px-2.5 text-[var(--fantasy-gold)]"
              >
                <ChevronLeft className="h-4 w-4" />
                <span>
                  {topStackEntry?.fromName
                    ? `Back to ${topStackEntry.fromName}`
                    : 'Back'}
                </span>
              </Button>
            </div>
          ) : null}

          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {activeTarget ? (
                  <Badge variant={activeTarget.entityType}>
                    {ENTITY_TYPE_LABELS[activeTarget.entityType]}
                  </Badge>
                ) : null}
                {entity ? (
                  <>
                    <Badge
                      variant={
                        entity.edition === '2024' ? 'edition2024' : 'edition2014'
                      }
                    >
                      {entity.edition}
                    </Badge>
                    <Badge variant="outline">{entity.source}</Badge>
                  </>
                ) : null}
              </div>
              <DrawerTitle>{entity ? entity.name : 'Loading entry...'}</DrawerTitle>
              <DrawerDescription className="sr-only">
                Detailed 5e compendium entry viewer
              </DrawerDescription>
            </div>

            <DrawerClose asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Close preview"
                className="shrink-0 text-[var(--fantasy-muted)] hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </Button>
            </DrawerClose>
          </div>
        </DrawerHeader>

        <DrawerBody>
          {refNotice ? (
            <div
              role="status"
              className="mb-3 rounded-[2px] border border-[var(--fantasy-accent)]/50 bg-[var(--fantasy-accent-glow)] px-3 py-2 text-xs text-[var(--fantasy-gold)]"
            >
              {refNotice}
            </div>
          ) : null}

          {loaded === undefined ? (
            <p className="py-6 text-center text-sm text-[var(--fantasy-muted)]">
              Loading entry from IndexedDB...
            </p>
          ) : loaded === null ? (
            <p className="py-6 text-center text-sm text-red-400">
              Entry not found in local compendium.
            </p>
          ) : (
            <div className="space-y-4 pb-2">
              {quickAdd && loaded.entityType === 'item' && quickAdd.onAddItem ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[3px] border border-[var(--fantasy-border-outer)] bg-black/30 px-3 py-2">
                  <span className="text-xs text-[var(--fantasy-muted)]">
                    Active Hero: <strong className="text-foreground">{quickAdd.characterName}</strong>
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    onClick={async () => {
                      await quickAdd.onAddItem?.(loaded.entity);
                      setQuickAddFeedback(`Added "${loaded.entity.name}" to ${quickAdd.characterName}'s Gear.`);
                    }}
                    className="fantasy-btn-primary min-h-[36px] gap-1.5 px-3 text-xs font-bold"
                  >
                    <Backpack className="h-3.5 w-3.5" />
                    <span>+ Add to Gear</span>
                  </Button>
                </div>
              ) : null}

              {quickAdd && loaded.entityType === 'spell' && quickAdd.onAddSpell ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[3px] border border-[var(--fantasy-border-outer)] bg-black/30 px-3 py-2">
                  <span className="text-xs text-[var(--fantasy-muted)]">
                    Active Hero: <strong className="text-foreground">{quickAdd.characterName}</strong>
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    onClick={async () => {
                      await quickAdd.onAddSpell?.(loaded.entity);
                      setQuickAddFeedback(`Added "${loaded.entity.name}" to ${quickAdd.characterName}'s Spells.`);
                    }}
                    className="fantasy-btn-primary min-h-[36px] gap-1.5 px-3 text-xs font-bold"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>+ Add to Spells</span>
                  </Button>
                </div>
              ) : null}

              {quickAddFeedback ? (
                <div
                  role="status"
                  className="flex items-center gap-1.5 rounded-[2px] border border-emerald-500/50 bg-emerald-950/35 px-3 py-2 text-xs text-emerald-200"
                >
                  <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  <span>{quickAddFeedback}</span>
                </div>
              ) : null}

              {renderMetadata(loaded)}

              {loaded.entity.entries.length > 0 ? (
                <div className="space-y-2">
                  <h4 className="font-fantasy text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
                    Description
                  </h4>
                  <EntryRenderer
                    entries={loaded.entity.entries}
                    onOpenReference={(ref) => {
                      void handleOpenReference(ref);
                    }}
                    onRollDice={handleRollDice}
                    rollContextLabel={loaded.entity.name}
                  />
                </div>
              ) : null}

              {renderAdditionalSections(loaded, {
                onOpenReference: (ref) => {
                  void handleOpenReference(ref);
                },
                onRollDice: handleRollDice,
                rollContextLabel: loaded.entity.name,
              })}
            </div>
          )}
        </DrawerBody>
      </DrawerContent>
    </Drawer>
  );
}
