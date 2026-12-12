# RollPageGear — Character Sheets for 5e 2014+2024

**Website:** [rollpagegear.com](https://rollpagegear.com/)

A **local-first, offline-capable Progressive Web App (PWA)** for managing **5E compatible** tabletop RPG character sheets, rolling dice, and browsing a searchable SRD compendium — supporting both **2014 (SRD 5.1)** and **2024 (SRD 5.2)** rulesets across **PC, tablets, Android, and iOS**.

Everything runs 100% locally in your browser with zero backend servers, zero accounts, and zero telemetry.

---

## Key Features

### Character Sheet & Rules Engine
- **Dual Ruleset Support (2014 & 2024):** Build and run characters under either 2014 or 2024 rules, including multiclassing, subclass progression, flexible origin ability bonuses, and 2024 Weapon Mastery tags.
- **Deterministic Calculation Pipeline:** Live recomputation of ability scores, saving throws, 18 skills (proficiency, half-proficiency, expertise, minimum roll floors), Armor Class, initiative, speed, passive senses, weapon attacks, spell save DC / spell attack bonus, hit dice, and class resources — with full source breakdowns on tap.
- **Guided Character Wizard & Level-Up Flow:** Step-by-step creation (Point Buy, Standard Array, 4d6kh3 Roll, or Manual) with starter kit currency/equipment resolution, plus level-up workflow supporting multiclassing, ASI/Feats, spell quotas, and spell swapping.
- **Editable Choices & Quick Edit:** Re-pick or replace completed ASI/Feat choices at any time with live HP and ability score diff previews, manage custom overrides, and add custom homebrew features/items/spells.
- **Spellbook Management:** Clear separation of **Prepared**, **Known / Spellbook**, and **Class List**, enforced RAW cantrip & leveled-spell quotas with optional campaign override, interactive slot tracking, and cast feedback notifications.
- **Inventory & Attunement:** Weight/encumbrance tracking, coin purse editor (pp/gp/ep/sp/cp), equip & attunement toggles (3-slot limit with automatic magic item modifier application).
- **Short & Long Rests + HP Manager:** Interactive hit dice healing, temp HP absorption, death saves, conditions, exhaustion levels, and combat toggles.

### Built-in Dice Roller
- Tactile formula engine (`1d20+7`, `2d6+4`, `4d6kh3`, critical hits `×2`, Advantage / Disadvantage, minimum roll floors).
- One-tap rolling directly from ability scores, saves, initiative, skills, attacks, and inline rule text.
- Floating roll toast and full roll history drawer (`Alt+D` on desktop).

### Offline Compendium & Custom Packs
- **Pre-bundled Core SRD 5.1 & 5.2 Library:** Ships with 2,000+ CC-BY-4.0 SRD entries (spells, classes, subclasses, species, backgrounds, feats, items, and rules) indexed into IndexedDB and searched via a dedicated **Web Worker** (`MiniSearch`).
- **Custom Compendium Pack Import:** Load your own local `.json` homebrew/custom compendium pack or import directly from an HTTPS / GitHub raw URL — persisted across reloads with one-click reset to the built-in SRD library. See [docs/COMPENDIUM_PACK_SPEC.md](./docs/COMPENDIUM_PACK_SPEC.md).

### Dark-Fantasy Theme Engine
- **2 Skins:** Obsidian Grimoire (default) & Iron Tavern Gate.
- **5 Accent Palettes:** Silver (default), Crimson, Emerald, Violet, Sapphire.
- **6 Ornamental Border Frames:** Gothic, Arcane, Necro, Druid, Frost, Minimal.
- Self-hosted SIL Open Font License typefaces (`Cinzel`, `Cinzel Decorative`, `Almendra`).

### Cross-Platform PWA & Local Backups
- **Responsive Across Devices:** Floating forged bottom dock on mobile/portrait tablets; top horizontal navigation bar and multi-column layouts on landscape tablets and desktop monitors.
- **Desktop Keyboard Shortcuts:** `Alt+1` through `Alt+5` switch tabs (`Sheet`, `Actions`, `Spells`, `Gear`, `Lore`); `Alt+D` toggles the Dice Tray.
- **Local-First Persistence & Backups:** Isolated IndexedDB databases (`dnd_compendium` vs `dnd_user_data`) so compendium updates never touch your characters. Export/import single characters or full backup bundles (`.json`), plus external v5 character JSON converter and AI-assisted sheet import wizard.

---

## Tech Stack

| Layer | Technology |
|---|---|
| UI & Routing | React 19, TypeScript 5.8 (strict + `noUncheckedIndexedAccess`), Tailwind CSS 3.4, Vaul, Lucide Icons |
| State & Validation | Zustand 5, Zod 3 |
| Offline Storage | Dexie.js 4 (IndexedDB), `vite-plugin-pwa` (Workbox precaching) |
| Full-Text Search | MiniSearch 7 running inside a dedicated Web Worker |
| Build & Testing | Vite 6, Vitest 3, Testing Library, `fake-indexeddb`, `jsdom` |

---

## Quick Start

### Prerequisites
- **Node.js 20+** and `npm`

### Install & Run Locally

```bash
# 1. Install dependencies
npm install

# 2. Start local dev server (accessible on LAN with --host)
npm run dev
```

### Useful Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start Vite dev server with HMR |
| `npm run typecheck` | Run strict TypeScript check (`tsc --noEmit`) |
| `npm test` | Run full Vitest test suite (26 suites, 190 tests) |
| `npm run test:watch` | Run Vitest in interactive watch mode |
| `npm run etl` | Rebuild SRD compendium shards into `public/compendium/` |
| `npm run build` | Build production PWA bundle + Service Worker into `dist/` |

---

## Deployment

RollPageGear builds to a 100% static SPA in `dist/` and can be hosted anywhere (e.g. `https://rollpagegear.com/`):

- **Cloudflare Pages / Workers Assets:** Build command `npm run build`, output directory `dist`.
- **Netlify / Vercel / GitHub Pages:** Upload or deploy `dist/` with SPA fallback to `index.html`.

### Installing as an Offline App (PWA)
- **Windows / macOS (Chrome, Edge):** Click the **Install** icon in the address bar or open **Backup → Install App (Offline PWA)**.
- **Android (Chrome):** Tap **Install App** in Backup or choose **Add to Home screen** from the browser menu.
- **iOS / iPadOS (Safari):** Tap **Share → Add to Home Screen** (supports full-screen standalone mode and safe areas).

---

## Documentation

- [Architecture Overview](./docs/ARCHITECTURE.md) — storage isolation, calculation pipeline, worker search, and code-splitting.
- [Compendium Pack & Backup Specification](./docs/COMPENDIUM_PACK_SPEC.md) — JSON format for custom/homebrew compendium packs and character backups.
- [Legal Notices & Third-Party Attribution](./NOTICE.md) — GNU AGPL-3.0 license, CC-BY-4.0 SRD 5.1/5.2 attribution, and SIL OFL 1.1 font credits.

---

## License & Attribution

- **Source Code:** [GNU Affero General Public License v3.0 (AGPL-3.0-only)](./LICENSE). Hosted forks or modified deployments must publish their corresponding source code under AGPL-3.0.
- **Bundled Rules Data (`public/compendium/`):** Derived from the System Reference Document 5.1 and 5.2 under **CC-BY-4.0**. See [NOTICE.md](./NOTICE.md) for the complete attribution notice.
- **Fonts:** `Cinzel`, `Cinzel Decorative`, and `Almendra` under the **SIL Open Font License 1.1**.
