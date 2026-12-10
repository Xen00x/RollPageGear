import * as React from 'react';
import { Info, Minus, Plus, X } from 'lucide-react';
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
import { cn } from '@/lib/utils';
import { useAppStore } from '@/store/appStore';

export interface ConditionsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  edition: Edition;
  activeConditions: string[];
  exhaustionLevel: number;
  onToggleCondition: (conditionKey: string) => Promise<void> | void;
  onSetExhaustionLevel: (level: number) => Promise<void> | void;
  onOpenConditionRule?: (conditionName: string) => void;
}

interface ConditionDefinition {
  key: string;
  name: string;
}

const STANDARD_CONDITIONS: readonly ConditionDefinition[] = [
  { key: 'blinded', name: 'Blinded' },
  { key: 'charmed', name: 'Charmed' },
  { key: 'deafened', name: 'Deafened' },
  { key: 'frightened', name: 'Frightened' },
  { key: 'grappled', name: 'Grappled' },
  { key: 'incapacitated', name: 'Incapacitated' },
  { key: 'invisible', name: 'Invisible' },
  { key: 'paralyzed', name: 'Paralyzed' },
  { key: 'petrified', name: 'Petrified' },
  { key: 'poisoned', name: 'Poisoned' },
  { key: 'prone', name: 'Prone' },
  { key: 'restrained', name: 'Restrained' },
  { key: 'stunned', name: 'Stunned' },
  { key: 'unconscious', name: 'Unconscious' },
] as const;

const EXHAUSTION_2014_SUMMARY: Record<number, string> = {
  1: 'Lv. 1: Disadvantage on ability checks',
  2: 'Lv. 2: Speed halved',
  3: 'Lv. 3: Disadvantage on attack rolls and saving throws',
  4: 'Lv. 4: Hit point maximum halved',
  5: 'Lv. 5: Speed reduced to 0',
  6: 'Lv. 6: Death',
};

export function ConditionsSheet({
  open,
  onOpenChange,
  edition,
  activeConditions,
  exhaustionLevel,
  onToggleCondition,
  onSetExhaustionLevel,
  onOpenConditionRule,
}: ConditionsSheetProps): React.JSX.Element {
  const activeSet = React.useMemo(
    () => new Set(activeConditions.map((c) => c.trim().toLowerCase())),
    [activeConditions],
  );

  const handleOpenRule = (conditionName: string): void => {
    if (onOpenConditionRule) {
      onOpenConditionRule(conditionName);
      return;
    }
    void useAppStore
      .getState()
      .openEntityByReference(
        {
          kind: 'condition',
          name: conditionName,
          displayText: conditionName,
        },
        edition,
      );
  };

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent>
        <DrawerHeader>
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <DrawerTitle>Conditions &amp; Exhaustion</DrawerTitle>
                <Badge variant={edition === '2024' ? 'edition2024' : 'edition2014'}>
                  {edition}
                </Badge>
              </div>
              <DrawerDescription>
                Tap a condition to toggle it, or tap info to view its rule
              </DrawerDescription>
            </div>

            <DrawerClose asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Close conditions"
                className="shrink-0 text-[var(--fantasy-muted)] hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </Button>
            </DrawerClose>
          </div>
        </DrawerHeader>

        <DrawerBody className="space-y-4">
          {/* Exhaustion Stepper (15th condition: Lv. 0–6) */}
          <div className="fantasy-card space-y-2.5 rounded-[3px] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div>
                  <div className="font-fantasy text-sm font-bold text-[var(--fantasy-gold)]">
                    Exhaustion Lv. 0–6
                  </div>
                  <div className="text-[11px] text-[var(--fantasy-muted)]">
                    Current: Lv. {exhaustionLevel}
                  </div>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="View Exhaustion rule"
                  onClick={() => handleOpenRule('Exhaustion')}
                  className="text-[var(--fantasy-muted)] hover:text-[var(--fantasy-gold)]"
                >
                  <Info className="h-4 w-4" />
                </Button>
              </div>

              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="secondary"
                  size="icon"
                  aria-label="Decrease exhaustion level"
                  disabled={exhaustionLevel <= 0}
                  onClick={() => void onSetExhaustionLevel(exhaustionLevel - 1)}
                  className="fantasy-btn-iron"
                >
                  <Minus className="h-4 w-4" />
                </Button>
                <span className="w-8 text-center font-mono text-base font-bold text-foreground">
                  {exhaustionLevel}
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="icon"
                  aria-label="Increase exhaustion level"
                  disabled={exhaustionLevel >= 6}
                  onClick={() => void onSetExhaustionLevel(exhaustionLevel + 1)}
                  className="fantasy-btn-iron"
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            </div>

            {edition === '2024' ? (
              <p className="text-xs text-[var(--fantasy-muted)]">
                2024 Rules:{' '}
                <span className="font-mono text-[var(--fantasy-gold)]">
                  {exhaustionLevel > 0
                    ? `${-2 * exhaustionLevel} to d20 Tests, -${5 * exhaustionLevel} ft. Speed`
                    : '-2 per level to d20 Tests, -5 ft. Speed per level (Death at Lv. 6)'}
                </span>
              </p>
            ) : (
              <p className="text-xs text-[var(--fantasy-muted)]">
                {exhaustionLevel > 0 ? (
                  <span className="text-[var(--fantasy-gold)]">
                    {EXHAUSTION_2014_SUMMARY[exhaustionLevel] ?? 'Lv. 6: Death'}
                  </span>
                ) : (
                  '2014 Rules: Cumulative penalties from Lv. 1–6 (Death at Lv. 6).'
                )}
              </p>
            )}
          </div>

          {/* 14 Standard Conditions */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {STANDARD_CONDITIONS.map((cond) => {
              const isActive = activeSet.has(cond.key);
              return (
                <div
                  key={cond.key}
                  className={cn(
                    'fantasy-card fantasy-card-compact flex items-center gap-1.5 rounded-[3px] p-1 transition-colors',
                    isActive
                      ? 'border-red-500/60 bg-red-950/35 shadow-[0_0_12px_rgba(185,43,39,0.28)]'
                      : '',
                  )}
                >
                  <button
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => void onToggleCondition(cond.key)}
                    className="flex min-h-[44px] flex-1 items-center justify-between gap-2 rounded-[2px] px-2.5 text-left touch-manipulation"
                  >
                    <span
                      className={cn(
                        'truncate text-sm font-semibold',
                        isActive ? 'text-red-200' : 'text-foreground',
                      )}
                    >
                      {cond.name}
                    </span>
                    <Badge variant={isActive ? 'destructive' : 'outline'}>
                      {isActive ? 'Active' : 'Off'}
                    </Badge>
                  </button>

                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`View ${cond.name} rule`}
                    onClick={() => handleOpenRule(cond.name)}
                    className="shrink-0 text-[var(--fantasy-muted)] hover:text-[var(--fantasy-gold)]"
                  >
                    <Info className="h-4 w-4" />
                  </Button>
                </div>
              );
            })}
          </div>
        </DrawerBody>
      </DrawerContent>
    </Drawer>
  );
}
