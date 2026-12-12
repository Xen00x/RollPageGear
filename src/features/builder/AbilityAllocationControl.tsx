import { Minus, Plus, RotateCcw } from 'lucide-react';
import { ABILITY_KEYS, type AbilityKey } from '@/db/schemas';
import { ABILITY_LABELS } from '@/engine/constants';
import { validateAbilityBonusAllocation } from '@/features/builder/builderEngine';
import { cn } from '@/lib/utils';

export interface AbilityAllocationControlProps {
  tokens: string[];
  onChange: (tokens: string[]) => void;
  allowedOptions?: AbilityKey[];
  requiredPoints?: number;
  maxPerAbility?: number;
  title?: string;
  subtitle?: string;
}

const ABILITY_KEY_SET = new Set<string>(ABILITY_KEYS);

function parseTokensToMap(tokens: string[]): Record<AbilityKey, number> {
  const counts: Record<AbilityKey, number> = {
    str: 0,
    dex: 0,
    con: 0,
    int: 0,
    wis: 0,
    cha: 0,
  };

  for (const rawToken of tokens) {
    const token = rawToken.trim();
    const colonIdx = token.indexOf(':');
    if (colonIdx === -1) continue;
    const ability = token.slice(0, colonIdx).trim();
    const amount = Number(token.slice(colonIdx + 1).trim());
    if (ABILITY_KEY_SET.has(ability) && Number.isFinite(amount) && amount > 0) {
      const key = ability as AbilityKey;
      counts[key] += Math.floor(amount);
    }
  }

  return counts;
}

function serializeMapToTokens(
  counts: Record<AbilityKey, number>,
  order: readonly AbilityKey[],
): string[] {
  const next: string[] = [];
  for (const key of order) {
    const val = counts[key];
    if (val > 0) {
      next.push(`${key}:+${val}`);
    }
  }
  return next;
}

/**
 * Mobile touch-friendly widget (>= 44px touch targets) for allocating ability score bonuses
 * such as 2024 Background (+2/+1 or +1/+1/+1), 2014 flexible origin rules, or ASI (+2 / +1/+1).
 */
export function AbilityAllocationControl({
  tokens,
  onChange,
  allowedOptions,
  requiredPoints = 3,
  maxPerAbility: maxPerAbilityProp,
  title,
  subtitle,
}: AbilityAllocationControlProps) {
  const options: AbilityKey[] =
    allowedOptions && allowedOptions.length > 0 ? allowedOptions : [...ABILITY_KEYS];

  const counts = parseTokensToMap(tokens);
  const maxPerAbility =
    maxPerAbilityProp !== undefined
      ? Math.max(1, maxPerAbilityProp)
      : Math.min(2, Math.max(1, requiredPoints));
  const totalSpent = options.reduce((sum, key) => sum + counts[key], 0);
  const remaining = Math.max(0, requiredPoints - totalSpent);
  const validation = validateAbilityBonusAllocation(
    tokens,
    options,
    requiredPoints,
    maxPerAbility,
  );

  const updateAbility = (key: AbilityKey, nextValue: number) => {
    const clamped = Math.max(0, Math.min(maxPerAbility, nextValue));
    const otherSpent = totalSpent - counts[key];
    if (otherSpent + clamped > requiredPoints) return;

    const nextCounts: Record<AbilityKey, number> = {
      ...counts,
      [key]: clamped,
    };
    onChange(serializeMapToTokens(nextCounts, options));
  };

  const applyPresetTwoOne = () => {
    const first = options[0];
    const second = options[1];
    if (!first || !second) return;
    onChange([`${first}:+2`, `${second}:+1`]);
  };

  const applyPresetThreeOnes = () => {
    const first = options[0];
    const second = options[1];
    const third = options[2];
    if (!first || !second || !third) return;
    onChange([`${first}:+1`, `${second}:+1`, `${third}:+1`]);
  };

  const applyPresetSingleTwo = () => {
    const first = options[0];
    if (!first) return;
    onChange([`${first}:+2`]);
  };

  const applyPresetTwoOnes = () => {
    const first = options[0];
    const second = options[1];
    if (!first || !second) return;
    onChange([`${first}:+1`, `${second}:+1`]);
  };

  const handleReset = () => {
    onChange([]);
  };

  return (
    <div className="fantasy-card space-y-3 rounded-[3px] p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          {title && <h4 className="font-fantasy text-sm font-semibold text-[var(--fantasy-gold)]">{title}</h4>}
          {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        <span
          className={cn(
            'inline-flex min-h-[28px] items-center rounded-[2px] border border-current/25 px-2.5 py-0.5 text-xs font-semibold',
            validation.valid
              ? 'bg-emerald-500/15 text-emerald-300'
              : 'bg-amber-500/15 text-amber-300',
          )}
        >
          Remaining: {remaining} / {requiredPoints}
        </span>
      </div>

      <div className="flex flex-wrap gap-2">
        {requiredPoints === 3 && options.length >= 2 && (
          <button
            type="button"
            onClick={applyPresetTwoOne}
            className="fantasy-btn-iron inline-flex min-h-[44px] items-center px-3 text-xs transition-all"
          >
            +2 / +1
          </button>
        )}
        {requiredPoints === 3 && options.length >= 3 && (
          <button
            type="button"
            onClick={applyPresetThreeOnes}
            className="fantasy-btn-iron inline-flex min-h-[44px] items-center px-3 text-xs transition-all"
          >
            +1 / +1 / +1
          </button>
        )}
        {requiredPoints === 2 && maxPerAbility >= 2 && options.length >= 1 && (
          <button
            type="button"
            onClick={applyPresetSingleTwo}
            className="fantasy-btn-iron inline-flex min-h-[44px] items-center px-3 text-xs transition-all"
          >
            +2
          </button>
        )}
        {requiredPoints === 2 && options.length >= 2 && (
          <button
            type="button"
            onClick={applyPresetTwoOnes}
            className="fantasy-btn-iron inline-flex min-h-[44px] items-center px-3 text-xs transition-all"
          >
            +1 / +1
          </button>
        )}
        {totalSpent > 0 && (
          <button
            type="button"
            onClick={handleReset}
            className="fantasy-btn-iron inline-flex min-h-[44px] items-center gap-1.5 px-3 text-xs transition-all"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
        )}
      </div>

      <div className="space-y-2">
        {options.map((ability) => {
          const current = counts[ability];
          const canDecrement = current > 0;
          const canIncrement = current < maxPerAbility && totalSpent < requiredPoints;
          const canSetTwo =
            maxPerAbility >= 2 &&
            current !== 2 &&
            totalSpent - current + 2 <= requiredPoints;

          return (
            <div
              key={ability}
              className="flex items-center justify-between gap-2 rounded-[2px] border border-[var(--fantasy-border-outer)]/70 bg-background/50 px-3 py-1.5"
            >
              <div className="min-w-0">
                <div className="text-sm font-medium text-foreground">
                  {ABILITY_LABELS[ability]}
                </div>
                <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
                  {ability}
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => updateAbility(ability, current - 1)}
                  disabled={!canDecrement}
                  aria-label={`Decrease ${ABILITY_LABELS[ability]}`}
                  className="fantasy-btn-iron inline-flex h-11 min-h-[44px] w-11 min-w-[44px] items-center justify-center transition-all disabled:pointer-events-none disabled:opacity-40"
                >
                  <Minus className="h-4 w-4" />
                </button>

                <span
                  className={cn(
                    'inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[2px] px-2 text-sm font-bold tabular-nums',
                    current > 0
                      ? 'bg-primary/15 text-primary'
                      : 'bg-muted/40 text-muted-foreground',
                  )}
                >
                  +{current}
                </span>

                <button
                  type="button"
                  onClick={() => updateAbility(ability, current + 1)}
                  disabled={!canIncrement}
                  aria-label={`Increase ${ABILITY_LABELS[ability]}`}
                  className="fantasy-btn-iron inline-flex h-11 min-h-[44px] w-11 min-w-[44px] items-center justify-center transition-all disabled:pointer-events-none disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" />
                </button>

                {maxPerAbility >= 2 && (
                  <button
                    type="button"
                    onClick={() => updateAbility(ability, 2)}
                    disabled={!canSetTwo}
                    aria-label={`Set +2 for ${ABILITY_LABELS[ability]}`}
                    className="fantasy-btn-iron inline-flex h-11 min-h-[44px] min-w-[44px] items-center justify-center px-2 text-xs transition-all disabled:pointer-events-none disabled:opacity-40"
                  >
                    +2
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {!validation.valid && validation.error && tokens.length > 0 && (
        <p className="text-xs text-amber-300">{validation.error}</p>
      )}
    </div>
  );
}
