/* A shop "store" that keeps everything in memory (no database). The tests run the API on it and on
   the real SQL (d1-store.js over SQLite), and both must answer the same. It is only for the tests. */
export class MemoryStore {
  constructor() {
    this.rows = new Map();
    this.sessions = new Map();
    this.missed = new Map();
    this.lastId = 1000;
  }
  async setUp() {}
  async count() { return this.rows.size; }
  async productIds() { return [...this.rows.keys()].sort((a, b) => a - b); }
  async products() {
    return (await this.productIds()).map(id => {
      const { photo, ...rest } = structuredClone(this.rows.get(id));
      return rest;
    });
  }
  async photo(id) { return this.rows.has(id) ? this.rows.get(id).photo : null; }
  async insert(p) {
    const id = ++this.lastId;
    this.rows.set(id, structuredClone({ ...p, id }));
    return id;
  }
  async delete(id) { return this.rows.delete(id); }
  async ownerEmailFor(hash, now) {
    const s = this.sessions.get(hash);
    return s && s.expires > now ? s.email : null;
  }
  async saveOwnerSession(hash, email, expires, now) {
    for (const [k, s] of this.sessions) if (s.expires <= now) this.sessions.delete(k);
    this.sessions.set(hash, { email, expires });
  }
  async misses(ip) { return this.missed.get(ip) || null; }
  async addMiss(ip, now, lockMs) {
    for (const [k, m] of this.missed) if (m.first < now - lockMs) this.missed.delete(k);
    const m = this.missed.get(ip);
    this.missed.set(ip, m ? { count: m.count + 1, first: m.first } : { count: 1, first: now });
  }
  async clearMisses(ip) { this.missed.delete(ip); }
}
