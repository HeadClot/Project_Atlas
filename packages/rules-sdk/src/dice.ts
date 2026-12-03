export const maxDiceNotationLength = 32;
export const maxDiceCount = 100;
export const maxDieSides = 1000;
export const maxDiceModifier = 10000;

export interface DiceExpression {
  count: number;
  sides: number;
  modifier: number;
}

export interface RollBreakdown {
  notation: string;
  faces: number[];
  modifier: number;
  total: number;
}

export function parseDice(notation: string): DiceExpression | undefined {
  if (notation.length > maxDiceNotationLength) return undefined;
  const match = /^(\d*)d(\d+)(?:\s*([+-])\s*(\d+))?$/i.exec(notation.trim());
  if (!match) return undefined;
  const count = Number(match[1] || 1);
  const sides = Number(match[2]);
  const magnitude = Number(match[4] ?? 0);
  if (count < 1 || count > maxDiceCount || sides < 2 || sides > maxDieSides || magnitude > maxDiceModifier) {
    return undefined;
  }
  return { count, sides, modifier: match[3] === '-' && magnitude !== 0 ? -magnitude : magnitude };
}

export function rollDice({ count, sides, modifier }: DiceExpression, dieFace: (sides: number) => number): RollBreakdown {
  const faces = Array.from({ length: count }, () => dieFace(sides));
  const adjustment = modifier > 0 ? `+${modifier}` : modifier < 0 ? String(modifier) : '';
  return {
    notation: `${count}d${sides}${adjustment}`,
    faces,
    modifier,
    total: faces.reduce((sum, face) => sum + face, modifier),
  };
}
