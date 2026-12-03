import { innFogAction, innFogMode, innFogTarget } from '@atlas/protocol';
import type { innSessionView } from '@atlas/protocol';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { fogSeats } from '../../../packages/domain/src/fog.ts';
import { floorLabels } from './inn-demo.tsx';

type View = ReturnType<typeof innSessionView.parse>;
type Action = ReturnType<typeof innFogAction.parse>;
const targets = { all: 'Everyone', scout: 'Scout', guide: 'Guide', display: 'Table display' };
const modes = { automatic: 'Automatic sight', reveal: 'Reveal terrain', conceal: 'Conceal' };

export function InnFog({ view, disabled, submit }: { view: View; disabled: boolean; submit: (action: Action) => void }) {
  const [audience, setAudience] = useState<Action['audience']>('all');
  const [selection, setSelection] = useState<string[]>([]);
  const permitted = new Set(view.fogCellIds);
  const cells = view.scene.cells.filter(cell => permitted.has(cell.id));
  const selected = selection.filter(id => permitted.has(id));
  function cellMode(id: string) {
    if (audience !== 'all') return modes[view.fog?.[audience]?.[id] ?? 'automatic'];
    const seatModes = new Set(fogSeats.map(seat => view.fog?.[seat]?.[id] ?? 'automatic'));
    return seatModes.size > 1 ? 'Mixed settings' : modes[view.fog?.scout?.[id] ?? 'automatic'];
  }

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const mode = innFogMode.parse(new FormData(event.currentTarget).get('mode'));
    if (!disabled && selected.length > 0 && selected.length <= 32) submit({ type: 'set-fog', audience, mode, cellIds: selected });
  }

  return (
    <details className="seat-links">
      <summary>Fog of war</summary>
      <p>Reveal shares terrain. Conceal hides the selected cells even when a player could see them.</p>
      <form className="map-controls" onSubmit={apply}>
        <label>Fog audience
          <select value={audience} onChange={event => setAudience(innFogTarget.parse(event.target.value))}>
            {innFogTarget.options.map(value => <option key={value} value={value}>{targets[value]}</option>)}
          </select>
        </label>
        <label>Fog mode
          <select name="mode">
            {innFogMode.options.map(value => <option key={value} value={value}>{modes[value]}</option>)}
          </select>
        </label>
        <label>Fog cells
          <select multiple size={5} value={selected} onChange={event =>
            setSelection(Array.from(event.target.selectedOptions, option => option.value))}>
            {cells.map(({ id, floorId }) => <option key={id} value={id}>
              {id} · {floorLabels[floorId] ?? floorId} · {cellMode(id)}
            </option>)}
          </select>
        </label>
        <button type="submit" disabled={disabled || !selected.length || selected.length > 32}>Apply fog</button>
      </form>
      {selected.length > 32 && <p role="alert">Select up to 32 cells per edit.</p>}
      <button type="button" disabled={disabled} onClick={() => submit({ type: 'reset-exploration', audience })}>
        Reset explored terrain
      </button>
      <p>Reset keeps current sight and manual fog settings.</p>
    </details>
  );
}
