import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { openDatabase } from './index.ts';

test('file-based development storage opens in WAL mode', () => {
  const directory = mkdtempSync(join(tmpdir(), 'atlas-sqlite-'));
  try {
    using database = openDatabase(join(directory, 'atlas.sqlite'));
    expect(database.prepare('PRAGMA journal_mode').get()).toEqual({ journal_mode: 'wal' });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
