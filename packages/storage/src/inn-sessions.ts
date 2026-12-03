import type { DatabaseSync } from 'node:sqlite';
import type { Scene } from '../../domain/src/scene.ts';

export const innSeats = ['gm', 'scout', 'guide', 'display'] as const;
export type InnSeat = typeof innSeats[number];
type SeatRow = { sessionId: string; seat: InnSeat; scene: string };
type Receipt = { payloadHash: string; result: string };

export function openInnSessions(database: DatabaseSync) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS inn_session (
      id TEXT PRIMARY KEY,
      scene TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS inn_seat (
      token_hash TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES inn_session(id),
      seat TEXT NOT NULL CHECK (seat IN ('gm', 'scout', 'guide', 'display')),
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
  `);

  const insertSession = database.prepare('INSERT INTO inn_session VALUES (?, ?)');
  const insertSeat = database.prepare('INSERT INTO inn_seat VALUES (?, ?, ?)');
  const readSession = database.prepare(`
    SELECT id AS sessionId, seat, scene FROM inn_seat
    JOIN inn_session ON session_id = id WHERE token_hash = ?
  `);
  const readReceipt = database.prepare(`
    SELECT payload_hash AS payloadHash, result FROM inn_command_receipt
    WHERE session_id = ? AND seat = ? AND command_id = ?
  `);
  const insertReceipt = database.prepare('INSERT INTO inn_command_receipt VALUES (?, ?, ?, ?, ?)');
  const updateScene = database.prepare('UPDATE inn_session SET scene = ? WHERE id = ?');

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

  function view(tokenHash: string) {
    const row = readSession.get(tokenHash) as SeatRow | undefined;
    return row && { sessionId: row.sessionId, seat: row.seat, scene: JSON.parse(row.scene) as Scene };
  }

  return {
    create(sessionId: string, scene: Scene, tokenHashes: Record<InnSeat, string>) {
      transaction(() => {
        insertSession.run(sessionId, JSON.stringify(scene));
        for (const seat of innSeats) insertSeat.run(tokenHashes[seat], sessionId, seat);
      });
    },
    view,
    command(tokenHash: string, commandId: string, payloadHash: string,
      resolve: (seat: InnSeat, scene: Scene) => { result: string; scene?: Scene }) {
      return transaction(() => {
        const session = view(tokenHash);
        if (!session) return undefined;
        const { sessionId, seat, scene } = session;
        if (seat === 'display') return 'unavailable';
        const receipt = readReceipt.get(sessionId, seat, commandId) as Receipt | undefined;
        if (receipt) return receipt.payloadHash === payloadHash ? receipt.result : 'conflict';

        const resolved = resolve(seat, scene);
        if (resolved.scene) updateScene.run(JSON.stringify(resolved.scene), sessionId);
        insertReceipt.run(sessionId, seat, commandId, payloadHash, resolved.result);
        return resolved.result;
      });
    },
  };
}
