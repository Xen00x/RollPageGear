import * as React from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Dices, RotateCcw, Trash2, X } from 'lucide-react';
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
import { type RollHistoryRecord } from '@/db/schemas';
import { userDb } from '@/db/userDb';
import { type AdvantageMode, type DiceRollResult } from '@/features/dice/diceEngine';
import { useRollStore } from '@/features/dice/rollStore';
import { cn } from '@/lib/utils';

const QUICK_DICE = [4, 6, 8, 10, 12, 20, 100] as const;

const ADVANTAGE_OPTIONS: ReadonlyArray<{
  mode: AdvantageMode;
  label: string;
}> = [
  { mode: 'normal', label: 'Normal' },
  { mode: 'advantage', label: 'Adv' },
  { mode: 'disadvantage', label: 'Disadv' },
];

function formatHistoryTime(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function SpotlightBreakdown({ roll }: { roll: DiceRollResult }): React.JSX.Element {
  if (roll.terms.length === 0) {
    return <span className="text-sm text-foreground/90">Modifier: {roll.modifier}</span>;
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs text-foreground/90">
      {roll.terms.map((term, termIdx) => {
        const prefix = term.sign === -1 ? '−' : termIdx > 0 ? '+' : '';
        return (
          <span
            key={`${termIdx}-${term.sides}`}
            className="inline-flex items-center gap-1 rounded-md border border-[var(--fantasy-border-outer)] bg-black/40 px-2 py-0.5 font-mono"
          >
            {prefix ? <span className="text-[var(--fantasy-muted)]">{prefix}</span> : null}
            <span className="text-[var(--fantasy-muted)]">
              {term.count}d{term.sides}:
            </span>
            {term.keptRolls.map((val, idx) => (
              <span
                key={`kept-${idx}`}
                className={cn(
                  'font-semibold',
                  term.sides === 20 && val === 20
                    ? 'text-[var(--fantasy-gold)]'
                    : term.sides === 20 && val === 1
                      ? 'text-red-400'
                      : 'text-foreground',
                )}
              >
                {val}
                {idx < term.keptRolls.length - 1 || term.droppedRolls.length > 0 ? ',' : ''}
              </span>
            ))}
            {term.droppedRolls.map((val, idx) => (
              <span key={`drop-${idx}`} className="text-[var(--fantasy-muted)]/60 line-through">
                {val}
                {idx < term.droppedRolls.length - 1 ? ',' : ''}
              </span>
            ))}
          </span>
        );
      })}
      {roll.modifier !== 0 ? (
        <span className="rounded-md border border-[var(--fantasy-border-outer)] bg-black/40 px-2 py-0.5 font-mono text-foreground">
          {roll.modifier > 0 ? `+${roll.modifier}` : `${roll.modifier}`}
        </span>
      ) : null}
    </div>
  );
}

function useIsDesktopViewport(): boolean {
  const [isDesktop, setIsDesktop] = React.useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(min-width: 768px)').matches;
  });

  React.useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = (event: MediaQueryListEvent): void => {
      setIsDesktop(event.matches);
    };
    setIsDesktop(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    return undefined;
  }, []);

  return isDesktop;
}

export function DiceTraySheet(): React.JSX.Element {
  const isDesktop = useIsDesktopViewport();
  const isTrayOpen = useRollStore((s) => s.isTrayOpen);
  const setTrayOpen = useRollStore((s) => s.setTrayOpen);
  const advantageMode = useRollStore((s) => s.advantageMode);
  const setAdvantageMode = useRollStore((s) => s.setAdvantageMode);
  const lastRoll = useRollStore((s) => s.lastRoll);
  const rollFormulaAction = useRollStore((s) => s.rollFormulaAction);
  const rollCheckAction = useRollStore((s) => s.rollCheckAction);
  const rerollLastAction = useRollStore((s) => s.rerollLastAction);

  const [formulaInput, setFormulaInput] = React.useState('1d20+5');
  const [formulaError, setFormulaError] = React.useState<string | null>(null);

  const history = useLiveQuery(
    async (): Promise<RollHistoryRecord[]> => {
      try {
        return await userDb.rollHistory.orderBy('timestamp').reverse().limit(30).toArray();
      } catch {
        return [];
      }
    },
    [],
    [] as RollHistoryRecord[],
  );

  const handleQuickDie = (sides: (typeof QUICK_DICE)[number]): void => {
    setFormulaError(null);
    if (sides === 20) {
      rollCheckAction({ label: 'd20', bonus: 0 });
      return;
    }
    rollFormulaAction({ label: `d${sides}`, formula: `1d${sides}` });
  };

  const handleSubmitFormula = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    try {
      rollFormulaAction({
        label: formulaInput.trim() || 'Roll',
        formula: formulaInput,
      });
      setFormulaError(null);
    } catch (error) {
      setFormulaError(
        error instanceof Error ? error.message : 'Invalid dice formula.',
      );
    }
  };

  const handleRerollLast = (): void => {
    if (!lastRoll) return;
    setFormulaError(null);
    rerollLastAction();
  };

  const handleClearHistory = (): void => {
    void userDb.rollHistory.clear().catch((error: unknown) => {
      if (typeof console !== 'undefined' && typeof console.warn === 'function') {
        console.warn('Unable to clear rollHistory:', error);
      }
    });
  };

  const drawerDirection = isDesktop ? 'right' : 'bottom';

  return (
    <Drawer
      key={drawerDirection}
      direction={drawerDirection}
      open={isTrayOpen}
      onOpenChange={setTrayOpen}
    >
      <DrawerContent>
        <DrawerHeader>
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[2px] border border-[var(--fantasy-accent)]/60 bg-[var(--fantasy-accent-glow)] text-[var(--fantasy-gold)]">
                <Dices className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <DrawerTitle>Dice Tray</DrawerTitle>
                <DrawerDescription>
                  Unbiased Cryptographic RNG (Web Crypto API)
                </DrawerDescription>
              </div>
            </div>

            <DrawerClose asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close Dice Tray"
                className="min-h-[44px] min-w-[44px] shrink-0 text-[var(--fantasy-muted)] hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </Button>
            </DrawerClose>
          </div>
        </DrawerHeader>

        <DrawerBody className="space-y-4">
          {/* Advantage Mode Segmented Control */}
          <section aria-label="d20 Roll Mode">
            <div
              role="radiogroup"
              aria-label="Advantage Mode for d20"
              className="grid grid-cols-3 gap-1 rounded-[3px] border border-[var(--fantasy-border-outer)] bg-black/40 p-1"
            >
              {ADVANTAGE_OPTIONS.map(({ mode, label }) => {
                const selected = advantageMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setAdvantageMode(mode)}
                    className={cn(
                      'font-fantasy min-h-[44px] rounded-[2px] border px-2 text-xs font-semibold uppercase tracking-wider transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)] touch-manipulation',
                      selected
                        ? mode === 'advantage'
                          ? 'border-emerald-500/60 bg-emerald-950/80 text-emerald-200'
                          : mode === 'disadvantage'
                            ? 'border-red-500/60 bg-red-950/80 text-red-200'
                            : 'border-[var(--fantasy-accent)] bg-[var(--fantasy-btn-mid)] text-[var(--fantasy-btn-text)]'
                        : 'border-transparent text-[var(--fantasy-muted)] hover:bg-white/5 hover:text-foreground',
                    )}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Latest Roll Spotlight */}
          {lastRoll ? (
            <section
              aria-label="Latest Roll"
              className={cn(
                'fantasy-card rounded-[3px] p-3.5 transition-all',
                lastRoll.isCrit
                  ? 'border-[var(--fantasy-gold)] shadow-[0_0_24px_var(--fantasy-accent-glow)]'
                  : lastRoll.isFumble
                    ? 'border-red-500/75 shadow-[0_0_24px_rgba(185,43,39,0.28)]'
                    : '',
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-fantasy truncate text-sm font-bold text-[var(--fantasy-gold)]">
                      {lastRoll.label}
                    </span>
                    <Badge variant="outline" className="font-mono text-[11px]">
                      {lastRoll.formula}
                    </Badge>
                    {lastRoll.advantageMode === 'advantage' ? (
                      <Badge variant="emerald">Adv</Badge>
                    ) : lastRoll.advantageMode === 'disadvantage' ? (
                      <Badge variant="destructive">Disadv</Badge>
                    ) : null}
                    {lastRoll.minRollApplied ? (
                      <Badge variant="default">Min 10 Applied</Badge>
                    ) : null}
                  </div>
                  <SpotlightBreakdown roll={lastRoll} />
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <div className="text-right">
                    <div
                      className={cn(
                        'font-fantasy text-3xl font-extrabold leading-none tabular-nums',
                        lastRoll.isCrit
                          ? 'text-[var(--fantasy-gold)]'
                          : lastRoll.isFumble
                            ? 'text-red-400'
                            : 'text-foreground',
                      )}
                    >
                      {lastRoll.total}
                    </div>
                    {lastRoll.isCrit ? (
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--fantasy-gold)]">
                        {lastRoll.rawD20 !== undefined && lastRoll.rawD20 < 20
                          ? `Critical (${lastRoll.rawD20})!`
                          : 'Natural 20!'}
                      </span>
                    ) : lastRoll.isFumble ? (
                      <span className="text-[10px] font-bold uppercase tracking-wider text-red-400">
                        Critical Fail
                      </span>
                    ) : null}
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={handleRerollLast}
                    aria-label="Reroll last roll"
                    title="Reroll"
                  >
                    <RotateCcw className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </section>
          ) : null}

          {/* Quick Dice Grid */}
          <section aria-label="Quick Dice" className="space-y-2">
            <h3 className="font-fantasy text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
              Quick Dice
            </h3>
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
              {QUICK_DICE.map((sides) => (
                <button
                  key={sides}
                  type="button"
                  onClick={() => handleQuickDie(sides)}
                  className={cn(
                    'min-h-[44px] rounded-[2px] text-sm font-bold transition-all active:scale-[0.97]',
                    sides === 20 ? 'fantasy-btn-primary' : 'fantasy-btn-iron',
                  )}
                >
                  d{sides}
                </button>
              ))}
            </div>
          </section>

          {/* Custom Formula Input */}
          <section aria-label="Custom Formula" className="space-y-1.5">
            <h3 className="font-fantasy text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
              Custom Formula
            </h3>
            <form onSubmit={handleSubmitFormula} className="flex items-center gap-2">
              <Input
                type="text"
                value={formulaInput}
                onChange={(e) => {
                  setFormulaInput(e.target.value);
                  if (formulaError) {
                    setFormulaError(null);
                  }
                }}
                placeholder="e.g. 2d6+4, 4d6kh3, 1d8+1d6"
                aria-label="Custom Formula"
                aria-invalid={formulaError !== null}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="flex-1 font-mono text-base"
              />
              <Button type="submit" className="fantasy-btn-primary min-h-[44px] shrink-0 px-4 font-semibold">
                Roll
              </Button>
            </form>
            {formulaError ? (
              <p role="alert" className="text-xs text-red-400">
                {formulaError}
              </p>
            ) : null}
          </section>

          {/* Recent Rolls */}
          <section aria-label="Recent Rolls" className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-fantasy text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
                Recent Rolls ({history.length})
              </h3>
              {history.length > 0 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleClearHistory}
                  className="min-h-[44px] gap-1.5 px-2.5 text-xs text-[var(--fantasy-muted)] hover:text-red-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear</span>
                </Button>
              ) : null}
            </div>

            {history.length === 0 ? (
              <p className="rounded-[3px] border border-dashed border-[var(--fantasy-border-outer)] px-3 py-4 text-center text-xs text-[var(--fantasy-muted)]">
                No rolls yet. Tap a die or enter a custom formula.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {history.map((item, idx) => (
                  <li key={item.id ?? `${item.timestamp}-${idx}`}>
                    <button
                      type="button"
                      onClick={() => {
                        setFormulaError(null);
                        rollFormulaAction({
                          label: item.label,
                          formula: item.formula,
                          characterId: item.characterId,
                        });
                      }}
                      className={cn(
                        'fantasy-card flex min-h-[44px] w-full items-center justify-between gap-3 rounded-[3px] px-3 py-2 text-left transition-all hover:border-[var(--fantasy-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)]',
                        item.isCrit
                          ? 'border-[var(--fantasy-gold)]/70'
                          : item.isFumble
                            ? 'border-red-500/60'
                            : '',
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-foreground">
                            {item.label}
                          </span>
                          <span className="shrink-0 font-mono text-xs text-[var(--fantasy-muted)]">
                            {item.formula}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[var(--fantasy-muted)]">
                          <span className="truncate font-mono">
                            [{item.rolls.join(', ')}]
                            {item.modifier !== 0
                              ? item.modifier > 0
                                ? ` + ${item.modifier}`
                                : ` − ${Math.abs(item.modifier)}`
                              : ''}
                          </span>
                          <span className="shrink-0 opacity-75">
                            {formatHistoryTime(item.timestamp)}
                          </span>
                        </div>
                      </div>

                      <span
                        className={cn(
                          'font-fantasy shrink-0 text-lg font-bold tabular-nums',
                          item.isCrit
                            ? 'text-[var(--fantasy-gold)]'
                            : item.isFumble
                              ? 'text-red-400'
                              : 'text-foreground',
                        )}
                      >
                        {item.total}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </DrawerBody>
      </DrawerContent>
    </Drawer>
  );
}
