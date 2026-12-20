import type { DB } from './db.ts';
import { badRequest } from './lib/http.ts';
import { MODULES } from './modules/index.ts';

export function wallPatEnabled(db: DB): boolean {
  return !!db.query("SELECT 1 FROM wall_enabled_features WHERE feature = 'pat'").get();
}

export function setWallPat(db: DB, enabled: boolean) {
  if (enabled) db.query("INSERT OR IGNORE INTO wall_enabled_features (feature) VALUES ('pat')").run();
  else db.query("DELETE FROM wall_enabled_features WHERE feature = 'pat'").run();
}

export function disabledTiles(db: DB): string[] {
  return db.query<{ module_id: string }, []>(
    'SELECT module_id FROM portal_disabled_modules ORDER BY module_id',
  ).all().map(row => row.module_id);
}

export function tileList(value: unknown): string[] {
  if (!Array.isArray(value) || new Set(value).size !== value.length ||
      value.some(id => typeof id !== 'string' || !MODULES.some(m => m.id === id))) {
    throw badRequest('Expected a list of distinct portal features.');
  }
  return [...value].sort();
}

/** Caller owns the transaction, including the stale edit check and audit. */
export function replaceDisabledTiles(db: DB, ids: string[]) {
  db.query('DELETE FROM portal_disabled_modules').run();
  const insert = db.query('INSERT INTO portal_disabled_modules (module_id) VALUES (?)');
  for (const id of ids) insert.run(id);
}
