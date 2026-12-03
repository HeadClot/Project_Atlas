import { innRollAudience } from '@atlas/protocol';
import type { innSessionView } from '@atlas/protocol';
import { useState } from 'react';
import type { FormEvent } from 'react';
import type { RollAudience } from '../../../packages/domain/src/roll.ts';
import { maxDiceCount, maxDiceModifier, maxDiceNotationLength, maxDieSides, parseDice } from '../../../packages/rules-sdk/src/dice.ts';

type Rolls = ReturnType<typeof innSessionView.parse>['rolls'];
const labels = { table: 'Everyone', gm: 'GM and me', self: 'Only me' };
const receiptLabels = { table: 'Table', gm: 'GM and roller', self: 'Roller only' };

export function InnDice({ rolls, disabled, onRoll }: {
  rolls: Rolls;
  disabled: boolean;
  onRoll?: (notation: string, audience: RollAudience) => void;
}) {
  const [error, setError] = useState(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || !onRoll) return;
    const fields = new FormData(event.currentTarget);
    const notation = String(fields.get('notation')).trim();
    const audience = innRollAudience.parse(fields.get('audience'));
    if (!parseDice(notation)) {
      setError(true);
      return;
    }
    setError(false);
    onRoll(notation, audience);
  }

  return (
    <section className="inn dice" aria-labelledby="inn-dice-title">
      <h2 id="inn-dice-title">Dice log</h2>
      {onRoll && (
        <form className="map-controls" onSubmit={submit}>
          <label>Dice expression
            <input name="notation" defaultValue="1d20" maxLength={maxDiceNotationLength}
              onChange={() => setError(false)} aria-invalid={error} aria-describedby={error ? 'dice-error' : undefined}
              required />
          </label>
          <label>Share with
            <select name="audience" defaultValue="table">
              {innRollAudience.options.map(audience => <option key={audience} value={audience}>{labels[audience]}</option>)}
            </select>
          </label>
          <button type="submit" disabled={disabled}>Roll dice</button>
          {error && <p id="dice-error" role="alert">
            Enter an expression like 2d6+3. Use up to {maxDiceCount} dice with 2–{maxDieSides} sides
            and a modifier between −{maxDiceModifier} and +{maxDiceModifier}.
          </p>}
        </form>
      )}
      <div aria-live="polite" aria-relevant="additions">
        {rolls.length ? (
          <ol className="dice-rolls">
            {rolls.map(roll => (
              <li key={roll.id}>
                <div><strong>{roll.roller}</strong> rolled {roll.notation} · {receiptLabels[roll.audience]}</div>
                <div>
                  Faces [{roll.faces.join(', ')}]{roll.modifier ? ` ${roll.modifier > 0 ? '+' : '−'} ${Math.abs(roll.modifier)}` : ''}
                  {' = '}<strong>{roll.total}</strong>
                </div>
              </li>
            ))}
          </ol>
        ) : <p>No visible rolls yet.</p>}
      </div>
    </section>
  );
}
