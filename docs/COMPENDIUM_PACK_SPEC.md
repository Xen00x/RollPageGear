# Compendium Pack & User Library Specification

RollPageGear (RPG) ships with a built-in CC-BY-4.0 SRD 5.1 + 5.2.1 library in `public/compendium/`, and supports importing **user-supplied custom libraries** and **character backup bundles** locally on the user's device.

---

## 1. Local User Library Import (`.json`, Multi-File, or `.zip`)

From **Lore → Sources** (or **Backup & Storage → Compendium Library Sources**), you can import your own materials or content you have the right to use locally in your browser:

- **Supported input formats:**
  1. **Compiled RollPageGear Pack (`.json`)** — `format: "5e-compendium-pack"`, `schemaVersion: 1`.
  2. **RollPageGear Shard Files** — `manifest.json` together with `spells.json`, `classes.json`, `species.json`, `backgrounds.json`, `feats.json`, `items.json`, `rules.json`.
  3. **Structured Entity JSON (single file, multiple files, or `.zip` archive)** — JSON objects with supported entity arrays (`spell`, `class`, `classFeature`, `subclass`, `subclassFeature`, `race`/`species`, `subrace`, `background`, `feat`, `optionalfeature`, `baseitem`/`item`, `condition`/`status`/`action`/`variantrule`/`rule`) and optional `license` / `sourceAttributions` / `_meta` metadata.
- **Supported categories:** Spells, Classes, Subclasses, Species, Backgrounds, Feats, Items, and Rules. Unsupported categories present in an input file (such as `monster`, `book`, `adventure`, `table`, `deity`, `vehicle`, etc.) are skipped and explicitly listed in the pre-install preview.
- **Processing & Safety Limits:**
  - Conversion runs locally inside a Web Worker with progress updates and cancellation — data is never uploaded to RollPageGear servers or sent to telemetry.
  - Safety limits enforced before/during extraction: **25 MB** max per uploaded file/archive, **500** max files, **25 MB** max per extracted file, **80 MB** max total uncompressed payload, **100×** max compression ratio guard, and strict path-traversal rejection. Data is parsed strictly as JSON and never executed as code.
- **Portability:** Converted or installed libraries can be exported back to a local `.json` RollPageGear pack (preserving `license` and `sourceAttributions`) for personal transfer across your own devices. Export only writes a local file and never publishes or creates a share link.

### Working Examples
- Original homebrew example: [docs/examples/homebrew-sample.json](./examples/homebrew-sample.json)
- Minimal SRD 5.1 (CC BY 4.0) example with attribution: [docs/examples/srd-minimal-sample.json](./examples/srd-minimal-sample.json)

### License & Attribution Metadata

Format compatibility does **not** grant rights to the texts inside a file. RollPageGear preserves structured license metadata across import, merge, and export, and displays omitted rights as **Unspecified** (never automatically marking custom packs as SRD or permitted):

```json
{
  "format": "5e-compendium-pack",
  "schemaVersion": 1,
  "label": "My Campaign Custom Library",
  "license": {
    "author": "Jane Doe",
    "publisher": "Personal Campaign",
    "licenseBasis": "original-homebrew",
    "licenseName": "Original Homebrew",
    "licenseUrl": "https://creativecommons.org/licenses/by/4.0/legalcode",
    "attribution": "Created by Jane Doe for our table.",
    "modifications": "Converted to RollPageGear pack format."
  },
  "sourceAttributions": [
    {
      "source": "HB",
      "title": "My Campaign Notes",
      "author": "Jane Doe",
      "licenseBasis": "original-homebrew",
      "attribution": "Original homebrew by Jane Doe."
    }
  ],
  "manifest": {
    "schemaVersion": 1,
    "contentHash": "sha256-content-hash",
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
    "files": [
      "spells.json",
      "classes.json",
      "species.json",
      "backgrounds.json",
      "feats.json",
      "items.json",
      "rules.json"
    ]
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

Valid `licenseBasis` values: `"cc-by-4.0"`, `"ogl-1.0a"`, `"original-homebrew"`, `"custom-permission"`, or `"unspecified"`.

### Storage, Rollback & Remote URL Behavior
- Installing a library replaces `dnd_compendium` atomically only after full validation and explicit user confirmation.
- Saved characters in `dnd_user_data` are never modified or deleted; if a new library omits entries referenced by existing characters, missing reference counts are shown before and after install.
- A rollback point of the previous library state is saved automatically so you can revert via **Restore Previous Library**, or return to the built-in CC-BY-4.0 library at any time via **Reset to Built-in Core SRD**.
- **Remote URL import:** Downloading from a URL makes a direct browser HTTP request to the host you specify; that host receives standard HTTP request data (such as IP address and User-Agent). RollPageGear servers are not involved.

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
- Conflict resolution supports both **Create Copy (New ID)** and **Overwrite by ID**.
- On desktop browsers, export downloads a `.json` file directly; on mobile (iOS / Android), export uses the native Web Share API with automatic download and clipboard fallbacks.

---

## 3. External Sheet & AI Import

From **Import Character → External Sheet / AI Import**, you can:
1. Paste an external v5 character JSON export directly — RollPageGear detects the format, maps classes, subclasses, species, backgrounds, feats, ASI slots, spells, and equipment locally against your active compendium, and lets you resolve any ambiguous matches before saving.
2. Copy the built-in structured JSON prompt to convert any PDF/text character sheet with an AI assistant, then paste and validate the resulting JSON locally.
