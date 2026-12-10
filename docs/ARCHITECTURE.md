# Architecture Overview

RollPageGear (RPG) is designed as a **local-first, zero-backend Progressive Web App** with strict separation between immutable/replaceable rules data and mutable user character data.

---

## 1. Isolated Storage Layer (IndexedDB via Dexie.js)

To guarantee that updating or swapping compendium libraries can **never** overwrite or corrupt player characters, the application maintains two completely separate IndexedDB databases:

1. **`dnd_compendium`** ([src/db/compendiumDb.ts](../src/db/compendiumDb.ts))
   - Tables: `meta`, `spells`, `classes`, `subclasses`, `species`, `backgrounds`, `feats`, `items`, `rules`.
   - Synced on startup via content hash (`manifest.json`) from `public/compendium/` or replaced atomically when a user imports a custom compendium pack (`sourceKind: 'custom-file' | 'custom-url'`).
   - Re-sync skips built-in SRD overwrite whenever a custom pack is active until the user explicitly chooses **Restore Built-In SRD**.
2. **`dnd_user_data`** ([src/db/userDb.ts](../src/db/userDb.ts))
   - Tables: `characters`, `homebrew`, `settings` (active character ID, theme config, draft state).
   - Every character mutation increments `revision` inside an atomic Dexie read-write transaction (`mutateCharacterInDb`).

---

## 2. Web Worker Search & Indexing

- Full-text search and compendium syncing run off the main thread in [src/workers/compendiumWorker.ts](../src/workers/compendiumWorker.ts) via [src/db/compendiumClient.ts](../src/db/compendiumClient.ts).
- [src/db/searchIndex.ts](../src/db/searchIndex.ts) builds a `MiniSearch` index over all normalized entities with prefix matching, fuzzy typo tolerance, inline tag stripping, edition filtering (`all | 2014 | 2024`), category filtering, spell level filtering, and item type filtering.
- Queries execute using `AND` semantics first and only fall back to `OR` for multi-word queries, preventing noisy false positives on unmatched terms.

---

## 3. Deterministic Rules Engine (`src/engine/`)

Character sheets are **derived deterministically** from `(CharacterRecord, CompendiumContext)` with zero stale cached stats:

- **[src/engine/compendiumContext.ts](../src/engine/compendiumContext.ts):** Loads only the referenced class, subclass, species, background, feat, item, and spell definitions needed for the active character.
- **[src/engine/modifierPipeline.ts](../src/engine/modifierPipeline.ts):** Pure calculation pipeline computing:
  - Ability scores (base + origin/background/flexible bonuses + ASIs + feat bonuses + item overrides such as set-to-19 items)
  - Proficiency bonus, saving throws, and all 18 skills (proficiency, half-proficiency, expertise, minimum roll floors)
  - Armor Class formulas (unarmored, light/medium/heavy armor, shield, magic armor/robe formulas, combat toggles)
  - Max HP (fixed or rolled per level + CON + feats like Tough), initiative, walking/special speeds, passive senses
  - Weapon attack bonuses & damage formulas (including finesse, thrown, versatile, 2024 Weapon Mastery)
  - Multiclass & single-class spellcasting slots, Spell Save DC, Spell Attack Bonus, and Pact Magic slots
  - Class resources and rest recharge rules (short vs long rest)
  - Transparent `BreakdownItem[]` provenance for UI tooltips/sheets
- **[src/engine/choiceResolver.ts](../src/engine/choiceResolver.ts):** Resolves remaining unresolved choices (species/background/class/subclass/skills/ASI/feats/feat ability bonuses) for pending-choice badges and Quick Edit.
- **[src/engine/spellLimits.ts](../src/engine/spellLimits.ts):** Computes RAW cantrip & leveled-spell quotas per class/level, including bonus spells granted by attuned items, plus level-up spell delta and canonical spell deduplication.
- **[src/engine/tagParser.ts](../src/engine/tagParser.ts) & [src/engine/entryRenderer.tsx](../src/engine/entryRenderer.tsx):** Parses structured rule text and inline formatting tags (`{@damage ...}`, `{@spell ...}`, `{@condition ...}`, `{@quickref ...}`) into clickable dice roll buttons and cross-referenced compendium links.

---

## 4. UI Shell, Code-Splitting & Offline PWA

- **Adaptive Navigation:** [AppShell.tsx](../src/components/layout/AppShell.tsx) + [BottomTabBar.tsx](../src/components/layout/BottomTabBar.tsx) render a single accessible `role="tablist"` landmark (roving `tabIndex` + arrow/Home/End keyboard navigation) that floats as a forged dock on mobile/portrait tablets (`< lg`) and docks below the header on desktop (`>= lg`).
- **Lazy-Loaded Modals:** Heavy creation/editing/import drawers (`CharacterWizardSheet`, `LevelUpSheet`, `QuickEditSheet`, `AiImportSheet`, `BackupSheet`, `CompendiumSourceSheet`, `CharacterSwitcherSheet`) are code-split via `React.lazy` in [App.tsx](../src/App.tsx) and mounted on demand to keep initial cold-start bundles small.
- **Offline Precaching:** Configured in [vite.config.ts](../vite.config.ts) with `vite-plugin-pwa` (Workbox `generateSW`), precaching all JS/CSS chunks, self-hosted fonts, icons, and SRD compendium JSON shards.

---

## 5. Testing Strategy

Run all tests with `npm test` (Vitest + `jsdom` + `fake-indexeddb`):

- **Rules & Math:** `diceEngine.test.ts`, `modifierPipeline.test.ts`, `choiceResolver.test.ts`, `restAndHp.test.ts`, `builderEngine.test.ts`, `wizardDraft.test.ts`
- **ETL & Parsing:** `copyResolver.test.ts`, `normalizer.test.ts`, `buildPipeline.test.ts`, `tagParser.test.ts`, `entryRenderer.test.tsx`
- **Storage & Search:** `compendiumImporter.test.ts`, `compendiumSources.test.ts`, `searchIndex.test.ts`, `backupService.test.ts`
- **Import & UI Regression:** `ddbParser.test.ts`, `compendiumMatcher.test.ts`, `aiPromptTemplate.test.ts`, `overviewTab.test.tsx`, `themeConfig.test.ts`, `qaReportFixes.test.tsx`, `importRoutes.test.tsx`
