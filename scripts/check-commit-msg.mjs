#!/usr/bin/env node
/**
 * Conventional Commits v1.0.0 validator.
 *
 * Usage:
 *   node scripts/check-commit-msg.mjs <path-to-commit-msg-file>
 *   node scripts/check-commit-msg.mjs --range <git-rev-range>
 */

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const ALLOWED_TYPES = [
  'feat',
  'fix',
  'style',
  'refactor',
  'perf',
  'test',
  'docs',
  'build',
  'ci',
  'chore',
  'revert',
];

const CONVENTIONAL_HEADER_RE = new RegExp(
  `^(${ALLOWED_TYPES.join('|')})(\\([a-z0-9][a-z0-9._/-]*\\))?!?: [^\\s].+$`,
);

function isIgnoredSystemCommit(subject) {
  return (
    subject.startsWith('Merge ') ||
    subject.startsWith('Revert "') ||
    subject.startsWith('fixup! ') ||
    subject.startsWith('squash! ')
  );
}

function validateSubject(subject) {
  const trimmed = subject.trim();
  if (!trimmed) {
    return 'Commit message subject is empty.';
  }
  if (isIgnoredSystemCommit(trimmed)) {
    return null;
  }
  if (trimmed.length > 100) {
    return `Commit subject exceeds 100 characters (${trimmed.length}): "${trimmed}"`;
  }
  if (!CONVENTIONAL_HEADER_RE.test(trimmed)) {
    return [
      `Invalid Conventional Commit header: "${trimmed}"`,
      `Expected format: <type>(<scope>): <description>`,
      `Allowed types: ${ALLOWED_TYPES.join(', ')}`,
      `Example: feat(spells): unify spellbook quota header`,
    ].join('\n');
  }
  return null;
}

const args = process.argv.slice(2);

if (args[0] === '--range') {
  const range = args[1] || 'HEAD~1..HEAD';
  let output = '';
  try {
    output = execFileSync('git', ['log', '--format=%H%x09%s', range], {
      encoding: 'utf8',
    }).trim();
  } catch (err) {
    console.error(`Failed to inspect git range "${range}":`, err.message);
    process.exit(1);
  }
  if (!output) {
    console.log(`No commits found in range ${range}.`);
    process.exit(0);
  }
  const failures = [];
  for (const line of output.split(/\r?\n/)) {
    const [sha, ...rest] = line.split('\t');
    const subject = rest.join('\t');
    const error = validateSubject(subject);
    if (error) {
      failures.push(`${sha.slice(0, 7)} — ${error}`);
    }
  }
  if (failures.length > 0) {
    console.error('Conventional Commits check failed:\n');
    console.error(failures.join('\n\n'));
    process.exit(1);
  }
  console.log(`Conventional Commits check passed (${output.split(/\r?\n/).length} commit(s)).`);
  process.exit(0);
}

const msgFile = args[0];
if (!msgFile) {
  console.error('Usage: node scripts/check-commit-msg.mjs <commit-msg-file> | --range <rev-range>');
  process.exit(1);
}

const raw = readFileSync(msgFile, 'utf8');
const firstLine = raw
  .split(/\r?\n/)
  .map((line) => line.trim())
  .find((line) => line.length > 0 && !line.startsWith('#'));

const error = validateSubject(firstLine ?? '');
if (error) {
  console.error(`\n${error}\n`);
  process.exit(1);
}
