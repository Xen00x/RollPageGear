import * as React from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { compendiumDb } from '@/db/compendiumDb';
import type {
  CharacterNotes,
  CharacterRecord,
  CompendiumItem,
  CustomItem,
  CustomSpell,
  InventoryEntry,
  RulesMode,
  TurnState,
} from '@/db/schemas';
import { userDb } from '@/db/userDb';
import {
  getRulesMode,
  validateCharacter,
  type CharacterValidationResult,
} from '@/engine/characterValidator';
import { resolvePendingChoices, type PendingChoice } from '@/engine/choiceResolver';
import {
  EMPTY_COMPENDIUM_CONTEXT,
  loadCompendiumContext,
  type CompendiumContext,
} from '@/engine/compendiumContext';
import { computeCharacterSheet, type ComputedCharacterSheet } from '@/engine/modifierPipeline';
import {
  applyDamageToState,
  applyHealingToState,
  applyLongRestToState,
  applyShortRestToState,
  setDeathSavesOnState,
  setTempHpOnState,
  type ApplyDamageOptions,
  type LongRestOptions,
  type LongRestResult,
  type ShortRestResult,
} from '@/features/sheet/restAndHp';
import { useAppStore } from '@/store/appStore';

export interface InventoryActionFeedback {
  ok: boolean;
  message?: string;
}

export interface ActiveCharacterApi {
  character: CharacterRecord | null;
  characters: CharacterRecord[];
  ctx: CompendiumContext;
  sheet: ComputedCharacterSheet | null;
  pendingChoices: PendingChoice[];
  validation?: CharacterValidationResult | null;
  isLoading: boolean;
  selectCharacter: (id: string) => Promise<void>;
  updateState: (
    updater: (prev: CharacterRecord['state']) => CharacterRecord['state'],
  ) => Promise<void>;
  updateChoices: (
    updater: (prev: CharacterRecord['choices']) => CharacterRecord['choices'],
  ) => Promise<void>;
  applyDamage: (amount: number, options?: Omit<ApplyDamageOptions, 'maxHp'>) => Promise<void>;
  applyHeal: (amount: number, options?: { revive?: boolean }) => Promise<void>;
  setTempHp: (amount: number) => Promise<void>;
  setWeaponAbilityOverride?: (
    attackId: string,
    ability: 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha',
  ) => Promise<void>;
  updateTurnState?: (patch: Partial<TurnState>) => Promise<void>;
  resetTurnState?: () => Promise<void>;
  setRulesMode?: (mode: RulesMode) => Promise<void>;
  updateRulesConfig?: (patch: Partial<CharacterRecord['rulesConfig']>) => Promise<void>;
  toggleSpellSlot: (
    levelKey: string,
    slotIndex: number,
    maxForLevel: number,
  ) => Promise<void>;
  expendSpellSlot: (levelKey: string, maxForLevel: number) => Promise<boolean>;
  togglePreparedSpell: (spellId: string) => Promise<void>;
  toggleKnownSpell?: (spellId: string) => Promise<void>;
  replaceKnownSpellVariant?: (oldSpellId: string, newSpellId: string) => Promise<void>;
  toggleCondition: (conditionKey: string) => Promise<void>;
  setExhaustionLevel: (level: number) => Promise<void>;
  toggleActiveToggle: (toggleId: string) => Promise<void>;
  setDeathSaves: (successes: number, failures: number) => Promise<void>;
  performShortRest: (
    spendByDie: Partial<Record<6 | 8 | 10 | 12, number>>,
  ) => Promise<ShortRestResult | null>;
  performLongRest: (options?: LongRestOptions) => Promise<LongRestResult | null>;
  toggleEquipItem: (inventoryEntryId: string) => Promise<InventoryActionFeedback | void>;
  toggleAttuneItem: (inventoryEntryId: string) => Promise<InventoryActionFeedback | void>;
  setItemQuantity: (inventoryEntryId: string, quantity: number) => Promise<void>;
  removeInventoryItem: (inventoryEntryId: string) => Promise<void>;
  reorderInventoryItem?: (
    sourceId: string,
    targetId: string | null,
    options?: { targetEquipped?: boolean; position?: 'before' | 'after' },
  ) => Promise<InventoryActionFeedback | void>;
  addCompendiumItem: (item: CompendiumItem) => Promise<void>;
  addCustomItem?: (item: Omit<CustomItem, 'id'>) => Promise<void>;
  toggleEquipCustomItem?: (customItemId: string) => Promise<void>;
  setCustomItemQuantity?: (customItemId: string, quantity: number) => Promise<void>;
  removeCustomItem?: (customItemId: string) => Promise<void>;
  reorderCustomItem?: (
    sourceId: string,
    targetId: string | null,
    options?: { targetEquipped?: boolean; position?: 'before' | 'after' },
  ) => Promise<void>;
  addCustomSpell?: (spell: Omit<CustomSpell, 'id'>) => Promise<void>;
  removeCustomSpell?: (customSpellId: string) => Promise<void>;
  updateNotes?: (patch: Partial<CharacterNotes>) => Promise<void>;
  updateCurrency: (currency: CharacterRecord['state']['currency']) => Promise<void>;
  toggleHeroicInspiration?: () => Promise<void>;
  toggleResourceUse?: (resourceId: string, pipIndex: number, max: number) => Promise<void>;
  adjustResourceRemaining?: (resourceId: string, delta: number, max: number) => Promise<void>;
  duplicateCharacter?: (id: string) => Promise<CharacterRecord | null>;
  deleteCharacter: (id: string) => Promise<void>;
}

function generateInventoryEntryId(): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return globalThis.crypto.randomUUID();
  }
  return `inv-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.floor(value)));
}

const CONCENTRATION_BREAKING_CONDITIONS = new Set([
  'incapacitated',
  'unconscious',
  'paralyzed',
  'petrified',
  'stunned',
]);

const KNOWN_ATTUNEMENT_CLASS_PATTERNS: ReadonlyArray<{
  name: string;
  regex: RegExp;
}> = [
  'barbarian',
  'bard',
  'cleric',
  'druid',
  'fighter',
  'monk',
  'paladin',
  'ranger',
  'rogue',
  'sorcerer',
  'warlock',
  'wizard',
  'artificer',
].map((name) => ({ name, regex: new RegExp(`\\b${name}\\b`, 'i') }));

function meetsItemAttunementPrereq(
  item: CompendiumItem,
  character: CharacterRecord,
  ctx: CompendiumContext,
  sheet: ComputedCharacterSheet | null,
): boolean {
  if (typeof item.attunement !== 'string' || item.attunement.trim().length === 0) {
    return true;
  }
  const req = item.attunement.trim().toLowerCase();
  const requiredClasses = KNOWN_ATTUNEMENT_CLASS_PATTERNS.filter((entry) =>
    entry.regex.test(req),
  ).map((entry) => entry.name);
  if (requiredClasses.length > 0) {
    const charClasses = new Set(
      character.choices.classes.map(
        (c) => (ctx.classes[c.classId]?.name ?? c.classId.split('_')[0] ?? '').trim().toLowerCase(),
      ),
    );
    return requiredClasses.some((cls) => charClasses.has(cls));
  }
  if (/\bspellcaster\b/i.test(req)) {
    return (sheet?.spellcasting.classes.length ?? 0) > 0;
  }
  return true;
}

function buildCompendiumContextKey(character: CharacterRecord | null): string {
  if (!character) return '';
  return JSON.stringify({
    id: character.id,
    edition: character.edition,
    rulesMode: character.rulesConfig.rulesMode ?? 'strict',
    speciesId: character.choices.speciesId,
    backgroundId: character.choices.backgroundId,
    classes: character.choices.classes.map((c) => [c.classId, c.subclassId ?? '', c.level]),
    itemIds: character.choices.inventory.map((e) => e.itemId ?? ''),
    selections: character.choices.selections,
    preparedSpellIds: character.choices.preparedSpellIds,
    knownSpellIds: character.choices.knownSpellIds ?? null,
  });
}

function applyStrictEquipConflicts(
  inventory: readonly InventoryEntry[],
  targetId: string,
  targetEquipped: boolean,
  isStrict: boolean,
  itemsById: Readonly<Record<string, CompendiumItem>>,
): { nextInventory: InventoryEntry[]; unequippedNames: string[] } {
  const targetEntry = inventory.find((e) => e.id === targetId);
  if (!targetEntry) {
    return { nextInventory: [...inventory], unequippedNames: [] };
  }
  const targetComp = targetEntry.itemId ? itemsById[targetEntry.itemId] : undefined;
  const targetIsArmor = targetComp?.type === 'armor';
  const targetIsShield =
    targetComp?.type === 'shield' || targetComp?.armor?.category === 'shield';
  const targetIsTwoHanded =
    targetComp?.type === 'weapon' &&
    Boolean(targetComp.weapon?.properties.some((p) => p.toLowerCase() === 'two-handed'));

  const unequippedNames: string[] = [];
  const nextInventory = inventory.map((entry) => {
    if (entry.id === targetId) {
      return { ...entry, equipped: targetEquipped };
    }
    if (!targetEquipped || !isStrict || !entry.equipped) return entry;
    const otherItem = entry.itemId ? itemsById[entry.itemId] : undefined;
    if (!otherItem) return entry;
    // RAW: Cannot wear multiple suits of armor, multiple shields, or Shield + Two-Handed weapon
    if (targetIsArmor && otherItem.type === 'armor') {
      unequippedNames.push(entry.name);
      return { ...entry, equipped: false };
    }
    if (
      targetIsShield &&
      (otherItem.type === 'shield' ||
        otherItem.armor?.category === 'shield' ||
        (otherItem.type === 'weapon' &&
          otherItem.weapon?.properties.some((p) => p.toLowerCase() === 'two-handed')))
    ) {
      unequippedNames.push(entry.name);
      return { ...entry, equipped: false };
    }
    if (
      targetIsTwoHanded &&
      (otherItem.type === 'shield' || otherItem.armor?.category === 'shield')
    ) {
      unequippedNames.push(entry.name);
      return { ...entry, equipped: false };
    }
    return entry;
  });

  return { nextInventory, unequippedNames };
}

/**
 * React hook managing the active character from `dnd_user_data`,
 * loading its read-only `CompendiumContext` from `dnd_compendium`,
 * and exposing deterministic sheet calculations and persisted mutations.
 */
export function useActiveCharacter(): ActiveCharacterApi {
  const activeCharacterId = useAppStore((s) => s.activeCharacterId);
  const setActiveCharacterId = useAppStore((s) => s.setActiveCharacterId);
  const manifestHash = useAppStore((s) => s.manifest?.contentHash ?? '');
  const syncStatus = useAppStore((s) => s.syncStatus);
  const compendiumRevision = useAppStore((s) => s.compendiumRevision);

  const liveCharacters = useLiveQuery(
    () => userDb.characters.orderBy('updatedAt').reverse().toArray(),
    [],
  );

  const characters = React.useMemo(() => liveCharacters ?? [], [liveCharacters]);

  // Restore saved activeCharacterId from userDb.settings if store hasn't been initialized yet
  React.useEffect(() => {
    if (activeCharacterId !== null || characters.length === 0) return;

    let cancelled = false;
    void userDb.settings.get('activeCharacterId').then((setting) => {
      if (cancelled) return;
      const savedId = typeof setting?.value === 'string' ? setting.value : null;
      const matched = savedId
        ? characters.find((c) => c.id === savedId)
        : undefined;
      const fallback = matched ?? characters[0];
      if (fallback) {
        setActiveCharacterId(fallback.id);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [activeCharacterId, characters, setActiveCharacterId]);

  const character = React.useMemo(() => {
    if (characters.length === 0) return null;
    if (activeCharacterId) {
      const found = characters.find((c) => c.id === activeCharacterId);
      if (found) return found;
    }
    return characters[0] ?? null;
  }, [activeCharacterId, characters]);

  const [ctxState, setCtxState] = React.useState<{
    characterId: string | null;
    ctx: CompendiumContext;
  }>({ characterId: null, ctx: EMPTY_COMPENDIUM_CONTEXT });
  const [isCtxLoading, setIsCtxLoading] = React.useState<boolean>(false);

  const compendiumContextKey = React.useMemo(
    () => buildCompendiumContextKey(character),
    [character],
  );
  const latestCharacterRef = React.useRef<CharacterRecord | null>(character);
  latestCharacterRef.current = character;

  React.useEffect(() => {
    const currentCharacter = latestCharacterRef.current;
    if (!currentCharacter || !compendiumContextKey) {
      setCtxState({ characterId: null, ctx: EMPTY_COMPENDIUM_CONTEXT });
      setIsCtxLoading(false);
      return;
    }

    let cancelled = false;
    setIsCtxLoading(true);
    const targetId = currentCharacter.id;

    void loadCompendiumContext(currentCharacter, compendiumDb)
      .then((loaded) => {
        if (!cancelled) {
          setCtxState({ characterId: targetId, ctx: loaded });
          setIsCtxLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCtxState({ characterId: targetId, ctx: EMPTY_COMPENDIUM_CONTEXT });
          setIsCtxLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [compendiumContextKey, manifestHash, syncStatus, compendiumRevision]);

  // Never pair a newly selected character with the previous character's CompendiumContext
  const ctx =
    character && ctxState.characterId === character.id
      ? ctxState.ctx
      : EMPTY_COMPENDIUM_CONTEXT;

  const sheet = React.useMemo(() => {
    if (!character) return null;
    return computeCharacterSheet(character, ctx);
  }, [character, ctx]);

  const pendingChoices = React.useMemo(() => {
    if (!character) return [];
    return resolvePendingChoices(character, ctx);
  }, [character, ctx]);

  const validation = React.useMemo(() => {
    if (!character) return null;
    return validateCharacter(character, ctx);
  }, [character, ctx]);

  const characterId = character?.id ?? null;

  const selectCharacter = React.useCallback(
    async (id: string) => {
      setActiveCharacterId(id);
      await userDb.settings.put({ key: 'activeCharacterId', value: id });
    },
    [setActiveCharacterId],
  );

  const mutateCharacter = React.useCallback(
    async (
      mutator: (prev: CharacterRecord) => CharacterRecord,
    ): Promise<CharacterRecord | null> => {
      if (!characterId) return null;
      return userDb.transaction('rw', userDb.characters, async () => {
        const latest = await userDb.characters.get(characterId);
        if (!latest) return null;
        const next = mutator(latest);
        if (next === latest) return latest;
        const stamped: CharacterRecord = {
          ...next,
          updatedAt: Date.now(),
          revision: latest.revision + 1,
        };
        await userDb.characters.put(stamped);
        return stamped;
      });
    },
    [characterId],
  );

  const updateState = React.useCallback(
    async (updater: (prev: CharacterRecord['state']) => CharacterRecord['state']) => {
      await mutateCharacter((prev) => ({
        ...prev,
        state: updater(prev.state),
      }));
    },
    [mutateCharacter],
  );

  const updateChoices = React.useCallback(
    async (
      updater: (prev: CharacterRecord['choices']) => CharacterRecord['choices'],
    ) => {
      await mutateCharacter((prev) => ({
        ...prev,
        choices: updater(prev.choices),
      }));
    },
    [mutateCharacter],
  );

  const applyDamage = React.useCallback(
    async (amount: number, options?: Omit<ApplyDamageOptions, 'maxHp'>) => {
      const maxHp = sheet?.maxHp.value;
      await updateState((prev) =>
        applyDamageToState(prev, amount, {
          ...(maxHp !== undefined ? { maxHp } : {}),
          ...(options?.isCriticalHit ? { isCriticalHit: true } : {}),
        }),
      );
    },
    [sheet?.maxHp.value, updateState],
  );

  const applyHeal = React.useCallback(
    async (amount: number, options?: { revive?: boolean }) => {
      const maxHp = sheet?.maxHp.value ?? 0;
      await updateState((prev) => applyHealingToState(prev, amount, maxHp, options));
    },
    [sheet?.maxHp.value, updateState],
  );

  const setTempHp = React.useCallback(
    async (amount: number) => {
      await updateState((prev) => setTempHpOnState(prev, amount));
    },
    [updateState],
  );

  const setWeaponAbilityOverride = React.useCallback(
    async (attackId: string, ability: 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha') => {
      await updateState((prev) => ({
        ...prev,
        weaponAbilityOverrides: {
          ...(prev.weaponAbilityOverrides ?? {}),
          [attackId]: ability,
        },
      }));
    },
    [updateState],
  );

  const updateTurnState = React.useCallback(
    async (patch: Partial<TurnState>) => {
      await updateState((prev) => ({
        ...prev,
        turnState: {
          ...(prev.turnState ?? {}),
          ...patch,
        },
      }));
    },
    [updateState],
  );

  const resetTurnState = React.useCallback(async () => {
    await updateState((prev) => ({
      ...prev,
      turnState: {
        actionUsed: false,
        bonusActionUsed: false,
        reactionUsed: false,
        movementUsed: 0,
        extraAttacksUsed: 0,
        concentratingSpell: prev.turnState?.concentratingSpell ?? null,
        sneakAttackUsed: false,
        nickUsed: false,
        cleaveUsed: false,
        spellSlotSpentThisTurn: false,
      },
    }));
  }, [updateState]);

  const setRulesMode = React.useCallback(
    async (mode: RulesMode) => {
      await mutateCharacter((prev) => ({
        ...prev,
        rulesConfig: {
          ...prev.rulesConfig,
          rulesMode: mode,
        },
      }));
    },
    [mutateCharacter],
  );

  const updateRulesConfig = React.useCallback(
    async (patch: Partial<CharacterRecord['rulesConfig']>) => {
      await mutateCharacter((prev) => ({
        ...prev,
        rulesConfig: {
          ...prev.rulesConfig,
          ...patch,
        },
      }));
    },
    [mutateCharacter],
  );

  const toggleSpellSlot = React.useCallback(
    async (levelKey: string, slotIndex: number, maxForLevel: number) => {
      const safeMax = Math.max(0, Math.floor(maxForLevel));
      await updateState((prev) => {
        const currentUsed = Math.min(
          safeMax,
          Math.max(0, prev.usedSpellSlots[levelKey] ?? 0),
        );
        const currentRemaining = safeMax - currentUsed;
        const nextRemaining =
          slotIndex < currentRemaining
            ? Math.max(0, slotIndex)
            : Math.min(safeMax, slotIndex + 1);
        const nextUsed = safeMax - nextRemaining;
        return {
          ...prev,
          usedSpellSlots: {
            ...prev.usedSpellSlots,
            [levelKey]: nextUsed,
          },
        };
      });
    },
    [updateState],
  );

  const expendSpellSlot = React.useCallback(
    async (levelKey: string, maxForLevel: number): Promise<boolean> => {
      if (!characterId) return false;
      const safeMax = Math.max(0, Math.floor(maxForLevel));
      return userDb.transaction('rw', userDb.characters, async () => {
        const latest = await userDb.characters.get(characterId);
        if (!latest) return false;
        const currentUsed = Math.max(0, latest.state.usedSpellSlots[levelKey] ?? 0);
        if (currentUsed >= safeMax) {
          return false;
        }
        const stamped: CharacterRecord = {
          ...latest,
          updatedAt: Date.now(),
          revision: latest.revision + 1,
          state: {
            ...latest.state,
            usedSpellSlots: {
              ...latest.state.usedSpellSlots,
              [levelKey]: currentUsed + 1,
            },
          },
        };
        await userDb.characters.put(stamped);
        return true;
      });
    },
    [characterId],
  );

  const togglePreparedSpell = React.useCallback(
    async (spellId: string) => {
      await updateChoices((prev) => {
        const exists = prev.preparedSpellIds.includes(spellId);
        if (exists) {
          return {
            ...prev,
            preparedSpellIds: prev.preparedSpellIds.filter((id) => id !== spellId),
          };
        }
        const nextPrepared = [...prev.preparedSpellIds, spellId];
        const nextKnown =
          prev.knownSpellIds !== undefined
            ? prev.knownSpellIds.includes(spellId)
              ? prev.knownSpellIds
              : [...prev.knownSpellIds, spellId]
            : undefined;
        return {
          ...prev,
          preparedSpellIds: nextPrepared,
          ...(nextKnown !== undefined ? { knownSpellIds: nextKnown } : {}),
        };
      });
    },
    [updateChoices],
  );

  const toggleKnownSpell = React.useCallback(
    async (spellId: string) => {
      await updateChoices((prev) => {
        const baseKnown = prev.knownSpellIds ?? prev.preparedSpellIds;
        const exists = baseKnown.includes(spellId);
        if (exists) {
          return {
            ...prev,
            knownSpellIds: baseKnown.filter((id) => id !== spellId),
            preparedSpellIds: prev.preparedSpellIds.filter((id) => id !== spellId),
          };
        }
        return {
          ...prev,
          knownSpellIds: [...baseKnown, spellId],
        };
      });
    },
    [updateChoices],
  );

  const replaceKnownSpellVariant = React.useCallback(
    async (oldSpellId: string, newSpellId: string) => {
      if (!oldSpellId || !newSpellId || oldSpellId === newSpellId) return;
      await updateChoices((prev) => {
        const baseKnown = prev.knownSpellIds ?? prev.preparedSpellIds;
        const nextKnown = Array.from(
          new Set(baseKnown.map((id) => (id === oldSpellId ? newSpellId : id))),
        );
        const nextPrepared = prev.preparedSpellIds.includes(oldSpellId)
          ? Array.from(
              new Set(
                prev.preparedSpellIds.map((id) =>
                  id === oldSpellId ? newSpellId : id,
                ),
              ),
            )
          : prev.preparedSpellIds;
        return {
          ...prev,
          knownSpellIds: nextKnown,
          preparedSpellIds: nextPrepared,
        };
      });
    },
    [updateChoices],
  );

  const toggleCondition = React.useCallback(
    async (conditionKey: string) => {
      const normalized = conditionKey.trim().toLowerCase();
      if (!normalized) return;
      await updateState((prev) => {
        const exists = prev.activeConditions.some(
          (entry) => entry.trim().toLowerCase() === normalized,
        );
        const nextConditions = exists
          ? prev.activeConditions.filter(
              (entry) => entry.trim().toLowerCase() !== normalized,
            )
          : [...prev.activeConditions, normalized];
        const dropsConcentration =
          !exists &&
          CONCENTRATION_BREAKING_CONDITIONS.has(normalized) &&
          Boolean(prev.turnState?.concentratingSpell);
        return {
          ...prev,
          activeConditions: nextConditions,
          ...(dropsConcentration
            ? {
                turnState: {
                  ...prev.turnState,
                  concentratingSpell: null,
                },
              }
            : {}),
        };
      });
    },
    [updateState],
  );

  const setExhaustionLevel = React.useCallback(
    async (level: number) => {
      const clamped = clampInt(level, 0, 6);
      await mutateCharacter((prev) => {
        const withoutExhaustion = prev.state.activeConditions.filter(
          (entry) => !entry.trim().toLowerCase().startsWith('exhaustion'),
        );
        const nextConditions =
          clamped > 0
            ? [...withoutExhaustion, `exhaustion:${clamped}`]
            : withoutExhaustion;
        const draftNext: CharacterRecord = {
          ...prev,
          state: {
            ...prev.state,
            activeConditions: nextConditions,
            ...(clamped >= 6
              ? {
                  currentHp: 0,
                  lifeStatus: 'dead' as const,
                  ...(prev.state.turnState?.concentratingSpell
                    ? {
                        turnState: {
                          ...prev.state.turnState,
                          concentratingSpell: null,
                        },
                      }
                    : {}),
                }
              : {}),
          },
        };
        if (prev.edition === '2014' && clamped >= 4 && clamped < 6) {
          const nextMaxHp = computeCharacterSheet(draftNext, ctx).maxHp.value;
          draftNext.state.currentHp = Math.min(draftNext.state.currentHp, nextMaxHp);
        }
        return draftNext;
      });
    },
    [ctx, mutateCharacter],
  );

  const toggleActiveToggle = React.useCallback(
    async (toggleId: string) => {
      await updateState((prev) => {
        const exists = prev.activeToggles.includes(toggleId);
        return {
          ...prev,
          activeToggles: exists
            ? prev.activeToggles.filter((id) => id !== toggleId)
            : [...prev.activeToggles, toggleId],
        };
      });
    },
    [updateState],
  );

  const setDeathSaves = React.useCallback(
    async (successes: number, failures: number) => {
      await updateState((prev) =>
        setDeathSavesOnState(prev, clampInt(successes, 0, 3), clampInt(failures, 0, 3)),
      );
    },
    [updateState],
  );

  const performShortRest = React.useCallback(
    async (
      spendByDie: Partial<Record<6 | 8 | 10 | 12, number>>,
    ): Promise<ShortRestResult | null> => {
      if (!characterId || !sheet) return null;

      const resolvedResult = await userDb.transaction(
        'rw',
        userDb.characters,
        async (): Promise<ShortRestResult | null> => {
          const latest = await userDb.characters.get(characterId);
          if (!latest) return null;
          const computed = applyShortRestToState(latest.state, sheet, spendByDie);
          if (computed.blockedReason) {
            return computed;
          }
          await userDb.characters.put({
            ...latest,
            updatedAt: Date.now(),
            revision: latest.revision + 1,
            state: computed.nextState,
          });
          return computed;
        },
      );

      if (resolvedResult !== null && resolvedResult.rolls.length > 0) {
        const summaryFormula = resolvedResult.rolls
          .map((r) => `1d${r.die}${r.conMod >= 0 ? `+${r.conMod}` : r.conMod}`)
          .join(' + ');
        const totalRolls = resolvedResult.rolls.map((r) => r.rolled);
        const totalMod = resolvedResult.rolls.reduce((s, r) => s + r.conMod, 0);
        const totalRaw = resolvedResult.rolls.reduce((s, r) => s + r.healed, 0);

        void userDb.rollHistory
          .add({
            characterId,
            label: 'Short Rest: Hit Dice',
            formula: summaryFormula,
            total: totalRaw,
            rolls: totalRolls,
            modifier: totalMod,
            isCrit: false,
            isFumble: false,
            advantageMode: 'normal',
            timestamp: Date.now(),
          })
          .catch(() => undefined);
      }

      return resolvedResult;
    },
    [characterId, sheet],
  );

  const performLongRest = React.useCallback(
    async (options?: LongRestOptions): Promise<LongRestResult | null> => {
      if (!characterId || !sheet) return null;

      return userDb.transaction(
        'rw',
        userDb.characters,
        async (): Promise<LongRestResult | null> => {
          const latest = await userDb.characters.get(characterId);
          if (!latest) return null;
          const computed = applyLongRestToState(latest.state, sheet, options);
          if (computed.blockedReason) {
            return computed;
          }
          await userDb.characters.put({
            ...latest,
            updatedAt: Date.now(),
            revision: latest.revision + 1,
            state: computed.nextState,
          });
          return computed;
        },
      );
    },
    [characterId, sheet],
  );

  const toggleEquipItem = React.useCallback(
    async (inventoryEntryId: string): Promise<InventoryActionFeedback> => {
      const unequippedNames: string[] = [];
      let equippedItemName: string | null = null;
      let didEquip = false;

      await mutateCharacter((prev) => {
        const targetEntry = prev.choices.inventory.find((e) => e.id === inventoryEntryId);
        if (!targetEntry) return prev;
        const willEquip = !targetEntry.equipped;
        didEquip = willEquip;
        equippedItemName = targetEntry.name;
        const isStrict = getRulesMode(prev) === 'strict';
        const { nextInventory, unequippedNames: removed } = applyStrictEquipConflicts(
          prev.choices.inventory,
          inventoryEntryId,
          willEquip,
          isStrict,
          ctx.items,
        );
        unequippedNames.push(...removed);

        return {
          ...prev,
          choices: {
            ...prev.choices,
            inventory: nextInventory,
          },
        };
      });

      if (didEquip && unequippedNames.length > 0) {
        return {
          ok: true,
          message: `Equipped ${equippedItemName} (Strict RAW: unequipped ${unequippedNames.join(', ')}).`,
        };
      }
      return { ok: true };
    },
    [ctx.items, mutateCharacter],
  );

  const toggleAttuneItem = React.useCallback(
    async (inventoryEntryId: string): Promise<InventoryActionFeedback> => {
      let feedback: InventoryActionFeedback = { ok: true };

      await mutateCharacter((prev) => {
        const targetEntry = prev.choices.inventory.find((e) => e.id === inventoryEntryId);
        if (!targetEntry) return prev;
        const willAttune = !targetEntry.attuned;
        if (willAttune && getRulesMode(prev) === 'strict') {
          const maxAttune = sheet?.attunement.max ?? 3;
          const currentAttuned = prev.choices.inventory.filter((e) => e.attuned === true);
          if (currentAttuned.length >= maxAttune) {
            feedback = {
              ok: false,
              message: `Attunement limit reached (${currentAttuned.length}/${maxAttune} slots). Unattune another item first.`,
            };
            return prev;
          }
          const targetNameKey = targetEntry.name.trim().toLowerCase();
          const duplicateCopy = currentAttuned.some(
            (e) =>
              e.id !== targetEntry.id &&
              ((targetEntry.itemId && e.itemId === targetEntry.itemId) ||
                e.name.trim().toLowerCase() === targetNameKey),
          );
          if (duplicateCopy) {
            feedback = {
              ok: false,
              message: `Strict RAW: You cannot attune to more than one copy of "${targetEntry.name}".`,
            };
            return prev;
          }
          const targetItem = targetEntry.itemId ? ctx.items[targetEntry.itemId] : undefined;
          if (targetItem && !meetsItemAttunementPrereq(targetItem, prev, ctx, sheet)) {
            const reqText =
              typeof targetItem.attunement === 'string'
                ? targetItem.attunement
                : 'class/spellcaster prerequisite';
            feedback = {
              ok: false,
              message: `Strict RAW: Cannot attune to "${targetEntry.name}" (requires ${reqText}).`,
            };
            return prev;
          }
        }
        return {
          ...prev,
          choices: {
            ...prev.choices,
            inventory: prev.choices.inventory.map((entry) =>
              entry.id === inventoryEntryId
                ? { ...entry, attuned: willAttune }
                : entry,
            ),
          },
        };
      });

      return feedback;
    },
    [ctx, mutateCharacter, sheet],
  );

  const setItemQuantity = React.useCallback(
    async (inventoryEntryId: string, quantity: number) => {
      const safeQty = Math.max(0, Math.floor(quantity));
      await updateChoices((prev) => ({
        ...prev,
        inventory: prev.inventory.map((entry) =>
          entry.id === inventoryEntryId ? { ...entry, quantity: safeQty } : entry,
        ),
      }));
    },
    [updateChoices],
  );

  const removeInventoryItem = React.useCallback(
    async (inventoryEntryId: string) => {
      await updateChoices((prev) => ({
        ...prev,
        inventory: prev.inventory.filter((entry) => entry.id !== inventoryEntryId),
      }));
    },
    [updateChoices],
  );

  const reorderInventoryItem = React.useCallback(
    async (
      sourceId: string,
      targetId: string | null,
      options?: { targetEquipped?: boolean; position?: 'before' | 'after' },
    ): Promise<InventoryActionFeedback> => {
      const unequippedNames: string[] = [];
      let equippedItemName = '';
      let didEquip = false;

      await mutateCharacter((prev) => {
        const list = prev.choices.inventory;
        const sourceIdx = list.findIndex((e) => e.id === sourceId);
        if (sourceIdx === -1) return prev;
        const sourceEntry = list[sourceIdx]!;
        const desiredEquipped = options?.targetEquipped ?? sourceEntry.equipped;
        const equipChanged = desiredEquipped !== sourceEntry.equipped;

        let workingList = [...list];
        if (equipChanged) {
          const isStrict = getRulesMode(prev) === 'strict';
          if (desiredEquipped) {
            didEquip = true;
            equippedItemName = sourceEntry.name;
          }
          const { nextInventory, unequippedNames: removed } = applyStrictEquipConflicts(
            workingList,
            sourceId,
            desiredEquipped,
            isStrict,
            ctx.items,
          );
          unequippedNames.push(...removed);
          workingList = nextInventory;
        }

        const currentIdx = workingList.findIndex((e) => e.id === sourceId);
        if (currentIdx === -1) return prev;
        const originalTargetIdx =
          targetId && targetId !== sourceId
            ? workingList.findIndex((e) => e.id === targetId)
            : -1;
        const [moved] = workingList.splice(currentIdx, 1);
        if (!moved) return prev;

        if (originalTargetIdx !== -1 && targetId) {
          const newTargetIdx = workingList.findIndex((e) => e.id === targetId);
          if (newTargetIdx !== -1) {
            const insertAt =
              options?.position === 'before'
                ? newTargetIdx
                : options?.position === 'after'
                  ? newTargetIdx + 1
                  : currentIdx < originalTargetIdx
                    ? newTargetIdx + 1
                    : newTargetIdx;
            workingList.splice(insertAt, 0, moved);
          } else {
            workingList.push(moved);
          }
        } else {
          workingList.push(moved);
        }

        return {
          ...prev,
          choices: {
            ...prev.choices,
            inventory: workingList,
          },
        };
      });

      if (didEquip && unequippedNames.length > 0) {
        return {
          ok: true,
          message: `Equipped ${equippedItemName} (Strict RAW: unequipped ${unequippedNames.join(', ')}).`,
        };
      }
      return { ok: true };
    },
    [ctx.items, mutateCharacter],
  );

  const addCompendiumItem = React.useCallback(
    async (item: CompendiumItem) => {
      await updateChoices((prev) => {
        const existingIndex = prev.inventory.findIndex(
          (entry) => entry.itemId === item.id,
        );
        if (existingIndex !== -1) {
          const nextInventory = prev.inventory.map((entry, idx) =>
            idx === existingIndex
              ? { ...entry, quantity: entry.quantity + 1 }
              : entry,
          );
          return { ...prev, inventory: nextInventory };
        }

        const newEntry: InventoryEntry = {
          id: generateInventoryEntryId(),
          itemId: item.id,
          name: item.name,
          quantity: 1,
          equipped: false,
        };
        return {
          ...prev,
          inventory: [...prev.inventory, newEntry],
        };
      });
    },
    [updateChoices],
  );

  const updateCurrency = React.useCallback(
    async (currency: CharacterRecord['state']['currency']) => {
      await updateState((prev) => ({
        ...prev,
        currency: {
          cp: Math.max(0, Math.floor(currency.cp)),
          sp: Math.max(0, Math.floor(currency.sp)),
          ep: Math.max(0, Math.floor(currency.ep)),
          gp: Math.max(0, Math.floor(currency.gp)),
          pp: Math.max(0, Math.floor(currency.pp)),
        },
      }));
    },
    [updateState],
  );

  const toggleHeroicInspiration = React.useCallback(async () => {
    await updateState((prev) => ({
      ...prev,
      heroicInspiration: !prev.heroicInspiration,
    }));
  }, [updateState]);

  const toggleResourceUse = React.useCallback(
    async (resourceId: string, pipIndex: number, max: number) => {
      const safeMax = Math.max(0, Math.floor(max));
      await updateState((prev) => {
        const prevUses = prev.resourceUses ?? {};
        const currentUsed = Math.min(
          safeMax,
          Math.max(0, prevUses[resourceId] ?? 0),
        );
        const currentRemaining = safeMax - currentUsed;
        const nextRemaining =
          pipIndex < currentRemaining
            ? Math.max(0, pipIndex)
            : Math.min(safeMax, pipIndex + 1);
        const nextUsed = safeMax - nextRemaining;
        return {
          ...prev,
          resourceUses: {
            ...prevUses,
            [resourceId]: nextUsed,
          },
        };
      });
    },
    [updateState],
  );

  const adjustResourceRemaining = React.useCallback(
    async (resourceId: string, delta: number, max: number) => {
      const safeMax = Math.max(0, Math.floor(max));
      await updateState((prev) => {
        const prevUses = prev.resourceUses ?? {};
        const currentUsed = Math.min(
          safeMax,
          Math.max(0, prevUses[resourceId] ?? 0),
        );
        const currentRemaining = safeMax - currentUsed;
        const nextRemaining = Math.min(
          safeMax,
          Math.max(0, currentRemaining + Math.trunc(delta)),
        );
        const nextUsed = safeMax - nextRemaining;
        return {
          ...prev,
          resourceUses: {
            ...prevUses,
            [resourceId]: nextUsed,
          },
        };
      });
    },
    [updateState],
  );

  const addCustomItem = React.useCallback(
    async (item: Omit<CustomItem, 'id'>) => {
      const nextItem: CustomItem = {
        ...item,
        id: `citem-${generateInventoryEntryId()}`,
      };
      await mutateCharacter((prev) => ({
        ...prev,
        custom: {
          ...prev.custom,
          items: [...prev.custom.items, nextItem],
        },
      }));
    },
    [mutateCharacter],
  );

  const toggleEquipCustomItem = React.useCallback(
    async (customItemId: string) => {
      await mutateCharacter((prev) => ({
        ...prev,
        custom: {
          ...prev.custom,
          items: prev.custom.items.map((item) =>
            item.id === customItemId ? { ...item, equipped: !item.equipped } : item,
          ),
        },
      }));
    },
    [mutateCharacter],
  );

  const setCustomItemQuantity = React.useCallback(
    async (customItemId: string, quantity: number) => {
      const safeQty = Math.max(0, Math.floor(quantity));
      await mutateCharacter((prev) => ({
        ...prev,
        custom: {
          ...prev.custom,
          items: prev.custom.items.map((item) =>
            item.id === customItemId ? { ...item, quantity: safeQty } : item,
          ),
        },
      }));
    },
    [mutateCharacter],
  );

  const removeCustomItem = React.useCallback(
    async (customItemId: string) => {
      await mutateCharacter((prev) => ({
        ...prev,
        custom: {
          ...prev.custom,
          items: prev.custom.items.filter((item) => item.id !== customItemId),
        },
      }));
    },
    [mutateCharacter],
  );

  const reorderCustomItem = React.useCallback(
    async (
      sourceId: string,
      targetId: string | null,
      options?: { targetEquipped?: boolean; position?: 'before' | 'after' },
    ) => {
      await mutateCharacter((prev) => {
        const list = [...prev.custom.items];
        const currentIdx = list.findIndex((item) => item.id === sourceId);
        if (currentIdx === -1) return prev;
        const originalTargetIdx =
          targetId && targetId !== sourceId
            ? list.findIndex((item) => item.id === targetId)
            : -1;
        const [movedRaw] = list.splice(currentIdx, 1);
        if (!movedRaw) return prev;
        const moved =
          options?.targetEquipped !== undefined
            ? { ...movedRaw, equipped: options.targetEquipped }
            : movedRaw;

        if (originalTargetIdx !== -1 && targetId) {
          const newTargetIdx = list.findIndex((item) => item.id === targetId);
          if (newTargetIdx !== -1) {
            const insertAt =
              options?.position === 'before'
                ? newTargetIdx
                : options?.position === 'after'
                  ? newTargetIdx + 1
                  : currentIdx < originalTargetIdx
                    ? newTargetIdx + 1
                    : newTargetIdx;
            list.splice(insertAt, 0, moved);
          } else {
            list.push(moved);
          }
        } else {
          list.push(moved);
        }

        return {
          ...prev,
          custom: {
            ...prev.custom,
            items: list,
          },
        };
      });
    },
    [mutateCharacter],
  );

  const addCustomSpell = React.useCallback(
    async (spell: Omit<CustomSpell, 'id'>) => {
      const nextSpell: CustomSpell = {
        ...spell,
        id: `cspell-${generateInventoryEntryId()}`,
      };
      await mutateCharacter((prev) => ({
        ...prev,
        custom: {
          ...prev.custom,
          spells: [...prev.custom.spells, nextSpell],
        },
      }));
    },
    [mutateCharacter],
  );

  const removeCustomSpell = React.useCallback(
    async (customSpellId: string) => {
      await mutateCharacter((prev) => ({
        ...prev,
        custom: {
          ...prev.custom,
          spells: prev.custom.spells.filter((sp) => sp.id !== customSpellId),
        },
      }));
    },
    [mutateCharacter],
  );

  const updateNotes = React.useCallback(
    async (patch: Partial<CharacterNotes>) => {
      await mutateCharacter((prev) => ({
        ...prev,
        notes: {
          ...(prev.notes ?? {}),
          ...patch,
        },
      }));
    },
    [mutateCharacter],
  );

  const duplicateCharacter = React.useCallback(
    async (id: string): Promise<CharacterRecord | null> => {
      const source = await userDb.characters.get(id);
      if (!source) return null;
      const baseClone: CharacterRecord =
        typeof structuredClone === 'function'
          ? structuredClone(source)
          : (JSON.parse(JSON.stringify(source)) as CharacterRecord);
      const cloned: CharacterRecord = {
        ...baseClone,
        id: generateInventoryEntryId(),
        name: `${source.name} (Copy)`,
        updatedAt: Date.now(),
        revision: 1,
      };
      await userDb.characters.put(cloned);
      await selectCharacter(cloned.id);
      return cloned;
    },
    [selectCharacter],
  );

  const deleteCharacter = React.useCallback(
    async (id: string) => {
      await userDb.characters.delete(id);
      await userDb.rollHistory
        .where('characterId')
        .equals(id)
        .delete()
        .catch(() => undefined);
      const remaining = await userDb.characters
        .orderBy('updatedAt')
        .reverse()
        .toArray();
      if (activeCharacterId === id) {
        const nextActive = remaining[0];
        if (nextActive) {
          await selectCharacter(nextActive.id);
        } else {
          setActiveCharacterId(null);
          await userDb.settings.delete('activeCharacterId');
        }
      }
    },
    [activeCharacterId, selectCharacter, setActiveCharacterId],
  );

  const isLoading =
    liveCharacters === undefined || (character !== null && isCtxLoading);

  return React.useMemo(
    () => ({
      character,
      characters,
      ctx,
      sheet,
      pendingChoices,
      validation,
      isLoading,
      selectCharacter,
      updateState,
      updateChoices,
      applyDamage,
      applyHeal,
      setTempHp,
      setWeaponAbilityOverride,
      updateTurnState,
      resetTurnState,
      setRulesMode,
      updateRulesConfig,
      toggleSpellSlot,
      expendSpellSlot,
      togglePreparedSpell,
      toggleKnownSpell,
      replaceKnownSpellVariant,
      toggleCondition,
      setExhaustionLevel,
      toggleActiveToggle,
      setDeathSaves,
      performShortRest,
      performLongRest,
      toggleEquipItem,
      toggleAttuneItem,
      setItemQuantity,
      removeInventoryItem,
      reorderInventoryItem,
      addCompendiumItem,
      addCustomItem,
      toggleEquipCustomItem,
      setCustomItemQuantity,
      removeCustomItem,
      reorderCustomItem,
      addCustomSpell,
      removeCustomSpell,
      updateNotes,
      updateCurrency,
      toggleHeroicInspiration,
      toggleResourceUse,
      adjustResourceRemaining,
      duplicateCharacter,
      deleteCharacter,
    }),
    [
      character,
      characters,
      ctx,
      sheet,
      pendingChoices,
      validation,
      isLoading,
      selectCharacter,
      updateState,
      updateChoices,
      applyDamage,
      applyHeal,
      setTempHp,
      setWeaponAbilityOverride,
      updateTurnState,
      resetTurnState,
      setRulesMode,
      updateRulesConfig,
      toggleSpellSlot,
      expendSpellSlot,
      togglePreparedSpell,
      toggleKnownSpell,
      replaceKnownSpellVariant,
      toggleCondition,
      setExhaustionLevel,
      toggleActiveToggle,
      setDeathSaves,
      performShortRest,
      performLongRest,
      toggleEquipItem,
      toggleAttuneItem,
      setItemQuantity,
      removeInventoryItem,
      reorderInventoryItem,
      addCompendiumItem,
      addCustomItem,
      toggleEquipCustomItem,
      setCustomItemQuantity,
      removeCustomItem,
      reorderCustomItem,
      addCustomSpell,
      removeCustomSpell,
      updateNotes,
      updateCurrency,
      toggleHeroicInspiration,
      toggleResourceUse,
      adjustResourceRemaining,
      duplicateCharacter,
      deleteCharacter,
    ],
  );
}
