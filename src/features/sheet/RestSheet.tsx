import * as React from 'react';
import { Dices, Flame, Minus, Moon, Plus, Sparkles, X } from 'lucide-react';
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
import type { Edition } from '@/db/schemas';
import type { ComputedHitDicePool, ComputedResource } from '@/engine/modifierPipeline';
import {
  computeShortRestResourceRecovery,
  type LongRestOptions,
  type LongRestResult,
  type ShortRestResult,
} from '@/features/sheet/restAndHp';
import { cn } from '@/lib/utils';

export interface RestSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  edition?: Edition;
  hitDice: ComputedHitDicePool[];
  conModifier: number;
  hasPactSlots: boolean;
  exhaustionLevel: number;
  resources?: ComputedResource[];
  hasResourceful?: boolean;
  onShortRest: (
    spendByDie: Partial<Record<6 | 8 | 10 | 12, number>>,
  ) => Promise<ShortRestResult | null>;
  onLongRest: (options?: LongRestOptions) => Promise<LongRestResult | null>;
}

type RestTab = 'short' | 'long';

export function RestSheet({
  open,
  onOpenChange,
  edition = '2024',
  hitDice,
  conModifier,
  hasPactSlots,
  exhaustionLevel,
  resources = [],
  hasResourceful = false,
  onShortRest,
  onLongRest,
}: RestSheetProps): React.JSX.Element {
  const [activeMode, setActiveMode] = React.useState<RestTab>('short');
  const [spendByDie, setSpendByDie] = React.useState<
    Partial<Record<6 | 8 | 10 | 12, number>>
  >({});
  const [recoverByDie, setRecoverByDie] = React.useState<
    Partial<Record<6 | 8 | 10 | 12, number>>
  >({});
  const [shortResult, setShortResult] = React.useState<ShortRestResult | null>(null);
  const [longResult, setLongResult] = React.useState<LongRestResult | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (!open) {
      setSpendByDie({});
      setRecoverByDie({});
      setShortResult(null);
      setLongResult(null);
      setIsSubmitting(false);
    }
  }, [open]);

  const shortRestResources = React.useMemo(
    () => resources.filter((res) => res.recharge === 'short'),
    [resources],
  );
  const longRestResources = React.useMemo(
    () => resources.filter((res) => res.recharge === 'long'),
    [resources],
  );

  const totalHitDice = React.useMemo(
    () => hitDice.reduce((sum, pool) => sum + pool.total, 0),
    [hitDice],
  );
  const totalSelectedToSpend = React.useMemo(
    () =>
      hitDice.reduce(
        (sum, pool) => sum + Math.min(pool.remaining, spendByDie[pool.die] ?? 0),
        0,
      ),
    [hitDice, spendByDie],
  );
  const longRestHitDiceRecover =
    totalHitDice > 0
      ? edition === '2024'
        ? totalHitDice
        : Math.max(1, Math.floor(totalHitDice / 2))
      : 0;

  const adjustDieSpend = (die: 6 | 8 | 10 | 12, delta: number, max: number): void => {
    setSpendByDie((prev) => {
      const current = prev[die] ?? 0;
      const next = Math.max(0, Math.min(max, current + delta));
      return {
        ...prev,
        [die]: next,
      };
    });
  };

  const handleConfirmShortRest = async (): Promise<void> => {
    setIsSubmitting(true);
    try {
      const result = await onShortRest(spendByDie);
      setShortResult(result);
      setLongResult(null);
      setSpendByDie({});
    } finally {
      setIsSubmitting(false);
    }
  };

  const spentPools = React.useMemo(
    () => hitDice.filter((pool) => pool.used > 0),
    [hitDice],
  );
  const totalSelectedToRecover = React.useMemo(
    () =>
      spentPools.reduce(
        (sum, pool) => sum + Math.min(pool.used, recoverByDie[pool.die] ?? 0),
        0,
      ),
    [spentPools, recoverByDie],
  );
  const canChoose2014RecoveryDice =
    edition === '2014' && spentPools.length > 1 && longRestHitDiceRecover > 0;

  const adjustDieRecover = (die: 6 | 8 | 10 | 12, delta: number, maxForPool: number): void => {
    setRecoverByDie((prev) => {
      const current = prev[die] ?? 0;
      const otherSelected = totalSelectedToRecover - Math.min(maxForPool, current);
      const maxAllowed = Math.min(maxForPool, Math.max(0, longRestHitDiceRecover - otherSelected));
      const next = Math.max(0, Math.min(maxAllowed, current + delta));
      return {
        ...prev,
        [die]: next,
      };
    });
  };

  const handleConfirmLongRest = async (): Promise<void> => {
    setIsSubmitting(true);
    try {
      const hasCustomRecover =
        canChoose2014RecoveryDice && totalSelectedToRecover > 0;
      const result = await onLongRest(
        hasCustomRecover ? { recoverByDie } : undefined,
      );
      setLongResult(result);
      setShortResult(null);
      setRecoverByDie({});
    } finally {
      setIsSubmitting(false);
    }
  };

  const conLabel = conModifier >= 0 ? `+${conModifier}` : `${conModifier}`;

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="md:max-w-lg">
        <DrawerHeader>
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <DrawerTitle>Short Rest &amp; Long Rest</DrawerTitle>
              <DrawerDescription>
                Spend Hit Dice and recharge class resources
              </DrawerDescription>
            </div>

            <DrawerClose asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Close rest sheet"
                className="shrink-0 text-[var(--fantasy-muted)] hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </Button>
            </DrawerClose>
          </div>

          <div className="mt-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setActiveMode('short')}
              className={cn(
                'flex min-h-[44px] items-center justify-center gap-2 px-3 text-sm transition-all touch-manipulation',
                activeMode === 'short'
                  ? 'fantasy-btn-primary'
                  : 'fantasy-btn-iron text-[var(--fantasy-muted)]',
              )}
            >
              <Flame className="h-4 w-4" />
              <span>Short Rest</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveMode('long')}
              className={cn(
                'flex min-h-[44px] items-center justify-center gap-2 px-3 text-sm transition-all touch-manipulation',
                activeMode === 'long'
                  ? 'fantasy-btn-primary'
                  : 'fantasy-btn-iron text-[var(--fantasy-muted)]',
              )}
            >
              <Moon className="h-4 w-4" />
              <span>Long Rest</span>
            </button>
          </div>
        </DrawerHeader>

        <DrawerBody className="space-y-4">
          {activeMode === 'short' ? (
            <>
              <div className="fantasy-card space-y-2 rounded-[3px] p-3 text-xs text-foreground/90">
                <div className="font-fantasy text-xs font-semibold uppercase tracking-wider text-[var(--fantasy-gold)]">
                  Spend Hit Dice
                </div>
                <p className="text-[var(--fantasy-muted)]">
                  Each Hit Die spent heals{' '}
                  <span className="font-mono font-semibold text-[var(--fantasy-gold)]">
                    1dX {conLabel}
                  </span>{' '}
                  {edition === '2024' ? '(minimum 1 HP).' : '(minimum 0 HP under 2014 rules).'}
                </p>
                {hasPactSlots ? (
                  <p className="text-[var(--fantasy-gold)]">
                    Pact Magic spell slots will be fully restored.
                  </p>
                ) : null}
                <div className="border-t border-[var(--fantasy-border-outer)]/60 pt-2">
                  <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--fantasy-muted)]">
                    Short Rest Recharges
                  </div>
                  {shortRestResources.length > 0 ? (
                    <ul className="space-y-1">
                      {shortRestResources.map((res) => {
                        const { nextRemaining } = computeShortRestResourceRecovery(res);
                        return (
                          <li
                            key={res.id}
                            className="flex items-center justify-between gap-2 text-xs"
                          >
                            <span className="text-foreground">
                              {res.name}
                              {res.shortRestRecover !== undefined ? (
                                <span className="ml-1 text-[var(--fantasy-muted)]">
                                  (+{res.shortRestRecover} / Short Rest)
                                </span>
                              ) : null}
                            </span>
                            <Badge variant="default" className="font-mono">
                              {res.unlimited
                                ? '∞ Unlimited'
                                : `${res.remaining}/${res.max} → ${nextRemaining}/${res.max}`}
                            </Badge>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="text-xs text-[var(--fantasy-muted)]">
                      Class resources that recharge on a Short Rest (e.g., Bardic Inspiration at Lv. 5+) will be restored.
                    </p>
                  )}
                </div>
              </div>

              {hitDice.length === 0 ? (
                <p className="py-4 text-center text-sm text-[var(--fantasy-muted)]">
                  No Hit Dice pools available.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {hitDice.map((pool) => {
                    const selected = Math.min(
                      pool.remaining,
                      spendByDie[pool.die] ?? 0,
                    );
                    return (
                      <div
                        key={pool.die}
                        className="fantasy-card flex items-center justify-between gap-3 rounded-[3px] px-3.5 py-2.5"
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-base font-bold text-[var(--fantasy-gold)]">
                              d{pool.die}
                            </span>
                            <Badge variant="outline">
                              Available: {pool.remaining} / {pool.total}
                            </Badge>
                          </div>
                          <p className="text-xs text-[var(--fantasy-muted)]">
                            Selected to roll: {selected}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            variant="secondary"
                            size="icon"
                            aria-label={`Decrease d${pool.die} count`}
                            disabled={selected <= 0}
                            onClick={() => adjustDieSpend(pool.die, -1, pool.remaining)}
                            className="fantasy-btn-iron"
                          >
                            <Minus className="h-4 w-4" />
                          </Button>
                          <span className="w-8 text-center font-mono text-base font-bold text-foreground">
                            {selected}
                          </span>
                          <Button
                            type="button"
                            variant="secondary"
                            size="icon"
                            aria-label={`Increase d${pool.die} count`}
                            disabled={selected >= pool.remaining}
                            onClick={() => adjustDieSpend(pool.die, 1, pool.remaining)}
                            className="fantasy-btn-iron"
                          >
                            <Plus className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <Button
                type="button"
                disabled={isSubmitting}
                onClick={() => void handleConfirmShortRest()}
                className="fantasy-btn-primary min-h-[48px] w-full gap-2 text-base font-semibold"
              >
                <Dices className="h-5 w-5" />
                <span>
                  {totalSelectedToSpend > 0
                    ? `Take Short Rest (Roll ${totalSelectedToSpend} Hit ${totalSelectedToSpend === 1 ? 'Die' : 'Dice'})`
                    : 'Take Short Rest'}
                </span>
              </Button>

              {shortResult ? (
                <div
                  role="status"
                  className="space-y-2 rounded-[3px] border border-emerald-500/40 bg-emerald-950/40 p-3 text-sm text-emerald-200"
                >
                  <div className="font-semibold">
                    Short Rest complete: +{shortResult.totalHealed} HP
                  </div>
                  {shortResult.rolls.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {shortResult.rolls.map((r, idx) => (
                        <Badge key={`sr-${idx}`} variant="emerald" className="font-mono">
                          d{r.die}({r.rolled}) {r.conMod >= 0 ? `+${r.conMod}` : r.conMod} = +{r.healed}
                        </Badge>
                      ))}
                    </div>
                  ) : null}
                  {shortResult.pactRestored ? (
                    <p className="text-xs text-[var(--fantasy-gold)]">
                      Pact Magic spell slots restored.
                    </p>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : (
            <>
              <div className="fantasy-card space-y-2.5 rounded-[3px] p-3.5 text-sm text-foreground">
                <div className="font-fantasy flex items-center gap-2 font-semibold text-[var(--fantasy-gold)]">
                  <Sparkles className="h-4 w-4" />
                  <span>Long Rest Restores</span>
                </div>
                <ul className="list-disc space-y-1 pl-5 text-xs text-[var(--fantasy-muted)]">
                  <li>Full HP restored to maximum (Temporary HP cleared).</li>
                  <li>All spell slots and Pact Magic slots restored.</li>
                  <li>
                    {edition === '2024' ? (
                      <>
                        All spent Hit Dice recovered: up to{' '}
                        <span className="font-mono font-semibold text-[var(--fantasy-gold)]">
                          {longRestHitDiceRecover}
                        </span>{' '}
                        (2024 rules).
                      </>
                    ) : (
                      <>
                        Half of total Hit Dice recovered: up to{' '}
                        <span className="font-mono font-semibold text-[var(--fantasy-gold)]">
                          {longRestHitDiceRecover}
                        </span>{' '}
                        (minimum 1{canChoose2014RecoveryDice ? '; choose die types below or default largest first' : ''}).
                      </>
                    )}
                  </li>
                  <li>Death Saves reset.</li>
                  {hasResourceful ? (
                    <li className="text-[var(--fantasy-gold)]">
                      Resourceful (2024 Human): Heroic Inspiration granted.
                    </li>
                  ) : null}
                  <li>
                    {exhaustionLevel > 0 ? (
                      <span className="text-[var(--fantasy-gold)]">
                        Exhaustion -1 (current: Lv. {exhaustionLevel}).
                      </span>
                    ) : (
                      'Exhaustion -1 (if any).'
                    )}
                  </li>
                </ul>

                <div className="border-t border-[var(--fantasy-border-outer)]/60 pt-2">
                  <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--fantasy-muted)]">
                    Class Resources Recharged
                  </div>
                  {resources.length > 0 ? (
                    <ul className="space-y-1">
                      {longRestResources.map((res) => (
                        <li
                          key={res.id}
                          className="flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="text-foreground">
                            {res.name}{' '}
                            <span className="text-[var(--fantasy-muted)]">(Long Rest)</span>
                          </span>
                          <Badge variant="default" className="font-mono">
                            {res.unlimited || !Number.isFinite(res.max)
                              ? 'Unlimited'
                              : `${res.remaining}/${res.max} → ${res.max}/${res.max}`}
                          </Badge>
                        </li>
                      ))}
                      {shortRestResources.map((res) => (
                        <li
                          key={res.id}
                          className="flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="text-foreground">
                            {res.name}{' '}
                            <span className="text-[var(--fantasy-muted)]">(Short &amp; Long)</span>
                          </span>
                          <Badge variant="secondary" className="font-mono">
                            {res.unlimited || !Number.isFinite(res.max)
                              ? 'Unlimited'
                              : `${res.remaining}/${res.max} → ${res.max}/${res.max}`}
                          </Badge>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-[var(--fantasy-muted)]">
                      All Short Rest &amp; Long Rest class resources (such as Bardic Inspiration and Universal Speech) are restored.
                    </p>
                  )}
                </div>
              </div>

              {canChoose2014RecoveryDice ? (
                <div className="fantasy-card space-y-2 rounded-[3px] p-3">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-fantasy font-semibold uppercase tracking-wider text-[var(--fantasy-gold)]">
                      Choose Hit Dice to Recover (2014)
                    </span>
                    <Badge variant="outline" className="font-mono">
                      {totalSelectedToRecover} / {longRestHitDiceRecover}
                    </Badge>
                  </div>
                  <div className="space-y-1.5">
                    {spentPools.map((pool) => {
                      const sel = Math.min(pool.used, recoverByDie[pool.die] ?? 0);
                      return (
                        <div
                          key={`rec-${pool.die}`}
                          className="flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="font-mono font-semibold text-foreground">
                            d{pool.die} (spent: {pool.used}/{pool.total})
                          </span>
                          <div className="flex items-center gap-1.5">
                            <Button
                              type="button"
                              variant="secondary"
                              size="icon"
                              aria-label={`Decrease d${pool.die} recovery`}
                              disabled={sel <= 0}
                              onClick={() => adjustDieRecover(pool.die, -1, pool.used)}
                              className="fantasy-btn-iron h-9 w-9"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </Button>
                            <span className="w-6 text-center font-mono font-bold">
                              {sel}
                            </span>
                            <Button
                              type="button"
                              variant="secondary"
                              size="icon"
                              aria-label={`Increase d${pool.die} recovery`}
                              disabled={
                                sel >= pool.used ||
                                totalSelectedToRecover >= longRestHitDiceRecover
                              }
                              onClick={() => adjustDieRecover(pool.die, 1, pool.used)}
                              className="fantasy-btn-iron h-9 w-9"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              <Button
                type="button"
                disabled={isSubmitting}
                onClick={() => void handleConfirmLongRest()}
                className="fantasy-btn-primary min-h-[48px] w-full gap-2 text-base font-semibold"
              >
                <Moon className="h-5 w-5" />
                <span>Take Long Rest</span>
              </Button>

              {longResult ? (
                longResult.blockedReason ? (
                  <div
                    role="alert"
                    className="space-y-1 rounded-[3px] border border-red-500/50 bg-red-950/45 p-3 text-sm text-red-100"
                  >
                    <div className="font-semibold text-red-200">Long Rest unavailable</div>
                    <p className="text-xs text-red-100/85">{longResult.blockedReason}</p>
                  </div>
                ) : (
                  <div
                    role="status"
                    className="space-y-1 rounded-[3px] border border-[var(--fantasy-accent)]/50 bg-[var(--fantasy-accent)]/15 p-3 text-sm text-[var(--fantasy-gold)]"
                  >
                    <div className="font-semibold">Long Rest complete</div>
                    <p className="text-xs text-foreground/90">
                      HP restored: +{longResult.hpRestored} • Hit Dice: +
                      {longResult.hitDiceRestored}
                      {longResult.exhaustionReduced ? ' • Exhaustion -1' : ''}
                      {longResult.heroicInspirationGranted ? ' • Heroic Inspiration gained' : ''}
                    </p>
                  </div>
                )
              ) : null}
            </>
          )}
        </DrawerBody>
      </DrawerContent>
    </Drawer>
  );
}
