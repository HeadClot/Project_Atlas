import { innGuestAccess, innGuestSeat, innInvite, innSeatStatuses } from '@atlas/protocol';
import { useEffect, useState } from 'react';

type Seat = typeof innGuestSeat.options[number];
type Invite = ReturnType<typeof innInvite.parse>;
type Statuses = ReturnType<typeof innSeatStatuses.parse>;

const seatLabels = { scout: 'Scout player', guide: 'Guide player', display: 'Table display' };
const guestSessionKey = 'atlas.inn.guest';
const redemptionKey = 'atlas.inn.redemption';

export function storedGuestToken() {
  return sessionStorage.getItem(guestSessionKey) ?? '';
}

export function JoinInn({ invite, onJoin }: { invite: string; onJoin: () => void }) {
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState('');
  const [unavailable, setUnavailable] = useState(false);

  async function join() {
    setJoining(true);
    setError('');
    try {
      const previous = sessionStorage.getItem(redemptionKey);
      const prefix = `${invite}:`;
      const proof = previous?.startsWith(prefix) ? previous.slice(prefix.length) :
        Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
      sessionStorage.setItem(redemptionKey, prefix + proof);
      const response = await fetch('/api/inn-session/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ invite, proof }),
        signal: AbortSignal.timeout(5000),
      });
      if (window.location.hash !== `#invite=${invite}`) return;
      if (response.status === 404 || response.status === 400) {
        sessionStorage.removeItem(redemptionKey);
        setUnavailable(true);
        setError('This invite is unavailable. Ask the GM for a new link.');
        return;
      }
      if (!response.ok) throw new Error('Join request failed');
      const { accessToken } = innGuestAccess.parse(await response.json());
      if (window.location.hash !== `#invite=${invite}`) return;
      sessionStorage.setItem(guestSessionKey, accessToken);
      window.history.replaceState(null, '', '/inn#seat');
      sessionStorage.removeItem(redemptionKey);
      onJoin();
    } catch {
      setError('The host could not confirm your seat. Try joining again.');
    } finally {
      setJoining(false);
    }
  }

  return (
    <section className="inn" aria-labelledby="inn-join">
      <h2 id="inn-join">Join the inn</h2>
      <p>Accept your invite to use this seat in this tab.</p>
      <button type="button" onClick={() => void join()} disabled={joining || unavailable}>
        {joining ? 'Joining…' : 'Join session'}
      </button>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

export function InnSeats({ token, connected }: { token: string; connected: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const [statuses, setStatuses] = useState<Statuses>();
  const [invites, setInvites] = useState<Partial<Record<Seat, Invite>>>({});
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [readError, setReadError] = useState(false);

  useEffect(() => {
    if (!expanded || !connected || pending) return;
    const controller = new AbortController();
    let timer: number | undefined;
    async function load() {
      try {
        const response = await fetch('/api/inn-session/seats', {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
        });
        if (!response.ok) throw new Error('Seat request failed');
        const seats = innSeatStatuses.parse(await response.json());
        if (controller.signal.aborted) return;
        setStatuses(seats);
        setReadError(false);
      } catch {
        if (controller.signal.aborted) return;
        setReadError(true);
      }
      timer = window.setTimeout(() => void load(), 1500);
    }
    void load();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [connected, expanded, pending, token]);

  async function changeSeat(seat: Seat, action: 'invite' | 'revoke') {
    setPending(true);
    setFeedback('');
    try {
      const endpoint = `/api/inn-session/seats/${seat}`;
      const response = await fetch(action === 'invite' ? `${endpoint}/invite` : endpoint, {
        method: action === 'invite' ? 'POST' : 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new Error('Seat operation failed');
      const invite = action === 'invite' ? innInvite.parse(await response.json()) : undefined;
      setInvites(previous => ({ ...previous, [seat]: invite }));
      setFeedback(invite ? `Invite created for ${seatLabels[seat]}.` : `Access revoked for ${seatLabels[seat]}.`);
    } catch {
      setFeedback('The host could not confirm the seat change.');
    } finally {
      setPending(false);
    }
  }

  return (
    <details className="seat-links" onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary>Manage seats</summary>
      <p>Invites expire after 15 minutes. When a replacement joins, the previous connection loses access.</p>
      {readError && <p role="status">Seat status is temporarily unavailable.</p>}
      <ul>
        {innGuestSeat.options.map(seat => {
          const invite = invites[seat];
          const status = statuses?.[seat];
          const currentInvite = invite && status?.inviteExpiresAt === invite.expiresAt ? invite : undefined;
          return (
            <li key={seat}>
              <div className="seat-controls">
                <span>{seatLabels[seat]}{status && (status.active ? ' · Access active' : ' · No access')}</span>
                <button type="button" disabled={!connected || pending}
                  onClick={() => void changeSeat(seat, 'invite')}>{`Invite ${seatLabels[seat]}`}</button>
                <button type="button" disabled={!connected || pending || (!status?.active && !status?.inviteExpiresAt)}
                  onClick={() => void changeSeat(seat, 'revoke')}>{`Revoke ${seatLabels[seat]}`}</button>
                {currentInvite && (
                  <a href={`${currentInvite.origin ?? ''}/inn#invite=${currentInvite.invite}`}
                    target="_blank" rel="noopener noreferrer">
                    {`${seatLabels[seat]} invite link`}
                  </a>
                )}
                {!currentInvite && status?.inviteExpiresAt && <span>Invite pending</span>}
              </div>
            </li>
          );
        })}
      </ul>
      {feedback && <p role="status">{feedback}</p>}
    </details>
  );
}
