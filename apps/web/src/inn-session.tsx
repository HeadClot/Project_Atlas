import { hostInfo, innCommand, innCommandResponse, innCommandStatusResponse, innMovePreview, innSessionStart, innSessionView } from '@atlas/protocol';
import type { importedSessionRequest, innFogAction, innMapEdit, innNpcAction } from '@atlas/protocol';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { EncounterCommand } from '../../../packages/domain/src/encounter.ts';
import { floorLabels, InnMap } from './inn-demo.tsx';
import { InnDice } from './inn-dice.tsx';
import { InnCombat, InnCombatProfiles } from './inn-combat.tsx';
import { InnEncounter } from './inn-encounter.tsx';
import { InnFog } from './inn-fog.tsx';
import { InnMapImport } from './inn-map-import.tsx';
import { InnMapEditor } from './inn-map-editor.tsx';
import { InnNpcs } from './inn-npcs.tsx';
import { InnSeats, JoinInn, storedGuestToken } from './inn-seats.tsx';

type SessionView = ReturnType<typeof innSessionView.parse>;
type Command = ReturnType<typeof innCommand.parse>;
type Intent = Pick<Extract<Command, { type: 'move' }>, 'type' | 'actorId' | 'destinationId' | 'routeProof'>
  | Pick<Extract<Command, { type: 'damage-wall' }>, 'type' | 'wallId' | 'damage'>
  | Pick<Extract<Command, { type: 'roll-dice' }>, 'type' | 'notation' | 'audience'>
  | EncounterCommand
  | { type: 'strike'; targetId: string }
  | { type: 'restore-actor-hp'; actorId: string }
  | Pick<Extract<Command, { type: 'edit-combat-profile' }>, 'type' | 'actorId' | 'profile' | 'hp'>
  | ReturnType<typeof innFogAction.parse>
  | ReturnType<typeof innNpcAction.parse>
  | { type: 'undo-map-edit' | 'redo-map-edit' }
  | ReturnType<typeof innMapEdit.parse>;

const roleLabels = { gm: 'GM', player: 'Player', display: 'Table display' };
const outcomes = {
  applied: 'Action applied.',
  stale: 'The table changed. Review the updated map and choose your action again.',
  unavailable: 'That action is unavailable.',
  conflict: 'This action ID already belongs to a different action.',
};

function sessionHref(token: string) {
  return `/inn#${token}`;
}

function commandId() {
  // getRandomValues also works in the trusted LAN HTTP mode.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function pendingKey(token: string) {
  return `atlas.inn.pending.${token}`;
}

function readPending(token: string) {
  try {
    const stored = sessionStorage.getItem(pendingKey(token));
    return stored ? innCommand.safeParse(JSON.parse(stored)).data : undefined;
  } catch {
    return undefined;
  }
}

function savePending(token: string, command?: Command) {
  try {
    if (command) sessionStorage.setItem(pendingKey(token), JSON.stringify(command));
    else sessionStorage.removeItem(pendingKey(token));
  } catch {
    // The current tab can still reconcile from memory if storage is unavailable.
  }
}

export function InnSession() {
  const [fragment, setFragment] = useState(() => window.location.hash.slice(1));
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const [canStartSession, setCanStartSession] = useState<boolean>();
  const invite = fragment.startsWith('invite=') ? fragment.slice('invite='.length) : undefined;
  const token = fragment === 'seat' ? storedGuestToken() : fragment;
  const isLobby = invite === undefined && !token;

  useEffect(() => {
    function followLink() {
      setFragment(window.location.hash.slice(1));
    }
    window.addEventListener('hashchange', followLink);
    return () => window.removeEventListener('hashchange', followLink);
  }, []);

  useEffect(() => {
    if (!isLobby) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch('/api/host-info', { signal: controller.signal });
        if (!response.ok) throw new Error('Host settings unavailable');
        const info = hostInfo.parse(await response.json());
        if (!controller.signal.aborted) setCanStartSession(info.canStartSession);
      } catch {
        if (!controller.signal.aborted) setError('The host could not load the lobby. Reload to try again.');
      }
    }
    void load();
    return () => controller.abort();
  }, [isLobby]);

  async function start(imported?: ReturnType<typeof importedSessionRequest.parse>) {
    setStarting(true);
    setError('');
    try {
      const response = await fetch('/api/inn-sessions', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(imported ?? {}),
      });
      if (!response.ok) throw new Error('Session creation failed');
      const created = innSessionStart.parse(await response.json());
      window.history.replaceState(null, '', sessionHref(created.gm));
      setFragment(created.gm);
    } catch {
      setError(imported ? 'The host could not start the imported session. Check the map and spawn choices.' :
        'The host could not start an inn session. Try again.');
    } finally {
      setStarting(false);
    }
  }

  return (
    <>
      <a href="/">Back to Project Atlas</a>
      {!window.isSecureContext && <p>This connection is unencrypted. Use it only on a trusted local network.</p>}
      {invite !== undefined ? <JoinInn key={invite} invite={invite} onJoin={() => setFragment('seat')} /> :
        token ? <LiveInn key={token} token={token} /> : (
        <section className="inn" aria-labelledby="inn-lobby">
          <h2 id="inn-lobby">Play the inn</h2>
          {canStartSession === false && <p>Open the invite link from your GM to join the session.</p>}
          {canStartSession && (
            <>
              <p>Start as GM and share seat links with the Scout, Guide, and table display.</p>
              <button type="button" onClick={() => void start()} disabled={starting}>
                {starting ? 'Starting…' : 'Start inn session'}
              </button>
              <InnMapImport starting={starting} onStart={request => void start(request)} />
            </>
          )}
          {canStartSession === undefined && !error && <p role="status">Loading lobby…</p>}
          {error && <p role="alert">{error}</p>}
        </section>
      )}
    </>
  );
}

function LiveInn({ token }: { token: string }) {
  const [view, setView] = useState<SessionView>();
  const [connection, setConnection] = useState('Connecting to the host…');
  const [connected, setConnected] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [floorChoice, setFloorChoice] = useState<{ actorFloor: string; floor: string }>();
  const [pending, setPending] = useState(() => readPending(token));
  const [sending, setSending] = useState(false);
  const [actionStatus, setActionStatus] = useState('');
  const [receiptCheck, setReceiptCheck] = useState(0);
  const [recovery, setRecovery] = useState<'failed' | 'missing'>();
  const [actorChoice, setActorChoice] = useState('');
  const [destinationChoice, setDestinationChoice] = useState('');
  const [routeState, setRouteState] = useState<{
    key: string;
    preview?: ReturnType<typeof innMovePreview.parse>;
    message?: string;
  }>();
  const [wallChoice, setWallChoice] = useState('stone-south');

  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    async function load() {
      try {
        const response = await fetch('/api/inn-session', {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
        });
        if (response.status === 401 && !controller.signal.aborted) {
          setView(undefined);
          setConnected(false);
          setConnection('This session link is unavailable.');
          savePending(token);
          setPending(undefined);
          setActionStatus('');
          return;
        }
        if (!response.ok) throw new Error('Session request failed');
        const latest = innSessionView.parse(await response.json());
        if (controller.signal.aborted) return;
        setView(current => {
          if (current?.viewVersion !== latest.viewVersion) return latest;
          if (current.rolls[0]?.id === latest.rolls[0]?.id) return current;
          return { ...current, rolls: latest.rolls };
        });
        setConnected(true);
        setConnection(`Connected as ${roleLabels[latest.role]}.`);
      } catch {
        if (controller.signal.aborted) return;
        setConnected(false);
        setConnection('Host unavailable. Reconnecting…');
      }
      timer = window.setTimeout(() => void load(), 1000);
    }
    void load();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [refresh, token]);

  useEffect(() => {
    if (!pending || !connected || sending) return;
    const controller = new AbortController();
    async function check(commandId: string) {
      setRecovery(undefined);
      setActionStatus('Checking action outcome…');
      try {
        const response = await fetch(`/api/inn-session/commands/${commandId}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
        });
        if (!response.ok) throw new Error('Receipt request failed');
        const status = innCommandStatusResponse.parse(await response.json());
        if (controller.signal.aborted) return;
        if (status.status === 'missing') {
          setRecovery('missing');
          setActionStatus('The host has no receipt for this action. You can retry it.');
          return;
        }
        savePending(token);
        setPending(undefined);
        setActionStatus(outcomes[status.result]);
      } catch {
        if (controller.signal.aborted) return;
        setRecovery('failed');
        setActionStatus('The host could not confirm this action. Check its outcome again.');
      }
    }
    void check(pending.commandId);
    return () => controller.abort();
  }, [connected, pending, receiptCheck, sending, token]);

  async function send(command: Command) {
    savePending(token, command);
    setPending(command);
    setSending(true);
    setRecovery(undefined);
    setActionStatus('Sending action…');
    try {
      const response = await fetch('/api/inn-session/commands', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(command),
        signal: AbortSignal.timeout(5000),
      });
      if (response.status >= 400 && response.status < 500) {
        savePending(token);
        setPending(undefined);
        setActionStatus('The host rejected this action.');
      } else {
        if (!response.ok) throw new Error('Command request failed');
        const { result } = innCommandResponse.parse(await response.json());
        savePending(token);
        setPending(undefined);
        setActionStatus(outcomes[result]);
      }
    } catch {
      setActionStatus('Waiting to check the action outcome.');
    } finally {
      setConnected(false);
      setRefresh(value => value + 1);
      setSending(false);
    }
  }

  function submit(intent: Intent, version = view?.viewVersion) {
    if (!view || pending || !connected) return;
    if (version !== view.viewVersion) return;
    void send({ ...intent, commandId: commandId(), viewVersion: version });
  }

  const actors = view?.scene.tokens.filter(item => view.movableTokenIds.includes(item.id)) ?? [];
  const actor = actors.find(item => item.id === actorChoice) ?? actors[0];
  const destinations = view?.scene.cells.filter(cell => cell.id !== actor?.cellId) ?? [];
  const destination = destinations.find(cell => cell.id === destinationChoice) ?? destinations[0];
  const walls = view?.scene.walls ?? [];
  const wall = walls.find(item => item.id === wallChoice) ?? walls[0];
  const actorFloor = view?.role === 'player'
    ? view.scene.cells.find(cell => cell.id === actor?.cellId)?.floorId ?? 'ground'
    : 'ground';
  const floor = floorChoice?.actorFloor === actorFloor ? floorChoice.floor : actorFloor;
  const canAct = connected && !pending;
  const canMove = canAct && (view?.role === 'gm' ||
    (!view?.combat.combatants.some(token => token.id === actor?.id && token.down) &&
      (!view?.encounter || view.encounter.activeActorId === actor?.id)));
  const version = view?.viewVersion;
  const actorId = actor?.id;
  const destinationId = destination?.id;
  const routeKey = JSON.stringify([version, actorId, destinationId]);
  const route = routeState?.key === routeKey ? routeState : undefined;
  const preview = route?.preview;
  const withinAllowance = preview && (preview.remaining === null || preview.cost <= preview.remaining);

  useEffect(() => {
    if (!canMove || !actorId || !destinationId || !version) return;
    const controller = new AbortController();
    async function loadRoute() {
      try {
        const response = await fetch('/api/inn-session/preview-move', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ viewVersion: version, actorId, destinationId }),
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
        });
        if (response.status === 409 || response.status === 422) {
          if (!controller.signal.aborted) setRouteState({
            key: routeKey, message: response.status === 422 ? 'No route available.' : 'The table changed. Updating route…',
          });
        } else {
          if (!response.ok) throw new Error('Route preview failed');
          const preview = innMovePreview.parse(await response.json());
          if (!controller.signal.aborted) setRouteState({ key: routeKey, preview });
        }
      } catch {
        if (!controller.signal.aborted) setRouteState({ key: routeKey, message: 'The host could not preview this route.' });
      }
    }
    void loadRoute();
    return () => controller.abort();
  }, [actorId, canMove, destinationId, routeKey, token, version]);

  function damageWall(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!wall) return;
    const damage = Number(new FormData(event.currentTarget).get('damage'));
    submit({ type: 'damage-wall', wallId: wall.id, damage });
  }

  return (
    <>
      <p role="status">{connection}</p>
      {view?.role === 'gm' && <InnSeats token={token} connected={connected} />}
      <InnMap title={view?.scene.gridSize ? 'Live map' : 'Live inn'} projection={view?.scene} floor={floor} setFloor={next => {
        setFloorChoice({ actorFloor, floor: next });
      }} />
      {view?.role === 'gm' && <InnMapEditor view={view} token={token} disabled={!canAct} onApply={submit}
        onHistory={action => submit({ type: action === 'undo' ? 'undo-map-edit' : 'redo-map-edit' })} />}
      {view?.role === 'gm' && <InnFog view={view} disabled={!canAct} submit={submit} />}
      {view?.role === 'gm' && <InnCombatProfiles view={view} disabled={!canAct} submit={submit} />}
      {view?.role === 'gm' && <InnNpcs view={view} disabled={!canAct} submit={submit} />}
      {view?.role === 'gm' && (
        <form className="map-controls" onSubmit={damageWall}>
          <label>Wall
            <select value={wall?.id ?? ''} onChange={event => setWallChoice(event.target.value)}>
              {walls.map(item => <option key={item.id} value={item.id}>{label(item.id)} · {item.stage}</option>)}
            </select>
          </label>
          <label>Damage <input name="damage" type="number" min="1" step="1" max="9007199254740991"
            defaultValue="30" required /></label>
          <button disabled={!canAct || !wall || wall.stage === 'destroyed'}>Damage wall</button>
        </form>
      )}
      {actor && (
        <form className="map-controls" onSubmit={event => {
          event.preventDefault();
          if (canMove && destination && preview && withinAllowance) {
            submit({ type: 'move', actorId: actor.id, destinationId: destination.id, routeProof: preview.routeProof });
          }
        }}>
          <label>Token
            <select value={actor.id} onChange={event => setActorChoice(event.target.value)}>
              {actors.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </label>
          <label>Destination
            <select value={destination?.id ?? ''} onChange={event => setDestinationChoice(event.target.value)}>
              {destinations.map(cell => (
                <option key={cell.id} value={cell.id}>{label(cell.id)} · {floorLabels[cell.floorId]}</option>
              ))}
            </select>
          </label>
          <button disabled={!canMove || !withinAllowance}>Move token</button>
          {canMove && destination && <p role="status">
            {preview ? (
              <>
                {preview.route.map(label).join(' → ')} · {preview.cost} ft
                {preview.remaining !== null && ` · ${preview.remaining} ft remaining this turn`}
                {!withinAllowance && ' · Beyond movement allowance'}
              </>
            ) : (route?.message ?? 'Checking route…')}
          </p>}
        </form>
      )}
      {actionStatus && <p role="status">{actionStatus}</p>}
      {pending && !sending && recovery === 'missing' && (
        <button type="button" onClick={() => void send(pending)} disabled={!connected}>Retry action</button>
      )}
      {pending && !sending && recovery === 'failed' && (
        <button type="button" onClick={() => setReceiptCheck(value => value + 1)} disabled={!connected}>
          Check action outcome
        </button>
      )}
      {view && <InnDice rolls={view.rolls} disabled={!canAct} onRoll={view.role === 'display' ? undefined :
        (notation, audience) => submit({ type: 'roll-dice', notation, audience })} />}
      {view && <InnEncounter view={view} disabled={!canAct} submit={submit} />}
      {view && <InnCombat view={view} disabled={!canAct} submit={submit} />}
    </>
  );
}

function label(id: string) {
  return id.split('-').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}
