import { innMapEdit, innSnapshot } from '@atlas/protocol';
import type { innSessionView } from '@atlas/protocol';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { floorLabels, InnMap } from './inn-demo.tsx';

type View = ReturnType<typeof innSessionView.parse>;
type Edit = ReturnType<typeof innMapEdit.parse>;
type Draft = { edit: Edit; scene: ReturnType<typeof innSnapshot.parse>; version: string };

function readEdit(mode: Edit['type'], fields: FormData, links: NonNullable<View['editLinks']>) {
  switch (mode) {
    case 'add-map-wall':
      return {
        type: mode, floorId: fields.get('floor'),
        start: { x: Number(fields.get('startX')), z: Number(fields.get('startZ')) },
        end: { x: Number(fields.get('endX')), z: Number(fields.get('endZ')) },
        thickness: Number(fields.get('thickness')), height: Number(fields.get('height')),
      };
    case 'remove-map-wall': return { type: mode, wallId: fields.get('wall') };
    case 'add-map-link': return { type: mode, from: fields.get('from'), to: fields.get('to'), kind: fields.get('kind') };
    case 'remove-map-link': {
      const link = links.find(link => JSON.stringify([link.from, link.to]) === fields.get('link'));
      return link && { type: mode, from: link.from, to: link.to };
    }
  }
}

export function InnMapEditor({ view, token, disabled, onApply, onHistory }: {
  view: View;
  token: string;
  disabled: boolean;
  onApply: (edit: Edit, version: string) => void;
  onHistory: (action: 'undo' | 'redo') => void;
}) {
  const [mode, setMode] = useState<Edit['type']>('add-map-wall');
  const [floorChoice, setFloorChoice] = useState('ground');
  const [previewFloor, setPreviewFloor] = useState('ground');
  const [draft, setDraft] = useState<Draft>();
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState('');
  const cells = view.scene.cells;
  const floors = [...new Set(cells.map(cell => cell.floorId))];
  const floor = floors.includes(floorChoice) ? floorChoice : floors[0] ?? '';
  const anchor = cells.find(cell => cell.floorId === floor)?.position;
  const halfGrid = (view.scene.gridSize ?? 1500) / 2;
  const links = view.editLinks ?? [];
  const busy = disabled || preparing;
  const stale = draft && draft.version !== view.viewVersion;

  function cellLabel(id: string) {
    const cell = cells.find(item => item.id === id);
    return cell ? `${id} · ${floorLabels[cell.floorId] ?? cell.floorId}` : id;
  }

  async function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const parsed = innMapEdit.safeParse(readEdit(mode, new FormData(event.currentTarget), links));
    setDraft(undefined);
    setError('');
    if (!parsed.success) {
      setError('Check the selected cells or wall measurements.');
      return;
    }
    setPreparing(true);
    const version = view.viewVersion;
    try {
      const response = await fetch('/api/inn-session/preview-edit', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ viewVersion: version, edit: parsed.data }),
        signal: AbortSignal.timeout(5000),
      });
      const body = await response.json();
      if (!response.ok) {
        setError(typeof body.message === 'string' ? body.message : 'The host could not preview this edit.');
        return;
      }
      setPreviewFloor(floor);
      setDraft({ edit: parsed.data, scene: innSnapshot.parse(body), version });
    } catch {
      setError('The host could not preview this edit.');
    } finally {
      setPreparing(false);
    }
  }

  return (
    <details className="seat-links">
      <summary>Edit map</summary>
      <div className="map-controls">
        <button type="button" disabled={busy || !view.mapHistory?.canUndo} onClick={() => {
          setDraft(undefined);
          onHistory('undo');
        }}>Undo map edit</button>
        <button type="button" disabled={busy || !view.mapHistory?.canRedo} onClick={() => {
          setDraft(undefined);
          onHistory('redo');
        }}>Redo map edit</button>
      </div>
      <p>Movement, strikes, wall damage, and NPC placement or removal close the previous edit history.</p>
      <form className="map-controls" onSubmit={event => void preview(event)} onChange={() => setDraft(undefined)}>
        <label>Edit
          <select disabled={preparing} value={mode} onChange={event => setMode(event.target.value as Edit['type'])}>
            <option value="add-map-wall">Add wall</option>
            <option value="remove-map-wall">Remove wall</option>
            <option value="add-map-link">Add link</option>
            <option value="remove-map-link">Remove link</option>
          </select>
        </label>
        {mode === 'add-map-wall' && anchor && (
          <>
            <label>Wall floor
              <select name="floor" disabled={preparing} value={floor} onChange={event => setFloorChoice(event.target.value)}>
                {floors.map(id => <option key={id} value={id}>{floorLabels[id] ?? id}</option>)}
              </select>
            </label>
            <fieldset key={floor} className="map-controls" disabled={preparing}>
              <legend>Wall dimensions in millimeters</legend>
              <label>Start X <input name="startX" type="number" required defaultValue={Math.round(anchor.x + halfGrid)} /></label>
              <label>Start Z <input name="startZ" type="number" required defaultValue={Math.round(anchor.z - halfGrid)} /></label>
              <label>End X <input name="endX" type="number" required defaultValue={Math.round(anchor.x + halfGrid)} /></label>
              <label>End Z <input name="endZ" type="number" required defaultValue={Math.round(anchor.z + halfGrid)} /></label>
              <label>Thickness <input name="thickness" type="number" min="20" max="1500" defaultValue="120" required /></label>
              <label>Height <input name="height" type="number" min="100" max="6000" defaultValue="2800" required /></label>
            </fieldset>
          </>
        )}
        {mode === 'remove-map-wall' && <label>Wall to remove
          <select name="wall" disabled={preparing} required>
            <option value="">Choose a wall</option>
            {view.scene.walls.map(wall => <option key={wall.id} value={wall.id}>{wall.id}</option>)}
          </select>
        </label>}
        {mode === 'add-map-link' && (
          <>
            {(['from', 'to'] as const).map(end => (
              <label key={end}>{end === 'from' ? 'Link from' : 'Link to'}
                <select name={end} disabled={preparing} required defaultValue="">
                  <option value="">Choose a cell</option>
                  {cells.map(cell => <option key={cell.id} value={cell.id}>{cellLabel(cell.id)}</option>)}
                </select>
              </label>
            ))}
            <label>Link kind
              <select name="kind" disabled={preparing}>
                <option value="walk">Walk</option>
                <option value="stairs">Stairs</option>
              </select>
            </label>
          </>
        )}
        {mode === 'remove-map-link' && <label>Link to remove
          <select name="link" disabled={preparing} required>
            <option value="">Choose a link</option>
            {links.map(link => (
              <option key={`${link.from}:${link.to}`} value={JSON.stringify([link.from, link.to])}>
                {link.from} ↔ {link.to} · {link.kind}
              </option>
            ))}
          </select>
        </label>}
        <button type="submit" disabled={busy}>{preparing ? 'Preparing preview…' : 'Preview edit'}</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {draft && (
        <>
          <InnMap title="Map edit preview" floor={previewFloor} setFloor={setPreviewFloor} projection={draft.scene} />
          {stale && <p role="status">The live scene changed. Preview your edit again.</p>}
          <button type="button" disabled={busy || stale} onClick={() => {
            onApply(draft.edit, draft.version);
            setDraft(undefined);
          }}>Apply map edit</button>
        </>
      )}
    </details>
  );
}
