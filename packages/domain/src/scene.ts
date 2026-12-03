import type { Encounter } from './encounter.ts';

export interface Point {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface Bounds {
  readonly min: Point;
  readonly max: Point;
}

export interface Cell {
  readonly id: string;
  readonly floorId: string;
  readonly position: Point;
  readonly gmOnly?: boolean;
}

export interface Passage {
  readonly from: string;
  readonly to: string;
  readonly kind: 'walk' | 'stairs';
  readonly wallId?: string;
}

export interface Wall {
  readonly id: string;
  readonly bounds: Bounds;
  readonly maxHp: number;
  readonly hp: number;
  readonly threshold: number;
  readonly gmOnly?: boolean;
}

export interface Token {
  readonly id: string;
  readonly label: string;
  readonly cellId: string;
  readonly ownerId?: string;
  readonly gmOnly?: boolean;
}

export interface Scene {
  readonly revision: number;
  readonly topologyRevision: number;
  readonly cells: readonly Cell[];
  readonly passages: readonly Passage[];
  readonly walls: readonly Wall[];
  readonly slabs: readonly Bounds[];
  readonly tokens: readonly Token[];
  readonly encounter?: Encounter;
}

export type Audience =
  | { readonly role: 'gm' }
  | { readonly role: 'player'; readonly userId: string }
  | { readonly role: 'display' };

export interface SceneProjection {
  readonly cells: readonly Pick<Cell, 'id' | 'floorId' | 'position'>[];
  readonly walls: readonly { id: string; bounds: Bounds; stage: 'intact' | 'damaged' | 'destroyed' }[];
  readonly passages: readonly Pick<Passage, 'from' | 'to' | 'kind'>[];
  readonly tokens: readonly Pick<Token, 'id' | 'label' | 'cellId'>[];
}
