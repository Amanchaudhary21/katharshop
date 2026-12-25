/* A stand-in for Cloudflare's D1 database, made of Node's built-in SQLite (node:sqlite).
   D1 is SQLite too, so d1-store.js's real SQL runs here in the tests. Only for the tests.
   It copies the small part of D1's API that d1-store.js uses: prepare().bind().first()/all()/run(), batch(). */
import { MediaFiles } from "../src/media-files.js";

let DatabaseSync = null;
try {
  ({ DatabaseSync } = await import("node:sqlite"));
} catch (e) { /* Node older than 22.13: the SQL tests are skipped */ }

export const sqliteAvailable = DatabaseSync !== null;

class Statement {
  constructor(sqlite, sql, args = []) {
    Object.assign(this, { sqlite, sql, args });
  }
  bind(...args) { return new Statement(this.sqlite, this.sql, args); }
  async first(column) {
    const row = this.sqlite.prepare(this.sql).get(...this.args);
    if (row === undefined) return null;
    return column ? row[column] : { ...row };
  }
  async all() {
    const results = this.sqlite.prepare(this.sql).all(...this.args).map(r => ({ ...r }));
    return { results, success: true, meta: { changes: 0 } };
  }
  async run() { return this.runNow(); }
  runNow() {
    const r = this.sqlite.prepare(this.sql).run(...this.args);
    return { results: [], success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  }
}

export function openD1() {
  const sqlite = new DatabaseSync(":memory:");
  return {
    prepare: sql => new Statement(sqlite, sql),
    /* D1 runs a batch as one transaction: all of it, or none of it, and one batch after the other */
    async batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const out = statements.map(s => s.runNow());
        sqlite.exec("COMMIT");
        return out;
      } catch (e) {
        sqlite.exec("ROLLBACK");
        throw e;
      }
    }
  };
}

/* the photos and videos (src/media-files.js) on Node's SQLite */
export function openFiles() {
  const sqlite = new DatabaseSync(":memory:");
  return new MediaFiles((sql, ...values) => sqlite.prepare(sql).all(...values.map(v => (v instanceof ArrayBuffer ? new Uint8Array(v) : v))));
}
