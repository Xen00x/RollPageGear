import * as React from 'react';
import { Dices } from 'lucide-react';
import { compendiumDb } from '@/db/compendiumDb';
import {
  parseInlineTags,
  type ParsedSegment,
  type TagReference,
  type TagRollAction,
} from '@/engine/tagParser';
import { useRollStore } from '@/features/dice/rollStore';
import { cn } from '@/lib/utils';
import type {
  CompendiumEntityType,
  Edition,
  EntryAbilityNode,
  EntryListItemObject,
  EntryListNode,
  EntryNode,
  EntrySectionNode,
  EntryTableNode,
  EntryTableRowObject,
} from '@/types/entries';

export interface EntryRendererProps {
  entries: EntryNode[];
  onOpenReference?: (ref: TagReference) => void;
  onRollDice?: (roll: TagRollAction) => void;
  rollContextLabel?: string;
  className?: string;
}

function isSectionNode(node: EntryNode): node is EntrySectionNode {
  return (
    typeof node === 'object' &&
    node !== null &&
    (node.type === 'entries' ||
      node.type === 'section' ||
      node.type === 'inset' ||
      node.type === 'insetReadaloud' ||
      node.type === 'quote') &&
    'entries' in node &&
    Array.isArray(node.entries)
  );
}

function isListNode(node: EntryNode): node is EntryListNode {
  return (
    typeof node === 'object' &&
    node !== null &&
    node.type === 'list' &&
    'items' in node &&
    Array.isArray(node.items)
  );
}

function isTableNode(node: EntryNode): node is EntryTableNode {
  return (
    typeof node === 'object' &&
    node !== null &&
    node.type === 'table' &&
    'rows' in node &&
    Array.isArray(node.rows)
  );
}

function isAbilityNode(node: EntryNode): node is EntryAbilityNode {
  return (
    typeof node === 'object' &&
    node !== null &&
    (node.type === 'abilityDc' || node.type === 'abilityAttackMod') &&
    'attributes' in node &&
    Array.isArray(node.attributes)
  );
}

function isListItemObject(
  item: EntryNode | EntryListItemObject,
): item is EntryListItemObject {
  return (
    typeof item === 'object' &&
    item !== null &&
    item.type === 'item' &&
    'name' in item
  );
}

function isTableRowObject(
  row: EntryNode[] | EntryTableRowObject,
): row is EntryTableRowObject {
  return (
    !Array.isArray(row) &&
    typeof row === 'object' &&
    row !== null &&
    row.type === 'row' &&
    Array.isArray(row.row)
  );
}

function getReferenceClassName(kind: TagReference['kind']): string {
  if (kind === 'spell' || kind === 'feat') {
    return 'border border-amber-500/30 bg-amber-500/10 text-amber-300 decoration-amber-400/70 hover:bg-amber-500/20';
  }
  return 'border border-sky-500/30 bg-sky-500/10 text-sky-300 decoration-sky-400/70 hover:bg-sky-500/20';
}

interface InlineSegmentsProps {
  segments: ParsedSegment[];
  onOpenReference?: (ref: TagReference) => void;
  onRoll: (roll: TagRollAction) => void;
}

function InlineSegments({
  segments,
  onOpenReference,
  onRoll,
}: InlineSegmentsProps): React.ReactNode {
  return segments.map((segment, index) => {
    switch (segment.type) {
      case 'text':
        return <React.Fragment key={`t-${index}`}>{segment.text}</React.Fragment>;

      case 'bold':
        return (
          <strong key={`b-${index}`} className="font-semibold text-slate-100">
            <InlineSegments
              segments={segment.children}
              onOpenReference={onOpenReference}
              onRoll={onRoll}
            />
          </strong>
        );

      case 'italic':
        return (
          <em key={`i-${index}`} className="italic text-slate-200">
            <InlineSegments
              segments={segment.children}
              onOpenReference={onOpenReference}
              onRoll={onRoll}
            />
          </em>
        );

      case 'reference':
        return (
          <button
            key={`ref-${index}`}
            type="button"
            onClick={() => onOpenReference?.(segment.ref)}
            className={cn(
              'mx-0.5 inline-flex items-baseline rounded px-1.5 py-0.5 text-left font-medium underline decoration-dotted underline-offset-2 transition-colors touch-manipulation active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              getReferenceClassName(segment.ref.kind),
            )}
          >
            {segment.ref.displayText}
          </button>
        );

      case 'roll':
        return (
          <button
            key={`roll-${index}`}
            type="button"
            onClick={() => onRoll(segment.roll)}
            className="mx-0.5 inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/15 px-1.5 py-0.5 text-[13px] font-semibold text-emerald-300 transition-colors touch-manipulation hover:bg-emerald-500/25 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Dices aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-amber-300" />
            <span>{segment.roll.displayText}</span>
          </button>
        );

      case 'dc':
        return (
          <span
            key={`dc-${index}`}
            className="mx-0.5 inline-flex items-center rounded border border-amber-500/30 bg-slate-800/90 px-1.5 py-0.5 text-[12px] font-semibold text-amber-300"
          >
            {segment.displayText}
          </span>
        );

      case 'badge':
        return (
          <span
            key={`badge-${index}`}
            className="mx-0.5 inline-flex items-center rounded border border-amber-500/35 bg-amber-500/15 px-1.5 py-0.5 text-[12px] font-semibold text-amber-200"
          >
            {segment.text}
          </span>
        );
    }
  });
}

function getCalloutClassName(type: EntrySectionNode['type']): string {
  switch (type) {
    case 'insetReadaloud':
      return 'rounded-r-xl border-l-4 border-amber-400/75 bg-amber-500/10 px-3.5 py-2.5 italic text-slate-100';
    case 'quote':
      return 'rounded-r-xl border-l-4 border-slate-500/75 bg-slate-900/70 px-3.5 py-2.5 italic text-slate-200';
    case 'inset':
    default:
      return 'rounded-r-xl border-l-4 border-sky-400/75 bg-slate-900/80 px-3.5 py-2.5 text-slate-200';
  }
}

/**
 * Recursive renderer for 5e.tools EntryNode trees with clickable inline tags.
 */
export function EntryRenderer({
  entries,
  onOpenReference,
  onRollDice,
  rollContextLabel,
  className,
}: EntryRendererProps): React.JSX.Element {
  const handleRoll = React.useCallback(
    (roll: TagRollAction) => {
      const resolvedRoll: TagRollAction =
        roll.label || !rollContextLabel ? roll : { ...roll, label: rollContextLabel };

      if (onRollDice) {
        onRollDice(resolvedRoll);
        return;
      }

      const label =
        resolvedRoll.label ?? (resolvedRoll.kind === 'hit' ? 'Attack' : 'Damage');

      if (resolvedRoll.kind === 'damage') {
        useRollStore.getState().rollFormulaAction({
          label,
          formula: resolvedRoll.formula,
        });
      } else {
        useRollStore.getState().rollCheckAction({
          label,
          bonus: resolvedRoll.bonus,
        });
      }
    },
    [onRollDice, rollContextLabel],
  );

  const renderInline = React.useCallback(
    (rawText: string): React.ReactNode => {
      const segments = parseInlineTags(rawText);
      return (
        <InlineSegments
          segments={segments}
          onOpenReference={onOpenReference}
          onRoll={handleRoll}
        />
      );
    },
    [onOpenReference, handleRoll],
  );

  const MAX_ENTRY_DEPTH = 24;

  const renderNode = (
    node: EntryNode,
    key: string,
    depth: number,
  ): React.ReactNode => {
    if (depth >= MAX_ENTRY_DEPTH) {
      return null;
    }

    if (typeof node === 'string') {
      if (node.trim().length === 0) return null;
      return <p key={key}>{renderInline(node)}</p>;
    }

    if (typeof node === 'number' || typeof node === 'boolean') {
      return <span key={key}>{String(node)}</span>;
    }

    if (typeof node !== 'object' || node === null) {
      return null;
    }

    if (isSectionNode(node)) {
      const isCallout =
        node.type === 'inset' ||
        node.type === 'insetReadaloud' ||
        node.type === 'quote';

      if (isCallout) {
        return (
          <div key={key} className={cn('space-y-2', getCalloutClassName(node.type))}>
            {node.name ? (
              <h4 className="text-sm font-semibold not-italic text-amber-300">
                {renderInline(node.name)}
              </h4>
            ) : null}
            {node.entries.map((child, idx) =>
              renderNode(child, `${key}-c-${idx}`, depth + 1),
            )}
          </div>
        );
      }

      return (
        <div key={key} className="space-y-2">
          {node.name ? (
            <h4
              className={cn(
                'font-semibold',
                depth === 0
                  ? 'pt-1 text-sm text-amber-300'
                  : 'pt-0.5 text-sm text-slate-100',
              )}
            >
              {renderInline(node.name)}
            </h4>
          ) : null}
          {node.entries.map((child, idx) =>
            renderNode(child, `${key}-e-${idx}`, depth + 1),
          )}
        </div>
      );
    }

    if (isListNode(node)) {
      return (
        <ul
          key={key}
          className="list-disc space-y-1.5 pl-5 marker:text-amber-400"
        >
          {node.items.map((item, idx) => {
            const itemKey = `${key}-li-${idx}`;
            if (isListItemObject(item)) {
              const trimmedName = item.name.trim();
              const hasTerminalPunctuation = /[.!:?]$/.test(trimmedName);
              return (
                <li key={itemKey} className="space-y-1">
                  <div>
                    <strong className="font-semibold text-slate-100">
                      {renderInline(item.name)}
                    </strong>
                    {typeof item.entry === 'string' ? (
                      <>
                        {hasTerminalPunctuation ? ' ' : ': '}
                        {renderInline(item.entry)}
                      </>
                    ) : null}
                  </div>
                  {item.entry !== undefined && typeof item.entry !== 'string'
                    ? renderNode(item.entry, `${itemKey}-entry`, depth + 1)
                    : null}
                  {item.entries && item.entries.length > 0 ? (
                    <div className="space-y-1.5">
                      {item.entries.map((child, cIdx) =>
                        renderNode(child, `${itemKey}-es-${cIdx}`, depth + 1),
                      )}
                    </div>
                  ) : null}
                </li>
              );
            }

            if (typeof item === 'string') {
              return <li key={itemKey}>{renderInline(item)}</li>;
            }

            return (
              <li key={itemKey}>
                {renderNode(item, `${itemKey}-node`, depth + 1)}
              </li>
            );
          })}
        </ul>
      );
    }

    if (isTableNode(node)) {
      return (
        <div
          key={key}
          className="overflow-x-auto rounded-[3px] border border-border/70 bg-slate-950/60"
        >
          <table className="w-full border-collapse text-left text-xs sm:text-sm">
            {node.caption ? (
              <caption className="border-b border-border/60 px-3 py-2 text-left text-xs font-semibold uppercase tracking-wider text-amber-300">
                {renderInline(node.caption)}
              </caption>
            ) : null}
            {node.colLabels && node.colLabels.length > 0 ? (
              <thead>
                <tr className="border-b border-border/70 bg-slate-900/80">
                  {node.colLabels.map((label, colIdx) => (
                    <th
                      key={`${key}-th-${colIdx}`}
                      scope="col"
                      className="whitespace-nowrap px-3 py-2 font-semibold text-slate-200"
                    >
                      {renderInline(label)}
                    </th>
                  ))}
                </tr>
              </thead>
            ) : null}
            <tbody>
              {node.rows.map((row, rowIdx) => {
                const cells = isTableRowObject(row) ? row.row : row;
                return (
                  <tr
                    key={`${key}-tr-${rowIdx}`}
                    className="border-b border-border/40 last:border-b-0"
                  >
                    {cells.map((cell, cellIdx) => (
                      <td
                        key={`${key}-td-${rowIdx}-${cellIdx}`}
                        className="px-3 py-2 align-top text-slate-300"
                      >
                        {typeof cell === 'string'
                          ? renderInline(cell)
                          : renderNode(
                              cell,
                              `${key}-cell-${rowIdx}-${cellIdx}`,
                              depth + 1,
                            )}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      );
    }

    if (isAbilityNode(node)) {
      const attrs = node.attributes.map((a) => a.toUpperCase()).join(' / ') || '—';
      const formulaText =
        node.type === 'abilityDc' ? `8 + PB + ${attrs}` : `PB + ${attrs}`;
      const labelText =
        node.type === 'abilityDc' ? 'Save DC' : 'Attack Bonus';

      return (
        <div
          key={key}
          className="rounded-[2px] border border-border/70 bg-slate-950/70 px-3 py-2 text-xs sm:text-sm"
        >
          <span className="font-semibold text-amber-300">
            {renderInline(node.name)}
          </span>{' '}
          <span className="text-slate-300">{labelText}:</span>{' '}
          <code className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-emerald-300">
            {formulaText}
          </code>
        </div>
      );
    }

    if (node.type === 'cell') {
      const cellNode = node as {
        entry?: EntryNode;
        entries?: EntryNode[];
        roll?: { exact?: number; min?: number; max?: number; pad?: boolean };
      };
      if (cellNode.entry !== undefined) {
        return <span key={key}>{renderNode(cellNode.entry, `${key}-ce`, depth + 1)}</span>;
      }
      if (Array.isArray(cellNode.entries) && cellNode.entries.length > 0) {
        return (
          <div key={key} className="space-y-1">
            {cellNode.entries.map((child, idx) =>
              renderNode(child, `${key}-ces-${idx}`, depth + 1),
            )}
          </div>
        );
      }
      if (cellNode.roll && typeof cellNode.roll === 'object') {
        const fmt = (n: number): string => {
          if (cellNode.roll?.pad) {
            if (n === 100) return '00';
            return String(n).padStart(2, '0');
          }
          return String(n);
        };
        if (typeof cellNode.roll.exact === 'number') {
          return <span key={key}>{fmt(cellNode.roll.exact)}</span>;
        }
        if (
          typeof cellNode.roll.min === 'number' &&
          typeof cellNode.roll.max === 'number'
        ) {
          return (
            <span key={key}>
              {fmt(cellNode.roll.min)}–{fmt(cellNode.roll.max)}
            </span>
          );
        }
      }
      return null;
    }

    if (
      node.type === 'refOptionalfeature' ||
      node.type === 'refSubclassFeature' ||
      node.type === 'refClassFeature' ||
      node.type === 'refFeat'
    ) {
      const rawRef =
        (typeof node.optionalfeature === 'string' && node.optionalfeature) ||
        (typeof node.subclassFeature === 'string' && node.subclassFeature) ||
        (typeof node.classFeature === 'string' && node.classFeature) ||
        (typeof node.feat === 'string' && node.feat) ||
        '';
      const label = rawRef.split('|')[0]?.trim();
      if (!label) return null;
      return (
        <div key={key} className="text-sm font-medium text-amber-300">
          {label}
        </div>
      );
    }

    return (
      <div key={key} className="space-y-1.5">
        {node.name ? (
          <h4 className="pt-0.5 text-sm font-semibold text-amber-300">
            {renderInline(node.name)}
          </h4>
        ) : null}
        {node.entry !== undefined
          ? renderNode(node.entry, `${key}-entry`, depth + 1)
          : null}
        {Array.isArray(node.entries)
          ? node.entries.map((child, idx) =>
              renderNode(child, `${key}-ge-${idx}`, depth + 1),
            )
          : null}
      </div>
    );
  };

  if (entries.length === 0) {
    return (
      <p className="text-sm italic text-[var(--fantasy-muted)]">
        No detailed description available.
      </p>
    );
  }

  return (
    <div className={cn('space-y-2.5 text-sm leading-relaxed text-slate-200', className)}>
      {entries.map((entry, idx) => renderNode(entry, `node-${idx}`, 0))}
    </div>
  );
}

interface CandidateMatch {
  id: string;
  source: string;
  edition: Edition;
  category?: string;
}

function selectBestCandidate(
  candidates: CandidateMatch[],
  ref: TagReference,
  preferredEdition?: Edition,
): CandidateMatch | null {
  if (candidates.length === 0) return null;

  const targetSource = ref.source?.trim().toUpperCase();
  const targetEditionFromSource: Edition | undefined =
    targetSource === 'XPHB' || targetSource === 'XDMG' || targetSource === 'XMM'
      ? '2024'
      : targetSource === 'PHB' || targetSource === 'DMG' || targetSource === 'MM'
        ? '2014'
        : undefined;
  let best: CandidateMatch | null = null;
  let bestScore = -1;

  for (const candidate of candidates) {
    let score = 0;
    if (targetSource && candidate.source.toUpperCase() === targetSource) {
      score += 100;
    } else if (
      targetEditionFromSource &&
      candidate.edition === targetEditionFromSource &&
      /^SRD\s+5\./i.test(candidate.source)
    ) {
      score += 80;
    }
    if (preferredEdition && candidate.edition === preferredEdition) {
      score += 20;
    }
    if (ref.kind === 'condition' && candidate.category === 'condition') {
      score += 5;
    }
    if (candidate.edition === '2024') {
      score += 2;
    }

    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }

  return best;
}

/**
 * Resolves a parsed 5e.tools tag reference against the local `dnd_compendium` IndexedDB.
 */
export async function resolveCompendiumReference(
  ref: TagReference,
  preferredEdition?: Edition,
): Promise<{ entityType: CompendiumEntityType; entityId: string } | null> {
  const lookupName = ref.name.trim();
  if (!lookupName) return null;

  switch (ref.kind) {
    case 'spell': {
      const candidates = await compendiumDb.spells
        .where('name')
        .equalsIgnoreCase(lookupName)
        .toArray();
      const match = selectBestCandidate(candidates, ref, preferredEdition);
      return match ? { entityType: 'spell', entityId: match.id } : null;
    }
    case 'item': {
      const candidates = await compendiumDb.items
        .where('name')
        .equalsIgnoreCase(lookupName)
        .toArray();
      const match = selectBestCandidate(candidates, ref, preferredEdition);
      return match ? { entityType: 'item', entityId: match.id } : null;
    }
    case 'feat': {
      const candidates = await compendiumDb.feats
        .where('name')
        .equalsIgnoreCase(lookupName)
        .toArray();
      const match = selectBestCandidate(candidates, ref, preferredEdition);
      return match ? { entityType: 'feat', entityId: match.id } : null;
    }
    case 'condition':
    case 'rule': {
      const candidates = await compendiumDb.rules
        .where('name')
        .equalsIgnoreCase(lookupName)
        .toArray();
      const match = selectBestCandidate(candidates, ref, preferredEdition);
      return match ? { entityType: 'rule', entityId: match.id } : null;
    }
  }
}
