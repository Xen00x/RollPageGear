# Legal Notices & Third-Party Attribution

## 1. Application Source Code (MIT License)

The source code, original **RPG** crest icon, and ornamental SVG border frames of **RollPageGear (RPG)** (`https://rollpagegear.com/`) are licensed under the MIT License. See [LICENSE](./LICENSE) for full terms.

## 2. System Reference Document 5.1 & 5.2 Content (CC-BY-4.0)

The built-in core rules data located in `public/compendium/` contains material derived from the System Reference Document 5.1 and System Reference Document 5.2, made available under the **Creative Commons Attribution 4.0 International License (CC-BY-4.0)**:

> This work includes material taken from the System Reference Document 5.1 ("SRD 5.1") by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.

> This work includes material taken from the System Reference Document 5.2 ("SRD 5.2") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

### Statement of Modifications (CC BY 4.0 Section 3(a)(1)(B))
- Converted SRD 5.1 and SRD 5.2 text into normalized JSON shards (`public/compendium/*.json`) for offline IndexedDB storage and MiniSearch full-text indexing.
- Reformatted tables, dice expressions, and cross-reference tags for interactive rendering.
- Excluded non-SRD optional features, lore passages, and editorial sidebars so only SRD 5.1 and SRD 5.2 material is distributed.

- RollPageGear (RPG) is an independent **5E compatible** open-source project and is not affiliated with, endorsed by, or sponsored by Wizards of the Coast LLC.
- Copies of these notices are also bundled offline at `/LICENSE`, `/NOTICE`, `/licenses.txt`, `/compendium/NOTICE.txt`, and inside the in-app **Licenses & Credits** view.

## 3. Fonts (SIL Open Font License 1.1)

RollPageGear bundles the following self-hosted open-source typefaces via Fontsource under the **SIL Open Font License 1.1**:

- **Cinzel** — Natanael Gama (`@fontsource/cinzel`)
- **Cinzel Decorative** — Natanael Gama (`@fontsource/cinzel-decorative`)
- **Almendra** — Ana Sanfelippo (`@fontsource/almendra`)

## 4. Open-Source Dependencies

Verified against `package.json` / `package-lock.json`:
- **React & React DOM** — MIT License
- **Lucide Icons (0.483.0)** — ISC License
- **Dexie.js & dexie-react-hooks** — Apache License 2.0
- **MiniSearch, Zustand, Zod, Vaul, Radix UI Slot, clsx, tailwind-merge, vite-plugin-pwa** — MIT License
- **class-variance-authority** — Apache License 2.0
