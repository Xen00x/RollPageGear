import * as React from 'react';
import { X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Drawer,
  DrawerBody,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer';
import type { BreakdownItem } from '@/engine/modifierPipeline';

export interface StatBreakdownSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  totalLabel: string;
  sources: BreakdownItem[];
}

function formatBreakdownValue(value: number | string, index: number): string {
  if (typeof value === 'string') {
    return value;
  }
  if (index === 0) {
    return String(value);
  }
  return value >= 0 ? `+${value}` : `${value}`;
}

export function StatBreakdownSheet({
  open,
  onOpenChange,
  title,
  totalLabel,
  sources,
}: StatBreakdownSheetProps): React.JSX.Element {
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="md:max-w-lg">
        <DrawerHeader>
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <DrawerTitle>{title}</DrawerTitle>
                <Badge variant="default" className="font-mono text-xs">
                  Total: {totalLabel}
                </Badge>
              </div>
              <DrawerDescription>Calculation Breakdown</DrawerDescription>
            </div>

            <DrawerClose asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Close"
                className="shrink-0 text-[var(--fantasy-muted)] hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </Button>
            </DrawerClose>
          </div>
        </DrawerHeader>

        <DrawerBody>
          {sources.length === 0 ? (
            <div className="fantasy-card rounded-[3px] p-6 text-center text-sm text-[var(--fantasy-muted)]">
              No modifier sources applied.
            </div>
          ) : (
            <ul className="space-y-2">
              {sources.map((item, idx) => (
                <li
                  key={`${item.label}-${idx}`}
                  className="fantasy-card flex min-h-[44px] items-center justify-between gap-3 rounded-[3px] px-3.5 py-2.5 text-sm"
                >
                  <span className="text-foreground">{item.label}</span>
                  <span className="shrink-0 font-mono font-semibold text-[var(--fantasy-gold)]">
                    {formatBreakdownValue(item.value, idx)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </DrawerBody>

        <DrawerFooter>
          <DrawerClose asChild>
            <Button
              type="button"
              variant="secondary"
              className="fantasy-btn-iron w-full"
            >
              Close
            </Button>
          </DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
