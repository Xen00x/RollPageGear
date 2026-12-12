import * as React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Cloud,
  Dices,
  ExternalLink,
  HardDriveDownload,
  Loader2,
  Palette,
  Scale,
  Search,
  UsersRound,
  X,
} from 'lucide-react';
import { BottomTabBar } from '@/components/layout/BottomTabBar';
import { getClassIcon } from '@/components/layout/classIcons';
import { ThemeSettingsSheet } from '@/components/layout/ThemeSettingsSheet';
import { Badge } from '@/components/ui/badge';
import type { Edition } from '@/db/schemas';
import type { CloudBackupSyncState } from '@/features/backup/useCloudBackupSync';
import {
  EntityPreviewSheet,
  type EntityPreviewQuickAddProps,
} from '@/features/compendium/EntityPreviewSheet';
import { DiceToast } from '@/features/dice/DiceToast';
import { DiceTraySheet } from '@/features/dice/DiceTraySheet';
import { useRollStore } from '@/features/dice/rollStore';
import { useAppStore } from '@/store/appStore';
import { applyThemeToDom, saveThemeConfig } from '@/theme/themeConfig';

export interface CharacterHeaderSummary {
  name: string;
  className?: string;
  subtitle: string;
  edition: Edition;
  pendingCount: number;
}

export interface AppShellProps {
  children: React.ReactNode;
  characterSummary?: CharacterHeaderSummary | null;
  onOpenCharacterSwitcher?: () => void;
  onOpenQuickSearch?: () => void;
  previewQuickAdd?: EntityPreviewQuickAddProps | null;
  cloudSync?: CloudBackupSyncState;
}

export function AppShell({
  children,
  characterSummary,
  onOpenCharacterSwitcher,
  onOpenQuickSearch,
  previewQuickAdd,
  cloudSync,
}: AppShellProps): React.JSX.Element {
  const ClassIcon = getClassIcon(characterSummary?.className);
  const isCharacterSwitcherOpen = useAppStore((s) => s.isCharacterSwitcherOpen);
  const activeTab = useAppStore((s) => s.activeTab);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const syncStatus = useAppStore((s) => s.syncStatus);
  const syncProgress = useAppStore((s) => s.syncProgress);
  const syncError = useAppStore((s) => s.syncError);
  const manifest = useAppStore((s) => s.manifest);
  const previewTarget = useAppStore((s) => s.previewTarget);
  const closeEntityPreview = useAppStore((s) => s.closeEntityPreview);
  const setBackupOpen = useAppStore((s) => s.setBackupOpen);
  const themeConfig = useAppStore((s) => s.themeConfig);
  const setThemeConfig = useAppStore((s) => s.setThemeConfig);
  const isThemeSettingsOpen = useAppStore((s) => s.isThemeSettingsOpen);
  const setThemeSettingsOpen = useAppStore((s) => s.setThemeSettingsOpen);
  const setLicensesOpen = useAppStore((s) => s.setLicensesOpen);

  const totalCompendiumCount = React.useMemo(() => {
    if (!manifest) return 0;
    const c = manifest.counts;
    return (
      c.spell +
      c.class +
      c.subclass +
      c.species +
      c.background +
      c.feat +
      c.item +
      c.rule
    );
  }, [manifest]);

  // Desktop keyboard shortcuts: Alt+1..5 switches tabs, Alt+D toggles Dice Tray
  React.useEffect(() => {
    const TAB_BY_DIGIT: Record<string, typeof activeTab> = {
      '1': 'overview',
      '2': 'actions',
      '3': 'spells',
      '4': 'inventory',
      '5': 'compendium',
    };

    const TAB_BY_CODE: Record<string, typeof activeTab> = {
      Digit1: 'overview',
      Digit2: 'actions',
      Digit3: 'spells',
      Digit4: 'inventory',
      Digit5: 'compendium',
    };

    const handleGlobalKeyDown = (event: KeyboardEvent): void => {
      // Check physical `event.code === 'KeyK'` as well as `event.key` so Ctrl+K / Cmd+K
      // works regardless of active keyboard layout (e.g. Russian/Cyrillic where key === 'л')
      // and always prevents the browser's address-bar search shortcut.
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        (event.code === 'KeyK' || event.key.toLowerCase() === 'k')
      ) {
        if (onOpenQuickSearch) {
          event.preventDefault();
          event.stopPropagation();
          onOpenQuickSearch();
          return;
        }
      }
      if (!event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const nextTab = TAB_BY_DIGIT[event.key] ?? TAB_BY_CODE[event.code];
      if (nextTab) {
        event.preventDefault();
        setActiveTab(nextTab);
        return;
      }

      if (event.code === 'KeyD' || event.key.toLowerCase() === 'd') {
        event.preventDefault();
        const rollStore = useRollStore.getState();
        rollStore.setTrayOpen(!rollStore.isTrayOpen);
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown, { capture: true });
    return () =>
      window.removeEventListener('keydown', handleGlobalKeyDown, { capture: true });
  }, [onOpenQuickSearch, setActiveTab]);

  const mainRef = React.useRef<HTMLElement | null>(null);
  const [dismissedMigrationBanner, setDismissedMigrationBanner] =
    React.useState(false);
  const isLegacyWorkersDomain =
    typeof window !== 'undefined' &&
    window.location.hostname.endsWith('.workers.dev');

  // Reset scroll position to top when switching main navigation tabs
  React.useEffect(() => {
    if (mainRef.current) {
      mainRef.current.scrollTop = 0;
    }
  }, [activeTab]);

  return (
    <div className="fantasy-backdrop relative flex h-full w-full flex-col overflow-hidden text-foreground">
      <header className="order-1 shrink-0 border-b border-[var(--fantasy-border-outer)] bg-[var(--fantasy-surface)]/95 shadow-[0_4px_18px_rgba(0,0,0,0.6),inset_0_-1px_0_var(--fantasy-border-inner)] lg:shadow-none backdrop-blur-md pt-[env(safe-area-inset-top)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-1.5 md:px-5 lg:px-6 lg:py-2">
          {characterSummary ? (
            <button
              type="button"
              onClick={onOpenCharacterSwitcher}
              className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 rounded-[3px] px-1.5 py-1 text-left transition-colors touch-manipulation hover:bg-white/5 active:translate-y-[1px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)]"
            >
              <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-[2px] border border-[var(--fantasy-accent)]/70 bg-[var(--fantasy-accent-glow)] text-[var(--fantasy-gold)] shadow-[inset_0_1px_0_rgba(255,244,214,0.2),inset_0_-1px_0_rgba(0,0,0,0.6)]">
                <ClassIcon aria-hidden="true" className="h-5 w-5" />
                {characterSummary.pendingCount > 0 ? (
                  <span
                    aria-hidden="true"
                    className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-[1px] border border-[var(--fantasy-surface)] bg-[var(--fantasy-accent)] shadow-[0_0_6px_var(--fantasy-accent)]"
                  />
                ) : null}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="font-display truncate text-sm font-bold tracking-wide text-[var(--fantasy-gold)]">
                    {characterSummary.name}
                  </span>
                  <Badge
                    variant={
                      characterSummary.edition === '2024'
                        ? 'edition2024'
                        : 'edition2014'
                    }
                    className="shrink-0 px-1.5 py-0 text-[10px]"
                  >
                    {characterSummary.edition}
                  </Badge>
                  <ChevronDown
                    className={`h-3.5 w-3.5 shrink-0 text-[var(--fantasy-muted)] transition-transform duration-150 ${isCharacterSwitcherOpen ? 'rotate-180' : ''}`}
                  />
                  <span className="sr-only"> — Switch character</span>
                </div>

                <div className="flex items-center gap-1.5 text-[11px] leading-tight text-[var(--fantasy-muted)]">
                  <span className="truncate">{characterSummary.subtitle}</span>
                  {syncStatus === 'syncing' ? (
                    <span className="inline-flex shrink-0 items-center gap-1 text-[var(--fantasy-gold)]">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      <span>
                        {syncProgress ? `${syncProgress.percent}%` : 'Syncing...'}
                      </span>
                    </span>
                  ) : syncStatus === 'error' ? (
                    <span
                      className="inline-flex shrink-0 items-center gap-0.5 text-red-400"
                      title={syncError ?? 'Sync Error'}
                    >
                      <AlertCircle className="h-3 w-3" />
                    </span>
                  ) : null}
                </div>
              </div>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenCharacterSwitcher}
              className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 rounded-[3px] px-1.5 py-1 text-left transition-colors touch-manipulation hover:bg-white/5 active:translate-y-[1px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)]"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[2px] border border-[var(--fantasy-accent)]/70 bg-[var(--fantasy-accent-glow)] text-[var(--fantasy-gold)] shadow-[inset_0_1px_0_rgba(255,244,214,0.2),inset_0_-1px_0_rgba(0,0,0,0.6)]">
                <UsersRound aria-hidden="true" className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h1 className="font-display truncate text-sm font-bold tracking-wide text-[var(--fantasy-gold)]">
                  RollPageGear <ChevronDown className="inline h-4 w-4" />
                  <span className="sr-only"> — Open Characters</span>
                </h1>
                <div className="flex items-center gap-1.5 text-[11px] leading-tight text-[var(--fantasy-muted)]">
                  {syncStatus === 'syncing' ? (
                    <span className="inline-flex items-center gap-1 text-[var(--fantasy-gold)]">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      <span>
                        {syncProgress
                          ? `${syncProgress.stage} (${syncProgress.percent}%)`
                          : 'Syncing...'}
                      </span>
                    </span>
                  ) : syncStatus === 'ready' ? (
                    <span className="inline-flex items-center gap-1 text-emerald-400">
                      <CheckCircle2 className="h-3 w-3" />
                      <span>Offline Ready: {totalCompendiumCount}</span>
                    </span>
                  ) : syncStatus === 'error' ? (
                    <span
                      className="inline-flex items-center gap-1 text-red-400"
                      title={syncError ?? 'Sync Error'}
                    >
                      <AlertCircle className="h-3 w-3" />
                      <span className="truncate">Sync Error</span>
                    </span>
                  ) : (
                    <span>Offline Ready</span>
                  )}
                </div>
              </div>
            </button>
          )}

          <div className="flex shrink-0 items-center gap-1.5">
            {onOpenQuickSearch ? (
              <button
                type="button"
                onClick={onOpenQuickSearch}
                aria-label="Quick Search (Ctrl+K)"
                title="Quick Search (Ctrl+K)"
                className="fantasy-btn-iron inline-flex min-h-[42px] min-w-[42px] shrink-0 items-center justify-center gap-1.5 rounded-[2px] px-2 text-foreground transition-colors touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)] md:px-2.5"
              >
                <Search className="h-[18px] w-[18px] shrink-0 text-[var(--fantasy-gold)]" />
                <span className="hidden font-mono text-[10px] text-[var(--fantasy-muted)] lg:inline">
                  Ctrl+K
                </span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => setThemeSettingsOpen(true)}
              aria-label="Theme & Atmosphere"
              title="Theme & Atmosphere"
              className="fantasy-btn-iron inline-flex min-h-[42px] min-w-[42px] shrink-0 items-center justify-center gap-1.5 rounded-[2px] px-2 text-[var(--fantasy-gold)] transition-colors touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)] md:px-3"
            >
              <Palette className="h-[18px] w-[18px] shrink-0" />
              <span className="hidden text-xs font-bold md:inline">Theme</span>
            </button>

            <button
              type="button"
              onClick={() => setBackupOpen(true)}
              aria-label="Open Backup & Export"
              title={
                cloudSync?.evaluation.status === 'auto-synced'
                  ? `Backup & Cloud Sync active (${cloudSync.meta.syncFileName ?? 'linked'})`
                  : cloudSync?.evaluation.shouldShowHeaderDot === 'amber'
                    ? 'Backup recommended — unsaved local changes'
                    : 'Backup & Export'
              }
              className="fantasy-btn-iron relative inline-flex min-h-[42px] min-w-[42px] shrink-0 items-center justify-center gap-1.5 rounded-[2px] px-2 text-foreground transition-colors touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)] md:px-3"
            >
              <HardDriveDownload className="h-[18px] w-[18px] shrink-0" />
              <span className="hidden text-xs font-bold md:inline">Backup</span>
              {cloudSync?.evaluation.shouldShowHeaderDot === 'emerald' ? (
                <span
                  aria-hidden="true"
                  className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border border-[var(--fantasy-surface)] bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.75)]"
                />
              ) : cloudSync?.evaluation.shouldShowHeaderDot === 'amber' ? (
                <span
                  aria-hidden="true"
                  className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border border-[var(--fantasy-surface)] bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.8)]"
                />
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => useRollStore.getState().setTrayOpen(true)}
              aria-label="Open Dice Tray"
              title="Dice Tray (Alt+D)"
              className="fantasy-btn-primary inline-flex min-h-[42px] min-w-[42px] shrink-0 items-center justify-center gap-1.5 rounded-[2px] px-2 transition-colors touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fantasy-accent)] md:px-3"
            >
              <Dices className="h-[18px] w-[18px] shrink-0" />
              <span className="hidden text-xs font-bold md:inline">Dice</span>
            </button>
          </div>
        </div>
      </header>

      <main
        ref={mainRef}
        role="tabpanel"
        id={`app-tabpanel-${activeTab}`}
        aria-labelledby={`app-tab-${activeTab}`}
        className="order-2 lg:order-3 flex-1 overflow-y-auto overscroll-contain pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
      >
        <div className="mx-auto w-full max-w-6xl px-3 pt-3 pb-[calc(5.75rem+env(safe-area-inset-bottom))] md:px-5 md:pt-4 lg:px-6 lg:py-5">
          {isLegacyWorkersDomain && !dismissedMigrationBanner ? (
            <div
              role="status"
              className="mb-3 flex flex-col gap-2.5 rounded-[3px] border border-amber-500/45 bg-amber-950/40 px-3 py-2.5 text-xs text-amber-100 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 leading-snug sm:flex-1">
                <strong className="font-semibold text-amber-200">
                  RollPageGear has moved to rollpagegear.com.
                </strong>{' '}
                Browser storage is separate per domain — export a Full Backup here
                first, then import it on the new domain to transfer your heroes.
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setBackupOpen(true)}
                  className="fantasy-btn-primary inline-flex min-h-[36px] items-center gap-1.5 rounded-[2px] px-2.5 text-[11px] font-bold touch-manipulation"
                >
                  <HardDriveDownload className="h-3.5 w-3.5" />
                  <span>Full Backup</span>
                </button>
                <a
                  href="https://rollpagegear.com/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="fantasy-btn-iron inline-flex min-h-[36px] items-center gap-1 rounded-[2px] px-2.5 text-[11px] font-bold touch-manipulation"
                >
                  <span>rollpagegear.com</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
                <button
                  type="button"
                  onClick={() => setDismissedMigrationBanner(true)}
                  aria-label="Dismiss migration notice"
                  className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-[2px] text-amber-200/80 hover:bg-black/30 hover:text-amber-100 touch-manipulation"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ) : null}
          {cloudSync?.pendingPull ? (
            <div
              role="alert"
              className="mb-3 flex flex-col gap-2.5 rounded-[3px] border border-red-500/50 bg-red-950/45 px-3 py-2.5 text-xs text-red-100 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 items-start gap-2 leading-snug sm:flex-1">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-300" />
                <span>
                  <strong className="font-semibold text-red-200">
                    Sync conflict detected — Auto-Sync paused.
                  </strong>{' '}
                  {cloudSync.pendingPull.notice}
                </span>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setBackupOpen(true)}
                  className="fantasy-btn-primary inline-flex min-h-[36px] items-center gap-1.5 rounded-[2px] px-2.5 text-[11px] font-bold touch-manipulation"
                >
                  <span>Resolve Conflict</span>
                </button>
              </div>
            </div>
          ) : null}
          {!isLegacyWorkersDomain && !cloudSync?.pendingPull && cloudSync?.evaluation.shouldShowBanner ? (
            <div
              role="status"
              className="mb-3 flex flex-col gap-2.5 rounded-[3px] border border-amber-500/40 bg-amber-950/35 px-3 py-2.5 text-xs text-amber-100 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 items-start gap-2 leading-snug sm:flex-1">
                <Cloud className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                {cloudSync.evaluation.status === 'needs-reconnect' ? (
                  <span>
                    <strong className="font-semibold text-amber-200">
                      Reconnect Cloud Sync ({cloudSync.meta.syncFileName ?? 'sync file'}).
                    </strong>{' '}
                    Your browser requires a quick one-tap confirmation after restarting to resume auto-saving.
                  </span>
                ) : (
                  <span>
                    <strong className="font-semibold text-amber-200">
                      {cloudSync.evaluation.status === 'never-backed-up'
                        ? 'Protect your characters with a backup.'
                        : 'You have unbacked-up character changes.'}
                    </strong>{' '}
                    {cloudSync.supported
                      ? 'Save a quick backup or link a Cloud Sync file (Google Drive / iCloud / OneDrive) for automatic saves.'
                      : 'Save a quick backup to iCloud Drive, Files, or Google Drive so browser data clears cannot lose your heroes.'}
                  </span>
                )}
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                {cloudSync.evaluation.status === 'needs-reconnect' ? (
                  <button
                    type="button"
                    onClick={() => {
                      void cloudSync.reconnectAndSync().then((res) => {
                        if (res.conflict || !res.ok) {
                          setBackupOpen(true);
                        }
                      });
                    }}
                    className="fantasy-btn-primary inline-flex min-h-[36px] items-center gap-1.5 rounded-[2px] px-2.5 text-[11px] font-bold touch-manipulation"
                  >
                    <span>Reconnect</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setBackupOpen(true)}
                    className="fantasy-btn-primary inline-flex min-h-[36px] items-center gap-1.5 rounded-[2px] px-2.5 text-[11px] font-bold touch-manipulation"
                  >
                    <HardDriveDownload className="h-3.5 w-3.5" />
                    <span>Backup / Sync</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void cloudSync.snoozeReminder(24)}
                  className="fantasy-btn-iron inline-flex min-h-[36px] items-center rounded-[2px] px-2.5 text-[11px] font-semibold touch-manipulation"
                >
                  Later (24h)
                </button>
              </div>
            </div>
          ) : null}
          {children}
          <footer className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--fantasy-border-outer)]/50 pt-3 text-[11px] text-[var(--fantasy-muted)]">
            <span>
              RollPageGear (RPG) · 5E Compatible · SRD 5.1 &amp; 5.2 (CC BY 4.0)
            </span>
            <button
              type="button"
              onClick={() => setLicensesOpen(true)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[2px] px-2 text-[11px] font-semibold text-[var(--fantasy-gold)] hover:underline touch-manipulation"
            >
              <Scale className="h-3.5 w-3.5" />
              <span>Licenses &amp; Credits</span>
            </button>
          </footer>
        </div>
      </main>

      <DiceToast />
      <BottomTabBar activeTab={activeTab} onSelectTab={setActiveTab} />
      <DiceTraySheet />
      <EntityPreviewSheet
        target={previewTarget}
        onClose={closeEntityPreview}
        quickAdd={previewQuickAdd}
      />
      <ThemeSettingsSheet
        open={isThemeSettingsOpen}
        onOpenChange={setThemeSettingsOpen}
        config={themeConfig}
        onChange={(next) => {
          setThemeConfig(next);
          applyThemeToDom(next);
          void saveThemeConfig(next);
        }}
      />
    </div>
  );
}
