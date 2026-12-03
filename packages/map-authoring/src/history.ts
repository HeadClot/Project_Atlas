import type { Passage, Scene, Wall } from '../../domain/src/scene.ts';
import type { innMapEdit } from '../../protocol/src/index.ts';

type Indexed<T> = { index: number; item: T };
type Diff<T> = { before: Indexed<T>[]; after: Indexed<T>[] };
type TopologyDiff = { walls: Diff<Wall>; passages: Diff<Passage> };
type Edit = ReturnType<typeof innMapEdit.parse>;
export type MapEvent =
  | { type: 'edit'; edit: Edit; diff: TopologyDiff }
  | { type: 'undo' | 'redo'; target: string };

const historyLimit = 20;

function diff<T>(before: readonly T[], after: readonly T[]): Diff<T> {
  function changed(source: readonly T[], other: readonly T[]) {
    const remaining = new Set(other);
    return source.flatMap((item, index) => remaining.has(item) ? [] : [{ item, index }]);
  }
  return { before: changed(before, after), after: changed(after, before) };
}

function patch<T>(current: readonly T[], removed: Indexed<T>[], inserted: Indexed<T>[]): T[] | undefined {
  if (removed.some(({ index, item }) => JSON.stringify(current[index]) !== JSON.stringify(item))) return undefined;
  const positions = new Set(removed.map(({ index }) => index));
  const next = current.filter((_item, index) => !positions.has(index));
  for (const { index, item } of inserted) {
    if (index > next.length) return undefined;
    next.splice(index, 0, item);
  }
  return next;
}

export function recordMapEdit(before: Scene, after: Scene, edit: Edit, commandId: string) {
  const mapEvent: MapEvent = {
    type: 'edit', edit, diff: { walls: diff(before.walls, after.walls), passages: diff(before.passages, after.passages) },
  };
  const undo = [...before.mapHistory?.undo ?? [], commandId].slice(-historyLimit);
  return { scene: { ...after, mapHistory: { undo, redo: [] } }, mapEvent };
}

export function replayMapEdit(
  scene: Scene, type: 'undo' | 'redo', read: (commandId: string) => MapEvent | undefined,
): { scene: Scene; mapEvent: MapEvent } | undefined {
  const history = scene.mapHistory;
  const target = history?.[type].at(-1);
  if (!history || !target) return undefined;
  const event = read(target);
  if (event?.type !== 'edit') return undefined;
  const from = type === 'undo' ? 'after' : 'before';
  const to = type === 'undo' ? 'before' : 'after';
  const walls = patch(scene.walls, event.diff.walls[from], event.diff.walls[to]);
  const passages = patch(scene.passages, event.diff.passages[from], event.diff.passages[to]);
  if (!walls || !passages) return undefined;
  const mapHistory = type === 'undo'
    ? { undo: history.undo.slice(0, -1), redo: [...history.redo, target] }
    : { undo: [...history.undo, target], redo: history.redo.slice(0, -1) };
  return {
    scene: {
      ...scene, walls, passages, mapHistory,
      revision: scene.revision + 1, topologyRevision: scene.topologyRevision + 1,
    },
    mapEvent: { type, target },
  };
}
