export function rollInitiative(modifier: number, d20: () => number) {
  const face = d20();
  return { score: face + modifier, roll: { face, modifier } };
}
