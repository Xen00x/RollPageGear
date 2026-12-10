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

export interface RollStoreState {
  isTrayOpen: boolean;
  advantageMode: AdvantageMode;
  lastRoll: DiceRollResult | null;
  toastVisible: boolean;
  setTrayOpen: (open: boolean) => void;
  setAdvantageMode: (mode: AdvantageMode) => void;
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
    characterId?: string | null;
  }) => DiceRollResult;
}

export const useRollStore = create<RollStoreState>((set, get) => {
  const recordRoll = (
    result: DiceRollResult,
    characterId: string | null,
  ): DiceRollResult => {
    clearToastTimer();
    set({
      lastRoll: result,
      toastVisible: true,
    });
    toastDismissTimer = setTimeout(() => {
      toastDismissTimer = null;
      set({ toastVisible: false });
    }, TOAST_AUTO_DISMISS_MS);

    void persistRollToHistory(result, characterId);
    return result;
  };

  return {
    isTrayOpen: false,
    advantageMode: 'normal',
    lastRoll: null,
    toastVisible: false,

    setTrayOpen: (open) => {
      set({ isTrayOpen: open });
    },

    setAdvantageMode: (mode) => {
      set({ advantageMode: mode });
    },

    dismissToast: () => {
      clearToastTimer();
      set({ toastVisible: false });
    },

    rollFormulaAction: (options) => {
      const result = rollFormula({
        label: options.label,
        formula: options.formula,
        critical: options.critical,
      });
      return recordRoll(result, options.characterId ?? null);
    },

    rollCheckAction: (options) => {
      const effectiveMode = options.advantageMode ?? get().advantageMode;
      const result = rollD20Check({
        label: options.label,
        bonus: options.bonus,
        advantageMode: effectiveMode,
        minRoll: options.minRoll,
      });
      return recordRoll(result, options.characterId ?? null);
    },
  };
});
