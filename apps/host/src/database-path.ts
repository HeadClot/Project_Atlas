import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function hostDatabasePath() {
  const configured = process.env.ATLAS_DB_PATH ?? fileURLToPath(new URL('../../../data/atlas-dev.sqlite', import.meta.url));
  return configured === ':memory:' ? configured : resolve(configured);
}
