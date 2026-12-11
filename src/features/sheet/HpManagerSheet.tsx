import * as React from 'react';
import { Heart, HeartPulse, Shield, Skull, X } from 'lucide-react';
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
import { cn } from '@/lib/utils';

export interface HpManagerSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentHp: number;
  maxHp: number;
  tempHp: number;
  deathSaves: { successes: number; failures: number };
  lifeStatus?: LifeStatus;
  onApplyDamage: (amount: number, options?: { isCriticalHit?: boolean }) => Promise<void> | void;
  onApplyHeal: (amount: number, options?: { revive?: boolean }) => Promise<void> | void;
  onSetTempHp: (amount: number) => Promise<void> | void;
  onSetDeathSaves: (successes: number, failures: number) => Promise<void> | void;
}

export function HpManagerSheet({
  open,
  onOpenChange,
  currentHp,
  maxHp,
  tempHp,
  deathSaves,
  lifeStatus = 'alive',
  onApplyDamage,
  onApplyHeal,
  onSetTempHp,
  onSetDeathSaves,
}: HpManagerSheetProps): React.JSX.Element {
  const [amountInput, setAmountInput] = React.useState<string>('');
  const [isCriticalHit, setIsCriticalHit] = React.useState<boolean>(false);

  React.useEffect(() => {
    if (!open) {
      setAmountInput('');
      setIsCriticalHit(false);
    }
  }, [open]);

  const parsedAmount = React.useMemo(() => {
    const trimmed = amountInput.trim();
    if (!trimmed) return 0;
    const num = Number.parseInt(trimmed, 10);
    return Number.isFinite(num) && num >= 0 ? num : 0;
  }, [amountInput]);

  const handleDamage = async (val: number): Promise<void> => {
    if (val <= 0) return;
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

  const hpPct =
    maxHp > 0 ? Math.max(0, Math.min(100, Math.round((currentHp / maxHp) * 100))) : 0;

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent>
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
          <div className="space-y-3">
            <label
              htmlFor="hp-amount-input"
              className="block text-xs font-semibold uppercase tracking-wider text-[var(--fantasy-muted)]"
            >
              Apply Amount
            </label>
            <Input
              id="hp-amount-input"
              type="number"
              inputMode="numeric"
              min={0}
              placeholder="Enter amount..."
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
                className="fantasy-btn-danger min-h-[44px] gap-1.5"
              >
                <Heart className="h-4 w-4" />
                <span>Damage</span>
              </Button>
              <Button
                type="button"
                disabled={parsedAmount <= 0}
                onClick={() => void handleHeal(parsedAmount)}
                className="fantasy-btn-primary min-h-[44px] gap-1.5"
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
          </div>

          {/* Death Saves Tracker */}
          <div className="fantasy-card space-y-3 rounded-[3px] p-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Skull className="h-4 w-4 text-[var(--fantasy-gold)]" />
                <span className="font-fantasy text-xs font-semibold uppercase tracking-wider text-[var(--fantasy-gold)]">
                  Death Saves
                </span>
              </div>
              {deathSaves.successes > 0 || deathSaves.failures > 0 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => void onSetDeathSaves(0, 0)}
                  className="min-h-[44px] px-2 text-xs text-[var(--fantasy-muted)]"
                >
                  Reset
                </Button>
              ) : null}
            </div>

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
