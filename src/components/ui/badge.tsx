import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center rounded-[2px] border px-2 py-0.5 text-[11px] font-semibold tracking-wide transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
  {
    variants: {
      variant: {
        default:
          'border-[var(--fantasy-accent)]/50 bg-[var(--fantasy-accent-strong)]/30 text-[var(--fantasy-gold)]',
        secondary:
          'border-[var(--fantasy-border-outer)] bg-[var(--fantasy-surface)] text-[#e7dac4]',
        destructive:
          'border-red-500/40 bg-red-950/60 text-red-200',
        emerald:
          'border-emerald-500/40 bg-emerald-950/60 text-emerald-200',
        outline:
          'border-[var(--fantasy-border-outer)] bg-black/20 text-[#d8cbb8]',
        edition2014:
          'border-amber-700/50 bg-amber-950/55 text-amber-200',
        edition2024:
          'border-yellow-500/50 bg-yellow-950/55 text-yellow-200',
        spell:
          'border-violet-500/40 bg-violet-950/55 text-violet-200',
        class:
          'border-rose-500/40 bg-rose-950/55 text-rose-200',
        subclass:
          'border-pink-500/40 bg-pink-950/55 text-pink-200',
        species:
          'border-emerald-500/40 bg-emerald-950/55 text-emerald-200',
        background:
          'border-teal-500/40 bg-teal-950/55 text-teal-200',
        feat:
          'border-orange-500/40 bg-orange-950/55 text-orange-200',
        item:
          'border-amber-500/40 bg-stone-900/80 text-amber-200',
        rule:
          'border-stone-500/45 bg-stone-800/70 text-stone-200',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps): React.JSX.Element {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
