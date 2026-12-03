import type { innSessionView } from '@atlas/protocol';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { initiativeLimit, initiativeModifierLimit } from '../../../packages/domain/src/encounter.ts';
import type { EncounterCommand, InitiativeInput } from '../../../packages/domain/src/encounter.ts';

type SessionView = ReturnType<typeof innSessionView.parse>;

function EncounterSetup({ tokens, disabled, submit }: {
  tokens: SessionView['scene']['tokens'];
  disabled: boolean;
  submit: (command: EncounterCommand) => void;
}) {
  const [mode, setMode] = useState<InitiativeInput['mode']>('rolled');
  const [selected, setSelected] = useState<string[]>([]);
  const numberLabel = mode === 'rolled' ? 'modifier' : 'score';
  const limit = mode === 'rolled' ? initiativeModifierLimit : initiativeLimit;

  function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || !selected.length) return;
    const fields = new FormData(event.currentTarget);
    const entries = tokens.filter(token => selected.includes(token.id)).map((token): InitiativeInput => {
      const value = Number(fields.get(token.id));
      return mode === 'rolled' ? { actorId: token.id, mode, modifier: value } : { actorId: token.id, mode, score: value };
    });
    submit({ type: 'start-encounter', entries });
  }

  return (
    <form className="initiative-setup" onSubmit={start}>
      <label>Initiative method
        <select value={mode} onChange={event => setMode(event.target.value === 'manual' ? 'manual' : 'rolled')}>
          <option value="rolled">Roll d20 plus modifier</option>
          <option value="manual">Enter scores</option>
        </select>
      </label>
      <fieldset>
        <legend>Participants</legend>
        <p>Tied scores follow the order shown here.</p>
        {tokens.map(token => (
          <div className="initiative-row" key={token.id}>
            <label>
              <input type="checkbox" checked={selected.includes(token.id)} onChange={event => {
                const checked = event.target.checked;
                setSelected(previous => checked ? [...previous, token.id] : previous.filter(id => id !== token.id));
              }} />
              {token.label}
            </label>
            <label>
              <span className="initiative-number">{token.label} {numberLabel}</span>
              <input key={mode} type="number" name={token.id} min={-limit} max={limit} step="1" defaultValue="0"
                disabled={!selected.includes(token.id)} required />
            </label>
          </div>
        ))}
      </fieldset>
      <button type="submit" disabled={disabled || !selected.length}>Start encounter</button>
    </form>
  );
}

export function InnEncounter({ view, disabled, submit }: {
  view: SessionView;
  disabled: boolean;
  submit: (command: EncounterCommand) => void;
}) {
  const { encounter, role } = view;
  if (!encounter && role !== 'gm') return null;
  const current = encounter?.entries.find(entry => entry.actorId === encounter.activeActorId);
  const canAdvance = role === 'gm' || (role === 'player' && current && view.movableTokenIds.includes(current.actorId));

  return (
    <section className="inn" aria-labelledby="inn-initiative">
      <h2 id="inn-initiative">Initiative</h2>
      {encounter ? (
        <>
          <p aria-live="polite">Round {encounter.round} · {current ? `${current.label}’s turn` : 'Unrevealed turn'}</p>
          {encounter.entries.length > 0 && (
            <ol>
              {encounter.entries.map(entry => (
                <li key={entry.actorId} aria-current={entry.actorId === encounter.activeActorId ? 'step' : undefined}>
                  {entry.label} · {entry.score}
                  {entry.roll && ` (d20: ${entry.roll.face}, modifier: ${entry.roll.modifier})`}
                </li>
              ))}
            </ol>
          )}
          <div className="map-controls">
            {canAdvance && <button type="button" disabled={disabled} onClick={() => submit({ type: 'advance-turn' })}>
              {role === 'gm' ? 'Next turn' : 'End my turn'}
            </button>}
            {role === 'gm' && <button type="button" disabled={disabled} onClick={() => submit({ type: 'end-encounter' })}>
              End encounter
            </button>}
          </div>
        </>
      ) : <EncounterSetup tokens={view.scene.tokens} disabled={disabled} submit={submit} />}
    </section>
  );
}
