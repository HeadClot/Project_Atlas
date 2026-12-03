import type { DatabaseSync } from 'node:sqlite';
import type { RollAudience } from '../../domain/src/roll.ts';
import type { Scene } from '../../domain/src/scene.ts';
import type { MapEvent } from '../../map-authoring/src/history.ts';
import type { RollBreakdown } from '../../rules-sdk/src/dice.ts';

export const innSeats = ['gm', 'scout', 'guide', 'display'] as const;
export type InnSeat = typeof innSeats[number];
type GuestSeat = Exclude<InnSeat, 'gm'>;
type SeatRow = { sessionId: string; seat: InnSeat; scene: string };
type Receipt = { payloadHash: string; result: string };
type InviteRow = { sessionId: string; seat: GuestSeat; expiresAt: number; redeemed: number; tokenHash: string; active: number };
type RollEvent = {
  id: string;
  audience: RollAudience;
  rolledAt: number;
  breakdown: RollBreakdown;
};
type RollRow = Omit<RollEvent, 'breakdown'> & { seat: Exclude<InnSeat, 'display'>; breakdown: string };

const createRollTable = `
  CREATE TABLE IF NOT EXISTS inn_roll (
    sequence INTEGER PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    session_id TEXT NOT NULL,
    seat TEXT NOT NULL CHECK (seat IN ('gm', 'scout', 'guide')),
    command_id TEXT NOT NULL,
    roller_token_hash TEXT NOT NULL,
    audience TEXT NOT NULL CHECK (audience IN ('table', 'gm', 'self')),
    rolled_at INTEGER NOT NULL,
    breakdown TEXT NOT NULL,
    FOREIGN KEY (session_id, seat, command_id) REFERENCES inn_command_receipt(session_id, seat, command_id),
    UNIQUE (session_id, seat, command_id)
  ) STRICT;
`;

export function openInnSessions(database: DatabaseSync, prepareScene?: (scene: Scene, previous?: Scene) => Scene) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS inn_session (
      id TEXT PRIMARY KEY,
      scene TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS inn_seat (
      token_hash TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES inn_session(id),
      seat TEXT NOT NULL CHECK (seat IN ('gm', 'scout', 'guide', 'display')),
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
      UNIQUE (session_id, seat)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS inn_command_receipt (
      session_id TEXT NOT NULL,
      seat TEXT NOT NULL,
      command_id TEXT NOT NULL,
      payload_hash TEXT NOT NULL,
      result TEXT NOT NULL,
      FOREIGN KEY (session_id, seat) REFERENCES inn_seat(session_id, seat),
      PRIMARY KEY (session_id, seat, command_id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS inn_invite (
      session_id TEXT NOT NULL,
      seat TEXT NOT NULL CHECK (seat IN ('scout', 'guide', 'display')),
      invite_hash TEXT NOT NULL UNIQUE,
      expires_at INTEGER NOT NULL,
      redeemed INTEGER NOT NULL DEFAULT 0 CHECK (redeemed IN (0, 1)),
      FOREIGN KEY (session_id, seat) REFERENCES inn_seat(session_id, seat),
      PRIMARY KEY (session_id, seat)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS inn_map_event (
      sequence INTEGER PRIMARY KEY,
      session_id TEXT NOT NULL,
      seat TEXT NOT NULL CHECK (seat = 'gm'),
      command_id TEXT NOT NULL,
      payload TEXT NOT NULL,
      FOREIGN KEY (session_id, seat, command_id) REFERENCES inn_command_receipt(session_id, seat, command_id),
      UNIQUE (session_id, command_id)
    ) STRICT;
  `);

  function transaction<T>(work: () => T): T {
    database.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      database.exec('COMMIT');
      return result;
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }

  transaction(() => {
    const columns = database.prepare('PRAGMA table_info(inn_seat)').all();
    if (!columns.some(column => column.name === 'active')) {
      database.exec('ALTER TABLE inn_seat ADD COLUMN active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))');
    }
    database.exec(createRollTable);
    if (!database.prepare('PRAGMA table_info(inn_roll)').all().some(column => column.name === 'roller_token_hash')) {
      // The GM credential is stable. Legacy guest rolls could predate a seat handoff.
      // An empty hash keeps those rolls from being attributed to the current guest.
      database.exec(`
        ALTER TABLE inn_roll RENAME TO inn_roll_legacy;
        ${createRollTable}
        INSERT INTO inn_roll (
          sequence, id, session_id, seat, command_id, roller_token_hash, audience, rolled_at, breakdown
        )
        SELECT r.sequence, r.id, r.session_id, r.seat, r.command_id, COALESCE(gm.token_hash, ''),
          r.audience, r.rolled_at, r.breakdown
        FROM inn_roll_legacy r
        LEFT JOIN inn_seat gm ON gm.session_id = r.session_id AND gm.seat = 'gm' AND r.seat = 'gm';
        DROP TABLE inn_roll_legacy;
      `);
    }
    database.exec('CREATE INDEX IF NOT EXISTS inn_roll_session_sequence ON inn_roll(session_id, sequence DESC)');
  });

  const insertSession = database.prepare('INSERT INTO inn_session VALUES (?, ?)');
  const insertSeat = database.prepare('INSERT INTO inn_seat (token_hash, session_id, seat, active) VALUES (?, ?, ?, ?)');
  const readSession = database.prepare(`
    SELECT id AS sessionId, seat, scene FROM inn_seat
    JOIN inn_session ON session_id = id WHERE token_hash = ? AND active = 1
  `);
  const readGmSession = database.prepare(`
    SELECT session_id AS sessionId FROM inn_seat WHERE token_hash = ? AND seat = 'gm' AND active = 1
  `);
  const readCommandStatus = database.prepare(`
    SELECT receipt.result FROM inn_seat seat
    LEFT JOIN inn_command_receipt receipt ON receipt.session_id = seat.session_id
      AND receipt.seat = seat.seat AND receipt.command_id = ?
    WHERE seat.token_hash = ? AND seat.active = 1
  `);
  const readGuests = database.prepare(`
    SELECT s.seat, s.active, i.expires_at AS inviteExpiresAt FROM inn_seat s
    LEFT JOIN inn_invite i ON s.session_id = i.session_id AND s.seat = i.seat
      AND i.redeemed = 0 AND i.expires_at > ?
    WHERE s.session_id = ? AND s.seat != 'gm'
  `);
  const writeInvite = database.prepare(`
    INSERT INTO inn_invite (session_id, seat, invite_hash, expires_at) VALUES (?, ?, ?, ?)
    ON CONFLICT (session_id, seat) DO UPDATE SET
      invite_hash = excluded.invite_hash, expires_at = excluded.expires_at, redeemed = 0
  `);
  const readInvite = database.prepare(`
    SELECT i.session_id AS sessionId, i.seat, i.expires_at AS expiresAt, i.redeemed, s.token_hash AS tokenHash, s.active
    FROM inn_invite i JOIN inn_seat s ON s.session_id = i.session_id AND s.seat = i.seat
    WHERE i.invite_hash = ?
  `);
  const tokenExists = database.prepare('SELECT 1 FROM inn_seat WHERE token_hash = ?');
  const activateSeat = database.prepare('UPDATE inn_seat SET token_hash = ?, active = 1 WHERE session_id = ? AND seat = ?');
  const deactivateSeat = database.prepare('UPDATE inn_seat SET active = 0 WHERE session_id = ? AND seat = ?');
  const markRedeemed = database.prepare('UPDATE inn_invite SET redeemed = 1 WHERE invite_hash = ?');
  const deleteInvite = database.prepare('DELETE FROM inn_invite WHERE session_id = ? AND seat = ?');
  const readReceipt = database.prepare(`
    SELECT payload_hash AS payloadHash, result FROM inn_command_receipt
    WHERE session_id = ? AND seat = ? AND command_id = ?
  `);
  const insertReceipt = database.prepare('INSERT INTO inn_command_receipt VALUES (?, ?, ?, ?, ?)');
  const updateScene = database.prepare('UPDATE inn_session SET scene = ? WHERE id = ?');
  const insertRoll = database.prepare(`
    INSERT INTO inn_roll (id, session_id, seat, command_id, roller_token_hash, audience, rolled_at, breakdown)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const visibleRolls = database.prepare(`
    SELECT id, seat, audience, rolled_at AS rolledAt, breakdown
    FROM inn_roll
    WHERE session_id = ? AND (audience = 'table' OR roller_token_hash = ? OR (? = 'gm' AND audience = 'gm'))
    ORDER BY sequence DESC LIMIT 25
  `);
  const readMapEvent = database.prepare('SELECT payload FROM inn_map_event WHERE session_id = ? AND command_id = ?');
  const writeMapEvent = database.prepare('INSERT INTO inn_map_event (session_id, seat, command_id, payload) VALUES (?, ?, ?, ?)');

  function view(tokenHash: string) {
    const row = readSession.get(tokenHash) as SeatRow | undefined;
    return row && { sessionId: row.sessionId, seat: row.seat, scene: JSON.parse(row.scene) as Scene };
  }

  function gmSessionId(tokenHash: string) {
    return (readGmSession.get(tokenHash) as { sessionId: string } | undefined)?.sessionId;
  }

  return {
    create(sessionId: string, scene: Scene, gmTokenHash: string) {
      transaction(() => {
        insertSession.run(sessionId, JSON.stringify(prepareScene?.(scene) ?? scene));
        for (const seat of innSeats) {
          insertSeat.run(seat === 'gm' ? gmTokenHash : `${sessionId}:${seat}`, sessionId, seat, seat === 'gm' ? 1 : 0);
        }
      });
    },
    guestStatuses(gmTokenHash: string, now: number) {
      const sessionId = gmSessionId(gmTokenHash);
      if (!sessionId) return undefined;
      const guests = readGuests.all(now, sessionId) as { seat: GuestSeat; active: number; inviteExpiresAt: number | null }[];
      return Object.fromEntries(guests.map(({ seat, active, inviteExpiresAt }) =>
        [seat, { active: active === 1, inviteExpiresAt }]));
    },
    issueInvite(gmTokenHash: string, seat: GuestSeat, inviteHash: string, expiresAt: number) {
      const sessionId = gmSessionId(gmTokenHash);
      if (!sessionId) return false;
      writeInvite.run(sessionId, seat, inviteHash, expiresAt);
      return true;
    },
    redeemInvite(inviteHash: string, accessTokenHash: string, now: number) {
      return transaction(() => {
        const invite = readInvite.get(inviteHash) as InviteRow | undefined;
        if (!invite) return false;
        if (invite.redeemed) return invite.active === 1 && invite.tokenHash === accessTokenHash;
        if (invite.expiresAt <= now || tokenExists.get(accessTokenHash)) return false;
        activateSeat.run(accessTokenHash, invite.sessionId, invite.seat);
        markRedeemed.run(inviteHash);
        return true;
      });
    },
    revokeSeat(gmTokenHash: string, seat: GuestSeat) {
      return transaction(() => {
        const sessionId = gmSessionId(gmTokenHash);
        if (!sessionId) return false;
        deactivateSeat.run(sessionId, seat);
        deleteInvite.run(sessionId, seat);
        return true;
      });
    },
    view,
    rolls(sessionId: string, seat: InnSeat, tokenHash: string) {
      return (visibleRolls.all(sessionId, tokenHash, seat) as RollRow[]).map(({ breakdown, ...roll }) => ({
        ...roll, ...JSON.parse(breakdown) as RollBreakdown,
      }));
    },
    commandStatus(tokenHash: string, commandId: string) {
      return readCommandStatus.get(commandId, tokenHash) as { result: string | null } | undefined;
    },
    command(tokenHash: string, commandId: string, payloadHash: string,
      resolve: (seat: InnSeat, scene: Scene, readEdit: (id: string) => MapEvent | undefined) => {
        result: string; scene?: Scene; roll?: RollEvent; mapEvent?: MapEvent;
      }) {
      return transaction(() => {
        const session = view(tokenHash);
        if (!session) return undefined;
        const { sessionId, seat, scene } = session;
        if (seat === 'display') return 'unavailable';
        const receipt = readReceipt.get(sessionId, seat, commandId) as Receipt | undefined;
        if (receipt) return receipt.payloadHash === payloadHash ? receipt.result : 'conflict';

        const resolved = resolve(seat, scene, id => {
          const row = readMapEvent.get(sessionId, id) as { payload: string } | undefined;
          return row && JSON.parse(row.payload) as MapEvent;
        });
        if (resolved.scene) {
          updateScene.run(JSON.stringify(prepareScene?.(resolved.scene, scene) ?? resolved.scene), sessionId);
        }
        insertReceipt.run(sessionId, seat, commandId, payloadHash, resolved.result);
        if (resolved.mapEvent) writeMapEvent.run(sessionId, seat, commandId, JSON.stringify(resolved.mapEvent));
        if (resolved.roll) {
          const { id, audience, rolledAt, breakdown } = resolved.roll;
          insertRoll.run(id, sessionId, seat, commandId, tokenHash, audience, rolledAt, JSON.stringify(breakdown));
        }
        return resolved.result;
      });
    },
  };
}
