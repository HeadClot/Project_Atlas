import { createHash } from 'node:crypto';
import {
  appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { projectScene } from '../../simulation/src/project.ts';
import { resolveScene } from '../../simulation/src/resolve.ts';
import { createInn } from '../../test-fixtures/src/inn.ts';
import { createAtlasBackup, restoreAtlasBackup } from './backup.ts';
import { openDatabase } from './index.ts';
import { openInnSessions } from './inn-sessions.ts';

test('the backup captures committed WAL data, guest seats and receipts while the live host continues', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'atlas-backup-'));
  try {
    const livePath = join(directory, 'atlas-live.sqlite');
    using live = openDatabase(livePath);
    const sessions = openInnSessions(live);
    sessions.create('inn', createInn(), 'gm-hash');
    sessions.issueInvite('gm-hash', 'scout', 'scout-invite-hash', 2000);
    expect(sessions.redeemInvite('scout-invite-hash', 'scout-hash', 1000)).toBe(true);
    sessions.issueInvite('gm-hash', 'guide', 'guide-invite-hash', 2000);
    expect(sessions.command('gm-hash', 'wall-command', 'wall-hash', (_seat, scene) => {
      const result = resolveScene(scene, { role: 'gm' }, {
        type: 'damage-wall', wallId: 'stone-south', damage: 30, expectedRevision: scene.revision,
      });
      if (!result.ok) throw new Error('Expected fixture wall to break');
      return { result: 'applied', scene: result.scene };
    })).toBe('applied');
    const roll = {
      id: 'roll', audience: 'self' as const, rolledAt: 1200,
      breakdown: { notation: '1d6', faces: [4], total: 4, modifier: 0 },
    };
    expect(sessions.command('scout-hash', 'roll-command', 'roll-hash', () => ({ result: 'applied', roll })))
      .toBe('applied');
    expect(statSync(`${livePath}-wal`).size).toBeGreaterThan(32);

    const snapshot = await createAtlasBackup(livePath, directory);
    expect(snapshot.sessions).toBe(1);
    expect(readdirSync(snapshot.directory).sort()).toEqual(['atlas.sqlite', 'manifest.json']);
    sessions.revokeSeat('gm-hash', 'scout');
    sessions.revokeSeat('gm-hash', 'guide');
    expect(sessions.view('scout-hash')).toBeUndefined();

    const restored = await restoreAtlasBackup(snapshot.directory, join(directory, 'restored'));
    expect(restored.sessions).toBe(1);
    using restoredDb = openDatabase(restored.databasePath);
    const restoredSessions = openInnSessions(restoredDb);
    const scout = restoredSessions.view('scout-hash');
    expect(scout?.seat).toBe('scout');
    expect(projectScene(scout!.scene, { role: 'player', userId: 'player-one' }).tokens.map(token => token.id))
      .toEqual(['scout', 'sentry']);
    expect(restoredSessions.redeemInvite('guide-invite-hash', 'guide-hash', 1500)).toBe(true);
    expect(restoredSessions.commandStatus('gm-hash', 'wall-command')).toEqual({ result: 'applied' });
    expect(restoredSessions.rolls('inn', 'scout', 'scout-hash')).toEqual([{
      id: roll.id, audience: 'self', seat: 'scout', rolledAt: roll.rolledAt, ...roll.breakdown,
    }]);
    expect(restoredSessions.rolls('inn', 'gm', 'gm-hash')).toEqual([]);
    expect(restoredSessions.command('gm-hash', 'wall-command', 'wall-hash', () => {
      throw new Error('A restored receipt should prevent command replay');
    })).toBe('applied');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('restore rejects corrupt or incompatible snapshots and preserves an existing destination', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'atlas-restore-'));
  try {
    const livePath = join(directory, 'live.sqlite');
    {
      using live = openDatabase(livePath);
      openInnSessions(live);
      live.exec('DROP TABLE inn_map_event; DROP TABLE inn_roll');
    }
    const snapshot = await createAtlasBackup(livePath, directory);
    const older = await restoreAtlasBackup(snapshot.directory, join(directory, 'restored-before-dice'));
    {
      using restored = openDatabase(older.databasePath);
      expect(openInnSessions(restored).rolls('unknown', 'gm', 'gm-hash')).toEqual([]);
    }
    const occupied = join(directory, 'occupied');
    mkdirSync(occupied);
    writeFileSync(join(occupied, 'atlas.sqlite'), 'original');
    await expect(restoreAtlasBackup(snapshot.directory, occupied)).rejects.toThrow('EEXIST');
    expect(readFileSync(join(occupied, 'atlas.sqlite'), 'utf8')).toBe('original');

    const backupDatabase = join(snapshot.directory, 'atlas.sqlite');
    const badTarget = join(directory, 'invalid');
    appendFileSync(backupDatabase, 'corrupt');
    await expect(restoreAtlasBackup(snapshot.directory, badTarget)).rejects.toThrow('checksum');
    expect(existsSync(badTarget)).toBe(false);

    const foreignPath = join(directory, 'foreign.sqlite');
    {
      using foreign = openDatabase(foreignPath);
      foreign.exec('CREATE TABLE unrelated (value TEXT NOT NULL)');
      foreign.exec('PRAGMA journal_mode = DELETE');
    }
    const foreignData = readFileSync(foreignPath);
    writeFileSync(backupDatabase, foreignData);
    writeFileSync(join(snapshot.directory, 'manifest.json'), JSON.stringify({
      format: 'atlas-sqlite-backup-v1', sha256: createHash('sha256').update(foreignData).digest('hex'),
    }));
    await expect(restoreAtlasBackup(snapshot.directory, badTarget)).rejects.toThrow('Unsupported Atlas database schema');
    expect(existsSync(badTarget)).toBe(false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('legacy rolls migrate in place without exposing private history to a replacement guest', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'atlas-roll-migration-'));
  const path = join(directory, 'atlas.sqlite');
  const breakdown = { notation: '1d6', faces: [4], total: 4, modifier: 0 };
  try {
    {
      using database = openDatabase(path);
      const sessions = openInnSessions(database);
      sessions.create('inn', createInn(), 'gm-hash');
      sessions.issueInvite('gm-hash', 'scout', 'first-invite', 2000);
      expect(sessions.redeemInvite('first-invite', 'first-scout', 1000)).toBe(true);
      for (const [id, token, audience] of [
        ['public', 'first-scout', 'table'],
        ['private', 'first-scout', 'self'],
        ['shared-with-gm', 'first-scout', 'gm'],
        ['gm-private', 'gm-hash', 'self'],
      ] as const) {
        expect(sessions.command(token, id, id, () => ({
          result: 'applied', roll: { id, audience, rolledAt: 1200, breakdown },
        }))).toBe('applied');
      }
      sessions.revokeSeat('gm-hash', 'scout');
      sessions.issueInvite('gm-hash', 'scout', 'next-invite', 2000);
      expect(sessions.redeemInvite('next-invite', 'next-scout', 1000)).toBe(true);
      database.exec('ALTER TABLE inn_roll DROP COLUMN roller_token_hash');
    }

    {
      using database = openDatabase(path);
      const sessions = openInnSessions(database);
      expect(sessions.view('gm-hash')?.sessionId).toBe('inn');
      expect(sessions.rolls('inn', 'gm', 'gm-hash').map(roll => roll.id)).toEqual(['gm-private', 'shared-with-gm', 'public']);
      expect(sessions.rolls('inn', 'scout', 'next-scout').map(roll => roll.id)).toEqual(['public']);
      expect(sessions.commandStatus('next-scout', 'private')).toEqual({ result: 'applied' });
      expect(database.prepare('SELECT count(*) AS count FROM inn_roll').get()?.count).toBe(4);
      expect(sessions.command('next-scout', 'new', 'new', () => ({
        result: 'applied', roll: { id: 'new', audience: 'self', rolledAt: 1300, breakdown },
      }))).toBe('applied');
    }

    const snapshot = await createAtlasBackup(path, directory);
    const restored = await restoreAtlasBackup(snapshot.directory, join(directory, 'restored'));
    using database = openDatabase(restored.databasePath);
    expect(openInnSessions(database).rolls('inn', 'scout', 'next-scout').map(roll => roll.id)).toEqual(['new', 'public']);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
