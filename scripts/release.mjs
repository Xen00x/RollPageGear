#!/usr/bin/env node
/**
 * Semantic Versioning release helper for RollPageGear.
 *
 * Bumps package.json (+ package-lock.json), updates CHANGELOG.md from
 * Conventional Commits since the previous vX.Y.Z tag, creates a release commit
 * `chore(release): vX.Y.Z`, and creates an annotated git tag `vX.Y.Z`.
 *
 * Does NOT push automatically so you can review before publishing to production.
 *
 * Usage:
 *   npm run release -- patch
 *   npm run release -- minor
 *   npm run release -- major
 *   npm run release -- 1.2.0
 *   npm run release -- minor --dry-run
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)$/;

function runGit(args, options = {}) {
  return execFileSync('git', args, { encoding: 'utf8', ...options }).trim();
}

function parseSemver(version) {
  const m = SEMVER_RE.exec(version);
  if (!m) {
    throw new Error(`Invalid SemVer version: "${version}"`);
  }
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function nextVersion(current, bump) {
  const [major, minor, patch] = parseSemver(current);
  if (bump === 'major') return `${major + 1}.0.0`;
  if (bump === 'minor') return `${major}.${minor + 1}.0`;
  if (bump === 'patch') return `${major}.${minor}.${patch + 1}`;
  if (SEMVER_RE.test(bump)) return bump;
  throw new Error(`Unsupported release target "${bump}". Use patch, minor, major, or X.Y.Z.`);
}

function findLatestTag() {
  try {
    return runGit(['describe', '--tags', '--abbrev=0', '--match', 'v*.*.*'], {
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return null;
  }
}

function collectChangelogSection(version, prevTag) {
  const range = prevTag ? `${prevTag}..HEAD` : 'HEAD';
  let log = '';
  try {
    log = runGit(['log', '--format=%h%x09%s', range]);
  } catch {
    log = '';
  }

  const groups = {
    breaking: [],
    feat: [],
    fix: [],
    style: [],
    refactor: [],
    other: [],
  };

  const lines = log ? log.split(/\r?\n/) : [];
  for (const line of lines) {
    const [sha, ...rest] = line.split('\t');
    const subject = rest.join('\t').trim();
    if (!subject || subject.startsWith('chore(release):')) continue;

    const match = /^([a-z]+)(?:\(([^)]+)\))?(!)?:\s*(.+)$/.exec(subject);
    if (!match) {
      groups.other.push(`- ${subject} (${sha})`);
      continue;
    }
    const [, type, scope, bang, desc] = match;
    const label = scope ? `**${scope}**: ${desc}` : desc;
    const entry = `- ${label} (${sha})`;

    if (bang) {
      groups.breaking.push(entry);
    }
    if (type === 'feat') groups.feat.push(entry);
    else if (type === 'fix') groups.fix.push(entry);
    else if (type === 'style') groups.style.push(entry);
    else if (type === 'refactor' || type === 'perf') groups.refactor.push(entry);
    else groups.other.push(entry);
  }

  const today = new Date().toISOString().slice(0, 10);
  const parts = [`## [v${version}] - ${today}`];

  const sections = [
    ['Breaking Changes', groups.breaking],
    ['Features', groups.feat],
    ['Bug Fixes', groups.fix],
    ['Styling & UX', groups.style],
    ['Refactoring & Performance', groups.refactor],
    ['Other Changes', groups.other],
  ];

  let hasAny = false;
  for (const [heading, items] of sections) {
    if (items.length === 0) continue;
    hasAny = true;
    parts.push('', `### ${heading}`, ...items);
  }

  if (!hasAny) {
    parts.push('', '- Maintenance release.');
  }

  return parts.join('\n') + '\n';
}

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const bump = args.find((a) => !a.startsWith('--'));

if (!bump) {
  console.error('Usage: npm run release -- <patch|minor|major|X.Y.Z> [--dry-run]');
  process.exit(1);
}

const branch = runGit(['rev-parse', '--abbrev-ref', 'HEAD']);
if (branch !== 'main' && !dryRun) {
  console.error(`Releases must be cut from "main" (currently on "${branch}").`);
  process.exit(1);
}

const dirty = runGit(['status', '--porcelain']);
if (dirty && !dryRun) {
  console.error('Working tree is not clean. Commit or stash changes before releasing.');
  process.exit(1);
}

const pkgPath = resolve('package.json');
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
const targetVersion = nextVersion(pkg.version, bump);
const tagName = `v${targetVersion}`;
const prevTag = findLatestTag();
const section = collectChangelogSection(targetVersion, prevTag);

if (dryRun) {
  console.log(`[dry-run] Current version: ${pkg.version}`);
  console.log(`[dry-run] Target version:  ${targetVersion} (${tagName})`);
  console.log(`[dry-run] Previous tag:    ${prevTag ?? '(none)'}`);
  console.log('\n--- CHANGELOG PREVIEW ---\n');
  console.log(section);
  process.exit(0);
}

// 1. Update package.json
pkg.version = targetVersion;
writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');

// 2. Update package-lock.json if present
const lockPath = resolve('package-lock.json');
if (existsSync(lockPath)) {
  const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
  lock.version = targetVersion;
  if (lock.packages && lock.packages['']) {
    lock.packages[''].version = targetVersion;
  }
  writeFileSync(lockPath, JSON.stringify(lock, null, 2) + '\n', 'utf8');
}

// 3. Prepend to CHANGELOG.md
const changelogPath = resolve('CHANGELOG.md');
const header = '# Changelog\n\nAll notable changes to RollPageGear are documented in this file.\n\nThe format follows [Conventional Commits](https://www.conventionalcommits.org/) and [Semantic Versioning](https://semver.org/).\n\n';
if (existsSync(changelogPath)) {
  const existing = readFileSync(changelogPath, 'utf8');
  const firstReleaseIdx = existing.indexOf('\n## [');
  if (firstReleaseIdx !== -1) {
    const prefix = existing.slice(0, firstReleaseIdx + 1);
    const rest = existing.slice(firstReleaseIdx + 1);
    writeFileSync(changelogPath, `${prefix}${section}\n${rest}`, 'utf8');
  } else {
    writeFileSync(changelogPath, `${existing.trimEnd()}\n\n${section}`, 'utf8');
  }
} else {
  writeFileSync(changelogPath, `${header}${section}`, 'utf8');
}

// 4. Commit and tag
const filesToStage = ['package.json', 'CHANGELOG.md'];
if (existsSync(lockPath)) filesToStage.push('package-lock.json');
runGit(['add', ...filesToStage]);
runGit(['commit', '-m', `chore(release): ${tagName}`]);
runGit(['tag', '-a', tagName, '-m', `Release ${tagName}`]);

console.log(`\nCreated release commit and tag ${tagName}.`);
console.log('Verify on staging first, then publish to production with:');
console.log(`  git push origin main --follow-tags\n`);
