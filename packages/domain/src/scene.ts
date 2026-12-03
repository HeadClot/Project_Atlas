import type { Encounter } from './encounter.ts';
import type { CombatProfile, StrikeRecord } from './combat.ts';
import type { FogCells, FogSeat } from './fog.ts';

export interface Point {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface Bounds {
  readonly min: Point;
  readonly max: Point;
}

export interface WallSegment {
  readonly start: Point;
  readonly end: Point;
  readonly thickness: number;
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
  readonly wallIds?: readonly string[];
}

export interface Wall {
  readonly id: string;
  readonly bounds: Bounds;
  readonly segment?: WallSegment;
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
  readonly hitPoints?: Readonly<Record<string, number>>;
  readonly combatProfiles?: Readonly<Record<string, CombatProfile>>;
  readonly strikes?: Readonly<Record<string, StrikeRecord>>;
  readonly gridSize?: number;
  readonly exploration?: Readonly<Record<string, TerrainProjection>>;
  readonly fog?: Readonly<Partial<Record<FogSeat, FogCells>>>;
  readonly mapHistory?: {
    readonly undo: readonly string[];
    readonly redo: readonly string[];
  };
}

export type Audience =
  | { readonly role: 'gm' }
  | { readonly role: 'player'; readonly userId: string }
  | { readonly role: 'display' };

export interface TerrainProjection {
  readonly cells: readonly Pick<Cell, 'id' | 'floorId' | 'position'>[];
  readonly walls: readonly { id: string; bounds: Bounds; segment?: WallSegment; stage: 'intact' | 'damaged' | 'destroyed' }[];
}

export interface SceneProjection extends TerrainProjection {
  readonly passages: readonly Pick<Passage, 'from' | 'to' | 'kind'>[];
  readonly tokens: readonly Pick<Token, 'id' | 'label' | 'cellId'>[];
  readonly gridSize?: number;
  readonly explored?: TerrainProjection;
}
