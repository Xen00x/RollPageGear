import * as React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  FileArchive,
  FileUp,
  Globe,
  History,
  Loader2,
  RotateCcw,
  ShieldAlert,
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
import { Input } from '@/components/ui/input';
import { compendiumClient } from '@/db/compendiumClient';
import { compendiumDb } from '@/db/compendiumDb';
import {
  exportActiveCompendiumPack,
  getCompendiumSourceMeta,
  getPreviousLibrarySnapshotSummary,
  type CompendiumPackFile,
  type CompendiumSourceMeta,
  type PreviousLibrarySummary,
} from '@/db/compendiumImporter';
import type { CompendiumLicenseMeta, LicenseBasis } from '@/db/schemas';
import { userDb } from '@/db/userDb';
import { USER_LIBRARY_LIMITS } from '@/features/compendium/safeZipReader';
import {
  checkCharactersAgainstPack,
  type CharacterMissingRefsSummary,
  type UserLibraryPreview,
} from '@/features/compendium/userLibraryConverter';
import { useAppStore } from '@/store/appStore';

export interface CompendiumSourceSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function validateRemoteCompendiumUrlInput(raw: string): {
  valid: boolean;
  error: string | null;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, error: null };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      error:
        'Enter a valid https:// URL pointing to a .json pack file or a folder with manifest.json.',
    };
  }
  if (parsed.username || parsed.password) {
    return {
      valid: false,
      error: 'URLs containing embedded credentials are not supported.',
    };
  }
  const host = parsed.hostname.toLowerCase();
  const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocal)) {
    return {
      valid: false,
      error: 'Only https:// URLs are supported (http:// is allowed only for localhost).',
    };
  }
  const hasDomainDot = /^[^.\s]+\.[^.\s]+/.test(host);
  if (!isLocal && !hasDomainDot) {
    return {
      valid: false,
      error: 'URL must include a valid domain name (for example raw.githubusercontent.com).',
    };
  }
  return { valid: true, error: null };
}

function formatLicenseBasisLabel(license?: CompendiumLicenseMeta | null): string {
  if (!license) return 'Unspecified';
  if (license.licenseName && license.licenseName.trim().length > 0) {
    return license.licenseName.trim();
  }
  const map: Record<LicenseBasis, string> = {
    'cc-by-4.0': 'CC BY 4.0',
    'ogl-1.0a': 'OGL 1.0a',
    'original-homebrew': 'Original Homebrew',
    'custom-permission': 'Custom Permission',
    unspecified: 'Unspecified',
  };
  return map[license.licenseBasis] ?? 'Unspecified';
}

function toDownloadSlug(label: string): string {
  const slug = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug.length > 0 ? slug.slice(0, 64) : 'custom-library';
}

function triggerLocalJsonDownload(pack: CompendiumPackFile, filename: string): void {
  const json = JSON.stringify(pack, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function CompendiumSourceSheet({
  open,
  onOpenChange,
}: CompendiumSourceSheetProps): React.JSX.Element {
  const manifest = useAppStore((s) => s.manifest);
  const setManifest = useAppStore((s) => s.setManifest);
  const setSyncStatus = useAppStore((s) => s.setSyncStatus);
  const setSyncProgress = useAppStore((s) => s.setSyncProgress);
  const setSyncError = useAppStore((s) => s.setSyncError);
  const bumpCompendiumRevision = useAppStore((s) => s.bumpCompendiumRevision);

  const [sourceMeta, setSourceMeta] = React.useState<CompendiumSourceMeta | null>(null);
  const [previousSnapshot, setPreviousSnapshot] =
    React.useState<PreviousLibrarySummary | null>(null);
  const [editionSplit, setEditionSplit] = React.useState<{
    y2014: number;
    y2024: number;
  } | null>(null);
  const [remoteUrl, setRemoteUrl] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [canCancel, setCanCancel] = React.useState(false);
  const [statusLabel, setStatusLabel] = React.useState<string | null>(null);
  const [progressPct, setProgressPct] = React.useState<number>(0);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [successMessage, setSuccessMessage] = React.useState<string | null>(null);

  const [preview, setPreview] = React.useState<UserLibraryPreview | null>(null);
  const [missingCharRefs, setMissingCharRefs] = React.useState<
    CharacterMissingRefsSummary[]
  >([]);

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const abortControllerRef = React.useRef<AbortController | null>(null);

  const refreshSourceMeta = React.useCallback(async () => {
    try {
      const [meta, prevSnap, spells2014, spells2024, classes2014, classes2024] =
        await Promise.all([
          getCompendiumSourceMeta(compendiumDb),
          getPreviousLibrarySnapshotSummary(compendiumDb),
          compendiumDb.spells.where('edition').equals('2014').count(),
          compendiumDb.spells.where('edition').equals('2024').count(),
          compendiumDb.classes.where('edition').equals('2014').count(),
          compendiumDb.classes.where('edition').equals('2024').count(),
        ]);
      setSourceMeta(meta);
      setPreviousSnapshot(prevSnap);
      setEditionSplit({
        y2014: spells2014 + classes2014,
        y2024: spells2024 + classes2024,
      });
      if (meta?.url) {
        setRemoteUrl((prev) => (prev.trim().length > 0 ? prev : meta.url ?? ''));
      }
    } catch {
      setSourceMeta(null);
      setPreviousSnapshot(null);
      setEditionSplit(null);
    }
  }, []);

  React.useEffect(() => {
    if (!open) {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      return;
    }
    setErrorMessage(null);
    setSuccessMessage(null);
    void refreshSourceMeta();
  }, [open, refreshSourceMeta]);

  const totalCount = React.useMemo(() => {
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

  const handleCancelOperation = (): void => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
  };

  const handleFileChange = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ): Promise<void> => {
    const fileList = event.target.files;
    const files = fileList ? Array.from(fileList) : [];
    event.target.value = '';
    if (files.length === 0) return;

    const controller = new AbortController();
    abortControllerRef.current = controller;

    setBusy(true);
    setCanCancel(true);
    setPreview(null);
    setMissingCharRefs([]);
    setErrorMessage(null);
    setSuccessMessage(null);
    setStatusLabel(
      files.length === 1
        ? `Reading ${files[0]!.name}...`
        : `Reading ${files.length} selected files...`,
    );
    setProgressPct(5);

    try {
      const inputs = [];
      for (const file of files) {
        if (controller.signal.aborted) {
          throw new Error('Import cancelled.');
        }
        if (file.size > USER_LIBRARY_LIMITS.maxArchiveBytes) {
          throw new Error(
            `File "${file.name}" (${(file.size / (1024 * 1024)).toFixed(1)} MB) exceeds the ${Math.round(USER_LIBRARY_LIMITS.maxArchiveBytes / (1024 * 1024))} MB safety limit.`,
          );
        }
        const buf = await file.arrayBuffer();
        inputs.push({ name: file.name, bytes: new Uint8Array(buf) });
      }

      const nextPreview = await compendiumClient.convertUserFiles(inputs, {
        signal: controller.signal,
        onProgress: (p) => {
          setStatusLabel(p.stage);
          setProgressPct(p.percent);
        },
      });

      // Check existing saved characters against the candidate pack (read-only)
      let missing: CharacterMissingRefsSummary[] = [];
      try {
        const savedChars = await userDb.characters.toArray();
        missing = checkCharactersAgainstPack(savedChars, nextPreview.pack);
      } catch {
        missing = [];
      }

      setPreview(nextPreview);
      setMissingCharRefs(missing);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Failed to inspect selected library files.';
      setErrorMessage(msg);
    } finally {
      abortControllerRef.current = null;
      setBusy(false);
      setCanCancel(false);
      setStatusLabel(null);
    }
  };

  const handleConfirmInstallPreview = async (): Promise<void> => {
    if (!preview) return;
    setBusy(true);
    setCanCancel(false);
    setErrorMessage(null);
    setSuccessMessage(null);
    setStatusLabel('Installing validated library...');
    setProgressPct(20);
    setSyncStatus('syncing');
    setSyncError(null);

    try {
      const result = await compendiumClient.installPreparedPack(preview.pack, {
        label: preview.label,
        onProgress: (p) => {
          setStatusLabel(p.stage);
          setProgressPct(p.percent);
          setSyncProgress(p);
        },
      });

      setManifest(result.manifest);
      setSyncProgress({ stage: 'Ready', percent: 100 });
      setSyncStatus('ready');
      bumpCompendiumRevision();
      await refreshSourceMeta();

      const installedCount = preview.totalEntries;
      const installedLabel = preview.label;
      setPreview(null);
      setMissingCharRefs([]);
      setSuccessMessage(
        `Installed ${installedCount.toLocaleString()} entries from "${installedLabel}". Your previous library was saved as a rollback point.`,
      );
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Failed to install library into local storage.';
      setErrorMessage(msg);
      setSyncStatus('ready');
    } finally {
      setBusy(false);
      setStatusLabel(null);
    }
  };

  const handleExportActiveLibrary = async (): Promise<void> => {
    setBusy(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    setStatusLabel('Preparing portable RollPageGear pack...');
    setProgressPct(40);
    try {
      const pack = await exportActiveCompendiumPack(compendiumDb);
      const filename = `${toDownloadSlug(pack.label ?? 'custom-library')}.json`;
      triggerLocalJsonDownload(pack, filename);
      setSuccessMessage(
        `Saved "${filename}" locally with license and attribution metadata preserved.`,
      );
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to export active library.',
      );
    } finally {
      setBusy(false);
      setStatusLabel(null);
    }
  };

  const handleRestorePrevious = async (): Promise<void> => {
    setBusy(true);
    setCanCancel(false);
    setErrorMessage(null);
    setSuccessMessage(null);
    setStatusLabel('Restoring previous library...');
    setProgressPct(15);
    setSyncStatus('syncing');
    setSyncError(null);

    try {
      const prevLabel = previousSnapshot?.label ?? 'previous library';
      const result = await compendiumClient.restorePreviousLibrary({
        baseUrl: '/compendium',
        onProgress: (p) => {
          setStatusLabel(p.stage);
          setProgressPct(p.percent);
          setSyncProgress(p);
        },
      });
      setManifest(result.manifest);
      setSyncProgress({ stage: 'Ready', percent: 100 });
      setSyncStatus('ready');
      bumpCompendiumRevision();
      await refreshSourceMeta();
      setSuccessMessage(`Restored "${prevLabel}".`);
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to restore previous library.',
      );
      setSyncStatus('ready');
    } finally {
      setBusy(false);
      setStatusLabel(null);
    }
  };

  const urlValidation = React.useMemo(
    () => validateRemoteCompendiumUrlInput(remoteUrl),
    [remoteUrl],
  );
  const hasInvalidUrl = remoteUrl.trim().length > 0 && !urlValidation.valid;

  const handleLoadRemoteUrl = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!urlValidation.valid) {
      setErrorMessage(
        urlValidation.error ??
          'Enter an HTTPS link to a compendium pack JSON or GitHub file.',
      );
      return;
    }
    const trimmed = remoteUrl.trim();

    setBusy(true);
    setCanCancel(false);
    setErrorMessage(null);
    setSuccessMessage(null);
    setStatusLabel('Connecting to remote host...');
    setProgressPct(5);
    setSyncStatus('syncing');
    setSyncError(null);

    try {
      const result = await compendiumClient.importFromUrl(trimmed, {
        onProgress: (p) => {
          setStatusLabel(p.stage);
          setProgressPct(p.percent);
          setSyncProgress(p);
        },
      });

      setManifest(result.manifest);
      setSyncProgress({ stage: 'Ready', percent: 100 });
      setSyncStatus('ready');
      bumpCompendiumRevision();
      await refreshSourceMeta();

      const c = result.manifest.counts;
      const count =
        c.spell +
        c.class +
        c.subclass +
        c.species +
        c.background +
        c.feat +
        c.item +
        c.rule;
      setSuccessMessage(`Loaded ${count.toLocaleString()} entries from remote URL.`);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Failed to load compendium from URL.';
      setErrorMessage(msg);
      setSyncStatus('ready');
    } finally {
      setBusy(false);
      setStatusLabel(null);
    }
  };

  const handleResetToBuiltin = async (): Promise<void> => {
    setBusy(true);
    setCanCancel(false);
    setErrorMessage(null);
    setSuccessMessage(null);
    setStatusLabel('Restoring built-in Core SRD...');
    setProgressPct(10);
    setSyncStatus('syncing');
    setSyncError(null);

    try {
      const result = await compendiumClient.sync({
        baseUrl: '/compendium',
        force: true,
        onProgress: (p) => {
          setStatusLabel(p.stage);
          setProgressPct(p.percent);
          setSyncProgress(p);
        },
      });

      setManifest(result.manifest);
      setSyncProgress({ stage: 'Ready', percent: 100 });
      setSyncStatus('ready');
      bumpCompendiumRevision();
      await refreshSourceMeta();
      setPreview(null);
      setMissingCharRefs([]);
      setSuccessMessage('Restored built-in Core SRD 5.1 / 5.2 library.');
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Failed to restore built-in Core SRD.';
      setErrorMessage(msg);
      setSyncStatus('ready');
    } finally {
      setBusy(false);
      setStatusLabel(null);
    }
  };

  const isCustomLoaded = sourceMeta !== null && sourceMeta.kind !== 'builtin-srd';
  const activeLicense = sourceMeta?.license ?? manifest?.license ?? null;
  const activeLicenseLabel = isCustomLoaded
    ? formatLicenseBasisLabel(activeLicense)
    : 'CC BY 4.0';

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="h-[88dvh] md:h-[84dvh] md:max-h-[84dvh]">
        <DrawerHeader>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2">
                <Database className="h-5 w-5 text-[var(--fantasy-gold)]" />
                <DrawerTitle>Compendium Sources</DrawerTitle>
              </div>
              <DrawerDescription>
                Uses open CC-BY-4.0 SRD data by default. Convert and store your own local libraries on this device.
              </DrawerDescription>
            </div>

            <DrawerClose asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close Compendium Sources"
                className="min-h-[44px] min-w-[44px] shrink-0 text-muted-foreground hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </Button>
            </DrawerClose>
          </div>
        </DrawerHeader>

        <DrawerBody className="space-y-4">
          {/* Active Source Status */}
          <section className="fantasy-card space-y-2.5 rounded-[3px] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-fantasy text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
                Active Library
              </span>
              <div className="flex items-center gap-1.5">
                <Badge variant={isCustomLoaded ? 'edition2024' : 'outline'}>
                  {isCustomLoaded ? 'Custom Library' : 'Core SRD'}
                </Badge>
                <Badge
                  variant={
                    activeLicenseLabel === 'Unspecified' ? 'edition2014' : 'outline'
                  }
                >
                  License: {activeLicenseLabel}
                </Badge>
              </div>
            </div>
            <p className="text-sm font-semibold text-foreground">
              {sourceMeta?.label ?? 'Built-in Core SRD 5.1 / 5.2 (CC-BY-4.0)'}
            </p>
            {activeLicense?.author || activeLicense?.publisher ? (
              <p className="text-[11px] text-muted-foreground">
                {[
                  activeLicense.author ? `Author: ${activeLicense.author}` : null,
                  activeLicense.publisher
                    ? `Publisher: ${activeLicense.publisher}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            ) : null}
            {activeLicense?.attribution ? (
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                {activeLicense.attribution}
              </p>
            ) : null}
            {sourceMeta?.url ? (
              <p className="truncate font-mono text-[11px] text-muted-foreground">
                {sourceMeta.url}
              </p>
            ) : null}
            {manifest ? (
              <div className="flex flex-wrap gap-1.5 pt-0.5 text-[11px]">
                <Badge variant="outline">{totalCount.toLocaleString()} total</Badge>
                {editionSplit && editionSplit.y2014 > 0 ? (
                  <Badge variant="edition2014">2014 Ready</Badge>
                ) : null}
                {editionSplit && editionSplit.y2024 > 0 ? (
                  <Badge variant="edition2024">2024 Ready</Badge>
                ) : null}
                <Badge variant="outline">{manifest.counts.spell} spells</Badge>
                <Badge variant="outline">{manifest.counts.class} classes</Badge>
                <Badge variant="outline">{manifest.counts.subclass} subclasses</Badge>
                <Badge variant="outline">{manifest.counts.item} items</Badge>
                <Badge variant="outline">{manifest.counts.feat} feats</Badge>
              </div>
            ) : null}
            {manifest ? (
              <div className="pt-1">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void handleExportActiveLibrary()}
                  className="fantasy-btn-iron min-h-[40px] w-full gap-2 rounded-[2px] text-xs font-bold"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export Current Library (.json)</span>
                </Button>
              </div>
            ) : null}
          </section>

          {/* Progress / Cancel Feedback */}
          {busy && statusLabel ? (
            <div className="fantasy-card fantasy-card-compact flex items-center gap-2.5 rounded-[3px] p-3 text-xs text-[var(--fantasy-gold)]">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
              <span className="min-w-0 flex-1 truncate">
                {statusLabel} ({progressPct}%)
              </span>
              {canCancel ? (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={handleCancelOperation}
                  className="fantasy-btn-iron min-h-[32px] shrink-0 rounded-[2px] px-2.5 text-[11px] font-bold"
                >
                  Cancel
                </Button>
              ) : null}
            </div>
          ) : null}

          {errorMessage ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[3px] border border-red-500/50 bg-red-950/40 p-3 text-xs text-red-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <span>{errorMessage}</span>
            </div>
          ) : null}

          {successMessage ? (
            <div
              role="status"
              className="flex items-start gap-2 rounded-[3px] border border-emerald-500/50 bg-emerald-950/35 p-3 text-xs text-emerald-200"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <span>{successMessage}</span>
            </div>
          ) : null}

          {/* Option 1: Local Custom Library Import (JSON / Multi-file / ZIP) */}
          <section className="fantasy-card space-y-2.5 rounded-[3px] p-3.5">
            <div className="flex items-center gap-2">
              <FileArchive className="h-4 w-4 text-[var(--fantasy-gold)]" />
              <h3 className="font-fantasy text-xs font-bold uppercase tracking-widest text-[var(--fantasy-gold)]">
                Import Custom Library (.json / Multi-File / .zip)
              </h3>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Select files with your own materials or content you have the right to use this
              way. Conversion and storage run locally on this device. Format validation does
              not verify rights to the content.
            </p>
            <p className="text-[11px] leading-relaxed text-muted-foreground/90">
              Supports RollPageGear packs (<code className="text-foreground">custom-library.json</code>),
              shard sets, structured entity JSON (spells, classes, subclasses, species,
              backgrounds, feats, items, rules), or a <code className="text-foreground">.zip</code> archive
              (limits: 25 MB/file, 500 files, 80 MB extracted).
            </p>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".json,.zip,application/json,application/zip"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
              aria-label="Choose custom library JSON or ZIP files"
            />
            <Button
              type="button"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
              className="fantasy-btn-primary min-h-[44px] w-full gap-2 rounded-[2px] text-xs font-bold"
            >
              <FileUp className="h-4 w-4" />
              <span>Choose Files (.json or .zip)</span>
            </Button>

            {/* Pre-Install Validation & Preview Panel */}
            {preview ? (
              <div className="space-y-3 rounded-[2px] border border-[var(--fantasy-border-outer)] bg-black/35 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-foreground">
                      Preview: {preview.label}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {preview.processedFiles} file(s) parsed ·{' '}
                      {preview.totalEntries.toLocaleString()} supported entries
                    </p>
                  </div>
                  <Badge
                    variant={
                      preview.license.licenseBasis === 'unspecified'
                        ? 'edition2014'
                        : 'outline'
                    }
                  >
                    License: {formatLicenseBasisLabel(preview.license)}
                  </Badge>
                </div>

                {/* Category Counts & Editions */}
                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  {preview.editions.y2014 > 0 ? (
                    <Badge variant="edition2014">
                      2014: {preview.editions.y2014}
                    </Badge>
                  ) : null}
                  {preview.editions.y2024 > 0 ? (
                    <Badge variant="edition2024">
                      2024: {preview.editions.y2024}
                    </Badge>
                  ) : null}
                  <Badge variant="outline">{preview.counts.spell} spells</Badge>
                  <Badge variant="outline">{preview.counts.class} classes</Badge>
                  <Badge variant="outline">{preview.counts.subclass} subclasses</Badge>
                  <Badge variant="outline">{preview.counts.species} species</Badge>
                  <Badge variant="outline">{preview.counts.background} backgrounds</Badge>
                  <Badge variant="outline">{preview.counts.feat} feats</Badge>
                  <Badge variant="outline">{preview.counts.item} items</Badge>
                  <Badge variant="outline">{preview.counts.rule} rules</Badge>
                </div>

                {/* Sources & License Details */}
                <div className="space-y-1 border-t border-[var(--fantasy-border-outer)]/50 pt-2 text-[11px] text-muted-foreground">
                  {preview.sources.length > 0 ? (
                    <p>
                      <span className="font-semibold text-foreground/90">Sources:</span>{' '}
                      {preview.sources.slice(0, 12).join(', ')}
                      {preview.sources.length > 12
                        ? ` (+${preview.sources.length - 12} more)`
                        : ''}
                    </p>
                  ) : null}
                  {preview.license.author || preview.license.publisher ? (
                    <p>
                      <span className="font-semibold text-foreground/90">Attribution:</span>{' '}
                      {[preview.license.author, preview.license.publisher]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  ) : null}
                  {preview.license.attribution ? (
                    <p className="leading-snug">{preview.license.attribution}</p>
                  ) : null}
                  {preview.license.licenseUrl ? (
                    <p className="truncate font-mono text-[10px]">
                      License URL: {preview.license.licenseUrl}
                    </p>
                  ) : null}
                  {preview.license.licenseBasis === 'unspecified' ? (
                    <p className="text-amber-200/90">
                      License status is unspecified in these files. Verify that you have the
                      right to use this content on your device.
                    </p>
                  ) : null}
                  {preview.sourceAttributions.length > 1 ? (
                    <p>
                      <span className="font-semibold text-foreground/90">
                        Merged attributions preserved:
                      </span>{' '}
                      {preview.sourceAttributions.map((a) => a.source).join(', ')}
                    </p>
                  ) : null}
                </div>

                {/* Unsupported Categories */}
                {preview.unsupportedCategories.length > 0 ? (
                  <div className="rounded-[2px] border border-[var(--fantasy-border-outer)]/70 bg-background/50 p-2 text-[11px] text-muted-foreground">
                    <span className="font-semibold text-foreground/90">
                      Skipped unsupported categories:
                    </span>{' '}
                    {preview.unsupportedCategories
                      .map((u) => `${u.key} (${u.count})`)
                      .join(', ')}
                  </div>
                ) : null}

                {/* Warnings */}
                {preview.warnings.length > 0 ? (
                  <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-amber-200/90">
                    {preview.warnings.slice(0, 5).map((w, idx) => (
                      <li key={`${idx}-${w}`}>{w}</li>
                    ))}
                  </ul>
                ) : null}

                {/* Missing Character Reference Warning */}
                {missingCharRefs.length > 0 ? (
                  <div
                    role="status"
                    className="flex items-start gap-2 rounded-[2px] border border-amber-500/45 bg-amber-950/35 p-2.5 text-[11px] text-amber-100"
                  >
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
                    <div className="space-y-0.5">
                      <p className="font-semibold text-amber-200">
                        Some saved character references are missing from this library
                      </p>
                      <p className="leading-snug text-amber-100/90">
                        {missingCharRefs
                          .map((m) => {
                            const parts = [
                              m.missingSpells > 0 ? `${m.missingSpells} spell(s)` : null,
                              m.missingItems > 0 ? `${m.missingItems} item(s)` : null,
                              m.missingOther > 0 ? `${m.missingOther} other` : null,
                            ].filter(Boolean);
                            return `${m.characterName}: ${parts.join(', ')}`;
                          })
                          .join(' · ')}
                        . Characters are never deleted; missing entries stay preserved as
                        references.
                      </p>
                    </div>
                  </div>
                ) : null}

                {/* Replace Notice */}
                <div className="flex items-start gap-2 rounded-[2px] border border-[var(--fantasy-border-outer)]/70 bg-black/30 p-2 text-[11px] text-muted-foreground">
                  <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--fantasy-gold)]" />
                  <span>
                    Installing replaces the active offline compendium library. Your current
                    library is saved as a rollback point and characters remain untouched.
                  </span>
                </div>

                {/* Preview Action Buttons */}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <Button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleConfirmInstallPreview()}
                    className="fantasy-btn-primary min-h-[44px] w-full rounded-[2px] text-xs font-bold"
                  >
                    Install Library ({preview.totalEntries.toLocaleString()})
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busy}
                    onClick={() =>
                      triggerLocalJsonDownload(
                        preview.pack,
                        `${toDownloadSlug(preview.label)}.json`,
                      )
                    }
                    className="fantasy-btn-iron min-h-[44px] w-full gap-1.5 rounded-[2px] text-xs font-bold"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Save Converted .json</span>
                  </Button>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    setPreview(null);
                    setMissingCharRefs([]);
                  }}
                  className="min-h-[36px] w-full text-xs text-muted-foreground hover:text-foreground"
                >
                  Discard Preview
                </Button>
              </div>
            ) : null}
          </section>

          {/* Option 2: Remote URL */}
          <section className="fantasy-card space-y-2.5 rounded-[3px] p-3.5">
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-[var(--fantasy-gold)]" />
              <h3 className="font-fantasy text-xs font-bold uppercase tracking-widest text-[var(--fantasy-gold)]">
                Load from URL (HTTPS Host)
              </h3>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Paste a direct link to a compiled <code className="text-foreground">.json</code> pack
              file or a folder containing <code className="text-foreground">manifest.json</code>.
              Standard GitHub <code className="mx-0.5 text-foreground">blob</code> links are
              converted to raw automatically.
            </p>
            <p className="text-[11px] leading-relaxed text-muted-foreground/90">
              Network notice: downloading from a URL sends a direct browser HTTP request to
              the host you enter (which receives standard request metadata such as your IP
              address and User-Agent). RollPageGear servers are not involved.
            </p>
            <form
              noValidate
              onSubmit={(e) => void handleLoadRemoteUrl(e)}
              className="space-y-2"
            >
              <Input
                type="url"
                value={remoteUrl}
                onChange={(e) => setRemoteUrl(e.target.value)}
                disabled={busy}
                aria-invalid={hasInvalidUrl ? true : undefined}
                aria-describedby={
                  hasInvalidUrl ? 'compendium-remote-url-error' : undefined
                }
                placeholder="https://raw.githubusercontent.com/user/repo/main/custom-library.json"
                aria-label="Remote compendium pack URL"
                className="text-base"
              />
              {hasInvalidUrl && urlValidation.error ? (
                <p
                  id="compendium-remote-url-error"
                  role="alert"
                  className="text-xs text-red-300"
                >
                  {urlValidation.error}
                </p>
              ) : null}
              <Button
                type="submit"
                disabled={busy || !urlValidation.valid}
                className="fantasy-btn-iron min-h-[44px] w-full gap-2 rounded-[2px] text-xs font-bold"
              >
                <Globe className="h-4 w-4" />
                <span>Download &amp; Install Pack</span>
              </Button>
            </form>
          </section>

          {/* Restore Previous / Reset to Built-in SRD */}
          {previousSnapshot || isCustomLoaded ? (
            <div className="space-y-2">
              {previousSnapshot ? (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void handleRestorePrevious()}
                  className="fantasy-btn-iron min-h-[44px] w-full gap-2 rounded-[2px] text-xs font-bold"
                >
                  <History className="h-4 w-4" />
                  <span className="truncate">
                    Restore Previous Library ({previousSnapshot.label})
                  </span>
                </Button>
              ) : null}
              {isCustomLoaded ? (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void handleResetToBuiltin()}
                  className="fantasy-btn-iron min-h-[44px] w-full gap-2 rounded-[2px] text-xs font-bold"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>Reset to Built-in Core SRD</span>
                </Button>
              ) : null}
            </div>
          ) : null}

          {/* CC-BY-4.0 SRD 5.1 & 5.2 Attribution Notice + Licenses & Credits trigger */}
          <section className="space-y-2 rounded-[3px] border border-[var(--fantasy-border-outer)]/70 bg-black/30 p-3 text-[11px] leading-relaxed text-muted-foreground">
            <p>
              This work includes material taken from the System Reference
              Document 5.1 (&ldquo;SRD 5.1&rdquo;) and System Reference Document
              5.2.1 (&ldquo;SRD 5.2.1&rdquo;) by Wizards of the Coast LLC, licensed
              under the{' '}
              <a
                href="https://creativecommons.org/licenses/by/4.0/legalcode"
                target="_blank"
                rel="noreferrer"
                className="text-[var(--fantasy-gold)] underline"
              >
                Creative Commons Attribution 4.0 International License (CC BY 4.0)
              </a>
              . Modified into normalized JSON shards with reformatted tags and
              non-SRD material excluded.
            </p>
            <p>
              User-supplied libraries are converted and stored locally in your
              browser. Format compatibility does not grant rights to third-party
              content.
            </p>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                onOpenChange(false);
                useAppStore.getState().setLicensesOpen(true);
              }}
              className="fantasy-btn-iron min-h-[40px] w-full rounded-[2px] text-[11px] font-bold"
            >
              View Full Licenses &amp; Credits (Offline)
            </Button>
          </section>
        </DrawerBody>

        <DrawerFooter className="pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <DrawerClose asChild>
            <Button type="button" variant="secondary" className="min-h-[44px] w-full">
              Done
            </Button>
          </DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
