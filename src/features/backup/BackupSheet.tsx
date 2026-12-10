import * as React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  FileJson,
  HardDriveDownload,
  Loader2,
  Share2,
  ShieldAlert,
  ShieldCheck,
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
  activeCharacter: CharacterRecord | null;
  allCharacters: CharacterRecord[];
  onImported: (firstImportedId: string) => void | Promise<void>;
}

type ConflictStrategy = 'copy' | 'overwrite';

interface StatusNotice {
  tone: 'success' | 'error';
  message: string;
}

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
  activeCharacter,
  allCharacters,
  onImported,
}: BackupSheetProps): React.JSX.Element {
  const setCompendiumSourceOpen = useAppStore((s) => s.setCompendiumSourceOpen);
  const { canInstall, isInstalled, promptInstall } = usePwaInstall();
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const [storageStatus, setStorageStatus] = React.useState<StorageStatus | null>(null);
  const [isLoadingStorage, setIsLoadingStorage] = React.useState(false);
  const [isRequestingPersist, setIsRequestingPersist] = React.useState(false);

  const [isExporting, setIsExporting] = React.useState(false);
  const [exportNotice, setExportNotice] = React.useState<StatusNotice | null>(null);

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

  const isExternal = React.useMemo(() => {
    try { return isDndBeyondCharacterJson(JSON.parse(rawJson)); } catch { return false; }
  }, [rawJson]);
  const parsedBackup = React.useMemo(() => {
    if (rawJson.trim().length === 0) {
      return null;
    }
    return parseBackupJson(rawJson);
  }, [rawJson]);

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
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="h-[90dvh]">
        <DrawerHeader>
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <HardDriveDownload className="h-5 w-5 text-[var(--fantasy-gold)]" />
                <DrawerTitle>Backup &amp; Storage</DrawerTitle>
              </div>
              <DrawerDescription>
                Offline storage persistence, file export &amp; JSON backup (PC, Tablet, Android, iOS)
              </DrawerDescription>
            </div>

            <DrawerClose asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Close Backup & Storage"
                className="shrink-0 text-muted-foreground hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </Button>
            </DrawerClose>
          </div>
        </DrawerHeader>

        <DrawerBody className="space-y-4">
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

          {/* Section 3: Import */}
          <section className="fantasy-card space-y-3 rounded-[3px] p-3.5">
            <div className="flex items-center gap-2">
              <Upload className="h-4 w-4 text-[var(--fantasy-gold)]" />
              <h3 className="font-fantasy text-sm font-bold text-[var(--fantasy-gold)]">
                Import JSON
              </h3>
            </div>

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
                variant="outline"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[44px] justify-start gap-2"
              >
                <FileJson className="h-4 w-4 shrink-0 text-[var(--fantasy-gold)]" />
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
          {/* Legal & Licenses Quick Link */}
          <section className="fantasy-card flex items-center justify-between gap-3 rounded-[3px] p-3.5">
            <div className="min-w-0">
              <h3 className="font-fantasy text-sm font-bold text-[var(--fantasy-gold)]">
                Licenses &amp; Credits
              </h3>
              <p className="text-xs text-muted-foreground">
                MIT, SRD 5.1/5.2 CC BY 4.0 attribution, fonts, and open-source notices.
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
        </DrawerBody>

        <DrawerFooter>
          <DrawerClose asChild>
            <Button
              type="button"
              variant="secondary"
              className="min-h-[44px] w-full"
            >
              Close
            </Button>
          </DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
