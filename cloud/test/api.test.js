/* Tests for the online shop server's API (src/api.js). Every test runs twice:
   once on a store kept in memory, and once on the real SQL (src/d1-store.js) over SQLite. Both must answer the same.
   Run:  npm test   (in the cloud folder, or in the main folder) */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { PART } from "../src/media-files.js";
import { handleApi, toJson, MAX_PHOTO, MAX_PARTS, HOUR_MS, ORDERS_PER_HOUR, SESSION_MS } from "../src/api.js";
import { D1Store } from "../src/d1-store.js";
import { DEPARTMENTS } from "../src/departments.js";
import { MemoryStore } from "./memory-store.js";
import { openD1, openFiles, sqliteAvailable } from "./d1-shim.js";

const ORIGIN = "https://amanchaudhary21.github.io";
const OWNER = "amanecdy@gmail.com";
const CLIENT = "shop.apps.googleusercontent.com";
/* our own "Google": a key pair, and tokens signed with it like the real ones */
const RSA = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
const newKeys = () => crypto.subtle.generateKey({ ...RSA, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, ["sign", "verify"]);
const [googlePair, falsePair] = await Promise.all([newKeys(), newKeys()]);
const googleKeys = async () => [{ ...await crypto.subtle.exportKey("jwk", googlePair.publicKey), kid: "g1" }];
const b64 = v => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");
async function googleToken(now, claims = {}, { pair = googlePair, head = { alg: "RS256", kid: "g1" } } = {}) {
  const data = b64(head) + "." + b64({ iss: "https://accounts.google.com", aud: CLIENT, exp: now / 1000 + 3600, sub: "1", email: OWNER, email_verified: true, ...claims });
  return data + "." + Buffer.from(await crypto.subtle.sign(RSA, pair.privateKey, Buffer.from(data))).toString("base64url");
}
/* a small picture: the first bytes of a JPEG, then 300 more */
const PICTURE = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]), Buffer.alloc(300, 7)]);
const PHOTO = "data:image/jpeg;base64," + PICTURE.toString("base64");
const GOOD = { cat: "home", title: "Clay vase", price: 6.6409, was: 0, stock: 4, bullets: ["Handmade in Bhaktapur"], photo: PHOTO, seller: "Aman" };

/** a server on the given store, and a function that calls it like a browser would */
function app(store, env = { GOOGLE_CLIENT_ID: CLIENT }) {
  const time = { now: 1_800_000_000_000 };
  async function call(method, path, { body, token, origin, ip = "1.1.1.1", headers = {}, raw } = {}) {
    const h = { "CF-Connecting-IP": ip, ...headers };
    if (token) h.Authorization = "Bearer " + token;
    if (origin) h.Origin = origin;
    if (body !== undefined && !raw) h["Content-Type"] = "application/json";
    const res = await handleApi(new Request("https://shop.test" + path, { method, headers: h, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) }), env, store, () => time.now, googleKeys);
    const type = res.headers.get("Content-Type") || "";
    const data = type.includes("json") ? await res.json() : new Uint8Array(await res.arrayBuffer());
    return { status: res.status, headers: res.headers, data };
  }
  const google = async (claims, how) => call("POST", "/api/owner/google", { body: { credential: await googleToken(time.now, claims, how) } });
  const signIn = async () => (await google()).data.token;
  const state = async () => (await call("GET", "/api/products/added")).data.products;
  return { call, signIn, google, time, products: state, ids: async () => (await state()).map(p => p.id) };
}

/* ---- the same tests for both kinds of store ---- */
const stores = [["memory", () => Object.assign(new MemoryStore(), { files: sqliteAvailable && openFiles() })]];
if (sqliteAvailable) stores.push(["D1 (SQL on SQLite)", () => new D1Store(openD1(), openFiles())]);
else console.warn("(Node has no node:sqlite: the SQL tests are skipped. Use Node 22.13 or newer.)");

for (const [name, makeStore] of stores) {
  describe(`API on the ${name} store`, () => {

    test("a new shop is empty and the server says it is up", async () => {
      const { call } = app(makeStore());
      assert.deepEqual((await call("GET", "/api/products/state")).data, { rev: 1 });
      assert.deepEqual((await call("GET", "/api/products/added")).data, { rev: 1, products: [] });
      assert.deepEqual((await call("GET", "/api/health")).data, { ok: true, products: 0 });
    });

    test("every answer is JSON and is never saved by the browser", async () => {
      const { call } = app(makeStore());
      for (const path of ["/api/health", "/api/products/state", "/api/products/added", "/api/nothing"]) {
        const r = await call("GET", path);
        assert.match(r.headers.get("Content-Type"), /^application\/json/, path);
        assert.equal(r.headers.get("Cache-Control"), "no-store", path);
      }
    });

    test("an unknown address is 404 in JSON", async () => {
      const { call } = app(makeStore());
      for (const [method, path] of [["GET", "/api/nothing"], ["POST", "/api/products/state"], ["GET", "/api/products/abc/photo"], ["PUT", "/api/products"], ["POST", "/api/owner/login"], ["POST", "/api/orders/abc/status"]]) {
        const r = await call(method, path);
        assert.equal(r.status, 404, `${method} ${path}`);
        assert.deepEqual(r.data, { error: "Not found" });
      }
    });

    describe("owner sign-in with Google", () => {
      test("the owner's Google token gives a token of the shop, a new one each time", async () => {
        const { google } = app(makeStore());
        const r = await google({ email: "AmaneCDY@Gmail.com" });
        assert.equal(r.status, 200);
        assert.match(r.data.token, /^[0-9a-f]{64}$/);
        assert.notEqual((await google()).data.token, r.data.token);
      });

      test("a token somebody made up, an old one, one for another site, or another person's is refused", async () => {
        const { google, call } = app(makeStore());
        assert.equal((await google({}, { pair: falsePair })).status, 401, "signed by somebody else");
        assert.equal((await google({}, { head: { alg: "RS256", kid: "g2" } })).status, 401, "an unknown key");
        assert.equal((await google({}, { head: { alg: "none", kid: "g1" } })).status, 401, "not signed");
        assert.equal((await google({ exp: 1 })).status, 401, "too old");
        assert.equal((await google({ aud: "other.apps.googleusercontent.com" })).status, 401, "for another site");
        assert.equal((await google({ iss: "https://evil.example" })).status, 401);
        assert.equal((await google({ email_verified: false })).status, 401);
        assert.equal((await google({ email: "shopper@gmail.com" })).status, 403, "a real Google account, but not the owner's");
        const good = (await googleToken(1_800_000_000_000)).split(".");
        const changed = [good[0], b64({ iss: "https://accounts.google.com", aud: CLIENT, exp: 9e9, email: OWNER, email_verified: true, x: 1 }), good[2]].join(".");
        for (const credential of [undefined, "", "abc", "a.b.c", 5, changed, good.slice(0, 2).join(".")])
          assert.equal((await call("POST", "/api/owner/google", { body: { credential } })).status, 401, String(credential));
      });

      test("without a GOOGLE_CLIENT_ID on the server nobody can sign in", async () => {
        assert.equal((await app(makeStore(), {}).google()).status, 401);
        assert.equal((await app(makeStore(), {}).google({ aud: "" })).status, 401);
      });

      test("OWNER_EMAILS can name more than one owner", async () => {
        const { google } = app(makeStore(), { GOOGLE_CLIENT_ID: CLIENT, OWNER_EMAILS: "a@gmail.com, B@gmail.com" });
        assert.equal((await google({ email: "b@gmail.com" })).status, 200);
        assert.equal((await google()).status, 403, "the default owner is replaced");
      });

      test("a token works for 30 days, then the owner must connect again", async () => {
        const { call, signIn, time } = app(makeStore());
        const token = await signIn();
        assert.equal((await call("POST", "/api/products", { token, body: GOOD })).status, 201);
        time.now += SESSION_MS - 1000;
        assert.equal((await call("POST", "/api/products", { token, body: GOOD })).status, 201);
        time.now += 2000;
        assert.equal((await call("POST", "/api/products", { token, body: GOOD })).status, 401);
      });
    });

    describe("adding and deleting", () => {
      test("without a token, with a made-up token, or with a shopper's token: 401, and nothing is saved", async () => {
        const { call, ids } = app(makeStore());
        for (const token of [undefined, "", "abc", "0".repeat(64), "g".repeat(64)]) {
          const r = await call("POST", "/api/products", { token, body: GOOD });
          assert.equal(r.status, 401, String(token));
          assert.deepEqual(r.data, { error: "Sign in as the owner first." });
        }
        assert.equal((await call("DELETE", "/api/products/1001")).status, 401);
        assert.deepEqual(await ids(), []);
      });

      test("a product is saved and comes back as the store's JavaScript wants it", async () => {
        const { call, signIn, time, ids, products } = app(makeStore());
        const token = await signIn();
        const r = await call("POST", "/api/products", { token, body: { ...GOOD, bullets: ["  Handmade ", "", "  ", 5, "Two"], seller: "  Aman  " } });
        assert.equal(r.status, 201);
        assert.deepEqual(r.data, {
          id: 1001, cat: "home", art: "box", title: "Clay vase", price: 6.6409, was: 0, rating: 0, n: 0, stock: 4,
          colors: [{ name: "Default", hex: "#8A9BA8" }], bullets: ["Handmade", "Two"], specs: [["Seller", "Aman"]], kw: "", age: 1,
          photo: `/api/products/1001/photo?v=${time.now}`, media: [], created: new Date(time.now).toISOString()
        });
        assert.deepEqual(Object.keys(r.data), ["id", "cat", "art", "title", "price", "was", "rating", "n", "stock", "colors", "bullets", "specs", "kw", "age", "photo", "media", "created"]);
        assert.deepEqual(await ids(), [1001]);
        const list = await products();
        assert.deepEqual(list, [r.data]);
        assert.ok(!JSON.stringify(list).includes("base64"), "the list carries a link, not the photo");
      });

      test("the age counts days since it was added", async () => {
        const { call, signIn, time, products } = app(makeStore());
        const token = await signIn();
        await call("POST", "/api/products", { token, body: GOOD });
        time.now += 3.5 * 24 * 3600 * 1000;
        assert.equal((await products())[0].age, 4);
      });

      test("small things the Sell page may leave out get kind defaults", async () => {
        const { call, signIn } = app(makeStore());
        const token = await signIn();
        const r = await call("POST", "/api/products", { token, body: { cat: "books", title: "  Mustang  ", price: "1500.5", stock: "0", photo: PHOTO } });
        assert.equal(r.status, 201, JSON.stringify(r.data));
        assert.equal(r.data.title, "Mustang");
        assert.equal(r.data.price, 1500.5);
        assert.equal(r.data.stock, 0);
        assert.deepEqual(r.data.bullets, ["Added by the shop owner"]);
        assert.deepEqual(r.data.specs, [["Seller", "Katharshop"]]);
        const long = await call("POST", "/api/products", { token, body: { ...GOOD, seller: "S".repeat(100) } });
        assert.equal(long.data.specs[0][1].length, 60);
      });

      test("prices are kept to 4 decimals, so rupee prices convert back exactly", async () => {
        const { call, signIn } = app(makeStore());
        const token = await signIn();
        const r = await call("POST", "/api/products", { token, body: { ...GOOD, price: 1000 / 150.58, was: 1500 / 150.58 } });
        assert.equal(r.data.price, 6.641);
        assert.equal(r.data.was, 9.9615);
        assert.equal(Math.round(r.data.price * 150.58), 1000);
        assert.equal(Math.round(r.data.was * 150.58), 1500);
      });

      test("numbers come as numbers or as text; anything else is refused", async () => {
        const { call, signIn } = app(makeStore());
        const token = await signIn();
        const add = body => call("POST", "/api/products", { token, body: { ...GOOD, ...body } });
        assert.equal((await add({ price: "12.5", stock: "3", was: "20" })).status, 201);
        assert.equal((await add({ price: "1e2" })).status, 201);
        for (const body of [{ price: "abc" }, { price: "" }, { price: null }, { price: true }, { price: "0x10" }, { price: [1] }, { price: "1.5f" }, { stock: "many" }, { stock: null }])
          assert.equal((await add(body)).status, 400, JSON.stringify(body));
      });

      test("every rule has its own message", async () => {
        const { call, signIn, ids } = app(makeStore());
        const token = await signIn();
        const bad = async (body, message, status = 400) => {
          const r = await call("POST", "/api/products", { token, body: { ...GOOD, ...body } });
          assert.equal(r.status, status, JSON.stringify(body).slice(0, 80));
          assert.deepEqual(r.data, { error: message });
        };
        await bad({ title: "ab" }, "The name must be 3 to 90 letters.");
        await bad({ title: "  a  " }, "The name must be 3 to 90 letters.");
        await bad({ title: "x".repeat(91) }, "The name must be 3 to 90 letters.");
        await bad({ title: 7 }, "The name must be 3 to 90 letters.");
        await bad({ cat: "weapons" }, "Unknown department.");
        await bad({ cat: undefined }, "Unknown department.");
        await bad({ price: 0 }, "Enter a price above 0.");
        await bad({ price: -5 }, "Enter a price above 0.");
        await bad({ price: 1_000_001 }, "Enter a price above 0.");
        await bad({ price: 1e999 }, "Enter a price above 0.");
        await bad({ was: 5, price: 6 }, "The old price must be higher than the price.");
        await bad({ was: 6.6409, price: 6.6409 }, "The old price must be higher than the price.");
        await bad({ was: 2_000_000 }, "The old price must be higher than the price.");
        await bad({ stock: -1 }, "Enter a stock of 0 or more.");
        await bad({ stock: 2.5 }, "Enter a stock of 0 or more.");
        await bad({ stock: 1_000_001 }, "Enter a stock of 0 or more.");
        const photoMessage = "Add a photo (JPG or PNG, up to about 1 MB).";
        await bad({ photo: "" }, photoMessage);
        await bad({ photo: undefined }, photoMessage);
        await bad({ photo: "https://example.com/a.jpg" }, photoMessage);
        await bad({ photo: "data:text/html;base64,PGI+" }, photoMessage);
        await bad({ photo: "data:image/svg+xml;base64," + Buffer.from("<svg onload='alert(1)'></svg>".repeat(10)).toString("base64") }, photoMessage);
        await bad({ photo: "data:image/jpeg;base64,not base64 at all !!!" }, photoMessage);
        await bad({ photo: "data:image/jpeg;base64,QUJD" }, photoMessage); // far too small to be a picture
        await bad({ photo: "data:image/jpeg;base64," + "A".repeat(MAX_PHOTO) }, photoMessage);
        await bad({ bullets: ["x".repeat(601)] }, "Each point can have up to 600 letters.");
        assert.deepEqual(await ids(), [], "nothing was saved");
      });

      test("a point of exactly 600 letters, and a price of exactly 1 000 000, are fine; only 10 points are kept", async () => {
        const { call, signIn } = app(makeStore());
        const token = await signIn();
        const r = await call("POST", "/api/products", { token, body: { ...GOOD, price: 1_000_000, bullets: Array.from({ length: 12 }, (_, i) => String(i).repeat(i === 0 ? 600 : 1) || "z") } });
        assert.equal(r.status, 201);
        assert.equal(r.data.bullets.length, 10);
        assert.equal(r.data.bullets[0].length, 600);
      });

      test("a body that is not JSON is 400, and one over 2 MB is 413", async () => {
        const { call, signIn } = app(makeStore());
        const token = await signIn();
        const bad = await call("POST", "/api/products", { token, raw: "{oops" });
        assert.equal(bad.status, 400);
        assert.deepEqual(bad.data, { error: "Bad JSON." });
        const empty = await call("POST", "/api/products", { token, raw: "" });
        assert.equal(empty.status, 400, "no body: the first rule that fails (the name)");
        const array = await call("POST", "/api/products", { token, raw: "[1,2]" });
        assert.equal(array.status, 400);
        const big = await call("POST", "/api/products", { token, raw: JSON.stringify({ ...GOOD, photo: "data:image/jpeg;base64," + "A".repeat(2 * 1024 * 1024) }) });
        assert.equal(big.status, 413);
        assert.deepEqual(big.data, { error: "That is too big. Try a smaller photo." });
        const declared = await call("POST", "/api/products", { token, raw: "{}", headers: { "Content-Length": String(3 * 1024 * 1024) } });
        assert.equal(declared.status, 413);
      });

      test("every department the store has is accepted", async () => {
        const { call, signIn } = app(makeStore());
        const token = await signIn();
        for (const cat of DEPARTMENTS) assert.equal((await call("POST", "/api/products", { token, body: { ...GOOD, cat } })).status, 201, cat);
      });

      test("product numbers start at 1001 and are never used twice, even after a delete", async () => {
        const { call, signIn, ids } = app(makeStore());
        const token = await signIn();
        const made = [];
        for (let i = 0; i < 3; i++) made.push((await call("POST", "/api/products", { token, body: GOOD })).data.id);
        assert.deepEqual(made, [1001, 1002, 1003]);
        assert.equal((await call("DELETE", "/api/products/1003", { token })).status, 200);
        assert.equal((await call("POST", "/api/products", { token, body: GOOD })).data.id, 1004, "1003 is not given again");
        assert.deepEqual(await ids(), [1001, 1002, 1004]);
      });

      test("deleting: 200 with the number, 404 the second time, 400 for a bad number", async () => {
        const { call, signIn } = app(makeStore());
        const token = await signIn();
        await call("POST", "/api/products", { token, body: GOOD });
        const ok = await call("DELETE", "/api/products/1001", { token });
        assert.equal(ok.status, 200);
        assert.deepEqual(ok.data, { deleted: 1001 });
        const again = await call("DELETE", "/api/products/1001", { token });
        assert.equal(again.status, 404);
        assert.deepEqual(again.data, { error: "No product 1001" });
        for (const id of ["abc", "1.5", "12abc", "1".repeat(20)]) {
          const bad = await call("DELETE", "/api/products/" + id, { token });
          assert.equal(bad.status, 400, id);
          assert.deepEqual(bad.data, { error: "Bad product id." });
        }
        assert.equal((await call("GET", "/api/products/1001/photo")).status, 404, "its photo is gone too");
      });
    });

    describe("changing a product", () => {
      const add = async (a, body = {}) => { const token = await a.signIn(); return { token, p: (await a.call("POST", "/api/products", { token, body: { ...GOOD, ...body } })).data }; };

      test("only what is sent changes; the photo's link changes only with the photo; everybody is told (rev)", async () => {
        const a = app(makeStore()), { token, p } = await add(a), rev = async () => (await a.call("GET", "/api/products/state")).data.rev;
        const before = await rev();
        a.time.now += 1000;
        const r = await a.call("PUT", "/api/products/1001", { token, body: { title: "Big vase", price: 5, was: 9, stock: 7, cat: "toys", bullets: ["New"] } });
        assert.equal(r.status, 200);
        assert.deepEqual(r.data, { ...p, title: "Big vase", price: 5, was: 9, stock: 7, cat: "toys", bullets: ["New"] });
        assert.deepEqual(await a.products(), [r.data]);
        assert.equal(await rev(), before + 1);
        const png = "data:image/png;base64," + PICTURE.toString("base64");
        const q = (await a.call("PUT", "/api/products/1001", { token, body: { photo: png } })).data;
        assert.notEqual(q.photo, p.photo);
        assert.equal(q.stock, 7);
        assert.equal((await a.call("GET", q.photo)).headers.get("Content-Type"), "image/png");
      });

      test("the same rules as for a new product; not for shoppers; an unknown product is 404", async () => {
        const a = app(makeStore()), { token, p } = await add(a);
        for (const body of [{ title: "ab" }, { price: 0 }, { stock: -1 }, { stock: null }, { cat: "x" }, { photo: "x" }, { was: 1 }, { was: 2_000_000 }])
          assert.equal((await a.call("PUT", "/api/products/1001", { token, body })).status, 400, JSON.stringify(body));
        assert.equal((await a.call("PUT", "/api/products/1001", { body: { price: 1 } })).status, 401);
        assert.equal((await a.call("PUT", "/api/products/1002", { token, body: { price: 1 } })).status, 404);
        assert.equal((await a.call("PUT", "/api/products/x", { token, body: { price: 1 } })).status, 400);
        assert.deepEqual(await a.products(), [p], "nothing changed");
      });
    });

    describe("orders", () => {
      const KEY = n => "order-key-0000000" + n;
      const WHO = { name: " Asha Rai ", phone: "+977 981-2345678", address: "Baneshwor, Kathmandu", note: "" };
      async function shop(stocks = [4, 2]) {
        const a = app(makeStore()), token = await a.signIn();
        for (const stock of stocks) await a.call("POST", "/api/products", { token, body: { ...GOOD, stock } });
        const order = (items, more = {}, opts = {}) => a.call("POST", "/api/orders", { body: { ...WHO, key: KEY(1), items: items.map(([id, q, price = GOOD.price]) => ({ id, q, price })), ...more }, ...opts });
        return { ...a, token, order, stock: async () => (await a.products()).map(p => p.stock) };
      }

      test("anybody can order: it is saved for the owner, and the stock goes down by itself", async () => {
        const s = await shop(), rev = (await s.call("GET", "/api/products/state")).data.rev;
        const r = await s.order([[1001, 3], [1002, 1]]);
        assert.equal(r.status, 201);
        assert.deepEqual(r.data, { id: "KS-1001", created: s.time.now, status: "new", to: { name: "Asha Rai", phone: "+9779812345678", address: "Baneshwor, Kathmandu", note: "" },
          items: [{ id: 1001, title: "Clay vase", q: 3, price: GOOD.price }, { id: 1002, title: "Clay vase", q: 1, price: GOOD.price }] });
        assert.deepEqual(await s.stock(), [1, 1]);
        assert.equal((await s.call("GET", "/api/products/state")).data.rev, rev + 1, "every shopper's page is told");
        assert.deepEqual((await s.call("GET", "/api/orders", { token: s.token })).data, { orders: [r.data] });
      });

      test("customers' names, phones and addresses are only for the owner", async () => {
        const s = await shop();
        await s.order([[1001, 1]]);
        for (const token of [undefined, "0".repeat(64)]) {
          assert.equal((await s.call("GET", "/api/orders", { token })).status, 401);
          assert.equal((await s.call("POST", "/api/orders/KS-1001/status", { token, body: { status: "cancelled" } })).status, 401);
        }
      });

      test("the same order sent twice (a slow connection) is saved once", async () => {
        const s = await shop();
        const one = await s.order([[1001, 1]]), two = await s.order([[1001, 1]]);
        assert.equal(two.status, 200);
        assert.deepEqual(two.data, one.data);
        assert.deepEqual(await s.stock(), [3, 2]);
        const both = await Promise.all([1, 2].map(() => s.order([[1001, 1]], { key: KEY(2) })));
        assert.equal(both[0].data.id, both[1].data.id);
        assert.deepEqual(await s.stock(), [2, 2]);
      });

      test("more than is left, an old price or a deleted product: 409, and nothing at all is taken", async () => {
        const s = await shop();
        for (const items of [[[1001, 1], [1002, 3]], [[1001, 1, 1]], [[1001, 1], [1009, 1]]])
          assert.equal((await s.order(items)).status, 409, JSON.stringify(items));
        assert.deepEqual(await s.stock(), [4, 2]);
        assert.deepEqual((await s.call("GET", "/api/orders", { token: s.token })).data.orders, []);
      });

      test("the last one can be sold only once, also when two people press at the same moment", async () => {
        const s = await shop([5, 1]);
        const got = await Promise.all([1, 2, 3].map(n => s.order([[1001, 1], [1002, 1]], { key: KEY(n) })));
        assert.deepEqual(got.map(r => r.status).sort(), [201, 409, 409]);
        assert.deepEqual(await s.stock(), [4, 0]);
      });

      test("a bad order is refused", async () => {
        const s = await shop();
        for (const more of [{ name: "" }, { phone: "123" }, { phone: "<b>9812345678" }, { address: "x" }, { address: "x".repeat(301) }, { note: "x".repeat(301) }, { key: "short" }, { items: [] }, { items: "x" }, { items: [null] },
          { items: [{ id: 1001, q: 0, price: GOOD.price }] }, { items: [{ id: 1001, q: -2, price: GOOD.price }] }, { items: [{ id: 1001, q: 1.5, price: GOOD.price }] }, { items: [{ id: 1001, q: 11, price: GOOD.price }] },
          { items: [1, 2].map(() => ({ id: 1001, q: 1, price: GOOD.price })) }])
          assert.equal((await s.order([[1001, 1]], more)).status, 400, JSON.stringify(more).slice(0, 80));
        assert.deepEqual(await s.stock(), [4, 2]);
      });

      test("cancelling puts the items back, once; a finished order keeps them out", async () => {
        const s = await shop(), set = (id, status) => s.call("POST", `/api/orders/${id}/status`, { token: s.token, body: { status } });
        await s.order([[1001, 2]]);
        assert.equal((await set("KS-1001", "done")).status, 200);
        assert.deepEqual(await s.stock(), [2, 2]);
        assert.equal((await set("KS-1001", "nonsense")).status, 400);
        assert.equal((await set("KS-1001", "cancelled")).status, 200);
        assert.deepEqual(await s.stock(), [4, 2]);
        for (const status of ["cancelled", "new", "done"]) assert.equal((await set("KS-1001", status)).status, 409, status);
        assert.deepEqual(await s.stock(), [4, 2]);
        assert.equal((await set("KS-9999", "done")).status, 409);
        assert.equal((await s.call("GET", "/api/orders", { token: s.token })).data.orders[0].status, "cancelled");
      });

      test(`one internet address can order ${ORDERS_PER_HOUR} times an hour`, async () => {
        const s = await shop([1000]);
        for (let i = 0; i < ORDERS_PER_HOUR; i++) assert.equal((await s.order([[1001, 1]], { key: KEY(100 + i) })).status, 201);
        assert.equal((await s.order([[1001, 1]], { key: KEY(900) })).status, 429);
        assert.equal((await s.order([[1001, 1]], { key: KEY(901) }, { ip: "2.2.2.2" })).status, 201);
        s.time.now += HOUR_MS + 1;
        assert.equal((await s.order([[1001, 1]], { key: KEY(902) })).status, 201);
      });
    });

    if (sqliteAvailable) describe("many photos and videos", () => {
      const ID = n => String(n).padStart(32, "a");
      async function shop() {
        const a = app(makeStore()), token = await a.signIn();
        const put = (path, raw, type = "image/jpeg", t = token) => a.call("PUT", "/api/media/" + path, { token: t, raw, headers: { "Content-Type": type } });
        const add = media => a.call("POST", "/api/products", { token, body: { ...GOOD, photo: undefined, media } });
        return { ...a, token, put, add };
      }

      test("a product with 10 photos and 2 videos: photos first, links in the list, the bytes come back", async () => {
        const { call, put, add, products } = await shop();
        for (let i = 1; i <= 12; i++) assert.equal((await put(`${ID(i)}/0/1`, Buffer.from("file " + i), i <= 2 ? "video/mp4" : "image/jpeg")).status, 200);
        const r = await add([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(ID));
        assert.equal(r.status, 201, JSON.stringify(r.data));
        assert.deepEqual(r.data.media.map(m => m.id), [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2].map(ID));
        assert.deepEqual(r.data.media.at(-1), { id: ID(2), type: "video", src: "/api/media/" + ID(2) });
        assert.equal(r.data.photo, "/api/media/" + ID(3), "the first photo is the main one");
        assert.deepEqual(await products(), [r.data]);
        const got = await call("GET", r.data.photo);
        assert.equal(Buffer.from(got.data).toString(), "file 3");
        assert.equal(got.headers.get("Content-Type"), "image/jpeg");
        assert.match(got.headers.get("Cache-Control"), /immutable/);
      });

      test("a video in three parts, whole and in pieces like an iPhone asks", async () => {
        const { call, put } = await shop();
        const video = Buffer.alloc(2 * PART + 1000);
        for (let i = 0; i < video.length; i += 997) video[i] = i % 251;
        const part = n => video.subarray(n * PART, (n + 1) * PART), url = "/api/media/" + ID(1);
        for (const n of [2, 0]) await put(`${ID(1)}/${n}/3`, part(n), "video/mp4");
        assert.equal((await call("GET", url)).status, 404, "one part is missing");
        await put(`${ID(1)}/1/3`, part(1), "video/mp4");
        const all = await call("GET", url);
        assert.equal(all.status, 200);
        assert.equal(all.headers.get("Accept-Ranges"), "bytes");
        assert.ok(video.equals(Buffer.from(all.data)));
        const size = video.length;
        for (const [range, a, b] of [["0-1", 0, 1], [`${PART - 5}-${PART + 5}`, PART - 5, PART + 5], ["100-", 100, size - 1], ["-500", size - 500, size - 1], [`${2 * PART}-999999999`, 2 * PART, size - 1]]) {
          const r = await call("GET", url, { headers: { Range: "bytes=" + range } });
          assert.equal(r.status, 206, range);
          assert.equal(r.headers.get("Content-Range"), `bytes ${a}-${b}/${size}`);
          assert.equal(r.headers.get("Content-Length"), String(b - a + 1));
          assert.ok(video.subarray(a, b + 1).equals(Buffer.from(r.data)), range);
        }
        assert.equal((await call("GET", url, { headers: { Range: `bytes=${size}-` } })).status, 416);
      });

      test("only the owner can send files, only photos and videos, and not too big", async () => {
        const { put } = await shop(), one = Buffer.from("x"), id = ID(1);
        assert.equal((await put(id + "/0/1", one, "image/jpeg", "")).status, 401);
        for (const type of ["image/svg+xml", "text/html", "video/quicktime", ""]) assert.equal((await put(id + "/0/1", one, type)).status, 400, type);
        assert.equal((await put(id + "/0/3", one)).status, 413, "a photo of 3 MB");
        assert.equal((await put(`${id}/0/${MAX_PARTS + 1}`, one, "video/mp4")).status, 413);
        assert.equal((await put(id + "/0/2", one)).status, 400, "only the last part may be small");
        assert.equal((await put(id + "/1/1", one)).status, 400);
        assert.equal((await put(id + "/0/1", Buffer.alloc(PART + 1))).status, 400);
      });

      test("a product needs a photo that has arrived; no more than 10 photos and 2 videos", async () => {
        const { put, add, ids } = await shop();
        for (let i = 1; i <= 11; i++) await put(ID(i) + "/0/1", Buffer.from("p"));
        for (let i = 21; i <= 23; i++) await put(ID(i) + "/0/1", Buffer.from("v"), "video/mp4");
        for (const bad of [[], [ID(99)], [ID(21)], [ID(1), ID(1)], ["x"], "x", [ID(1), ID(21), ID(22), ID(23)], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(ID)]) assert.equal((await add(bad)).status, 400, JSON.stringify(bad));
        assert.deepEqual(await ids(), []);
      });

      test("photos no product uses are deleted after a day; the used ones stay; a page from before still sends one photo", async () => {
        const { call, put, add, time, token } = await shop();
        for (let i = 1; i <= 3; i++) await put(ID(i) + "/0/1", Buffer.from("p"));
        const there = async i => (await call("GET", "/api/media/" + ID(i))).status === 200;
        await add([ID(1), ID(2)]);
        assert.deepEqual([await there(1), await there(2), await there(3)], [true, true, true], "the third may still be on the Sell page");
        time.now += 25 * HOUR_MS;
        await call("PUT", "/api/products/1001", { token, body: { media: [ID(2)] } });
        assert.deepEqual([await there(1), await there(2), await there(3)], [false, true, false]);
        const old = (await call("PUT", "/api/products/1001", { token, body: { photo: PHOTO } })).data;
        assert.deepEqual(old.media, []);
        assert.equal((await call("GET", old.photo)).status, 200);
        assert.equal(await there(2), false);
      });
    });

    describe("photos", () => {
      test("the photo link gives the picture itself, kept by the browser for a year", async () => {
        const { call, signIn } = app(makeStore());
        const token = await signIn();
        const added = (await call("POST", "/api/products", { token, body: GOOD })).data;
        const r = await call("GET", added.photo);
        assert.equal(r.status, 200);
        assert.equal(r.headers.get("Content-Type"), "image/jpeg");
        assert.match(r.headers.get("Cache-Control"), /max-age=31536000.*immutable/);
        assert.equal(r.headers.get("X-Content-Type-Options"), "nosniff");
        assert.equal(r.headers.get("Cross-Origin-Resource-Policy"), "cross-origin");
        assert.deepEqual(Buffer.from(r.data), PICTURE, "the same bytes that were sent");
      });

      test("PNG, WebP and GIF are kept with their own type", async () => {
        const { call, signIn } = app(makeStore());
        const token = await signIn();
        for (const type of ["png", "webp", "gif"]) {
          const photo = `data:image/${type};base64,` + PICTURE.toString("base64");
          const added = await call("POST", "/api/products", { token, body: { ...GOOD, photo } });
          assert.equal(added.status, 201, type);
          assert.equal((await call("GET", added.data.photo)).headers.get("Content-Type"), "image/" + type);
        }
      });

      test("no such product: 404 JSON, which the browser must not keep", async () => {
        const { call } = app(makeStore());
        const r = await call("GET", "/api/products/1001/photo");
        assert.equal(r.status, 404);
        assert.equal(r.headers.get("Cache-Control"), "no-store");
      });
    });

    describe("the live site may call the API (CORS)", () => {
      test("the store's address is allowed; the answer says so for that address only", async () => {
        const { call } = app(makeStore());
        const ok = await call("GET", "/api/products/state", { origin: ORIGIN });
        assert.equal(ok.headers.get("Access-Control-Allow-Origin"), ORIGIN);
        assert.equal(ok.headers.get("Vary"), "Origin");
        const other = await call("GET", "/api/products/state", { origin: "https://evil.example" });
        assert.equal(other.headers.get("Access-Control-Allow-Origin"), null);
        assert.equal((await call("GET", "/api/products/state")).headers.get("Access-Control-Allow-Origin"), null);
      });

      test("the browser's question before a request (OPTIONS) is answered with what is allowed", async () => {
        const { call } = app(makeStore());
        const r = await call("OPTIONS", "/api/products", { origin: ORIGIN, headers: { "Access-Control-Request-Method": "POST" } });
        assert.equal(r.status, 204);
        assert.equal(r.headers.get("Access-Control-Allow-Origin"), ORIGIN);
        assert.equal(r.headers.get("Access-Control-Allow-Methods"), "GET, POST, PUT, DELETE");
        const allowed = r.headers.get("Access-Control-Allow-Headers").split(",").map(s => s.trim().toLowerCase());
        for (const h of ["content-type", "authorization"]) assert.ok(allowed.includes(h), h);
        const stranger = await call("OPTIONS", "/api/products", { origin: "https://evil.example" });
        assert.equal(stranger.status, 204);
        assert.equal(stranger.headers.get("Access-Control-Allow-Origin"), null);
      });

      test("errors and photos carry the same permission", async () => {
        const { call, signIn } = app(makeStore());
        const token = await signIn();
        const bad = await call("POST", "/api/products", { origin: ORIGIN, body: {} });
        assert.equal(bad.status, 401);
        assert.equal(bad.headers.get("Access-Control-Allow-Origin"), ORIGIN);
        const added = (await call("POST", "/api/products", { token, body: GOOD })).data;
        assert.equal((await call("GET", added.photo, { origin: ORIGIN })).headers.get("Access-Control-Allow-Origin"), ORIGIN);
      });

      test("CORS_ORIGINS can name more addresses", async () => {
        const { call } = app(makeStore(), { GOOGLE_CLIENT_ID: CLIENT, CORS_ORIGINS: "http://localhost:8080, https://shop.example" });
        assert.equal((await call("GET", "/api/health", { origin: "http://localhost:8080" })).headers.get("Access-Control-Allow-Origin"), "http://localhost:8080");
        assert.equal((await call("GET", "/api/health", { origin: ORIGIN })).headers.get("Access-Control-Allow-Origin"), null);
      });
    });

    test("a database problem is a 500 JSON answer, not a crash", async () => {
      const store = makeStore();
      store.rev = async () => { throw new Error("the database is busy"); };
      const { call } = app(store);
      const log = console.error;
      console.error = () => {};
      try {
        const r = await call("GET", "/api/products/state", { origin: ORIGIN });
        assert.equal(r.status, 500);
        assert.match(r.data.error, /problem/);
        assert.equal(r.headers.get("Access-Control-Allow-Origin"), ORIGIN, "the store can still read the message");
      } finally {
        console.error = log;
      }
    });
  });
}

describe("toJson", () => {
  test("a product made 40 days ago is 41 days old; a product from the future is 1", () => {
    const base = { id: 1005, cat: "home", art: "box", title: "t", price: 1, was: 0, rating: 0, n: 0, stock: 1, colors: [], bullets: [], specs: [], kw: "" };
    const now = Date.UTC(2026, 10, 15, 12);
    assert.equal(toJson({ ...base, created: now - 40 * 86400000, photoV: 1 }, now).age, 41);
    assert.equal(toJson({ ...base, created: now + 5 * 86400000 }, now).age, 1);
    assert.equal(toJson({ ...base, created: Date.UTC(2026, 0, 2, 3, 4, 5, 6) }, now).created, "2026-01-02T03:04:05.006Z");
  });
});

if (sqliteAvailable) {
  describe("D1 store: things only the real SQL can show", () => {
    test("the tables are made once, and a database with products keeps its numbering", async () => {
      const db = openD1();
      const first = new D1Store(db, openFiles());
      await first.setUp();
      await first.insert({ cat: "home", art: "box", title: "one", price: 1, was: 0, rating: 0, n: 0, stock: 1, kw: "", colors: [], bullets: [], specs: [], photo: PHOTO, created: 1, photoV: 1 });
      await first.setUp(); // again: nothing is lost
      assert.deepEqual((await first.products()).map(p => p.id), [1001]);
      // a new store object on the same database (a new request)
      const second = new D1Store(db, openFiles());
      await second.setUp();
      assert.equal(await second.insert({ cat: "home", art: "box", title: "two", price: 1, was: 0, rating: 0, n: 0, stock: 1, kw: "", colors: [], bullets: [], specs: [], photo: PHOTO, created: 2, photoV: 2 }), 1002);
    });

    test("old rows in the database (added by hand) are counted when the numbering starts", async () => {
      const db = openD1();
      await db.batch([db.prepare(`CREATE TABLE products (id INTEGER PRIMARY KEY, cat TEXT NOT NULL, art TEXT NOT NULL DEFAULT 'box', title TEXT NOT NULL, price REAL NOT NULL, was REAL NOT NULL DEFAULT 0,
        rating REAL NOT NULL DEFAULT 0, n INTEGER NOT NULL DEFAULT 0, stock INTEGER NOT NULL DEFAULT 0, kw TEXT NOT NULL DEFAULT '', colors TEXT NOT NULL, bullets TEXT NOT NULL, specs TEXT NOT NULL, photo TEXT NOT NULL, created INTEGER NOT NULL, photoV INTEGER NOT NULL DEFAULT 0)`)]);
      await db.prepare("INSERT INTO products (id, cat, title, price, colors, bullets, specs, photo, created) VALUES (2500, 'home', 'old', 1, '[]', '[]', '[]', 'x', 1)").run();
      const store = new D1Store(db, openFiles());
      await store.setUp();
      assert.deepEqual((await store.products())[0].media, [], "an old table gets the new column");
      assert.equal(await store.insert({ cat: "home", art: "box", title: "new", price: 1, was: 0, rating: 0, n: 0, stock: 1, kw: "", colors: [], bullets: [], specs: [], photo: PHOTO, created: 3, photoV: 3 }), 2501);
    });

    test("the owner's token lives in the database, not in the server's memory", async () => {
      const db = openD1();
      const one = app(new D1Store(db, openFiles()));
      const token = await one.signIn();
      // a different server object (another Cloudflare machine) on the same database
      const two = app(new D1Store(db, openFiles()));
      assert.equal((await two.call("POST", "/api/products", { token, body: GOOD })).status, 201);
    });

    test("the token itself is not in the database, only its hash", async () => {
      const db = openD1();
      const { signIn } = app(new D1Store(db, openFiles()));
      const token = await signIn();
      const rows = (await db.prepare("SELECT token_hash, email FROM owner_sessions").all()).results;
      assert.equal(rows.length, 1);
      assert.notEqual(rows[0].token_hash, token);
      assert.match(rows[0].token_hash, /^[0-9a-f]{64}$/);
    });

    test("ended sign-ins and old order counts are cleaned up", async () => {
      const db = openD1();
      const store = new D1Store(db, openFiles()), { signIn, time } = app(store);
      await signIn();
      await store.countOrder("4.4.4.4", time.now, HOUR_MS);
      time.now += SESSION_MS + HOUR_MS;
      await signIn();
      await store.countOrder("3.3.3.3", time.now, HOUR_MS);
      assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM owner_sessions").first()).n, 1);
      assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM order_counts").first()).n, 1);
    });
  });
}
