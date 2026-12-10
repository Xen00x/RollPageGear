import { describe, expect, it } from 'vitest';
import { parseInlineTags } from '@/engine/tagParser';

describe('parseInlineTags', () => {
  it('returns empty array for empty string and plain text segment when no tags exist', () => {
    expect(parseInlineTags('')).toEqual([]);
    expect(parseInlineTags('Simple description text.')).toEqual([
      { type: 'text', text: 'Simple description text.' },
    ]);
  });

  it('parses reference tags (@spell, @condition, @item, @feat, @action, @rule, @status, @variantrule)', () => {
    expect(parseInlineTags('Cast {@spell Fireball|PHB|fireball} now.')).toEqual([
      { type: 'text', text: 'Cast ' },
      {
        type: 'reference',
        ref: {
          kind: 'spell',
          name: 'Fireball',
          source: 'PHB',
          displayText: 'fireball',
        },
      },
      { type: 'text', text: ' now.' },
    ]);

    expect(parseInlineTags('{@condition Prone|XPHB}')).toEqual([
      {
        type: 'reference',
        ref: {
          kind: 'condition',
          name: 'Prone',
          source: 'XPHB',
          displayText: 'Prone',
        },
      },
    ]);

    expect(parseInlineTags('{@item Longsword||longsword}')).toEqual([
      {
        type: 'reference',
        ref: {
          kind: 'item',
          name: 'Longsword',
          displayText: 'longsword',
        },
      },
    ]);

    expect(parseInlineTags('{@feat Alert|XPHB}')).toEqual([
      {
        type: 'reference',
        ref: {
          kind: 'feat',
          name: 'Alert',
          source: 'XPHB',
          displayText: 'Alert',
        },
      },
    ]);

    expect(
      parseInlineTags(
        '{@action Dash|XPHB}, {@rule Cover|PHB}, {@status Concentration|XPHB}, {@variantrule Flanking|DMG|flanking}',
      ),
    ).toEqual([
      {
        type: 'reference',
        ref: { kind: 'rule', name: 'Dash', source: 'XPHB', displayText: 'Dash' },
      },
      { type: 'text', text: ', ' },
      {
        type: 'reference',
        ref: { kind: 'rule', name: 'Cover', source: 'PHB', displayText: 'Cover' },
      },
      { type: 'text', text: ', ' },
      {
        type: 'reference',
        ref: {
          kind: 'rule',
          name: 'Concentration',
          source: 'XPHB',
          displayText: 'Concentration',
        },
      },
      { type: 'text', text: ', ' },
      {
        type: 'reference',
        ref: {
          kind: 'rule',
          name: 'Flanking',
          source: 'DMG',
          displayText: 'flanking',
        },
      },
    ]);
  });

  it('parses @damage, @dice, and @scaledamage roll tags with optional display overrides', () => {
    expect(parseInlineTags('Deals {@damage 8d6} fire damage.')).toEqual([
      { type: 'text', text: 'Deals ' },
      {
        type: 'roll',
        roll: { kind: 'damage', formula: '8d6', displayText: '8d6' },
      },
      { type: 'text', text: ' fire damage.' },
    ]);

    expect(parseInlineTags('Roll {@dice 1d20 + 5|d20+5} to check.')).toEqual([
      { type: 'text', text: 'Roll ' },
      {
        type: 'roll',
        roll: { kind: 'damage', formula: '1d20 + 5', displayText: 'd20+5' },
      },
      { type: 'text', text: ' to check.' },
    ]);

    expect(
      parseInlineTags('Increases by {@scaledamage 8d6|3-9|1d6} per slot.'),
    ).toEqual([
      { type: 'text', text: 'Increases by ' },
      {
        type: 'roll',
        roll: { kind: 'damage', formula: '1d6', displayText: '1d6' },
      },
      { type: 'text', text: ' per slot.' },
    ]);

    expect(
      parseInlineTags('{@scaledamage 2d8|1-9|1d8|an extra 1d8}'),
    ).toEqual([
      {
        type: 'roll',
        roll: {
          kind: 'damage',
          formula: '1d8',
          displayText: 'an extra 1d8',
        },
      },
    ]);
  });

  it('parses @hit positive, unsigned, zero, and negative modifiers', () => {
    expect(parseInlineTags('{@hit +5}, {@hit 5}, {@hit -1}, {@hit 0}')).toEqual([
      { type: 'roll', roll: { kind: 'hit', bonus: 5, displayText: '+5' } },
      { type: 'text', text: ', ' },
      { type: 'roll', roll: { kind: 'hit', bonus: 5, displayText: '+5' } },
      { type: 'text', text: ', ' },
      { type: 'roll', roll: { kind: 'hit', bonus: -1, displayText: '-1' } },
      { type: 'text', text: ', ' },
      { type: 'roll', roll: { kind: 'hit', bonus: 0, displayText: '+0' } },
    ]);
  });

  it('parses @dc, @b/@bold, @i/@italic, @atk, @h, @recharge, and @chance', () => {
    expect(parseInlineTags('Make a {@dc 15} save.')).toEqual([
      { type: 'text', text: 'Make a ' },
      { type: 'dc', value: '15', displayText: 'DC 15' },
      { type: 'text', text: ' save.' },
    ]);

    expect(parseInlineTags('{@b bold} and {@bold strong} and {@i em} and {@italic sl}')).toEqual([
      { type: 'bold', children: [{ type: 'text', text: 'bold' }] },
      { type: 'text', text: ' and ' },
      { type: 'bold', children: [{ type: 'text', text: 'strong' }] },
      { type: 'text', text: ' and ' },
      { type: 'italic', children: [{ type: 'text', text: 'em' }] },
      { type: 'text', text: ' and ' },
      { type: 'italic', children: [{ type: 'text', text: 'sl' }] },
    ]);

    expect(parseInlineTags('{@atk mw} / {@atk rw} / {@atk ms} / {@atk rs} / {@atk mw,rw}')).toEqual([
      { type: 'italic', children: [{ type: 'text', text: 'Melee Weapon Attack' }] },
      { type: 'text', text: ' / ' },
      { type: 'italic', children: [{ type: 'text', text: 'Ranged Weapon Attack' }] },
      { type: 'text', text: ' / ' },
      { type: 'italic', children: [{ type: 'text', text: 'Melee Spell Attack' }] },
      { type: 'text', text: ' / ' },
      { type: 'italic', children: [{ type: 'text', text: 'Ranged Spell Attack' }] },
      { type: 'text', text: ' / ' },
      { type: 'italic', children: [{ type: 'text', text: 'Melee or Ranged Weapon Attack' }] },
    ]);

    expect(parseInlineTags('{@h}{@damage 1d8 + 3} slashing')).toEqual([
      { type: 'italic', children: [{ type: 'text', text: 'Hit: ' }] },
      {
        type: 'roll',
        roll: { kind: 'damage', formula: '1d8 + 3', displayText: '1d8 + 3' },
      },
      { type: 'text', text: ' slashing' },
    ]);

    expect(parseInlineTags('{@recharge 5} | {@recharge 6} | {@recharge}')).toEqual([
      { type: 'badge', text: 'Recharge 5\u20136' },
      { type: 'text', text: ' | ' },
      { type: 'badge', text: 'Recharge 6' },
      { type: 'text', text: ' | ' },
      { type: 'badge', text: 'Recharge 6' },
    ]);

    expect(parseInlineTags('{@chance 50} chance')).toEqual([
      { type: 'text', text: '50% chance' },
    ]);
  });

  it('handles nested tags cleanly inside @b and @i', () => {
    expect(parseInlineTags('{@b {@damage 2d6}}')).toEqual([
      {
        type: 'bold',
        children: [
          {
            type: 'roll',
            roll: { kind: 'damage', formula: '2d6', displayText: '2d6' },
          },
        ],
      },
    ]);

    expect(parseInlineTags('{@b {@damage 8d6} fire damage}')).toEqual([
      {
        type: 'bold',
        children: [
          {
            type: 'roll',
            roll: { kind: 'damage', formula: '8d6', displayText: '8d6' },
          },
          { type: 'text', text: ' fire damage' },
        ],
      },
    ]);

    expect(parseInlineTags('{@i {@spell Fireball|PHB|fireball}}')).toEqual([
      {
        type: 'italic',
        children: [
          {
            type: 'reference',
            ref: {
              kind: 'spell',
              name: 'Fireball',
              source: 'PHB',
              displayText: 'fireball',
            },
          },
        ],
      },
    ]);
  });

  it('gracefully falls back on unknown tags and malformed braces without leaking raw syntax', () => {
    expect(parseInlineTags('See {@foo bar|src|disp} or {@baz qux|src}.')).toEqual([
      { type: 'text', text: 'See disp or qux.' },
    ]);

    // Unclosed brace does not throw or loop infinitely
    const malformed = parseInlineTags('Broken {@b unclosed and {@damage 1d4}');
    expect(malformed).toEqual([
      { type: 'text', text: 'Broken {@b unclosed and ' },
      {
        type: 'roll',
        roll: { kind: 'damage', formula: '1d4', displayText: '1d4' },
      },
    ]);
  });

  it('renders @filter, @book, @classFeature, and @d20 cleanly without leaking query parameters', () => {
    expect(
      parseInlineTags(
        'Choose from the {@filter Cleric|spells|level=0;1|class=Cleric} list (see {@book chapter 7|XPHB|7}) with {@d20 8}.',
      ),
    ).toEqual([
      { type: 'text', text: 'Choose from the Cleric list (see chapter 7) with ' },
      { type: 'roll', roll: { kind: 'hit', bonus: 8, displayText: '+8' } },
      { type: 'text', text: '.' },
    ]);
  });
});
