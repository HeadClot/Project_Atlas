import { innCombatProfile } from '@atlas/protocol';
import type { innSessionView } from '@atlas/protocol';
import { useState } from 'react';

type View = ReturnType<typeof innSessionView.parse>;
type Action = { type: 'strike'; targetId: string } | { type: 'restore-actor-hp'; actorId: string } |
  { type: 'edit-combat-profile'; actorId: string; profile: ReturnType<typeof innCombatProfile.parse>; hp: number };

const fields = [
  ['hp', 'Current HP', 0, 10000], ['maxHp', 'Maximum HP', 1, 10000],
  ['armorClass', 'Armor class', 1, 40], ['attackBonus', 'Attack modifier', -20, 20],
  ['damageSides', 'Damage die sides', 2, 20], ['damageBonus', 'Damage modifier', -20, 20],
] as const;

function modifier(value: number) {
  return value < 0 ? `− ${Math.abs(value)}` : `+ ${value}`;
}

export function InnCombatProfiles({ view, disabled, submit }: { view: View; disabled: boolean; submit: (action: Action) => void }) {
  const [choice, setChoice] = useState('');
  const [error, setError] = useState('');
  const actors = view.combat.combatants;
  const actor = actors.find(item => item.id === choice) ?? actors[0];
  if (!actor) return null;
  return (
    <details className="seat-links">
      <summary>Combat profiles</summary>
      <form className="map-controls" onChange={() => setError('')} onSubmit={event => {
        event.preventDefault();
        if (disabled) return;
        const data = new FormData(event.currentTarget);
        const { hp, ...stats } = Object.fromEntries(fields.map(([name]) => [name, Number(data.get(name))]));
        const profile = innCombatProfile.safeParse(stats);
        if (!profile.success || hp === undefined || hp > profile.data.maxHp) {
          setError('Check the values. Current HP must be at or below maximum HP.');
          return;
        }
        submit({ type: 'edit-combat-profile', actorId: actor.id, profile: profile.data, hp });
      }}>
        <label>Combatant
          <select value={actor.id} onChange={event => setChoice(event.target.value)}>
            {actors.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        {fields.map(([name, label, min, max]) => (
          <label key={`${actor.id}:${name}:${actor[name]}`}>{label}
            <input name={name} type="number" step="1" min={min} max={max} defaultValue={actor[name]} required />
          </label>
        ))}
        <button type="submit" disabled={disabled}>Save combat profile</button>
      </form>
      {error && <p role="alert">{error}</p>}
    </details>
  );
}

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
            {actor.armorClass !== undefined && ` · AC ${actor.armorClass}`}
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
          {lastStrike.actor} → {lastStrike.target} · {lastStrike.outcome} · d20 {lastStrike.face} {modifier(lastStrike.total - lastStrike.face)} = {lastStrike.total}
          {lastStrike.damageFaces.length > 0 &&
            ` · Damage dice [${lastStrike.damageFaces.join(', ')}], modifier ${modifier(lastStrike.damageBonus)} · ${lastStrike.damage} damage`}
        </p>
      )}
    </section>
  );
}
