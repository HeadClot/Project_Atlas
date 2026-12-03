export const fogSeats = ['scout', 'guide', 'display'] as const;
export const fogTargets = [...fogSeats, 'all'] as const;
export const fogModes = ['automatic', 'reveal', 'conceal'] as const;

export type FogSeat = typeof fogSeats[number];
export type FogCells = Readonly<Record<string, 'reveal' | 'conceal'>>;
