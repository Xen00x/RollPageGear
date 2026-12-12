import * as React from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  FileCode2,
  PackagePlus,
  Sparkles,
  Wand2,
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
import type { CharacterRecord, CompendiumEntityType, Edition } from '@/db/schemas';
import { userDb } from '@/db/userDb';
import {
  buildDiceCloudImportPrompt,
  parseAiImportJson,
  SAMPLE_DICECLOUD_IMPORT_JSON,
  type ImportPayload,
  type ParseImportResult,
} from '@/import/aiPromptTemplate';
import { isDndBeyondCharacterJson, parseDndBeyondJson } from '@/import/ddbParser';
import {
  buildCharacterFromImport,
  matchImportPayload,
  type ImportMatchReport,
  type MatchItem,
  type MatchStatus,
} from '@/import/compendiumMatcher';
import { cn } from '@/lib/utils';

import { useAppStore } from '@/store/appStore';

export interface AiImportSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: (character: CharacterRecord) => void | Promise<void>;
}

type WizardStep = 1 | 2 | 3;

const STEP_LABELS: Record<WizardStep, string> = {
  1: 'Prompt',
  2: 'JSON',
  3: 'Review',
};

const ENTITY_TYPE_LABELS: Record<CompendiumEntityType, string> = {
  species: 'Species',
  background: 'Background',
  class: 'Class',
  subclass: 'Subclass',
  feat: 'Feat',
  spell: 'Spell',
  item: 'Item',
  rule: 'Rule',
};

const STATUS_SORT_ORDER: Record<MatchStatus, number> = {
  ambiguous: 0,
  unmatched: 1,
  exact: 2,
};

const CUSTOM_OPTION_VALUE = '';

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback to hidden textarea copy below
    }
  }

  if (typeof document === 'undefined') {
    return false;
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.left = '-9999px';
  textarea.style.fontSize = '16px';
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();

  let copied: boolean;
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  } finally {
    document.body.removeChild(textarea);
  }
  return copied;
}

function sortMatchItems(items: MatchItem[]): MatchItem[] {
  return [...items].sort((a, b) => STATUS_SORT_ORDER[a.status] - STATUS_SORT_ORDER[b.status]);
}

function buildInitialSelections(items: MatchItem[]): Record<string, string | null> {
  const map: Record<string, string | null> = {};
  for (const item of items) {
    map[item.key] = item.selectedId;
  }
  return map;
}

const MAX_AI_IMPORT_FILE_BYTES = 10 * 1024 * 1024;

function tryParseRawJsonObject(rawText: string): unknown {
  if (rawText.length > MAX_AI_IMPORT_FILE_BYTES) return undefined;
  const trimmed = rawText.trim();
  if (!trimmed) return undefined;
  let candidate = trimmed;
  const fenceStart = trimmed.indexOf('```');
  if (fenceStart !== -1) {
    let bodyStart = fenceStart + 3;
    if (trimmed.slice(bodyStart, bodyStart + 4).toLowerCase() === 'json') {
      bodyStart += 4;
    }
    const fenceEnd = trimmed.indexOf('```', bodyStart);
    if (fenceEnd !== -1) {
      candidate = trimmed.slice(bodyStart, fenceEnd).trim();
    }
  }
  try {
    return JSON.parse(candidate) as unknown;
  } catch {
    return undefined;
  }
}

function formatClassesHeader(payload: ImportPayload): string {
  return payload.classes
    .map((cls) => (cls.subclass ? `${cls.name} (${cls.subclass}) ${cls.level}` : `${cls.name} ${cls.level}`))
    .join(' / ');
}

export function AiImportSheet({
  open,
  onOpenChange,
  onImported,
}: AiImportSheetProps): React.JSX.Element {
  const [step, setStep] = React.useState<WizardStep>(1);
  const [edition, setEdition] = React.useState<Edition>('2024');
  const [editionOverride, setEditionOverride] = React.useState<Edition | ''>('');
  const [copiedPrompt, setCopiedPrompt] = React.useState(false);
  const [copyError, setCopyError] = React.useState<string | null>(null);
  const [showPromptPreview, setShowPromptPreview] = React.useState(false);

  const [rawJson, setRawJson] = React.useState('');
  const [clipboardError, setClipboardError] = React.useState<string | null>(null);
  const [parseErrors, setParseErrors] = React.useState<string[]>([]);
  const [matchError, setMatchError] = React.useState<string | null>(null);
  const [isMatching, setIsMatching] = React.useState(false);

  const [parsedPayload, setParsedPayload] = React.useState<ImportPayload | null>(null);
  const [isDdbDetected, setIsDdbDetected] = React.useState(false);
  const [matchReport, setMatchReport] = React.useState<ImportMatchReport | null>(null);
  const [selectionsByKey, setSelectionsByKey] = React.useState<Record<string, string | null>>({});
  const [importError, setImportError] = React.useState<string | null>(null);
  const [isImporting, setIsImporting] = React.useState(false);

  const copyTimerRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const promptText = React.useMemo(() => buildDiceCloudImportPrompt(edition), [edition]);

  const orderedItems = React.useMemo(() => {
    if (!matchReport) return [];
    return sortMatchItems(matchReport.items);
  }, [matchReport]);

  const resetWizardState = React.useCallback((): void => {
    setStep(1);
    setEditionOverride('');
    setCopiedPrompt(false);
    setCopyError(null);
    setShowPromptPreview(false);
    setRawJson('');
    setClipboardError(null);
    setParseErrors([]);
    setMatchError(null);
    setIsMatching(false);
    setParsedPayload(null);
    setIsDdbDetected(false);
    setMatchReport(null);
    setSelectionsByKey({});
    setImportError(null);
    setIsImporting(false);
  }, []);

  const draft = useAppStore((s) => s.externalImportDraft);
  React.useEffect(() => {
    if (!open || draft === null) return;
    resetWizardState();
    setRawJson(draft);
    setStep(2);
  }, [open, draft, resetWizardState]);

  const handleCopyPrompt = async (): Promise<void> => {
    setCopyError(null);
    const success = await copyTextToClipboard(promptText);
    if (!success) {
      setCopyError('Could not copy automatically. Expand the prompt below and copy it manually.');
      setShowPromptPreview(true);
      return;
    }
    setCopiedPrompt(true);
    if (typeof window !== 'undefined') {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedPrompt(false);
      }, 2500);
    }
  };

  const handlePasteFromClipboard = async (): Promise<void> => {
    setClipboardError(null);
    if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
      setClipboardError('Clipboard button is unavailable in this browser. Paste the JSON directly into the field below.');
      return;
    }
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setClipboardError('Clipboard is empty.');
        return;
      }
      setRawJson(text);
      setParseErrors([]);
      setMatchError(null);
    } catch {
      setClipboardError('Clipboard access denied — tap the text box below and choose "Paste".');
    }
  };

  const handleFillSample = (): void => {
    setRawJson(SAMPLE_DICECLOUD_IMPORT_JSON);
    setClipboardError(null);
    setParseErrors([]);
    setMatchError(null);
    setIsDdbDetected(false);
  };

  const handleValidateAndMatch = async (): Promise<void> => {
    setParseErrors([]);
    setMatchError(null);
    setImportError(null);

    const rawParsedObj = tryParseRawJsonObject(rawJson);
    const detectedDdb = rawParsedObj !== undefined && isDndBeyondCharacterJson(rawParsedObj);
    const parsed: ParseImportResult = detectedDdb
      ? parseDndBeyondJson(rawJson)
      : parseAiImportJson(rawJson);

    if (!parsed.ok) {
      setIsDdbDetected(false);
      setParseErrors(parsed.errors);
      return;
    }

    setIsMatching(true);
    try {
      const payload = editionOverride ? { ...parsed.payload, edition: editionOverride } : parsed.payload;
      const report = await matchImportPayload(payload);
      setParsedPayload(payload);
      setIsDdbDetected(detectedDdb);
      setMatchReport(report);
      setSelectionsByKey(buildInitialSelections(report.items));
      setStep(3);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to match entries against the local compendium.';
      setMatchError(message);
    } finally {
      setIsMatching(false);
    }
  };

  const handleSelectionChange = (key: string, value: string): void => {
    setSelectionsByKey((prev) => ({
      ...prev,
      [key]: value === CUSTOM_OPTION_VALUE ? null : value,
    }));
  };

  const handleConfirmImport = async (): Promise<void> => {
    if (!parsedPayload) return;
    setImportError(null);
    setIsImporting(true);
    try {
      const character = await buildCharacterFromImport(parsedPayload, selectionsByKey);
      await userDb.characters.put(character);
      await onImported(character);
      resetWizardState();
      onOpenChange(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save imported character.';
      setImportError(message);
    } finally {
      setIsImporting(false);
    }
  };

  const customExtrasCount =
    (parsedPayload?.features?.length ?? 0) + (parsedPayload?.modifiers?.length ?? 0);

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="h-[92dvh] max-h-[92dvh] md:h-[84dvh] md:max-h-[84dvh]">
        <DrawerHeader>
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-[var(--fantasy-gold)]" />
                <DrawerTitle>External JSON &amp; AI Import</DrawerTitle>
              </div>
              <DrawerDescription>
                Zero-backend character import from v5 JSON exports or any sheet/PDF via AI prompt
              </DrawerDescription>
            </div>

            <DrawerClose asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Close External JSON & AI Import"
                className="shrink-0"
              >
                <X className="h-5 w-5" />
              </Button>
            </DrawerClose>
          </div>

          <div className="mt-2 grid grid-cols-3 gap-2" aria-label="Import steps">
            {([1, 2, 3] as const).map((s) => {
              const isActive = step === s;
              const isDone = step > s;
              return (
                <div
                  key={s}
                  className={cn(
                    'flex items-center gap-2 rounded-[2px] border px-2.5 py-1.5 text-xs font-medium transition-colors',
                    isActive && 'border-[var(--fantasy-accent)] bg-[var(--fantasy-accent)]/15 text-[var(--fantasy-gold)]',
                    isDone && 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
                    !isActive && !isDone && 'border-[var(--fantasy-border-outer)]/70 bg-background/40 text-muted-foreground',
                  )}
                >
                  <span
                    className={cn(
                      'flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold',
                      isActive && 'bg-[var(--fantasy-accent)] text-white',
                      isDone && 'bg-emerald-500 text-slate-950',
                      !isActive && !isDone && 'bg-muted text-muted-foreground',
                    )}
                  >
                    {isDone ? <Check className="h-3.5 w-3.5" /> : s}
                  </span>
                  <span className="truncate">{STEP_LABELS[s]}</span>
                </div>
              );
            })}
          </div>
        </DrawerHeader>

        <DrawerBody className="space-y-4">
          {step === 1 && (
            <>
              <div className="space-y-2">
                <span className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Target Rules Edition
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    aria-pressed={edition === '2024'}
                    onClick={() => { setEdition('2024'); setEditionOverride('2024'); }}
                    className="fantasy-chip flex min-h-[44px] items-center justify-center px-3 py-2 text-xs touch-manipulation"
                  >
                    2024 Rules
                  </button>
                  <button
                    type="button"
                    aria-pressed={edition === '2014'}
                    onClick={() => { setEdition('2014'); setEditionOverride('2014'); }}
                    className="fantasy-chip flex min-h-[44px] items-center justify-center px-3 py-2 text-xs touch-manipulation"
                  >
                    2014 Rules
                  </button>
                </div>
              </div>

              <div className="rounded-[3px] border border-emerald-500/40 bg-emerald-950/25 p-3.5 space-y-3">
                <div className="space-y-1">
                  <h3 className="font-fantasy text-sm font-semibold text-emerald-300">
                    Direct External Character JSON (No AI Needed)
                  </h3>
                  <p className="text-xs leading-relaxed text-emerald-100/85">
                    Already have a raw v5 character sheet JSON export? Skip straight to Step 2 and paste it — stats, classes, spells, and equipment are matched locally in your browser.
                  </p>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setStep(2)}
                  className="w-full min-h-[44px] rounded-[2px] border-emerald-500/45 bg-emerald-950/50 text-emerald-200 hover:bg-emerald-900/60 hover:text-emerald-100"
                >
                  Go to Step 2: Paste Character JSON
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </div>

              <div className="fantasy-card rounded-[3px] p-3.5 space-y-2.5">
                <h3 className="font-fantasy text-sm font-semibold text-[var(--fantasy-gold)]">
                  Or convert any Sheet / PDF with an AI assistant in 3 steps:
                </h3>
                <ol className="space-y-2 text-sm text-foreground/90">
                  <li className="flex gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-bold text-[var(--fantasy-gold)]">
                      1
                    </span>
                    <span>
                      Export your character sheet as JSON, copy its text, or take a screenshot.
                    </span>
                  </li>
                  <li className="flex gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-bold text-[var(--fantasy-gold)]">
                      2
                    </span>
                    <span>
                      Copy the migration prompt below and paste it alongside your sheet data into your preferred AI assistant.
                    </span>
                  </li>
                  <li className="flex gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-bold text-[var(--fantasy-gold)]">
                      3
                    </span>
                    <span>
                      Paste the AI&apos;s JSON output in the next step — the app matches compendium entries automatically and routes homebrew to Custom.
                    </span>
                  </li>
                </ol>
              </div>

              <div className="space-y-2">
                <Button
                  type="button"
                  onClick={() => void handleCopyPrompt()}
                  className={cn(
                    'w-full min-h-[48px] text-base font-semibold',
                    copiedPrompt &&
                      '!bg-none !bg-emerald-600 !border-emerald-500 !text-white',
                  )}
                >
                  {copiedPrompt ? (
                    <>
                      <Check className="h-5 w-5" />
                      Copied!
                    </>
                  ) : (
                    <>
                      <Copy className="h-5 w-5" />
                      Copy Migration Prompt
                    </>
                  )}
                </Button>

                {copyError && (
                  <p className="rounded-[2px] border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                    {copyError}
                  </p>
                )}
              </div>

              <div className="fantasy-card rounded-[3px]">
                <button
                  type="button"
                  onClick={() => setShowPromptPreview((v) => !v)}
                  className="flex min-h-[44px] w-full items-center justify-between px-3.5 py-2 text-left text-sm font-medium text-foreground hover:bg-accent/40"
                >
                  <span>Preview Prompt Text</span>
                  {showPromptPreview ? (
                    <ChevronUp className="h-4 w-4 text-muted-foreground" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-muted-foreground" />
                  )}
                </button>
                {showPromptPreview && (
                  <pre className="max-h-56 overflow-y-auto border-t border-[var(--fantasy-border-outer)]/60 p-3 font-mono text-xs leading-relaxed text-foreground/85 whitespace-pre-wrap break-words">
                    {promptText}
                  </pre>
                )}
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <label className="block space-y-1 text-sm">Rules edition
                <select className="block min-h-[44px] w-full rounded border bg-background px-2" value={editionOverride}
                  onChange={event => setEditionOverride(event.target.value as Edition | '')}>
                  <option value="">Use the edition in the character file</option>
                  <option value="2014">2014 rules</option><option value="2024">2024 rules</option>
                </select>
              </label>
              <label className="block space-y-1 text-sm">Open character JSON
                <input className="block w-full text-sm" type="file" accept=".json,application/json" onChange={async (event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (!file) return;
                  if (file.size > MAX_AI_IMPORT_FILE_BYTES) {
                    setParseErrors(['Selected file exceeds the 10 MB safety limit.']);
                    return;
                  }
                  try { setRawJson(await file.text()); setParseErrors([]); }
                  catch { setParseErrors(['Could not read the selected file.']); }
                }} />
              </label>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void handlePasteFromClipboard()}
                  className="flex-1 min-h-[44px]"
                >
                  <ClipboardPaste className="h-4 w-4" />
                  Paste JSON
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={handleFillSample}
                  className="flex-1 min-h-[44px]"
                >
                  <FileCode2 className="h-4 w-4" />
                  Load Sample
                </Button>
              </div>

              {clipboardError && (
                <div className="rounded-[3px] border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                  {clipboardError}
                </div>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor="ai-import-json-input"
                  className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                >
                  Paste AI or external v5 character JSON (markdown ```json fences supported)
                </label>
                <textarea
                  id="ai-import-json-input"
                  value={rawJson}
                  onChange={(e) => {
                    setRawJson(e.target.value);
                    if (isDdbDetected) setIsDdbDetected(false);
                    if (parseErrors.length > 0) setParseErrors([]);
                    if (matchError) setMatchError(null);
                  }}
                  placeholder='{"name": "...", "edition": "2024", "classes": [...]}'
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                  className="w-full min-h-[200px] rounded-[3px] border border-[var(--fantasy-border-outer)] bg-background/80 p-3 font-mono text-base leading-snug text-foreground placeholder:text-muted-foreground focus:border-[var(--fantasy-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--fantasy-accent)]/30"
                />
              </div>

              {(parseErrors.length > 0 || matchError) && (
                <div
                  role="alert"
                  className="rounded-[3px] border border-red-500/50 bg-red-950/40 p-3.5 space-y-2"
                >
                  <div className="flex items-center gap-2 text-sm font-semibold text-red-300">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>
                      {matchError
                        ? 'Compendium Matching Error'
                        : 'JSON Validation Errors'}
                    </span>
                  </div>
                  {matchError && (
                    <p className="text-xs text-red-200">{matchError}</p>
                  )}
                  {parseErrors.length > 0 && (
                    <ul className="list-disc space-y-1 pl-5 text-xs text-red-200">
                      {parseErrors.map((err, idx) => (
                        <li key={`${idx}-${err}`}>{err}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </>
          )}

          {step === 3 && parsedPayload && matchReport && (
            <>
              {parsedPayload.ddbSlots && parsedPayload.ddbSlots.length > 0 && (
                <section className="fantasy-card rounded-[3px] p-3">
                  <h3 className="font-fantasy text-[var(--fantasy-gold)]">Class level choices</h3>
                  <dl className="divide-y divide-border">
                    {parsedPayload.ddbSlots.map(slot => {
                      const featKey = 'feat:' + slot.featIndex;
                      const match = matchReport.items.find(item => item.key === featKey);
                      const selected = match?.candidates.find(c => c.id === selectionsByKey[featKey]);
                      const value = slot.featIndex === undefined
                        ? slot.abilities.map(token => token.replace(':', ' ').toUpperCase()).join(', ') || 'Needs review'
                        : selected?.name ?? (parsedPayload.feats?.[slot.featIndex] + ' (custom)');
                      return <div key={slot.classIndex + '-' + slot.level} className="flex justify-between gap-3 py-2 text-sm">
                        <dt>{parsedPayload.classes[slot.classIndex]?.name} {slot.level}</dt><dd>{value}</dd>
                      </div>;
                    })}
                  </dl>
                </section>
              )}
              {parsedPayload.importWarnings?.map((warning, index) => <p key={index} className="text-sm text-amber-300">{warning}</p>)}
              <div className="fantasy-card rounded-[3px] p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-fantasy truncate text-base font-bold text-[var(--fantasy-gold)]">
                      {parsedPayload.name}
                    </h3>
                    <p className="text-sm text-foreground/90">
                      {formatClassesHeader(parsedPayload)}
                    </p>
                  </div>
                  <Badge
                    variant={parsedPayload.edition === '2024' ? 'edition2024' : 'edition2014'}
                    className="shrink-0"
                  >
                    {parsedPayload.edition === '2024' ? '2024 Rules' : '2014 Rules'}
                  </Badge>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {isDdbDetected && (
                    <Badge variant="emerald">
                      Detected external v5 character JSON
                    </Badge>
                  )}
                  <Badge variant="emerald">
                    Exact Match: {matchReport.counts.exact}
                  </Badge>
                  <Badge className="border-amber-500/40 bg-amber-500/15 text-amber-300">
                    Needs Selection: {matchReport.counts.ambiguous}
                  </Badge>
                  <Badge className="border-sky-500/40 bg-sky-500/15 text-sky-300">
                    Saved to Custom: {matchReport.counts.unmatched}
                  </Badge>
                </div>

                {customExtrasCount > 0 && (
                  <p className="text-xs text-muted-foreground">
                    Additional entries routed directly to Custom: {customExtrasCount} (features/modifiers).
                  </p>
                )}
              </div>

              {orderedItems.length === 0 ? (
                <div className="fantasy-card rounded-[3px] p-4 text-center text-sm text-muted-foreground">
                  No compendium references to match — base stats will be saved directly.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {orderedItems.map((item) => {
                    const currentSelection = selectionsByKey[item.key] ?? null;
                    const firstCandidate = item.candidates[0];
                    const matchedCandidate = item.candidates.find((c) => c.id === currentSelection);

                    return (
                      <div
                        key={item.key}
                        className={cn(
                          'rounded-[3px] border p-3 space-y-2',
                          item.status === 'ambiguous' &&
                            'border-amber-500/45 bg-amber-500/5',
                          item.status === 'unmatched' &&
                            'border-sky-500/40 bg-sky-500/5',
                          item.status === 'exact' &&
                            'border-emerald-500/35 bg-emerald-500/5',
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                              {ENTITY_TYPE_LABELS[item.entityType]}
                            </div>
                            <div className="truncate text-sm font-semibold text-foreground">
                              {item.queryName}
                            </div>
                          </div>

                          {item.status === 'exact' && (
                            <Badge variant="emerald" className="shrink-0 gap-1">
                              <CheckCircle2 className="h-3 w-3" />
                              Exact Match
                            </Badge>
                          )}
                          {item.status === 'ambiguous' && (
                            <Badge className="shrink-0 gap-1 border-amber-500/40 bg-amber-500/15 text-amber-300">
                              <AlertTriangle className="h-3 w-3" />
                              Needs Selection
                            </Badge>
                          )}
                          {item.status === 'unmatched' && (
                            <Badge className="shrink-0 gap-1 border-sky-500/40 bg-sky-500/15 text-sky-300">
                              <PackagePlus className="h-3 w-3" />
                              Saved to Custom
                            </Badge>
                          )}
                        </div>

                        {item.status === 'exact' && (
                          <div className="space-y-1.5">
                            {matchedCandidate ? (
                              <div className="text-xs text-emerald-300">
                                {matchedCandidate.name} ({matchedCandidate.source} · {matchedCandidate.edition})
                              </div>
                            ) : firstCandidate ? (
                              <div className="text-xs text-sky-300">
                                Overridden: will be saved to character.custom
                              </div>
                            ) : null}

                            <select
                              aria-label={`Selection for ${item.queryName}`}
                              value={currentSelection ?? CUSTOM_OPTION_VALUE}
                              onChange={(e) => handleSelectionChange(item.key, e.target.value)}
                              className="w-full min-h-[44px] rounded-[2px] border border-[var(--fantasy-border-outer)] bg-background px-3 py-2 text-base text-foreground focus:border-emerald-500/60 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                            >
                              {item.candidates.map((candidate) => (
                                <option key={candidate.id} value={candidate.id}>
                                  {candidate.name} ({candidate.source} · {candidate.edition})
                                </option>
                              ))}
                              <option value={CUSTOM_OPTION_VALUE}>
                                Save to Custom
                              </option>
                            </select>
                          </div>
                        )}

                        {item.status === 'ambiguous' && (
                          <div className="space-y-1">
                            <select
                              aria-label={`Choose match for ${item.queryName}`}
                              value={currentSelection ?? CUSTOM_OPTION_VALUE}
                              onChange={(e) => handleSelectionChange(item.key, e.target.value)}
                              className="w-full min-h-[44px] rounded-[2px] border border-amber-500/40 bg-background px-3 py-2 text-base text-foreground focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                            >
                              {item.candidates.map((candidate) => (
                                <option key={candidate.id} value={candidate.id}>
                                  {candidate.name} ({candidate.source} · {candidate.edition})
                                </option>
                              ))}
                              <option value={CUSTOM_OPTION_VALUE}>
                                Do not link — Save to Custom
                              </option>
                            </select>
                          </div>
                        )}

                        {item.status === 'unmatched' && (
                          <p className="text-xs text-sky-200/90">
                            Not found in compendium — will be saved to character.custom
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {importError && (
                <div
                  role="alert"
                  className="rounded-[3px] border border-red-500/50 bg-red-950/40 p-3 text-xs text-red-200"
                >
                  {importError}
                </div>
              )}
            </>
          )}
        </DrawerBody>

        <DrawerFooter className="pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {step === 1 && (
            <Button
              type="button"
              onClick={() => setStep(2)}
              className="w-full min-h-[44px] text-base font-semibold"
            >
              Next: Paste JSON
              <ArrowRight className="h-4 w-4" />
            </Button>
          )}

          {step === 2 && (
            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setStep(1)}
                disabled={isMatching}
                className="min-h-[44px]"
              >
                <ArrowLeft className="h-4 w-4" />
                Back
              </Button>
              <Button
                type="button"
                onClick={() => void handleValidateAndMatch()}
                disabled={isMatching}
                className="flex-1 min-h-[44px] text-base font-semibold"
              >
                <Wand2 className="h-4 w-4" />
                {isMatching ? 'Matching...' : 'Validate & Match'}
              </Button>
            </div>
          )}

          {step === 3 && (
            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setStep(2)}
                disabled={isImporting}
                className="min-h-[44px]"
              >
                <ArrowLeft className="h-4 w-4" />
                Back
              </Button>
              <Button
                type="button"
                onClick={() => void handleConfirmImport()}
                disabled={isImporting}
                className="flex-1 min-h-[44px] text-base font-semibold"
              >
                <Check className="h-4 w-4" />
                {isImporting ? 'Importing...' : 'Import Character'}
              </Button>
            </div>
          )}
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
