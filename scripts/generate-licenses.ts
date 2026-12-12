import fs from 'node:fs';
import path from 'node:path';

interface LockPackage {
  version?: string;
  license?: string;
  dev?: boolean;
  devOptional?: boolean;
}

interface LockFile {
  packages: Record<string, LockPackage>;
}

const ROOT = process.cwd();
const lock = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'),
) as LockFile;
const rootLicense = fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8').trim();

// Runtime packages bundled into the published PWA Service Worker (dist/sw.js + dist/workbox-*.js)
// even though their parent generator (vite-plugin-pwa) is listed in devDependencies.
const BUNDLED_SW_PACKAGES = new Set([
  'workbox-core',
  'workbox-precaching',
  'workbox-routing',
  'workbox-strategies',
]);

// Verified upstream license texts for packages whose npm tarball omits its LICENSE file.
// react-remove-scroll-bar@2.3.8 is authored by Anton Korzunov under MIT (same upstream license
// as sibling packages react-remove-scroll and react-style-singleton in the same repository).
const VERIFIED_UPSTREAM_LICENSES: Record<string, { file: string; content: string }> = {
  'react-remove-scroll-bar': {
    file: 'LICENSE (verified upstream MIT — github.com/theKashey/react-remove-scroll-bar)',
    content: `MIT License

Copyright (c) 2017 Anton Korzunov

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`,
  },
};

const prodPackages = Object.entries(lock.packages)
  .filter(([key, pkg]) => {
    if (!key.startsWith('node_modules/')) return false;
    const pkgName = key.replace(/^node_modules\//, '');
    if (BUNDLED_SW_PACKAGES.has(pkgName)) return true;
    return !pkg.dev && !pkg.devOptional;
  })
  .map(([key, pkg]) => {
    const name = key.replace(/^node_modules\//, '');
    const pkgDir = path.join(ROOT, key);
    const files = fs.existsSync(pkgDir)
      ? fs
          .readdirSync(pkgDir)
          .filter((f) => /^(license|licence|notice|copying|copyrightnotice)/i.test(f))
          .sort()
      : [];
    const texts: { file: string; content: string }[] = [];
    for (const f of files) {
      const full = path.join(pkgDir, f);
      if (fs.statSync(full).isFile()) {
        texts.push({ file: f, content: fs.readFileSync(full, 'utf8').trim() });
      }
    }
    if (texts.length === 0 && VERIFIED_UPSTREAM_LICENSES[name]) {
      texts.push(VERIFIED_UPSTREAM_LICENSES[name]!);
    }
    return {
      name,
      version: pkg.version ?? 'unknown',
      license: pkg.license ?? 'Unknown',
      texts,
    };
  })
  .filter((p) => !p.name.startsWith('@types/'))
  .sort((a, b) => a.name.localeCompare(b.name));

const SRD_AND_PROJECT_HEADER = `ROLLPAGEGEAR (RPG) -- LICENSES, CREDITS & LEGAL NOTICES
========================================================================
Website: https://rollpagegear.com/
Source:  https://github.com/Xen00x/RollPageGear

1. APPLICATION SOURCE CODE & ORIGINAL ASSETS (GNU AGPL v3.0 / AGPL-3.0-only)
------------------------------------------------------------------------
Copyright (C) 2026 RollPageGear (https://rollpagegear.com/)

RollPageGear (RPG) is licensed under the GNU Affero General Public License
Version 3 (AGPL-3.0-only). Full license text: /LICENSE (and reproduced below).
Corresponding source code: https://github.com/Xen00x/RollPageGear

${rootLicense}

RollPageGear (RPG) is an independent, 5E compatible open-source application.
It is not affiliated with, endorsed by, or sponsored by Wizards of the Coast LLC.

The RollPageGear ("RPG") name and emblem icon (icon-192.png, icon-512.png,
apple-touch-icon.png) remain original project branding; ornamental SVG card
border frames and application source code are distributed under GNU AGPL v3.0.

2. BUILT-IN RULES COMPENDIUM -- CREATIVE COMMONS ATTRIBUTION 4.0 (CC BY 4.0)
------------------------------------------------------------------------
The built-in compendium bundled under /compendium/ contains material from
the System Reference Document 5.1 ("SRD 5.1") and the System Reference
Document 5.2.1 ("SRD 5.2.1"):

  This work includes material taken from the System Reference Document 5.1
  ("SRD 5.1") by Wizards of the Coast LLC and available at
  https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1
  is licensed under the Creative Commons Attribution 4.0 International License
  available at https://creativecommons.org/licenses/by/4.0/legalcode.

  This work includes material from the System Reference Document 5.2.1
  ("SRD 5.2.1") by Wizards of the Coast LLC and available at
  https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative
  Commons Attribution 4.0 International License available at
  https://creativecommons.org/licenses/by/4.0/legalcode.

Statement of Modifications (CC BY 4.0 Section 3(a)(1)(B)):
  SRD 5.1 and SRD 5.2.1 entries have been transformed into structured JSON
  records with provenance metadata for offline IndexedDB indexing, search,
  and interactive character sheet calculation. All non-SRD books, optional
  variant class spell expansions, variant features, setting-specific lore,
  and non-SRD editorial sidebars have been excluded from the built-in
  compendium.

3. BUNDLED RUNTIME DEPENDENCIES & SELF-HOSTED FONTS (LOCKFILE-VERIFIED)
------------------------------------------------------------------------
All versions below match package-lock.json exactly:
`;

const summaryLines = prodPackages.map(
  (p) => `- ${p.name}@${p.version} (${p.license})`,
);

const noticeBody = `${SRD_AND_PROJECT_HEADER}${summaryLines.join('\n')}

Full verbatim third-party license texts and copyright notices are bundled in:
  /licenses.txt
`;

const missingLicensePkgs = prodPackages.filter((p) => p.texts.length === 0);
if (missingLicensePkgs.length > 0) {
  console.error(
    'ERROR: Missing verbatim license text for bundled runtime package(s):',
    missingLicensePkgs.map((p) => `${p.name}@${p.version}`).join(', '),
  );
  process.exit(1);
}

const fullLicenseSections = prodPackages.map((p) => {
  const header = `========================================================================
Package: ${p.name}@${p.version}
License: ${p.license}
========================================================================`;
  const body = p.texts
    .map((t) => `--- ${t.file} ---\n${t.content}`)
    .join('\n\n');
  return `${header}\n${body}`;
});

const UTF8_BOM = '\uFEFF';

const fullLicensesTxt = `${UTF8_BOM}${SRD_AND_PROJECT_HEADER}${summaryLines.join('\n')}

4. FULL THIRD-PARTY LICENSE TEXTS & COPYRIGHT NOTICES
------------------------------------------------------------------------
The following license texts and NOTICE files are reproduced verbatim from the
installed packages resolved in package-lock.json.

${fullLicenseSections.join('\n\n')}
`;

fs.writeFileSync(path.join(ROOT, 'public', 'LICENSE'), `${rootLicense}\n`, 'utf8');
fs.writeFileSync(path.join(ROOT, 'public', 'licenses.txt'), fullLicensesTxt, 'utf8');
fs.writeFileSync(path.join(ROOT, 'public', 'NOTICE'), `${UTF8_BOM}${noticeBody}`, 'utf8');
fs.writeFileSync(
  path.join(ROOT, 'public', 'compendium', 'NOTICE.txt'),
  `${UTF8_BOM}${noticeBody}`,
  'utf8',
);

// Generate lockfile-synchronized runtime dependency metadata for LicensesSheet.tsx
const pkgJson = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'),
) as { dependencies?: Record<string, string> };
const directRuntimeNames = new Set<string>([
  ...Object.keys(pkgJson.dependencies ?? {}).filter((n) => !n.startsWith('@fontsource/')),
  ...BUNDLED_SW_PACKAGES,
]);
const runtimeEntries = prodPackages
  .filter((p) => directRuntimeNames.has(p.name))
  .map((p) => ({
    name: p.name,
    version: p.version,
    license: p.license,
  }));

const generatedDir = path.join(ROOT, 'src', 'generated');
fs.mkdirSync(generatedDir, { recursive: true });
const generatedTs = `// AUTO-GENERATED by scripts/generate-licenses.ts from package-lock.json — do not edit manually.

export interface RuntimeLicenseEntry {
  readonly name: string;
  readonly version: string;
  readonly license: string;
}

export const GENERATED_RUNTIME_LICENSES: readonly RuntimeLicenseEntry[] = ${JSON.stringify(
  runtimeEntries,
  null,
  2,
)} as const;
`;
fs.writeFileSync(path.join(generatedDir, 'runtimeLicenses.ts'), generatedTs, 'utf8');

console.log(
  `Generated public/licenses.txt (${fullLicensesTxt.length} bytes, ${prodPackages.length} packages), public/NOTICE, public/compendium/NOTICE.txt, and src/generated/runtimeLicenses.ts (${runtimeEntries.length} runtime packages).`,
);
