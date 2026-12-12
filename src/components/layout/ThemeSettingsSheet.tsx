import * as React from 'react';
import { Check, Palette, Sparkles, X } from 'lucide-react';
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
import { Button } from '@/components/ui/button';
import { useIsDesktopViewport } from '@/hooks/useIsDesktopViewport';
import { cn } from '@/lib/utils';
import {
  THEME_ACCENTS,
  THEME_BORDERS,
  THEME_SKINS,
  type ThemeAccent,
  type ThemeBorder,
  type ThemeConfig,
  type ThemeSkin,
} from '@/theme/themeConfig';

export interface ThemeSettingsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: ThemeConfig;
  onChange: (next: ThemeConfig) => void;
}

function BorderCornerPreviewSvg({ border }: { border: ThemeBorder }): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 32 32"
      aria-hidden="true"
      className="h-7 w-7 text-[var(--fantasy-accent)]"
    >
      {border === 'gothic' ? (
        <>
          <path
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="square"
            d="M1.5 29 V1.5 H29"
          />
          <path
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            d="M1.5 10.5 C4.5 9.5 7 7 8.5 4.8 C10.5 2.5 14 2.5 17 4.2 C19.5 5.6 22 4.8 24 3"
          />
          <path
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            d="M10.5 1.5 C9.5 4.5 7 7 4.8 8.5 C2.5 10.5 2.5 14 4.2 17 C5.6 19.5 4.8 22 3 24"
          />
          <path fill="currentColor" d="M3.2 3.2 L7 3.2 L5.2 5.2 L3.2 7 Z" />
          <circle cx="27.2" cy="2.8" r="1.3" fill="currentColor" />
          <circle cx="2.8" cy="27.2" r="1.3" fill="currentColor" />
        </>
      ) : null}

      {border === 'arcane' ? (
        <>
          <path fill="none" stroke="currentColor" strokeWidth="1.9" d="M1.5 29 V1.5 H29" />
          <path fill="none" stroke="currentColor" strokeWidth="1.2" d="M5 21 V5 H21" />
          <path
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            d="M1.5 10.5 A9 9 0 0 0 10.5 1.5"
          />
          <path
            fill="currentColor"
            d="M4.8 2.2 L5.7 3.9 L7.4 4.8 L5.7 5.7 L4.8 7.4 L3.9 5.7 L2.2 4.8 L3.9 3.9 Z"
          />
          <path
            fill="none"
            stroke="currentColor"
            strokeWidth="1.3"
            d="M15 1.5 V5 M20.5 1.5 V4 M1.5 15 H5 M1.5 20.5 H4"
          />
          <path
            fill="currentColor"
            d="M25.5 2.8 L27.5 1 L29.5 2.8 L27.5 4.6 Z M2.8 25.5 L4.6 27.5 L2.8 29.5 L1 27.5 Z"
          />
        </>
      ) : null}

      {border === 'necro' ? (
        <>
          <path
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="miter"
            d="M1.5 29 V5.5 L5.5 1.5 H29"
          />
          <path fill="currentColor" d="M0.8 0.8 L5.2 1.8 L1.8 5.2 Z" />
          <path
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            d="M3 10.5 L6.5 6.5 L10.5 3"
          />
          <path
            fill="currentColor"
            d="M9.5 1.5 L14 6.2 L12.4 1.5 Z M17.5 1.5 L21.4 5.2 L20 1.5 Z M24.8 1.5 L29.5 1.5 L26.5 4.2 Z"
          />
          <path
            fill="currentColor"
            d="M1.5 9.5 L6.2 14 L1.5 12.4 Z M1.5 17.5 L5.2 21.4 L1.5 20 Z M1.5 24.8 L1.5 29.5 L4.2 26.5 Z"
          />
        </>
      ) : null}

      {border === 'druid' ? (
        <>
          <path
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            d="M1.8 28.5 V6.2 Q1.8 1.8 6.2 1.8 H28.5"
          />
          <path
            fill="currentColor"
            d="M9 2.4 C11.8 1.2 16 2.6 18 5.8 C14.2 6.5 10.6 5.2 9 2.4 Z"
          />
          <path
            fill="currentColor"
            d="M19.8 2.2 C22.4 1.2 26 2.1 28 4.8 C24.8 5.6 21.4 4.5 19.8 2.2 Z"
          />
          <path
            fill="currentColor"
            d="M2.4 9 C1.2 11.8 2.6 16 5.8 18 C6.5 14.2 5.2 10.6 2.4 9 Z"
          />
          <path
            fill="currentColor"
            d="M2.2 19.8 C1.2 22.4 2.1 26 4.8 28 C5.6 24.8 4.5 21.4 2.2 19.8 Z"
          />
          <path
            fill="none"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
            d="M3.4 7.6 C5.8 7.6 7.6 5.8 7.6 3.4"
          />
          <circle cx="5.2" cy="5.2" r="1.5" fill="currentColor" />
        </>
      ) : null}

      {border === 'frost' ? (
        <>
          <path fill="none" stroke="currentColor" strokeWidth="1.9" d="M1.5 29 V1.5 H29" />
          <path fill="none" stroke="currentColor" strokeWidth="1.5" d="M1.5 9.5 L9.5 1.5" />
          <path fill="currentColor" d="M2.4 2.4 L8.4 4.4 L6 6 L4.4 8.4 Z" />
          <path
            fill="none"
            stroke="currentColor"
            strokeWidth="1.45"
            strokeLinecap="square"
            d="M12.5 1.5 L15.5 5.4 L18.5 1.5 M21.2 1.5 L23.5 4.6 L25.8 1.5"
          />
          <path
            fill="none"
            stroke="currentColor"
            strokeWidth="1.45"
            strokeLinecap="square"
            d="M1.5 12.5 L5.4 15.5 L1.5 18.5 M1.5 21.2 L4.6 23.5 L1.5 25.8"
          />
          <path
            fill="currentColor"
            d="M27 1.5 L30.5 1.5 L28 4 Z M1.5 27 L1.5 30.5 L4 28 Z"
          />
        </>
      ) : null}

      {border === 'minimal' ? (
        <>
          <path
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="square"
            d="M1.5 15 V1.5 H15"
          />
          <path fill="none" stroke="currentColor" strokeWidth="1.4" d="M5 8.5 V5 H8.5" />
        </>
      ) : null}
    </svg>
  );
}

export function ThemeSettingsSheet({
  open,
  onOpenChange,
  config,
  onChange,
}: ThemeSettingsSheetProps): React.JSX.Element {
  const applyAndPersist = React.useCallback(
    (next: ThemeConfig) => {
      onChange(next);
    },
    [onChange],
  );

  const handleSelectSkin = (skin: ThemeSkin): void => {
    if (skin === config.skin) return;
    applyAndPersist({ ...config, skin });
  };

  const handleSelectAccent = (accent: ThemeAccent): void => {
    if (accent === config.accent) return;
    applyAndPersist({ ...config, accent });
  };

  const handleSelectBorder = (border: ThemeBorder): void => {
    if (border === config.border) return;
    applyAndPersist({ ...config, border });
  };

  const isDesktop = useIsDesktopViewport();
  const drawerDirection = isDesktop ? 'right' : 'top';

  return (
    <Drawer
      key={drawerDirection}
      direction={drawerDirection}
      open={open}
      onOpenChange={onOpenChange}
    >
      <DrawerContent overlayClassName="md:bg-black/35 md:backdrop-blur-none">
        <DrawerHeader>
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Palette className="h-5 w-5 text-[var(--fantasy-gold)]" />
                <DrawerTitle>Theme &amp; Atmosphere</DrawerTitle>
              </div>
              <DrawerDescription>
                Customize your chamber skin, ornamental border style, and sigil accent color.
              </DrawerDescription>
            </div>
            <DrawerClose asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close Theme & Atmosphere"
                className="min-h-[44px] min-w-[44px] shrink-0 text-[var(--fantasy-muted)] hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </Button>
            </DrawerClose>
          </div>
        </DrawerHeader>

        <DrawerBody className="space-y-5">
          {/* Skin Picker */}
          <section className="space-y-2.5">
            <h3 className="font-fantasy text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
              Chamber Skin
            </h3>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {THEME_SKINS.map((skinOption) => {
                const isActive = config.skin === skinOption.id;
                return (
                  <button
                    key={skinOption.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => handleSelectSkin(skinOption.id)}
                    className={cn(
                      'flex min-h-[68px] w-full items-start gap-3 rounded-[3px] border p-3 text-left transition-all active:scale-[0.99] touch-manipulation',
                      isActive
                        ? 'border-[var(--fantasy-accent)] bg-[var(--fantasy-accent-glow)]/40 shadow-[0_0_0_1px_var(--fantasy-accent)]'
                        : 'border-[var(--fantasy-border-outer)] bg-black/30 hover:border-[var(--fantasy-gold)]/50',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[2px] border-2"
                      style={{
                        backgroundColor: skinOption.backdropHex,
                        borderColor: skinOption.frameHex,
                      }}
                    >
                      {isActive ? (
                        <Check className="h-4 w-4 text-[var(--fantasy-gold)]" />
                      ) : (
                        <span
                          className="h-2.5 w-2.5 rounded-[1px]"
                          style={{ backgroundColor: skinOption.frameHex }}
                        />
                      )}
                    </span>

                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-fantasy text-sm font-bold text-[var(--fantasy-gold)]">
                          {skinOption.name}
                        </span>
                        {isActive && (
                          <span className="rounded-[2px] border border-[var(--fantasy-accent)] bg-[var(--fantasy-btn-mid)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--fantasy-btn-text)]">
                            Active
                          </span>
                        )}
                      </span>
                      <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                        {skinOption.description}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 6-Style Ornamental Border Picker */}
          <section className="space-y-2.5">
            <h3 className="font-fantasy text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
              Border Ornament
            </h3>
            <div className="grid grid-cols-3 gap-2">
              {THEME_BORDERS.map((borderOption) => {
                const isActive = config.border === borderOption.id;
                return (
                  <button
                    key={borderOption.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => handleSelectBorder(borderOption.id)}
                    className={cn(
                      'flex min-h-[82px] flex-col items-center justify-center gap-1 rounded-[3px] border px-2 py-2 text-center transition-all active:scale-[0.97] touch-manipulation',
                      isActive
                        ? 'border-[var(--fantasy-gold)] bg-[var(--fantasy-accent-glow)]/30 shadow-[0_0_0_1px_var(--fantasy-gold)]'
                        : 'border-[var(--fantasy-border-outer)] bg-black/30 hover:border-[var(--fantasy-gold)]/45',
                    )}
                  >
                    <span className="flex h-9 w-9 items-center justify-center rounded-[2px] border border-[var(--fantasy-border-outer)] bg-[#141110] p-1">
                      <BorderCornerPreviewSvg border={borderOption.id} />
                    </span>
                    <span className="font-fantasy text-xs font-bold leading-tight text-foreground">
                      {borderOption.label}
                    </span>
                    <span className="text-[10px] leading-tight text-muted-foreground">
                      {borderOption.subtitle}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 5-Color Accent Picker */}
          <section className="space-y-2.5">
            <h3 className="font-fantasy text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
              Sigil Accent
            </h3>
            <div className="grid grid-cols-5 gap-2">
              {THEME_ACCENTS.map((accentOption) => {
                const isActive = config.accent === accentOption.id;
                return (
                  <button
                    key={accentOption.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => handleSelectAccent(accentOption.id)}
                    className={cn(
                      'flex min-h-[64px] flex-col items-center justify-center gap-1.5 rounded-[3px] border px-1.5 py-2 transition-all active:scale-[0.97] touch-manipulation',
                      isActive
                        ? 'border-[var(--fantasy-gold)] bg-white/5 shadow-[0_0_0_1px_var(--fantasy-gold)]'
                        : 'border-[var(--fantasy-border-outer)] bg-black/30 hover:border-[var(--fantasy-gold)]/45',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className="flex h-6 w-6 items-center justify-center rounded-[2px] border border-white/25"
                      style={{
                        backgroundColor: accentOption.swatch,
                      }}
                    >
                      {isActive && (
                        <Check
                          className={cn(
                            'h-4 w-4',
                            accentOption.id === 'silver' ? 'text-slate-900' : 'text-white',
                          )}
                        />
                      )}
                    </span>
                    <span className="text-[11px] font-semibold tracking-wide text-foreground">
                      {accentOption.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Live Preview */}
          <section className="fantasy-card rounded-[3px] p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="h-4 w-4 text-[var(--fantasy-gold)]" />
                  <p className="font-fantasy text-sm font-bold text-[var(--fantasy-gold)]">
                    Live Theme Preview
                  </p>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Applied immediately across your sheet, dice tray, and compendium.
                </p>
              </div>
              <span className="fantasy-btn-primary inline-flex min-h-[38px] shrink-0 items-center rounded-[2px] px-3 text-xs font-bold">
                Cast Spell
              </span>
            </div>
          </section>
        </DrawerBody>

        <DrawerFooter>
          <DrawerClose asChild>
            <Button variant="secondary" className="w-full">
              Done
            </Button>
          </DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
