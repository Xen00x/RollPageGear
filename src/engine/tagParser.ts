export type TagReferenceKind = 'spell' | 'condition' | 'item' | 'feat' | 'rule';

export interface TagReference {
  kind: TagReferenceKind;
  name: string;
  source?: string;
  displayText: string;
}

export type TagRollAction =
  | { kind: 'damage'; formula: string; displayText: string; label?: string }
  | { kind: 'hit'; bonus: number; displayText: string; label?: string };

export type ParsedSegment =
  | { type: 'text'; text: string }
  | { type: 'bold'; children: ParsedSegment[] }
  | { type: 'italic'; children: ParsedSegment[] }
  | { type: 'reference'; ref: TagReference }
  | { type: 'roll'; roll: TagRollAction }
  | { type: 'dc'; value: string; displayText: string }
  | { type: 'badge'; text: string };

const REFERENCE_TAG_MAP: Record<string, TagReferenceKind> = {
  spell: 'spell',
  condition: 'condition',
  item: 'item',
  feat: 'feat',
  action: 'rule',
  rule: 'rule',
  status: 'rule',
  variantrule: 'rule',
};

const ATTACK_TYPE_MAP: Record<string, string> = {
  mw: 'Melee Weapon',
  rw: 'Ranged Weapon',
  ms: 'Melee Spell',
  rs: 'Ranged Spell',
  aw: 'Area Weapon',
  as: 'Area Spell',
  m: 'Melee',
  r: 'Ranged',
  w: 'Weapon',
  s: 'Spell',
};

function pushSegment(segments: ParsedSegment[], segment: ParsedSegment): void {
  if (segment.type === 'text') {
    if (segment.text.length === 0) return;
    const last = segments[segments.length - 1];
    if (last && last.type === 'text') {
      last.text += segment.text;
      return;
    }
  }
  segments.push(segment);
}

function pushSegments(target: ParsedSegment[], incoming: ParsedSegment[]): void {
  for (const segment of incoming) {
    pushSegment(target, segment);
  }
}

function splitTopLevelPipes(body: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;

  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      if (depth > 0) depth--;
    } else if (ch === '|' && depth === 0) {
      parts.push(body.slice(start, i));
      start = i + 1;
    }
  }

  parts.push(body.slice(start));
  return parts;
}

function findClosingBrace(input: string, bodyStart: number): number {
  let depth = 1;
  for (let i = bodyStart; i < input.length; i++) {
    const ch = input[i];
    if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function formatAttackType(rawCode: string): string {
  const codes = rawCode
    .split(',')
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part.length > 0);

  if (codes.length === 0) {
    return 'Attack';
  }

  if (codes.length === 2) {
    const [first, second] = codes;
    if ((first === 'mw' && second === 'rw') || (first === 'rw' && second === 'mw')) {
      return 'Melee or Ranged Weapon Attack';
    }
    if ((first === 'ms' && second === 'rs') || (first === 'rs' && second === 'ms')) {
      return 'Melee or Ranged Spell Attack';
    }
    if ((first === 'mw' && second === 'ms') || (first === 'ms' && second === 'mw')) {
      return 'Melee Weapon or Spell Attack';
    }
    if ((first === 'rw' && second === 'rs') || (first === 'rs' && second === 'rw')) {
      return 'Ranged Weapon or Spell Attack';
    }
  }

  const mapped = codes.map((code) => ATTACK_TYPE_MAP[code] ?? code.toUpperCase());
  return `${mapped.join(' or ')} Attack`;
}

const MAX_TAG_DEPTH = 12;

function resolveTag(tagName: string, rawBody: string, depth: number): ParsedSegment[] {
  const tag = tagName.toLowerCase();

  const refKind = REFERENCE_TAG_MAP[tag];
  if (refKind) {
    const parts = splitTopLevelPipes(rawBody);
    const name = (parts[0] ?? '').trim();
    const source = (parts[1] ?? '').trim();
    const display = (parts[2] ?? '').trim();

    if (!name) {
      return parseInlineTagsInternal(rawBody, depth + 1);
    }

    const ref: TagReference = {
      kind: refKind,
      name,
      displayText: display || name,
      ...(source.length > 0 ? { source } : {}),
    };
    return [{ type: 'reference', ref }];
  }

  if (tag === 'damage' || tag === 'dice') {
    const parts = splitTopLevelPipes(rawBody);
    const rawExpr = (parts[0] ?? '').trim();
    const display = (parts[1] ?? '').trim();
    const formula = (rawExpr.split(';')[0] ?? rawExpr).trim();

    if (!formula) {
      return display ? [{ type: 'text', text: display }] : [];
    }

    return [
      {
        type: 'roll',
        roll: {
          kind: 'damage',
          formula,
          displayText: display || formula,
        },
      },
    ];
  }

  if (tag === 'scaledamage' || tag === 'scaledice') {
    const parts = splitTopLevelPipes(rawBody);
    const base = (parts[0] ?? '').trim();
    const step = (parts[2] ?? '').trim();
    const display = (parts[3] ?? '').trim();
    const formula = step || base;

    if (!formula) {
      return display ? [{ type: 'text', text: display }] : [];
    }

    return [
      {
        type: 'roll',
        roll: {
          kind: 'damage',
          formula,
          displayText: display || formula,
        },
      },
    ];
  }

  if (tag === 'hit' || tag === 'd20') {
    const parts = splitTopLevelPipes(rawBody);
    const rawValue = (parts[0] ?? '').trim();
    const display = (parts[1] ?? '').trim();

    if (/^[+-]?\d+$/.test(rawValue)) {
      const bonus = Number.parseInt(rawValue, 10);
      const formatted = bonus >= 0 ? `+${bonus}` : `${bonus}`;
      return [
        {
          type: 'roll',
          roll: {
            kind: 'hit',
            bonus,
            displayText: display || formatted,
          },
        },
      ];
    }

    const fallback = display || rawValue;
    return fallback ? [{ type: 'text', text: fallback }] : [];
  }

  if (tag === 'dc') {
    const parts = splitTopLevelPipes(rawBody);
    const value = (parts[0] ?? '').trim();
    const display = (parts[1] ?? '').trim();

    if (!value) {
      return display ? [{ type: 'text', text: display }] : [];
    }

    return [
      {
        type: 'dc',
        value,
        displayText: display || `DC ${value}`,
      },
    ];
  }

  if (tag === 'b' || tag === 'bold') {
    return [{ type: 'bold', children: parseInlineTagsInternal(rawBody, depth + 1) }];
  }

  if (tag === 'i' || tag === 'italic') {
    return [{ type: 'italic', children: parseInlineTagsInternal(rawBody, depth + 1) }];
  }

  if (tag === 'atk') {
    const parts = splitTopLevelPipes(rawBody);
    const text = formatAttackType(parts[0] ?? '');
    return [{ type: 'italic', children: [{ type: 'text', text }] }];
  }

  if (tag === 'h') {
    return [{ type: 'italic', children: [{ type: 'text', text: 'Hit: ' }] }];
  }

  if (tag === 'recharge') {
    const parts = splitTopLevelPipes(rawBody);
    const rawMin = (parts[0] ?? '').trim();
    const minRoll = Number.parseInt(rawMin, 10);
    const text =
      !rawMin || rawMin === '6' || Number.isNaN(minRoll) || minRoll >= 6
        ? 'Recharge 6'
        : `Recharge ${minRoll}\u20136`;
    return [{ type: 'badge', text }];
  }

  if (tag === 'chance') {
    const parts = splitTopLevelPipes(rawBody);
    const rawChance = (parts[0] ?? '').trim();
    const display = (parts[1] ?? '').trim();
    const text = display || (rawChance ? `${rawChance}%` : '');
    return text ? [{ type: 'text', text }] : [];
  }

  // 5e.tools {@quickref Name|Source|ChapterIdx|Header|DisplayText}
  if (tag === 'quickref') {
    const parts = splitTopLevelPipes(rawBody);
    const first = (parts[0] ?? '').trim();
    const source = (parts[1] ?? '').trim() || undefined;
    const header = (parts[3] ?? '').trim();
    const display = (parts[4] ?? '').trim() || header || first;
    if (!display) {
      return [];
    }
    return [
      {
        type: 'reference',
        ref: {
          kind: 'rule',
          name: header || first,
          source,
          displayText: display,
        },
      },
    ];
  }

  // Tags whose display text is ALWAYS in parts[0] (later pipe segments hold query filters, book codes, or URLs)
  if (
    tag === 'filter' ||
    tag === 'book' ||
    tag === 'adventure' ||
    tag === 'link' ||
    tag === '5etools'
  ) {
    const parts = splitTopLevelPipes(rawBody);
    const display = (parts[0] ?? '').trim();
    return display ? parseInlineTagsInternal(display, depth + 1) : [];
  }

  if (tag === 'note') {
    const parts = splitTopLevelPipes(rawBody);
    const display = (parts[0] ?? '').trim();
    return display ? parseInlineTagsInternal(display, depth + 1) : [];
  }

  if (tag === 'classfeature' || tag === 'subclassfeature') {
    const parts = splitTopLevelPipes(rawBody);
    const display =
      tag === 'classfeature'
        ? (parts[5] ?? '').trim() || (parts[0] ?? '').trim()
        : (parts[7] ?? '').trim() || (parts[0] ?? '').trim();
    return display ? parseInlineTagsInternal(display, depth + 1) : [];
  }

  if (tag === 'table') {
    const parts = splitTopLevelPipes(rawBody);
    const display = (parts[2] ?? '').trim() || (parts[0] ?? '').trim();
    return display ? parseInlineTagsInternal(display, depth + 1) : [];
  }

  if (tag === 'card') {
    const parts = splitTopLevelPipes(rawBody);
    const display = (parts[3] ?? '').trim() || (parts[0] ?? '').trim();
    return display ? parseInlineTagsInternal(display, depth + 1) : [];
  }

  // Graceful fallback for unknown tags: never pick query filters (`a=b`) or chapter numbers as display text
  const parts = splitTopLevelPipes(rawBody);
  const first = (parts[0] ?? '').trim();
  const isMetaSegment = (seg: string): boolean =>
    seg.length === 0 || seg.includes('=') || /^\d+$/.test(seg);
  const rawFifth = (parts[4] ?? '').trim();
  const rawThird = (parts[2] ?? '').trim();
  const fifth = isMetaSegment(rawFifth) ? '' : rawFifth;
  const third = isMetaSegment(rawThird) ? '' : rawThird;
  const fallback = fifth || third || first;
  if (!fallback) {
    return [];
  }
  return parseInlineTagsInternal(fallback, depth + 1);
}

function parseInlineTagsInternal(input: string, depth: number): ParsedSegment[] {
  if (!input) return [];
  if (depth >= MAX_TAG_DEPTH) {
    return [{ type: 'text', text: input }];
  }

  const lastCloseBraceIdx = input.lastIndexOf('}');
  if (lastCloseBraceIdx === -1) {
    return [{ type: 'text', text: input }];
  }

  const segments: ParsedSegment[] = [];
  let cursor = 0;

  while (cursor < input.length) {
    const openIdx = input.indexOf('{@', cursor);
    if (openIdx === -1 || openIdx > lastCloseBraceIdx) {
      pushSegment(segments, { type: 'text', text: input.slice(cursor) });
      break;
    }

    if (openIdx > cursor) {
      pushSegment(segments, { type: 'text', text: input.slice(cursor, openIdx) });
    }

    const afterPrefix = openIdx + 2;
    let nameEnd = afterPrefix;
    while (nameEnd < input.length && /[a-zA-Z0-9_]/.test(input[nameEnd] ?? '')) {
      nameEnd++;
    }

    if (nameEnd === afterPrefix) {
      pushSegment(segments, { type: 'text', text: '{@' });
      cursor = afterPrefix;
      continue;
    }

    const tagName = input.slice(afterPrefix, nameEnd);
    const sepChar = input[nameEnd];

    if (sepChar === '}') {
      pushSegments(segments, resolveTag(tagName, '', depth));
      cursor = nameEnd + 1;
      continue;
    }

    if (sepChar !== undefined && /\s/.test(sepChar)) {
      let bodyStart = nameEnd + 1;
      while (bodyStart < input.length && /\s/.test(input[bodyStart] ?? '')) {
        bodyStart++;
      }

      const closeIdx =
        bodyStart <= lastCloseBraceIdx ? findClosingBrace(input, bodyStart) : -1;
      if (closeIdx === -1) {
        pushSegment(segments, { type: 'text', text: '{@' });
        cursor = afterPrefix;
        continue;
      }

      const rawBody = input.slice(bodyStart, closeIdx);
      pushSegments(segments, resolveTag(tagName, rawBody, depth));
      cursor = closeIdx + 1;
      continue;
    }

    pushSegment(segments, { type: 'text', text: '{@' });
    cursor = afterPrefix;
  }

  return segments;
}

/**
 * Parses 5e.tools inline tag strings (supporting nested braces and pipe arguments)
 * into a typed array of inline segments.
 */
export function parseInlineTags(input: string): ParsedSegment[] {
  return parseInlineTagsInternal(input, 0);
}
