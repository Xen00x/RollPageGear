import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[2px] text-sm font-semibold tracking-wide transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 active:translate-y-[1px]',
  {
    variants: {
      variant: {
        default: 'fantasy-btn-primary',
        destructive: 'fantasy-btn-danger',
        outline:
          'font-fantasy uppercase tracking-[0.06em] border border-[var(--fantasy-border-outer)] bg-[var(--fantasy-surface)]/95 text-foreground shadow-[inset_0_1px_0_rgba(255,240,215,0.08),inset_0_-1px_0_rgba(0,0,0,0.45)] hover:border-[var(--fantasy-accent)]/70 hover:bg-accent/70',
        secondary: 'fantasy-btn-iron',
        ghost: 'text-foreground hover:bg-accent/70 hover:text-[var(--fantasy-gold)]',
        link: 'text-[var(--fantasy-gold)] underline-offset-4 hover:underline',
      },
      size: {
        default: 'min-h-[44px] px-4 py-2',
        sm: 'min-h-[38px] rounded-[2px] px-3 text-xs',
        lg: 'min-h-[48px] rounded-[2px] px-6 text-base',
        icon: 'min-h-[44px] min-w-[44px] h-11 w-11 rounded-[2px]',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, type = 'button', ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        ref={ref}
        type={asChild ? undefined : type}
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';

export { Button, buttonVariants };
