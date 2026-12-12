# Changelog

All notable changes to RollPageGear are documented in this file.

The format follows [Conventional Commits](https://www.conventionalcommits.org/) and [Semantic Versioning](https://semver.org/).

## [v1.4.1] - 2026-12-12

### Other Changes
- **license**: relicense application source code under GNU AGPL-3.0 (cfd5cd9)

## [v1.4.0] - 2026-12-12

### Features
- **seo**: add robots.txt, sitemap, JSON-LD, and search metadata (63450d4)

### Bug Fixes
- **security**: harden headers, parsers, cloud sync, CI, and add ESLint (1e7ba3d)

## [v1.3.1] - 2026-12-12

### Styling & UX
- **branding**: update app icons to gold gothic D20 RPG emblem (18511c2)

## [v1.3.0] - 2026-12-12

### Features
- **ui**: add live FLIP drag-and-drop overlay for gear cards (06948ea)
- **sheet**: add spell damage rolls, upcast dice totals, and gear sorting (53e68ec)

### Bug Fixes
- **ui**: show spell damage as inline text and stack cast and roll toasts (eddbb4d)
- **ux**: match Ctrl+K and Alt shortcuts by physical key code for non-Latin layouts (20ef0fd)

## [v1.2.0] - 2026-12-12

### Features
- **compendium**: add local user library converter, license metadata, rollback, and dist audit (ad82d32)

### Bug Fixes
- **ui**: prevent top and side drawers from dismissing on touch scroll (a623108)

## [v1.1.1] - 2026-12-12

### Bug Fixes
- **ux**: open focused RollPageGear JSON import dialog from Import Character (349155b)

### Other Changes
- **compliance**: remove third-party spell name examples from comments (f795b9d)

## [v1.1.0] - 2026-12-12

### Features
- **ux**: align modal and drawer spatial flow across desktop and mobile (902e589)
- unify Spellbook frame, fix mobile spell cards, collapse ASI/subclass stubs, enrich magic item modifiers, and add encumbrance toggles (8e5e718)
- SRD 5.1/5.2.1 RAW audit fixes, full-pack ETL isolation & UI/UX overhaul (a9b5d85)
- add BYO Cloud folder auto-sync and configurable backup reminders (cd7779d)
- release RollPageGame (RPG) local-first 5E PWA (7631032)

### Bug Fixes
- **import**: improve full-compendium alias resolution, DDB homebrew fidelity, and Mithral RAW (74856b8)
- **ci**: set GIT_DEFAULT_HASH=sha256 for GitHub Actions checkout (aea3148)
- eliminate Vaul drawer bleed, center search/preview modals, and fix Artificer/Belegestel skills, tools, spells, attacks, AC, and encumbrance (d2b8985)
- right-side DiceTray remount on resize, mobile top-switcher footer fit & filter tag snippet (f402d6c)
- full SRD 5.1 & 5.2.1 RAW audit compliance, validator, combat/rest engines, turn tracker & PWA cache (6067474)
- resolve P0/P1 QA findings (cloud sync safety, mobile banners, attunement, tag parser, SRD IP & UTF-8 headers, delete confirm, ErrorBoundary) (f13dfd2)
- close re-audit P1/P2 findings (SRD cleanup, full licenses, missing spell Cast, migration banner) (40b4b73)
- sync package-lock for npm ci and skip ETL prebuild on CI (08b3d55)
- resolve name-based subclass bonusSpells and rename brand to RollPageGear (ba2d9e9)

### Styling & UX
- **spells**: render flat vertical-divider spellbook quota columns (b5fdb4e)

### Other Changes
- **ci**: guard production wrangler deploy when GitHub secrets are unset (56bba6c)
- **ci**: configure staging.rollpagegear.com, conventional commits, and semver releases (8a0ba59)
- Fix cloud sync conflict guard, SRD Wish lore, 2024 short rest, Zod v4, licenses & WCAG 2.5.3 (b067c82)
- include Workbox MIT licenses for bundled service worker modules (df7e0ab)
- add RollPageGear — Character Sheets for 5e 2014+2024 tagline and Open Graph metadata (49ebe79)
- configure Cloudflare Workers Builds static assets deploy (c2930fa)
- Initial commit (3178444)
