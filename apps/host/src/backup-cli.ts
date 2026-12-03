import { createAtlasBackup, restoreAtlasBackup } from '../../../packages/storage/src/backup.ts';
import { hostDatabasePath } from './database-path.ts';

const [action, source, destination, ...extra] = process.argv.slice(2);
try {
  if (action === 'backup' && source && destination === undefined) {
    const snapshot = await createAtlasBackup(hostDatabasePath(), source);
    console.log(`Backed up ${snapshot.sessions} inn session(s) to ${snapshot.directory}`);
  } else if (action === 'restore' && source && destination && extra.length === 0) {
    const restored = await restoreAtlasBackup(source, destination);
    console.log(`Restored ${restored.sessions} inn session(s) to ${restored.databasePath}`);
    console.log('Stop the running host, set ATLAS_DB_PATH to this file, and start Atlas to use the restored copy.');
  } else {
    throw new Error('Usage: storage:backup <existing output directory> or storage:restore <backup directory> <new directory>');
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
