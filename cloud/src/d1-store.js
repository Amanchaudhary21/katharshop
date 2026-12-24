/* ==================================================================
   d1-store.js - Keeps the shop's data in Cloudflare D1, the free online database (it is SQLite).
   api.js asks this file to save, find and delete things; this is the only file that has SQL.

   The tables (made by setUp() the first time the server runs, nothing to do by hand):

     products        every product in the shop: the ones the owner adds on the Sell page.
                     "created" = when it was added (milliseconds since 1970, UTC).
                     The photo is kept as the data: text the Sell page makes (about 130 KB).
     owner_sessions  owners who connected on the Sell page (a hash of the token -> email, and when it ends)
     login_misses    wrong passwords per internet address (to stop password guessing)
     counters        "last_id": the last product number given. Numbers are never used twice, so a shopper
                     whose phone still remembers a deleted product can't mix it up with a new one.

   D1's free plan allows a row of 2 MB and an SQL text of 100 KB. The photo is therefore always sent
   as a "?" value (.bind), never written into the SQL text.
   ================================================================== */

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS products (
     id INTEGER PRIMARY KEY,
     cat TEXT NOT NULL,
     art TEXT NOT NULL DEFAULT 'box',
     title TEXT NOT NULL,
     price REAL NOT NULL,
     was REAL NOT NULL DEFAULT 0,
     rating REAL NOT NULL DEFAULT 0,
     n INTEGER NOT NULL DEFAULT 0,
     stock INTEGER NOT NULL DEFAULT 0,
     kw TEXT NOT NULL DEFAULT '',
     colors TEXT NOT NULL,
     bullets TEXT NOT NULL,
     specs TEXT NOT NULL,
     photo TEXT NOT NULL,
     created INTEGER NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS owner_sessions (
     token_hash TEXT PRIMARY KEY,
     email TEXT NOT NULL,
     expires INTEGER NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS login_misses (
     ip TEXT PRIMARY KEY,
     count INTEGER NOT NULL,
     first INTEGER NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS counters (
     name TEXT PRIMARY KEY,
     value INTEGER NOT NULL
   )`,
  // the first product is 1001 (or one after the highest, if there already are products)
  `INSERT OR IGNORE INTO counters (name, value) SELECT 'last_id', MAX(1000, COALESCE(MAX(id), 0)) FROM products`
];

/** every column except the photo: the lists don't carry photos */
const COLUMNS = "id, cat, art, title, price, was, rating, n, stock, kw, colors, bullets, specs, created";

/** One row of the products table -> a product (the JSON columns are texts in the table) */
const product = r => ({
  id: r.id, cat: r.cat, art: r.art, title: r.title, price: r.price, was: r.was, rating: r.rating, n: r.n,
  stock: r.stock, colors: JSON.parse(r.colors), bullets: JSON.parse(r.bullets), specs: JSON.parse(r.specs),
  kw: r.kw, created: r.created
});

/* One "ready" answer per database, so the tables are checked once and not at every request */
const ready = new WeakMap();

export class D1Store {
  /** @param db the D1 database (env.DB in the Worker) */
  constructor(db) {
    this.db = db;
  }

  /** Makes the tables if they are not there yet */
  setUp() {
    if (!ready.has(this.db)) {
      const done = this.db.batch(SCHEMA.map(sql => this.db.prepare(sql)));
      ready.set(this.db, done);
      done.catch(() => ready.delete(this.db)); // failed (D1 busy?): try again at the next request
    }
    return ready.get(this.db);
  }

  async count() {
    return (await this.db.prepare("SELECT COUNT(*) AS n FROM products").first()).n;
  }

  /** the numbers of all products, lowest first */
  async productIds() {
    const { results } = await this.db.prepare("SELECT id FROM products ORDER BY id").all();
    return results.map(r => r.id);
  }

  /** all products, without their photos */
  async products() {
    const { results } = await this.db.prepare(`SELECT ${COLUMNS} FROM products ORDER BY id`).all();
    return results.map(product);
  }

  /** the photo of one product (a data: text), or null */
  async photo(id) {
    const row = await this.db.prepare("SELECT photo FROM products WHERE id = ?").bind(id).first();
    return row ? row.photo : null;
  }

  /** saves a product under the next free number and returns that number */
  async insert(p) {
    const { results } = await this.db.prepare("UPDATE counters SET value = value + 1 WHERE name = 'last_id' RETURNING value").all();
    const id = results[0].value;
    await this.db.prepare(
      "INSERT INTO products (id, cat, art, title, price, was, rating, n, stock, kw, colors, bullets, specs, photo, created) "
      + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(id, p.cat, p.art, p.title, p.price, p.was, p.rating, p.n, p.stock, p.kw,
        JSON.stringify(p.colors), JSON.stringify(p.bullets), JSON.stringify(p.specs), p.photo, p.created)
      .run();
    return id;
  }

  /** deletes a product; false if there was none with this number */
  async delete(id) {
    const { meta } = await this.db.prepare("DELETE FROM products WHERE id = ?").bind(id).run();
    return meta.changes > 0;
  }

  /* ---------- owner sign-ins ---------- */

  /** the email of an owner who connected with this token (not ended yet), or null */
  async ownerEmailFor(tokenHash, now) {
    const row = await this.db.prepare("SELECT email FROM owner_sessions WHERE token_hash = ? AND expires > ?").bind(tokenHash, now).first();
    return row ? row.email : null;
  }

  /** remembers a new sign-in (and forgets the ended ones) */
  async saveOwnerSession(tokenHash, email, expires, now) {
    await this.db.batch([
      this.db.prepare("DELETE FROM owner_sessions WHERE expires <= ?").bind(now),
      this.db.prepare("INSERT INTO owner_sessions (token_hash, email, expires) VALUES (?, ?, ?)").bind(tokenHash, email, expires)
    ]);
  }

  /* ---------- wrong passwords ---------- */

  /** {count, first} for this address (first = when the first wrong password was typed), or null */
  async misses(ip) {
    return (await this.db.prepare("SELECT count, first FROM login_misses WHERE ip = ?").bind(ip).first()) || null;
  }

  /** one more wrong password from this address; after the waiting time (lockMs) it starts again from 1 */
  async addMiss(ip, now, lockMs) {
    await this.db.batch([
      this.db.prepare("DELETE FROM login_misses WHERE first < ?").bind(now - lockMs), // old ones from everybody
      this.db.prepare("INSERT INTO login_misses (ip, count, first) VALUES (?, 1, ?) ON CONFLICT(ip) DO UPDATE SET count = count + 1").bind(ip, now)
    ]);
  }

  async clearMisses(ip) {
    await this.db.prepare("DELETE FROM login_misses WHERE ip = ?").bind(ip).run();
  }
}
