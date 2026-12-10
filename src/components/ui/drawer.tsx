import * as React from 'react';
import { Drawer as DrawerPrimitive } from 'vaul';
import { cn } from '@/lib/utils';

const DrawerFocusContext = React.createContext<React.RefObject<HTMLElement | null> | null>(
  null,
);

function restoreFocusSafely(opener: HTMLElement | null): boolean {
  if (opener && typeof opener.focus === 'function' && document.contains(opener)) {
    opener.focus();
    return document.activeElement === opener;
  }
  const fallback = document.querySelector<HTMLElement>(
    'main button:not([disabled]), header button:not([disabled]), [role="tablist"] button[tabindex="0"]',
  );
  if (fallback && typeof fallback.focus === 'function') {
    fallback.focus();
    return document.activeElement === fallback;
  }
  return false;
}

function Drawer({
  shouldScaleBackground = false,
  open,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Root>): React.JSX.Element {
  const openerRef = React.useRef<HTMLElement | null>(null);
  const wasOpenRef = React.useRef<boolean>(Boolean(open));

  // Capture focused trigger element synchronously right as controlled `open` flips false -> true
  if (open && !wasOpenRef.current && typeof document !== 'undefined') {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body) {
      openerRef.current = active;
    }
  }

  React.useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = Boolean(open);

    if (wasOpen && !open && typeof document !== 'undefined') {
      const target = openerRef.current;
      const timerId = window.setTimeout(() => {
        if (
          document.activeElement === null ||
          document.activeElement === document.body ||
          !document.contains(document.activeElement)
        ) {
          restoreFocusSafely(target);
        }
      }, 40);
      return () => window.clearTimeout(timerId);
    }
    return undefined;
  }, [open]);

  return (
    <DrawerFocusContext.Provider value={openerRef}>
      <DrawerPrimitive.Root
        shouldScaleBackground={shouldScaleBackground}
        open={open}
        {...props}
      />
    </DrawerFocusContext.Provider>
  );
}

const DrawerTrigger = DrawerPrimitive.Trigger;
const DrawerPortal = DrawerPrimitive.Portal;
const DrawerClose = DrawerPrimitive.Close;

const DrawerOverlay = React.forwardRef<
  React.ComponentRef<typeof DrawerPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DrawerPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DrawerPrimitive.Overlay
    ref={ref}
    className={cn('fixed inset-0 z-50 bg-black/80 backdrop-blur-[2px]', className)}
    {...props}
  />
));
DrawerOverlay.displayName = 'DrawerOverlay';

const DrawerContent = React.forwardRef<
  React.ComponentRef<typeof DrawerPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DrawerPrimitive.Content>
>(({ className, children, onCloseAutoFocus, ...props }, ref) => {
  const openerRef = React.useContext(DrawerFocusContext);

  return (
    <DrawerPortal>
      <DrawerOverlay />
      <DrawerPrimitive.Content
        ref={ref}
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus?.(event);
          if (!event.defaultPrevented && openerRef) {
            event.preventDefault();
            restoreFocusSafely(openerRef.current);
          }
        }}
        className={cn(
          'fixed inset-x-0 bottom-0 md:bottom-4 z-50 mx-auto mt-16 flex w-full max-w-2xl max-h-[90dvh] md:max-h-[86dvh] flex-col rounded-t-[4px] md:rounded-[4px] border-t md:border border-[var(--fantasy-border-outer)] bg-[var(--fantasy-surface)] text-foreground shadow-[0_-12px_40px_rgba(0,0,0,0.8),inset_0_1px_0_var(--fantasy-border-inner)] md:shadow-[0_18px_56px_rgba(0,0,0,0.85),inset_0_1px_0_var(--fantasy-border-inner)] pb-[max(0.75rem,env(safe-area-inset-bottom))] focus:outline-none',
          className,
        )}
        {...props}
      >
        <div
          aria-hidden="true"
          className="mx-auto mt-3 mb-2 h-1.5 w-12 shrink-0 rounded-[1px] bg-[var(--fantasy-border-inner)] md:hidden"
        />
        {children}
      </DrawerPrimitive.Content>
    </DrawerPortal>
  );
});
DrawerContent.displayName = 'DrawerContent';

function DrawerHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>): React.JSX.Element {
  return (
    <div
      className={cn(
        'flex flex-col gap-1.5 border-b border-[var(--fantasy-border-outer)]/70 px-4 pb-3 pt-1 text-left',
        className,
      )}
      {...props}
    />
  );
}

function DrawerBody({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>): React.JSX.Element {
  return (
    <div
      className={cn('flex-1 overflow-y-auto overscroll-contain px-4 py-3', className)}
      {...props}
    />
  );
}

function DrawerFooter({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>): React.JSX.Element {
  return (
    <div
      className={cn(
        'mt-auto flex flex-col gap-2 border-t border-[var(--fantasy-border-outer)]/70 px-4 pt-3',
        className,
      )}
      {...props}
    />
  );
}

const DrawerTitle = React.forwardRef<
  React.ComponentRef<typeof DrawerPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DrawerPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DrawerPrimitive.Title
    ref={ref}
    className={cn(
      'font-fantasy text-lg font-bold leading-snug tracking-wide text-[var(--fantasy-gold)]',
      className,
    )}
    {...props}
  />
));
DrawerTitle.displayName = 'DrawerTitle';

const DrawerDescription = React.forwardRef<
  React.ComponentRef<typeof DrawerPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DrawerPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DrawerPrimitive.Description
    ref={ref}
    className={cn('text-sm text-muted-foreground', className)}
    {...props}
  />
));
DrawerDescription.displayName = 'DrawerDescription';

export {
  Drawer,
  DrawerPortal,
  DrawerOverlay,
  DrawerTrigger,
  DrawerClose,
  DrawerContent,
  DrawerHeader,
  DrawerBody,
  DrawerFooter,
  DrawerTitle,
  DrawerDescription,
};
