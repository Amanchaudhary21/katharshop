/* ==================================================================
   d1-store.js - Keeps the shop's data in Cloudflare D1, the free online database (it is SQLite).
   api.js asks this file to save, find and delete things; this is the only file that has SQL.

   The tables (made by setUp() the first time the server runs, nothing to do by hand):

     products        every product in the shop: the ones the owner adds on the Sell page.
                     "created" = when it was added (milliseconds since 1970, UTC).
                     "media" = its photos and videos: [{"id", "type"}]; the files themselves are in media-files.js.
                     "photo" = the one photo of products from before that, as a data: text (otherwise empty).
                     "photoV" = when the photo was last changed (it is in the photo's link).
     orders          what shoppers ordered: name, phone, address, the items (with the price they had) and the status
     owner_sessions  the owner's sign-ins (a hash of the token -> email, and when it ends)
     push_devices    the owner's phones and computers that want a notification for every order (push.js)
     settings        "push_keys": the shop's own keys for those notifications
     order_counts    orders per internet address in the last hour (against false orders)
     counters        "last_id": the last product number given. Numbers are never used twice, so a shopper
                     whose phone still remembers a deleted product can't mix it up with a new one.
                     "last_order": the last order number. "rev": goes up at every change of the products.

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
     stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
     kw TEXT NOT NULL DEFAULT '',
     colors TEXT NOT NULL,
     bullets TEXT NOT NULL,
     specs TEXT NOT NULL,
     photo TEXT NOT NULL,
     created INTEGER NOT NULL,
     photoV INTEGER NOT NULL DEFAULT 0,
     media TEXT NOT NULL DEFAULT '[]'
   )`,
  `CREATE TABLE IF NOT EXISTS orders (
     id TEXT PRIMARY KEY,
     key TEXT NOT NULL UNIQUE,
     created INTEGER NOT NULL,
     status TEXT NOT NULL,
     customer TEXT NOT NULL,
     items TEXT NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS orders_created ON orders (created)`,
  `CREATE TABLE IF NOT EXISTS owner_sessions (
     token_hash TEXT PRIMARY KEY,
     email TEXT NOT NULL,
     expires INTEGER NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS order_counts (
     ip TEXT PRIMARY KEY,
     count INTEGER NOT NULL,
     first INTEGER NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS push_devices (
     endpoint TEXT PRIMARY KEY,
     keys TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS settings (
     name TEXT PRIMARY KEY,
     value TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS counters (
     name TEXT PRIMARY KEY,
     value INTEGER NOT NULL
   )`,
  // the first product is 1001 (or one after the highest, if there already are products)
  `INSERT OR IGNORE INTO counters (name, value) SELECT 'last_id', MAX(1000, COALESCE(MAX(id), 0)) FROM products`,
  `INSERT OR IGNORE INTO counters (name, value) VALUES ('last_order', 1000), ('rev', 1)`
];

/** every column except the photo: the lists don't carry photos */
const COLUMNS = "id, cat, art, title, price, was, rating, n, stock, kw, colors, bullets, specs, created, photoV, media";

/** One row of the products table -> a product (the JSON columns are texts in the table) */
const product = r => ({
  id: r.id, cat: r.cat, art: r.art, title: r.title, price: r.price, was: r.was, rating: r.rating, n: r.n,
  stock: r.stock, colors: JSON.parse(r.colors), bullets: JSON.parse(r.bullets), specs: JSON.parse(r.specs),
  kw: r.kw, created: r.created, photoV: r.photoV, media: JSON.parse(r.media)
});
const order = r => ({ id: r.id, created: r.created, status: r.status, to: JSON.parse(r.customer), items: JSON.parse(r.items) });
const NEXT_REV = "UPDATE counters SET value = value + 1 WHERE name = 'rev'";

/* One "ready" answer per database, so the tables are checked once and not at every request */
const ready = new WeakMap();

export class D1Store {
  /** @param db the D1 database (env.DB in the Worker)
      @param files the photos and videos (env.MEDIA in the Worker) */
  constructor(db, files) {
    this.db = db;
    this.files = files;
  }

  /** Makes the tables if they are not there yet */
  setUp() {
    if (!ready.has(this.db)) {
      const done = this.db.batch(SCHEMA.map(sql => this.db.prepare(sql))).then(() => this.addMediaColumn());
      ready.set(this.db, done);
      done.catch(() => ready.delete(this.db)); // failed (D1 busy?): try again at the next request
    }
    return ready.get(this.db);
  }

  /** a products table from before there were many photos gets the "media" column */
  async addMediaColumn() {
    const { results } = await this.db.prepare("PRAGMA table_info(products)").all();
    if (results.some(c => c.name === "media")) return;
    await this.db.prepare("ALTER TABLE products ADD COLUMN media TEXT NOT NULL DEFAULT '[]'").run();
  }

  async count() {
    return (await this.db.prepare("SELECT COUNT(*) AS n FROM products").first()).n;
  }

  /** goes up at every change of the products */
  async rev() {
    return (await this.db.prepare("SELECT value FROM counters WHERE name = 'rev'").first()).value;
  }

  /** the next number of a counter */
  async next(name) {
    const { results } = await this.db.prepare("UPDATE counters SET value = value + 1 WHERE name = ? RETURNING value").bind(name).all();
    return results[0].value;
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
    const id = await this.next("last_id");
    await this.db.batch([
      this.db.prepare(
        "INSERT INTO products (id, cat, art, title, price, was, rating, n, stock, kw, colors, bullets, specs, photo, created, photoV, media) "
        + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(id, p.cat, p.art, p.title, p.price, p.was, p.rating, p.n, p.stock, p.kw,
          JSON.stringify(p.colors), JSON.stringify(p.bullets), JSON.stringify(p.specs), p.photo, p.created, p.photoV, JSON.stringify(p.media || [])),
      this.db.prepare(NEXT_REV)
    ]);
    return id;
  }

  /** changes some fields of a product */
  async update(id, fields) {
    const names = ["cat", "title", "price", "was", "stock", "bullets", "photo", "photoV", "media"].filter(k => k in fields);
    await this.db.batch([
      this.db.prepare(`UPDATE products SET ${names.map(k => k + " = ?").join(", ")} WHERE id = ?`)
        .bind(...names.map(k => (k === "bullets" || k === "media" ? JSON.stringify(fields[k]) : fields[k])), id),
      this.db.prepare(NEXT_REV)
    ]);
  }

  /** deletes a product; false if there was none with this number */
  async delete(id) {
    const [{ meta }] = await this.db.batch([this.db.prepare("DELETE FROM products WHERE id = ?").bind(id), this.db.prepare(NEXT_REV)]);
    return meta.changes > 0;
  }

  /* ---------- orders ---------- */

  async orderByKey(key) {
    const row = await this.db.prepare("SELECT * FROM orders WHERE key = ?").bind(key).first();
    return row ? order(row) : null;
  }

  /** Saves the order and takes its items out of the stock, all or nothing (a batch is one transaction, and the
      table refuses a stock below 0). null = something is sold out. */
  async placeOrder(o) {
    const id = "KS-" + await this.next("last_order");
    try {
      await this.db.batch([
        ...o.items.map(l => this.db.prepare("UPDATE products SET stock = stock - ? WHERE id = ?").bind(l.q, l.id)),
        this.db.prepare("INSERT INTO orders (id, key, created, status, customer, items) VALUES (?, ?, ?, ?, ?, ?)")
          .bind(id, o.key, o.created, o.status, JSON.stringify(o.to), JSON.stringify(o.items)),
        this.db.prepare(NEXT_REV)
      ]);
    } catch (e) {
      const same = await this.orderByKey(o.key); // the same order arrived twice at once: the first one counts
      if (same) return same;
      if (/CHECK constraint/i.test(String(e && e.message))) return null;
      throw e;
    }
    return { id, created: o.created, status: o.status, to: o.to, items: o.items };
  }

  /** newest first */
  async orders(limit) {
    const { results } = await this.db.prepare("SELECT * FROM orders ORDER BY created DESC, rowid DESC LIMIT ?").bind(limit).all();
    return results.map(order);
  }

  /** Cancelling puts the items back into the stock, once: a cancelled order can't be changed any more (false). */
  async setOrderStatus(id, status) {
    const row = await this.db.prepare("SELECT * FROM orders WHERE id = ?").bind(id).first();
    if (!row) return false;
    const back = status !== "cancelled" ? [] : [...order(row).items.map(l => this.db.prepare(
      "UPDATE products SET stock = stock + ? WHERE id = ? AND EXISTS (SELECT 1 FROM orders WHERE id = ? AND status != 'cancelled')").bind(l.q, l.id, id)),
    this.db.prepare(NEXT_REV)];
    const done = await this.db.batch([...back, this.db.prepare("UPDATE orders SET status = ? WHERE id = ? AND status != 'cancelled'").bind(status, id)]);
    return done.at(-1).meta.changes > 0;
  }

  /** counts one more order from this address and says how many there were in the last hour (windowMs) */
  async countOrder(ip, now, windowMs) {
    await this.db.batch([
      this.db.prepare("DELETE FROM order_counts WHERE first < ?").bind(now - windowMs), // old ones from everybody
      this.db.prepare("INSERT INTO order_counts (ip, count, first) VALUES (?, 1, ?) ON CONFLICT(ip) DO UPDATE SET count = count + 1").bind(ip, now)
    ]);
    return (await this.db.prepare("SELECT count FROM order_counts WHERE ip = ?").bind(ip).first()).count;
  }

  /* ---------- notifications for the owner ---------- */

  async pushes() {
    const { results } = await this.db.prepare("SELECT * FROM push_devices").all();
    return results.map(r => ({ endpoint: r.endpoint, keys: JSON.parse(r.keys) }));
  }
  async addPush({ endpoint, keys }) {
    await this.db.prepare("INSERT OR REPLACE INTO push_devices (endpoint, keys) VALUES (?, ?)").bind(endpoint, JSON.stringify(keys)).run();
  }
  async dropPush(endpoint) {
    await this.db.prepare("DELETE FROM push_devices WHERE endpoint = ?").bind(endpoint).run();
  }
  async setting(name) {
    const row = await this.db.prepare("SELECT value FROM settings WHERE name = ?").bind(name).first();
    return row ? row.value : null;
  }
  /** keeps the old value if there already is one */
  async addSetting(name, value) {
    await this.db.prepare("INSERT OR IGNORE INTO settings (name, value) VALUES (?, ?)").bind(name, value).run();
  }

  /* ---------- owner sign-ins ---------- */

  /** the email of the owner who signed in with this token (not ended yet), or null */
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
}
