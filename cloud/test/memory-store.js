/* A shop "store" that keeps everything in memory (no database). The tests run the API on it and on
   the real SQL (d1-store.js over SQLite), and both must answer the same. It is only for the tests. */
export class MemoryStore {
  constructor() {
    this.rows = new Map();
    this.placed = [];
    this.sessions = new Map();
    this.counts = new Map();
    this.devices = new Map();
    this.settings = new Map();
    this.lastId = this.lastOrder = 1000;
    this.changes = 1;
  }
  async setUp() {}
  async count() { return this.rows.size; }
  async rev() { return this.changes; }
  async products() {
    return [...this.rows.values()].map(({ photo, ...rest }) => structuredClone(rest));
  }
  async photo(id) { return this.rows.has(id) ? this.rows.get(id).photo : null; }
  async insert(p) {
    const id = ++this.lastId;
    this.rows.set(id, structuredClone({ ...p, id }));
    this.changes++;
    return id;
  }
  async update(id, fields) { Object.assign(this.rows.get(id), structuredClone(fields)); this.changes++; }
  async delete(id) { this.changes++; return this.rows.delete(id); }
  #show({ key, ...o }) { return structuredClone(o); }
  async orderByKey(key) { const o = this.placed.find(x => x.key === key); return o ? this.#show(o) : null; }
  async placeOrder(o) {
    const same = this.placed.find(x => x.key === o.key);
    if (same) return this.#show(same);
    if (o.items.some(l => this.rows.has(l.id) && this.rows.get(l.id).stock < l.q)) return null;
    for (const l of o.items) if (this.rows.has(l.id)) this.rows.get(l.id).stock -= l.q;
    const saved = { id: "KS-" + ++this.lastOrder, ...structuredClone(o) };
    this.placed.unshift(saved);
    this.changes++;
    return this.#show(saved);
  }
  async orders(limit) { return this.placed.slice(0, limit).map(o => this.#show(o)); }
  async setOrderStatus(id, status) {
    const o = this.placed.find(x => x.id === id);
    if (!o || o.status === "cancelled") return false;
    if (status === "cancelled") { for (const l of o.items) if (this.rows.has(l.id)) this.rows.get(l.id).stock += l.q; this.changes++; }
    o.status = status;
    return true;
  }
  async countOrder(ip, now, windowMs) {
    for (const [k, c] of this.counts) if (c.first < now - windowMs) this.counts.delete(k);
    const c = this.counts.get(ip) || { count: 0, first: now };
    this.counts.set(ip, { ...c, count: c.count + 1 });
    return c.count + 1;
  }
  async pushes() { return [...this.devices.values()]; }
  async addPush({ endpoint, keys }) { this.devices.set(endpoint, { endpoint, keys }); }
  async dropPush(endpoint) { this.devices.delete(endpoint); }
  async setting(name) { return this.settings.get(name) ?? null; }
  async addSetting(name, value) { if (!this.settings.has(name)) this.settings.set(name, value); }
  async ownerEmailFor(hash, now) {
    const s = this.sessions.get(hash);
    return s && s.expires > now ? s.email : null;
  }
  async saveOwnerSession(hash, email, expires, now) {
    for (const [k, s] of this.sessions) if (s.expires <= now) this.sessions.delete(k);
    this.sessions.set(hash, { email, expires });
  }
}
