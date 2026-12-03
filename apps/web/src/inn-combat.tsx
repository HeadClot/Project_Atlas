import type { innSessionView } from '@atlas/protocol';
import { useState } from 'react';

type View = ReturnType<typeof innSessionView.parse>;
type Action = { type: 'strike'; targetId: string } | { type: 'restore-actor-hp'; actorId: string };

export function InnCombat({ view, disabled, submit }: { view: View; disabled: boolean; submit: (action: Action) => void }) {
  const [targetChoice, setTargetChoice] = useState('');
  const { combatants, attack, lastStrike } = view.combat;
  if (!combatants.length || (!view.encounter && !lastStrike &&
      !combatants.some(actor => actor.down || (actor.hp !== undefined && actor.hp !== actor.maxHp)))) return null;
  const targets = combatants.filter(actor => attack?.targets.includes(actor.id));
  const selected = targets.find(actor => actor.id === targetChoice) ?? targets[0];
  const active = combatants.find(actor => actor.id === attack?.actorId);

  return (
    <section className="inn" aria-labelledby="inn-combat">
      <h2 id="inn-combat">Combat</h2>
      <ul>
        {combatants.map(actor => (
          <li key={actor.id}>
            {actor.label} · {actor.down ? 'Down' : 'Standing'}
            {actor.hp !== undefined && ` · ${actor.hp}/${actor.maxHp} HP`}
            {view.role === 'gm' && actor.hp !== actor.maxHp && (
              <button type="button" disabled={disabled} aria-label={`Restore ${actor.label} HP`}
                onClick={() => submit({ type: 'restore-actor-hp', actorId: actor.id })}>Restore HP</button>
            )}
          </li>
        ))}
      </ul>
      {active && selected ? (
        <form className="map-controls" onSubmit={event => {
          event.preventDefault();
          if (!disabled) submit({ type: 'strike', targetId: selected.id });
        }}>
          <label>{active.label}’s target
            <select value={selected.id} onChange={event => setTargetChoice(event.target.value)}>
              {targets.map(actor => <option key={actor.id} value={actor.id}>{actor.label}</option>)}
            </select>
          </label>
          <button type="submit" disabled={disabled}>Strike</button>
        </form>
      ) : active && <p>No visible participant is within strike range.</p>}
      {lastStrike && (
        <p aria-live="polite">
          {lastStrike.actor} → {lastStrike.target} · {lastStrike.outcome} · d20 {lastStrike.face} + 3 = {lastStrike.total}
          {lastStrike.damageFaces.length > 0 && ` · Damage ${lastStrike.damageFaces.join(' + ')} + 2 = ${lastStrike.damage}`}
        </p>
      )}
    </section>
  );
}
