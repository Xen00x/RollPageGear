import * as React from 'react';
import {
  ArrowLeft,
  Check,
  HardDriveDownload,
  Plus,
  Sparkles,
  Trash2,
  Users,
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
import type { CharacterRecord } from '@/db/schemas';
import { loadWizardDraft } from '@/features/builder/wizardDraftStorage';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/store/appStore';

export interface CharacterSwitcherSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  characters: CharacterRecord[];
  activeCharacterId: string | null;
  pendingCountsById?: Record<string, number>;
  activePendingCount?: number;
  onSelectCharacter: (id: string) => Promise<void> | void;
  onDeleteCharacter?: (id: string) => Promise<void> | void;
}

function formatClassesSummary(char: CharacterRecord): string {
  if (char.choices.classes.length === 0) {
    return 'No Class';
  }
  return char.choices.classes
    .map((cls) => {
      const cleanName = cls.classId
        .replace(/_(x?phb|dmg|xdmg|tce|xge|bmt|ftd|idrotf)$/i, '')
        .replace(/-/g, ' ')
        .trim();
      const label = cleanName.replace(/\b\w/g, (ch) => ch.toUpperCase());
      return `${label} ${cls.level}`;
    })
    .join(' / ');
}

export function CharacterSwitcherSheet({
  open,
  onOpenChange,
  characters,
  activeCharacterId,
  pendingCountsById,
  activePendingCount,
  onSelectCharacter,
  onDeleteCharacter,
}: CharacterSwitcherSheetProps): React.JSX.Element {
  const setWizardOpen = useAppStore((s) => s.setWizardOpen);
  const setAiImportOpen = useAppStore((s) => s.setAiImportOpen);
  const setBackupOpen = useAppStore((s) => s.setBackupOpen);
  const [view, setView] = React.useState<'list' | 'create'>('list');
  const [hasDraft, setHasDraft] = React.useState(false);

  React.useEffect(() => {
    setView('list');
  }, [open]);

  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void loadWizardDraft()
      .then((draft) => {
        if (!cancelled) {
          setHasDraft(draft !== null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setHasDraft(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const handleOpenWizard = (): void => {
    onOpenChange(false);
    setWizardOpen(true);
  };

  const handleOpenAiImport = (): void => {
    onOpenChange(false);
    setAiImportOpen(true);
  };

  const handleOpenBackup = (): void => {
    onOpenChange(false);
    setBackupOpen(true);
  };

  const [pendingDeleteId, setPendingDeleteId] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) {
      setPendingDeleteId(null);
    }
  }, [open]);

  const handleSelect = async (id: string): Promise<void> => {
    setPendingDeleteId(null);
    await onSelectCharacter(id);
    onOpenChange(false);
  };

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent>
        <DrawerHeader>
          <div className="flex items-start justify-between gap-3">
            {view === 'create' ? (
              <div className="flex min-w-0 items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setView('list')}
                  className="fantasy-btn-iron min-h-[44px] shrink-0 gap-1 rounded-[2px] px-2.5 text-xs font-semibold"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>Back</span>
                </Button>
                <div className="min-w-0 space-y-0.5">
                  <DrawerTitle className="font-display font-fantasy truncate">
                    New Character
                  </DrawerTitle>
                  <DrawerDescription>
                    Create from scratch or import a local JSON sheet
                  </DrawerDescription>
                </div>
              </div>
            ) : (
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Users className="h-5 w-5 text-[var(--fantasy-gold)]" />
                  <DrawerTitle className="font-display font-fantasy">
                    Characters
                  </DrawerTitle>
                </div>
                <DrawerDescription>
                  Select an active character or import from local storage
                </DrawerDescription>
              </div>
            )}

            <DrawerClose asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Close character switcher"
                className="shrink-0 text-[var(--fantasy-muted)] hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </Button>
            </DrawerClose>
          </div>
        </DrawerHeader>

        {view === 'list' ? (
          <>
            <DrawerBody className="space-y-2.5">
              {characters.length === 0 ? (
                <p className="py-8 text-center text-sm text-[var(--fantasy-muted)]">
                  No characters loaded yet. Create one or import a local JSON file below.
                </p>
              ) : (
                characters.map((char) => {
                  const isActive = char.id === activeCharacterId;
                  const pendingCount =
                    pendingCountsById?.[char.id] ??
                    (isActive ? activePendingCount : undefined) ??
                    0;
                  const totalLevel = char.choices.classes.reduce(
                    (sum, c) => sum + c.level,
                    0,
                  );

                  return (
                    <div
                      key={char.id}
                      style={
                        isActive
                          ? {
                              borderColor: 'var(--fantasy-accent)',
                              boxShadow: '0 0 14px var(--fantasy-accent-glow)',
                            }
                          : undefined
                      }
                      className={cn(
                        'fantasy-card fantasy-card-compact flex items-center gap-2 rounded-[3px] p-1.5 transition-all',
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => void handleSelect(char.id)}
                        className="flex min-h-[52px] flex-1 items-center justify-between gap-3 rounded-[2px] px-2.5 py-1.5 text-left touch-manipulation"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-display font-fantasy truncate text-sm font-bold text-foreground">
                              {char.name}
                            </span>
                            <Badge
                              variant={
                                char.edition === '2024' ? 'edition2024' : 'edition2014'
                              }
                              className="rounded-[2px]"
                            >
                              {char.edition}
                            </Badge>
                            {isActive ? (
                              <Badge variant="default" className="rounded-[2px]">
                                Active
                              </Badge>
                            ) : null}
                            {pendingCount > 0 ? (
                              <Badge variant="destructive" className="rounded-[2px]">
                                Choices: {pendingCount}
                              </Badge>
                            ) : null}
                          </div>
                          <div className="flex items-center gap-2 text-xs text-[var(--fantasy-muted)]">
                            <span>Lv. {totalLevel}</span>
                            <span>•</span>
                            <span className="truncate">{formatClassesSummary(char)}</span>
                            <span>•</span>
                            <span className="font-mono text-emerald-300">
                              {char.state.currentHp} HP
                            </span>
                          </div>
                        </div>

                        {isActive ? (
                          <Check className="h-5 w-5 shrink-0 text-[var(--fantasy-gold)]" />
                        ) : null}
                      </button>

                      {onDeleteCharacter ? (
                        pendingDeleteId === char.id ? (
                          <div className="flex shrink-0 items-center gap-1">
                            <Button
                              type="button"
                              size="sm"
                              aria-label={`Confirm delete ${char.name}`}
                              onClick={async () => {
                                setPendingDeleteId(null);
                                await onDeleteCharacter(char.id);
                              }}
                              className="fantasy-btn-danger min-h-[38px] rounded-[2px] px-2.5 text-[11px] font-bold"
                            >
                              Delete
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              aria-label={`Cancel delete ${char.name}`}
                              onClick={() => setPendingDeleteId(null)}
                              className="fantasy-btn-iron min-h-[38px] rounded-[2px] px-2 text-[11px] font-semibold"
                            >
                              Cancel
                            </Button>
                          </div>
                        ) : (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`Delete ${char.name}`}
                            title="Delete"
                            onClick={() => setPendingDeleteId(char.id)}
                            className="shrink-0 text-[var(--fantasy-muted)] hover:text-red-400"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )
                      ) : null}
                    </div>
                  );
                })
              )}
            </DrawerBody>

            <DrawerFooter>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  onClick={() => setView('create')}
                  className="fantasy-btn-primary min-h-[44px] flex-1 gap-2 rounded-[2px] font-bold"
                >
                  <Plus className="h-4 w-4 shrink-0" />
                  <span>New Character</span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => { onOpenChange(false); useAppStore.getState().setImportMenuOpen(true); }}
                  className="fantasy-btn-iron min-h-[44px] shrink-0 gap-1.5 rounded-[2px] px-3.5"
                >
                  <HardDriveDownload className="h-4 w-4 shrink-0 text-[var(--fantasy-gold)]" />
                  <span>Import Character</span>
                </Button>
              </div>
            </DrawerFooter>
          </>
        ) : (
          <DrawerBody className="space-y-3 pb-6">
            <Button
              type="button"
              onClick={handleOpenWizard}
              className="fantasy-btn-primary min-h-[48px] w-full justify-between gap-2 rounded-[2px] px-3.5"
            >
              <span className="flex items-center gap-2">
                <Wand2 className="h-4 w-4 shrink-0" />
                <span>Character Creator (6-Step Wizard)</span>
              </span>
              {hasDraft ? (
                <Badge variant="edition2024" className="shrink-0 rounded-[2px]">
                  Draft Saved
                </Badge>
              ) : null}
            </Button>

            <Button
              type="button"
              variant="secondary"
              onClick={handleOpenBackup}
              className="fantasy-btn-iron min-h-[48px] w-full justify-start gap-2 rounded-[2px] px-3.5"
            >
              <HardDriveDownload className="h-4 w-4 shrink-0 text-[var(--fantasy-gold)]" />
              <span>Import Character File (.json Backup)</span>
            </Button>

            <Button
              type="button"
              variant="secondary"
              onClick={handleOpenAiImport}
              className="fantasy-btn-iron min-h-[48px] w-full justify-start gap-2 rounded-[2px] px-3.5"
            >
              <Sparkles className="h-4 w-4 shrink-0 text-[var(--fantasy-gold)]" />
              <span>External Sheet / AI JSON Import</span>
            </Button>
          </DrawerBody>
        )}
      </DrawerContent>
    </Drawer>
  );
}
