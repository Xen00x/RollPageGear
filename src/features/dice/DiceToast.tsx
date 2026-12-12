import * as React from 'react';
import { Dices, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type { DiceRollResult } from '@/features/dice/diceEngine';
import { useRollStore } from '@/features/dice/rollStore';

const MAX_VISIBLE_DICE_PER_TERM = 12;

function formatRollDiceParts(result: DiceRollResult): React.ReactNode {
  if (result.terms.length === 0) {
    return <span>{result.modifier}</span>;
  }

  return (
    <span className="inline-flex max-w-full flex-wrap items-center gap-1 overflow-hidden">
      {result.terms.map((term, termIdx) => {
        const prefix = term.sign === -1 ? '−' : termIdx > 0 ? '+' : '';
        const visibleKept = term.keptRolls.slice(0, MAX_VISIBLE_DICE_PER_TERM);
        const hiddenKept = Math.max(0, term.keptRolls.length - visibleKept.length);
        const remainingSlots = Math.max(0, MAX_VISIBLE_DICE_PER_TERM - visibleKept.length);
        const visibleDropped = term.droppedRolls.slice(0, remainingSlots);
        const hiddenDropped = Math.max(0, term.droppedRolls.length - visibleDropped.length);
        const totalHidden = hiddenKept + hiddenDropped;

        return (
          <span
            key={`${termIdx}-${term.sides}`}
            className="inline-flex flex-wrap items-center gap-0.5"
          >
            {prefix ? <span className="text-[var(--fantasy-muted)]">{prefix}</span> : null}
            <span className="text-[var(--fantasy-muted)]">[</span>
            {visibleKept.map((val, idx) => (
              <React.Fragment key={`k-${idx}`}>
                {idx > 0 ? <span className="text-[var(--fantasy-muted)]">,</span> : null}
                <span className="font-semibold text-foreground">{val}</span>
              </React.Fragment>
            ))}
            {visibleDropped.map((val, idx) => (
              <React.Fragment key={`d-${idx}`}>
                <span className="text-[var(--fantasy-muted)]">,</span>
                <span className="text-[var(--fantasy-muted)]/60 line-through">{val}</span>
              </React.Fragment>
            ))}
            {totalHidden > 0 ? (
              <span className="ml-0.5 text-[var(--fantasy-muted)]">
                … +{totalHidden} more
              </span>
            ) : null}
            <span className="text-[var(--fantasy-muted)]">]</span>
          </span>
        );
      })}
      {result.modifier !== 0 ? (
        <span className="text-foreground/90">
          {result.modifier > 0 ? `+ ${result.modifier}` : `− ${Math.abs(result.modifier)}`}
        </span>
      ) : null}
    </span>
  );
}

export function DiceToast(): React.JSX.Element | null {
  const lastRoll = useRollStore((s) => s.lastRoll);
  const toastVisible = useRollStore((s) => s.toastVisible);
  const isTrayOpen = useRollStore((s) => s.isTrayOpen);
  const setTrayOpen = useRollStore((s) => s.setTrayOpen);
  const dismissToast = useRollStore((s) => s.dismissToast);
  const setDiceToastHeight = useRollStore((s) => s.setDiceToastHeight);
  const cardRef = React.useRef<HTMLDivElement | null>(null);
  const isVisible = Boolean(toastVisible && lastRoll && !isTrayOpen);

  React.useLayoutEffect(() => {
    if (!isVisible || !cardRef.current) {
      setDiceToastHeight(0);
      return;
    }
    const el = cardRef.current;
    const measure = (): void => {
      setDiceToastHeight(el.getBoundingClientRect().height);
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(measure);
      observer.observe(el);
      return () => {
        observer.disconnect();
        setDiceToastHeight(0);
      };
    }
    return () => {
      setDiceToastHeight(0);
    };
  }, [isVisible, lastRoll, setDiceToastHeight]);

  if (!isVisible || !lastRoll) {
    return null;
  }

  const handleOpenTray = (): void => {
    dismissToast();
    setTrayOpen(true);
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none absolute inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-md px-3 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] lg:inset-x-auto lg:bottom-5 lg:right-6 lg:mx-0 lg:w-96 lg:max-w-none lg:px-0"
    >
      <div
        ref={cardRef}
        className={cn(
          'fantasy-card pointer-events-auto flex items-center gap-2 rounded-[3px] p-2 pl-3 backdrop-blur-md transition-all',
          lastRoll.isCrit
            ? 'border-[var(--fantasy-gold)] shadow-[0_0_24px_var(--fantasy-accent-glow)]'
            : lastRoll.isFumble
              ? 'border-red-500/80 shadow-[0_0_24px_rgba(185,43,39,0.38)]'
              : 'shadow-xl shadow-black/60',
        )}
      >
        <button
          type="button"
          onClick={handleOpenTray}
          aria-label={`Open Dice Tray: ${lastRoll.label}, total ${lastRoll.total}`}
          className="flex min-h-[44px] min-w-0 flex-1 items-center justify-between gap-3 rounded-[2px] px-1 py-0.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)]"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <div
              className={cn(
                'flex h-9 w-9 shrink-0 items-center justify-center rounded-[2px] border',
                lastRoll.isCrit
                  ? 'border-[var(--fantasy-gold)]/70 bg-[var(--fantasy-accent-glow)] text-[var(--fantasy-gold)]'
                  : lastRoll.isFumble
                    ? 'border-red-500/50 bg-red-950/50 text-red-300'
                    : 'border-[var(--fantasy-border-outer)] bg-black/35 text-[var(--fantasy-gold)]',
              )}
            >
              <Dices className="h-4 w-4" />
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-fantasy truncate text-sm font-bold text-[var(--fantasy-gold)]">
                  {lastRoll.label}
                </span>
                {lastRoll.advantageMode === 'advantage' ? (
                  <Badge variant="emerald" className="shrink-0 px-1.5 py-0 text-[10px]">
                    Adv
                  </Badge>
                ) : lastRoll.advantageMode === 'disadvantage' ? (
                  <Badge variant="destructive" className="shrink-0 px-1.5 py-0 text-[10px]">
                    Disadv
                  </Badge>
                ) : null}
                {lastRoll.minRollApplied ? (
                  <Badge variant="default" className="shrink-0 px-1.5 py-0 text-[10px]">
                    Min 10 Applied
                  </Badge>
                ) : null}
              </div>

              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--fantasy-muted)]">
                <span className="font-mono text-foreground/85">{lastRoll.formula}</span>
                <span>•</span>
                {formatRollDiceParts(lastRoll)}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-end">
            <span
              className={cn(
                'font-fantasy text-2xl font-extrabold leading-none tabular-nums',
                lastRoll.isCrit
                  ? 'text-[var(--fantasy-gold)] drop-shadow-[0_0_10px_var(--fantasy-accent-glow)]'
                  : lastRoll.isFumble
                    ? 'text-red-400 drop-shadow-[0_0_10px_rgba(239,68,68,0.5)]'
                    : 'text-foreground',
              )}
            >
              {lastRoll.total}
            </span>
            {lastRoll.isCrit ? (
              <span className="mt-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--fantasy-gold)]">
                {lastRoll.rawD20 !== undefined && lastRoll.rawD20 < 20
                  ? `Critical (${lastRoll.rawD20})!`
                  : 'Natural 20!'}
              </span>
            ) : lastRoll.isFumble ? (
              <span className="mt-0.5 text-[10px] font-bold uppercase tracking-wider text-red-400">
                Critical Fail
              </span>
            ) : null}
          </div>
        </button>

        <button
          type="button"
          onClick={dismissToast}
          aria-label="Dismiss roll notification"
          className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[2px] text-[var(--fantasy-muted)] transition-colors hover:bg-white/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
