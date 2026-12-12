import * as React from 'react';
import { Drawer as DrawerPrimitive } from 'vaul';
import { cn } from '@/lib/utils';

const DrawerFocusContext = React.createContext<React.RefObject<HTMLElement | null> | null>(
  null,
);
type DrawerDirection = 'bottom' | 'top' | 'left' | 'right';
const DrawerDirectionContext = React.createContext<DrawerDirection>('bottom');
const DrawerHandleOnlyContext = React.createContext<boolean>(false);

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
  direction = 'bottom',
  handleOnly,
  open,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Root>): React.JSX.Element {
  // Vaul's `shouldDrag()` only checks `scrollTop !== 0` (bottom-sheet logic), so top/side
  // drawers hijack upward scroll gestures at scrollTop=0 on iOS/Android as dismiss swipes.
  // Defaulting top/side drawers to `handleOnly` keeps scrolling 100% native while keeping
  // the dedicated drag handle swipeable.
  const resolvedHandleOnly = handleOnly ?? direction !== 'bottom';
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
      <DrawerDirectionContext.Provider value={direction}>
        <DrawerHandleOnlyContext.Provider value={resolvedHandleOnly}>
          <DrawerPrimitive.Root
            shouldScaleBackground={shouldScaleBackground}
            direction={direction}
            handleOnly={resolvedHandleOnly}
            open={open}
            {...props}
          />
        </DrawerHandleOnlyContext.Provider>
      </DrawerDirectionContext.Provider>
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

export interface DrawerContentProps
  extends React.ComponentPropsWithoutRef<typeof DrawerPrimitive.Content> {
  /**
   * Center the drawer vertically and horizontally on desktop (`md+`) instead of anchoring to an edge.
   * Defaults to `true` for `direction="bottom"` modals (so desktop dialogs never pin to the bottom edge)
   * and `false` for `direction="top"` dropdown sheets unless explicitly enabled.
   */
  desktopCenter?: boolean;
  /** Optional class override for the backdrop overlay (e.g. lighter scrim for live theme previews). */
  overlayClassName?: string;
}

const DrawerContent = React.forwardRef<
  React.ComponentRef<typeof DrawerPrimitive.Content>,
  DrawerContentProps
>(({ className, children, onCloseAutoFocus, desktopCenter, overlayClassName, ...props }, ref) => {
  const openerRef = React.useContext(DrawerFocusContext);
  const direction = React.useContext(DrawerDirectionContext);
  const handleOnly = React.useContext(DrawerHandleOnlyContext);
  const isCenteredDesktop =
    desktopCenter ?? (direction === 'bottom');

  const directionClasses =
    direction === 'top'
      ? cn(
          'fixed inset-x-0 top-0 z-50 mx-auto mb-16 flex w-full max-w-2xl max-h-[86dvh] flex-col overflow-hidden rounded-b-[6px] border-b border-[var(--fantasy-border-outer)] bg-[var(--fantasy-surface)] text-foreground shadow-[0_14px_40px_rgba(0,0,0,0.85),inset_0_-1px_0_var(--fantasy-border-inner)] pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 focus:outline-none',
          isCenteredDesktop
            ? 'md:inset-0 md:m-auto md:h-fit md:max-h-[86dvh] md:rounded-[6px] md:border md:pt-3 md:pb-3 md:shadow-[0_24px_64px_rgba(0,0,0,0.9),inset_0_1px_0_var(--fantasy-border-inner)]'
            : 'md:top-3 md:mb-0 md:rounded-[6px] md:border',
        )
      : direction === 'right'
        ? 'fixed inset-y-0 right-0 z-50 flex h-full w-full max-w-md flex-col overflow-hidden border-l border-[var(--fantasy-border-outer)] bg-[var(--fantasy-surface)] text-foreground shadow-[-14px_0_40px_rgba(0,0,0,0.85),inset_1px_0_0_var(--fantasy-border-inner)] pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] focus:outline-none'
        : direction === 'left'
          ? 'fixed inset-y-0 left-0 z-50 flex h-full w-full max-w-md flex-col overflow-hidden border-r border-[var(--fantasy-border-outer)] bg-[var(--fantasy-surface)] text-foreground shadow-[14px_0_40px_rgba(0,0,0,0.85),inset_-1px_0_0_var(--fantasy-border-inner)] pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] focus:outline-none'
          : cn(
              'fixed inset-x-0 bottom-0 z-50 mx-auto mt-16 flex w-full max-w-2xl max-h-[90dvh] flex-col overflow-hidden rounded-t-[6px] border-t border-[var(--fantasy-border-outer)] bg-[var(--fantasy-surface)] text-foreground shadow-[0_-12px_40px_rgba(0,0,0,0.8),inset_0_1px_0_var(--fantasy-border-inner)] pb-[max(0.75rem,env(safe-area-inset-bottom))] focus:outline-none',
              isCenteredDesktop
                ? 'md:inset-0 md:m-auto md:h-fit md:max-h-[86dvh] md:rounded-[6px] md:border md:pt-3 md:pb-3 md:shadow-[0_24px_64px_rgba(0,0,0,0.9),inset_0_1px_0_var(--fantasy-border-inner)]'
                : 'md:bottom-4 md:max-h-[86dvh] md:rounded-[6px] md:border md:shadow-[0_18px_56px_rgba(0,0,0,0.85),inset_0_1px_0_var(--fantasy-border-inner)]',
            );

  return (
    <DrawerPortal>
      <DrawerOverlay className={overlayClassName} />
      <DrawerPrimitive.Content
        ref={ref}
        data-drawer-direction={direction}
        data-drawer-centered={isCenteredDesktop ? 'true' : undefined}
        data-drawer-handle-only={handleOnly ? 'true' : undefined}
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus?.(event);
          if (!event.defaultPrevented && openerRef) {
            event.preventDefault();
            restoreFocusSafely(openerRef.current);
          }
        }}
        className={cn(directionClasses, className)}
        {...props}
      >
        {direction === 'bottom' ? (
          <div className="flex h-6 shrink-0 items-center justify-center overflow-hidden touch-none md:hidden">
            <DrawerPrimitive.Handle
              preventCycle
              className="rpg-drawer-handle !h-1.5 !w-12 !rounded-[1px] !bg-[var(--fantasy-border-inner)] !opacity-100"
            />
          </div>
        ) : null}
        {children}
        {direction === 'top' ? (
          <div className="mt-1 flex h-7 shrink-0 items-center justify-center overflow-hidden touch-none md:hidden">
            <DrawerPrimitive.Handle
              preventCycle
              className="rpg-drawer-handle !h-1.5 !w-12 !rounded-[1px] !bg-[var(--fantasy-border-inner)] !opacity-100"
            />
          </div>
        ) : null}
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
  const direction = React.useContext(DrawerDirectionContext);
  const blockBodyDrag = direction !== 'bottom';

  return (
    <div
      data-vaul-no-drag={blockBodyDrag ? '' : undefined}
      className={cn(
        'min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain px-4 py-3',
        className,
      )}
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
