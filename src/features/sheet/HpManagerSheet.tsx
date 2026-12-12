import * as React from 'react';
import { Dices, Heart, HeartPulse, Shield, Skull, X } from 'lucide-react';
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
import { Input } from '@/components/ui/input';
import type { LifeStatus } from '@/db/schemas';
import { useRollStore } from '@/features/dice/rollStore';
import { cn } from '@/lib/utils';

export interface HpManagerSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialMode?: 'heal' | 'damage' | null;
  characterId?: string | null;
  currentHp: number;
  maxHp: number;
  tempHp: number;
  deathSaves: { successes: number; failures: number };
  lifeStatus?: LifeStatus;
  concentratingSpell?: string | null;
  conSaveBonus?: number;
  onRollConSave?: (dc: number) => void;
  onDropConcentration?: () => Promise<void> | void;
  onApplyDamage: (amount: number, options?: { isCriticalHit?: boolean }) => Promise<void> | void;
  onApplyHeal: (amount: number, options?: { revive?: boolean }) => Promise<void> | void;
  onSetTempHp: (amount: number) => Promise<void> | void;
  onSetDeathSaves: (successes: number, failures: number) => Promise<void> | void;
}

export function HpManagerSheet({
  open,
  onOpenChange,
  initialMode = null,
  characterId = null,
  currentHp,
  maxHp,
  tempHp,
  deathSaves,
  lifeStatus = 'alive',
  concentratingSpell = null,
  conSaveBonus,
  onRollConSave,
  onDropConcentration,
  onApplyDamage,
  onApplyHeal,
  onSetTempHp,
  onSetDeathSaves,
}: HpManagerSheetProps): React.JSX.Element {
  const [amountInput, setAmountInput] = React.useState<string>('');
  const [isCriticalHit, setIsCriticalHit] = React.useState<boolean>(false);
  const [pendingConcDc, setPendingConcDc] = React.useState<number | null>(null);
  const [deathSaveNotice, setDeathSaveNotice] = React.useState<string | null>(null);
  const amountInputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (!open) {
      setAmountInput('');
      setIsCriticalHit(false);
      setPendingConcDc(null);
      setDeathSaveNotice(null);
      return;
    }
    if (initialMode) {
      const timerId = window.setTimeout(() => {
        amountInputRef.current?.focus();
      }, 60);
      return () => window.clearTimeout(timerId);
    }
    return undefined;
  }, [initialMode, open]);

  const parsedAmount = React.useMemo(() => {
    const trimmed = amountInput.trim();
    if (!trimmed) return 0;
    const num = Number.parseInt(trimmed, 10);
    return Number.isFinite(num) && num >= 0 ? num : 0;
  }, [amountInput]);

  const handleDamage = async (val: number): Promise<void> => {
    if (val <= 0) return;
    const willSurvive = currentHp + tempHp - val > 0;
    if (concentratingSpell && willSurvive) {
      setPendingConcDc(Math.max(10, Math.floor(val / 2)));
    } else {
      setPendingConcDc(null);
    }
    await onApplyDamage(val, { isCriticalHit });
    setAmountInput('');
    setIsCriticalHit(false);
  };

  const handleHeal = async (val: number, revive = false): Promise<void> => {
    if (val <= 0) return;
    await onApplyHeal(val, revive ? { revive: true } : undefined);
    setAmountInput('');
  };

  const handleTempHp = async (): Promise<void> => {
    if (amountInput.trim() === '') return;
    await onSetTempHp(parsedAmount);
    setAmountInput('');
  };

  const handleRollDeathSave = async (): Promise<void> => {
    if (lifeStatus === 'dead' || currentHp > 0) return;
    const roll = useRollStore.getState().rollCheckAction({
      label: 'Death Saving Throw',
      bonus: 0,
      characterId,
    });
    const d20 = roll.rawD20 ?? roll.total;
    if (d20 === 20) {
      await onApplyHeal(1);
      setDeathSaveNotice('Natural 20! You regain 1 Hit Point and consciousness.');
    } else if (d20 === 1) {
      const nextFailures = Math.min(3, deathSaves.failures + 2);
      await onSetDeathSaves(deathSaves.successes, nextFailures);
      setDeathSaveNotice(`Natural 1! +2 Death Save failures (${nextFailures}/3).`);
    } else if (roll.total >= 10) {
      const nextSuccesses = Math.min(3, deathSaves.successes + 1);
      await onSetDeathSaves(nextSuccesses, deathSaves.failures);
      setDeathSaveNotice(
        nextSuccesses >= 3
          ? `Rolled ${roll.total} — 3/3 Successes! You are now Stable.`
          : `Rolled ${roll.total} — Success (${nextSuccesses}/3).`,
      );
    } else {
      const nextFailures = Math.min(3, deathSaves.failures + 1);
      await onSetDeathSaves(deathSaves.successes, nextFailures);
      setDeathSaveNotice(
        nextFailures >= 3
          ? `Rolled ${roll.total} — 3/3 Failures. Character has died.`
          : `Rolled ${roll.total} — Failure (${nextFailures}/3).`,
      );
    }
  };

  const handleAmountFormSubmit = (event: React.FormEvent): void => {
    event.preventDefault();
    if (parsedAmount <= 0) return;
    if (initialMode === 'heal') {
      void handleHeal(parsedAmount);
    } else {
      void handleDamage(parsedAmount);
    }
  };

  const hpPct =
    maxHp > 0 ? Math.max(0, Math.min(100, Math.round((currentHp / maxHp) * 100))) : 0;

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="md:max-w-lg">
        <DrawerHeader>
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <DrawerTitle>Hit Points</DrawerTitle>
                {tempHp > 0 ? (
                  <Badge variant="edition2014">+{tempHp} Temp HP</Badge>
                ) : null}
                {lifeStatus === 'dead' ? (
                  <Badge variant="destructive">Dead</Badge>
                ) : lifeStatus === 'stable' ? (
                  <Badge variant="emerald">Stable (0 HP)</Badge>
                ) : lifeStatus === 'dying' ? (
                  <Badge variant="destructive">Dying (Unconscious)</Badge>
                ) : null}
              </div>
              <DrawerDescription>
                Current: {currentHp} / {maxHp} HP ({hpPct}%)
              </DrawerDescription>
            </div>

            <DrawerClose asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Close hit points manager"
                className="shrink-0 text-[var(--fantasy-muted)] hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </Button>
            </DrawerClose>
          </div>
        </DrawerHeader>

        <DrawerBody className="space-y-5">
          {pendingConcDc !== null && concentratingSpell ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-[3px] border border-amber-400/65 bg-amber-950/45 p-3 text-xs text-amber-100"
            >
              <div>
                <div className="font-semibold text-amber-200">
                  Concentration Save Required — DC {pendingConcDc}
                </div>
                <p className="text-amber-100/80">
                  Roll Constitution save ({conSaveBonus !== undefined ? (conSaveBonus >= 0 ? `+${conSaveBonus}` : conSaveBonus) : 'CON'}) to maintain{' '}
                  <strong>{concentratingSpell}</strong>.
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {onRollConSave ? (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      onRollConSave(pendingConcDc);
                      setPendingConcDc(null);
                    }}
                    className="fantasy-btn-primary min-h-[36px] px-2.5 text-xs font-bold"
                  >
                    Roll CON Save
                  </Button>
                ) : null}
                {onDropConcentration ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      void onDropConcentration();
                      setPendingConcDc(null);
                    }}
                    className="min-h-[36px] px-2.5 text-xs"
                  >
                    Drop
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}

          {lifeStatus === 'dead' ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-[3px] border border-red-500/60 bg-red-950/50 p-3 text-xs text-red-100"
            >
              <div>
                <div className="font-semibold text-red-200">Character is Dead</div>
                <p className="text-red-100/80">
                  Standard healing does not restore HP while Dead. Use Revive (e.g., Revivify / Raise Dead) to return to 1 HP.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => void handleHeal(1, true)}
                className="fantasy-btn-emerald min-h-[40px] shrink-0 px-3 text-xs font-bold"
              >
                Revive (1 HP)
              </Button>
            </div>
          ) : null}

          {/* HP Progress Bar */}
          <div className="fantasy-card space-y-2 rounded-[3px] p-3">
            <div className="flex items-baseline justify-between">
              <span className="font-fantasy text-xs font-semibold uppercase tracking-wider text-[var(--fantasy-gold)]">
                Hit Points
              </span>
              <span className="font-mono text-lg font-bold text-foreground">
                {currentHp}
                <span className="text-sm font-normal text-[var(--fantasy-muted)]">
                  {' '}
                  / {maxHp}
                </span>
                {tempHp > 0 ? (
                  <span className="ml-2 text-sm text-sky-300">(+{tempHp})</span>
                ) : null}
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-black/55">
              <div
                className={cn(
                  'h-full rounded-full transition-all duration-200',
                  hpPct > 50
                    ? 'bg-emerald-500'
                    : hpPct > 25
                      ? 'bg-amber-500'
                      : 'bg-red-500',
                )}
                style={{ width: `${hpPct}%` }}
              />
            </div>
          </div>

          {/* Quick +/- Steppers */}
          <div className="space-y-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--fantasy-muted)]">
              Quick Adjust
            </span>
            <div className="grid grid-cols-4 gap-2">
              <Button
                type="button"
                onClick={() => void handleDamage(5)}
                className="fantasy-btn-danger min-h-[44px] text-base font-bold"
              >
                -5
              </Button>
              <Button
                type="button"
                onClick={() => void handleDamage(1)}
                className="fantasy-btn-danger min-h-[44px] text-base font-bold"
              >
                -1
              </Button>
              <Button
                type="button"
                onClick={() => void handleHeal(1)}
                className="fantasy-btn-emerald min-h-[44px] text-base font-bold"
              >
                +1
              </Button>
              <Button
                type="button"
                onClick={() => void handleHeal(5)}
                className="fantasy-btn-emerald min-h-[44px] text-base font-bold"
              >
                +5
              </Button>
            </div>
          </div>

          {/* Numeric Input + Damage / Heal / Temp HP */}
          <form onSubmit={handleAmountFormSubmit} className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="hp-amount-input"
                className="block text-xs font-semibold uppercase tracking-wider text-[var(--fantasy-muted)]"
              >
                {initialMode === 'heal'
                  ? 'Healing Amount (Enter to Heal)'
                  : initialMode === 'damage'
                    ? 'Damage Amount (Enter to Apply)'
                    : 'Apply Amount'}
              </label>
              {parsedAmount > 0 ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleDamage(Math.floor(parsedAmount / 2))}
                    className="fantasy-btn-iron min-h-[30px] rounded-[2px] px-2 font-mono text-[11px] font-bold text-amber-200 touch-manipulation"
                    title="Apply half damage (Resistance / Successful Save)"
                  >
                    ½ Resist ({Math.floor(parsedAmount / 2)})
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDamage(parsedAmount * 2)}
                    className="fantasy-btn-danger min-h-[30px] rounded-[2px] px-2 font-mono text-[11px] font-bold touch-manipulation"
                    title="Apply double damage (Vulnerability)"
                  >
                    ×2 Vuln ({parsedAmount * 2})
                  </button>
                </div>
              ) : null}
            </div>
            <Input
              ref={amountInputRef}
              id="hp-amount-input"
              type="number"
              inputMode="numeric"
              min={0}
              placeholder={
                initialMode === 'heal'
                  ? 'Enter healing amount...'
                  : initialMode === 'damage'
                    ? 'Enter damage amount...'
                    : 'Enter amount...'
              }
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              className="min-h-[44px] text-base"
            />
            {currentHp <= 0 && lifeStatus !== 'dead' ? (
              <label className="flex cursor-pointer items-center gap-2 text-xs text-amber-200">
                <input
                  type="checkbox"
                  checked={isCriticalHit}
                  onChange={(e) => setIsCriticalHit(e.target.checked)}
                  className="h-4 w-4 accent-red-500"
                />
                <span>Critical Hit at 0 HP (+2 Death Save failures instead of +1)</span>
              </label>
            ) : null}
            <div className="grid grid-cols-3 gap-2">
              <Button
                type="button"
                variant="destructive"
                disabled={parsedAmount <= 0}
                onClick={() => void handleDamage(parsedAmount)}
                className={cn(
                  'fantasy-btn-danger min-h-[44px] gap-1.5',
                  initialMode === 'damage' && 'ring-2 ring-red-400/80',
                )}
              >
                <Heart className="h-4 w-4" />
                <span>Damage</span>
              </Button>
              <Button
                type="button"
                disabled={parsedAmount <= 0}
                onClick={() => void handleHeal(parsedAmount)}
                className={cn(
                  'fantasy-btn-primary min-h-[44px] gap-1.5',
                  initialMode === 'heal' && 'ring-2 ring-emerald-400/80',
                )}
              >
                <HeartPulse className="h-4 w-4" />
                <span>Heal</span>
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={amountInput.trim() === ''}
                onClick={() => void handleTempHp()}
                className="fantasy-btn-iron min-h-[44px] gap-1.5"
              >
                <Shield className="h-4 w-4" />
                <span>Temp HP</span>
              </Button>
            </div>
          </form>

          {/* Death Saves Tracker */}
          <div className="fantasy-card space-y-3 rounded-[3px] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Skull className="h-4 w-4 text-[var(--fantasy-gold)]" />
                <span className="font-fantasy text-xs font-semibold uppercase tracking-wider text-[var(--fantasy-gold)]">
                  Death Saves
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {currentHp <= 0 && lifeStatus !== 'dead' && lifeStatus !== 'stable' ? (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void handleRollDeathSave()}
                    className="fantasy-btn-primary min-h-[36px] gap-1.5 px-2.5 text-xs font-bold"
                  >
                    <Dices className="h-3.5 w-3.5" />
                    <span>Roll Death Save</span>
                  </Button>
                ) : null}
                {deathSaves.successes > 0 || deathSaves.failures > 0 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setDeathSaveNotice(null);
                      void onSetDeathSaves(0, 0);
                    }}
                    className="min-h-[36px] px-2 text-xs text-[var(--fantasy-muted)]"
                  >
                    Reset
                  </Button>
                ) : null}
              </div>
            </div>
            {deathSaveNotice ? (
              <div
                role="status"
                className="rounded-[2px] border border-[var(--fantasy-accent)]/50 bg-[var(--fantasy-accent-glow)]/40 px-2.5 py-1.5 text-xs text-[var(--fantasy-gold)]"
              >
                {deathSaveNotice}
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-emerald-300">Successes</span>
                <div className="flex items-center gap-1.5">
                  {[0, 1, 2].map((idx) => {
                    const filled = idx < deathSaves.successes;
                    return (
                      <button
                        key={`ds-s-${idx}`}
                        type="button"
                        aria-label={`Death save success ${idx + 1}`}
                        aria-pressed={filled}
                        onClick={() => {
                          const next = filled ? idx : idx + 1;
                          void onSetDeathSaves(next, deathSaves.failures);
                        }}
                        className={cn(
                          'flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[2px] border transition-colors touch-manipulation',
                          filled
                            ? 'border-emerald-400 bg-emerald-500/25 text-emerald-200'
                            : 'border-[var(--fantasy-border-outer)] bg-black/30 text-[var(--fantasy-muted)] hover:border-[var(--fantasy-gold)]/50',
                        )}
                      >
                        <span
                          className={cn(
                            'h-3.5 w-3.5 rounded-full border',
                            filled
                              ? 'border-emerald-300 bg-emerald-400'
                              : 'border-[var(--fantasy-muted)] bg-transparent',
                          )}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-red-300">Failures</span>
                <div className="flex items-center gap-1.5">
                  {[0, 1, 2].map((idx) => {
                    const filled = idx < deathSaves.failures;
                    return (
                      <button
                        key={`ds-f-${idx}`}
                        type="button"
                        aria-label={`Death save failure ${idx + 1}`}
                        aria-pressed={filled}
                        onClick={() => {
                          const next = filled ? idx : idx + 1;
                          void onSetDeathSaves(deathSaves.successes, next);
                        }}
                        className={cn(
                          'flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[2px] border transition-colors touch-manipulation',
                          filled
                            ? 'border-red-400 bg-red-500/25 text-red-200'
                            : 'border-[var(--fantasy-border-outer)] bg-black/30 text-[var(--fantasy-muted)] hover:border-[var(--fantasy-gold)]/50',
                        )}
                      >
                        <span
                          className={cn(
                            'h-3.5 w-3.5 rounded-full border',
                            filled
                              ? 'border-red-300 bg-red-400'
                              : 'border-[var(--fantasy-muted)] bg-transparent',
                          )}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </DrawerBody>
      </DrawerContent>
    </Drawer>
  );
}
