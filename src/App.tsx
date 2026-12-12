import * as React from 'react';
import { HardDriveDownload, X } from 'lucide-react';
import { AppShell, type CharacterHeaderSummary } from '@/components/layout/AppShell';
import { Button } from '@/components/ui/button';
import { compendiumClient } from '@/db/compendiumClient';
import type { CharacterRecord } from '@/db/schemas';
import { CompendiumShellView } from '@/features/compendium/CompendiumShellView';
import { requestPersistentStorage } from '@/features/backup/storagePersistence';
import { useCloudBackupSync } from '@/features/backup/useCloudBackupSync';
import {
  Drawer,
  DrawerBody,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer';
import { ActionsTab } from '@/features/sheet/ActionsTab';
import { InventoryTab } from '@/features/sheet/InventoryTab';
import { OverviewTab } from '@/features/sheet/OverviewTab';
import { SpellsTab } from '@/features/sheet/SpellsTab';
import { useActiveCharacter } from '@/features/sheet/useActiveCharacter';
import { useAppStore } from '@/store/appStore';
import { applyThemeToDom, loadThemeConfig } from '@/theme/themeConfig';

const CharacterSwitcherSheet = React.lazy(() =>
  import('@/features/sheet/CharacterSwitcherSheet').then((m) => ({
    default: m.CharacterSwitcherSheet,
  })),
);
const CharacterWizardSheet = React.lazy(() =>
  import('@/features/builder/CharacterWizardSheet').then((m) => ({
    default: m.CharacterWizardSheet,
  })),
);
const LevelUpSheet = React.lazy(() =>
  import('@/features/builder/LevelUpSheet').then((m) => ({
    default: m.LevelUpSheet,
  })),
);
const QuickEditSheet = React.lazy(() =>
  import('@/features/builder/QuickEditSheet').then((m) => ({
    default: m.QuickEditSheet,
  })),
);
const AiImportSheet = React.lazy(() =>
  import('@/features/import/AiImportSheet').then((m) => ({
    default: m.AiImportSheet,
  })),
);
const BackupSheet = React.lazy(() =>
  import('@/features/backup/BackupSheet').then((m) => ({
    default: m.BackupSheet,
  })),
);
const CompendiumSourceSheet = React.lazy(() =>
  import('@/features/compendium/CompendiumSourceSheet').then((m) => ({
    default: m.CompendiumSourceSheet,
  })),
);
const LicensesSheet = React.lazy(() =>
  import('@/components/layout/LicensesSheet').then((m) => ({
    default: m.LicensesSheet,
  })),
);
const QuickSearchSheet = React.lazy(() =>
  import('@/features/compendium/QuickSearchSheet').then((m) => ({
    default: m.QuickSearchSheet,
  })),
);

function useMountedOnce(open: boolean): boolean {
  const [mounted, setMounted] = React.useState(open);
  if (open && !mounted) {
    setMounted(true);
  }
  return mounted;
}

function formatCharacterSubtitle(
  api: ReturnType<typeof useActiveCharacter>,
): string {
  const { character, ctx, sheet } = api;
  if (!character) return '';

  const totalLevel =
    sheet?.totalLevel ??
    character.choices.classes.reduce((sum, c) => sum + c.level, 0);

  if (character.choices.classes.length === 0) {
    return `Lv. ${totalLevel}`;
  }

  const classesLabel = character.choices.classes
    .map((cls) => {
      const clsDef = ctx.classes[cls.classId];
      const subDef = cls.subclassId ? ctx.subclasses[cls.subclassId] : undefined;
      const baseName =
        clsDef?.name ??
        cls.classId
          .replace(/_(x?phb|dmg|xdmg)$/i, '')
          .replace(/^./, (ch) => ch.toUpperCase());
      const lvlPart =
        character.choices.classes.length > 1 ? ` ${cls.level}` : '';
      const subLabel = subDef?.name ?? subDef?.shortName;
      return subLabel ? `${baseName}${lvlPart} (${subLabel})` : `${baseName}${lvlPart}`;
    })
    .join(' / ');

  return `Lv. ${totalLevel} • ${classesLabel}`;
}

export function App(): React.JSX.Element {
  const activeTab = useAppStore((s) => s.activeTab);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const setSyncStatus = useAppStore((s) => s.setSyncStatus);
  const setSyncProgress = useAppStore((s) => s.setSyncProgress);
  const setSyncError = useAppStore((s) => s.setSyncError);
  const setManifest = useAppStore((s) => s.setManifest);
  const isCharacterSwitcherOpen = useAppStore((s) => s.isCharacterSwitcherOpen);
  const setCharacterSwitcherOpen = useAppStore((s) => s.setCharacterSwitcherOpen);
  const isWizardOpen = useAppStore((s) => s.isWizardOpen);
  const setWizardOpen = useAppStore((s) => s.setWizardOpen);
  const isLevelUpOpen = useAppStore((s) => s.isLevelUpOpen);
  const setLevelUpOpen = useAppStore((s) => s.setLevelUpOpen);
  const isQuickEditOpen = useAppStore((s) => s.isQuickEditOpen);
  const setQuickEditOpen = useAppStore((s) => s.setQuickEditOpen);
  const importMenu = useAppStore((s) => s.isImportMenuOpen);
  const setImportMenuOpen = useAppStore((s) => s.setImportMenuOpen);
  const openExternalImport = useAppStore((s) => s.openExternalImport);
  const isAiImportOpen = useAppStore((s) => s.isAiImportOpen);
  const setAiImportOpen = useAppStore((s) => s.setAiImportOpen);
  const isBackupOpen = useAppStore((s) => s.isBackupOpen);
  const backupViewMode = useAppStore((s) => s.backupViewMode);
  const setBackupOpen = useAppStore((s) => s.setBackupOpen);
  const openBackupImport = useAppStore((s) => s.openBackupImport);
  const isCompendiumSourceOpen = useAppStore((s) => s.isCompendiumSourceOpen);
  const setCompendiumSourceOpen = useAppStore((s) => s.setCompendiumSourceOpen);
  const isLicensesOpen = useAppStore((s) => s.isLicensesOpen);
  const setLicensesOpen = useAppStore((s) => s.setLicensesOpen);
  const setThemeConfig = useAppStore((s) => s.setThemeConfig);
  const [isQuickSearchOpen, setIsQuickSearchOpen] = React.useState(false);

  const switcherMounted = useMountedOnce(isCharacterSwitcherOpen);
  const wizardMounted = useMountedOnce(isWizardOpen);
  const levelUpMounted = useMountedOnce(isLevelUpOpen);
  const quickEditMounted = useMountedOnce(isQuickEditOpen);
  const aiImportMounted = useMountedOnce(isAiImportOpen);
  const backupMounted = useMountedOnce(isBackupOpen);
  const compendiumSourceMounted = useMountedOnce(isCompendiumSourceOpen);
  const licensesMounted = useMountedOnce(isLicensesOpen);
  const quickSearchMounted = useMountedOnce(isQuickSearchOpen);

  React.useEffect(() => {
    let cancelled = false;
    void loadThemeConfig().then((cfg) => {
      if (cancelled) return;
      applyThemeToDom(cfg);
      setThemeConfig(cfg);
    });
    return () => {
      cancelled = true;
    };
  }, [setThemeConfig]);

  React.useEffect(() => {
    void requestPersistentStorage();
  }, []);

  React.useEffect(() => {
    let cancelled = false;

    setSyncStatus('syncing');
    setSyncError(null);
    setSyncProgress({ stage: 'Initializing', percent: 0 });

    compendiumClient
      .sync({
        baseUrl: '/compendium',
        onProgress: (progress) => {
          if (!cancelled) {
            setSyncProgress(progress);
          }
        },
      })
      .then((result) => {
        if (cancelled) return;
        setManifest(result.manifest);
        setSyncProgress({ stage: 'Ready', percent: 100 });
        setSyncStatus('ready');
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message =
          err instanceof Error ? err.message : 'Failed to sync compendium';
        setSyncError(message);
        setSyncStatus('error');
      });

    return () => {
      cancelled = true;
    };
  }, [
    setManifest,
    setSyncError,
    setSyncProgress,
    setSyncStatus,
  ]);

  const api = useActiveCharacter();
  const cloudSync = useCloudBackupSync();
  const primaryClassId = api.character?.choices.classes[0]?.classId;

  const characterSummary: CharacterHeaderSummary | null = api.character
    ? {
        name: api.character.name,
        className: primaryClassId
          ? api.ctx.classes[primaryClassId]?.name ?? primaryClassId.split('_')[0]?.replace(/-/g, ' ')
          : undefined,
        subtitle: formatCharacterSubtitle(api),
        edition: api.character.edition,
        pendingCount: api.pendingChoices.length,
      }
    : null;

  const previewQuickAdd = api.character
    ? {
        characterName: api.character.name,
        onAddItem: api.addCompendiumItem,
        onAddSpell: async (spell: { id: string }) => {
          const alreadyKnown = (
            api.character?.choices.knownSpellIds ??
            api.character?.choices.preparedSpellIds ??
            []
          ).includes(spell.id);
          if (!alreadyKnown) {
            if (api.toggleKnownSpell) {
              await api.toggleKnownSpell(spell.id);
            } else {
              await api.togglePreparedSpell(spell.id);
            }
          }
        },
      }
    : null;

  return (
    <AppShell
      characterSummary={characterSummary}
      onOpenCharacterSwitcher={() => setCharacterSwitcherOpen(true)}
      onOpenQuickSearch={() => setIsQuickSearchOpen(true)}
      previewQuickAdd={previewQuickAdd}
      cloudSync={cloudSync}
    >
      {activeTab === 'overview' ? (
        <OverviewTab api={api} />
      ) : activeTab === 'actions' ? (
        <ActionsTab api={api} />
      ) : activeTab === 'spells' ? (
        <SpellsTab api={api} />
      ) : activeTab === 'inventory' ? (
        <InventoryTab api={api} />
      ) : (
        <CompendiumShellView />
      )}

      <React.Suspense fallback={null}>
        {switcherMounted ? (
          <CharacterSwitcherSheet
            open={isCharacterSwitcherOpen}
            onOpenChange={setCharacterSwitcherOpen}
            characters={api.characters}
            activeCharacterId={api.character?.id ?? null}
            activeMaxHp={api.sheet?.maxHp.value}
            activePendingCount={api.pendingChoices.length}
            onSelectCharacter={api.selectCharacter}
            onDuplicateCharacter={api.duplicateCharacter}
            onDeleteCharacter={api.deleteCharacter}
          />
        ) : null}

        {wizardMounted ? (
          <CharacterWizardSheet
            open={isWizardOpen}
            onOpenChange={setWizardOpen}
            onCreated={async (char: CharacterRecord) => {
              await api.selectCharacter(char.id);
              setActiveTab('overview');
            }}
          />
        ) : null}

        {levelUpMounted ? (
          <LevelUpSheet
            open={isLevelUpOpen}
            onOpenChange={setLevelUpOpen}
            api={api}
          />
        ) : null}

        {quickEditMounted ? (
          <QuickEditSheet
            open={isQuickEditOpen}
            onOpenChange={setQuickEditOpen}
            api={api}
          />
        ) : null}

        {aiImportMounted ? (
          <AiImportSheet
            open={isAiImportOpen}
            onOpenChange={setAiImportOpen}
            onImported={async (char) => {
              await api.selectCharacter(char.id);
              setActiveTab('overview');
            }}
          />
        ) : null}

        {backupMounted ? (
          <BackupSheet
            open={isBackupOpen}
            onOpenChange={setBackupOpen}
            mode={backupViewMode}
            onBackToImportMenu={() => {
              setBackupOpen(false);
              setImportMenuOpen(true);
            }}
            onSwitchToFullMode={() => setBackupOpen(true, 'full')}
            activeCharacter={api.character}
            allCharacters={api.characters}
            cloudSync={cloudSync}
            onImported={async (id) => {
              await api.selectCharacter(id);
            }}
          />
        ) : null}

        {compendiumSourceMounted ? (
          <CompendiumSourceSheet
            open={isCompendiumSourceOpen}
            onOpenChange={setCompendiumSourceOpen}
          />
        ) : null}

        {licensesMounted ? (
          <LicensesSheet
            open={isLicensesOpen}
            onOpenChange={setLicensesOpen}
          />
        ) : null}

        {quickSearchMounted ? (
          <QuickSearchSheet
            open={isQuickSearchOpen}
            onOpenChange={setIsQuickSearchOpen}
            preferredEdition={api.character?.edition}
          />
        ) : null}
      </React.Suspense>

      <Drawer direction="top" open={importMenu} onOpenChange={setImportMenuOpen}>
        <DrawerContent desktopCenter className="md:max-w-lg">
          <DrawerHeader>
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <HardDriveDownload className="h-5 w-5 text-[var(--fantasy-gold)]" />
                  <DrawerTitle>Import Character</DrawerTitle>
                </div>
                <DrawerDescription>Choose your file format.</DrawerDescription>
              </div>
              <DrawerClose asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Close Import Character"
                  className="shrink-0 text-[var(--fantasy-muted)] hover:text-foreground"
                >
                  <X className="h-5 w-5" />
                </Button>
              </DrawerClose>
            </div>
          </DrawerHeader>
          <DrawerBody className="space-y-2.5 pb-4">
            <button
              type="button"
              className="fantasy-btn-iron flex min-h-[56px] w-full flex-col items-start gap-0.5 rounded-[2px] px-3.5 py-3 text-left"
              onClick={() => openBackupImport()}
            >
              <span className="text-xs font-bold">RollPageGear Backup (.json)</span>
              <span className="font-sans text-xs font-normal normal-case tracking-normal text-[var(--fantasy-muted)]">
                Restore a character or backup bundle exported from RollPageGear.
              </span>
            </button>
            <button
              type="button"
              className="fantasy-btn-iron flex min-h-[56px] w-full flex-col items-start gap-0.5 rounded-[2px] px-3.5 py-3 text-left"
              onClick={() => openExternalImport()}
            >
              <span className="text-xs font-bold">External Sheet / AI Import</span>
              <span className="font-sans text-xs font-normal normal-case tracking-normal text-[var(--fantasy-muted)]">
                Convert a v5 character file or paste external sheet JSON.
              </span>
            </button>
            <DrawerClose className="fantasy-btn-iron min-h-[44px] w-full text-xs">
              Cancel
            </DrawerClose>
          </DrawerBody>
        </DrawerContent>
      </Drawer>
    </AppShell>
  );
}

export default App;
