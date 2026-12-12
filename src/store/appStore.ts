import { create } from 'zustand';
import type { CompendiumEntityType, CompendiumManifest, Edition } from '@/db/schemas';
import type { SyncProgress } from '@/db/compendiumClient';
import { resolveCompendiumReference } from '@/engine/entryRenderer';
import type { TagReference } from '@/engine/tagParser';
import { DEFAULT_THEME_CONFIG, type ThemeConfig } from '@/theme/themeConfig';

export type AppTab = 'overview' | 'actions' | 'spells' | 'inventory' | 'compendium';
export type EditionFilter = 'all' | Edition;
export type SyncStatus = 'idle' | 'syncing' | 'ready' | 'error';
export type BackupViewMode = 'full' | 'import';

export interface EntityPreviewTarget {
  entityType: CompendiumEntityType;
  entityId: string;
}

export interface AppState {
  activeTab: AppTab;
  editionFilter: EditionFilter;
  syncStatus: SyncStatus;
  syncProgress: SyncProgress | null;
  syncError: string | null;
  manifest: CompendiumManifest | null;
  activeCharacterId: string | null;
  isCharacterSwitcherOpen: boolean;
  isWizardOpen: boolean;
  isLevelUpOpen: boolean;
  isQuickEditOpen: boolean;
  isAiImportOpen: boolean;
  isImportMenuOpen: boolean;
  externalImportDraft: string | null;
  setImportMenuOpen: (open: boolean) => void;
  openExternalImport: (draft?: string) => void;
  isBackupOpen: boolean;
  backupViewMode: BackupViewMode;
  openBackupImport: () => void;
  themeConfig: ThemeConfig;
  isThemeSettingsOpen: boolean;
  isCompendiumSourceOpen: boolean;
  isLicensesOpen: boolean;
  compendiumRevision: number;
  previewTarget: EntityPreviewTarget | null;
  setActiveTab: (activeTab: AppTab) => void;
  setEditionFilter: (editionFilter: EditionFilter) => void;
  setSyncStatus: (syncStatus: SyncStatus) => void;
  setSyncProgress: (syncProgress: SyncProgress | null) => void;
  setSyncError: (syncError: string | null) => void;
  setManifest: (manifest: CompendiumManifest | null) => void;
  setActiveCharacterId: (id: string | null) => void;
  setCharacterSwitcherOpen: (open: boolean) => void;
  setWizardOpen: (open: boolean) => void;
  setLevelUpOpen: (open: boolean) => void;
  setQuickEditOpen: (open: boolean) => void;
  setAiImportOpen: (open: boolean) => void;
  setBackupOpen: (open: boolean, mode?: BackupViewMode) => void;
  setThemeConfig: (config: ThemeConfig) => void;
  setThemeSettingsOpen: (open: boolean) => void;
  setCompendiumSourceOpen: (open: boolean) => void;
  setLicensesOpen: (open: boolean) => void;
  bumpCompendiumRevision: () => void;
  openEntityPreview: (entityType: CompendiumEntityType, entityId: string) => void;
  openEntityByReference: (ref: TagReference, preferredEdition?: Edition) => Promise<void>;
  closeEntityPreview: () => void;
}

export const useAppStore = create<AppState>((set) => ({
  activeTab: 'overview',
  editionFilter: 'all',
  syncStatus: 'idle',
  syncProgress: null,
  syncError: null,
  manifest: null,
  activeCharacterId: null,
  isCharacterSwitcherOpen: false,
  isWizardOpen: false,
  isLevelUpOpen: false,
  isQuickEditOpen: false,
  isAiImportOpen: false,
  isImportMenuOpen: false,
  externalImportDraft: null,
  setImportMenuOpen: (isImportMenuOpen) => set({ isImportMenuOpen }),
  openExternalImport: (draft = '') => set({ externalImportDraft: draft, isAiImportOpen: true, isImportMenuOpen: false, isBackupOpen: false }),
  isBackupOpen: false,
  backupViewMode: 'full',
  openBackupImport: () =>
    set({
      isBackupOpen: true,
      backupViewMode: 'import',
      isImportMenuOpen: false,
      isCharacterSwitcherOpen: false,
    }),
  themeConfig: DEFAULT_THEME_CONFIG,
  isThemeSettingsOpen: false,
  isCompendiumSourceOpen: false,
  isLicensesOpen: false,
  compendiumRevision: 0,
  previewTarget: null,
  setActiveTab: (activeTab) => set({ activeTab }),
  setEditionFilter: (editionFilter) => set({ editionFilter }),
  setSyncStatus: (syncStatus) => set({ syncStatus }),
  setSyncProgress: (syncProgress) => set({ syncProgress }),
  setSyncError: (syncError) => set({ syncError }),
  setManifest: (manifest) => set({ manifest }),
  setActiveCharacterId: (activeCharacterId) => set({ activeCharacterId }),
  setCharacterSwitcherOpen: (isCharacterSwitcherOpen) => set({ isCharacterSwitcherOpen }),
  setWizardOpen: (isWizardOpen) => set({ isWizardOpen }),
  setLevelUpOpen: (isLevelUpOpen) => set({ isLevelUpOpen }),
  setQuickEditOpen: (isQuickEditOpen) => set({ isQuickEditOpen }),
  setAiImportOpen: (isAiImportOpen) => set({ isAiImportOpen, externalImportDraft: null }),
  setBackupOpen: (isBackupOpen, mode) =>
    set((state) => ({
      isBackupOpen,
      backupViewMode: isBackupOpen ? (mode ?? 'full') : state.backupViewMode,
    })),
  setThemeConfig: (themeConfig) => set({ themeConfig }),
  setThemeSettingsOpen: (isThemeSettingsOpen) => set({ isThemeSettingsOpen }),
  setCompendiumSourceOpen: (isCompendiumSourceOpen) =>
    set({ isCompendiumSourceOpen }),
  setLicensesOpen: (isLicensesOpen) => set({ isLicensesOpen }),
  bumpCompendiumRevision: () =>
    set((state) => ({ compendiumRevision: state.compendiumRevision + 1 })),
  openEntityPreview: (entityType, entityId) =>
    set({ previewTarget: { entityType, entityId } }),
  openEntityByReference: async (ref, preferredEdition) => {
    const resolved = await resolveCompendiumReference(ref, preferredEdition);
    if (resolved) {
      set({ previewTarget: resolved });
    }
  },
  closeEntityPreview: () => set({ previewTarget: null }),
}));
