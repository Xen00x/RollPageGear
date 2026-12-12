import * as React from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowUp,
  BookOpen,
  Check,
  Dices,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Wand2,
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
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer';
import { Input } from '@/components/ui/input';
import { compendiumDb } from '@/db/compendiumDb';
import type { CompendiumSpell, CustomSpell, SpellSchool } from '@/db/schemas';
import { getRulesMode } from '@/engine/characterValidator';
import { ABILITY_LABELS } from '@/engine/constants';
import { EntryRenderer } from '@/engine/entryRenderer';
import {
  computeSpellDamageAtLevel,
  extractSpellDamageInfo,
  type ComputedSpellDamage,
  type ParsedSpellDamage,
} from '@/engine/spellDamage';
import {
  buildSpellNameIndex,
  canonicalSpellKey,
  computeCharacterSpellQuota,
  getAlwaysPreparedClassFeatureSpellNames,
  getCharacterRitualCapabilities,
  getEffectiveSubclassBonusSpells,
  getEffectiveSubclassExpandedSpellNames,
  parseBonusSpellRef,
  resolveBonusSpellRef,
} from '@/engine/spellLimits';
import { useRollStore } from '@/features/dice/rollStore';
import { EmptyCharacterState } from '@/features/sheet/EmptyCharacterState';
import type { ActiveCharacterApi } from '@/features/sheet/useActiveCharacter';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/store/appStore';

export interface SpellsTabProps {
  api: ActiveCharacterApi;
}

type SpellListMode = 'prepared' | 'known' | 'class';
type SpellLevelFilter = 'all' | '0' | '1' | '2' | '3' | '4' | '5+';

interface DisplaySpell {
  id: string;
  name: string;
  source: string;
  level: number;
  school: SpellSchool;
  castingTime: string;
  range: string;
  duration: string;
  concentration: boolean;
  ritual: boolean;
  isCustom: boolean;
  isBonusPrepared: boolean;
  isMissingFromCompendium?: boolean;
  customSpell?: CustomSpell;
  damageInfo?: ParsedSpellDamage | null;
}

function formatMissingSpellId(rawId: string): { name: string; source: string } {
  const parts = rawId.split('_');
  const rawSource =
    parts.length > 1 ? (parts[parts.length - 1] ?? '').toUpperCase() : 'EXTERNAL';
  const slug = parts.length > 1 ? parts.slice(0, -1).join('_') : rawId;
  const name = slug
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .trim();
  return { name: name || rawId, source: rawSource || 'EXTERNAL' };
}

const SPELL_SCHOOL_LABELS: Record<SpellSchool, string> = {
  abjuration: 'Abjuration',
  conjuration: 'Conjuration',
  divination: 'Divination',
  enchantment: 'Enchantment',
  evocation: 'Evocation',
  illusion: 'Illusion',
  necromancy: 'Necromancy',
  transmutation: 'Transmutation',
};

const LEVEL_FILTER_OPTIONS: { id: SpellLevelFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: '0', label: 'Cantrips' },
  { id: '1', label: '1st' },
  { id: '2', label: '2nd' },
  { id: '3', label: '3rd' },
  { id: '4', label: '4th' },
  { id: '5+', label: '5th+' },
];

const ORDINAL_LEVEL_LABELS: Record<number, string> = {
  0: 'Cantrips',
  1: '1st Level',
  2: '2nd Level',
  3: '3rd Level',
  4: '4th Level',
  5: '5th Level',
  6: '6th Level',
  7: '7th Level',
  8: '8th Level',
  9: '9th Level',
};

function formatOrdinalLevel(level: number): string {
  return ORDINAL_LEVEL_LABELS[level] ?? `${level}th Level`;
}

function formatSigned(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`;
}

function matchesLevelFilter(level: number, filter: SpellLevelFilter): boolean {
  switch (filter) {
    case 'all':
      return true;
    case '0':
      return level === 0;
    case '1':
      return level === 1;
    case '2':
      return level === 2;
    case '3':
      return level === 3;
    case '4':
      return level === 4;
    case '5+':
      return level >= 5;
  }
}

export function SpellsTab({ api }: SpellsTabProps): React.JSX.Element {
  const { character, ctx, sheet, isLoading } = api;
  const openEntityPreview = useAppStore((s) => s.openEntityPreview);
  const openEntityByReference = useAppStore((s) => s.openEntityByReference);
  const setCompendiumSourceOpen = useAppStore((s) => s.setCompendiumSourceOpen);

  const [mode, setMode] = React.useState<SpellListMode>('prepared');
  const [searchQuery, setSearchQuery] = React.useState('');
  const [levelFilter, setLevelFilter] = React.useState<SpellLevelFilter>('all');
  const [allowQuotaOverride, setAllowQuotaOverride] = React.useState(false);
  const [castFeedback, setCastFeedback] = React.useState<{
    message: string;
    isError: boolean;
    rollAction?: {
      label: string;
      formula: string;
      displayText: string;
    };
  } | null>(null);
  const [customPreviewSpell, setCustomPreviewSpell] =
    React.useState<CustomSpell | null>(null);
  const [isCustomSpellOpen, setIsCustomSpellOpen] = React.useState(false);
  const [customSpellName, setCustomSpellName] = React.useState('');
  const [customSpellLevel, setCustomSpellLevel] = React.useState('1');
  const [customSpellSchool, setCustomSpellSchool] = React.useState<SpellSchool>('evocation');
  const [customSpellTime, setCustomSpellTime] = React.useState('1 action');
  const [customSpellRange, setCustomSpellRange] = React.useState('60 feet');
  const [customSpellDuration, setCustomSpellDuration] = React.useState('Instantaneous');
  const [customSpellConc, setCustomSpellConc] = React.useState(false);
  const [customSpellRitual, setCustomSpellRitual] = React.useState(false);
  const [customSpellDesc, setCustomSpellDesc] = React.useState('');
  const [upcastPickerSpell, setUpcastPickerSpell] =
    React.useState<DisplaySpell | null>(null);

  const edition = character?.edition;

  const editionSpells = useLiveQuery(async (): Promise<CompendiumSpell[]> => {
    if (!edition) return [];
    return compendiumDb.spells.where('edition').equals(edition).toArray();
  }, [edition]);

  React.useEffect(() => {
    if (!castFeedback) return;
    const timeoutMs = castFeedback.rollAction ? 6500 : 3200;
    const timer = window.setTimeout(() => {
      setCastFeedback(null);
    }, timeoutMs);
    return () => window.clearTimeout(timer);
  }, [castFeedback]);

  const preparedIdSet = React.useMemo(
    () => new Set(character?.choices.preparedSpellIds ?? []),
    [character?.choices.preparedSpellIds],
  );

  const knownIdSet = React.useMemo(
    () =>
      new Set(
        character?.choices.knownSpellIds ??
          character?.choices.preparedSpellIds ??
          [],
      ),
    [character?.choices.knownSpellIds, character?.choices.preparedSpellIds],
  );

  const isWizardCaster = React.useMemo(() => {
    if (!character) return false;
    const primaryCaster =
      character.choices.classes.find((c) => {
        const def = ctx.classes[c.classId];
        return def && def.casterProgression && def.casterProgression !== 'none';
      }) ?? character.choices.classes[0];
    if (!primaryCaster) return false;
    const def = ctx.classes[primaryCaster.classId];
    if (def) {
      return def.name.trim().toLowerCase() === 'wizard';
    }
    return primaryCaster.classId.toLowerCase().startsWith('wizard');
  }, [character, ctx.classes]);

  const knownTabLabel = isWizardCaster ? 'Spellbook' : 'Known';
  const inBookLabel = isWizardCaster ? 'In Book' : 'Known';

  const casterClassNames = React.useMemo(() => {
    const names = new Set<string>();
    if (!character) return names;
    for (const clsChoice of character.choices.classes) {
      const clsDef = ctx.classes[clsChoice.classId];
      if (
        clsDef &&
        clsDef.casterProgression &&
        clsDef.casterProgression !== 'none'
      ) {
        names.add(clsDef.name.trim().toLowerCase());
      }
    }
    return names;
  }, [character, ctx.classes]);

  const mergedCompendiumSpells = React.useMemo(() => {
    const byId = new Map<string, CompendiumSpell>();
    for (const [key, sp] of Object.entries(ctx.spells)) {
      byId.set(key, sp);
      byId.set(sp.id, sp);
    }
    for (const sp of editionSpells ?? []) {
      byId.set(sp.id, sp);
    }
    return byId;
  }, [ctx.spells, editionSpells]);

  const spellsByCanonicalName = React.useMemo(
    () => buildSpellNameIndex(mergedCompendiumSpells.values()),
    [mergedCompendiumSpells],
  );

  const bonusSpellIdSet = React.useMemo(() => {
    const set = new Set<string>();
    if (!character) return set;

    // Collect canonical names already present in prepared/known so unresolved name refs
    // never create duplicate placeholder entries when the character already stores the spell ID.
    const existingNameKeys = new Set<string>();
    for (const id of new Set([...preparedIdSet, ...knownIdSet])) {
      const sp = mergedCompendiumSpells.get(id);
      if (sp) {
        existingNameKeys.add(canonicalSpellKey(sp.name));
      } else {
        existingNameKeys.add(parseBonusSpellRef(id).nameKey);
      }
    }

    const allowCrossEdition = getRulesMode(character) !== 'strict';
    for (const clsChoice of character.choices.classes) {
      const clsDef = ctx.classes[clsChoice.classId];
      // 2024 SRD 5.2.1 always-prepared class feature spells (Druid, Ranger, Paladin, Warlock)
      for (const alwaysName of getAlwaysPreparedClassFeatureSpellNames(
        clsDef,
        clsChoice.level,
        character.edition,
        clsChoice.classId,
      )) {
        const matched = resolveBonusSpellRef(
          alwaysName,
          mergedCompendiumSpells,
          spellsByCanonicalName,
          character.edition,
          { allowCrossEdition },
        );
        if (matched) {
          set.add(matched.id);
          existingNameKeys.add(canonicalSpellKey(matched.name));
        }
      }

      if (!clsChoice.subclassId) continue;
      const sub = ctx.subclasses[clsChoice.subclassId];
      const effectiveBonus = getEffectiveSubclassBonusSpells(sub, character);
      if (!effectiveBonus) continue;
      for (const [lvlStr, refs] of Object.entries(effectiveBonus)) {
        const lvl = Number(lvlStr);
        if (Number.isFinite(lvl) && lvl <= clsChoice.level) {
          for (const rawRef of refs) {
            const matched = resolveBonusSpellRef(
              rawRef,
              mergedCompendiumSpells,
              spellsByCanonicalName,
              character.edition,
              { allowCrossEdition },
            );
            if (matched) {
              set.add(matched.id);
              existingNameKeys.add(canonicalSpellKey(matched.name));
            } else {
              const parsed = parseBonusSpellRef(rawRef);
              if (parsed.nameKey && !existingNameKeys.has(parsed.nameKey)) {
                set.add(rawRef);
                existingNameKeys.add(parsed.nameKey);
              }
            }
          }
        }
      }
    }
    return set;
  }, [
    character,
    ctx.classes,
    ctx.subclasses,
    knownIdSet,
    mergedCompendiumSpells,
    preparedIdSet,
    spellsByCanonicalName,
  ]);

  const expandedClassSpellNames = React.useMemo(() => {
    const names = new Set<string>();
    if (!character) return names;
    for (const clsChoice of character.choices.classes) {
      if (!clsChoice.subclassId) continue;
      const sub = ctx.subclasses[clsChoice.subclassId];
      for (const n of getEffectiveSubclassExpandedSpellNames(sub, 9)) {
        names.add(n);
      }
    }
    return names;
  }, [character, ctx.subclasses]);

  const ritualCaps = React.useMemo(
    () =>
      character
        ? getCharacterRitualCapabilities(character, ctx)
        : { canCastPreparedRitual: false, canCastUnpreparedRitual: false },
    [character, ctx],
  );

  const missingPreparedSpellIds = React.useMemo(() => {
    if (!character || editionSpells === undefined) return [] as string[];
    const missing: string[] = [];
    for (const id of new Set([...preparedIdSet, ...bonusSpellIdSet])) {
      if (!mergedCompendiumSpells.has(id)) {
        missing.push(id);
      }
    }
    return missing;
  }, [bonusSpellIdSet, character, editionSpells, mergedCompendiumSpells, preparedIdSet]);

  const missingKnownSpellIds = React.useMemo(() => {
    if (!character || editionSpells === undefined) return [] as string[];
    const missing: string[] = [];
    for (const id of new Set([...knownIdSet, ...preparedIdSet, ...bonusSpellIdSet])) {
      if (!mergedCompendiumSpells.has(id)) {
        missing.push(id);
      }
    }
    return missing;
  }, [bonusSpellIdSet, character, editionSpells, knownIdSet, mergedCompendiumSpells, preparedIdSet]);

  const spellQuota = React.useMemo(() => {
    if (!character) return null;
    const mods = sheet
      ? {
          str: sheet.abilities.str.modifier,
          dex: sheet.abilities.dex.modifier,
          con: sheet.abilities.con.modifier,
          int: sheet.abilities.int.modifier,
          wis: sheet.abilities.wis.modifier,
          cha: sheet.abilities.cha.modifier,
        }
      : undefined;
    return computeCharacterSpellQuota(character, ctx, mergedCompendiumSpells, mods);
  }, [character, ctx, mergedCompendiumSpells, sheet]);

  // Canonical spell name -> first known variant { id, source } for one-variant-per-spell policy
  const knownCanonicalVariantMap = React.useMemo(() => {
    const map = new Map<string, { id: string; source: string }>();
    const allKnownIds = new Set([
      ...knownIdSet,
      ...preparedIdSet,
      ...bonusSpellIdSet,
    ]);
    for (const id of allKnownIds) {
      const sp = mergedCompendiumSpells.get(id);
      if (!sp) continue;
      const key = canonicalSpellKey(sp.name);
      if (!map.has(key)) {
        map.set(key, { id: sp.id, source: sp.source });
      }
    }
    return map;
  }, [bonusSpellIdSet, knownIdSet, mergedCompendiumSpells, preparedIdSet]);

  const allAvailableSpells = React.useMemo((): DisplaySpell[] => {
    if (!character) return [];

    const list: DisplaySpell[] = [];

    for (const spell of mergedCompendiumSpells.values()) {
      const isPrepared = preparedIdSet.has(spell.id);
      const isBonus = bonusSpellIdSet.has(spell.id);
      const isKnown = knownIdSet.has(spell.id) || isPrepared || isBonus;
      const matchesCharacterClass =
        casterClassNames.size === 0 ||
        spell.classes.some((c) =>
          casterClassNames.has(c.trim().toLowerCase()),
        ) ||
        expandedClassSpellNames.has(canonicalSpellKey(spell.name));

      if (mode === 'prepared') {
        if (!isPrepared && !isBonus) continue;
      } else if (mode === 'known') {
        if (!isKnown) continue;
      } else if (
        casterClassNames.size > 0 &&
        !matchesCharacterClass &&
        !isKnown
      ) {
        continue;
      }

      list.push({
        id: spell.id,
        name: spell.name,
        source: spell.source,
        level: spell.level,
        school: spell.school,
        castingTime: spell.castingTime,
        range: spell.range,
        duration: spell.duration,
        concentration: spell.concentration,
        ritual: spell.ritual,
        isCustom: false,
        isBonusPrepared: isBonus,
        damageInfo: extractSpellDamageInfo(spell),
      });
    }

    if (mode !== 'class') {
      const missingIds =
        mode === 'prepared' ? missingPreparedSpellIds : missingKnownSpellIds;
      for (const missingId of missingIds) {
        const formatted = formatMissingSpellId(missingId);
        list.push({
          id: missingId,
          name: formatted.name,
          source: formatted.source,
          level: -1,
          school: 'evocation',
          castingTime: '',
          range: '',
          duration: '',
          concentration: false,
          ritual: false,
          isCustom: false,
          isBonusPrepared: bonusSpellIdSet.has(missingId),
          isMissingFromCompendium: true,
        });
      }

      for (const customSpell of character.custom.spells) {
        list.push({
          id: customSpell.id,
          name: customSpell.name,
          source: 'Custom',
          level: customSpell.level,
          school: customSpell.school,
          castingTime: customSpell.castingTime,
          range: customSpell.range,
          duration: customSpell.duration,
          concentration: customSpell.concentration,
          ritual: customSpell.ritual,
          isCustom: true,
          isBonusPrepared: false,
          customSpell,
          damageInfo: extractSpellDamageInfo({
            name: customSpell.name,
            level: customSpell.level,
            entries: customSpell.entries,
          }),
        });
      }
    }

    list.sort((a, b) => {
      if (a.level !== b.level) return a.level - b.level;
      const byName = a.name.localeCompare(b.name);
      if (byName !== 0) return byName;
      return a.source.localeCompare(b.source);
    });

    return list;
  }, [
    bonusSpellIdSet,
    casterClassNames,
    character,
    expandedClassSpellNames,
    knownIdSet,
    mergedCompendiumSpells,
    missingKnownSpellIds,
    missingPreparedSpellIds,
    mode,
    preparedIdSet,
  ]);

  const filteredSpells = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allAvailableSpells.filter((spell) => {
      if (!spell.isMissingFromCompendium && !matchesLevelFilter(spell.level, levelFilter)) {
        return false;
      }
      if (spell.isMissingFromCompendium && levelFilter !== 'all') {
        return false;
      }
      if (!q) return true;
      const schoolLabel = SPELL_SCHOOL_LABELS[spell.school].toLowerCase();
      return (
        spell.name.toLowerCase().includes(q) ||
        spell.source.toLowerCase().includes(q) ||
        spell.school.toLowerCase().includes(q) ||
        schoolLabel.includes(q)
      );
    });
  }, [allAvailableSpells, levelFilter, searchQuery]);

  const groupedByLevel = React.useMemo(() => {
    const groups = new Map<number, DisplaySpell[]>();
    for (const spell of filteredSpells) {
      const bucket = groups.get(spell.level);
      if (bucket) {
        bucket.push(spell);
      } else {
        groups.set(spell.level, [spell]);
      }
    }
    return Array.from(groups.entries()).sort((a, b) => a[0] - b[0]);
  }, [filteredSpells]);

  if (!character || !sheet) {
    return (
      <EmptyCharacterState
        isLoading={isLoading}
        loadingTitle="Loading Spells..."
        loadingDescription="Preparing spell slots, spellbook, and class list."
        hasCharacters={api.characters.length > 0}
      />
    );
  }

  const totalCharacterLevel = sheet.totalLevel;
  const primarySpellcastingMod =
    sheet.spellcasting.classes[0]
      ? sheet.abilities[sheet.spellcasting.classes[0].ability].modifier
      : 0;

  const getSpellDamageForLevel = (
    spell: DisplaySpell,
    castLevel: number,
  ): ComputedSpellDamage | null => {
    if (!spell.damageInfo) return null;
    return computeSpellDamageAtLevel(spell.damageInfo, castLevel, {
      characterLevel: totalCharacterLevel,
      spellcastingMod: primarySpellcastingMod,
    });
  };

  const buildSpellRollLabel = (
    spell: DisplaySpell,
    castLevel: number,
    dmg: ComputedSpellDamage,
  ): string => {
    const levelTag =
      spell.level > 0 && castLevel > spell.level
        ? ` (${formatOrdinalLevel(castLevel)})`
        : '';
    const typeTag = dmg.damageType ? ` ${dmg.damageType}` : '';
    return `${spell.name}${levelTag}${typeTag} damage`;
  };

  const handleRollSpellDamage = (
    spell: DisplaySpell,
    castLevel: number,
    dmg: ComputedSpellDamage,
  ): void => {
    useRollStore.getState().rollFormulaAction({
      label: buildSpellRollLabel(spell, castLevel, dmg),
      formula: dmg.rollFormula,
      characterId: character.id,
    });
  };

  const getAvailableCastSlots = (minLevel: number): Array<{ key: string; label: string; max: number; slotLevel: number; isPact: boolean }> => {
    const out: Array<{ key: string; label: string; max: number; slotLevel: number; isPact: boolean }> = [];
    for (const s of sheet.spellcasting.slots) {
      if (s.level >= minLevel && s.remaining > 0) {
        out.push({
          key: String(s.level),
          label: `${formatOrdinalLevel(s.level)} (${s.remaining}/${s.max})`,
          max: s.max,
          slotLevel: s.level,
          isPact: false,
        });
      }
    }
    const pact = sheet.spellcasting.pactSlots;
    if (pact && pact.remaining > 0 && pact.slotLevel >= minLevel) {
      out.push({
        key: 'pact',
        label: `Pact Magic ${formatOrdinalLevel(pact.slotLevel)} (${pact.remaining}/${pact.count})`,
        max: pact.count,
        slotLevel: pact.slotLevel,
        isPact: true,
      });
    }
    return out;
  };

  const applyPostCastTurnState = async (
    spell: DisplaySpell,
    spentSlot: boolean,
  ): Promise<string> => {
    const prevConc = character.state.turnState?.concentratingSpell ?? null;
    const patch: Partial<NonNullable<typeof character.state.turnState>> = {};
    let extraNote = '';
    if (spell.concentration) {
      patch.concentratingSpell = spell.name;
      if (prevConc && prevConc !== spell.name) {
        extraNote = ` Concentration switched from "${prevConc}".`;
      } else {
        extraNote = ' Concentrating.';
      }
    }
    if (spentSlot && character.edition === '2024') {
      patch.spellSlotSpentThisTurn = true;
    }
    if (Object.keys(patch).length > 0) {
      await api.updateTurnState?.(patch);
    }
    return extraNote;
  };

  const handleCastSpell = async (
    spell: DisplaySpell,
    asRitual = false,
    chosenSlotKey?: string,
  ): Promise<void> => {
    if (spell.isMissingFromCompendium || spell.level < 0) {
      setCompendiumSourceOpen(true);
      return;
    }

    // RAW: Non-proficient armor blocks spellcasting
    if (sheet.armorClass.wearingNonProficientArmor && getRulesMode(character) === 'strict') {
      setCastFeedback({
        message: `Cannot cast "${spell.name}" while wearing armor/shield you lack proficiency with (RAW).`,
        isError: true,
      });
      return;
    }

    if (asRitual && spell.ritual) {
      const concNote = await applyPostCastTurnState(spell, false);
      setCastFeedback({
        message: `Cast "${spell.name}" as a ritual (no slot expended).${concNote}`,
        isError: false,
      });
      return;
    }

    if (spell.level === 0) {
      const concNote = await applyPostCastTurnState(spell, false);
      const dmg = getSpellDamageForLevel(spell, 0);
      setCastFeedback({
        message: `Cast cantrip "${spell.name}" (no slot expended).${concNote}`,
        isError: false,
        rollAction: dmg
          ? {
              label: buildSpellRollLabel(spell, 0, dmg),
              formula: dmg.rollFormula,
              displayText: dmg.displayText,
            }
          : undefined,
      });
      return;
    }

    const availableSlots = getAvailableCastSlots(spell.level);
    if (availableSlots.length === 0) {
      setCastFeedback({
        message: `No remaining ${formatOrdinalLevel(spell.level)}+ slots to cast "${spell.name}".`,
        isError: true,
      });
      return;
    }

    // Explicit slot chosen (from Upcast picker)
    if (chosenSlotKey) {
      const target = availableSlots.find((s) => s.key === chosenSlotKey);
      if (!target) {
        setCastFeedback({
          message: `Selected slot is no longer available for "${spell.name}".`,
          isError: true,
        });
        return;
      }
      const ok = await api.expendSpellSlot(target.key, target.max);
      if (ok) {
        const concNote = await applyPostCastTurnState(spell, true);
        const upcastSuffix =
          target.slotLevel > spell.level ? ' (upcast)' : '';
        const dmg = getSpellDamageForLevel(spell, target.slotLevel);
        setCastFeedback({
          message: `Cast "${spell.name}" — expended ${target.isPact ? 'a Pact Magic' : `a ${formatOrdinalLevel(target.slotLevel)}`} slot${upcastSuffix}.${concNote}`,
          isError: false,
          rollAction: dmg
            ? {
                label: buildSpellRollLabel(spell, target.slotLevel, dmg),
                formula: dmg.rollFormula,
                displayText: dmg.displayText,
              }
            : undefined,
        });
        setUpcastPickerSpell(null);
      }
      return;
    }

    // Default 1-tap cast: prefer exact base slot, else Pact slot, else prompt/use higher slot
    const exactNormal = availableSlots.find((s) => !s.isPact && s.slotLevel === spell.level);
    if (exactNormal) {
      const ok = await api.expendSpellSlot(exactNormal.key, exactNormal.max);
      if (ok) {
        const concNote = await applyPostCastTurnState(spell, true);
        const dmg = getSpellDamageForLevel(spell, spell.level);
        setCastFeedback({
          message: `Cast "${spell.name}" — expended a ${formatOrdinalLevel(spell.level)} slot.${concNote}`,
          isError: false,
          rollAction: dmg
            ? {
                label: buildSpellRollLabel(spell, spell.level, dmg),
                formula: dmg.rollFormula,
                displayText: dmg.displayText,
              }
            : undefined,
        });
        return;
      }
    }

    const pactSlot = availableSlots.find((s) => s.isPact);
    if (pactSlot && availableSlots.length === 1) {
      const ok = await api.expendSpellSlot('pact', pactSlot.max);
      if (ok) {
        const concNote = await applyPostCastTurnState(spell, true);
        const dmg = getSpellDamageForLevel(spell, pactSlot.slotLevel);
        setCastFeedback({
          message: `Cast "${spell.name}" — expended a Pact Magic slot (${formatOrdinalLevel(pactSlot.slotLevel)}).${concNote}`,
          isError: false,
          rollAction: dmg
            ? {
                label: buildSpellRollLabel(spell, pactSlot.slotLevel, dmg),
                formula: dmg.rollFormula,
                displayText: dmg.displayText,
              }
            : undefined,
        });
        return;
      }
    }

    // Exact slot depleted (or only higher slots remain): open slot picker if multiple, or auto-upcast if 1
    if (availableSlots.length === 1) {
      const onlySlot = availableSlots[0]!;
      const ok = await api.expendSpellSlot(onlySlot.key, onlySlot.max);
      if (ok) {
        const concNote = await applyPostCastTurnState(spell, true);
        const dmg = getSpellDamageForLevel(spell, onlySlot.slotLevel);
        setCastFeedback({
          message: `Cast "${spell.name}" — upcast using a ${formatOrdinalLevel(onlySlot.slotLevel)} slot.${concNote}`,
          isError: false,
          rollAction: dmg
            ? {
                label: buildSpellRollLabel(spell, onlySlot.slotLevel, dmg),
                formula: dmg.rollFormula,
                displayText: dmg.displayText,
              }
            : undefined,
        });
        return;
      }
    }

    setUpcastPickerSpell(spell);
  };

  const hasAnySlots =
    sheet.spellcasting.slots.some((s) => s.max > 0) ||
    sheet.spellcasting.pactSlots !== null;

  return (
    <div className="space-y-4 pb-2">
      {/* Spellcasting Summary (header outside frame, flat rows separated by horizontal dividers) */}
      <section aria-label="Spellcasting" className="space-y-2">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[var(--fantasy-gold)]" />
            <h2 className="font-fantasy text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
              Spellcasting
            </h2>
          </div>
          {sheet.spellcasting.casterLevel > 0 ? (
            <Badge variant="default">
              Caster Lv. {sheet.spellcasting.casterLevel}
            </Badge>
          ) : null}
        </div>

        <div className="fantasy-card divide-y divide-[var(--fantasy-border-outer)]/60 rounded-[3px]">
          {sheet.spellcasting.classes.length === 0 ? (
            <p className="px-3.5 py-3 text-xs text-[var(--fantasy-muted)]">
              This character does not have a spellcasting class yet. You can still
              browse spells or add custom spells.
            </p>
          ) : (
            sheet.spellcasting.classes.map((cls) => (
              <div
                key={cls.classId}
                className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="font-display font-fantasy truncate text-sm font-semibold text-[var(--fantasy-gold)]">
                    {cls.className}
                  </div>
                  <div className="text-xs text-[var(--fantasy-muted)]">
                    Spell Ability: {ABILITY_LABELS[cls.ability]}
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <div className="border-r border-[var(--fantasy-border-outer)]/60 pr-3 text-center">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--fantasy-muted)]">
                      Save DC
                    </div>
                    <div className="font-mono text-base font-bold leading-tight text-foreground">
                      {cls.spellSaveDc}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      const conds = new Set(
                        character.state.activeConditions.map((c) => c.trim().toLowerCase()),
                      );
                      const toggles = new Set(character.state.activeToggles);
                      const hasDisadv =
                        conds.has('poisoned') ||
                        conds.has('blinded') ||
                        conds.has('frightened') ||
                        conds.has('prone') ||
                        conds.has('restrained') ||
                        (character.edition === '2014' && sheet.exhaustionLevel >= 3);
                      const hasAdv =
                        conds.has('invisible') ||
                        (character.edition === '2024' &&
                          toggles.has('innate_sorcery') &&
                          cls.className.toLowerCase() === 'sorcerer');
                      const spellAtkAdv =
                        hasAdv && !hasDisadv
                          ? 'advantage'
                          : hasDisadv && !hasAdv
                            ? 'disadvantage'
                            : undefined;
                      const blessBonus = toggles.has('bless')
                        ? Math.floor(Math.random() * 4) + 1
                        : 0;
                      const baseLabel =
                        sheet.spellcasting.classes.length > 1
                          ? `Spell Attack (${cls.className})`
                          : 'Spell Attack';
                      useRollStore.getState().rollCheckAction({
                        label: blessBonus > 0 ? `${baseLabel} (+${blessBonus} Bless)` : baseLabel,
                        bonus: cls.spellAttackBonus + blessBonus,
                        advantageMode: spellAtkAdv,
                        characterId: character.id,
                      });
                    }}
                    className="fantasy-btn-primary flex min-h-[46px] items-center gap-2 rounded-[2px] px-3.5 py-1.5 text-left transition-all touch-manipulation active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={`Roll Spell Attack ${formatSigned(cls.spellAttackBonus)}`}
                  >
                    <div>
                      <div className="text-[10px] font-semibold uppercase tracking-wider opacity-90">
                        Spell Attack
                      </div>
                      <div className="font-mono text-base font-bold leading-tight">
                        {formatSigned(cls.spellAttackBonus)}
                      </div>
                    </div>
                    <Dices className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Interactive Spell Slot Tracker (header outside frame, single frame with horizontal dividers & glowing orbs) */}
      {hasAnySlots ? (
        <section aria-label="Spell Slots" className="space-y-2">
          <h3 className="font-fantasy px-0.5 text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
            Spell Slots
          </h3>
          <div className="fantasy-card divide-y divide-[var(--fantasy-border-outer)]/55 rounded-[3px] px-3.5 py-1">
            {sheet.spellcasting.slots
              .filter((slot) => slot.max > 0)
              .map((slot) => (
                <div
                  key={slot.level}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="font-fantasy min-w-[4.75rem] text-xs font-bold uppercase tracking-wider text-[var(--fantasy-gold)]">
                      {formatOrdinalLevel(slot.level)}
                    </span>
                    <span className="font-mono text-xs text-[var(--fantasy-muted)] tabular-nums">
                      {slot.remaining} / {slot.max}
                    </span>
                  </div>
                  <div
                    className="flex flex-wrap items-center gap-0.5"
                    role="group"
                    aria-label={`${formatOrdinalLevel(slot.level)} spell slots`}
                  >
                    {Array.from({ length: slot.max }, (_, idx) => {
                      const isUsed = idx >= slot.remaining;
                      return (
                        <button
                          key={idx}
                          type="button"
                          aria-pressed={!isUsed}
                          aria-label={`${formatOrdinalLevel(slot.level)}, slot ${idx + 1}: ${isUsed ? 'expended' : 'available'}`}
                          onClick={() =>
                            void api.toggleSpellSlot(
                              String(slot.level),
                              idx,
                              slot.max,
                            )
                          }
                          className="flex h-11 w-9 items-center justify-center rounded-[2px] transition-transform active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)] touch-manipulation"
                        >
                          <span
                            aria-hidden="true"
                            className={cn(
                              'fantasy-orb h-[22px] w-[22px]',
                              isUsed ? 'fantasy-orb-empty' : 'fantasy-orb-filled',
                            )}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

            {sheet.spellcasting.pactSlots ? (
              <div className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="flex items-center gap-2.5">
                  <Badge variant="edition2024">
                    Pact ({formatOrdinalLevel(sheet.spellcasting.pactSlots.slotLevel)})
                  </Badge>
                  <span className="font-mono text-xs text-[var(--fantasy-gold)] tabular-nums">
                    {sheet.spellcasting.pactSlots.remaining} /{' '}
                    {sheet.spellcasting.pactSlots.count}
                  </span>
                </div>
                <div
                  className="flex flex-wrap items-center gap-0.5"
                  role="group"
                  aria-label="Pact Magic slots"
                >
                  {Array.from(
                    { length: sheet.spellcasting.pactSlots.count },
                    (_, idx) => {
                      const pact = sheet.spellcasting.pactSlots;
                      if (!pact) return null;
                      const isUsed = idx >= pact.remaining;
                      return (
                        <button
                          key={idx}
                          type="button"
                          aria-pressed={!isUsed}
                          aria-label={`Pact Magic, slot ${idx + 1}: ${isUsed ? 'expended' : 'available'}`}
                          onClick={() =>
                            void api.toggleSpellSlot('pact', idx, pact.count)
                          }
                          className="flex h-11 w-9 items-center justify-center rounded-[2px] transition-transform active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)] touch-manipulation"
                        >
                          <span
                            aria-hidden="true"
                            className={cn(
                              'fantasy-orb h-[22px] w-[22px]',
                              isUsed ? 'fantasy-orb-empty' : 'fantasy-orb-filled',
                            )}
                          />
                        </button>
                      );
                    },
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* Active Concentration Banner */}
      {character.state.turnState?.concentratingSpell ? (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-[3px] border border-amber-400/60 bg-amber-950/35 px-3 py-2 text-xs text-amber-100"
        >
          <span className="truncate">
            <strong className="font-semibold text-amber-300">Concentrating:</strong>{' '}
            {character.state.turnState.concentratingSpell}
          </span>
          <button
            type="button"
            onClick={() => void api.updateTurnState?.({ concentratingSpell: null })}
            className="fantasy-btn-iron inline-flex min-h-[32px] shrink-0 items-center px-2.5 text-[11px] font-bold touch-manipulation"
          >
            Drop
          </button>
        </div>
      ) : null}

      {castFeedback ? (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed inset-x-3 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-xl lg:inset-x-auto lg:bottom-5 lg:right-6 lg:mx-0 lg:w-96"
        >
          <div
            className={cn(
              'pointer-events-auto flex items-center justify-between gap-2 rounded-[3px] border-2 px-3.5 py-2.5 text-xs font-semibold shadow-2xl',
              castFeedback.isError
                ? 'border-red-500/70 bg-[#2b0f10] text-red-100'
                : 'border-emerald-500/70 bg-[#0f2419] text-emerald-100',
            )}
          >
            <span className="min-w-0 flex-1 leading-snug">{castFeedback.message}</span>
            {castFeedback.rollAction ? (
              <button
                type="button"
                onClick={() => {
                  const action = castFeedback.rollAction;
                  if (!action) return;
                  useRollStore.getState().rollFormulaAction({
                    label: action.label,
                    formula: action.formula,
                    characterId: character.id,
                  });
                  setCastFeedback(null);
                }}
                className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-[2px] border border-emerald-400/50 bg-emerald-900/60 px-2 font-mono text-[11px] font-bold text-emerald-100 hover:bg-emerald-800/70 touch-manipulation"
              >
                <Dices className="h-3.5 w-3.5 shrink-0" />
                <span>{castFeedback.rollAction.displayText}</span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setCastFeedback(null)}
              aria-label="Dismiss cast notification"
              className="flex min-h-[32px] min-w-[32px] shrink-0 items-center justify-center rounded-[2px] border border-white/15 bg-black/30 text-current hover:bg-black/50 touch-manipulation"
            >
              ×
            </button>
          </div>
        </div>
      ) : null}

      {/* Unified Spellbook Frame: 3 Mode Tabs + Flat Divided Quota Columns + Item Spells */}
      <section aria-label="Spellbook" className="space-y-2">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-[var(--fantasy-gold)]" />
            <h3 className="font-fantasy text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
              Spellbook
            </h3>
            {spellQuota && spellQuota.perClass.length === 1 && spellQuota.perClass[0] ? (
              <span className="font-fantasy text-[11px] font-medium tracking-wider text-[var(--fantasy-muted)]">
                · {spellQuota.perClass[0].className} {spellQuota.perClass[0].level}
                {spellQuota.perClass[0].maxSpellLevel > 0
                  ? ` (Max Lv. ${spellQuota.perClass[0].maxSpellLevel})`
                  : ''}
              </span>
            ) : null}
          </div>
          {spellQuota &&
          (mode === 'class' ||
            mode === 'known' ||
            (spellQuota.maxCantrips !== null &&
              spellQuota.currentCantrips > spellQuota.maxCantrips) ||
            (spellQuota.maxPreparedLeveled !== null &&
              spellQuota.currentPreparedLeveled > spellQuota.maxPreparedLeveled) ||
            (spellQuota.maxKnownLeveled !== null &&
              spellQuota.currentKnownLeveled > spellQuota.maxKnownLeveled)) ? (
            <button
              type="button"
              aria-pressed={allowQuotaOverride}
              onClick={() => setAllowQuotaOverride((v) => !v)}
              className={cn(
                'font-fantasy min-h-[30px] rounded-[2px] border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider transition-colors touch-manipulation',
                allowQuotaOverride
                  ? 'border-amber-400/70 bg-amber-950/50 text-amber-200'
                  : 'border-[var(--fantasy-border-outer)] text-[var(--fantasy-muted)] hover:text-foreground',
              )}
            >
              {allowQuotaOverride ? 'Campaign Override: On' : 'Standard Limits'}
            </button>
          ) : null}
        </div>

        <div className="fantasy-card divide-y divide-[var(--fantasy-border-outer)]/60 rounded-[3px]">
          {/* Mode Segmented Bar (clean labels without redundant counts) */}
          <div
            role="group"
            aria-label="Spell list view"
            className="grid grid-cols-3 gap-1 p-1.5"
          >
            <button
              type="button"
              aria-pressed={mode === 'prepared'}
              onClick={() => setMode('prepared')}
              className={cn(
                'font-fantasy flex min-h-[42px] items-center justify-center rounded-[2px] border px-2 py-1.5 text-xs font-semibold uppercase tracking-wider transition-all touch-manipulation',
                mode === 'prepared'
                  ? 'border-[var(--fantasy-accent)] bg-[var(--fantasy-btn-mid)] text-[var(--fantasy-btn-text)] shadow-[inset_0_1px_0_rgba(255,244,214,0.18)]'
                  : 'border-transparent text-[var(--fantasy-muted)] hover:bg-black/25 hover:text-foreground',
              )}
            >
              <span>Prepared</span>
            </button>

            <button
              type="button"
              aria-pressed={mode === 'known'}
              onClick={() => setMode('known')}
              className={cn(
                'font-fantasy flex min-h-[42px] items-center justify-center rounded-[2px] border px-2 py-1.5 text-xs font-semibold uppercase tracking-wider transition-all touch-manipulation',
                mode === 'known'
                  ? 'border-[var(--fantasy-accent)] bg-[var(--fantasy-btn-mid)] text-[var(--fantasy-btn-text)] shadow-[inset_0_1px_0_rgba(255,244,214,0.18)]'
                  : 'border-transparent text-[var(--fantasy-muted)] hover:bg-black/25 hover:text-foreground',
              )}
            >
              <span>{knownTabLabel}</span>
            </button>

            <button
              type="button"
              aria-pressed={mode === 'class'}
              onClick={() => setMode('class')}
              className={cn(
                'font-fantasy flex min-h-[42px] items-center justify-center rounded-[2px] border px-2 py-1.5 text-xs font-semibold uppercase tracking-wider transition-all touch-manipulation',
                mode === 'class'
                  ? 'border-[var(--fantasy-accent)] bg-[var(--fantasy-btn-mid)] text-[var(--fantasy-btn-text)] shadow-[inset_0_1px_0_rgba(255,244,214,0.18)]'
                  : 'border-transparent text-[var(--fantasy-muted)] hover:bg-black/25 hover:text-foreground',
              )}
            >
              <span>Class List</span>
            </button>
          </div>

          {/* Per-Class Quota Columns (flat typography separated by vertical hairline dividers — no nested boxes) */}
          {spellQuota && spellQuota.perClass.length > 0 ? (
            <div className="divide-y divide-[var(--fantasy-border-outer)]/45">
              {spellQuota.perClass.map((clsQ) => {
                const isSingleClass = spellQuota.perClass.length === 1;
                const isClsWizard = clsQ.model === 'spellbook';
                const cantripMax = isSingleClass
                  ? (spellQuota.maxCantrips ?? clsQ.maxCantrips)
                  : clsQ.maxCantrips;
                const prepMax = isSingleClass
                  ? (spellQuota.maxPreparedLeveled ?? clsQ.maxPreparedOrKnown)
                  : clsQ.maxPreparedOrKnown;
                const knownMax = isSingleClass
                  ? spellQuota.maxKnownLeveled
                  : clsQ.model === 'known'
                    ? clsQ.maxPreparedOrKnown
                    : null;

                const statCols: Array<{ label: string; value: string; over?: boolean }> = [];
                if (cantripMax > 0) {
                  statCols.push({
                    label: 'Cantrips',
                    value: isSingleClass
                      ? `${spellQuota.currentCantrips} / ${cantripMax}`
                      : String(cantripMax),
                    over: isSingleClass && spellQuota.currentCantrips > cantripMax,
                  });
                }
                if (prepMax !== null) {
                  statCols.push({
                    label: clsQ.model === 'known' ? 'Known' : 'Prepared',
                    value: isSingleClass
                      ? `${spellQuota.currentPreparedLeveled} / ${prepMax}`
                      : String(prepMax),
                    over: isSingleClass && spellQuota.currentPreparedLeveled > prepMax,
                  });
                }
                if (isClsWizard) {
                  statCols.push({
                    label: 'Known',
                    value: isSingleClass
                      ? String(spellQuota.currentKnownLeveled)
                      : `${clsQ.spellbookExpectedSize ?? 6}+`,
                  });
                } else if (knownMax !== null && clsQ.model !== 'known') {
                  statCols.push({
                    label: 'Known',
                    value: isSingleClass
                      ? `${spellQuota.currentKnownLeveled} / ${knownMax}`
                      : String(knownMax),
                    over: isSingleClass && spellQuota.currentKnownLeveled > knownMax,
                  });
                }

                if (statCols.length === 0) return null;

                return (
                  <div key={clsQ.classId} className="px-2 py-2.5">
                    {!isSingleClass ? (
                      <div className="font-fantasy mb-2 px-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--fantasy-muted)]">
                        {clsQ.className} {clsQ.level}
                        {clsQ.maxSpellLevel > 0 ? ` · Max Lv. ${clsQ.maxSpellLevel}` : ''}
                      </div>
                    ) : null}
                    <div
                      className={cn(
                        'grid divide-x divide-[var(--fantasy-border-outer)]/55',
                        statCols.length === 1
                          ? 'grid-cols-1'
                          : statCols.length === 2
                            ? 'grid-cols-2'
                            : 'grid-cols-3',
                      )}
                    >
                      {statCols.map((col) => (
                        <div key={col.label} className="flex flex-col items-center gap-0.5 px-2 py-0.5 text-center">
                          <span className="font-fantasy text-[11px] font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]/85">
                            {col.label}
                          </span>
                          <span
                            className={cn(
                              'text-base font-semibold tabular-nums leading-tight',
                              col.over ? 'text-red-400' : 'text-foreground',
                            )}
                          >
                            {col.value}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}

          {spellQuota && spellQuota.itemGrantedSpells.length > 0 ? (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-3.5 py-2 text-xs">
              <span className="font-fantasy text-[10px] font-semibold uppercase tracking-widest text-[var(--fantasy-muted)]">
                Item Spells
              </span>
              {spellQuota.itemGrantedSpells.map((gs, idx) => (
                <button
                  key={`${gs.itemId}-${gs.spellName}-${idx}`}
                  type="button"
                  onClick={() =>
                    void openEntityByReference(
                      {
                        kind: 'spell',
                        name: gs.spellName,
                        displayText: gs.spellName,
                      },
                      character.edition,
                    )
                  }
                  className="text-xs font-medium text-[var(--fantasy-gold)] underline decoration-[var(--fantasy-border-outer)] decoration-dotted underline-offset-4 transition-colors hover:decoration-[var(--fantasy-accent)] touch-manipulation"
                >
                  {gs.spellName}{' '}
                  <span className="text-[var(--fantasy-muted)]">
                    ({gs.itemName}
                    {gs.chargeCost ? ` · ${gs.chargeCost} chg` : gs.usesPerDay ? ` · ${gs.usesPerDay}/day` : gs.castMode === 'atWill' ? ' · At Will' : ''})
                  </span>
                </button>
              ))}
            </div>
          ) : null}

          {spellQuota && spellQuota.unresolvedBonusRefs.length > 0 ? (
            <div className="bg-amber-950/30 px-3 py-2 text-[11px] text-amber-200">
              Edition/Reference Warning: {spellQuota.unresolvedBonusRefs.map((u) => u.error ?? u.rawRef).join('; ')}
            </div>
          ) : null}
        </div>

        {/* Missing Compendium Spells Banner (preserves original links until pack is loaded) */}
        {missingKnownSpellIds.length > 0 ? (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-[3px] border border-amber-500/45 bg-amber-950/35 px-3 py-2 text-xs text-amber-100"
          >
            <div className="min-w-0 flex-1 leading-snug">
              <strong className="font-semibold text-amber-200">
                {missingKnownSpellIds.length} spell{missingKnownSpellIds.length === 1 ? '' : 's'} not in active library.
              </strong>{' '}
              Original links are preserved — install a custom compendium pack to restore full cards without re-importing.
            </div>
            <button
              type="button"
              onClick={() => setCompendiumSourceOpen(true)}
              className="fantasy-btn-iron inline-flex min-h-[36px] shrink-0 items-center px-2.5 text-[11px] font-bold touch-manipulation"
            >
              Compendium Sources
            </button>
          </div>
        ) : null}

        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--fantasy-muted)]"
            />
            <Input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search spells..."
              aria-label="Search character spells"
              className="min-h-[44px] rounded-[2px] pl-9 pr-11 text-base"
            />
            {searchQuery.length > 0 ? (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear spell search"
                className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-[2px] text-[var(--fantasy-muted)] hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            ) : null}
          </div>
          {api.addCustomSpell ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => setIsCustomSpellOpen(true)}
              className="fantasy-btn-iron min-h-[44px] shrink-0 gap-1.5 rounded-[2px] px-3 text-xs font-bold"
            >
              <Plus className="h-4 w-4 text-[var(--fantasy-gold)]" />
              <span className="hidden sm:inline">Custom Spell</span>
              <span className="sm:hidden">Custom</span>
            </Button>
          ) : null}
        </div>

        <div
          role="group"
          aria-label="Filter spells by level"
          className="no-scrollbar -mx-3 flex gap-1.5 overflow-x-auto px-3 pb-0.5"
        >
          {LEVEL_FILTER_OPTIONS.map((opt) => {
            const active = levelFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => setLevelFilter(opt.id)}
                className="fantasy-chip min-h-[44px] shrink-0 px-3.5 py-1.5 text-xs touch-manipulation"
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Grouped Spell Cards */}
      {editionSpells === undefined && mode === 'class' && groupedByLevel.length === 0 ? (
        <Card className="flex items-center justify-center gap-2 rounded-[3px] p-6 text-sm text-[var(--fantasy-muted)]">
          <Loader2 className="h-4 w-4 animate-spin text-[var(--fantasy-gold)]" />
          <span>Loading class spell list...</span>
        </Card>
      ) : groupedByLevel.length === 0 ? (
        <Card className="rounded-[3px] p-6 text-center text-sm text-[var(--fantasy-muted)]">
          {mode === 'prepared'
            ? `No prepared spells match your filter. Switch to "${knownTabLabel}" or "Class List" to prepare spells.`
            : mode === 'known'
              ? `No ${knownTabLabel.toLowerCase()} spells match your filter. Switch to "Class List" to learn spells.`
              : 'No class spells found matching your filter.'}
        </Card>
      ) : (
        <div className="space-y-4">
          {groupedByLevel.map(([lvl, spells]) => (
            <section key={lvl} className="space-y-2">
              <h3 className="font-fantasy px-0.5 text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
                {lvl < 0 ? 'Not in Active Library' : formatOrdinalLevel(lvl)} ({spells.length})
              </h3>

              <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
                {spells.map((spell) => {
                  const isPrepared =
                    preparedIdSet.has(spell.id) ||
                    spell.isBonusPrepared ||
                    spell.isCustom;
                  const isKnown = knownIdSet.has(spell.id) || isPrepared;
                  const isLockedBonus =
                    spell.isBonusPrepared && !preparedIdSet.has(spell.id);
                  const isCantrip = spell.level === 0;
                  const existingVariant = !spell.isCustom
                    ? knownCanonicalVariantMap.get(canonicalSpellKey(spell.name))
                    : undefined;
                  const isAlternateVariant =
                    !isKnown &&
                    existingVariant !== undefined &&
                    existingVariant.id !== spell.id;

                  const maxCastableSpellLevel =
                    spellQuota && spellQuota.perClass.length > 0
                      ? Math.max(...spellQuota.perClass.map((q) => q.maxSpellLevel))
                      : 9;
                  const isLevelTooHigh =
                    !allowQuotaOverride &&
                    !spell.isCustom &&
                    !spell.isBonusPrepared &&
                    spell.level > 0 &&
                    spellQuota !== null &&
                    spellQuota.perClass.length > 0 &&
                    spell.level > maxCastableSpellLevel;

                  const isQuotaBlocked =
                    !allowQuotaOverride &&
                    spellQuota !== null &&
                    (isLevelTooHigh ||
                      (isCantrip
                        ? spellQuota.maxCantrips !== null &&
                          spellQuota.currentCantrips >= spellQuota.maxCantrips
                        : spellQuota.maxKnownLeveled !== null &&
                          spellQuota.currentKnownLeveled >= spellQuota.maxKnownLeveled));

                  const isPrepareQuotaBlocked =
                    !allowQuotaOverride &&
                    !isPrepared &&
                    !isCantrip &&
                    !spell.isBonusPrepared &&
                    spellQuota !== null &&
                    (isLevelTooHigh ||
                      (spellQuota.maxPreparedLeveled !== null &&
                        spellQuota.currentPreparedLeveled >=
                          spellQuota.maxPreparedLeveled));

                  const hasHigherSlotAvailable =
                    spell.level >= 1 &&
                    getAvailableCastSlots(spell.level + 1).length > 0;
                  const defaultCardLevel =
                    spell.level > 0 &&
                    sheet.spellcasting.slots.every((s) => s.max === 0) &&
                    sheet.spellcasting.pactSlots
                      ? Math.max(spell.level, sheet.spellcasting.pactSlots.slotLevel)
                      : spell.level;
                  const baseDamage = getSpellDamageForLevel(spell, defaultCardLevel);

                  return (
                    <div
                      key={`${spell.isCustom ? 'custom' : 'comp'}-${spell.id}`}
                      className="fantasy-card fantasy-card-compact flex flex-col gap-2 rounded-[3px] p-2.5"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (spell.isMissingFromCompendium) {
                            setCompendiumSourceOpen(true);
                          } else if (spell.isCustom && spell.customSpell) {
                            setCustomPreviewSpell(spell.customSpell);
                          } else {
                            openEntityPreview('spell', spell.id);
                          }
                        }}
                        className="flex min-h-[40px] w-full flex-col justify-center rounded-[2px] px-1 py-0.5 text-left transition-colors hover:bg-black/25 touch-manipulation"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-semibold leading-snug text-foreground">
                            {spell.name}
                          </span>
                          <Badge
                            variant={spell.isMissingFromCompendium ? 'edition2014' : 'outline'}
                            className="rounded-[2px] px-1.5 py-0 text-[10px]"
                          >
                            {spell.isMissingFromCompendium
                              ? `Missing (${spell.source})`
                              : spell.source}
                          </Badge>
                          {spell.concentration ? (
                            <Badge variant="destructive" className="rounded-[2px] px-1.5 py-0 text-[10px]">
                              Conc.
                            </Badge>
                          ) : null}
                          {spell.ritual ? (
                            <Badge variant="emerald" className="rounded-[2px] px-1.5 py-0 text-[10px]">
                              Ritual
                            </Badge>
                          ) : null}
                          {spell.isCustom ? (
                            <Badge variant="spell" className="rounded-[2px] px-1.5 py-0 text-[10px]">
                              Custom
                            </Badge>
                          ) : null}
                        </div>
                        <div className="mt-0.5 text-xs text-[var(--fantasy-muted)]">
                          {spell.isMissingFromCompendium ? (
                            'Reference preserved • Install pack in Compendium Sources'
                          ) : (
                            <>
                              {SPELL_SCHOOL_LABELS[spell.school]} • {spell.castingTime} •{' '}
                              {spell.range}
                              {baseDamage && (mode === 'class' || (mode === 'known' && !isPrepared && !isCantrip)) ? (
                                <span className="font-mono font-semibold text-[var(--fantasy-gold)]">
                                  {' '}• {baseDamage.displayText}
                                </span>
                              ) : null}
                            </>
                          )}
                        </div>
                      </button>

                      {/* Bottom Action Row — full width so buttons never squeeze or clip spell names on phones */}
                      <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-[var(--fantasy-border-outer)]/40 pt-2">
                      {spell.isMissingFromCompendium ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setCompendiumSourceOpen(true)}
                            aria-label={`Open Compendium Sources for ${spell.name}`}
                            className="fantasy-btn-iron inline-flex min-h-[40px] items-center justify-center rounded-[2px] px-3 text-xs font-semibold transition-all touch-manipulation active:scale-[0.97]"
                          >
                            Sources
                          </button>
                        </div>
                      ) : mode === 'prepared' ? (
                        <div className="flex w-full flex-wrap items-center justify-end gap-1.5">
                          {!spell.isCustom && !isLockedBonus ? (
                            <button
                              type="button"
                              onClick={() => void api.togglePreparedSpell(spell.id)}
                              aria-label={`Unprepare ${spell.name}`}
                              className="fantasy-btn-iron mr-auto inline-flex min-h-[40px] items-center justify-center rounded-[2px] px-2.5 text-[11px] font-semibold transition-all touch-manipulation active:scale-[0.97]"
                            >
                              Unprepare
                            </button>
                          ) : null}
                          {baseDamage ? (
                            <button
                              type="button"
                              onClick={() =>
                                handleRollSpellDamage(spell, defaultCardLevel, baseDamage)
                              }
                              aria-label={`Roll ${spell.name} damage (${baseDamage.displayText})`}
                              title={`Roll ${baseDamage.rollFormula} (${baseDamage.displayText})`}
                              className="fantasy-btn-iron inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-[2px] px-2.5 font-mono text-xs font-semibold text-foreground transition-all hover:text-[var(--fantasy-gold)] touch-manipulation active:scale-[0.97]"
                            >
                              <Dices className="h-3.5 w-3.5 shrink-0 text-[var(--fantasy-gold)]" />
                              <span>{baseDamage.displayText}</span>
                            </button>
                          ) : null}
                          {spell.ritual && ritualCaps.canCastPreparedRitual ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              onClick={() => void handleCastSpell(spell, true)}
                              className="fantasy-btn-emerald min-h-[40px] shrink-0 gap-1 rounded-[2px] px-2.5 text-xs font-semibold"
                            >
                              <BookOpen className="h-3.5 w-3.5" />
                              <span>Ritual</span>
                            </Button>
                          ) : null}
                          {hasHigherSlotAvailable ? (
                            <button
                              type="button"
                              onClick={() => setUpcastPickerSpell(spell)}
                              aria-label={`Upcast ${spell.name} at higher slot level`}
                              title="Cast at higher slot level"
                              className="fantasy-btn-iron inline-flex min-h-[40px] w-9 shrink-0 items-center justify-center rounded-[2px] text-[var(--fantasy-gold)] transition-all touch-manipulation active:scale-[0.97]"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                          ) : null}
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => void handleCastSpell(spell)}
                            className="fantasy-btn-primary min-h-[40px] shrink-0 gap-1 rounded-[2px] px-3"
                          >
                            <Wand2 className="h-3.5 w-3.5" />
                            <span>Cast</span>
                          </Button>
                        </div>
                      ) : mode === 'known' ? (
                        <div className="flex w-full flex-wrap items-center justify-end gap-1.5">
                          {isPrepared || isCantrip ? (
                            <>
                              <Badge
                                variant="default"
                                className="mr-auto rounded-[2px] border-[var(--fantasy-accent)] bg-[var(--fantasy-accent)]/25 px-2 py-1 text-[11px] font-bold text-[var(--fantasy-gold)]"
                              >
                                {isCantrip ? 'Cantrip' : 'Prepared'}
                              </Badge>
                              {baseDamage ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleRollSpellDamage(spell, defaultCardLevel, baseDamage)
                                  }
                                  aria-label={`Roll ${spell.name} damage (${baseDamage.displayText})`}
                                  title={`Roll ${baseDamage.rollFormula} (${baseDamage.displayText})`}
                                  className="fantasy-btn-iron inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-[2px] px-2.5 font-mono text-xs font-semibold text-foreground transition-all hover:text-[var(--fantasy-gold)] touch-manipulation active:scale-[0.97]"
                                >
                                  <Dices className="h-3.5 w-3.5 shrink-0 text-[var(--fantasy-gold)]" />
                                  <span>{baseDamage.displayText}</span>
                                </button>
                              ) : null}
                              {spell.ritual && ritualCaps.canCastPreparedRitual ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => void handleCastSpell(spell, true)}
                                  className="fantasy-btn-emerald min-h-[40px] shrink-0 gap-1 rounded-[2px] px-2.5 text-xs font-semibold"
                                >
                                  <BookOpen className="h-3.5 w-3.5" />
                                  <span>Ritual</span>
                                </Button>
                              ) : null}
                              {hasHigherSlotAvailable ? (
                                <button
                                  type="button"
                                  onClick={() => setUpcastPickerSpell(spell)}
                                  aria-label={`Upcast ${spell.name} at higher slot level`}
                                  title="Cast at higher slot level"
                                  className="fantasy-btn-iron inline-flex min-h-[40px] w-9 shrink-0 items-center justify-center rounded-[2px] text-[var(--fantasy-gold)] transition-all touch-manipulation active:scale-[0.97]"
                                >
                                  <ArrowUp className="h-3.5 w-3.5" />
                                </button>
                              ) : null}
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => void handleCastSpell(spell)}
                                className="fantasy-btn-primary min-h-[40px] shrink-0 gap-1 rounded-[2px] px-3"
                              >
                                <Wand2 className="h-3.5 w-3.5" />
                                <span>Cast</span>
                              </Button>
                            </>
                          ) : (
                            <>
                              <Badge
                                variant="outline"
                                className="mr-auto rounded-[2px] border-[var(--fantasy-gold)]/45 bg-[var(--fantasy-gold)]/10 px-2 py-1 text-[11px] font-semibold text-[var(--fantasy-gold)]"
                              >
                                {inBookLabel}
                              </Badge>
                              {spell.ritual && ritualCaps.canCastUnpreparedRitual ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => void handleCastSpell(spell, true)}
                                  className="fantasy-btn-emerald min-h-[40px] shrink-0 gap-1 rounded-[2px] px-2.5 text-xs font-semibold"
                                >
                                  <BookOpen className="h-3.5 w-3.5" />
                                  <span>Ritual</span>
                                </Button>
                              ) : null}
                              <Button
                                type="button"
                                size="sm"
                                disabled={isPrepareQuotaBlocked}
                                onClick={() => void api.togglePreparedSpell(spell.id)}
                                className="fantasy-btn-primary min-h-[40px] shrink-0 rounded-[2px] px-2.5 text-xs font-semibold disabled:opacity-45"
                              >
                                {isPrepareQuotaBlocked ? 'Prep Full' : 'Prepare'}
                              </Button>
                            </>
                          )}
                          {!spell.isCustom && !isLockedBonus ? (
                            <button
                              type="button"
                              onClick={() => void api.toggleKnownSpell?.(spell.id)}
                              aria-label={`Remove ${spell.name} (${spell.source}) from ${knownTabLabel}`}
                              title={`Remove from ${knownTabLabel}`}
                              className="inline-flex min-h-[40px] w-9 shrink-0 items-center justify-center rounded-[2px] border border-[var(--fantasy-border-outer)] bg-black/30 text-[var(--fantasy-muted)] transition-colors hover:border-red-500/50 hover:text-red-300 touch-manipulation"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          ) : null}
                        </div>
                      ) : (
                        /* Class List: NEVER show Cast on unlearned spells */
                        <div className="flex w-full flex-wrap items-center justify-end gap-1.5">
                          {isPrepared ? (
                            !spell.isCustom && !isLockedBonus ? (
                              <button
                                type="button"
                                onClick={() => void api.togglePreparedSpell(spell.id)}
                                aria-pressed={true}
                                aria-label={`Prepared — Unprepare ${spell.name}`}
                                className="fantasy-btn-primary inline-flex min-h-[40px] items-center gap-1 rounded-[2px] px-3 text-xs font-bold transition-all touch-manipulation active:scale-[0.97]"
                              >
                                <Check className="h-3.5 w-3.5" />
                                <span>Prepared</span>
                              </button>
                            ) : (
                              <Badge
                                variant="default"
                                className="font-fantasy inline-flex min-h-[40px] items-center gap-1 rounded-[2px] px-3 text-xs font-bold uppercase tracking-[0.06em]"
                              >
                                <Check className="h-3.5 w-3.5" />
                                <span>Prepared</span>
                              </Badge>
                            )
                          ) : isKnown ? (
                            <>
                              <button
                                type="button"
                                onClick={() => void api.toggleKnownSpell?.(spell.id)}
                                aria-label={`${inBookLabel} — Remove ${spell.name} (${spell.source}) from ${knownTabLabel}`}
                                title={`Remove from ${knownTabLabel}`}
                                className="fantasy-btn-iron mr-auto inline-flex min-h-[40px] items-center px-2.5 text-xs text-[var(--fantasy-gold)] transition-colors touch-manipulation"
                              >
                                {inBookLabel}
                              </button>
                              <Button
                                type="button"
                                size="sm"
                                disabled={isPrepareQuotaBlocked}
                                onClick={() => void api.togglePreparedSpell(spell.id)}
                                className="fantasy-btn-primary min-h-[40px] shrink-0 rounded-[2px] px-2.5 text-xs font-semibold disabled:opacity-45"
                              >
                                {isPrepareQuotaBlocked ? 'Prep Full' : 'Prepare'}
                              </Button>
                            </>
                          ) : isAlternateVariant && existingVariant ? (
                            <button
                              type="button"
                              onClick={() =>
                                void api.replaceKnownSpellVariant?.(
                                  existingVariant.id,
                                  spell.id,
                                )
                              }
                              aria-label={`Use ${spell.source} — Replace ${spell.name} (${existingVariant.source})`}
                              className="fantasy-btn-iron inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-[2px] px-2.5 text-[11px] font-semibold text-[var(--fantasy-gold)] transition-all touch-manipulation active:scale-[0.97]"
                            >
                              <span>Use {spell.source}</span>
                            </button>
                          ) : isQuotaBlocked ? (
                            <button
                              type="button"
                              disabled
                              aria-label={`${isLevelTooHigh ? `Requires ${formatOrdinalLevel(spell.level)} spells` : `Limit Full`} — Cannot learn ${spell.name} (${spell.source})`}
                              className="fantasy-btn-iron inline-flex min-h-[40px] shrink-0 items-center px-2.5 text-[11px] opacity-45"
                            >
                              {isLevelTooHigh ? `Lv.${spell.level} Locked` : 'Limit Full'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void api.toggleKnownSpell?.(spell.id)}
                              aria-label={`Learn ${spell.name} (${spell.source})`}
                              className="fantasy-btn-iron inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-[2px] px-3 text-xs font-semibold transition-all touch-manipulation active:scale-[0.97]"
                            >
                              <Plus className="h-3.5 w-3.5 text-[var(--fantasy-gold)]" />
                              <span>Learn</span>
                            </button>
                          )}
                        </div>
                      )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Cast / Upcast Slot Level Picker Drawer */}
      <Drawer
        open={upcastPickerSpell !== null}
        onOpenChange={(open) => {
          if (!open) setUpcastPickerSpell(null);
        }}
      >
        <DrawerContent className="md:max-w-lg">
          <DrawerHeader>
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <DrawerTitle>
                  Cast {upcastPickerSpell?.name ?? 'Spell'}
                </DrawerTitle>
                <DrawerDescription>
                  Choose which spell slot to expend (base level:{' '}
                  {upcastPickerSpell ? formatOrdinalLevel(upcastPickerSpell.level) : ''}).
                </DrawerDescription>
              </div>
              <DrawerClose asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Close slot level picker"
                  className="shrink-0 text-[var(--fantasy-muted)] hover:text-foreground"
                >
                  <X className="h-5 w-5" />
                </Button>
              </DrawerClose>
            </div>
          </DrawerHeader>
          <DrawerBody>
            {upcastPickerSpell ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {getAvailableCastSlots(upcastPickerSpell.level).map((slotOpt) => {
                  const slotDamage = getSpellDamageForLevel(
                    upcastPickerSpell,
                    slotOpt.slotLevel,
                  );
                  return (
                    <Button
                      key={slotOpt.key}
                      type="button"
                      onClick={() =>
                        void handleCastSpell(upcastPickerSpell, false, slotOpt.key)
                      }
                      className="fantasy-btn-primary min-h-[46px] justify-between gap-2 rounded-[2px] px-3.5 text-xs font-semibold"
                    >
                      <span className="truncate">{slotOpt.label}</span>
                      {slotDamage ? (
                        <span
                          className={cn(
                            'inline-flex shrink-0 items-center gap-1 font-mono text-xs font-bold',
                            slotDamage.isScaledUp
                              ? 'text-[var(--fantasy-gold)]'
                              : 'text-white/90',
                          )}
                        >
                          <Dices className="h-3.5 w-3.5 shrink-0 opacity-85" />
                          <span>{slotDamage.displayText}</span>
                        </span>
                      ) : slotOpt.slotLevel > upcastPickerSpell.level ? (
                        <Badge
                          variant="outline"
                          className="border-white/30 text-[10px] text-white"
                        >
                          Upcast
                        </Badge>
                      ) : null}
                    </Button>
                  );
                })}
              </div>
            ) : null}
          </DrawerBody>
        </DrawerContent>
      </Drawer>

      {/* Custom Spell Preview Drawer */}
      <Drawer
        open={customPreviewSpell !== null}
        onOpenChange={(open) => {
          if (!open) setCustomPreviewSpell(null);
        }}
      >
        <DrawerContent>
          <DrawerHeader>
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="spell">Custom Spell</Badge>
                  {customPreviewSpell ? (
                    <Badge variant="secondary">
                      {customPreviewSpell.level === 0
                        ? 'Cantrip'
                        : formatOrdinalLevel(customPreviewSpell.level)}
                    </Badge>
                  ) : null}
                </div>
                <DrawerTitle>
                  {customPreviewSpell?.name ?? 'Spell'}
                </DrawerTitle>
                <DrawerDescription>
                  {customPreviewSpell
                    ? `${SPELL_SCHOOL_LABELS[customPreviewSpell.school]} • ${customPreviewSpell.castingTime} • ${customPreviewSpell.range}`
                    : ''}
                </DrawerDescription>
              </div>
              <DrawerClose asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Close spell details"
                  className="shrink-0 text-[var(--fantasy-muted)] hover:text-foreground"
                >
                  <X className="h-5 w-5" />
                </Button>
              </DrawerClose>
            </div>
          </DrawerHeader>
          <DrawerBody className="space-y-4">
            {customPreviewSpell ? (
              <>
                <EntryRenderer
                  entries={customPreviewSpell.entries}
                  onOpenReference={(ref) => {
                    void openEntityByReference(ref, character.edition);
                  }}
                  rollContextLabel={customPreviewSpell.name}
                />
                {api.removeCustomSpell ? (
                  <Button
                    type="button"
                    variant="destructive"
                    onClick={async () => {
                      const idToRemove = customPreviewSpell.id;
                      setCustomPreviewSpell(null);
                      await api.removeCustomSpell?.(idToRemove);
                    }}
                    className="fantasy-btn-danger min-h-[42px] w-full gap-1.5 text-xs font-bold"
                  >
                    <Trash2 className="h-4 w-4" />
                    <span>Delete Custom Spell</span>
                  </Button>
                ) : null}
              </>
            ) : null}
          </DrawerBody>
        </DrawerContent>
      </Drawer>

      {/* Create Custom Spell Drawer */}
      <Drawer open={isCustomSpellOpen} onOpenChange={setIsCustomSpellOpen}>
        <DrawerContent>
          <DrawerHeader>
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <DrawerTitle>Add Custom Spell</DrawerTitle>
                <DrawerDescription>
                  Create a homebrew or custom spell for {character.name}
                </DrawerDescription>
              </div>
              <DrawerClose asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Close custom spell form"
                  className="shrink-0 text-[var(--fantasy-muted)] hover:text-foreground"
                >
                  <X className="h-5 w-5" />
                </Button>
              </DrawerClose>
            </div>
          </DrawerHeader>
          <form
            className="flex min-h-0 flex-1 flex-col"
            onSubmit={async (e) => {
              e.preventDefault();
              const trimmed = customSpellName.trim();
              if (!trimmed || !api.addCustomSpell) return;
              const lvl = Math.min(9, Math.max(0, Number.parseInt(customSpellLevel, 10) || 0));
              await api.addCustomSpell({
                name: trimmed,
                level: lvl,
                school: customSpellSchool,
                castingTime: customSpellTime.trim() || '1 action',
                range: customSpellRange.trim() || 'Self',
                duration: customSpellDuration.trim() || 'Instantaneous',
                concentration: customSpellConc,
                ritual: customSpellRitual,
                entries: customSpellDesc.trim() ? [customSpellDesc.trim()] : ['Custom spell.'],
              });
              setCustomSpellName('');
              setCustomSpellDesc('');
              setIsCustomSpellOpen(false);
              setCastFeedback({ message: `Added custom spell: ${trimmed}`, isError: false });
            }}
          >
            <DrawerBody className="space-y-3">
              <label className="block space-y-1">
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--fantasy-muted)]">
                  Spell Name
                </span>
                <Input
                  type="text"
                  required
                  value={customSpellName}
                  onChange={(e) => setCustomSpellName(e.target.value)}
                  placeholder="e.g. Arcane Bolt"
                  className="min-h-[44px]"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[var(--fantasy-muted)]">
                    Level
                  </span>
                  <select
                    value={customSpellLevel}
                    onChange={(e) => setCustomSpellLevel(e.target.value)}
                    className="h-[44px] w-full rounded-[2px] border border-[var(--fantasy-border-outer)] bg-black/40 px-2 text-sm text-foreground"
                  >
                    {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((lvl) => (
                      <option key={lvl} value={String(lvl)}>
                        {lvl === 0 ? 'Cantrip (0)' : formatOrdinalLevel(lvl)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[var(--fantasy-muted)]">
                    School
                  </span>
                  <select
                    value={customSpellSchool}
                    onChange={(e) => setCustomSpellSchool(e.target.value as SpellSchool)}
                    className="h-[44px] w-full rounded-[2px] border border-[var(--fantasy-border-outer)] bg-black/40 px-2 text-sm text-foreground"
                  >
                    {(Object.keys(SPELL_SCHOOL_LABELS) as SpellSchool[]).map((sc) => (
                      <option key={sc} value={sc}>
                        {SPELL_SCHOOL_LABELS[sc]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <label className="space-y-1">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[var(--fantasy-muted)]">
                    Time
                  </span>
                  <Input
                    type="text"
                    value={customSpellTime}
                    onChange={(e) => setCustomSpellTime(e.target.value)}
                    className="min-h-[44px]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[var(--fantasy-muted)]">
                    Range
                  </span>
                  <Input
                    type="text"
                    value={customSpellRange}
                    onChange={(e) => setCustomSpellRange(e.target.value)}
                    className="min-h-[44px]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[var(--fantasy-muted)]">
                    Duration
                  </span>
                  <Input
                    type="text"
                    value={customSpellDuration}
                    onChange={(e) => setCustomSpellDuration(e.target.value)}
                    className="min-h-[44px]"
                  />
                </label>
              </div>

              <div className="flex flex-wrap gap-4 text-xs">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={customSpellConc}
                    onChange={(e) => setCustomSpellConc(e.target.checked)}
                    className="h-4 w-4 accent-[var(--fantasy-accent)]"
                  />
                  <span>Concentration</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={customSpellRitual}
                    onChange={(e) => setCustomSpellRitual(e.target.checked)}
                    className="h-4 w-4 accent-[var(--fantasy-accent)]"
                  />
                  <span>Ritual</span>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--fantasy-muted)]">
                  Description
                </span>
                <textarea
                  rows={4}
                  value={customSpellDesc}
                  onChange={(e) => setCustomSpellDesc(e.target.value)}
                  placeholder="Effect, damage dice, saving throw, higher level scaling..."
                  className="w-full rounded-[2px] border border-[var(--fantasy-border-outer)] bg-black/35 px-2.5 py-2 text-sm text-foreground"
                />
              </label>

              <Button
                type="submit"
                disabled={customSpellName.trim().length === 0}
                className="fantasy-btn-primary min-h-[44px] w-full font-bold"
              >
                Create Custom Spell
              </Button>
            </DrawerBody>
          </form>
        </DrawerContent>
      </Drawer>
    </div>
  );
}
