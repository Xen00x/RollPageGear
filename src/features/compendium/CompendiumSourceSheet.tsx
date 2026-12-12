import * as React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  FileUp,
  Globe,
  Loader2,
  RotateCcw,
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
  getCompendiumSourceMeta,
  type CompendiumSourceMeta,
} from '@/db/compendiumImporter';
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
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      valid: false,
      error: 'Only https:// or http:// URLs are supported.',
    };
  }
  const host = parsed.hostname.toLowerCase();
  const isLocal = host === 'localhost' || host === '127.0.0.1';
  const hasDomainDot = /^[^.\s]+\.[^.\s]+/.test(host);
  if (!isLocal && !hasDomainDot) {
    return {
      valid: false,
      error: 'URL must include a valid domain name (for example raw.githubusercontent.com).',
    };
  }
  return { valid: true, error: null };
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
  const [editionSplit, setEditionSplit] = React.useState<{
    y2014: number;
    y2024: number;
  } | null>(null);
  const [remoteUrl, setRemoteUrl] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [statusLabel, setStatusLabel] = React.useState<string | null>(null);
  const [progressPct, setProgressPct] = React.useState<number>(0);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [successMessage, setSuccessMessage] = React.useState<string | null>(null);

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const refreshSourceMeta = React.useCallback(async () => {
    try {
      const [meta, spells2014, spells2024, classes2014, classes2024] = await Promise.all([
        getCompendiumSourceMeta(compendiumDb),
        compendiumDb.spells.where('edition').equals('2014').count(),
        compendiumDb.spells.where('edition').equals('2024').count(),
        compendiumDb.classes.where('edition').equals('2014').count(),
        compendiumDb.classes.where('edition').equals('2024').count(),
      ]);
      setSourceMeta(meta);
      setEditionSplit({
        y2014: spells2014 + classes2014,
        y2024: spells2024 + classes2024,
      });
      if (meta?.url) {
        setRemoteUrl((prev) => (prev.trim().length > 0 ? prev : meta.url ?? ''));
      }
    } catch {
      setSourceMeta(null);
      setEditionSplit(null);
    }
  }, []);

  React.useEffect(() => {
    if (!open) return;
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

  const handleFileChange = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ): Promise<void> => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setBusy(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    setStatusLabel(`Reading ${file.name}...`);
    setProgressPct(5);
    setSyncStatus('syncing');
    setSyncError(null);

    try {
      const text = await file.text();
      const result = await compendiumClient.importPack(text, {
        label: `Local File (${file.name})`,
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
      setSuccessMessage(`Loaded ${count.toLocaleString()} entries from ${file.name}.`);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Failed to import compendium pack file.';
      setErrorMessage(msg);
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
    setErrorMessage(null);
    setSuccessMessage(null);
    setStatusLabel('Connecting to remote source...');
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
                Uses open CC-BY-4.0 SRD data by default. Load your own local pack or GitHub link offline.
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
            <div className="flex items-center justify-between gap-2">
              <span className="font-fantasy text-xs font-semibold uppercase tracking-widest text-[var(--fantasy-gold)]">
                Active Library
              </span>
              <Badge variant={isCustomLoaded ? 'edition2024' : 'outline'}>
                {isCustomLoaded ? 'Custom Pack' : 'Core SRD'}
              </Badge>
            </div>
            <p className="text-sm font-semibold text-foreground">
              {sourceMeta?.label ?? 'Built-in Core SRD 5.1 / 5.2 (CC-BY-4.0)'}
            </p>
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
          </section>

          {/* Progress / Feedback */}
          {busy && statusLabel ? (
            <div className="fantasy-card fantasy-card-compact flex items-center gap-2.5 rounded-[3px] p-3 text-xs text-[var(--fantasy-gold)]">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
              <span className="min-w-0 flex-1 truncate">
                {statusLabel} ({progressPct}%)
              </span>
            </div>
          ) : null}

          {errorMessage ? (
            <div className="flex items-start gap-2 rounded-[3px] border border-red-500/50 bg-red-950/40 p-3 text-xs text-red-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <span>{errorMessage}</span>
            </div>
          ) : null}

          {successMessage ? (
            <div className="flex items-start gap-2 rounded-[3px] border border-emerald-500/50 bg-emerald-950/35 p-3 text-xs text-emerald-200">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <span>{successMessage}</span>
            </div>
          ) : null}

          {/* Option 1: Local File */}
          <section className="fantasy-card space-y-2.5 rounded-[3px] p-3.5">
            <div className="flex items-center gap-2">
              <FileUp className="h-4 w-4 text-[var(--fantasy-gold)]" />
              <h3 className="font-fantasy text-xs font-bold uppercase tracking-widest text-[var(--fantasy-gold)]">
                Import Local Pack (.json)
              </h3>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Select a pre-compiled <code className="text-foreground">full-compendium-pack.json</code> file
              from your device or iCloud Drive. Everything is saved locally in IndexedDB and works 100% offline.
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />
            <Button
              type="button"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
              className="fantasy-btn-primary min-h-[44px] w-full gap-2 rounded-[2px] text-xs font-bold"
            >
              <FileUp className="h-4 w-4" />
              <span>Choose Pack File (.json)</span>
            </Button>
          </section>

          {/* Option 2: Remote URL (GitHub / Custom Host) */}
          <section className="fantasy-card space-y-2.5 rounded-[3px] p-3.5">
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-[var(--fantasy-gold)]" />
              <h3 className="font-fantasy text-xs font-bold uppercase tracking-widest text-[var(--fantasy-gold)]">
                Load from URL (GitHub / Host)
              </h3>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Paste a direct link to a compiled <code className="text-foreground">.json</code> pack file
              or a folder containing <code className="text-foreground">manifest.json</code>. Standard GitHub
              <code className="mx-1 text-foreground">blob</code> links are converted to raw automatically.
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
                placeholder="https://raw.githubusercontent.com/user/repo/main/full-compendium-pack.json"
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

          {/* Reset to Built-in SRD */}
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

          {/* CC-BY-4.0 SRD 5.1 & 5.2 Attribution Notice + Licenses & Credits trigger */}
          <section className="space-y-2 rounded-[3px] border border-[var(--fantasy-border-outer)]/70 bg-black/30 p-3 text-[11px] leading-relaxed text-muted-foreground">
            <p>
              This work includes material taken from the System Reference
              Document 5.1 (&ldquo;SRD 5.1&rdquo;) and System Reference Document
              5.2 (&ldquo;SRD 5.2&rdquo;) by Wizards of the Coast LLC, licensed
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
              External packs are loaded exclusively by the user into local
              browser storage.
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
