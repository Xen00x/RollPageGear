import * as React from 'react';
import type { AdvantageMode } from '@/features/dice/diceEngine';
import { useRollStore } from '@/features/dice/rollStore';
import { cn } from '@/lib/utils';

const MODES: ReadonlyArray<{ mode: AdvantageMode; short: string; label: string }> = [
  { mode: 'normal', short: 'Norm', label: 'Normal d20 roll' },
  { mode: 'advantage', short: 'Adv', label: 'Advantage for next d20 roll' },
  { mode: 'disadvantage', short: 'Dis', label: 'Disadvantage for next d20 roll' },
];

export function QuickRollModeToggle({
  className,
}: {
  className?: string;
}): React.JSX.Element {
  const advantageMode = useRollStore((s) => s.advantageMode);
  const advantageOneShot = useRollStore((s) => s.advantageOneShot);
  const setAdvantageMode = useRollStore((s) => s.setAdvantageMode);

  return (
    <div
      role="group"
      aria-label="Quick d20 Roll Mode"
      className={cn(
        'inline-flex items-center rounded-[2px] border border-[var(--fantasy-border-outer)] bg-black/40 p-0.5',
        className,
      )}
    >
      {MODES.map(({ mode, short, label }) => {
        const active = advantageMode === mode;
        return (
          <button
            key={mode}
            type="button"
            aria-pressed={active}
            aria-label={label}
            title={mode === 'normal' ? 'Normal rolls' : `${label} (auto-resets after roll)`}
            onClick={() =>
              setAdvantageMode(mode, { oneShot: mode !== 'normal' })
            }
            className={cn(
              'font-fantasy min-h-[32px] rounded-[2px] border px-2 text-[10px] font-bold uppercase tracking-wider transition-colors touch-manipulation',
              active
                ? mode === 'advantage'
                  ? 'border-emerald-500/70 bg-emerald-950/80 text-emerald-200'
                  : mode === 'disadvantage'
                    ? 'border-red-500/70 bg-red-950/80 text-red-200'
                    : 'border-[var(--fantasy-accent)] bg-[var(--fantasy-btn-mid)] text-[var(--fantasy-btn-text)]'
                : 'border-transparent text-[var(--fantasy-muted)] hover:text-foreground',
            )}
          >
            {short}
            {active && mode !== 'normal' && advantageOneShot ? ' 1×' : ''}
          </button>
        );
      })}
    </div>
  );
}
