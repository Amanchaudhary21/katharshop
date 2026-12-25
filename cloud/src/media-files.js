/* ==================================================================
   media-files.js - Keeps the products' photos and videos, cut into parts of 1 MB (a database row can't be bigger than 2 MB).
   media.js runs it at Cloudflare on the object's own free SQLite storage (5 GB); the tests run it on Node's SQLite.
   sql(text, ...values) runs one SQL command and gives its rows.
   ================================================================== */
export const PART = 1024 * 1024; // every part except the last has exactly this size (also in public/js/pages/sell.js)

export class MediaFiles {
  constructor(sql) {
    this.sql = sql;
    sql(`CREATE TABLE IF NOT EXISTS parts (
      id TEXT NOT NULL, n INTEGER NOT NULL, count INTEGER NOT NULL, type TEXT NOT NULL,
      created INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (id, n))`);
  }

  /** saves part n (0, 1, 2 ...) of a file that has "count" parts */
  save(id, n, count, type, data, now) {
    this.sql("INSERT OR REPLACE INTO parts (id, n, count, type, created, data) VALUES (?, ?, ?, ?, ?, ?)", id, n, count, type, now, data);
  }

  /** {type, size} of a file, or null if it is not there or has not arrived completely */
  info(id) {
    const [f] = this.sql("SELECT COUNT(*) AS here, MAX(count) AS count, MAX(type) AS type, SUM(LENGTH(data)) AS size FROM parts WHERE id = ?", id);
    return f.here && f.here === f.count ? { type: f.type, size: f.size } : null;
  }

  /** the same, with the bytes of part n (null when the file has no such part) */
  read(id, n) {
    const info = this.info(id);
    if (!info) return null;
    const [part] = this.sql("SELECT data FROM parts WHERE id = ? AND n = ?", id, n);
    return { ...info, data: part ? part.data : null };
  }

  /** deletes the files that no product uses and that were sent before this time (newer ones may still be on the Sell page) */
  clean(used, before) {
    const keep = new Set(used);
    for (const { id } of this.sql("SELECT id FROM parts GROUP BY id HAVING MAX(created) < ?", before))
      if (!keep.has(id)) this.sql("DELETE FROM parts WHERE id = ?", id);
  }
}
