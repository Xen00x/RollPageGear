export type JsonRecord = Record<string, unknown>;

export interface CopyReference {
  name: string;
  source: string;
  className?: string;
  classSource?: string;
  shortName?: string;
  _preserve?: Record<string, boolean>;
  _mod?: Record<string, unknown>;
}

export interface ResolveCopiesOptions {
  allowMissingTarget?: boolean;
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_CLONE_DEPTH = 32;
const MAX_MODS_PER_FIELD = 64;
const MAX_MOD_STRING_LENGTH = 512_000;
const MAX_MOD_ARRAY_LENGTH = 10_000;
const SAFE_REGEX_FLAGS = new Set(['i', 'm', 's', 'u']);

const SKIP_COPY_METADATA_KEYS = new Set([
  'srd',
  'basicRules',
  'reprintedAs',
  'otherSources',
  'hasFluff',
  'hasFluffImages',
  'page',
]);

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function deepClone<T>(value: T, depth = 0): T {
  if (depth >= MAX_CLONE_DEPTH) {
    throw new Error(`Maximum nesting depth (${MAX_CLONE_DEPTH}) exceeded while resolving _copy.`);
  }
  if (Array.isArray(value)) {
    return value.map((item) => deepClone(item, depth + 1)) as unknown as T;
  }
  if (isRecord(value)) {
    const out: JsonRecord = {};
    for (const [key, val] of Object.entries(value)) {
      if (FORBIDDEN_KEYS.has(key)) continue;
      out[key] = deepClone(val, depth + 1);
    }
    return out as T;
  }
  return value;
}

function getEntityKey(
  name: string,
  source: string,
  className?: string,
  classSource?: string,
  shortName?: string,
): string {
  const base = `${name.trim().toLowerCase()}|${source.trim().toLowerCase()}`;
  if (className || classSource || shortName) {
    return `${base}|${(className ?? '').trim().toLowerCase()}|${(classSource ?? '').trim().toLowerCase()}|${(shortName ?? '').trim().toLowerCase()}`;
  }
  return base;
}

function getRecordEntityKey(record: JsonRecord): string {
  const name = typeof record.name === 'string' ? record.name : '<unnamed>';
  const source = typeof record.source === 'string' ? record.source : '<unknown>';
  const className = typeof record.className === 'string' ? record.className : undefined;
  const classSource = typeof record.classSource === 'string' ? record.classSource : undefined;
  const shortName = typeof record.shortName === 'string' ? record.shortName : undefined;
  return getEntityKey(name, source, className, classSource, shortName);
}

function getItemMatchName(item: unknown): string | null {
  if (typeof item === 'string') {
    return item;
  }
  if (isRecord(item) && typeof item.name === 'string') {
    return item.name;
  }
  return null;
}

function toArrayOfItems(items: unknown): unknown[] {
  if (Array.isArray(items)) {
    return items.map((item) => deepClone(item));
  }
  if (items !== undefined) {
    return [deepClone(items)];
  }
  return [];
}

function replaceTextInNode(
  node: unknown,
  pattern: RegExp,
  replacement: string,
  depth = 0,
): unknown {
  if (depth >= MAX_CLONE_DEPTH) {
    return node;
  }
  if (typeof node === 'string') {
    const next = node.replace(pattern, () => replacement);
    if (next.length > MAX_MOD_STRING_LENGTH) {
      throw new Error(
        `Text modification exceeded the safety length limit (${MAX_MOD_STRING_LENGTH} characters).`,
      );
    }
    return next;
  }
  if (Array.isArray(node)) {
    return node.map((item) => replaceTextInNode(item, pattern, replacement, depth + 1));
  }
  if (isRecord(node)) {
    const updated: JsonRecord = {};
    for (const [key, value] of Object.entries(node)) {
      if (FORBIDDEN_KEYS.has(key)) continue;
      updated[key] = replaceTextInNode(value, pattern, replacement, depth + 1);
    }
    return updated;
  }
  return node;
}

function sanitizeRegexFlags(rawFlags: unknown): string {
  const input = typeof rawFlags === 'string' ? rawFlags : '';
  const deduped = new Set<string>(['g']);
  for (const ch of input) {
    if (SAFE_REGEX_FLAGS.has(ch)) {
      deduped.add(ch);
    }
  }
  return Array.from(deduped).join('');
}

function assertSafeArrayLength(arr: unknown[]): unknown[] {
  if (arr.length > MAX_MOD_ARRAY_LENGTH) {
    throw new Error(
      `Array modification exceeded the safety length limit (${MAX_MOD_ARRAY_LENGTH} items).`,
    );
  }
  return arr;
}

function applySingleMod(currentValue: unknown, mod: JsonRecord): unknown {
  const mode = typeof mod.mode === 'string' ? mod.mode : '';

  switch (mode) {
    case 'replaceArr': {
      if (!Array.isArray(currentValue)) {
        return currentValue;
      }
      const targetName = typeof mod.replace === 'string' ? mod.replace : '';
      const replacementItems = toArrayOfItems(mod.items);
      const next: unknown[] = [];
      let replaced = false;
      for (const element of currentValue) {
        if (!replaced && getItemMatchName(element) === targetName) {
          next.push(...replacementItems);
          replaced = true;
        } else {
          next.push(element);
        }
      }
      return assertSafeArrayLength(next);
    }

    case 'appendArr':
    case 'appendEntries': {
      const baseArray = Array.isArray(currentValue) ? [...currentValue] : [];
      const payload = mod.items !== undefined ? mod.items : mod.entries;
      baseArray.push(...toArrayOfItems(payload));
      return assertSafeArrayLength(baseArray);
    }

    case 'prependArr': {
      const baseArray = Array.isArray(currentValue) ? [...currentValue] : [];
      const itemsToPrepend = toArrayOfItems(mod.items);
      return assertSafeArrayLength([...itemsToPrepend, ...baseArray]);
    }

    case 'removeArr': {
      if (!Array.isArray(currentValue)) {
        return currentValue;
      }
      const namesToRemove = new Set<string>();
      const rawNames = mod.names ?? mod.items ?? mod.replace;
      if (typeof rawNames === 'string') {
        namesToRemove.add(rawNames);
      } else if (isStringArray(rawNames)) {
        for (const name of rawNames) {
          namesToRemove.add(name);
        }
      }
      return currentValue.filter((element) => {
        const matchName = getItemMatchName(element);
        return matchName === null || !namesToRemove.has(matchName);
      });
    }

    case 'replaceTxt': {
      const search = typeof mod.replace === 'string' ? mod.replace : '';
      const replacement = typeof mod.with === 'string' ? mod.with : '';
      if (search.length === 0) {
        return currentValue;
      }
      const flags = sanitizeRegexFlags(mod.flags);
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, flags);
      return replaceTextInNode(currentValue, regex, replacement);
    }

    default:
      return currentValue;
  }
}

function applyMods(target: JsonRecord, mods: JsonRecord): void {
  for (const [fieldKey, instruction] of Object.entries(mods)) {
    if (FORBIDDEN_KEYS.has(fieldKey)) continue;
    const rawList = Array.isArray(instruction)
      ? instruction
      : [instruction];
    const instructionList = rawList.slice(0, MAX_MODS_PER_FIELD);
    let current = target[fieldKey];
    for (const singleMod of instructionList) {
      if (isRecord(singleMod)) {
        current = applySingleMod(current, singleMod);
      }
    }
    if (current !== undefined) {
      target[fieldKey] = current;
    }
  }
}

function parseCopyReference(rawCopy: unknown): CopyReference | null {
  if (!isRecord(rawCopy)) {
    return null;
  }
  if (typeof rawCopy.name !== 'string' || typeof rawCopy.source !== 'string') {
    return null;
  }
  const preserve: Record<string, boolean> = {};
  if (isRecord(rawCopy._preserve)) {
    for (const [k, v] of Object.entries(rawCopy._preserve)) {
      if (FORBIDDEN_KEYS.has(k)) continue;
      if (typeof v === 'boolean') {
        preserve[k] = v;
      }
    }
  }
  return {
    name: rawCopy.name,
    source: rawCopy.source,
    className: typeof rawCopy.className === 'string' ? rawCopy.className : undefined,
    classSource: typeof rawCopy.classSource === 'string' ? rawCopy.classSource : undefined,
    shortName: typeof rawCopy.shortName === 'string' ? rawCopy.shortName : undefined,
    _preserve: isRecord(rawCopy._preserve) ? preserve : undefined,
    _mod: isRecord(rawCopy._mod) ? rawCopy._mod : undefined,
  };
}

/**
 * Resolves 5e.tools `_copy` inheritance and `_mod` array/text mutations across a list of raw records.
 * Throws a descriptive Error if a circular `_copy` chain or (unless `allowMissingTarget` is true) missing target is detected.
 */
export function resolveCopies(
  records: readonly JsonRecord[],
  options: ResolveCopiesOptions = {},
): JsonRecord[] {
  const byKey = new Map<string, JsonRecord>();
  for (const record of records) {
    if (typeof record.name === 'string' && typeof record.source === 'string') {
      const fullKey = getRecordEntityKey(record);
      byKey.set(fullKey, record);
      const baseKey = getEntityKey(record.name, record.source);
      if (baseKey !== fullKey && (!byKey.has(baseKey) || !('_copy' in record))) {
        byKey.set(baseKey, record);
      }
    }
  }

  const resolvedCache = new Map<string, JsonRecord>();

  function resolveOne(
    record: JsonRecord,
    stack: string[],
    activeSet: Set<string>,
  ): JsonRecord {
    const name = typeof record.name === 'string' ? record.name : '<unnamed>';
    const source = typeof record.source === 'string' ? record.source : '<unknown>';
    const key = getRecordEntityKey(record);

    const cached = resolvedCache.get(key);
    if (cached && record === byKey.get(key)) {
      return deepClone(cached);
    }

    const copyRef = parseCopyReference(record._copy);
    if (!copyRef) {
      const cloned = deepClone(record);
      delete cloned._copy;
      if (record === byKey.get(key)) {
        resolvedCache.set(key, deepClone(cloned));
      }
      return cloned;
    }

    const specificParentKey = getEntityKey(
      copyRef.name,
      copyRef.source,
      copyRef.className,
      copyRef.classSource,
      copyRef.shortName,
    );
    const fallbackParentKey = getEntityKey(copyRef.name, copyRef.source);
    const parentKey = byKey.has(specificParentKey) ? specificParentKey : fallbackParentKey;
    if (activeSet.has(parentKey) || parentKey === key) {
      const cyclePath = [...stack, `${name} (${source})`, `${copyRef.name} (${copyRef.source})`].join(' -> ');
      throw new Error(`Circular _copy reference detected: ${cyclePath}`);
    }

    const parentRecord = byKey.get(parentKey);
    if (!parentRecord) {
      if (options.allowMissingTarget) {
        const cloned = deepClone(record);
        delete cloned._copy;
        if (record === byKey.get(key)) {
          resolvedCache.set(key, deepClone(cloned));
        }
        return cloned;
      }
      throw new Error(
        `Missing _copy target "${copyRef.name}" (${copyRef.source}) referenced by "${name}" (${source})`,
      );
    }

    activeSet.add(key);
    stack.push(`${name} (${source})`);
    const resolvedParent = resolveOne(parentRecord, stack, activeSet);
    stack.pop();
    activeSet.delete(key);

    const merged: JsonRecord = {};
    for (const [k, v] of Object.entries(resolvedParent)) {
      if (FORBIDDEN_KEYS.has(k)) continue;
      if (SKIP_COPY_METADATA_KEYS.has(k) && copyRef._preserve?.[k] !== true) {
        continue;
      }
      merged[k] = deepClone(v);
    }

    for (const [k, v] of Object.entries(record)) {
      if (k === '_copy' || FORBIDDEN_KEYS.has(k)) {
        continue;
      }
      merged[k] = deepClone(v);
    }

    if (copyRef._mod) {
      applyMods(merged, copyRef._mod);
    }

    if (record === byKey.get(key)) {
      resolvedCache.set(key, deepClone(merged));
    }

    return merged;
  }

  return records.map((record) => resolveOne(record, [], new Set<string>()));
}
