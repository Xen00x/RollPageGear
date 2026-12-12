import { create } from 'zustand';
import { userDb } from '@/db/userDb';
import {
  rollD20Check,
  rollFormula,
  type AdvantageMode,
  type DiceRollResult,
} from '@/features/dice/diceEngine';

const TOAST_AUTO_DISMISS_MS = 5000;

let toastDismissTimer: ReturnType<typeof setTimeout> | null = null;

function clearToastTimer(): void {
  if (toastDismissTimer !== null) {
    clearTimeout(toastDismissTimer);
    toastDismissTimer = null;
  }
}

async function persistRollToHistory(
  result: DiceRollResult,
  characterId: string | null,
): Promise<void> {
  try {
    await userDb.rollHistory.add({
      characterId,
      label: result.label,
      formula: result.formula,
      total: result.total,
      rolls: result.rolls,
      modifier: result.modifier,
      isCrit: result.isCrit,
      isFumble: result.isFumble,
      advantageMode: result.advantageMode,
      timestamp: result.timestamp,
    });
  } catch (error) {
    if (typeof console !== 'undefined' && typeof console.warn === 'function') {
      console.warn('Unable to persist roll to IndexedDB rollHistory:', error);
    }
  }
}

export type LastRollRequest =
  | {
      kind: 'formula';
      label: string;
      formula: string;
      critical?: boolean;
      characterId?: string | null;
    }
  | {
      kind: 'check';
      label: string;
      bonus: number;
      advantageMode?: AdvantageMode;
      minRoll?: number;
      critThreshold?: number;
      characterId?: string | null;
    };

export interface RollStoreState {
  isTrayOpen: boolean;
  advantageMode: AdvantageMode;
  advantageOneShot: boolean;
  lastRoll: DiceRollResult | null;
  lastRollRequest: LastRollRequest | null;
  toastVisible: boolean;
  diceToastHeight: number;
  setTrayOpen: (open: boolean) => void;
  setAdvantageMode: (mode: AdvantageMode, options?: { oneShot?: boolean }) => void;
  setDiceToastHeight: (height: number) => void;
  dismissToast: () => void;
  rollFormulaAction: (options: {
    label: string;
    formula: string;
    critical?: boolean;
    characterId?: string | null;
  }) => DiceRollResult;
  rollCheckAction: (options: {
    label: string;
    bonus: number;
    advantageMode?: AdvantageMode;
    minRoll?: number;
    critThreshold?: number;
    characterId?: string | null;
  }) => DiceRollResult;
  rerollLastAction: () => DiceRollResult | null;
}

export const useRollStore = create<RollStoreState>((set, get) => {
  const recordRoll = (
    result: DiceRollResult,
    characterId: string | null,
    request: LastRollRequest,
  ): DiceRollResult => {
    clearToastTimer();
    const shouldResetOneShot =
      request.kind === 'check' &&
      get().advantageOneShot &&
      get().advantageMode !== 'normal';
    set({
      lastRoll: result,
      lastRollRequest: request,
      toastVisible: true,
      ...(shouldResetOneShot
        ? { advantageMode: 'normal' as AdvantageMode, advantageOneShot: false }
        : {}),
    });
    toastDismissTimer = setTimeout(() => {
      toastDismissTimer = null;
      set({ toastVisible: false, diceToastHeight: 0 });
    }, TOAST_AUTO_DISMISS_MS);

    void persistRollToHistory(result, characterId);
    return result;
  };

  return {
    isTrayOpen: false,
    advantageMode: 'normal',
    advantageOneShot: false,
    lastRoll: null,
    lastRollRequest: null,
    toastVisible: false,
    diceToastHeight: 0,

    setTrayOpen: (open) => {
      set((state) => ({
        isTrayOpen: open,
        diceToastHeight: open ? 0 : state.diceToastHeight,
      }));
    },

    setAdvantageMode: (mode, options) => {
      set({
        advantageMode: mode,
        advantageOneShot: mode === 'normal' ? false : Boolean(options?.oneShot),
      });
    },

    setDiceToastHeight: (height) => {
      const normalized = Number.isFinite(height) && height > 0 ? Math.ceil(height) : 0;
      if (get().diceToastHeight !== normalized) {
        set({ diceToastHeight: normalized });
      }
    },

    dismissToast: () => {
      clearToastTimer();
      set({ toastVisible: false, diceToastHeight: 0 });
    },

    rollFormulaAction: (options) => {
      const result = rollFormula({
        label: options.label,
        formula: options.formula,
        critical: options.critical,
      });
      return recordRoll(result, options.characterId ?? null, {
        kind: 'formula',
        label: options.label,
        formula: options.formula,
        critical: options.critical,
        characterId: options.characterId ?? null,
      });
    },

    rollCheckAction: (options) => {
      const storeMode = get().advantageMode;
      const effectiveMode = options.advantageMode ?? storeMode;
      const result = rollD20Check({
        label: options.label,
        bonus: options.bonus,
        advantageMode: effectiveMode,
        minRoll: options.minRoll,
        critThreshold: options.critThreshold,
      });
      return recordRoll(result, options.characterId ?? null, {
        kind: 'check',
        label: options.label,
        bonus: options.bonus,
        advantageMode: options.advantageMode,
        minRoll: options.minRoll,
        critThreshold: options.critThreshold,
        characterId: options.characterId ?? null,
      });
    },

    rerollLastAction: () => {
      const req = get().lastRollRequest;
      if (req) {
        if (req.kind === 'check') {
          return get().rollCheckAction({
            label: req.label,
            bonus: req.bonus,
            advantageMode: req.advantageMode,
            minRoll: req.minRoll,
            critThreshold: req.critThreshold,
            characterId: req.characterId,
          });
        }
        return get().rollFormulaAction({
          label: req.label,
          formula: req.formula,
          critical: req.critical,
          characterId: req.characterId,
        });
      }
      const last = get().lastRoll;
      if (!last) return null;
      return get().rollFormulaAction({
        label: last.label,
        formula: last.formula,
      });
    },
  };
});
