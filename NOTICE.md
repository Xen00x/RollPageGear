# Legal Notices & Third-Party Attribution

## 1. Application Source Code (GNU AGPL v3.0)

Copyright (C) 2026 RollPageGear (`https://rollpagegear.com/`).

The source code and ornamental SVG border frames of **RollPageGear (RPG)** are licensed under the **GNU Affero General Public License v3.0 (`AGPL-3.0-only`)**. See [LICENSE](./LICENSE) for full terms. Source code is publicly available at `https://github.com/Xen00x/RollPageGear`. Any modified or hosted network version must make its complete corresponding source code available under AGPL-3.0 (Section 13). The **RollPageGear** name and original **RPG** crest emblem remain original project branding and do not grant trademark rights.

## 2. System Reference Document 5.1 & 5.2.1 Content (CC-BY-4.0)

The built-in core rules data located in `public/compendium/` contains material derived from the System Reference Document 5.1 and System Reference Document 5.2.1, made available under the **Creative Commons Attribution 4.0 International License (CC-BY-4.0)**:

> This work includes material taken from the System Reference Document 5.1 ("SRD 5.1") by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.

> This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC and available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.

### Statement of Modifications (CC BY 4.0 Section 3(a)(1)(B))
- Converted SRD 5.1 and SRD 5.2.1 text into normalized JSON shards (`public/compendium/*.json`) with explicit `srdVersion` and `originId` provenance fields for offline IndexedDB storage and MiniSearch full-text indexing.
- Reformatted tables, dice expressions, structured item spells, and cross-reference tags for interactive rendering.
- Excluded non-SRD books, TCE optional class spell expansions, optional variant features, lore passages, and editorial sidebars so only verified SRD 5.1 and SRD 5.2.1 material is distributed.

- RollPageGear (RPG) is an independent **5E compatible** open-source project and is not affiliated with, endorsed by, or sponsored by Wizards of the Coast LLC.
- Copies of these notices are also bundled offline at `/LICENSE`, `/NOTICE`, `/licenses.txt`, `/compendium/NOTICE.txt`, and inside the in-app **Licenses & Credits** view.

## 3. Fonts (SIL Open Font License 1.1)

RollPageGear bundles the following self-hosted open-source typefaces via Fontsource under the **SIL Open Font License 1.1**:

- **Cinzel** — Natanael Gama (`@fontsource/cinzel`)
- **Cinzel Decorative** — Natanael Gama (`@fontsource/cinzel-decorative`)
- **Almendra** — Ana Sanfelippo (`@fontsource/almendra`)

## 4. Open-Source Dependencies

Verified against `package-lock.json` (verbatim license texts and NOTICE files for all 45 bundled runtime and Service Worker packages are included in [`public/licenses.txt`](./public/licenses.txt)):
- **react & react-dom (`19.3.1`)** — MIT License
- **lucide-react (`0.483.0`)** — ISC License
- **dexie (`4.4.7`) & dexie-react-hooks (`1.1.7`)** — Apache License 2.0
- **minisearch (`7.2.0`)** — MIT License
- **zustand (`5.1.0`)** — MIT License
- **zod (`4.6.7`)** — MIT License
- **vaul (`1.1.2`)** — MIT License
- **@radix-ui/react-slot (`1.5.3`)** — MIT License
- **class-variance-authority (`0.7.1`)** — Apache License 2.0
- **clsx (`2.1.1`)** — MIT License
- **tailwind-merge (`3.7.3`)** — MIT License
- **workbox-core, workbox-precaching, workbox-routing, workbox-strategies (`7.4.1`)** — MIT License (Google LLC, bundled into `sw.js`)
- **@fontsource/cinzel, @fontsource/cinzel-decorative, @fontsource/almendra (`5.3.1`)** — SIL Open Font License 1.1
