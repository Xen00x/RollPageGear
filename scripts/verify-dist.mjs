#!/usr/bin/env node
/**
 * Public distribution (`dist/`) & PWA asset allowlist verifier.
 *
 * Ensures that the built production bundle (including `dist/compendium/` and
 * `dist/sw.js` precache manifest) contains ONLY permitted public SRD and app
 * assets — never `data/`, `local-exports/`, user libraries, test fixtures, or
 * non-SRD leaks.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const DIST_DIR = path.resolve(ROOT, 'dist');

const ALLOWED_TOP_LEVEL_ENTRIES = new Set([
  'assets',
  'compendium',
  'icons',
  'index.html',
  'manifest.webmanifest',
  'registerSW.js',
  'sw.js',
  'LICENSE',
  'NOTICE',
  'licenses.txt',
  'favicon.ico',
  'favicon.svg',
  'apple-touch-icon.png',
  'og-image.png',
  'og-image.svg',
  'robots.txt',
  'sitemap.xml',
  '_headers',
  '_redirects',
]);

const EXPECTED_COMPENDIUM_FILES = new Set([
  'manifest.json',
  'spells.json',
  'classes.json',
  'species.json',
  'backgrounds.json',
  'feats.json',
  'items.json',
  'rules.json',
]);

const OPTIONAL_COMPENDIUM_NOTICE_FILES = new Set(['NOTICE.txt']);

const FORBIDDEN_PATH_SEGMENTS = [
  /(?:^|\/)data(?:\/|$)/i,
  /(?:^|\/)local-exports(?:\/|$)/i,
  /full-compendium/i,
  /5etools-raw/i,
  /(?:^|\/)\.env/i,
  /__tests__/i,
  /test-fixtures/i,
];

const FORBIDDEN_SRD_CONTENT_PATTERNS = [
  { label: 'Apparatus of Kwalish', regex: /\bApparatus of Kwalish\b/i },
  { label: "Heward's Handy Haversack", regex: /\bHeward's Handy Haversack\b/i },
  { label: "Lolth's Sting", regex: /\bLolth's Sting\b/i },
  { label: 'Planescape/Sigil/Lady of Pain', regex: /\b(?:City of Sigil|Lady of Pain|Planescape)\b/i },
  { label: 'Non-SRD Slaad', regex: /\bSlaad\b/i },
  { label: 'Dragonlance/Krynn', regex: /\b(?:Dragonlance|Krynn|Towers of High Sorcery)\b/i },
  { label: 'TCE references', regex: /\|TCE(?:\||"|\})/i },
  { label: '5etools editorial links', regex: /coveryourtracks\.eff\.org|rpg\.stackexchange\.com|\{@5etools\b|\{@note\b/i },
];

const errors = [];

function walkFiles(dir, relPrefix = '') {
  const results = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const rel = relPrefix ? `${relPrefix}/${entry}` : entry;
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...walkFiles(full, rel));
    } else {
      results.push(rel);
    }
  }
  return results;
}

if (!existsSync(DIST_DIR)) {
  console.error('ERROR: dist/ directory does not exist. Run "npm run build" first.');
  process.exit(1);
}

// 1. Check top-level dist/ allowlist
const topEntries = readdirSync(DIST_DIR);
for (const entry of topEntries) {
  if (entry.startsWith('workbox-') && entry.endsWith('.js')) continue;
  if (entry.startsWith('icon-') && entry.endsWith('.png')) continue;
  if (!ALLOWED_TOP_LEVEL_ENTRIES.has(entry)) {
    errors.push(`Unexpected top-level entry in dist/: "${entry}"`);
  }
}

// 2. Walk every file in dist/ and reject forbidden path patterns
const allDistFiles = walkFiles(DIST_DIR);
for (const relPath of allDistFiles) {
  for (const re of FORBIDDEN_PATH_SEGMENTS) {
    if (re.test(relPath)) {
      errors.push(`Forbidden file path in dist/: "${relPath}"`);
    }
  }
}

// 3. Verify dist/compendium/ contains ONLY the 8 verified SRD shards
const distCompendiumDir = path.join(DIST_DIR, 'compendium');
if (!existsSync(distCompendiumDir)) {
  errors.push('Missing dist/compendium/ directory.');
} else {
  const compFiles = readdirSync(distCompendiumDir);
  for (const f of compFiles) {
    if (!EXPECTED_COMPENDIUM_FILES.has(f) && !OPTIONAL_COMPENDIUM_NOTICE_FILES.has(f)) {
      errors.push(`Unexpected file in dist/compendium/: "${f}"`);
    }
  }
  for (const expected of EXPECTED_COMPENDIUM_FILES) {
    if (!compFiles.includes(expected)) {
      errors.push(`Missing required SRD shard in dist/compendium/: "${expected}"`);
    }
  }

  for (const f of compFiles) {
    if (!EXPECTED_COMPENDIUM_FILES.has(f)) continue;
    const content = readFileSync(path.join(distCompendiumDir, f), 'utf8');
    for (const { label, regex } of FORBIDDEN_SRD_CONTENT_PATTERNS) {
      if (regex.test(content)) {
        errors.push(`Forbidden non-SRD pattern (${label}) detected in dist/compendium/${f}`);
      }
    }

    if (f !== 'manifest.json') {
      const parsed = JSON.parse(content);
      const records = Array.isArray(parsed)
        ? parsed
        : [...(parsed.classes ?? []), ...(parsed.subclasses ?? [])];
      for (const rec of records) {
        if (rec.srdVersion !== '5.1' && rec.srdVersion !== '5.2.1') {
          errors.push(`Record "${rec.id}" in dist/compendium/${f} is missing verified srdVersion.`);
          break;
        }
      }
    }
  }
}

// 4. Verify PWA precache manifest inside dist/sw.js
const swPath = path.join(DIST_DIR, 'sw.js');
if (!existsSync(swPath)) {
  errors.push('Missing PWA service worker dist/sw.js.');
} else {
  const swText = readFileSync(swPath, 'utf8');
  const urlMatches = [...swText.matchAll(/url:\s*"([^"]+)"/g)].map((m) => m[1]);
  if (urlMatches.length === 0) {
    errors.push('Could not find any precache URL entries in dist/sw.js.');
  }
  for (const precacheUrl of urlMatches) {
    for (const re of FORBIDDEN_PATH_SEGMENTS) {
      if (re.test(precacheUrl)) {
        errors.push(`Forbidden asset URL in dist/sw.js precache manifest: "${precacheUrl}"`);
      }
    }
  }
}

// 5. Verify licenses.txt and NOTICE.md
const licensesPath = path.join(DIST_DIR, 'licenses.txt');
if (!existsSync(licensesPath)) {
  errors.push('Missing dist/licenses.txt.');
} else {
  const licensesText = readFileSync(licensesPath, 'utf8');
  if (/no standalone LICENSE file shipped/i.test(licensesText)) {
    errors.push('dist/licenses.txt contains placeholder text.');
  }
}

const noticePath = path.resolve(ROOT, 'NOTICE.md');
if (!existsSync(noticePath)) {
  errors.push('Missing NOTICE.md in repository root.');
} else {
  const noticeText = readFileSync(noticePath, 'utf8');
  if (!noticeText.includes('SRD 5.1') || !noticeText.includes('SRD 5.2.1')) {
    errors.push('NOTICE.md must reference both SRD 5.1 and SRD 5.2.1.');
  }
}

if (errors.length > 0) {
  console.error('Public dist verification FAILED:\n');
  for (const e of errors) {
    console.error(`  - ${e}`);
  }
  process.exit(1);
}

console.log(
  `Public dist verification PASSED (${allDistFiles.length} built assets, 8 verified SRD shards, clean PWA precache & NOTICE).`,
);
