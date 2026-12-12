import * as React from 'react';
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  Copy,
  Database,
  FileJson,
  FolderSync,
  HardDriveDownload,
  Link2,
  Loader2,
  Printer,
  RefreshCw,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Unlink,
  Upload,
  X,
} from 'lucide-react';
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
import { compendiumDb } from '@/db/compendiumDb';
import type { CharacterRecord } from '@/db/schemas';
import { userDb } from '@/db/userDb';
import {
  buildBackupBundle,
  importBackupToDatabase,
  parseBackupJson,
  shareOrDownloadBackup,
  type ShareOutcome,
} from '@/features/backup/backupService';
import {
  formatRelativeTime,
  isIosNonStandaloneBrowser,
  recordManualBackup,
  type ReminderIntervalHours,
} from '@/features/backup/cloudSyncService';
import type { CloudBackupSyncState } from '@/features/backup/useCloudBackupSync';
import {
  getStorageStatus,
  requestPersistentStorage,
  type StorageStatus,
} from '@/features/backup/storagePersistence';
import { cn } from '@/lib/utils';
import { usePwaInstall } from '@/hooks/usePwaInstall';
import { isDndBeyondCharacterJson } from '@/import/ddbParser';
import { useAppStore } from '@/store/appStore';

export interface BackupSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode?: 'full' | 'import';
  onBackToImportMenu?: () => void;
  onSwitchToFullMode?: () => void;
  activeCharacter: CharacterRecord | null;
  allCharacters: CharacterRecord[];
  cloudSync?: CloudBackupSyncState;
  onImported: (firstImportedId: string) => void | Promise<void>;
}

const REMINDER_INTERVAL_OPTIONS: ReadonlyArray<{
  hours: ReminderIntervalHours;
  label: string;
}> = [
  { hours: 6, label: '6h' },
  { hours: 24, label: 'Daily' },
  { hours: 72, label: '3 Days' },
  { hours: 168, label: '7 Days' },
  { hours: 0, label: 'Off' },
];

type ConflictStrategy = 'copy' | 'overwrite';

interface StatusNotice {
  tone: 'success' | 'error';
  message: string;
}

const MAX_BACKUP_FILE_BYTES = 50 * 1024 * 1024;

function formatStorageSize(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) {
    return '—';
  }
  if (bytes === 0) {
    return '0 KB';
  }
  const megabyte = 1024 * 1024;
  if (bytes < megabyte) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / megabyte).toFixed(2)} MB`;
}

function toFilenameSlug(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9а-яё_-]+/gi, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned.length > 0 ? cleaned : 'character';
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    error.name === 'AbortError'
  );
}

function getShareOutcomeMessage(outcome: ShareOutcome): string {
  switch (outcome) {
    case 'shared':
      return 'Share sheet opened';
    case 'downloaded':
      return 'JSON file saved';
    case 'copied':
      return 'JSON copied to clipboard';
  }
}

function getCharacterLevel(character: CharacterRecord): number {
  return character.choices.classes.reduce((sum, cls) => sum + cls.level, 0);
}

/**
 * Bottom sheet for iPhone persistent storage inspection, JSON backup export
 * (Web Share API / file download / clipboard), and validated JSON import.
 */
export function BackupSheet({
  open,
  onOpenChange,
  mode = 'full',
  onBackToImportMenu,
  onSwitchToFullMode,
  activeCharacter,
  allCharacters,
  cloudSync,
  onImported,
}: BackupSheetProps): React.JSX.Element {
  const isImportOnly = mode === 'import';
  const setCompendiumSourceOpen = useAppStore((s) => s.setCompendiumSourceOpen);
  const { canInstall, isInstalled, promptInstall } = usePwaInstall();
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const [storageStatus, setStorageStatus] = React.useState<StorageStatus | null>(null);
  const [isLoadingStorage, setIsLoadingStorage] = React.useState(false);
  const [isRequestingPersist, setIsRequestingPersist] = React.useState(false);

  const [isExporting, setIsExporting] = React.useState(false);
  const [exportNotice, setExportNotice] = React.useState<StatusNotice | null>(null);
  const [syncNotice, setSyncNotice] = React.useState<StatusNotice | null>(null);
  const [hasSyncConflict, setHasSyncConflict] = React.useState(false);
  const [isLinkingSync, setIsLinkingSync] = React.useState(false);
  const isIosTab = React.useMemo(() => isIosNonStandaloneBrowser(), []);

  const [rawJson, setRawJson] = React.useState('');
  const [selectedFileName, setSelectedFileName] = React.useState<string | null>(null);
  const [isPasteOpen, setIsPasteOpen] = React.useState(false);
  const [conflictStrategy, setConflictStrategy] = React.useState<ConflictStrategy>('copy');
  const [isImporting, setIsImporting] = React.useState(false);
  const [importNotice, setImportNotice] = React.useState<StatusNotice | null>(null);

  React.useEffect(() => {
    if (!open) return;

    let cancelled = false;
    setIsLoadingStorage(true);
    setExportNotice(null);
    setImportNotice(null);

    void getStorageStatus()
      .then((status) => {
        if (!cancelled) {
          setStorageStatus(status);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingStorage(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open]);

  const pendingPull = cloudSync?.pendingPull ?? null;
  const clearPendingPull = cloudSync?.clearPendingPull;

  React.useEffect(() => {
    if (!open || !pendingPull) return;
    setRawJson(pendingPull.rawJson);
    setSelectedFileName(pendingPull.fileName);
    setHasSyncConflict(true);
    setSyncNotice({
      tone: 'error',
      message: pendingPull.notice,
    });
    clearPendingPull?.();
  }, [open, pendingPull, clearPendingPull]);

  const parsedBackup = React.useMemo(() => {
    if (rawJson.trim().length === 0) {
      return null;
    }
    return parseBackupJson(rawJson);
  }, [rawJson]);

  const isExternal = React.useMemo(() => {
    if (!parsedBackup || parsedBackup.ok || rawJson.length > MAX_BACKUP_FILE_BYTES) {
      return false;
    }
    try {
      return isDndBeyondCharacterJson(JSON.parse(rawJson));
    } catch {
      return false;
    }
  }, [parsedBackup, rawJson]);

  const [missingImportSummary, setMissingImportSummary] = React.useState<{
    spells: number;
    items: number;
    other: number;
    sources: string[];
  } | null>(null);

  React.useEffect(() => {
    if (!parsedBackup || !parsedBackup.ok || parsedBackup.characters.length === 0) {
      setMissingImportSummary(null);
      return;
    }

    let cancelled = false;
    void (async () => {
      const spellIds = new Set<string>();
      const itemIds = new Set<string>();
      const classIds = new Set<string>();
      const subclassIds = new Set<string>();
      const speciesIds = new Set<string>();
      const backgroundIds = new Set<string>();
      const featIds = new Set<string>();

      for (const ch of parsedBackup.characters) {
        if (ch.choices.speciesId) speciesIds.add(ch.choices.speciesId);
        if (ch.choices.backgroundId) backgroundIds.add(ch.choices.backgroundId);
        for (const cls of ch.choices.classes) {
          classIds.add(cls.classId);
          if (cls.subclassId) subclassIds.add(cls.subclassId);
        }
        for (const id of ch.choices.preparedSpellIds) spellIds.add(id);
        for (const id of ch.choices.knownSpellIds ?? []) spellIds.add(id);
        for (const inv of ch.choices.inventory) {
          if (inv.itemId) itemIds.add(inv.itemId);
        }
        for (const vals of Object.values(ch.choices.selections)) {
          for (const v of vals) {
            if (v.startsWith('feat:')) featIds.add(v.slice(5));
          }
        }
      }

      const [
        existingSpells,
        existingItems,
        existingClasses,
        existingSubclasses,
        existingSpecies,
        existingBackgrounds,
        existingFeats,
      ] = await Promise.all([
        compendiumDb.spells.bulkGet([...spellIds]),
        compendiumDb.items.bulkGet([...itemIds]),
        compendiumDb.classes.bulkGet([...classIds]),
        compendiumDb.subclasses.bulkGet([...subclassIds]),
        compendiumDb.species.bulkGet([...speciesIds]),
        compendiumDb.backgrounds.bulkGet([...backgroundIds]),
        compendiumDb.feats.bulkGet([...featIds]),
      ]);

      if (cancelled) return;

      const missingSources = new Set<string>();
      const extractSourceTag = (id: string): void => {
        const last = id.split('_').pop();
        if (last && /^[a-z0-9]{2,8}$/i.test(last)) {
          missingSources.add(last.toUpperCase());
        }
      };

      const countMissing = (
        ids: Set<string>,
        results: Array<unknown | undefined>,
      ): number => {
        let count = 0;
        const arr = [...ids];
        for (let i = 0; i < arr.length; i += 1) {
          if (results[i] === undefined) {
            count += 1;
            extractSourceTag(arr[i]!);
          }
        }
        return count;
      };

      const spells = countMissing(spellIds, existingSpells);
      const items = countMissing(itemIds, existingItems);
      const other =
        countMissing(classIds, existingClasses) +
        countMissing(subclassIds, existingSubclasses) +
        countMissing(speciesIds, existingSpecies) +
        countMissing(backgroundIds, existingBackgrounds) +
        countMissing(featIds, existingFeats);

      if (spells + items + other > 0) {
        setMissingImportSummary({
          spells,
          items,
          other,
          sources: [...missingSources].sort(),
        });
      } else {
        setMissingImportSummary(null);
      }
    })().catch(() => {
      if (!cancelled) setMissingImportSummary(null);
    });

    return () => {
      cancelled = true;
    };
  }, [parsedBackup]);

  const handleRequestPersistence = async (): Promise<void> => {
    setIsRequestingPersist(true);
    try {
      const nextStatus = await requestPersistentStorage();
      setStorageStatus(nextStatus);
    } finally {
      setIsRequestingPersist(false);
    }
  };

  const handleExportActive = async (): Promise<void> => {
    if (!activeCharacter) return;
    setIsExporting(true);
    setExportNotice(null);

    try {
      const bundle = buildBackupBundle([activeCharacter]);
      const slug = toFilenameSlug(activeCharacter.name);
      const outcome = await shareOrDownloadBackup(bundle, `${slug}-character.json`);
      const homebrewCount = await userDb.homebrew.count();
      if (allCharacters.length === 1 && homebrewCount === 0) {
        await recordManualBackup();
      }
      setExportNotice({
        tone: 'success',
        message: getShareOutcomeMessage(outcome),
      });
    } catch (error) {
      if (!isAbortError(error)) {
        const message =
          error instanceof Error
            ? error.message
            : 'Failed to export active character.';
        setExportNotice({ tone: 'error', message });
      }
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportAll = async (): Promise<void> => {
    if (allCharacters.length === 0) return;
    setIsExporting(true);
    setExportNotice(null);

    try {
      const homebrew = await userDb.homebrew.toArray();
      const bundle = buildBackupBundle(allCharacters, homebrew);
      const outcome = await shareOrDownloadBackup(bundle);
      await recordManualBackup();
      setExportNotice({
        tone: 'success',
        message: getShareOutcomeMessage(outcome),
      });
    } catch (error) {
      if (!isAbortError(error)) {
        const message =
          error instanceof Error
            ? error.message
            : 'Failed to create full backup.';
        setExportNotice({ tone: 'error', message });
      }
    } finally {
      setIsExporting(false);
    }
  };

  const handleFileChange = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ): Promise<void> => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setImportNotice(null);
    if (file.size > MAX_BACKUP_FILE_BYTES) {
      setImportNotice({
        tone: 'error',
        message: `Backup file is too large (${Math.round(file.size / (1024 * 1024))} MB). Maximum supported size is 50 MB.`,
      });
      return;
    }
    try {
      const text = await file.text();
      setRawJson(text);
      setSelectedFileName(file.name);
    } catch {
      setImportNotice({
        tone: 'error',
        message: 'Failed to read the selected file.',
      });
    }
  };

  const handleConfirmImport = async (): Promise<void> => {
    if (!parsedBackup || !parsedBackup.ok) return;
    if (parsedBackup.characters.length === 0 && parsedBackup.homebrew.length === 0) {
      setImportNotice({
        tone: 'error',
        message: 'No characters or homebrew records found in this file.',
      });
      return;
    }

    setIsImporting(true);
    setImportNotice(null);

    try {
      const { importedIds, homebrewCount } = await importBackupToDatabase(
        parsedBackup.characters,
        parsedBackup.homebrew,
        { conflictStrategy },
      );

      const firstImportedId = importedIds[0];
      if (firstImportedId) {
        await onImported(firstImportedId);
      }

      setRawJson('');
      setSelectedFileName(null);
      setIsPasteOpen(false);
      if (firstImportedId) {
        onOpenChange(false);
      } else {
        setImportNotice({
          tone: 'success',
          message: `Imported ${homebrewCount} homebrew record(s).`,
        });
      }
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Failed to save imported data to local database.';
      setImportNotice({ tone: 'error', message });
    } finally {
      setIsImporting(false);
    }
  };

  const importCharacterCount =
    parsedBackup && parsedBackup.ok ? parsedBackup.characters.length : 0;

  return (
    <Drawer direction="top" open={open} onOpenChange={onOpenChange}>
      <DrawerContent
        desktopCenter
        className={
          isImportOnly
            ? 'max-h-[88dvh] md:max-h-[84dvh] md:max-w-lg'
            : 'h-[88dvh] md:h-[84dvh] md:max-h-[84dvh]'
        }
      >
        <DrawerHeader>
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                {isImportOnly ? (
                  <Upload className="h-5 w-5 text-[var(--fantasy-gold)]" />
                ) : (
                  <HardDriveDownload className="h-5 w-5 text-[var(--fantasy-gold)]" />
                )}
                <DrawerTitle>
                  {isImportOnly ? 'Import RollPageGear Backup' : 'Backup & Storage'}
                </DrawerTitle>
              </div>
              <DrawerDescription>
                {isImportOnly
                  ? 'Select a .json backup file or paste JSON exported from RollPageGear.'
                  : 'Offline storage persistence, file export & JSON backup (PC, Tablet, Android, iOS)'}
              </DrawerDescription>
            </div>

            <DrawerClose asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label={
                  isImportOnly ? 'Close Import RollPageGear Backup' : 'Close Backup & Storage'
                }
                className="shrink-0 text-muted-foreground hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </Button>
            </DrawerClose>
          </div>
        </DrawerHeader>

        <DrawerBody className="space-y-4">
          {!isImportOnly ? (
            <>
          {/* Quick Link to Compendium Library Sources */}
          <section className="fantasy-card flex items-center justify-between gap-3 rounded-[3px] p-3.5">
            <div className="min-w-0">
              <h3 className="font-fantasy text-sm font-bold text-[var(--fantasy-gold)]">
                Compendium Library Sources
              </h3>
              <p className="text-xs text-muted-foreground">
                Load a local pack (.json) or remote GitHub URL into offline storage.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                onOpenChange(false);
                setCompendiumSourceOpen(true);
              }}
              className="fantasy-btn-iron min-h-[44px] shrink-0 rounded-[2px] px-3 text-xs font-bold"
            >
              Manage
            </Button>
          </section>

          {/* Print / Save PDF */}
          {activeCharacter ? (
            <section className="fantasy-card flex items-center justify-between gap-3 rounded-[3px] p-3.5">
              <div className="min-w-0">
                <h3 className="font-fantasy text-sm font-bold text-[var(--fantasy-gold)]">
                  Print / Save PDF Sheet
                </h3>
                <p className="text-xs text-muted-foreground">
                  Print the current character view with a clean ink-friendly layout.
                </p>
              </div>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  onOpenChange(false);
                  window.setTimeout(() => window.print(), 180);
                }}
                className="fantasy-btn-iron min-h-[44px] shrink-0 gap-1.5 rounded-[2px] px-3 text-xs font-bold"
              >
                <Printer className="h-4 w-4 text-[var(--fantasy-gold)]" />
                <span>Print</span>
              </Button>
            </section>
          ) : null}

          {/* BYO Cloud Folder Auto-Sync & Backup Reminders */}
          {cloudSync ? (
            <section className="fantasy-card space-y-3 rounded-[3px] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Cloud className="h-4 w-4 text-[var(--fantasy-gold)]" />
                  <h3 className="font-fantasy text-sm font-bold text-[var(--fantasy-gold)]">
                    Cloud Folder Sync &amp; Reminders
                  </h3>
                </div>
                {cloudSync.evaluation.status === 'auto-synced' ? (
                  <Badge variant="emerald" className="gap-1">
                    <CheckCircle2 className="h-3 w-3" />
                    <span>Auto-Sync Active</span>
                  </Badge>
                ) : cloudSync.evaluation.status === 'needs-reconnect' ? (
                  <Badge variant="edition2014" className="gap-1">
                    <AlertCircle className="h-3 w-3" />
                    <span>Needs Permission</span>
                  </Badge>
                ) : cloudSync.evaluation.status === 'backed-up' ? (
                  <Badge variant="emerald" className="gap-1">
                    <CheckCircle2 className="h-3 w-3" />
                    <span>Up to Date</span>
                  </Badge>
                ) : cloudSync.evaluation.status === 'empty' ? (
                  <Badge variant="secondary">No Heroes Yet</Badge>
                ) : (
                  <Badge variant="edition2014" className="gap-1">
                    <Bell className="h-3 w-3" />
                    <span>Backup Recommended</span>
                  </Badge>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-[var(--fantasy-border-outer)]/60 bg-background/60 px-3 py-2 text-xs">
                <span className="text-muted-foreground">Last full backup / sync</span>
                <span className="font-mono font-semibold text-foreground">
                  {formatRelativeTime(cloudSync.meta.lastBackupAt)}
                </span>
              </div>

              {cloudSync.supported ? (
                cloudSync.linkedHandle ? (
                  <div className="space-y-2.5 rounded-[2px] border border-[var(--fantasy-border-outer)]/70 bg-black/25 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                          <FolderSync className="h-3.5 w-3.5 shrink-0 text-[var(--fantasy-gold)]" />
                          <span className="truncate">{cloudSync.linkedHandle.name}</span>
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          {cloudSync.isSyncing
                            ? 'Saving changes...'
                            : cloudSync.meta.lastSyncAt
                              ? `Last file sync: ${formatRelativeTime(cloudSync.meta.lastSyncAt)}`
                              : 'Linked — click Sync Now to write'}
                        </p>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={cloudSync.meta.autoSyncEnabled}
                        onClick={() =>
                          void cloudSync.setAutoSyncEnabled(!cloudSync.meta.autoSyncEnabled)
                        }
                        className={cn(
                          'inline-flex min-h-[36px] items-center gap-1.5 rounded-[2px] px-2.5 text-[11px] font-bold transition-colors touch-manipulation',
                          cloudSync.meta.autoSyncEnabled
                            ? 'fantasy-btn-emerald'
                            : 'fantasy-btn-iron',
                        )}
                      >
                        <span>
                          Auto-Sync: {cloudSync.meta.autoSyncEnabled ? 'ON' : 'OFF'}
                        </span>
                      </button>
                    </div>

                    {cloudSync.meta.lastSyncError ? (
                      <div className="space-y-2 rounded-[2px] border border-red-500/40 bg-red-950/35 p-2.5 text-[11px] text-red-200">
                        <p>{cloudSync.meta.lastSyncError}</p>
                        {hasSyncConflict ? (
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={cloudSync.isSyncing || allCharacters.length === 0}
                            onClick={async () => {
                              setSyncNotice(null);
                              const res = await cloudSync.syncNow(true);
                              if (res.ok) {
                                setHasSyncConflict(false);
                                setSyncNotice({
                                  tone: 'success',
                                  message:
                                    'Overwrote linked file with local data. You can re-enable Auto-Sync above.',
                                });
                              } else {
                                setSyncNotice({
                                  tone: 'error',
                                  message: res.error ?? 'Failed to overwrite linked file.',
                                });
                              }
                            }}
                            className="fantasy-btn-danger min-h-[36px] w-full rounded-[2px] text-[11px] font-bold"
                          >
                            Overwrite Cloud File with Local Data
                          </Button>
                        ) : null}
                      </div>
                    ) : null}

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <Button
                        type="button"
                        disabled={cloudSync.isSyncing || allCharacters.length === 0}
                        onClick={async () => {
                          setSyncNotice(null);
                          const res =
                            cloudSync.permission !== 'granted'
                              ? await cloudSync.reconnectAndSync()
                              : await cloudSync.syncNow();
                          if (res.conflict) {
                            setHasSyncConflict(true);
                            setRawJson(res.conflict.rawJson);
                            setSelectedFileName(res.conflict.fileName);
                            setSyncNotice({
                              tone: 'error',
                              message:
                                res.error ??
                                'Linked file changed externally — review Import Preview below before overwriting.',
                            });
                            return;
                          }
                          if (res.ok) {
                            setHasSyncConflict(false);
                          }
                          setSyncNotice(
                            res.ok
                              ? { tone: 'success', message: 'Synced to linked file.' }
                              : {
                                  tone: 'error',
                                  message: res.error ?? 'Failed to write sync file.',
                                },
                          );
                        }}
                        className="fantasy-btn-primary min-h-[42px] gap-1.5 rounded-[2px] text-xs font-bold"
                      >
                        {cloudSync.isSyncing ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {cloudSync.permission !== 'granted'
                            ? 'Reconnect & Sync'
                            : 'Sync Now'}
                        </span>
                      </Button>

                      <Button
                        type="button"
                        variant="secondary"
                        disabled={cloudSync.isSyncing}
                        onClick={async () => {
                          setSyncNotice(null);
                          const res = await cloudSync.pullFromLinkedFile();
                          if (!res.ok || !res.pulled) {
                            setSyncNotice({
                              tone: 'error',
                              message: res.error ?? 'Failed to read linked file.',
                            });
                            return;
                          }
                          setRawJson(res.pulled.rawJson);
                          setSelectedFileName(res.pulled.fileName);
                          setSyncNotice({
                            tone: 'success',
                            message: `Loaded "${res.pulled.fileName}" into Import Preview below (Auto-Sync paused until you finish importing).`,
                          });
                        }}
                        className="fantasy-btn-iron min-h-[42px] gap-1.5 rounded-[2px] text-xs font-bold"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        <span>Pull from File</span>
                      </Button>

                      <Button
                        type="button"
                        variant="secondary"
                        onClick={async () => {
                          await cloudSync.unlinkFile();
                          setSyncNotice({
                            tone: 'success',
                            message: 'Unlinked sync file.',
                          });
                        }}
                        className="fantasy-btn-iron min-h-[42px] gap-1.5 rounded-[2px] text-xs font-semibold text-red-200"
                      >
                        <Unlink className="h-3.5 w-3.5" />
                        <span>Unlink</span>
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Automatically save a local <code className="font-mono text-foreground">.json</code>{' '}
                      backup file on your device. Place it inside your desktop{' '}
                      <strong>Google Drive</strong>, <strong>iCloud Drive</strong>,{' '}
                      <strong>OneDrive</strong>, or <strong>Dropbox</strong> folder so your cloud drive
                      app syncs it across devices — with zero accounts or RollPageGear servers.
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <Button
                        type="button"
                        disabled={isLinkingSync}
                        onClick={async () => {
                          setSyncNotice(null);
                          setIsLinkingSync(true);
                          try {
                            const res = await cloudSync.linkAndSyncFile('create');
                            setSyncNotice(
                              res.ok
                                ? {
                                    tone: 'success',
                                    message: `Auto-Sync linked to "${res.fileName}".`,
                                  }
                                : {
                                    tone: 'error',
                                    message: res.error ?? 'Failed to link sync file.',
                                  },
                            );
                          } catch (error) {
                            if (!isAbortError(error)) {
                              setSyncNotice({
                                tone: 'error',
                                message:
                                  error instanceof Error
                                    ? error.message
                                    : 'Failed to create sync file.',
                              });
                            }
                          } finally {
                            setIsLinkingSync(false);
                          }
                        }}
                        className="fantasy-btn-primary min-h-[44px] gap-1.5 rounded-[2px] text-xs font-bold"
                      >
                        <FolderSync className="h-4 w-4" />
                        <span>Create Sync File</span>
                      </Button>

                      <Button
                        type="button"
                        variant="secondary"
                        disabled={isLinkingSync}
                        onClick={async () => {
                          setSyncNotice(null);
                          setIsLinkingSync(true);
                          try {
                            const res = await cloudSync.linkAndSyncFile('open');
                            if (!res.ok) {
                              setSyncNotice({
                                tone: 'error',
                                message: res.error ?? 'Failed to link existing sync file.',
                              });
                              return;
                            }
                            if (res.pulled) {
                              setRawJson(res.pulled.rawJson);
                              setSelectedFileName(res.pulled.fileName);
                            }
                            setSyncNotice({
                              tone: 'success',
                              message: `Linked "${res.fileName}" with Auto-Sync paused — review & import characters below, then turn Auto-Sync ON.`,
                            });
                          } catch (error) {
                            if (!isAbortError(error)) {
                              setSyncNotice({
                                tone: 'error',
                                message:
                                  error instanceof Error
                                    ? error.message
                                    : 'Failed to link existing sync file.',
                              });
                            }
                          } finally {
                            setIsLinkingSync(false);
                          }
                        }}
                        className="fantasy-btn-iron min-h-[44px] gap-1.5 rounded-[2px] text-xs font-bold"
                      >
                        <Link2 className="h-4 w-4" />
                        <span>Link Existing File</span>
                      </Button>
                    </div>
                  </div>
                )
              ) : (
                <div className="space-y-2.5">
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Background file writing is not supported in this browser (e.g. iOS Safari or
                    Firefox). Save directly to <strong>iCloud Drive</strong>,{' '}
                    <strong>Files</strong>, or <strong>Google Drive</strong> via the share sheet in
                    one tap:
                  </p>
                  <Button
                    type="button"
                    disabled={allCharacters.length === 0 || isExporting}
                    onClick={() => void handleExportAll()}
                    className="fantasy-btn-primary min-h-[44px] w-full gap-2 rounded-[2px] text-xs font-bold"
                  >
                    <Share2 className="h-4 w-4" />
                    <span>Save / Share to iCloud or Cloud Drive</span>
                  </Button>
                  {isIosTab ? (
                    <div className="rounded-[2px] border border-amber-500/40 bg-amber-950/35 px-3 py-2 text-[11px] leading-relaxed text-amber-100">
                      <strong className="text-amber-200">iOS Safari tip:</strong> Safari may clear
                      data for websites not opened for 7 days. Add RollPageGear to your{' '}
                      <strong>Home Screen (Share → Add to Home Screen)</strong> for protected
                      offline storage.
                    </div>
                  ) : null}
                </div>
              )}

              {syncNotice ? (
                <div
                  role="status"
                  className={cn(
                    'flex items-center gap-2 rounded-[2px] border px-3 py-2 text-xs',
                    syncNotice.tone === 'success'
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                      : 'border-red-500/40 bg-red-500/10 text-red-200',
                  )}
                >
                  {syncNotice.tone === 'success' ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                  ) : (
                    <AlertCircle className="h-4 w-4 shrink-0" />
                  )}
                  <span>{syncNotice.message}</span>
                </div>
              ) : null}

              {/* Reminder Frequency Selector (used when Auto-Sync is not active) */}
              <div className="space-y-1.5 border-t border-[var(--fantasy-border-outer)]/50 pt-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-foreground/90">
                    <Bell className="h-3.5 w-3.5 text-[var(--fantasy-gold)]" />
                    <span>Backup Reminder (when Auto-Sync is off)</span>
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Backup reminder frequency">
                  {REMINDER_INTERVAL_OPTIONS.map((opt) => {
                    const active = cloudSync.meta.reminderIntervalHours === opt.hours;
                    return (
                      <button
                        key={opt.hours}
                        type="button"
                        aria-pressed={active}
                        onClick={() => void cloudSync.setReminderInterval(opt.hours)}
                        className="fantasy-chip min-h-[36px] px-2.5 text-xs touch-manipulation"
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>
          ) : null}

          {/* Section 1: Persistent Storage */}
          <section className="fantasy-card space-y-3 rounded-[3px] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Database className="h-4 w-4 text-[var(--fantasy-gold)]" />
                <h3 className="font-fantasy text-sm font-bold text-[var(--fantasy-gold)]">
                  Persistent Storage
                </h3>
              </div>

              {isLoadingStorage && storageStatus === null ? (
                <Badge variant="secondary" className="gap-1">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>Checking...</span>
                </Badge>
              ) : storageStatus?.persisted ? (
                <Badge variant="emerald" className="gap-1">
                  <ShieldCheck className="h-3 w-3" />
                  <span>Persistent Active</span>
                </Badge>
              ) : (
                <Badge variant="edition2024" className="gap-1">
                  <ShieldAlert className="h-3 w-3" />
                  <span>Not Persisted</span>
                </Badge>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-[2px] border border-[var(--fantasy-border-outer)]/60 bg-background/60 px-3 py-2 text-xs">
              <div>
                <div className="text-muted-foreground">Used</div>
                <div className="font-mono font-semibold text-foreground">
                  {formatStorageSize(storageStatus?.usageBytes ?? null)}
                </div>
              </div>
              <div>
                <div className="text-muted-foreground">Browser Quota</div>
                <div className="font-mono font-semibold text-foreground">
                  {formatStorageSize(storageStatus?.quotaBytes ?? null)}
                </div>
              </div>
            </div>

            <Button
              type="button"
              variant="outline"
              disabled={isRequestingPersist || isLoadingStorage}
              onClick={() => void handleRequestPersistence()}
              className="min-h-[44px] w-full justify-center gap-2"
            >
              {isRequestingPersist ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
              )}
              <span>Request Persistent Storage</span>
            </Button>

            {canInstall && !isInstalled ? (
              <Button
                type="button"
                onClick={() => void promptInstall()}
                className="fantasy-btn-primary min-h-[44px] w-full justify-center gap-2 rounded-[2px]"
              >
                <HardDriveDownload className="h-4 w-4" />
                <span>Install App (Offline PWA)</span>
              </Button>
            ) : null}

            <p className="text-xs leading-relaxed text-muted-foreground">
              Works offline on PC, tablets, Android, and iOS. Install via your browser&apos;s
              &quot;Install App&quot; / &quot;Add to Home Screen&quot; menu and periodically
              export a JSON backup to your device or cloud drive.
            </p>
          </section>

          {/* Section 2: Export */}
          <section className="fantasy-card space-y-3 rounded-[3px] p-3.5">
            <div className="flex items-center gap-2">
              <Share2 className="h-4 w-4 text-sky-400" />
              <h3 className="font-fantasy text-sm font-bold text-[var(--fantasy-gold)]">
                Export (iCloud Drive / Files)
              </h3>
            </div>

            <div className="space-y-2">
              <Button
                type="button"
                variant="outline"
                disabled={!activeCharacter || isExporting}
                onClick={() => void handleExportActive()}
                className="min-h-[44px] w-full justify-start gap-2"
              >
                {isExporting ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                ) : (
                  <Share2 className="h-4 w-4 shrink-0 text-sky-400" />
                )}
                <span className="truncate">
                  Export Active Character
                </span>
              </Button>

              <Button
                type="button"
                disabled={allCharacters.length === 0 || isExporting}
                onClick={() => void handleExportAll()}
                className="min-h-[44px] w-full justify-start gap-2"
              >
                {isExporting ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                ) : (
                  <HardDriveDownload className="h-4 w-4 shrink-0" />
                )}
                <span>
                  Full Backup (All Characters: {allCharacters.length})
                </span>
              </Button>
            </div>

            {exportNotice ? (
              <div
                role="status"
                className={cn(
                  'flex items-center gap-2 rounded-[2px] border px-3 py-2 text-xs',
                  exportNotice.tone === 'success'
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                    : 'border-red-500/35 bg-red-500/10 text-red-200',
                )}
              >
                {exportNotice.tone === 'success' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
                )}
                <span>{exportNotice.message}</span>
              </div>
            ) : null}
          </section>
            </>
          ) : null}

          {/* Section 3: Import */}
          <section
            className={
              isImportOnly ? 'space-y-3' : 'fantasy-card space-y-3 rounded-[3px] p-3.5'
            }
          >
            {!isImportOnly ? (
              <div className="flex items-center gap-2">
                <Upload className="h-4 w-4 text-[var(--fantasy-gold)]" />
                <h3 className="font-fantasy text-sm font-bold text-[var(--fantasy-gold)]">
                  Import JSON
                </h3>
              </div>
            ) : null}

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={(event) => void handleFileChange(event)}
              className="sr-only"
              aria-label="Choose backup JSON file"
            />

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Button
                type="button"
                variant={isImportOnly ? 'default' : 'outline'}
                onClick={() => fileInputRef.current?.click()}
                className={cn(
                  'min-h-[44px] justify-start gap-2',
                  isImportOnly && 'fantasy-btn-primary rounded-[2px] font-bold',
                )}
              >
                <FileJson
                  className={cn(
                    'h-4 w-4 shrink-0',
                    isImportOnly ? 'text-current' : 'text-[var(--fantasy-gold)]',
                  )}
                />
                <span className="truncate">
                  {selectedFileName ?? 'Choose .json File'}
                </span>
              </Button>

              <Button
                type="button"
                variant="outline"
                onClick={() => setIsPasteOpen((prev) => !prev)}
                className="min-h-[44px] justify-between gap-2"
              >
                <span className="flex items-center gap-2">
                  <Copy className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span>Paste JSON</span>
                </span>
                {isPasteOpen ? (
                  <ChevronUp className="h-4 w-4 shrink-0 text-muted-foreground" />
                ) : (
                  <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                )}
              </Button>
            </div>

            {isPasteOpen ? (
              <div className="space-y-1.5">
                <textarea
                  value={rawJson}
                  onChange={(event) => {
                    setRawJson(event.target.value);
                    setSelectedFileName(null);
                    setImportNotice(null);
                  }}
                  rows={5}
                  placeholder="Paste BackupBundle or CharacterRecord JSON..."
                  className="min-h-[120px] w-full rounded-[2px] border border-[var(--fantasy-border-outer)] bg-background/80 px-3 py-2 font-mono text-base text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                {rawJson.length > 0 ? (
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => {
                        setRawJson('');
                        setSelectedFileName(null);
                        setImportNotice(null);
                      }}
                      className="min-h-[44px] px-3 text-xs text-muted-foreground hover:text-foreground"
                    >
                      Clear JSON
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : null}

            {isExternal ? (
              <Button
                type="button"
                variant="secondary"
                className="fantasy-btn-iron min-h-[44px] w-full"
                onClick={() => useAppStore.getState().openExternalImport(rawJson)}
              >
                Open External Sheet Converter with this JSON
              </Button>
            ) : parsedBackup && !parsedBackup.ok ? (
              <div className="space-y-1 rounded-[2px] border border-red-500/35 bg-red-500/10 p-3 text-xs text-red-200">
                <div className="flex items-center gap-1.5 font-semibold text-red-300">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>JSON Validation Errors</span>
                </div>
                <ul className="list-disc space-y-0.5 pl-4">
                  {parsedBackup.errors.map((err, index) => (
                    <li key={`${index}-${err}`}>{err}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            {parsedBackup && parsedBackup.ok ? (
              <div className="space-y-3 rounded-[2px] border border-emerald-500/30 bg-emerald-500/5 p-3">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-emerald-300">
                    Ready to import: {parsedBackup.characters.length} character(s)
                  </span>
                  {parsedBackup.homebrew.length > 0 ? (
                    <Badge variant="secondary">
                      Homebrew: {parsedBackup.homebrew.length}
                    </Badge>
                  ) : null}
                </div>

                {parsedBackup.characters.length > 0 ? (
                  <ul className="space-y-1.5">
                    {parsedBackup.characters.map((char) => (
                      <li
                        key={char.id}
                        className="flex items-center justify-between gap-2 rounded-md border border-[var(--fantasy-border-outer)]/60 bg-background/70 px-2.5 py-2 text-xs"
                      >
                        <span className="truncate font-semibold text-foreground">
                          {char.name}
                        </span>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <Badge
                            variant={
                              char.edition === '2024'
                                ? 'edition2024'
                                : 'edition2014'
                            }
                          >
                            {char.edition}
                          </Badge>
                          <span className="font-mono text-muted-foreground">
                            Lv. {getCharacterLevel(char)}
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : null}

                {missingImportSummary ? (
                  <div
                    role="status"
                    className="space-y-2 rounded-[2px] border border-amber-500/45 bg-amber-950/35 p-2.5 text-xs text-amber-100"
                  >
                    <p className="font-semibold text-amber-200">
                      Some referenced entries are not in the active library
                    </p>
                    <p className="text-[11px] leading-snug text-amber-100/90">
                      Missing:{' '}
                      {[
                        missingImportSummary.spells > 0
                          ? `${missingImportSummary.spells} spell(s)`
                          : null,
                        missingImportSummary.items > 0
                          ? `${missingImportSummary.items} item(s)`
                          : null,
                        missingImportSummary.other > 0
                          ? `${missingImportSummary.other} class/subclass/origin/feat entry(s)`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(', ')}
                      {missingImportSummary.sources.length > 0
                        ? ` (sources: ${missingImportSummary.sources.join(', ')})`
                        : ''}
                      . Original references are preserved on import — install a
                      custom compendium pack to display full cards without
                      re-importing.
                    </p>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => {
                        onOpenChange(false);
                        setCompendiumSourceOpen(true);
                      }}
                      className="fantasy-btn-iron min-h-[38px] w-full text-[11px] font-bold"
                    >
                      Open Compendium Sources
                    </Button>
                  </div>
                ) : null}

                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-foreground/90">
                    On ID conflict:
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <Button
                      type="button"
                      variant={conflictStrategy === 'copy' ? 'default' : 'outline'}
                      onClick={() => setConflictStrategy('copy')}
                      className="min-h-[44px] justify-center text-xs"
                    >
                      Create Copy (New ID)
                    </Button>
                    <Button
                      type="button"
                      variant={
                        conflictStrategy === 'overwrite' ? 'default' : 'outline'
                      }
                      onClick={() => setConflictStrategy('overwrite')}
                      className="min-h-[44px] justify-center text-xs"
                    >
                      Overwrite by ID
                    </Button>
                  </div>
                </div>

                <Button
                  type="button"
                  disabled={
                    isImporting ||
                    (parsedBackup.characters.length === 0 &&
                      parsedBackup.homebrew.length === 0)
                  }
                  onClick={() => void handleConfirmImport()}
                  className="min-h-[44px] w-full justify-center gap-2"
                >
                  {isImporting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Upload className="h-4 w-4" />
                  )}
                  <span>Import ({importCharacterCount})</span>
                </Button>
              </div>
            ) : null}

            {importNotice ? (
              <div
                role="status"
                className={cn(
                  'flex items-center gap-2 rounded-[2px] border px-3 py-2 text-xs',
                  importNotice.tone === 'success'
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                    : 'border-red-500/35 bg-red-500/10 text-red-200',
                )}
              >
                {importNotice.tone === 'success' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
                )}
                <span>{importNotice.message}</span>
              </div>
            ) : null}
          </section>
          {isImportOnly && onSwitchToFullMode ? (
            <div className="border-t border-[var(--fantasy-border-outer)]/50 pt-2.5 text-center">
              <button
                type="button"
                onClick={onSwitchToFullMode}
                className="text-xs text-muted-foreground underline-offset-4 hover:text-[var(--fantasy-gold)] hover:underline"
              >
                Need Cloud Folder Sync or Export? Open full Backup &amp; Storage
              </button>
            </div>
          ) : null}
          {!isImportOnly ? (
            /* Legal & Licenses Quick Link */
            <section className="fantasy-card flex items-center justify-between gap-3 rounded-[3px] p-3.5">
              <div className="min-w-0">
                <h3 className="font-fantasy text-sm font-bold text-[var(--fantasy-gold)]">
                  Licenses &amp; Credits
                </h3>
                <p className="text-xs text-muted-foreground">
                  AGPL-3.0, SRD 5.1/5.2 CC BY 4.0 attribution, fonts, and open-source notices.
                </p>
              </div>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  onOpenChange(false);
                  useAppStore.getState().setLicensesOpen(true);
                }}
                className="fantasy-btn-iron min-h-[44px] shrink-0 rounded-[2px] px-3 text-xs font-bold"
              >
                View
              </Button>
            </section>
          ) : null}
        </DrawerBody>

        <DrawerFooter>
          {isImportOnly && onBackToImportMenu ? (
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={onBackToImportMenu}
                className="fantasy-btn-iron min-h-[44px] rounded-[2px] text-xs font-bold"
              >
                Back
              </Button>
              <DrawerClose asChild>
                <Button
                  type="button"
                  variant="secondary"
                  className="min-h-[44px] w-full"
                >
                  Close
                </Button>
              </DrawerClose>
            </div>
          ) : (
            <DrawerClose asChild>
              <Button
                type="button"
                variant="secondary"
                className="min-h-[44px] w-full"
              >
                Close
              </Button>
            </DrawerClose>
          )}
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
