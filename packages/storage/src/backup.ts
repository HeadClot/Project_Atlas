import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync, createReadStream, createWriteStream, fsyncSync, lstatSync, mkdirSync, mkdtempSync,
  openSync, readFileSync, renameSync, rmdirSync, rmSync, writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { pipeline } from 'node:stream/promises';
import { isDeepStrictEqual } from 'node:util';
import { openInnSessions } from './inn-sessions.ts';

const databaseName = 'atlas.sqlite';
const manifestName = 'manifest.json';
const manifestFormat = 'atlas-sqlite-backup-v1';

function syncPath(path: string, flags: 'r' | 'r+') {
  const fd = openSync(path, flags);
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function syncDirectory(path: string) {
  if (process.platform !== 'win32') syncPath(path, 'r');
}

async function checksum(path: string) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

function schema(database: DatabaseSync) {
  const objects = database.prepare(`
    SELECT name, type FROM sqlite_schema WHERE name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name
  `).all();
  const strict = database.prepare(`
    SELECT name, strict FROM pragma_table_list WHERE schema = 'main' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'
    ORDER BY name
  `).all();
  const columns = database.prepare('SELECT * FROM pragma_table_xinfo(?)');
  const foreignKeys = database.prepare('SELECT * FROM pragma_foreign_key_list(?)');
  const indexes = database.prepare('SELECT * FROM pragma_index_list(?)');
  const indexFields = database.prepare('SELECT * FROM pragma_index_xinfo(?)');
  const tables = objects.filter(item => item.type === 'table').map(({ name }) => {
    const table = String(name);
    return {
      columns: columns.all(table),
      foreignKeys: foreignKeys.all(table),
      indexes: indexes.all(table).map(index => ({ ...index, fields: indexFields.all(String(index.name)) })),
    };
  });
  return { objects, strict, tables };
}

function inspectDatabase(path: string) {
  using database = new DatabaseSync(path, { readOnly: true });
  database.exec('PRAGMA trusted_schema = OFF');
  if (database.prepare('PRAGMA journal_mode').get()?.journal_mode !== 'delete') {
    throw new Error('Atlas backups must contain a standalone SQLite snapshot');
  }
  const integrity = database.prepare('PRAGMA integrity_check').all();
  if (integrity.length !== 1 || integrity[0]?.integrity_check !== 'ok') {
    throw new Error('Atlas backup failed the SQLite integrity check');
  }
  using expected = new DatabaseSync(':memory:');
  openInnSessions(expected);
  const sourceSchema = schema(database);
  const supported = [schema(expected)];
  // Earlier version 1 backups predate map events and dice, in that order.
  for (const table of ['inn_map_event', 'inn_roll']) {
    expected.exec(`DROP TABLE ${table}`);
    supported.push(schema(expected));
  }
  if (!supported.some(candidate => isDeepStrictEqual(sourceSchema, candidate))) {
    throw new Error('Unsupported Atlas database schema. Open the source in this version of Atlas before backing it up');
  }
  if (database.prepare('PRAGMA foreign_key_check').get()) {
    throw new Error('Atlas backup contains inconsistent session references');
  }
  if (database.prepare('SELECT 1 FROM inn_session WHERE json_valid(scene) = 0 LIMIT 1').get()) {
    throw new Error('Atlas backup contains unreadable scene state');
  }
  return Number(database.prepare('SELECT count(*) AS count FROM inn_session').get()?.count);
}

function readManifest(directory: string) {
  if (!lstatSync(directory).isDirectory()) throw new Error('Select an Atlas backup directory');
  const path = join(directory, manifestName);
  const manifestFile = lstatSync(path);
  if (!manifestFile.isFile() || !lstatSync(join(directory, databaseName)).isFile()) {
    throw new Error('Atlas expects atlas.sqlite and manifest.json to be regular files');
  }
  if (manifestFile.size > 4096) throw new Error('Atlas backup manifest is too large');
  const manifest: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!manifest || typeof manifest !== 'object' || !('format' in manifest) || manifest.format !== manifestFormat ||
      !('sha256' in manifest) || typeof manifest.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(manifest.sha256)) {
    throw new Error('Unsupported or invalid Atlas backup manifest');
  }
  return manifest.sha256;
}

function removeSnapshot(path: string) {
  for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(path + suffix, { force: true });
}

export async function createAtlasBackup(sourcePath: string, outputDirectory: string) {
  if (sourcePath === ':memory:') throw new Error('Backup requires a file-backed Atlas database');
  const parent = resolve(outputDirectory);
  const createdAt = new Date().toISOString();
  const destination = join(parent, `atlas-${createdAt.replaceAll(':', '-')}-${randomUUID()}`);
  const staging = mkdtempSync(join(parent, '.atlas-backup-'));
  const databasePath = join(staging, databaseName);
  const manifestPath = join(staging, manifestName);
  let published = false;
  try {
    {
      using source = new DatabaseSync(sourcePath, { readOnly: true });
      await backup(source, databasePath);
    }
    {
      using snapshot = new DatabaseSync(databasePath);
      if (snapshot.prepare('PRAGMA journal_mode = DELETE').get()?.journal_mode !== 'delete') {
        throw new Error('Could not finalize a standalone Atlas SQLite snapshot');
      }
    }
    const sessions = inspectDatabase(databasePath);
    const sha256 = await checksum(databasePath);
    writeFileSync(manifestPath, JSON.stringify({ format: manifestFormat, createdAt, sha256 }, null, 2) + '\n',
      { flag: 'wx', mode: 0o600 });
    syncPath(databasePath, 'r+');
    syncPath(manifestPath, 'r+');
    syncDirectory(staging);
    renameSync(staging, destination);
    published = true;
    syncDirectory(parent);
    return { directory: destination, sessions };
  } finally {
    if (!published) {
      removeSnapshot(databasePath);
      rmSync(manifestPath, { force: true });
      rmdirSync(staging);
    }
  }
}

export async function restoreAtlasBackup(backupDirectory: string, newDirectory: string) {
  const source = resolve(backupDirectory);
  const sha256 = readManifest(source);
  const destination = resolve(newDirectory);
  mkdirSync(destination, { mode: 0o700 });
  const staging = join(destination, '.atlas-restore.partial');
  const databasePath = join(destination, databaseName);
  let published = false;
  try {
    await pipeline(createReadStream(join(source, databaseName)), createWriteStream(staging, { flags: 'wx', mode: 0o600 }));
    if (await checksum(staging) !== sha256) throw new Error('Atlas backup checksum did not match');
    const sessions = inspectDatabase(staging);
    syncPath(staging, 'r+');
    renameSync(staging, databasePath);
    published = true;
    syncDirectory(destination);
    syncDirectory(dirname(destination));
    return { databasePath, sessions };
  } finally {
    if (!published) {
      removeSnapshot(staging);
      rmdirSync(destination);
    }
  }
}
