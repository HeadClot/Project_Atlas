export interface InitiativeEntry {
  readonly actorId: string;
  readonly score: number;
  readonly roll?: { readonly face: number; readonly modifier: number };
}

export interface Encounter {
  readonly order: readonly InitiativeEntry[];
  readonly round: number;
  readonly activeIndex: number;
  readonly attackUsed?: boolean;
  readonly movementSpent?: number;
}

export const initiativeLimit = 1000;
export const initiativeModifierLimit = 100;

export type InitiativeInput =
  | { actorId: string; mode: 'rolled'; modifier: number }
  | { actorId: string; mode: 'manual'; score: number };

export type EncounterCommand =
  | { type: 'start-encounter'; entries: InitiativeInput[] }
  | { type: 'advance-turn' }
  | { type: 'end-encounter' };
