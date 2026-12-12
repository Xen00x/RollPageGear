import { describe, expect, it, vi } from 'vitest';
import {
  parseAndRollFormula,
  rollD20Check,
  rollFormula,
  secureRandomDie,
  type DieRng,
} from '@/features/dice/diceEngine';

function createSequenceRng(values: number[]): DieRng {
  let index = 0;
  return () => {
    const next = values[index];
    if (next === undefined) {
      throw new Error(`Sequence RNG exhausted at index ${index}`);
    }
    index += 1;
    return next;
  };
}

describe('secureRandomDie', () => {
  it('returns integers within [1, sides] for standard polyhedral dice', () => {
    const sidesList = [4, 6, 8, 10, 12, 20, 100];
    for (const sides of sidesList) {
      for (let i = 0; i < 200; i += 1) {
        const result = secureRandomDie(sides);
        expect(Number.isInteger(result)).toBe(true);
        expect(result).toBeGreaterThanOrEqual(1);
        expect(result).toBeLessThanOrEqual(sides);
      }
    }
  });

  it('returns 1 for d1', () => {
    expect(secureRandomDie(1)).toBe(1);
  });

  it('rejects invalid die sides', () => {
    expect(() => secureRandomDie(0)).toThrow();
    expect(() => secureRandomDie(-6)).toThrow();
    expect(() => secureRandomDie(4.5)).toThrow();
    expect(() => secureRandomDie(Number.NaN)).toThrow();
  });

  it('uses rejection sampling to skip values >= limit without modulo bias', () => {
    // For sides = 6: limit = Math.floor(0x1_0000_0000 / 6) * 6 = 4294967292 (0xFFFFFFFC)
    const sampleValues = [0xffff_ffff, 0xffff_fffc, 5];
    let callCount = 0;

    const spy = vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation((array) => {
      if (array instanceof Uint32Array) {
        array[0] = sampleValues[callCount] ?? 0;
        callCount += 1;
      }
      return array;
    });

    try {
      const rolled = secureRandomDie(6);
      expect(callCount).toBe(3);
      expect(rolled).toBe(6); // (5 % 6) + 1 = 6
    } finally {
      spy.mockRestore();
    }
  });
});

describe('rollD20Check', () => {
  it('rolls normal 1d20 check with positive, zero, and negative bonuses', () => {
    const pos = rollD20Check({
      label: 'Longsword Attack',
      bonus: 5,
      advantageMode: 'normal',
      rng: createSequenceRng([14]),
    });
    expect(pos.formula).toBe('1d20+5');
    expect(pos.rolls).toEqual([14]);
    expect(pos.modifier).toBe(5);
    expect(pos.total).toBe(19);
    expect(pos.isCrit).toBe(false);
    expect(pos.isFumble).toBe(false);
    expect(pos.advantageMode).toBe('normal');

    const zero = rollD20Check({
      label: 'Strength Check',
      bonus: 0,
      rng: createSequenceRng([11]),
    });
    expect(zero.formula).toBe('1d20');
    expect(zero.total).toBe(11);

    const neg = rollD20Check({
      label: 'Stealth',
      bonus: -2,
      rng: createSequenceRng([9]),
    });
    expect(neg.formula).toBe('1d20-2');
    expect(neg.total).toBe(7);
  });

  it('rolls advantage (2d20kh1) and keeps the higher die', () => {
    const result = rollD20Check({
      label: 'Perception',
      bonus: 5,
      advantageMode: 'advantage',
      rng: createSequenceRng([4, 18]),
    });

    expect(result.formula).toBe('2d20kh1+5');
    expect(result.rolls).toEqual([4, 18]);
    expect(result.terms[0]?.keptRolls).toEqual([18]);
    expect(result.terms[0]?.droppedRolls).toEqual([4]);
    expect(result.total).toBe(23);
    expect(result.advantageMode).toBe('advantage');
    expect(result.isCrit).toBe(false);
    expect(result.isFumble).toBe(false);
  });

  it('rolls disadvantage (2d20kl1) and keeps the lower die', () => {
    const result = rollD20Check({
      label: 'Dexterity Save',
      bonus: -1,
      advantageMode: 'disadvantage',
      rng: createSequenceRng([17, 6]),
    });

    expect(result.formula).toBe('2d20kl1-1');
    expect(result.rolls).toEqual([17, 6]);
    expect(result.terms[0]?.keptRolls).toEqual([6]);
    expect(result.terms[0]?.droppedRolls).toEqual([17]);
    expect(result.total).toBe(5);
    expect(result.advantageMode).toBe('disadvantage');
  });

  it('marks isCrit when kept d20 is 20 and isFumble when kept d20 is 1', () => {
    const critNormal = rollD20Check({
      label: 'Crit',
      bonus: 3,
      rng: createSequenceRng([20]),
    });
    expect(critNormal.isCrit).toBe(true);
    expect(critNormal.isFumble).toBe(false);

    const fumbleNormal = rollD20Check({
      label: 'Fumble',
      bonus: 7,
      rng: createSequenceRng([1]),
    });
    expect(fumbleNormal.isCrit).toBe(false);
    expect(fumbleNormal.isFumble).toBe(true);

    // Advantage [1, 20] keeps 20 -> crit, not fumble
    const critAdv = rollD20Check({
      label: 'Advantage Crit',
      bonus: 4,
      advantageMode: 'advantage',
      rng: createSequenceRng([1, 20]),
    });
    expect(critAdv.isCrit).toBe(true);
    expect(critAdv.isFumble).toBe(false);
    expect(critAdv.total).toBe(24);

    // Disadvantage [20, 1] keeps 1 -> fumble, not crit
    const fumbleDisadv = rollD20Check({
      label: 'Disadvantage Fumble',
      bonus: 4,
      advantageMode: 'disadvantage',
      rng: createSequenceRng([20, 1]),
    });
    expect(fumbleDisadv.isCrit).toBe(false);
    expect(fumbleDisadv.isFumble).toBe(true);
    expect(fumbleDisadv.total).toBe(5);
  });

  it('applies minRoll floor (Silver Tongue: raw d20 below 10 becomes 10, >= 10 unchanged)', () => {
    const floored = rollD20Check({
      label: 'Persuasion',
      bonus: 11,
      minRoll: 10,
      rng: createSequenceRng([3]),
    });
    expect(floored.rawD20).toBe(3);
    expect(floored.minRollApplied).toBe(true);
    expect(floored.isFumble).toBe(false);
    expect(floored.total).toBe(21);

    const naturalOne = rollD20Check({
      label: 'Deception',
      bonus: 8,
      minRoll: 10,
      rng: createSequenceRng([1]),
    });
    expect(naturalOne.rawD20).toBe(1);
    expect(naturalOne.minRollApplied).toBe(true);
    expect(naturalOne.isFumble).toBe(false);
    expect(naturalOne.total).toBe(18);

    const aboveFloor = rollD20Check({
      label: 'Persuasion',
      bonus: 11,
      minRoll: 10,
      rng: createSequenceRng([15]),
    });
    expect(aboveFloor.rawD20).toBe(15);
    expect(aboveFloor.minRollApplied).toBe(false);
    expect(aboveFloor.isFumble).toBe(false);
    expect(aboveFloor.total).toBe(26);
  });

  it('rejects non-integer bonus', () => {
    expect(() =>
      rollD20Check({ label: 'Bad', bonus: 1.5, rng: createSequenceRng([10]) }),
    ).toThrow();
  });
});

describe('rollFormula', () => {
  it('rolls 8d6 Fireball damage accurately', () => {
    const rolls = [3, 6, 2, 5, 4, 1, 6, 5];
    const result = rollFormula({
      label: 'Fireball',
      formula: '8d6',
      rng: createSequenceRng(rolls),
    });

    expect(result.formula).toBe('8d6');
    expect(result.rolls).toEqual(rolls);
    expect(result.modifier).toBe(0);
    expect(result.total).toBe(32);
    expect(result.terms).toHaveLength(1);
    expect(result.terms[0]?.keptRolls).toEqual(rolls);
    expect(result.terms[0]?.droppedRolls).toEqual([]);
    expect(result.isCrit).toBe(false);
    expect(result.isFumble).toBe(false);
  });

  it('rolls multi-term formulas like 1d8 + 1d6 + 4', () => {
    const result = parseAndRollFormula({
      label: "Hunter's Mark Damage",
      formula: '1d8 + 1d6 + 4',
      rng: createSequenceRng([7, 5]),
    });

    expect(result.formula).toBe('1d8+1d6+4');
    expect(result.rolls).toEqual([7, 5]);
    expect(result.modifier).toBe(4);
    expect(result.terms).toHaveLength(2);
    expect(result.terms[0]?.subtotal).toBe(7);
    expect(result.terms[1]?.subtotal).toBe(5);
    expect(result.total).toBe(16);
  });

  it('supports keep-highest (4d6kh3) including duplicate lowest values', () => {
    const result = rollFormula({
      label: 'Ability Score Generation',
      formula: '4d6kh3',
      rng: createSequenceRng([2, 6, 2, 5]),
    });

    expect(result.formula).toBe('4d6kh3');
    expect(result.rolls).toEqual([2, 6, 2, 5]);
    expect(result.terms[0]?.keptRolls).toEqual([2, 6, 5]);
    expect(result.terms[0]?.droppedRolls).toEqual([2]);
    expect(result.terms[0]?.subtotal).toBe(13);
    expect(result.total).toBe(13);
  });

  it('supports keep-lowest (2d20kl1)', () => {
    const result = rollFormula({
      label: 'Manual Disadvantage',
      formula: '2d20kl1',
      rng: createSequenceRng([19, 1]),
    });

    expect(result.formula).toBe('2d20kl1');
    expect(result.terms[0]?.keptRolls).toEqual([1]);
    expect(result.terms[0]?.droppedRolls).toEqual([19]);
    expect(result.total).toBe(1);
    expect(result.isFumble).toBe(true);
    expect(result.isCrit).toBe(false);
  });

  it('supports implied d20 and flat integers (+5, -2, 12)', () => {
    const d20 = rollFormula({
      label: 'd20',
      formula: 'd20',
      rng: createSequenceRng([20]),
    });
    expect(d20.formula).toBe('1d20');
    expect(d20.total).toBe(20);
    expect(d20.isCrit).toBe(true);

    const plusFive = rollFormula({ label: 'Flat +5', formula: '+5' });
    expect(plusFive.formula).toBe('5');
    expect(plusFive.modifier).toBe(5);
    expect(plusFive.total).toBe(5);
    expect(plusFive.rolls).toEqual([]);

    const minusTwo = rollFormula({ label: 'Flat -2', formula: '-2' });
    expect(minusTwo.formula).toBe('-2');
    expect(minusTwo.modifier).toBe(-2);
    expect(minusTwo.total).toBe(-2);

    const flatZero = rollFormula({ label: 'Zero', formula: '0' });
    expect(flatZero.formula).toBe('0');
    expect(flatZero.total).toBe(0);
  });

  it('doubles positive die terms on critical: true while keeping modifiers single', () => {
    const crit = rollFormula({
      label: 'Longsword Crit',
      formula: '2d6+4',
      critical: true,
      rng: createSequenceRng([4, 6, 3, 5]),
    });

    expect(crit.formula).toBe('4d6+4');
    expect(crit.rolls).toEqual([4, 6, 3, 5]);
    expect(crit.modifier).toBe(4);
    expect(crit.terms[0]?.count).toBe(4);
    expect(crit.total).toBe(22);

    const multiCrit = rollFormula({
      label: 'Crit with Bite and Poison',
      formula: '1d8 + 1d6 - 1d4 + 3',
      critical: true,
      rng: createSequenceRng([8, 5, 6, 4, 2]),
    });
    expect(multiCrit.formula).toBe('2d8+2d6-1d4+3');
    expect(multiCrit.total).toBe(8 + 5 + 6 + 4 - 2 + 3);

    const keepCrit = rollFormula({
      label: 'Crit with Keep Highest',
      formula: '2d6kh1+3',
      critical: true,
      rng: createSequenceRng([2, 6, 1, 5]),
    });
    expect(keepCrit.formula).toBe('4d6kh2+3');
    expect(keepCrit.terms[0]?.keptRolls).toEqual([6, 5]);
    expect(keepCrit.total).toBe(14);
  });

  it('throws clear errors for invalid formulas', () => {
    const invalidFormulas = [
      '',
      '   ',
      'abc',
      '2d',
      'd',
      '0d6',
      '2d0',
      '1d20+',
      '1d20++2',
      '4d6kh5',
      '4d6kh0',
      '2d 6',
    ];

    for (const bad of invalidFormulas) {
      expect(() => rollFormula({ label: 'Invalid', formula: bad })).toThrow();
    }
  });
});
