# Compendium Pack & Backup Specification

RollPageGear (RPG) ships with a built-in CC-BY-4.0 SRD 5.1 + 5.2 library in `public/compendium/`, and supports importing **custom/homebrew compendium packs** and **character backup bundles** locally in the browser.

---

## 1. Custom Compendium Pack (`.json`)

You can import a custom pack from **Lore → Sources** (or the empty-state **Compendium Sources** button) using either:

- **Local File:** Select a `.json` file from your device (works 100% offline).
- **Remote URL:** Provide a direct `https://` link to a `.json` pack (GitHub `github.com/<owner>/<repo>/blob/<branch>/<path>` URLs are automatically converted to `raw.githubusercontent.com` URLs).

### Pack JSON Structure

A custom compendium pack is a single UTF-8 JSON object validated at import time against `CompendiumPackFileSchema` in [src/db/compendiumImporter.ts](../src/db/compendiumImporter.ts) and entity schemas in [src/db/schemas.ts](../src/db/schemas.ts):

```json
{
  "format": "5e-compendium-pack",
  "schemaVersion": 1,
  "label": "My Campaign Homebrew Pack",
  "manifest": {
    "schemaVersion": 1,
    "contentHash": "sha256-or-custom-version-hash",
    "generatedAt": "2026-01-01T00:00:00.000Z",
    "isDemoDataset": false,
    "counts": {
      "spell": 0,
      "class": 0,
      "subclass": 0,
      "species": 0,
      "background": 0,
      "feat": 0,
      "item": 0,
      "rule": 0
    },
    "files": []
  },
  "spells": [],
  "classes": [],
  "subclasses": [],
  "species": [],
  "backgrounds": [],
  "feats": [],
  "items": [],
  "rules": []
}
```

### Entity Requirements
- All eight entity arrays (`spells`, `classes`, `subclasses`, `species`, `backgrounds`, `feats`, `items`, `rules`) and `manifest` are required (unused arrays can be empty `[]`), and the pack must contain at least one entity across any table.
- Every record requires:
  - `id`: unique string identifier (e.g., `"fireball_srd"`, `"arcane-knight_fighter_hb"`)
  - `name`: display name
  - `source`: short source label (e.g., `"SRD 5.1"`, `"SRD 5.2"`, `"Homebrew"`)
  - `edition`: `"2014"` or `"2024"`
- Exact field schemas for each entity table are defined using Zod in [src/db/schemas.ts](../src/db/schemas.ts).

### Storage & Reset Behavior
- Imported packs replace the `dnd_compendium` IndexedDB database atomically and rebuild the Web Worker search index.
- Your characters in `dnd_user_data` are never modified or deleted when switching compendium packs.
- Custom packs persist across page reloads and PWA restarts. You can revert to the built-in SRD 5.1 / 5.2 library at any time via **Restore Built-In SRD**.

---

## 2. Character Backup Bundle (`.json`)

Exported from **Backup → Export All Characters** or **Export Active Character**:

```json
{
  "format": "dnd-5e-pwa-backup",
  "schemaVersion": 1,
  "exportedAt": "2026-01-01T00:00:00.000Z",
  "characters": [ /* CharacterRecord[] */ ],
  "homebrew": [ /* optional HomebrewRecord[] */ ]
}
```

- Single `CharacterRecord` JSON objects are also accepted on import.
- Conflict resolution supports both **Import as Copy** (generates new IDs and appends `(copy)`) and **Overwrite Matching IDs**.
- On desktop browsers, export downloads a `.json` file directly; on mobile (iOS / Android), export uses the native Web Share API with automatic download and clipboard fallbacks.

---

## 3. External Sheet & AI Import

From **Import Character → External Sheet / AI Import**, you can:
1. Paste an external v5 character JSON export directly — RollPageGear detects the format, maps classes, subclasses, species, backgrounds, feats, ASI slots, spells, and equipment locally against your active compendium, and lets you resolve any ambiguous matches before saving.
2. Copy the built-in structured JSON prompt to convert any PDF/text character sheet with an AI assistant, then paste and validate the resulting JSON locally.
