/* Tests for the online shop server's API (src/api.js). Every test runs twice:
   once on a store kept in memory, and once on the real SQL (src/d1-store.js) over SQLite. Both must answer the same.
   Run:  npm test   (in the cloud folder, or in the main folder) */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { handleApi, toJson, MAX_PHOTO, LOCK_MS, SESSION_MS } from "../src/api.js";
import { D1Store } from "../src/d1-store.js";
import { DEPARTMENTS } from "../src/departments.js";
import { MemoryStore } from "./memory-store.js";
import { openD1, sqliteAvailable } from "./d1-shim.js";

const ORIGIN = "https://amanchaudhary21.github.io";
const OWNER = "amanecdy@gmail.com";
const PASSWORD = "correct horse";
/* a small picture: the first bytes of a JPEG, then 300 more */
const PICTURE = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]), Buffer.alloc(300, 7)]);
const PHOTO = "data:image/jpeg;base64," + PICTURE.toString("base64");
const GOOD = { cat: "home", title: "Clay vase", price: 6.6409, was: 0, stock: 4, bullets: ["Handmade in Bhaktapur"], photo: PHOTO, seller: "Aman" };

/** a server on the given store, and a function that calls it like a browser would */
function app(store, env = { OWNER_PASSWORD: PASSWORD }) {
  const time = { now: 1_800_000_000_000 };
  async function call(method, path, { body, token, origin, ip = "1.1.1.1", headers = {}, raw } = {}) {
    const h = { "CF-Connecting-IP": ip, ...headers };
    if (token) h.Authorization = "Bearer " + token;
    if (origin) h.Origin = origin;
    if (body !== undefined && !raw) h["Content-Type"] = "application/json";
    const res = await handleApi(new Request("https://shop.test" + path, { method, headers: h, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) }), env, store, () => time.now);
    const type = res.headers.get("Content-Type") || "";
    const data = type.includes("json") ? await res.json() : new Uint8Array(await res.arrayBuffer());
    return { status: res.status, headers: res.headers, data };
  }
  async function signIn(email = OWNER, password = PASSWORD, ip) {
    const r = await call("POST", "/api/owner/login", { body: { email, password }, ip });
    return r.data.token;
  }
  return { call, signIn, time };
}

/* ---- the same tests for both kinds of store ---- */
const stores = [["memory", () => new MemoryStore()]];
if (sqliteAvailable) stores.push(["D1 (SQL on SQLite)", () => new D1Store(openD1())]);
else console.warn("(Node has no node:sqlite: the SQL tests are skipped. Use Node 22.13 or newer.)");

for (const [name, makeStore] of stores) {
  describe(`API on the ${name} store`, () => {

    test("a new shop is empty and the server says it is up", async () => {
      const { call } = app(makeStore());
      assert.deepEqual((await call("GET", "/api/products/state")).data, { added: [] });
      assert.deepEqual((await call("GET", "/api/products/added")).data, []);
      assert.deepEqual((await call("GET", "/api/health")).data, { ok: true, products: 0, ownerReady: true });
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
      for (const [method, path] of [["GET", "/api/nothing"], ["POST", "/api/products/state"], ["GET", "/api/products/abc/photo"], ["PUT", "/api/products"]]) {
        const r = await call(method, path);
        assert.equal(r.status, 404, `${method} ${path}`);
        assert.deepEqual(r.data, { error: "Not found" });
      }
    });

    describe("owner sign-in", () => {
      test("the right email and password give a token (capitals and spaces in the email don't matter)", async () => {
        const { call } = app(makeStore());
        const r = await call("POST", "/api/owner/login", { body: { email: "  AmaneCDY@Gmail.com ", password: PASSWORD } });
        assert.equal(r.status, 200);
        assert.match(r.data.token, /^[0-9a-f]{64}$/);
        const again = await call("POST", "/api/owner/login", { body: { email: OWNER, password: PASSWORD } });
        assert.notEqual(again.data.token, r.data.token, "every sign-in gets its own token");
      });

      test("a wrong password, a shopper's email, or nothing at all is 401", async () => {
        const { call } = app(makeStore());
        for (const body of [{ email: OWNER, password: "nope" }, { email: "shopper@gmail.com", password: PASSWORD }, { email: OWNER }, { password: PASSWORD }, {}, { email: 5, password: PASSWORD }]) {
          const r = await call("POST", "/api/owner/login", { body });
          assert.equal(r.status, 401, JSON.stringify(body));
          assert.deepEqual(r.data, { error: "Wrong owner email or password." });
        }
        const notJson = await call("POST", "/api/owner/login", { raw: "{not json" });
        assert.equal(notJson.status, 400, "the same as the Java server");
        assert.deepEqual(notJson.data, { error: "Bad JSON." });
      });

      test("no OWNER_PASSWORD set on the server: 503, nobody can sign in", async () => {
        const { call } = app(makeStore(), {});
        const r = await call("POST", "/api/owner/login", { body: { email: OWNER, password: "" } });
        assert.equal(r.status, 503);
        assert.match(r.data.error, /OWNER_PASSWORD/);
        assert.equal((await call("GET", "/api/health")).data.ownerReady, false);
      });

      test("OWNER_EMAILS can name more than one owner", async () => {
        const { call } = app(makeStore(), { OWNER_PASSWORD: PASSWORD, OWNER_EMAILS: "a@gmail.com, B@gmail.com" });
        assert.equal((await call("POST", "/api/owner/login", { body: { email: "b@gmail.com", password: PASSWORD } })).status, 200);
        assert.equal((await call("POST", "/api/owner/login", { body: { email: OWNER, password: PASSWORD } })).status, 401, "the default owner is replaced");
      });

      test("10 wrong passwords from one address lock it for 15 minutes; others are not affected", async () => {
        const { call, time } = app(makeStore());
        for (let i = 0; i < 10; i++) assert.equal((await call("POST", "/api/owner/login", { body: { email: OWNER, password: "x" + i }, ip: "9.9.9.9" })).status, 401);
        const locked = await call("POST", "/api/owner/login", { body: { email: OWNER, password: PASSWORD }, ip: "9.9.9.9" });
        assert.equal(locked.status, 429, "even the right password waits");
        assert.equal((await call("POST", "/api/owner/login", { body: { email: OWNER, password: PASSWORD }, ip: "8.8.8.8" })).status, 200, "another address is fine");
        time.now += LOCK_MS + 1;
        assert.equal((await call("POST", "/api/owner/login", { body: { email: OWNER, password: PASSWORD }, ip: "9.9.9.9" })).status, 200, "after 15 minutes");
      });

      test("a right password clears the wrong ones", async () => {
        const { call } = app(makeStore());
        for (let i = 0; i < 9; i++) await call("POST", "/api/owner/login", { body: { email: OWNER, password: "x" }, ip: "7.7.7.7" });
        assert.equal((await call("POST", "/api/owner/login", { body: { email: OWNER, password: PASSWORD }, ip: "7.7.7.7" })).status, 200);
        for (let i = 0; i < 9; i++) assert.equal((await call("POST", "/api/owner/login", { body: { email: OWNER, password: "x" }, ip: "7.7.7.7" })).status, 401);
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
        const { call } = app(makeStore());
        for (const token of [undefined, "", "abc", "0".repeat(64), "g".repeat(64)]) {
          const r = await call("POST", "/api/products", { token, body: GOOD });
          assert.equal(r.status, 401, String(token));
          assert.deepEqual(r.data, { error: "Connect to the shop server as the owner first." });
        }
        assert.equal((await call("DELETE", "/api/products/1001")).status, 401);
        assert.deepEqual((await call("GET", "/api/products/state")).data, { added: [] });
      });

      test("a product is saved and comes back as the store's JavaScript wants it", async () => {
        const { call, signIn, time } = app(makeStore());
        const token = await signIn();
        const r = await call("POST", "/api/products", { token, body: { ...GOOD, bullets: ["  Handmade ", "", "  ", 5, "Two"], seller: "  Aman  " } });
        assert.equal(r.status, 201);
        assert.deepEqual(r.data, {
          id: 1001, cat: "home", art: "box", title: "Clay vase", price: 6.6409, was: 0, rating: 0, n: 0, stock: 4,
          colors: [{ name: "Default", hex: "#8A9BA8" }], bullets: ["Handmade", "Two"], specs: [["Seller", "Aman"]], kw: "", age: 1,
          photo: `/api/products/1001/photo?v=${time.now}`, created: new Date(time.now).toISOString()
        });
        assert.deepEqual(Object.keys(r.data), ["id", "cat", "art", "title", "price", "was", "rating", "n", "stock", "colors", "bullets", "specs", "kw", "age", "photo", "created"]);
        assert.deepEqual((await call("GET", "/api/products/state")).data, { added: [1001] });
        const list = (await call("GET", "/api/products/added")).data;
        assert.deepEqual(list, [r.data]);
        assert.ok(!JSON.stringify(list).includes("base64"), "the list carries a link, not the photo");
      });

      test("the age counts days since it was added", async () => {
        const { call, signIn, time } = app(makeStore());
        const token = await signIn();
        await call("POST", "/api/products", { token, body: GOOD });
        time.now += 3.5 * 24 * 3600 * 1000;
        assert.equal((await call("GET", "/api/products/added")).data[0].age, 4);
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
        const { call, signIn } = app(makeStore());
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
        assert.deepEqual((await call("GET", "/api/products/state")).data, { added: [] }, "nothing was saved");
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
        const { call, signIn } = app(makeStore());
        const token = await signIn();
        const ids = [];
        for (let i = 0; i < 3; i++) ids.push((await call("POST", "/api/products", { token, body: GOOD })).data.id);
        assert.deepEqual(ids, [1001, 1002, 1003]);
        assert.equal((await call("DELETE", "/api/products/1003", { token })).status, 200);
        assert.equal((await call("POST", "/api/products", { token, body: GOOD })).data.id, 1004, "1003 is not given again");
        assert.deepEqual((await call("GET", "/api/products/state")).data, { added: [1001, 1002, 1004] });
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
        assert.equal(r.headers.get("Access-Control-Allow-Methods"), "GET, POST, DELETE");
        const allowed = r.headers.get("Access-Control-Allow-Headers").split(",").map(s => s.trim().toLowerCase());
        for (const h of ["content-type", "authorization", "ngrok-skip-browser-warning"]) assert.ok(allowed.includes(h), h);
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
        const { call } = app(makeStore(), { OWNER_PASSWORD: PASSWORD, CORS_ORIGINS: "http://localhost:8080, https://shop.example" });
        assert.equal((await call("GET", "/api/health", { origin: "http://localhost:8080" })).headers.get("Access-Control-Allow-Origin"), "http://localhost:8080");
        assert.equal((await call("GET", "/api/health", { origin: ORIGIN })).headers.get("Access-Control-Allow-Origin"), null);
      });
    });

    test("a database problem is a 500 JSON answer, not a crash", async () => {
      const store = makeStore();
      store.productIds = async () => { throw new Error("the database is busy"); };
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
    assert.equal(toJson({ ...base, created: now - 40 * 86400000 }, now).age, 41);
    assert.equal(toJson({ ...base, created: now + 5 * 86400000 }, now).age, 1);
    assert.equal(toJson({ ...base, created: Date.UTC(2026, 0, 2, 3, 4, 5, 6) }, now).created, "2026-01-02T03:04:05.006Z");
  });
});

if (sqliteAvailable) {
  describe("D1 store: things only the real SQL can show", () => {
    test("the tables are made once, and a database with products keeps its numbering", async () => {
      const db = openD1();
      const first = new D1Store(db);
      await first.setUp();
      await first.insert({ cat: "home", art: "box", title: "one", price: 1, was: 0, rating: 0, n: 0, stock: 1, kw: "", colors: [], bullets: [], specs: [], photo: PHOTO, created: 1 });
      await first.setUp(); // again: nothing is lost
      assert.deepEqual(await first.productIds(), [1001]);
      // a new store object on the same database (a new request)
      const second = new D1Store(db);
      await second.setUp();
      assert.equal(await second.insert({ cat: "home", art: "box", title: "two", price: 1, was: 0, rating: 0, n: 0, stock: 1, kw: "", colors: [], bullets: [], specs: [], photo: PHOTO, created: 2 }), 1002);
    });

    test("old rows in the database (added by hand) are counted when the numbering starts", async () => {
      const db = openD1();
      await db.batch([db.prepare(`CREATE TABLE products (id INTEGER PRIMARY KEY, cat TEXT NOT NULL, art TEXT NOT NULL DEFAULT 'box', title TEXT NOT NULL, price REAL NOT NULL, was REAL NOT NULL DEFAULT 0,
        rating REAL NOT NULL DEFAULT 0, n INTEGER NOT NULL DEFAULT 0, stock INTEGER NOT NULL DEFAULT 0, kw TEXT NOT NULL DEFAULT '', colors TEXT NOT NULL, bullets TEXT NOT NULL, specs TEXT NOT NULL, photo TEXT NOT NULL, created INTEGER NOT NULL)`)]);
      await db.prepare("INSERT INTO products (id, cat, title, price, colors, bullets, specs, photo, created) VALUES (2500, 'home', 'old', 1, '[]', '[]', '[]', 'x', 1)").run();
      const store = new D1Store(db);
      await store.setUp();
      assert.equal(await store.insert({ cat: "home", art: "box", title: "new", price: 1, was: 0, rating: 0, n: 0, stock: 1, kw: "", colors: [], bullets: [], specs: [], photo: PHOTO, created: 3 }), 2501);
    });

    test("the password lock and the owner's token live in the database, not in the server's memory", async () => {
      const db = openD1();
      const one = app(new D1Store(db));
      const token = await one.signIn();
      // a different server object (another Cloudflare machine) on the same database
      const two = app(new D1Store(db));
      assert.equal((await two.call("POST", "/api/products", { token, body: GOOD })).status, 201);
      for (let i = 0; i < 10; i++) await one.call("POST", "/api/owner/login", { body: { email: OWNER, password: "x" }, ip: "5.5.5.5" });
      assert.equal((await two.call("POST", "/api/owner/login", { body: { email: OWNER, password: PASSWORD }, ip: "5.5.5.5" })).status, 429);
    });

    test("the token itself is not in the database, only its hash", async () => {
      const db = openD1();
      const { signIn } = app(new D1Store(db));
      const token = await signIn();
      const rows = (await db.prepare("SELECT token_hash, email FROM owner_sessions").all()).results;
      assert.equal(rows.length, 1);
      assert.notEqual(rows[0].token_hash, token);
      assert.match(rows[0].token_hash, /^[0-9a-f]{64}$/);
    });

    test("ended sign-ins and old wrong passwords are cleaned up", async () => {
      const db = openD1();
      const { call, signIn, time } = app(new D1Store(db));
      await signIn();
      await call("POST", "/api/owner/login", { body: { email: OWNER, password: "x" }, ip: "4.4.4.4" });
      time.now += SESSION_MS + LOCK_MS;
      await signIn();
      await call("POST", "/api/owner/login", { body: { email: OWNER, password: "x" }, ip: "3.3.3.3" });
      assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM owner_sessions").first()).n, 1);
      assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM login_misses").first()).n, 1);
    });
  });
}
