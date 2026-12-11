import * as React from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { compendiumDb } from '@/db/compendiumDb';
import type {
  CharacterRecord,
  CompendiumItem,
  InventoryEntry,
  RulesMode,
  TurnState,
} from '@/db/schemas';
import { userDb } from '@/db/userDb';
import {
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
  setWeaponAbilityOverride?: (attackId: string, ability: 'str' | 'dex') => Promise<void>;
  updateTurnState?: (patch: Partial<TurnState>) => Promise<void>;
  resetTurnState?: () => Promise<void>;
  setRulesMode?: (mode: RulesMode) => Promise<void>;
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
  toggleEquipItem: (inventoryEntryId: string) => Promise<void>;
  toggleAttuneItem: (inventoryEntryId: string) => Promise<void>;
  setItemQuantity: (inventoryEntryId: string, quantity: number) => Promise<void>;
  removeInventoryItem: (inventoryEntryId: string) => Promise<void>;
  addCompendiumItem: (item: CompendiumItem) => Promise<void>;
  updateCurrency: (currency: CharacterRecord['state']['currency']) => Promise<void>;
  toggleHeroicInspiration?: () => Promise<void>;
  toggleResourceUse?: (resourceId: string, pipIndex: number, max: number) => Promise<void>;
  adjustResourceRemaining?: (resourceId: string, delta: number, max: number) => Promise<void>;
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

  React.useEffect(() => {
    if (!character) {
      setCtxState({ characterId: null, ctx: EMPTY_COMPENDIUM_CONTEXT });
      setIsCtxLoading(false);
      return;
    }

    let cancelled = false;
    setIsCtxLoading(true);
    const targetId = character.id;

    void loadCompendiumContext(character, compendiumDb)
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
  }, [character, manifestHash, syncStatus]);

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
    async (attackId: string, ability: 'str' | 'dex') => {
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
        return {
          ...prev,
          activeConditions: exists
            ? prev.activeConditions.filter(
                (entry) => entry.trim().toLowerCase() !== normalized,
              )
            : [...prev.activeConditions, normalized],
        };
      });
    },
    [updateState],
  );

  const setExhaustionLevel = React.useCallback(
    async (level: number) => {
      const clamped = clampInt(level, 0, 6);
      await updateState((prev) => {
        const withoutExhaustion = prev.activeConditions.filter(
          (entry) => !entry.trim().toLowerCase().startsWith('exhaustion'),
        );
        return {
          ...prev,
          activeConditions:
            clamped > 0
              ? [...withoutExhaustion, `exhaustion:${clamped}`]
              : withoutExhaustion,
        };
      });
    },
    [updateState],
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
    async (inventoryEntryId: string) => {
      await updateChoices((prev) => ({
        ...prev,
        inventory: prev.inventory.map((entry) =>
          entry.id === inventoryEntryId
            ? { ...entry, equipped: !entry.equipped }
            : entry,
        ),
      }));
    },
    [updateChoices],
  );

  const toggleAttuneItem = React.useCallback(
    async (inventoryEntryId: string) => {
      await updateChoices((prev) => ({
        ...prev,
        inventory: prev.inventory.map((entry) =>
          entry.id === inventoryEntryId
            ? { ...entry, attuned: !entry.attuned }
            : entry,
        ),
      }));
    },
    [updateChoices],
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

  const deleteCharacter = React.useCallback(
    async (id: string) => {
      await userDb.characters.delete(id);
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

  return {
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
    addCompendiumItem,
    updateCurrency,
    toggleHeroicInspiration,
    toggleResourceUse,
    adjustResourceRemaining,
    deleteCharacter,
  };
}
