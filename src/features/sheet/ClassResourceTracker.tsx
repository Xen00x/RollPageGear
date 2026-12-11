import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import type { ComputedResource } from '@/engine/modifierPipeline';
import { cn } from '@/lib/utils';

export interface ClassResourceTrackerProps {
  resources: ComputedResource[];
  keyPrefix: string;
  onTogglePip?: (resourceId: string, pipIndex: number, max: number) => void | Promise<void>;
  onAdjustRemaining?: (resourceId: string, delta: number, max: number) => void | Promise<void>;
}

const ORB_MAX_THRESHOLD = 10;

export function ClassResourceTracker({
  resources,
  keyPrefix,
  onTogglePip,
  onAdjustRemaining,
}: ClassResourceTrackerProps): React.JSX.Element | null {
  if (resources.length === 0) return null;

  return (
    <section aria-label="Class Resources" className="space-y-2">
      <h3 className="font-fantasy px-0.5 text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
        Class Resources
      </h3>
      <div className="fantasy-card divide-y divide-[var(--fantasy-border-outer)]/60 rounded-[3px]">
        {resources.map((res) => {
          const useStepper = res.max > ORB_MAX_THRESHOLD;
          const rechargeLabel =
            res.recharge === 'short'
              ? res.shortRestRecover !== undefined
                ? `+${res.shortRestRecover} / Short Rest`
                : 'Short Rest'
              : 'Long Rest';

          return (
            <div
              key={`${keyPrefix}-${res.id}`}
              className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-fantasy text-sm font-bold text-foreground">
                    {res.name}
                    {res.die ? (
                      <span className="ml-1.5 text-[var(--fantasy-gold)]">
                        · {res.die}
                      </span>
                    ) : null}
                  </span>
                  <Badge variant="outline" className="text-[10px]">
                    {rechargeLabel}
                  </Badge>
                </div>
                <p className="text-[11px] text-[var(--fantasy-muted)]">
                  {res.unlimited
                    ? `${res.sourceLabel} (Unlimited)`
                    : `${res.sourceLabel} (${res.remaining}/${res.max} remaining)`}
                </p>
              </div>

              {res.unlimited ? (
                <Badge variant="edition2024" className="font-mono text-xs">
                  ∞ Unlimited
                </Badge>
              ) : useStepper ? (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={res.remaining <= 0}
                    onClick={() => void onAdjustRemaining?.(res.id, -5, res.max)}
                    className="fantasy-btn-iron inline-flex min-h-[44px] min-w-[40px] items-center justify-center rounded-[2px] px-2 font-mono text-xs font-bold disabled:opacity-40 touch-manipulation"
                  >
                    -5
                    <span className="sr-only"> {res.name}</span>
                  </button>
                  <button
                    type="button"
                    disabled={res.remaining <= 0}
                    onClick={() => void onAdjustRemaining?.(res.id, -1, res.max)}
                    className="fantasy-btn-iron inline-flex min-h-[44px] min-w-[40px] items-center justify-center rounded-[2px] px-2 font-mono text-xs font-bold disabled:opacity-40 touch-manipulation"
                  >
                    -1
                    <span className="sr-only"> {res.name}</span>
                  </button>
                  <span className="min-w-[58px] text-center font-mono text-sm font-bold tabular-nums text-[var(--fantasy-gold)]">
                    {res.remaining} / {res.max}
                  </span>
                  <button
                    type="button"
                    disabled={res.remaining >= res.max}
                    onClick={() => void onAdjustRemaining?.(res.id, 1, res.max)}
                    className="fantasy-btn-iron inline-flex min-h-[44px] min-w-[40px] items-center justify-center rounded-[2px] px-2 font-mono text-xs font-bold disabled:opacity-40 touch-manipulation"
                  >
                    +1
                    <span className="sr-only"> {res.name}</span>
                  </button>
                  <button
                    type="button"
                    disabled={res.remaining >= res.max}
                    onClick={() => void onAdjustRemaining?.(res.id, 5, res.max)}
                    className="fantasy-btn-iron inline-flex min-h-[44px] min-w-[40px] items-center justify-center rounded-[2px] px-2 font-mono text-xs font-bold disabled:opacity-40 touch-manipulation"
                  >
                    +5
                    <span className="sr-only"> {res.name}</span>
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-0.5">
                  {Array.from({ length: res.max }).map((_, idx) => {
                    const isUsed = idx >= res.remaining;
                    return (
                      <button
                        key={`${keyPrefix}-${res.id}-pip-${idx}`}
                        type="button"
                        aria-label={`${res.name} use ${idx + 1} of ${res.max}: ${isUsed ? 'expended' : 'available'}`}
                        aria-pressed={!isUsed}
                        onClick={() => void onTogglePip?.(res.id, idx, res.max)}
                        className="flex h-11 w-9 items-center justify-center rounded-[2px] transition-transform active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)] touch-manipulation"
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            'fantasy-orb h-[22px] w-[22px]',
                            isUsed ? 'fantasy-orb-empty' : 'fantasy-orb-filled',
                          )}
                        />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
