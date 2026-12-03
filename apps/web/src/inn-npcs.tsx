import type { innNpcAction, innSessionView } from '@atlas/protocol';
import { floorLabels } from './inn-demo.tsx';

type Action = ReturnType<typeof innNpcAction.parse>;
type View = ReturnType<typeof innSessionView.parse>;

export function InnNpcs({ view, disabled, submit }: { view: View; disabled: boolean; submit: (action: Action) => void }) {
  const tools = view.npcTools;
  if (!tools) return null;
  const available = new Set(tools.spawnCells);
  return (
    <details className="seat-links">
      <summary>NPCs</summary>
      <form className="map-controls" onSubmit={event => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        if (!disabled) submit({
          type: 'add-npc', label: String(fields.get('label')).trim(),
          cellId: String(fields.get('cellId')), hidden: fields.has('hidden'),
        });
      }}>
        <label>NPC name <input name="label" type="text" required maxLength={60} /></label>
        <label>NPC spawn
          <select name="cellId" required defaultValue="">
            <option value="">Choose a cell</option>
            {view.scene.cells.filter(cell => available.has(cell.id)).map(cell => (
              <option key={cell.id} value={cell.id}>{cell.id} · {floorLabels[cell.floorId] ?? cell.floorId}</option>
            ))}
          </select>
        </label>
        <label><input name="hidden" type="checkbox" />Hide from guests</label>
        <button type="submit" disabled={disabled || !available.size}>Place NPC</button>
      </form>
      {tools.actors.length > 0 && <ul>
        {tools.actors.map(actor => <li key={actor.id} className="seat-controls">
          <span>{actor.label} · {actor.hidden ? 'Hidden' : 'Visible by sight'}</span>
          <button type="button" disabled={disabled} aria-label={`${actor.hidden ? 'Reveal' : 'Hide'} ${actor.label}`}
            onClick={() => submit({ type: 'set-npc-hidden', actorId: actor.id, hidden: !actor.hidden })}>
            {actor.hidden ? 'Reveal' : 'Hide'}
          </button>
          <button type="button" disabled={disabled || !actor.canRemove} aria-label={`Remove ${actor.label}`}
            title={actor.canRemove ? undefined : 'End the encounter to remove this participant.'}
            onClick={() => submit({ type: 'remove-npc', actorId: actor.id })}>Remove</button>
        </li>)}
      </ul>}
    </details>
  );
}
