/* store.test.js - Unit tests for the store's own JavaScript (public/js).  Run:  npm test
   The browser files are loaded in the order index.html lists them, into a pretend browser
   (node:vm with a fake page and localStorage). No browser, server or internet needed.
   main.js is left out: it starts the page (menus, buttons, events) as soon as it loads. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), path = require("path"), vm = require("vm");

const PUBLIC = path.join(__dirname, "..", "public");
const SCRIPTS = [...fs.readFileSync(path.join(PUBLIC, "index.html"), "utf8").matchAll(/<script src="([^"?]+)/g)]
  .map(m => m[1]).filter(f => f !== "js/main.js");
const OWNER = "amanecdy@gmail.com";
const PHOTO = "data:image/jpeg;base64,AAAA";
const plain = v => JSON.parse(JSON.stringify(v)); // objects made inside the pretend browser, as plain objects

/* A fake page element: enough for the code under test (it only sets text and attributes) */
const fakeEl = () => ({
  textContent: "", innerHTML: "", value: "", hidden: false, dataset: {}, style: { setProperty() {} },
  classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
  setAttribute() {}, getAttribute: () => null, removeAttribute() {}, hasAttribute: () => false,
  addEventListener() {}, appendChild() {}, prepend() {}, insertAdjacentHTML() {}, focus() {},
  querySelector: () => null, querySelectorAll: () => [], closest: () => null
});

/* Opens the store as a signed-in shopper (guest: true = nobody signed in). saved = what is already in localStorage.
   server: true = opened with start.bat (http://localhost:8080) and a shop server at LOCAL_SERVER, false = index.html double-clicked.
   github: opened on the live site (GitHub Pages); its value is the shop server's address in SHOP_SERVER ("" = none yet). */
const LOCAL_SERVER = "https://shop.test";
function openStore({ lang = "en", email = "shopper@example.com", server = true, saved = {}, github, guest = false } = {}) {
  const user = { id: "u1", first: "Asha", last: "Rai", email, google: "g-1", created: "2026-11-01T09:00:00.000Z", logins: [{ at: "2026-11-09T09:00:00.000Z", via: "Google" }] };
  const data = new Map(Object.entries({ "bz:lang": lang, ...(guest ? {} : { "bz:users": [user], "bz:session": { id: user.id } }), ...saved })
    .map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]));
  const storage = { getItem: k => (data.has(k) ? data.get(k) : null), setItem: (k, v) => { data.set(k, String(v)); }, removeItem: k => { data.delete(k); } };
  const els = new Map();
  const document = {
    documentElement: fakeEl(), body: fakeEl(), head: fakeEl(), hidden: false, addEventListener() {}, createElement: fakeEl,
    querySelector: s => { if (!els.has(s)) els.set(s, fakeEl()); return els.get(s); }, querySelectorAll: () => []
  };
  const location = github !== undefined ? { protocol: "https:", hostname: "amanchaudhary21.github.io", origin: "https://amanchaudhary21.github.io", hash: "" }
    : server ? { protocol: "http:", hostname: "localhost", origin: "http://localhost:8080", hash: "" }
      : { protocol: "file:", hostname: "", origin: "null", hash: "" };
  const moves = { reloads: 0, replaced: [] }; // how often the page was reloaded, and which addresses it was switched to without a new history step
  location.reload = () => { moves.reloads++; };
  const ctx = vm.createContext({
    document, location, localStorage: storage, sessionStorage: storage, navigator: {}, console, atob, URLSearchParams, AbortSignal,
    crypto: require("crypto").webcrypto, history: { pushState() {}, replaceState: (_s, _t, url) => { moves.replaced.push(url); } }, matchMedia: () => ({ matches: false }), scrollTo() {},
    setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, addEventListener() {}, confirm: () => true,
    fetch: async () => { throw new Error("no internet in unit tests"); }
  });
  ctx.window = ctx;
  const shopServer = github !== undefined ? github : LOCAL_SERVER;
  for (const f of SCRIPTS) {
    let code = fs.readFileSync(path.join(PUBLIC, f), "utf8");
    if (f === "js/core/data.js") { // each test says which server there is, whatever address data.js has now
      const line = /const SHOP_SERVER = "[^"]*";/;
      assert.match(code, line, "data.js: SHOP_SERVER line not found");
      code = code.replace(line, () => `const SHOP_SERVER = ${JSON.stringify(shopServer)};`);
    }
    vm.runInContext(code, ctx, { filename: f });
  }
  vm.runInContext("function syncSearch() {}", ctx); // main.js's version (not loaded) keeps the search box in step
  return { run: code => vm.runInContext(code, ctx), data, moves, text: sel => els.has(sel) ? els.get(sel).textContent : "",
    el: sel => { if (!els.has(sel)) els.set(sel, fakeEl()); return els.get(sel); } };
}
/* a product as the shop server keeps it: prices in US dollars */
const saved = (id, usd, more = {}) => ({ id, cat: "home", art: "box", title: "Item " + id, usd, usdWas: 0, price: usd, was: 0, rating: 0, n: 0,
  stock: 50, colors: [{ name: "Default", hex: "#8A9BA8" }], bullets: ["Nice"], specs: [["Seller", "Aman"]], kw: "", age: 1, photo: PHOTO, mine: true, ...more });
/* the dollars the Sell page saves for a price typed in rupees: saved(1001, rs(1000)) costs रू 1,000 */
const rs = rupees => Math.round(rupees / 150.58 * 10000) / 10000;
const withProducts = (list, opts = {}) => openStore({ ...opts, saved: { "bz:srvAdded": list, ...(opts.saved || {}) } });

/* ---------- languages ---------- */
test("every browser file loads, in the order index.html gives", () => {
  assert.ok(SCRIPTS.length >= 12);
  const s = openStore();
  assert.equal(s.run("typeof VIEWS.home"), "function");
});

test("t() translates, fills in {names}, and falls back to English", () => {
  const en = openStore(), ne = openStore({ lang: "ne" });
  assert.equal(en.run('t("Add to cart")'), "Add to cart");
  assert.equal(en.run("t")("Hi {n}, {m}", { n: "Aman" }), "Hi Aman, {m}");
  assert.equal(ne.run('t("Sign out")'), ne.run('I18N.ne["Sign out"]'));
  assert.notEqual(ne.run('t("Sign out")'), "Sign out");
  assert.equal(ne.run('t("Some text nobody translated")'), "Some text nobody translated");
});

test("an unknown or old saved language (xx, hi, ja) falls back to Nepali, the default", () => {
  for (const lang of ["xx", "hi", "ja"]) assert.equal(openStore({ lang }).run("LANG"), "ne", lang);
});

test("the shop speaks only Nepali and English: no Hindi or Japanese file, menu row or saved copy", () => {
  assert.deepEqual(plain(openStore().run("LANGS.map(l => l[0])")), ["ne", "en"]);
  const menu = openStore().run('langPicker("x")');
  assert.deepEqual([...menu.matchAll(/<option value="(\w+)"/g)].map(m => m[1]), ["ne", "en"]);
  assert.deepEqual(fs.readdirSync(path.join(PUBLIC, "js", "i18n")), ["ne.js"]);
  assert.deepEqual(SCRIPTS.filter(f => /i18n\/(hi|ja)\.js/.test(f)), []);
  assert.match(fs.readFileSync(path.join(PUBLIC, "index.html"), "utf8"), /\(नेपाली, English\)/);
  // sw.js saves these files for offline use: one that does not exist would stop the app from installing
  const sw = fs.readFileSync(path.join(PUBLIC, "sw.js"), "utf8");
  const listed = [...sw.slice(sw.indexOf("const SHELL"), sw.indexOf("];", sw.indexOf("const SHELL"))).matchAll(/"([^"]+\.[a-z]+)"/g)].map(m => m[1]);
  assert.ok(listed.length >= 20 && listed.includes("js/i18n/ne.js"));
  for (const f of listed) assert.ok(fs.existsSync(path.join(PUBLIC, f)), `sw.js lists ${f}, which is missing`);
  assert.doesNotMatch(sw, /i18n\/(hi|ja)\.js/);
});

test("every t(\"...\") text in the code is translated into Nepali, with the same {names}", () => {
  const code = ["core", "pages"].flatMap(d => fs.readdirSync(path.join(PUBLIC, "js", d)).map(f => path.join(PUBLIC, "js", d, f)))
    .concat(path.join(PUBLIC, "js", "main.js")).map(f => fs.readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "")).join("\n");
  const texts = new Set([...code.matchAll(/\bt\(\s*"((?:[^"\\]|\\.)*)"/g)].map(m => JSON.parse(`"${m[1]}"`)));
  assert.ok(texts.size > 250);
  const names = s => (s.match(/\{\w+\}/g) || []).sort().join(" ");
  for (const lang of ["ne"]) {
    const dict = plain(openStore({ lang }).run(`I18N.${lang}`));
    assert.deepEqual([...texts].filter(s => !(s in dict)), [], `${lang}.js is missing translations`);
    for (const [en, tr] of Object.entries(dict)) assert.equal(names(tr), names(en), `${lang}: ${en}`);
  }
});

test("every data-t text in index.html is translated into Nepali", () => {
  const html = fs.readFileSync(path.join(PUBLIC, "index.html"), "utf8");
  const texts = [...html.matchAll(/<(\w+)[^>]*\sdata-t(?=[\s>])[^>]*>([\s\S]*?)<\/\1>/g)].map(m => m[2].trim().replace(/\s+/g, " "));
  assert.ok(texts.length >= 6);
  const dict = plain(openStore({ lang: "ne" }).run("I18N.ne"));
  assert.deepEqual(texts.filter(s => !(s in dict)), []);
});

test("the footer speaks as a real shop: About Katharshop and Shop with us, no demo text or Store rules", () => {
  const html = fs.readFileSync(path.join(PUBLIC, "index.html"), "utf8");
  const foot = html.slice(html.indexOf('<footer class="foot">'), html.indexOf("</footer>"));
  assert.deepEqual([...foot.matchAll(/<h3 data-t>([^<]+)<\/h3>/g)].map(m => m[1]), ["About Katharshop", "Shop with us", "Help"]);
  assert.doesNotMatch(foot, /demo|practice|Store rules|Coupons|freeShipNote|resetBtn|topBtn/i);
  // main.js stops at the first element it can't find, so it must not look for the removed ones
  assert.doesNotMatch(fs.readFileSync(path.join(PUBLIC, "js", "main.js"), "utf8"), /freeShipNote|resetBtn|topBtn/);
  for (const f of ["privacy.html", "js/pages/sell.js"]) assert.doesNotMatch(fs.readFileSync(path.join(PUBLIC, f), "utf8"), /Reset demo data/, f);
});

test("the store is a real shop: no demo, practice, pretend or sample wording anywhere a shopper can see it", () => {
  const read = f => fs.readFileSync(path.join(PUBLIC, f), "utf8");
  const shown = ["core", "pages"].flatMap(d => fs.readdirSync(path.join(PUBLIC, "js", d)).map(f => `js/${d}/${f}`))
    .concat(["js/main.js", "index.html", "privacy.html", "manifest.webmanifest"]);
  for (const f of shown) {
    const text = read(f).replace(/\/\*[\s\S]*?\*\//g, "").replace(/<!--[\s\S]*?-->/g, ""); // comments are for developers
    assert.doesNotMatch(text, /\bdemo\b|practice|pretend|sample|made-up/i, f);
  }
  assert.doesNotMatch(read("index.html"), /demo-bar/);
  // Nepali: डेमो (demo), काल्पनिक (pretend), नमुना (sample); अभ्यास alone means training, as in sports gear
  const ne = Object.values(plain(openStore({ lang: "ne" }).run("I18N.ne"))).join("\n");
  assert.doesNotMatch(ne, /डेमो|काल्पनिक|नमुना|अभ्यासको अर्डर|अभ्यासका लागि/);
  const s = withProducts([saved(1001, rs(1000))], { lang: "en" });
  s.run("cartAdd(1001, 1)");
  assert.match(s.run('summaryInner("checkout")'), />Place order</);
});

test("numbers and dates in Nepali use Devanagari digits and lakh grouping", () => {
  const ne = openStore({ lang: "ne" });
  assert.equal(ne.run("num(150580)"), "१,५०,५८०");
  assert.equal(ne.run("num(2.5, 1)"), "२.५");
  assert.equal(ne.run("fmtDate")(new Date(2026, 10, 9).getTime(), { month: "long", day: "numeric" }), "नोभेम्बर ९");
  assert.equal(openStore({ lang: "en" }).run("num(1234567)"), "1,234,567");
});

/* ---------- money ---------- */
test("prices are in Nepali rupees in every language, with the language's own digits", () => {
  assert.equal(openStore({ lang: "ne" }).run("money(1882)"), "रू १,८८२");
  assert.equal(openStore({ lang: "en" }).run("money(1882)"), "रू 1,882");
  assert.equal(openStore().run("money(-300)"), "-रू 300");
  for (const lang of ["ne", "en"]) assert.equal(openStore({ lang }).run("CUR.code"), "NPR", lang);
});

test("an amount in another currency shows in that currency (old orders)", () => {
  assert.equal(openStore().run('money(1999, "JPY")'), "￥1,999");
  assert.equal(openStore().run('money(12.5, "USD")'), "$12.50");
});

test("dollar prices become whole rupees in every language", () => {
  for (const lang of ["ne", "en"]) assert.equal(openStore({ lang }).run("toCur(12.5)"), 1882, lang); // 12.5 x 150.58 = 1882.25
});

test("a price typed in rupees on the Sell page comes back exactly as typed", () => {
  for (const lang of ["ne", "en"]) {
    const s = openStore({ lang }), toUsd = s.run("toUsd"), toCur = s.run("toCur");
    for (let amount = 1; amount <= 100000; amount++) if (toCur(toUsd(amount)) !== amount) assert.fail(`${lang}: रू ${amount} came back as ${toCur(toUsd(amount))}`);
  }
});

test("an old order paid in dollars or yen counts in rupees", () => {
  assert.equal(openStore({ lang: "en" }).run('fromCur(10, "USD")'), 1506); // 10 x 150.58 = 1505.8
  assert.equal(openStore().run('fromCur(1583, "JPY")'), 1506);              // ￥1,583 is about $10
  assert.equal(openStore().run('fromCur(1506, "NPR")'), 1506);
  assert.equal(openStore().run('fromCur(7, "XYZ")'), 1054); // unknown currency: treated as dollars
});

test("delivery is free and there are no coupons: no delivery fees, free-delivery limit or coupon codes left", () => {
  for (const lang of ["ne", "en"]) {
    const s = openStore({ lang });
    assert.equal(s.run("[typeof FREE_SHIP_MIN, typeof SHIP_STD, typeof SHIP_EXP, typeof COUPONS, typeof shopFee].join()"), "undefined,undefined,undefined,undefined,undefined", lang);
    assert.equal(s.run("'coupon' in state || 'ship' in state"), false, lang);
  }
});

test("the price filter goes under रू 50, 50-100, 100-200 ... 1,000-2,000, then रू 2,000 and above", () => {
  for (const lang of ["ne", "en"]) assert.deepEqual(plain(openStore({ lang }).run("PRICE_BANDS.map(b => b[0])")),
    ["", "0-50", "50-100", "100-200", "200-300", "300-400", "400-500", "500-1000", "1000-2000", "2000-"], lang);
  const en = plain(openStore({ lang: "en" }).run("PRICE_BANDS.map(b => b[1])"));
  assert.deepEqual([en[1], en[2], en[7], en[8], en[9]], ["Under रू 50", "रू 50 to रू 100", "रू 500 to रू 1,000", "रू 1,000 to रू 2,000", "रू 2,000 and above"]);
  assert.equal(openStore({ lang: "ne" }).run("PRICE_BANDS[8][1]"), "रू १,००० देखि रू २,०००");
});

test("the department bar has no Today's deals link (the deals page is still reachable from the home page)", () => {
  // main.js builds the bar but is not loaded in these tests, so read its code
  const main = fs.readFileSync(path.join(PUBLIC, "js", "main.js"), "utf8");
  const nav = main.slice(main.indexOf('$("#catNav").innerHTML'), main.indexOf("hscroll(", main.indexOf('$("#catNav").innerHTML')));
  assert.match(nav, /<li><a href="#\/s" data-cat="all">/);
  assert.doesNotMatch(nav, /deal/i);
  assert.doesNotMatch(fs.readFileSync(path.join(PUBLIC, "css", "style.css"), "utf8"), /a\.deal\b/);
  assert.equal(openStore().run('parse("/deals").mode'), "deals");
});

/* ---------- products ---------- */
test("saved products load at start: no photo = skipped, prices from before currencies were dollars", () => {
  const s = withProducts([saved(1001, 10), { ...saved(1002, 0), usd: undefined, price: 20 }, { ...saved(1003, 5), photo: "" }], { lang: "en" });
  assert.deepEqual(plain(s.run("P.map(p => [p.id, p.usd, p.price])")), [[1001, 10, 1506], [1002, 20, 3012]]);
  assert.equal(s.run("PM.has(1003)"), false);
});

test("opened from a double-clicked index.html, the store uses this browser's own products (bz:mine)", () => {
  const s = openStore({ server: false, saved: { "bz:mine": [saved(1001, 3)], "bz:srvAdded": [saved(1002, 4)] } });
  assert.equal(s.run("API_URL"), "");
  assert.deepEqual(plain(s.run("P.map(p => p.id)")), [1001]);
});

test("a product from the shop server gets its price in rupees and keeps the dollars", () => {
  const p = plain(openStore({ lang: "en" }).run("fromServer")({
    id: 1001, cat: "home", art: "box", title: "Clay vase", price: 13.2753, was: 0, rating: 0, n: 0, stock: 4, // रू 1,999 typed on the Sell page
    colors: [{ name: "Default", hex: "#8A9BA8" }], bullets: ["Made by hand"], specs: [["Seller", "Aman"]], kw: "", age: 1, photo: PHOTO, created: "2026-11-09T00:00:00.000Z"
  }));
  assert.equal(p.price, 1999);
  assert.equal(p.usd, 13.2753);
  assert.equal(p.mine, true);
  assert.equal(p.photo, PHOTO);
});

const WORKER = "https://katharshop-api.aman.workers.dev";
/* a product as the online server sends it: its photo is a link, not the picture */
const online = (id, more = {}) => ({ id, cat: "home", art: "box", title: "Clay vase", price: 6.641, was: 0, rating: 0, n: 0, stock: 4,
  colors: [{ name: "Default", hex: "#8A9BA8" }], bullets: ["Made by hand"], specs: [["Seller", "Aman"]], kw: "", age: 1,
  photo: `/api/products/${id}/photo?v=1794706702484`, created: "2026-11-15T01:02:03.456Z", ...more });

test("the online server sends a photo as a link: the store puts the server's address in front of it", () => {
  const live = openStore({ lang: "en", github: WORKER });
  assert.equal(live.run("API_URL"), WORKER);
  const p = plain(live.run("fromServer")(online(1001)));
  assert.equal(p.photo, WORKER + "/api/products/1001/photo?v=1794706702484");
  assert.match(live.run("art")(p), /<img src="https:\/\/katharshop-api\.aman\.workers\.dev\/api\/products\/1001\/photo\?v=1794706702484"/);
  // opened with start.bat: the same shop server
  assert.equal(plain(openStore().run("fromServer")(online(1001))).photo, LOCAL_SERVER + "/api/products/1001/photo?v=1794706702484");
  // a picture that is a data: text stays as it is
  assert.equal(plain(live.run("fromServer")(online(1002, { photo: PHOTO }))).photo, PHOTO);
});

test("products the online server sent last time show straight away on the next visit, with their photo links", () => {
  const s = openStore({ lang: "en", github: WORKER, saved: { "bz:srvAdded": [saved(1001, 6.641, { photo: WORKER + "/api/products/1001/photo?v=1" })] } });
  assert.deepEqual(plain(s.run("P.map(p => [p.id, p.photo])")), [[1001, WORKER + "/api/products/1001/photo?v=1"]]);
});

test("no server yet (live site, SHOP_SERVER empty): added items stay in the owner's browser, and the Sell page says so", () => {
  const s = openStore({ email: OWNER, github: "" });
  assert.equal(s.run("API_URL"), "");
  const html = s.run("VIEWS.sell({}).html");
  assert.match(html, /id="saveNote"/);
  assert.match(html, /Saved only in this browser<\/b>/);
  assert.match(html, /Other shoppers can't see the items you add/);
  assert.doesNotMatch(html, /id="saveLive"|id="h-server"/, "nothing to check, no password box");
  assert.equal(s.run("VIEWS.sell({}).mount"), null);
  // the same, in Nepali
  assert.match(openStore({ email: OWNER, github: "", lang: "ne" }).run("VIEWS.sell({}).html"), /यही ब्राउजरमा मात्र सुरक्षित हुन्छ<\/b>/);
});

test("with a server but no owner token, the Sell page asks to sign in with Google again (no password)", () => {
  const html = openStore({ email: OWNER, github: WORKER }).run("VIEWS.sell({}).html");
  assert.match(html, /Sign in again to save online<\/b>/);
  assert.match(html, /data-act="signin" data-reason="sell"/);
  assert.match(html, /id="saveLive"/);
  assert.doesNotMatch(html, /class="note save-note ok"|password/i);
});

test("connected: the Sell page says the items are saved online, and where", () => {
  const s = openStore({ email: OWNER, github: WORKER, saved: { "bz:ownerToken": "t0ken" } });
  const html = s.run("VIEWS.sell({}).html");
  assert.match(html, /class="note save-note ok" id="saveNote"/);
  assert.match(html, /Saved online<\/b>/);
  assert.match(html, /online database \(katharshop-api\.aman\.workers\.dev\)/, "the owner sees the address");
  assert.doesNotMatch(html, /data-act="signin"/);
  const ne = openStore({ email: OWNER, github: WORKER, lang: "ne", saved: { "bz:ownerToken": "t0ken" } }).run("VIEWS.sell({}).html");
  assert.match(ne, /अनलाइन सुरक्षित छ<\/b>/);
  assert.match(ne, /\(katharshop-api\.aman\.workers\.dev\)/);
});

test("the Sell page asks the server how it is, and says it", async () => {
  const check = async (answer, { lang = "en", token = "t0ken" } = {}) => {
    const s = openStore({ email: OWNER, github: WORKER, lang, saved: token ? { "bz:ownerToken": token } : {} });
    const classes = new Set(["ok"]); // what the note starts with
    Object.assign(s.el("#saveNote").classList, { remove: c => classes.delete(c), toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) });
    s.el("#saveLive"); s.run(`globalThis.asked = []; globalThis.fetch = async (url, o) => { asked.push(url); ${answer} }`);
    await s.run("checkShopServer()");
    return { say: s.text("#saveLive"), classes: [...classes].sort(), asked: plain(s.run("asked")) };
  };
  const ok = await check("return { ok: true, json: async () => ({ ok: true, products: 3 }) };");
  assert.equal(ok.say, "The shop server is working. Items online: 3.");
  assert.deepEqual(ok.classes, ["ok"]);
  assert.deepEqual(ok.asked, [WORKER + "/api/health"]);
  assert.equal((await check("return { ok: true, json: async () => ({ ok: true, products: 3 }) };", { lang: "ne" })).say, "पसलको सर्भर चलिरहेको छ। अनलाइन सामान: ३।");
  const down = await check('throw new Error("offline");');
  assert.equal(down.say, "Can't reach the shop server. Check the internet, then try again.");
  assert.deepEqual(down.classes, ["bad"]);
  const broken = await check("return { ok: false, status: 500, json: async () => ({}) };");
  assert.equal(broken.say, "The shop server could not do that (error 500).");
  assert.deepEqual(broken.classes, ["bad"]);
});

/* the shop with a pretend server: answer(method, path, body) gives [status, data]; asked = what the shop asked for */
function withServer(answer, list, opts = {}) {
  const s = withProducts(list, { github: WORKER, lang: "en", ...opts }), asked = [];
  s.run("this").fetch = async (url, o = {}) => {
    const method = o.method || "GET", p = url.replace(WORKER + "/api", ""), body = o.body ? JSON.parse(o.body) : undefined;
    asked.push([method, p, body, (o.headers || {}).Authorization]);
    const [status, data] = answer(method, p, body);
    return { ok: status < 300, status, json: async () => data, text: async () => JSON.stringify(data) };
  };
  s.run("var went = [], toasts = [], redrawn = 0; go = p => { went.push(p); }; toast = m => { toasts.push(m); }; rerender = () => { redrawn++; }");
  return Object.assign(s, { asked });
}

test("what the owner changes and what others buy shows up by itself: new, changed and deleted products, and the cart never holds more than is left", async () => {
  let rev = 5, products = [online(1001, { stock: 2, price: 10 }), online(1003)];
  const s = withServer((m, p) => [200, p === "/products/state" ? { rev } : { rev, products }], [saved(1001, 6.641, { stock: 9 }), saved(1002, 5)]);
  s.run("cartAdd(1001, 6); cartAdd(1002, 1)");
  await s.run("syncShop()");
  assert.deepEqual(plain(s.run("P.map(p => [p.id, p.stock, p.usd])")), [[1001, 2, 10], [1003, 4, 6.641]]);
  assert.deepEqual(plain(s.run("state.cart")), [{ id: 1001, q: 2 }]);
  assert.equal(s.run("redrawn"), 1);
  await s.run("syncShop()");
  assert.deepEqual(s.asked.map(a => a[1]), ["/products/state", "/products/added", "/products/state"], "nothing changed: the list is not fetched again");
  assert.deepEqual(JSON.parse(s.data.get("bz:srvAdded")).map(p => p.id), [1001, 1003]);
  assert.equal(s.data.get("bz:srvRev"), "5");
});

test("server errors are explained in plain words, and a refused token is forgotten", () => {
  const s = openStore({ lang: "en", github: WORKER, saved: { "bz:ownerToken": "t0ken" } });
  assert.equal(s.run("serverError")({ status: 500 }), "The shop server could not do that (error 500).");
  assert.equal(s.run("serverError")(new Error("Failed to fetch")), "Can't reach the shop server. Check the internet, then try again.");
  assert.equal(s.run("ownerToken()"), "t0ken");
  assert.match(s.run("serverError")({ status: 401 }), /sign in with Google again as the owner/);
  assert.equal(s.run("ownerToken()"), "", "the old token is thrown away, so the page asks to sign in again");
});

test("art() shows the photo, names it only when asked, and never lets a quote break out", () => {
  const art = openStore().run("art");
  assert.equal(art({ title: "Vase", photo: PHOTO }), `<span class="art photo"><img src="${PHOTO}" alt="" loading="lazy"></span>`);
  assert.match(art({ title: 'Big "Blue" Vase', photo: PHOTO }, true), /alt="Big &quot;Blue&quot; Vase"/);
  assert.doesNotMatch(art({ title: "x", photo: 'data:image/png" onerror="alert(1)' }), /" onerror="/);
  const drawn = art({ title: "No photo", colors: [{ name: "Default", hex: "#8A9BA8" }] }, true);
  assert.match(drawn, /<svg[^>]+role="img" aria-label="No photo"/);
});

test("a product card escapes its title, and only the owner gets a Delete button", () => {
  const bad = saved(1001, 10, { title: "<img src=x onerror=alert(1)>" });
  const shopper = withProducts([bad]).run("card(PM.get(1001))");
  assert.ok(!shopper.includes("<img src=x"));
  assert.ok(shopper.includes("&lt;img src=x onerror=alert(1)&gt;"));
  assert.ok(!shopper.includes('data-act="unsell"'));
  assert.ok(withProducts([bad], { email: OWNER }).run("card(PM.get(1001))").includes('data-act="unsell"'));
});

test("product cards: sale badge from 20% off, New for new items, disabled when out of stock", () => {
  const s = withProducts([saved(1001, 10, { usdWas: 20 }), saved(1002, 10, { age: 3 }), saved(1003, 10, { stock: 0 })]);
  assert.match(s.run("card(PM.get(1001))"), /badge sale">-50%/);
  assert.match(s.run("card(PM.get(1002))"), /class="badge">New</);
  assert.match(s.run("card(PM.get(1003))"), /disabled>Unavailable</);
});

test("shoppers see how many are left: the number, and 'Only' from 5 down", () => {
  const s = withProducts([saved(1001, 10, { stock: 12 }), saved(1002, 10, { stock: 3 }), saved(1003, 10, { stock: 0 })]);
  assert.match(s.run("card(PM.get(1001))"), /class="stock-ok">12 left in stock</);
  assert.match(s.run("card(PM.get(1002))"), /class="stock-low">Only 3 left in stock</);
  assert.doesNotMatch(s.run("card(PM.get(1003))"), /left in stock/); // out of stock: "Currently unavailable" instead
  assert.match(s.run("VIEWS.product({ id: 1001 }).html"), /class="stock-ok">12 left in stock</);
  assert.match(s.run("VIEWS.product({ id: 1002 }).html"), /Only 3 left in stock\. Order soon\./);
  s.run("cartAdd(1001, 1)");
  assert.match(s.run("VIEWS.cart({}).html"), /12 left in stock/);
  assert.match(withProducts([saved(1001, 10, { stock: 12 })], { lang: "ne" }).run("card(PM.get(1001))"), /स्टकमा १२ वटा बाँकी/);
});

test("search: every word must match; title beats department; the department filter narrows it", () => {
  const s = withProducts([saved(1001, 10, { title: "Blue Clay Vase", cat: "home" }), saved(1002, 10, { title: "Blue Running Shoes", cat: "sports" }),
    saved(1003, 10, { title: "Green Tea", cat: "grocery" })]);
  const find = (q, cat = "") => plain(s.run("baseList")({ mode: "search", q, cat }).map(p => p.id));
  assert.deepEqual(find("blue").sort(), [1001, 1002]);
  assert.deepEqual(find("BLUE vase"), [1001]);
  assert.deepEqual(find("kitchen"), [1001]); // the department is called "Home & Kitchen"
  assert.deepEqual(find("blue", "sports"), [1002]);
  assert.deepEqual(find("red"), []);
  assert.deepEqual(plain(s.run("baseList")({ mode: "cat", cat: "grocery" }).map(p => p.id)), [1003]);
});

test("filters: price band, typed price range and sorting", () => {
  const s = withProducts([saved(1001, rs(80)), saved(1002, rs(450), { usdWas: rs(600) }), saved(1003, rs(1500), { stock: 0 })]);
  const ids = setup => { s.run("LF = fresh('test')"); Object.assign(s.run("LF"), setup); return plain(s.run("applyFilters(P)").map(p => p.id)); };
  assert.deepEqual(ids({}), [1001, 1002, 1003]); // out-of-stock and full-price items are always listed
  assert.deepEqual(ids({ band: "50-100" }), [1001]);
  assert.deepEqual(ids({ band: "400-500" }), [1002]);
  assert.deepEqual(ids({ band: "1000-2000" }), [1003]);
  assert.deepEqual(ids({ sort: "price-desc" }), [1003, 1002, 1001]);
  assert.deepEqual(ids({ min: "100", max: "999" }), [1002]);
});

test("the filter panel has only Category and Price (no customer rating or availability)", () => {
  const html = openStore({ lang: "en" }).run("filtersHtml")({ mode: "search", q: "" });
  assert.deepEqual([...html.matchAll(/<h3>([^<]+)<\/h3>/g)].map(m => m[1]), ["Category", "Price"]);
  assert.doesNotMatch(html, /frate|fstock|fsale|stars and up/);
  assert.deepEqual(Object.keys(plain(openStore().run("fresh('x')"))).sort(), ["band", "cat", "key", "max", "min", "sort"]);
});

test("live: the server's message shows a new product at once; an old message is ignored; a broken line opens again, a hidden store closes it", () => {
  const s = withServer(() => [200, { rev: 0 }], []);
  const lines = [], timers = [];
  s.run("this").WebSocket = class { constructor(url) { this.url = url; lines.push(this); } close() { this.closed = true; this.onclose(); } };
  s.run("this").setTimeout = f => { timers.push(f); };
  s.run("goLive(); goLive()");
  assert.deepEqual(lines.map(l => l.url), [WORKER.replace("https", "wss") + "/api/live"], "one line only");
  lines[0].onmessage({ data: JSON.stringify({ rev: 7, products: [online(1001)] }) });
  assert.deepEqual(plain(s.run("P.map(p => p.id)")), [1001]);
  assert.equal(s.run("redrawn"), 1);
  lines[0].onmessage({ data: JSON.stringify({ rev: 6, products: [] }) });
  assert.equal(s.run("P.length"), 1);
  lines[0].onclose();
  timers.pop()();
  assert.equal(lines.length, 2);
  s.run("stopLive()");
  assert.equal(lines[1].closed, true);
  assert.equal(timers.length, 0, "closed on purpose: it does not open by itself");
});

/* ---------- cart, wish list, totals ---------- */
test("cart: never more than the stock or 10, out-of-stock items can't be added, counts update", () => {
  const s = withProducts([saved(1001, 10, { stock: 3 }), saved(1002, 20), saved(1003, 5, { stock: 0 })]);
  assert.equal(s.run("cartAdd(1003)"), false);
  assert.equal(s.run("cartAdd(999)"), false); // no such product
  s.run("cartAdd(1001, 5); cartAdd(1001, 1); cartAdd(1002, 20)");
  assert.deepEqual(plain(s.run("state.cart")), [{ id: 1001, q: 3 }, { id: 1002, q: 10 }]);
  assert.equal(s.text("#cartCount"), "13");
  s.run("cartSet(1001, 0); cartSet(1002, 4)");
  assert.deepEqual(JSON.parse(s.data.get("bz:u1:cart")), [{ id: 1002, q: 4 }]);
  assert.equal(s.text("#cartCount"), "4");
});

test("a cart saved by the older version (with a colour number) still works", () => {
  const s = withProducts([saved(1001, 10)], { saved: { "bz:u1:cart": [{ id: 1001, v: 0, q: 2 }, { id: 4242, v: 0, q: 1 }] } });
  assert.equal(s.run("state.cart.length"), 1); // the product that is gone is dropped
  s.run("cartAdd(1001, 1)");
  assert.equal(s.run("state.cart[0].q"), 3);
});

test("totals: the total is just the items (a रू 1 item costs रू 1, not रू 21)", () => {
  const s = withProducts([saved(1001, rs(1)), saved(1002, rs(1000))]);
  const tot = () => { const { count, sub, total, ...rest } = plain(s.run("totals()")); delete rest.items; return { count, sub, total, rest }; };
  assert.deepEqual(tot(), { count: 0, sub: 0, total: 0, rest: {} });
  s.run("cartAdd(1001, 1)");
  assert.deepEqual(tot(), { count: 1, sub: 1, total: 1, rest: {} });
  s.run("cartAdd(1002, 6)");
  assert.deepEqual(tot(), { count: 7, sub: 6001, total: 6001, rest: {} });
});

test("totals are whole rupees", () => {
  const s = withProducts([saved(1001, 0.333)], { lang: "en" }); // 50.14 rupees -> 50
  s.run("cartAdd(1001, 3)");
  const { sub, total } = plain(s.run("totals()"));
  assert.deepEqual({ sub, total }, { sub: 150, total: 150 });
});

test("the order summary shows only Items and Total: no coupon box, free-delivery bar or delivery row", () => {
  for (const lang of ["en", "ne"]) {
    const s = withProducts([saved(1001, rs(1))], { lang });
    s.run("cartAdd(1001, 1)");
    for (const mode of ["cart", "checkout"]) {
      const html = s.run(`summaryInner("${mode}")`);
      assert.equal((html.match(/class="r( total)?"/g) || []).length, 2, `${lang} ${mode}: two rows`);
      assert.ok(html.includes(s.run('t("Items ({n})", { n: num(1) })')) && html.includes(s.run('t("Total")')), `${lang} ${mode}`);
      assert.equal((html.match(new RegExp(s.run("money(1)"), "g")) || []).length, 2, `${lang} ${mode}: रू 1 for the items and रू 1 total`);
      assert.doesNotMatch(html, /coupon|progress|Delivery|डेलिभरी|FREE/i, `${lang} ${mode}`);
    }
  }
});

test("wish list and recently viewed", () => {
  const s = withProducts([1001, 1002, 1003, 1004, 1005, 1006, 1007, 1008, 1009].map(id => saved(id, 1)));
  assert.equal(s.run("toggleWish(1001)"), true);
  assert.equal(s.text("#wishCount"), "1");
  assert.equal(s.run("toggleWish(1001)"), false);
  assert.equal(s.text("#wishCount"), "");
  s.run("[1001, 1002, 1003, 1004, 1005, 1006, 1007, 1008, 1009, 1002].forEach(addRecent)");
  assert.deepEqual(plain(s.run("state.recent")), [1002, 1009, 1008, 1007, 1006, 1005, 1004, 1003]);
});

test("an order is in rupees and empties the cart; an old order paid in yen still shows in yen", () => {
  const old = { id: "BZ-111111", date: "2026-11-01T09:00:00.000Z", items: [{ id: 1001, q: 1, price: 1979 }], cur: "JPY",
    sub: 1979, off: 0, ship: 0, total: 1979, eta: "Nov 3 to Nov 5", pay: "PayPay", to: { name: "Asha", place: "Tokyo, Japan" } };
  const s = withProducts([saved(1001, rs(1000))], { lang: "en", saved: { "bz:u1:orders": [old] } });
  s.run("cartAdd(1001, 2); keepOrder({ id: 'KS-1001', created: Date.now(), items: [{ id: 1001, title: 'Item 1001', q: 2, price: P[0].usd }], to: { name: 'Asha', phone: '9812345678', address: 'Kathmandu', note: '' } }, true)");
  const o = plain(s.run("state.orders[0]"));
  assert.equal(o.cur, "NPR");
  assert.deepEqual(o.items, [{ id: 1001, title: "Item 1001", q: 2, price: 1000 }]);
  assert.equal(o.total, 2000); // no delivery fee
  assert.equal("ship" in o || "off" in o || "coupon" in o, false);
  assert.equal(s.run("state.cart.length"), 0);
  const done = s.run("VIEWS.done({ id: 'KS-1001' }).html");
  assert.match(done, /रू 2,000/);
  assert.doesNotMatch(done, />Delivery<|>Discount</);
  assert.match(s.run("VIEWS.done({ id: 'BZ-111111' }).html"), /￥1,979/);
  // an order from before delivery was free still shows what it was charged
  s.run("state.orders.push({ id: 'BZ-222222', date: '2026-11-10T09:00:00.000Z', items: [{ id: 1001, q: 1, price: 1000 }], cur: 'NPR', sub: 1000, off: 100, coupon: 'WELCOME10', ship: 20, total: 920, eta: 'x', pay: 'eSewa', to: { name: 'Asha' } })");
  const oldDone = s.run("VIEWS.done({ id: 'BZ-222222' }).html");
  assert.match(oldDone, />Delivery<\/span><span>रू 20</);
  assert.match(oldDone, /Discount \(WELCOME10\)/);
});

/* ---------- pages, sign-in, owner ---------- */
test("every page draws without errors, with products in the cart, wish list and orders", () => {
  for (const email of ["shopper@example.com", OWNER]) {
    const s = withProducts([saved(1001, 10, { title: "Blue Clay Vase", usdWas: 15 }), saved(1002, 40, { cat: "sports", stock: 2 })], { email });
    s.run("cartAdd(1001, 2); cartAdd(1002, 1); toggleWish(1002); keepOrder({ id: 'BZ-111111', created: Date.now(), items: [{ id: 1001, title: 'Blue Clay Vase', q: 2, price: 10 }], to: { name: 'Asha', phone: '9812345678', address: 'Kathmandu', note: '' } }, true); cartAdd(1001, 1)");
    const pages = { home: {}, list: { mode: "search", q: "blue", cat: "" }, product: { id: 1001 }, cart: {}, checkout: {}, customers: {}, orders: {},
      wishlist: {}, account: {}, sell: {}, done: { id: "BZ-111111" } };
    for (const [name, route] of Object.entries(pages)) {
      const html = s.run("VIEWS")[name]({ name, ...route }).html;
      assert.ok(html.length > 200, `${name} page for ${email}`);
      assert.doesNotMatch(html, /undefined|NaN|\[object Object\]/, `${name} page for ${email}`);
    }
    assert.match(s.run("VIEWS.product({ id: 1001 }).html"), /Blue Clay Vase/);
    assert.match(s.run("VIEWS.cart({}).html"), /Blue Clay Vase/);
    assert.match(s.run("VIEWS.orders({}).html"), /BZ-111111.*Buy it again/s);
  }
});

test("router: every kind of link opens the right page", () => {
  const parse = path => plain(openStore().run("parse")(path));
  assert.deepEqual(parse("/"), { name: "home" });
  assert.deepEqual(parse("/deals"), { name: "list", mode: "deals" });
  assert.deepEqual(parse("/checkout"), { name: "checkout" });
  assert.deepEqual(parse("/payment"), { name: "home" }); // the old payment page is gone
  assert.deepEqual(parse("/c/home"), { name: "list", mode: "cat", cat: "home" });
  assert.deepEqual(parse("/s/blue%20mug?cat=home"), { name: "list", mode: "search", q: "blue mug", cat: "home" });
  assert.deepEqual(parse("/s"), { name: "list", mode: "search", q: "", cat: "" });
  assert.deepEqual(parse("/p/1001"), { name: "product", id: 1001 });
  assert.deepEqual(parse("/sell?name=Clay%20vase&cat=home"), { name: "sell", title: "Clay vase", cat: "home", edit: 0 });
  assert.equal(parse("/sell?edit=1001").edit, 1001);
  for (const name of ["cart", "checkout", "orders", "wishlist", "account", "customers"]) assert.deepEqual(parse("/" + name), { name });
  assert.deepEqual(parse("/done/BZ-123456"), { name: "done", id: "BZ-123456" });
  assert.deepEqual(parse("/no/such/page"), { name: "home" });
  assert.deepEqual(parse("/s/%E0%A4"), { name: "list", mode: "search", q: "%E0%A4", cat: "" }); // broken link text: no crash
});

test("esc() makes any text safe to put in the page", () => {
  const esc = openStore().run("esc");
  assert.equal(esc(`<a href="x">Tom & 'Jerry'</a>`), "&lt;a href=&quot;x&quot;&gt;Tom &amp; &#39;Jerry&#39;&lt;/a&gt;");
  assert.equal(esc(null), "");
  assert.equal(esc(0), "0");
});

test("only the owner's Google account may sell", () => {
  assert.equal(openStore({ email: OWNER }).run("IS_OWNER"), true);
  assert.equal(openStore().run("IS_OWNER"), false);
  for (const page of ["sell", "customers"]) assert.match(openStore().run(`VIEWS.${page}({}).html`), /Only for the store owner/);
  assert.match(openStore({ email: OWNER }).run("VIEWS.sell({}).html"), /id="sellForm"/);
});

/* ---------- guests: the store opens for everyone, also for ordering ---------- */
test("a guest can look around and fill a cart without signing in: no sign-in screen, the cart is kept as bz:cart", () => {
  const s = withProducts([saved(1001, rs(1000)), saved(1002, rs(500))], { guest: true });
  assert.equal(s.run("USER"), null);
  assert.equal(s.run("IS_OWNER"), false);
  assert.equal(s.run("typeof showLogin"), "undefined"); // the full-page sign-in screen is gone
  s.run("cartAdd(1001, 2); toggleWish(1002); addRecent(1002)");
  assert.deepEqual(plain(JSON.parse(s.data.get("bz:cart"))), [{ id: 1001, q: 2 }]);
  assert.deepEqual(plain(JSON.parse(s.data.get("bz:wish"))), [1002]);
  assert.equal(s.run("totals().count"), 2);
  assert.deepEqual(plain(s.run("[state.orders, state.reviews]")), [[], {}]); // nothing yet
  for (const [name, route] of Object.entries({ home: {}, list: { mode: "search", q: "item", cat: "" }, product: { id: 1001 }, cart: {}, wishlist: {} })) {
    const html = s.run("VIEWS")[name]({ name, ...route }).html;
    assert.ok(html.length > 200, name);
    assert.doesNotMatch(html, /undefined|NaN|\[object Object\]/, name);
  }
  assert.match(s.run("VIEWS.cart({}).html"), /Item 1001/);
});

test("the sign-in is a pop-up now: the old full-page sign-in screen (gate) is gone from the code and the style sheet", () => {
  const read = (...f) => fs.readFileSync(path.join(PUBLIC, ...f), "utf8");
  assert.doesNotMatch(read("js", "core", "auth.js"), /showLogin|"gate"|\blocked\b|g-shelf|g-belt/);
  assert.doesNotMatch(read("css", "style.css"), /#gate|html\.locked|\.g-wrap|\.g-hero|\.g-main|\.g-belt|\.g-track/);
  assert.doesNotMatch(read("js", "main.js"), /if \(!USER\) return;/);
  assert.match(read("css", "style.css"), /\.si::backdrop/);
  // the pictures the pop-up uses are really there, and the offline list has them
  const sw = read("sw.js");
  for (const f of ["bazaar.svg", "flags.svg", "dhaka.svg"]) { assert.ok(fs.existsSync(path.join(PUBLIC, "img", "bg", f)), f); assert.match(sw, new RegExp("img/bg/" + f)); assert.match(read("css", "style.css"), new RegExp("img/bg/" + f)); }
});

test("a guest can check out; only the profile and the owner's pages ask to sign in", () => {
  const s = withProducts([saved(1001, rs(1000))], { guest: true, lang: "en" });
  s.run("cartAdd(1001, 1)");
  assert.match(s.run("VIEWS.cart({}).html"), /<a class="btn primary block" href="#\/checkout">Go to checkout<\/a>/);
  assert.match(s.run("VIEWS.checkout({}).html"), /<form id="coForm"[\s\S]*type="submit" form="coForm">Place order</);
  assert.match(s.run("VIEWS.orders({}).html"), /No orders yet/);
  for (const [name, title] of [["account", "Sign in to see your profile"], ["sell", "Sign in as the store owner"], ["customers", "Sign in as the store owner"]]) {
    const html = s.run("VIEWS")[name]({ name }).html;
    assert.match(html, new RegExp("<h2>" + title + "</h2>"), name);
    assert.match(html, /<button class="btn primary" type="button" data-act="signin" data-reason="\w+">/, name);
    assert.doesNotMatch(html, /<form|<input/, name);
  }
  s.run("var went = []; go = p => went.push(p); toast = () => {}; flyToCart = () => {}; pdp = { id: 1001, q: 1 }; ACT.buynow(); cartSet(1001, 0)");
  assert.deepEqual(plain(s.run("went")), ["/checkout"]); // Buy now goes straight to checkout
  assert.match(s.run("VIEWS.checkout({}).html"), /Nothing to check out/);
});

test("the review form is for signed-in shoppers; a guest is asked to sign in", () => {
  const list = [saved(1001, rs(1000))];
  assert.match(withProducts(list).run("VIEWS.product({ id: 1001 }).html"), /id="revForm"/);
  const guest = withProducts(list, { guest: true }).run("VIEWS.product({ id: 1001 }).html");
  assert.doesNotMatch(guest, /id="revForm"|id="revText"/);
  assert.match(guest, /Sign in with Google to write a review\.[\s\S]*data-act="signin" data-reason="review"/);
});

test("the sign-in pop-up: a dialog with a place for Google's button, a way out, and the reason, in Nepali and English; no password", () => {
  for (const lang of ["en", "ne"]) {
    const s = openStore({ lang, guest: true });
    const html = s.run('signInHtml("account")');
    assert.match(html, /^<dialog class="si" id="signIn" aria-labelledby="siHead">/);
    assert.match(html, /id="g_google"/);
    assert.equal((html.match(/data-act="signinclose"/g) || []).length, 2); // the X and "Continue shopping"
    assert.doesNotMatch(html, /type="password"|<form/);
    const why = r => s.run("signInWhy")(r);
    const reasons = ["account", "review", "sell", undefined].map(why);
    assert.equal(new Set(reasons).size, 4, lang); // each reason has its own line
    if (lang === "ne") reasons.forEach(r => assert.match(r, /[\u0900-\u097F]/)); // really Nepali, not left in English
  }
});

test("a guest gets a Sign in button in the header, right after the shop's name", () => {
  for (const [lang, label] of [["en", "Sign in"], ["ne", "साइन इन"]]) {
    const s = openStore({ lang, guest: true });
    let where = "", html = "";
    s.el(".brand-link").insertAdjacentHTML = (w, h) => { where = w; html = h; };
    s.run("mountSignInButton()");
    assert.equal(where, "afterend");
    assert.match(html, new RegExp(`<button class="signin-btn" id="signInBtn" type="button" data-act="signin"[^>]*>.*<span>${label}</span></button>`));
  }
});

test("when a guest signs in, the guest cart, wish list and recent items join the account's, and the guest copies are cleared", () => {
  const s = withProducts([saved(1001, rs(1000)), saved(1002, rs(500), { stock: 4 }), saved(1003, rs(300))], { guest: true, saved: {
    "bz:cart": [{ id: 1001, q: 3 }, { id: 1002, q: 3 }, { id: 1003, q: 1 }, { id: 4040, q: 1 }, { id: 1001, q: 0 }],
    "bz:wish": [1001, 1003], "bz:recent": [1003, 1001], "bz:theme": '"dark"',
    "bz:u1:cart": [{ id: 1001, q: 9 }, { id: 1002, q: 2 }], "bz:u1:wish": [1002, 1001], "bz:u1:recent": [1002, 1001, 1003],
    "bz:orders": [{ id: "KS-1001", total: 7, items: [] }], "bz:u1:orders": [{ id: "BZ-1", total: 5, items: [] }]
  } });
  s.run("adoptGuestState('u1')");
  const get = k => plain(JSON.parse(s.data.get(k)));
  // 1001: 3 + 9 = 12, but never more than 10; 1002: 3 + 2 = 5, but only 4 are in stock; 1003 is new
  assert.deepEqual(get("bz:u1:cart").filter(l => l.id !== 4040), [{ id: 1001, q: 10 }, { id: 1002, q: 4 }, { id: 1003, q: 1 }]);
  assert.deepEqual(get("bz:u1:wish"), [1002, 1001, 1003]);   // the account's first, then what the guest added
  assert.deepEqual(get("bz:u1:recent"), [1003, 1001, 1002]); // what the guest looked at last comes first
  assert.equal(get("bz:u1:theme"), "dark");
  assert.deepEqual(get("bz:u1:orders").map(o => o.id), ["KS-1001", "BZ-1"]); // what the guest ordered joins the account's orders
  for (const k of ["cart", "wish", "recent", "orders", "theme"]) assert.equal(s.data.has("bz:" + k), false, k); // nothing is added twice
  // a guest with an empty cart leaves the account's cart as it was
  const quiet = withProducts([saved(1001, rs(1000))], { guest: true, saved: { "bz:u1:cart": [{ id: 1001, q: 2 }] } });
  quiet.run("adoptGuestState('u1')");
  assert.deepEqual(plain(JSON.parse(quiet.data.get("bz:u1:cart"))), [{ id: 1001, q: 2 }]);
});

test("Google sign-in for a guest: a good token starts the session, brings the cart along and reloads; a wrong one does nothing", async () => {
  const s = withProducts([saved(1001, rs(1000))], { guest: true, lang: "en", saved: { "bz:cart": [{ id: 1001, q: 2 }] } });
  const body = claims => `e30.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.sig`;
  const good = { iss: "https://accounts.google.com", aud: s.run("GOOGLE_CLIENT_ID"), exp: Date.now() / 1000 + 3600, sub: "g-77",
    email: "New.Shopper@Example.com", email_verified: true, given_name: "Nima", family_name: "Sherpa", picture: "" };
  const onGoogle = s.run("onGoogle");
  for (const bad of [{ ...good, aud: "someone-else.apps.googleusercontent.com" }, { ...good, iss: "https://evil.example" }, { ...good, exp: 1 }, { ...good, email_verified: false }]) {
    await onGoogle(body(bad));
    assert.equal(s.text("#g_err"), "Google sign-in did not work. Please try again.");
    assert.equal(s.data.has("bz:session"), false);
    assert.equal(s.moves.reloads, 0);
  }
  await onGoogle(body(good));
  const user = plain(JSON.parse(s.data.get("bz:users")))[0];
  assert.equal(user.email, "new.shopper@example.com");
  assert.equal(user.first, "Nima");
  assert.equal(JSON.parse(s.data.get("bz:session")).id, user.id);
  assert.deepEqual(plain(JSON.parse(s.data.get(`bz:${user.id}:cart`))), [{ id: 1001, q: 2 }]);
  assert.equal(s.data.has("bz:cart"), false);
  assert.equal(s.moves.reloads, 1);
  assert.equal(s.data.get("bz:welcome"), "1");           // so the welcome note shows once
});

test("the owner's Google sign-in also gets a token from the shop server; a refusal signs nobody in; signing out forgets the token", async () => {
  const claims = { iss: "https://accounts.google.com", exp: Date.now() / 1000 + 3600, sub: "g-1", email: OWNER, email_verified: true, given_name: "Aman" };
  const signIn = async (email, answer) => {
    const s = withServer(answer, [], { guest: true });
    const token = `e30.${Buffer.from(JSON.stringify({ ...claims, email, aud: s.run("GOOGLE_CLIENT_ID") })).toString("base64url")}.sig`;
    await s.run("onGoogle")(token);
    return { s, token };
  };
  const { s, token } = await signIn(OWNER, () => [200, { token: "t0ken" }]);
  assert.deepEqual(s.asked, [["POST", "/owner/google", { credential: token }, undefined]]);
  assert.equal(s.data.get("bz:ownerToken"), "t0ken");
  assert.equal(s.moves.reloads, 1);
  s.run("ACT.signout()");
  assert.equal(s.data.has("bz:ownerToken"), false);
  const no = (await signIn(OWNER, () => [401, { error: "no" }])).s;
  assert.equal(no.data.has("bz:session"), false);
  assert.equal(no.text("#g_err"), "Google sign-in did not work. Please try again.");
  assert.deepEqual((await signIn("shopper@example.com", () => [500, {}])).s.asked, [], "a shopper's sign-in is not sent to the server");
});

test("signing out keeps the colour theme and opens the store as a guest", () => {
  const s = openStore({ saved: { "bz:u1:theme": '"dark"' } });
  s.run("ACT.signout()");
  assert.equal(JSON.parse(s.data.get("bz:theme")), "dark");
  assert.equal(s.data.has("bz:session"), false);
  assert.equal(s.moves.reloads, 1);
});

test("the Google sign-in token is read with non-English names intact", () => {
  const body = Buffer.from(JSON.stringify({ given_name: "アマン", name: "चौधरी अमन", email: "a@example.com" })).toString("base64url");
  const g = plain(openStore().run("readGoogleToken")(`e30.${body}.sig`));
  assert.equal(g.given_name, "アマン");
  assert.equal(g.name, "चौधरी अमन");
});

test("profile page: Google sign-in only (no password form) and money spent in the shopper's currency", () => {
  const s = openStore({ saved: { "bz:u1:orders": [{ id: "BZ-1", total: 1583, cur: "JPY", items: [] }, { id: "BZ-2", total: 10, items: [] }] } });
  const html = s.run("VIEWS.account().html");
  assert.match(html, /<b>Google<\/b> <span class="muted">shopper@example\.com<\/span>/);
  assert.match(html, /<b>रू 3,012<\/b><span>Spent<\/span>/); // ￥1,583 and $10 are each about रू 1,506
  assert.doesNotMatch(html, /type="password"|data-act="pwopen"|data-act="emopen"/);
});

/* ---------- checkout and Sell forms ---------- */
test("checkout is one page: name, phone, address, a note and the items; nothing about paying online", () => {
  const s = openStore(), R = s.run("RULES");
  assert.deepEqual(plain(s.run("Object.keys(RULES)")), ["name", "phone", "address", "note"]);
  for (const k of ["name", "address"]) assert.notEqual(R[k](""), true, k);
  assert.equal(R.name("Asha"), true);
  assert.equal(R.address("Baneshwor, Kathmandu"), true);
  assert.equal(R.note(""), true);
  assert.equal(s.run("[typeof PAY, typeof payBox, typeof placeOrder, typeof VIEWS.payment, typeof FORM.payForm].join()"), Array(5).fill("undefined").join());
  for (const lang of ["en", "ne"]) {
    const html = withProducts([saved(1001, rs(1000))], { lang }).run("cartAdd(1001, 1), VIEWS.checkout().html");
    assert.deepEqual([...html.matchAll(/\bid="co_(\w+)"/g)].map(m => m[1]), ["name", "phone", "address", "note"], lang);
    assert.match(html, /id="co_phone"[^>]*type="tel"/);
    assert.doesNotMatch(html, /eSewa|Khalti|<img[^>]+qr|card-?number|cc-/i, lang);
  }
});

test("phone numbers: mobiles from Nepal and Japan, written any usual way, become WhatsApp numbers", () => {
  const s = openStore(), wa = s.run("waNumber"), R = s.run("RULES");
  for (const n of ["9812345678", "98-1234-5678", "981 234 5678", "+977 9812345678", "9779812345678"]) assert.equal(wa(n), "9779812345678", n);
  for (const n of ["08012345678", "080-1234-5678", "+81 80 1234 5678", "818012345678"]) assert.equal(wa(n), "818012345678", n);
  for (const bad of ["", "12345", "981234567", "98123456789", "0123456789", "9512345678", "0801234567", "abcdefghij", "+1 9812345678"]) {
    assert.equal(wa(bad), "", bad);
    assert.notEqual(R.phone(bad), true, bad);
  }
});

/* fills in the checkout form (the fake page has no .field boxes, so each input gets one) and presses Place order */
const FILLED = { name: "Asha Rai", phone: "9812345678", address: "Baneshwor, Kathmandu", note: "Ring twice" };
const order = (s, values = FILLED) => s.run(`Object.entries(${JSON.stringify(values)}).forEach(([k, v]) => { const el = $('#co_' + k); el.value = v; el.closest = () => ({ classList: { toggle() {} } }); }); FORM.coForm()`);

test("Place order sends the order to the shop server, then empties the cart and shows the confirmation", async () => {
  const s = withServer((m, p, b) => p === "/orders" ? [201, { id: "KS-1001", created: 1800000000000, status: "new", to: { name: b.name, phone: b.phone, address: b.address, note: b.note },
    items: b.items.map(l => ({ ...l, title: "Item " + l.id })) }] : [200, { rev: 0, products: [] }], [saved(1001, rs(1000))], { guest: true });
  s.run("cartAdd(1001, 2)");
  await order(s, { ...FILLED, phone: "12345" });
  assert.match(s.text("#err_phone"), /Nepal \(98XXXXXXXX\) or Japan/);
  assert.deepEqual(s.asked, [], "nothing is sent until the form is right");
  await order(s);
  const [method, path_, body] = s.asked[0];
  assert.deepEqual([method, path_], ["POST", "/orders"]);
  assert.match(body.key, /^[0-9a-f]{32}$/);
  assert.deepEqual({ ...body, key: 0 }, { ...FILLED, items: [{ id: 1001, q: 2, price: rs(1000) }], key: 0 });
  assert.deepEqual(plain(s.run("went")), ["/done/KS-1001"]);
  assert.equal(s.run("state.cart.length"), 0);
  assert.equal(JSON.parse(s.data.get("bz:orders"))[0].id, "KS-1001"); // a guest's order is kept in this browser too
  const done = s.run("VIEWS.done({ id: 'KS-1001' }).html");
  assert.match(done, /Thank you, Asha Rai! We have your order\./);
  assert.match(done, /रू 2,000/);
  assert.match(done, /We contact you on <b class="mono">9812345678<\/b>/);
  assert.doesNotMatch(done, /undefined|[{}]/);
});

test("an order that did not get through keeps the cart; sent again it has the same key; a changed price or stock leads back to the cart", async () => {
  let status = 500;
  const s = withServer((m, p) => p === "/orders" ? [status, {}] : p === "/products/state" ? [200, { rev: 9 }] : [200, { rev: 9, products: [online(1001, { stock: 1 })] }], [saved(1001, 6.641)]);
  s.run("cartAdd(1001, 2)");
  const sent = () => s.asked.filter(a => a[1] === "/orders").map(a => a[2].key);
  await order(s); await order(s);
  assert.equal(sent().length, 2);
  assert.equal(sent()[0], sent()[1]);
  await order(s, { ...FILLED, note: "" });
  assert.notEqual(sent()[2], sent()[0], "a different order gets its own key");
  assert.equal(s.run("state.cart[0].q"), 2);
  assert.match(plain(s.run("toasts"))[0], /error 500/);
  status = 409;
  await order(s);
  assert.deepEqual(plain(s.run("went")), ["/cart"]);
  assert.deepEqual(plain(s.run("state.cart")), [{ id: 1001, q: 1 }]);
  assert.match(plain(s.run("toasts")).at(-1), /price or stock has changed/);
});

test("the WhatsApp button has the whole order written in the message; without the shop's number there is no button", () => {
  const o = `{ id: 'KS-1001', cur: 'NPR', total: 2000, items: [{ id: 1, title: 'Tea & "cup"', q: 2, price: 1000 }], to: { name: 'Asha', phone: '9812345678', address: 'Kathmandu', note: '' } }`;
  const s = openStore({ lang: "en" });
  if (!s.run("SHOP_WHATSAPP")) assert.equal(s.run(`sendButton(${o})`), "");
  else assert.match(s.run("SHOP_WHATSAPP"), /^(97798|97797|97796|81[789]0)\d{8}$/);
  const link = new URL(s.run(`waLink("818012345678", orderText(${o}))`));
  assert.equal(link.origin + link.pathname, "https://wa.me/818012345678");
  const text = link.searchParams.get("text");
  for (const part of ["KS-1001", 'Tea & "cup" × 2 = रू 2,000', "Total: रू 2,000", "Asha", "9812345678", "Kathmandu"]) assert.ok(text.includes(part), part);
});

test("without a server and without a WhatsApp number the shop says it can't take orders, and keeps the cart", async () => {
  const s = withServer(() => [500, {}], [], { github: "", saved: { "bz:mine": [saved(1001, 5)] } });
  s.run("cartAdd(1001, 1)");
  await order(s);
  if (s.run("SHOP_WHATSAPP")) assert.match(s.run("went[0]"), /^\/done\/BZ-\d{6}$/);
  else {
    assert.match(s.run("toasts[0]"), /can't take orders right now/);
    assert.equal(s.run("state.cart.length"), 1);
  }
});

test("product cards and the product page: no invented rating, arrival date or free-delivery limit; the owner gets Edit", () => {
  const list = [saved(1001, rs(100))];
  const s = withProducts(list, { lang: "en" });
  const html = s.run("card(PM.get(1001))") + s.run("VIEWS.product({ id: 1001 }).html");
  assert.doesNotMatch(html, /Free delivery|Arrives|class="rate"|0 ratings|sell\?edit/);
  assert.match(withProducts([saved(1002, 5, { n: 12, rating: 4.5 })]).run("card(PM.get(1002))"), /class="rate"/);
  const owner = withProducts(list, { email: OWNER });
  for (const page of ["card(PM.get(1001))", "VIEWS.product({ id: 1001 }).html"]) assert.match(owner.run(page), /href="#\/sell\?edit=1001"/);
});

/* ---------- the owner's pages ---------- */
const ownerShop = (answer, list) => { const s = withServer(answer, list, { email: OWNER }); s.data.set("bz:ownerToken", "t0ken"); return s; };
async function sell(s, values) {
  s.run(`Object.entries(${JSON.stringify(values)}).forEach(([k, v]) => { const el = $('#sl_' + k); el.value = v; el.closest = () => ({ classList: { toggle() {} } }); }); $('#photoErr'); FORM.sellForm()`);
  await new Promise(done => setTimeout(done, 5));
}

test("editing: the form opens filled in, and only what changed is sent (the photo and the stock stay the server's)", async () => {
  const s = ownerShop((m, p, b) => [200, online(1001, { ...b, price: b.price })], [saved(1001, rs(1000), { stock: 7, bullets: ["One", "Two"] })]);
  const html = s.run("VIEWS.sell({ edit: 1001 }).html");
  assert.match(html, /Edit item<\/h1>/);
  assert.match(html, /value="Item 1001"/);
  assert.match(html, /id="sl_price"[^>]*value="1000"/);
  assert.match(html, /id="sl_stock"[^>]*value="7"/);
  assert.match(html, />One\nTwo<\/textarea>/);
  await sell(s, { title: "New name", price: "1000", off: "20", stock: "7", cat: "home", about: "One" });
  assert.deepEqual(s.asked[0], ["PUT", "/products/1001", { cat: "home", title: "New name", price: rs(800), was: rs(1000), bullets: ["One"] }, "Bearer t0ken"]);
  assert.deepEqual(plain(s.run("[PM.get(1001).title, PM.get(1001).price, PM.get(1001).was, P.length]")), ["New name", 800, 1000, 1]);
  s.run("VIEWS.sell({ edit: 1001 })");
  await sell(s, { stock: "3" });
  assert.equal(s.asked[1][2].stock, 3);
  assert.deepEqual([s.asked[1][2].price, s.asked[1][2].was], [rs(800), rs(1000)], "the discount stays");
});

test("the customer orders page: who, where, what, a WhatsApp link to the customer, and the buttons", async () => {
  const to = { name: "<b>Asha</b>", phone: "9812345678", address: "Kathmandu", note: "Ring twice" }, items = [{ id: 1001, title: "Vase", q: 2, price: rs(1000) }];
  const orders = [{ id: "KS-1002", created: 1800000000000, status: "new", to, items }, { id: "KS-1001", created: 1800000000000, status: "cancelled", to, items }];
  const s = ownerShop((m, p) => [200, p === "/orders" ? { orders } : p === "/products/state" ? { rev: 0 } : {}], [saved(1001, rs(1000))]);
  assert.equal(typeof s.run("VIEWS.customers().mount"), "function");
  s.el("#cuList");
  await s.run("loadOrders()");
  assert.equal(s.asked[0][3], "Bearer t0ken");
  const [first, second] = s.el("#cuList").innerHTML.split("</article>");
  assert.match(first, /&lt;b&gt;Asha&lt;\/b&gt;/);
  assert.match(first, /https:\/\/wa\.me\/9779812345678\?text=/);
  for (const part of ["KS-1002", "Kathmandu", "Ring twice", "रू 2,000", 'data-to="done"', 'data-to="cancelled"']) assert.ok(first.includes(part), part);
  assert.doesNotMatch(second, /data-act="ostatus"/, "a cancelled order can't be changed");
  await s.run("ACT.ostatus")({ dataset: { id: "KS-1002", to: "done" } });
  assert.deepEqual(s.asked[1].slice(0, 3), ["POST", "/orders/KS-1002/status", { status: "done" }]);
});

test("a price that is not a round percent does not move when something else is edited", () => {
  const s = ownerShop(() => [200, {}], [saved(1001, rs(1999), { was: 0, usdWas: rs(2500) })]);
  assert.match(s.run("VIEWS.sell({ edit: 1001 }).html"), /id="sl_off"[^>]*value="20"/);
  s.el("#sl_price").value = "2500"; s.el("#sl_off").value = "20";
  assert.equal(s.run("salePrice()"), 1999);
  s.el("#sl_off").value = "30";
  assert.equal(s.run("salePrice()"), 1750);
});

test("the form: one column with everything in order; the photos can be taken away and another made the main one", () => {
  const media = [1, 2, 3].map(n => ({ id: "m" + n, type: n === 3 ? "video" : "photo", src: WORKER + "/api/media/m" + n }));
  const s = ownerShop(() => [200, {}], [saved(1001, 5, { media })]);
  const html = s.run("VIEWS.sell({ edit: 1001 }).html");
  const order = ["mediaEdit", "sl_title", "sl_price", "sl_off", "sl_after", "sl_stock", "sl_cat", "sl_about"].map(id => html.indexOf(`id="${id}"`));
  assert.ok(order.every((at, i) => at > (i ? order[i - 1] : 0)), order.join());
  assert.doesNotMatch(html, /Old price/);
  s.run("ACT.mediamain({ dataset: { n: 1 } })");
  assert.deepEqual(plain(s.run("sellMedia.map(m => m.id)")), ["m2", "m1", "m3"]);
  s.run("ACT.mediadel({ dataset: { n: 1 } })");
  assert.deepEqual(plain(s.run("sellMedia.map(m => m.id)")), ["m2", "m3"]);
  assert.equal(s.run("PM.get(1001).media.length"), 3, "nothing changes in the shop before saving");
  const page = s.run("VIEWS.product({ id: 1001 }).html");
  assert.equal((page.match(/data-act="shot"/g) || []).length, 3);
  assert.match(page, /<video src="[^"]*m3#t=0\.1" controls playsinline/);
});

test("the bell and the notification page: who ordered what, new ones counted until the owner has looked", async () => {
  const to = { name: "<b>Ram</b>", phone: "9812345678", address: "Kathmandu", note: "Ring twice" };
  const orders = [{ id: "KS-1001", created: 1800000000000, status: "new", to, items: [{ id: 1001, title: "Vase", q: 2, price: rs(1000) }] }];
  const s = ownerShop(() => [200, { orders }], [saved(1001, rs(1000))]);
  s.run("route = { name: 'home' }");
  await s.run("loadNotices()");
  s.el("#noticeCount"); await s.run("loadNotices()");
  assert.equal(s.text("#noticeCount"), "1");
  assert.equal(s.run("toasts.length"), 0, "orders from before the store was opened make no pop-up");
  orders.unshift({ ...orders[0], id: "KS-1002", created: 1800000100000 });
  await s.run("loadNotices()");
  assert.equal(s.text("#noticeCount"), "2");
  assert.match(s.run("toasts[0]"), /New order from .*Ram.*2,000/);
  assert.match(s.run("VIEWS.notices().html"), /id="noList"/);
  s.run("route = { name: 'notices' }");
  await s.run("loadNotices()");
  const html = s.el("#noList").innerHTML;
  for (const part of ["&lt;b&gt;Ram&lt;/b&gt; ordered", "Vase × 2", "रू 2,000", "9812345678", "Kathmandu", "Ring twice", "KS-1002", "https://wa.me/9779812345678"]) assert.ok(html.includes(part), part);
  assert.equal((html.match(/notice fresh/g) || []).length, 2);
  assert.equal(s.text("#noticeCount"), "", "seen");
  const shopper = withServer(() => [200, { orders }], []);
  await shopper.run("loadNotices()");
  assert.equal(shopper.asked.length, 0, "a shopper's store never asks for orders");
  assert.doesNotMatch(shopper.run("VIEWS.notices().html"), /noList/);
});

test("sw.js: a new order becomes a message with everything in it, and a press opens the notification page", async () => {
  const sw = fs.readFileSync(path.join(PUBLIC, "sw.js"), "utf8"), on = {}, shown = [], opened = [];
  const self = { addEventListener: (n, f) => { on[n] = f; }, registration: { scope: "https://x.test/katharshop/", showNotification: async (...a) => { shown.push(a); } }, clients: { matchAll: async () => [], openWindow: async u => { opened.push(u); } } };
  vm.runInNewContext(sw, { self, URL, location: { origin: "https://x.test" } });
  assert.equal(Number(/const RATE = ([\d.]+)/.exec(sw)[1]), openStore().run("CURRENCIES.ne.rate"));
  const push = d => on.push({ data: { json: () => d }, waitUntil() {} });
  push({ id: "KS-1001", name: "Ram", phone: "9812345678", address: "Kathmandu", note: "", items: [{ title: "Vase", q: 2 }], more: 0, lines: [[rs(1000), 2]] });
  assert.match(shown[0][0], /Ram · रू 2,000/);
  assert.match(shown[0][1].body, /Vase × 2\n.*9812345678\n.*Kathmandu$/);
  push({ hello: true });
  assert.equal(shown.length, 2);
  let done; on.notificationclick({ notification: { close() {} }, waitUntil: p => { done = p; } });
  await done;
  assert.deepEqual(opened, ["https://x.test/katharshop/#/notices"]);
});

test("help chat: common questions are answered, items are found, and the rest goes to WhatsApp with the question written", () => {
  const s = openStore({ guest: true, github: WORKER, saved: { "bz:srvAdded": [saved(1001, rs(1000), { title: "Clay vase", stock: 3 })] } });
  const ask = q => s.run("helpAnswer")(q);
  const expected = [
    [/check out/, "अर्डर कसरी गर्ने?", "How do I order?", "order kasari garne"],
    [/don't pay on this site/, "पैसा कसरी तिर्ने?", "esewa bata tirna milcha?", "How do I pay?"],
    [/delivery day and cost/, "सामान कहिले आउँछ?", "डेलिभरी कति दिनमा हुन्छ", "When does it arrive?"],
    [/don't see an order/, "मेरो अर्डर कहाँ छ?", "Where is my order?", "mero order aayena", "अर्डर गरेको थियो आएन"],
    [/order number on WhatsApp/, "सामान बिग्रेको वा गलत आयो", "The item is broken or wrong", "अर्डर क्यान्सल गर्नु पर्यो", "refund"],
    [/without signing in/, "लगइन कसरी गर्ने"],
    [/load the page again/, "एप चलेन", "it does not work"],
    [/Press the button and write/, "मालिकसँग कुरा गर्न चाहन्छु"],
    [/What can I help/, "नमस्ते", "hello"],
    [/Clay vase.*2?.*3 left/, "vase छ?", "clay vase kati parcha?"],
    [/can't solve this one/, "xyzzy", "आकाश किन नीलो छ"]
  ];
  for (const [answer, ...questions] of expected) for (const q of questions) assert.match(ask(q), answer, q);
  const wa = /href="(https:\/\/wa\.me\/[^"]+)"/.exec(ask('<img src=x> & "xyzzy"'))[1];
  assert.match(wa, /^https:\/\/wa\.me\/818076810521\?text=/);
  assert.match(decodeURIComponent(wa), /I need help: <img src=x> & "xyzzy"$/);
  assert.doesNotMatch(ask("<img src=x>"), /<img/);
  s.run("state.orders = [{ id: 'KS-1007' }]");
  assert.match(ask("मेरो अर्डर कहाँ छ?"), /KS-1007.*#\/orders/);
});

test("Sell form rules", () => {
  const s = openStore({ email: OWNER }), R = s.run("SELL_RULES");
  s.el("#sl_price").value = "100";
  assert.equal(R.off(""), true);
  assert.equal(R.off("15"), true);
  for (const bad of ["-1", "100", "2.5"]) assert.notEqual(R.off(bad), true, bad);
  assert.notEqual(R.title("माटोको भाँडा"), true, "the name is written in English letters");
  assert.notEqual(R.title("ab"), true);
  assert.equal(R.title("Clay vase"), true);
  assert.notEqual(R.price("0"), true);
  assert.equal(R.price("19.99"), true);
  assert.notEqual(R.stock("1.5"), true);
  assert.notEqual(R.stock("-1"), true);
  assert.equal(R.stock("0"), true);
});
