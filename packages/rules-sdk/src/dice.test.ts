import { expect, test } from 'vitest';
import { parseDice, rollDice } from './dice.ts';

test('dice notation supports a default die count and bounded signed modifiers', () => {
  expect(parseDice('d20')).toEqual({ count: 1, sides: 20, modifier: 0 });
  const expression = parseDice(' 2D6 - 3 ');
  expect(expression).toEqual({ count: 2, sides: 6, modifier: -3 });
  const sample = [6, 1];
  expect(rollDice(expression!, sides => {
    expect(sides).toBe(6);
    return sample.shift()!;
  })).toEqual({ notation: '2d6-3', faces: [6, 1], modifier: -3, total: 4 });
  expect(parseDice('100d1000+10000')).toEqual({ count: 100, sides: 1000, modifier: 10000 });
});

test('dice notation rejects out-of-bounds rolls and expressions outside the supported grammar', () => {
  for (const notation of ['0d6', '101d6', '1d1', '1d1001', '1d6-10001', '2d6+1d4', '4d6kh3', '1d6;1d20',
    `${'9'.repeat(40)}d6`]) expect(parseDice(notation)).toBeUndefined();
});
