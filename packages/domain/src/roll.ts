export const rollAudiences = ['table', 'gm', 'self'] as const;
export type RollAudience = typeof rollAudiences[number];
