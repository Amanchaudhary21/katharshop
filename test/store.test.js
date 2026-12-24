/* store.test.js - Unit tests for the store's own JavaScript (public/js).  Run:  npm test
   The browser files are loaded in the order index.html lists them, into a pretend browser
   (node:vm with a fake page and localStorage). No browser, server, MySQL or internet needed.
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
   server: true = opened from the shop server (http://localhost:8080), false = index.html double-clicked.
   github: opened on the live site (GitHub Pages); its value is the shop server's address in SHOP_SERVER ("" = none yet). */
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
  for (const f of SCRIPTS) {
    let code = fs.readFileSync(path.join(PUBLIC, f), "utf8");
    if (github && f === "js/core/data.js") { // the owner has put the online server's address in data.js
      assert.ok(code.includes('const SHOP_SERVER = "";'), "data.js: SHOP_SERVER line not found");
      code = code.replace('const SHOP_SERVER = "";', `const SHOP_SERVER = ${JSON.stringify(github)};`);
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
  assert.deepEqual([...foot.matchAll(/<h3 data-t>([^<]+)<\/h3>/g)].map(m => m[1]), ["About Katharshop", "Shop with us"]);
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
  assert.match(s.run('summaryInner("payment")'), />Place order</);
  assert.match(s.run("VIEWS.product({ id: 1001 }).html"), /ratings/);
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
  // opened from the Java server itself: that server's own address
  assert.equal(plain(openStore().run("fromServer")(online(1001))).photo, "http://localhost:8080/api/products/1001/photo?v=1794706702484");
  // the Java server sends the picture itself (a data: text), and that stays as it is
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

test("with a server but not connected, the Sell page asks for the owner password", () => {
  const s = openStore({ email: OWNER, github: WORKER });
  const html = s.run("VIEWS.sell({}).html");
  assert.match(html, /Connect to save online<\/b>/);
  assert.match(html, /id="ownerForm"/);
  assert.match(html, /id="saveLive"/);
  assert.doesNotMatch(html, /class="note save-note ok"/);
  assert.doesNotMatch(html, /MySQL|start\.bat/, "no talk of the Java server when the shop is online");
});

test("connected: the Sell page says the items are saved online, and where", () => {
  const s = openStore({ email: OWNER, github: WORKER, saved: { "bz:ownerToken": "t0ken" } });
  const html = s.run("VIEWS.sell({}).html");
  assert.match(html, /class="note save-note ok" id="saveNote"/);
  assert.match(html, /Saved online<\/b>/);
  assert.match(html, /online database \(katharshop-api\.aman\.workers\.dev\)/, "the owner sees the address");
  assert.doesNotMatch(html, /id="ownerForm"/);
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
  const ok = await check("return { ok: true, json: async () => ({ ok: true, products: 3, ownerReady: true }) };");
  assert.equal(ok.say, "The shop server is working. Items online: 3.");
  assert.deepEqual(ok.classes, ["ok"]);
  assert.deepEqual(ok.asked, [WORKER + "/api/health"]);
  assert.equal((await check("return { ok: true, json: async () => ({ ok: true, products: 3, ownerReady: true }) };", { lang: "ne" })).say, "पसलको सर्भर चलिरहेको छ। अनलाइन सामान: ३।");
  const noPassword = await check("return { ok: true, json: async () => ({ ok: true, products: 0, ownerReady: false }) };");
  assert.match(noPassword.say, /no owner password yet. Set OWNER_PASSWORD/);
  assert.deepEqual(noPassword.classes, ["bad"]);
  const down = await check('throw new Error("offline");');
  assert.equal(down.say, "Can't reach the shop server. Check the internet, then try again.");
  assert.deepEqual(down.classes, ["bad"]);
  // the Java server has no /health: the list of products answers instead
  const java = await check("if (url.endsWith('/health')) return { ok: false, status: 404, json: async () => ({ error: 'Not found' }) }; return { ok: true, json: async () => ({ added: [1001, 1002] }) };");
  assert.equal(java.say, "The shop server is working. Items online: 2.");
  assert.deepEqual(java.classes, ["ok"]);
  assert.deepEqual(java.asked, [WORKER + "/api/health", WORKER + "/api/products/state"]);
  const broken = await check("return { ok: false, status: 500, json: async () => ({}) };");
  assert.equal(broken.say, "The shop server could not do that (error 500).");
  assert.deepEqual(broken.classes, ["bad"]);
});

test("the owner's connect form says what is wrong: wrong password, locked, no password on the server yet, or no connection", async () => {
  const tryConnect = async answer => {
    const s = openStore({ email: OWNER, github: WORKER });
    s.el("#ow_pass").value = "secret";
    s.run(`globalThis.fetch = async () => { ${answer} }`);
    await s.run("FORM.ownerForm()");
    return s.text("#ow_err");
  };
  assert.equal(await tryConnect("return { ok: false, status: 401, json: async () => ({}) };"), "Wrong password, or this account is not the owner on the server.");
  assert.equal(await tryConnect("return { ok: false, status: 429, json: async () => ({}) };"), "Too many wrong passwords. Wait 15 minutes, then try again.");
  assert.match(await tryConnect("return { ok: false, status: 503, json: async () => ({}) };"), /no owner password yet. Set OWNER_PASSWORD/);
  assert.equal(await tryConnect('throw new Error("offline");'), "Can't reach the shop server. Check the internet, then try again.");
  const s = openStore({ email: OWNER, github: WORKER });
  await s.run("FORM.ownerForm()"); // nothing typed
  assert.equal(s.text("#ow_err"), "Enter the owner password.");
});

test("server errors are explained in plain words, and a refused token is forgotten", () => {
  const s = openStore({ lang: "en", github: WORKER, saved: { "bz:ownerToken": "t0ken" } });
  assert.equal(s.run("serverError")({ status: 500 }), "The shop server could not do that (error 500).");
  assert.equal(s.run("serverError")(new Error("Failed to fetch")), "Can't reach the shop server. Check the internet, then try again.");
  assert.equal(s.run("ownerToken()"), "t0ken");
  assert.match(s.run("serverError")({ status: 401 }), /needs your owner password again/);
  assert.equal(s.run("ownerToken()"), "", "the old token is thrown away, so the page asks for the password again");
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
    for (const mode of ["cart", "checkout", "payment"]) {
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
  s.run("cartAdd(1001, 2); placeOrder('BZ-123456', totals(), 'Visa ending 4242')");
  const o = plain(s.run("state.orders[0]"));
  assert.equal(o.cur, "NPR");
  assert.deepEqual(o.items, [{ id: 1001, q: 2, price: 1000 }]);
  assert.equal(o.total, 2000); // no delivery fee
  assert.equal("ship" in o || "off" in o || "coupon" in o, false);
  assert.equal(s.run("state.cart.length"), 0);
  const done = s.run("VIEWS.done({ id: 'BZ-123456' }).html");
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
    s.run("cartAdd(1001, 2); cartAdd(1002, 1); toggleWish(1002); placeOrder('BZ-111111', totals(), 'Visa ending 4242'); cartAdd(1001, 1)");
    s.run("Object.assign(CO, { first: 'Asha', last: 'Rai', email: 'asha@example.com', phone: '9812345678' })");
    const pages = { home: {}, list: { mode: "search", q: "blue", cat: "" }, product: { id: 1001 }, cart: {}, checkout: {}, payment: {}, orders: {},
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
  assert.deepEqual(parse("/payment"), { name: "payment" });
  assert.deepEqual(parse("/c/home"), { name: "list", mode: "cat", cat: "home" });
  assert.deepEqual(parse("/s/blue%20mug?cat=home"), { name: "list", mode: "search", q: "blue mug", cat: "home" });
  assert.deepEqual(parse("/s"), { name: "list", mode: "search", q: "", cat: "" });
  assert.deepEqual(parse("/p/1001"), { name: "product", id: 1001 });
  assert.deepEqual(parse("/sell?name=Clay%20vase&cat=home"), { name: "sell", title: "Clay vase", cat: "home" });
  for (const name of ["cart", "checkout", "orders", "wishlist", "account"]) assert.deepEqual(parse("/" + name), { name });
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
  assert.match(openStore().run("VIEWS.sell({}).html"), /Only the store owner can add items/);
  assert.match(openStore({ email: OWNER }).run("VIEWS.sell({}).html"), /id="sellForm"/);
});

/* ---------- guests: the store opens for everyone, an account is needed to buy ---------- */
test("a guest can look around and fill a cart without signing in: no sign-in screen, the cart is kept as bz:cart", () => {
  const s = withProducts([saved(1001, rs(1000)), saved(1002, rs(500))], { guest: true });
  assert.equal(s.run("USER"), null);
  assert.equal(s.run("IS_OWNER"), false);
  assert.equal(s.run("typeof showLogin"), "undefined"); // the full-page sign-in screen is gone
  s.run("cartAdd(1001, 2); toggleWish(1002); addRecent(1002)");
  assert.deepEqual(plain(JSON.parse(s.data.get("bz:cart"))), [{ id: 1001, q: 2 }]);
  assert.deepEqual(plain(JSON.parse(s.data.get("bz:wish"))), [1002]);
  assert.equal(s.run("totals().count"), 2);
  assert.deepEqual(plain(s.run("[state.orders, state.reviews]")), [[], {}]); // orders and reviews need an account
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

test("pages that need an account (checkout, payment, orders, profile, Sell) show a guest a sign-in button instead", () => {
  const s = withProducts([saved(1001, rs(1000))], { guest: true, lang: "en" });
  s.run("cartAdd(1001, 1)");
  for (const [name, title] of [["checkout", "Sign in to check out"], ["payment", "Sign in to check out"], ["orders", "Sign in to see your orders"],
    ["account", "Sign in to see your profile"], ["sell", "Sign in as the store owner"]]) {
    const html = s.run("VIEWS")[name]({ name }).html;
    assert.match(html, new RegExp("<h2>" + title + "</h2>"), name);
    assert.match(html, /<button class="btn primary" type="button" data-act="signin" data-reason="\w+"/, name);
    assert.doesNotMatch(html, /<form|<input/, name);
  }
  assert.match(s.run("VIEWS.checkout({}).html"), /data-next="\/checkout"/); // after signing in, the shopper lands on the checkout
  assert.doesNotMatch(s.run("VIEWS.orders({}).html"), /data-next/);          // the others stay where they are
  s.run("cartSet(1001, 0)");
  assert.match(s.run("VIEWS.checkout({}).html"), /Nothing to check out/);     // nothing in the cart, nothing to sign in for yet
});

test("Go to checkout is a link for a shopper and a sign-in button for a guest (the cart is kept)", () => {
  const shopper = withProducts([saved(1001, rs(1000))]), guest = withProducts([saved(1001, rs(1000))], { guest: true });
  for (const s of [shopper, guest]) s.run("cartAdd(1001, 1)");
  assert.match(shopper.run("VIEWS.cart({}).html"), /<a class="btn primary block" href="#\/checkout">Go to checkout<\/a>/);
  assert.match(guest.run("VIEWS.cart({}).html"), /<button class="btn primary block" type="button" data-act="signin" data-reason="buy" data-next="\/checkout">Go to checkout<\/button>/);
  assert.match(guest.run('summaryInner("checkout")'), /form="coForm"/); // the later steps keep their own buttons
});

test("the review form is for signed-in shoppers; a guest is asked to sign in", () => {
  const list = [saved(1001, rs(1000))];
  assert.match(withProducts(list).run("VIEWS.product({ id: 1001 }).html"), /id="revForm"/);
  const guest = withProducts(list, { guest: true }).run("VIEWS.product({ id: 1001 }).html");
  assert.doesNotMatch(guest, /id="revForm"|id="revText"/);
  assert.match(guest, /Sign in with Google to write a review\.[\s\S]*data-act="signin" data-reason="review"/);
});

test("Buy now, the checkout forms and the Sign in buttons open the sign-in pop-up for a guest, and go straight on for a shopper", () => {
  const setup = opts => {
    const s = withProducts([saved(1001, rs(1000))], opts);
    s.run("var opened = [], went = []; openSignIn = o => opened.push(o); go = p => went.push(p); toast = () => {}; flyToCart = () => {}; pdp = { id: 1001, q: 1 }; ACT.buynow()");
    return s;
  };
  const guest = setup({ guest: true });
  assert.deepEqual(plain(guest.run("opened")), [{ reason: "buy", next: "/checkout" }]);
  assert.deepEqual(plain(guest.run("went")), []);
  assert.equal(guest.run("state.cart.length"), 1); // the item is in the cart all the same
  guest.run("ACT.signin({ dataset: { reason: 'orders' } }); FORM.coForm(); FORM.payForm()");
  assert.deepEqual(plain(guest.run("opened.slice(1)")), [{ reason: "orders" }, { reason: "buy", next: "/checkout" }, { reason: "buy", next: "/checkout" }]);
  assert.deepEqual(plain(guest.run("went")), []);
  const shopper = setup({});
  assert.deepEqual(plain(shopper.run("went")), ["/checkout"]);
  assert.deepEqual(plain(shopper.run("opened")), []);
});

test("the sign-in pop-up: a dialog with a place for Google's button, a way out, and the reason, in Nepali and English; no password", () => {
  for (const lang of ["en", "ne"]) {
    const s = openStore({ lang, guest: true });
    const html = s.run('signInHtml("buy")');
    assert.match(html, /^<dialog class="si" id="signIn" aria-labelledby="siHead">/);
    assert.match(html, /id="g_google"/);
    assert.equal((html.match(/data-act="signinclose"/g) || []).length, 2); // the X and "Continue shopping"
    assert.doesNotMatch(html, /type="password"|<form/);
    const why = r => s.run("signInWhy")(r);
    const reasons = ["buy", "orders", "account", "review", "sell", undefined].map(why);
    assert.equal(new Set(reasons).size, 6, lang); // each reason has its own line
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
    "bz:u1:orders": [{ id: "BZ-1", total: 5, items: [] }]
  } });
  s.run("adoptGuestState('u1')");
  const get = k => plain(JSON.parse(s.data.get(k)));
  // 1001: 3 + 9 = 12, but never more than 10; 1002: 3 + 2 = 5, but only 4 are in stock; 1003 is new
  assert.deepEqual(get("bz:u1:cart").filter(l => l.id !== 4040), [{ id: 1001, q: 10 }, { id: 1002, q: 4 }, { id: 1003, q: 1 }]);
  assert.deepEqual(get("bz:u1:wish"), [1002, 1001, 1003]);   // the account's first, then what the guest added
  assert.deepEqual(get("bz:u1:recent"), [1003, 1001, 1002]); // what the guest looked at last comes first
  assert.equal(get("bz:u1:theme"), "dark");
  assert.equal(get("bz:u1:orders")[0].id, "BZ-1");           // the account's other things are not touched
  for (const k of ["cart", "wish", "recent", "theme"]) assert.equal(s.data.has("bz:" + k), false, k); // nothing is added twice
  // a guest with an empty cart leaves the account's cart as it was
  const quiet = withProducts([saved(1001, rs(1000))], { guest: true, saved: { "bz:u1:cart": [{ id: 1001, q: 2 }] } });
  quiet.run("adoptGuestState('u1')");
  assert.deepEqual(plain(JSON.parse(quiet.data.get("bz:u1:cart"))), [{ id: 1001, q: 2 }]);
});

test("Google sign-in for a guest: a good token starts the session, brings the cart along and reloads; a wrong one does nothing", () => {
  const s = withProducts([saved(1001, rs(1000))], { guest: true, lang: "en", saved: { "bz:cart": [{ id: 1001, q: 2 }] } });
  const body = claims => `e30.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.sig`;
  const good = { iss: "https://accounts.google.com", aud: s.run("GOOGLE_CLIENT_ID"), exp: Date.now() / 1000 + 3600, sub: "g-77",
    email: "New.Shopper@Example.com", email_verified: true, given_name: "Nima", family_name: "Sherpa", picture: "" };
  const onGoogle = s.run("onGoogle");
  s.run("signInNext = '/checkout'");
  for (const bad of [{ ...good, aud: "someone-else.apps.googleusercontent.com" }, { ...good, iss: "https://evil.example" }, { ...good, exp: 1 }, { ...good, email_verified: false }]) {
    onGoogle(body(bad));
    assert.equal(s.text("#g_err"), "Google sign-in did not work. Please try again.");
    assert.equal(s.data.has("bz:session"), false);
    assert.equal(s.moves.reloads, 0);
  }
  onGoogle(body(good));
  const user = plain(JSON.parse(s.data.get("bz:users")))[0];
  assert.equal(user.email, "new.shopper@example.com");
  assert.equal(user.first, "Nima");
  assert.equal(JSON.parse(s.data.get("bz:session")).id, user.id);
  assert.deepEqual(plain(JSON.parse(s.data.get(`bz:${user.id}:cart`))), [{ id: 1001, q: 2 }]);
  assert.equal(s.data.has("bz:cart"), false);
  assert.equal(s.moves.reloads, 1);
  assert.deepEqual(s.moves.replaced, ["#/checkout"]);   // the page opens at the checkout
  assert.equal(s.data.get("bz:welcome"), "1");           // so the welcome note shows once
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
test("checkout asks for first name, last name, email and phone: no address, no postal code, no card", () => {
  const s = openStore(), R = s.run("RULES");
  assert.deepEqual(plain(s.run("Object.keys(RULES)")), ["first", "last", "email", "phone"]);
  assert.deepEqual(plain(s.run("Object.keys(CO)")), ["first", "last", "email", "phone", "pay"]);
  assert.notEqual(R.first(""), true);
  assert.equal(R.first("Asha"), true);
  assert.notEqual(R.last(""), true);
  assert.equal(R.last("Rai"), true);
  assert.notEqual(R.email("asha@example"), true);
  assert.equal(R.email("asha@example.com"), true);
  // the address and card code is gone
  assert.equal(s.run("[typeof COUNTRIES, typeof zipField, typeof countryField, typeof zipLookup, typeof TEST_CARDS, typeof luhn, typeof CARD_RULES, typeof PAY_GROUPS, typeof deadline].join()"),
    Array(9).fill("undefined").join());
  for (const email of [OWNER, "shopper@example.com"]) for (const lang of ["en", "ne"]) {
    const html = withProducts([saved(1001, rs(1000))], { email, lang }).run("cartAdd(1001, 1), VIEWS.checkout().html");
    assert.deepEqual([...html.matchAll(/\bid="co_(\w+)"/g)].map(m => m[1]), ["first", "last", "email", "phone"], `${email} ${lang}`);
    assert.match(html, /id="co_phone"[^>]*type="tel"/);
    assert.doesNotMatch(html, /postal|zip|street|country|region|card-?number|cc-/i, `${email} ${lang}`);
  }
});

test("the phone number must be a Nepali mobile number: 10 digits starting 96, 97 or 98, +977 allowed", () => {
  const R = openStore().run("RULES");
  for (const ok of ["9812345678", "9741234567", "9612345678", "98-1234-5678", "981 234 5678", "+977 9812345678", "+977-9812345678", "9779812345678"])
    assert.equal(R.phone(ok), true, ok);
  for (const bad of ["", "12345", "981234567", "98123456789", "0123456789", "9512345678", "014123456", "abcdefghij", "+1 9812345678"])
    assert.notEqual(R.phone(bad), true, bad);
  assert.equal(openStore({ lang: "en" }).run('RULES.phone("1")'), "Enter a 10-digit mobile number, like 98XXXXXXXX.");
});

test("payments are eSewa, Khalti and cash on delivery only", () => {
  const s = openStore(), PAY = plain(s.run("PAY"));
  assert.deepEqual(Object.keys(PAY), ["esewa", "khalti", "cod"]);
  assert.deepEqual(Object.fromEntries(Object.entries(PAY).map(([k, v]) => [k, v[2]])), { esewa: "qr", khalti: "qr", cod: "cod" });
  assert.equal(s.run("CO.pay"), "esewa");
  // Fonepay, bank transfer, cards and the Japanese methods are gone
  assert.equal(s.run("['fonepay', 'bank', 'card', 'paypay', 'rakuten', 'dpay', 'aupay', 'merpay', 'konbini', 'imepay'].some(k => k in PAY)"), false);
  assert.equal(s.run("[typeof toYen, typeof yen, typeof KONBINI, typeof TEST_CARDS].join()"), "undefined,undefined,undefined,undefined");
});

test("the owner and a shopper both see the three payment methods, and every amount is in rupees", () => {
  for (const email of [OWNER, "shopper@example.com"]) for (const lang of ["en", "ne"]) {
    const s = withProducts([saved(1001, rs(1000))], { email, lang });
    s.run("cartAdd(1001, 1); Object.assign(CO, { first: 'Asha', last: 'Rai', email: 'asha@example.com', phone: '9812345678' })");
    const html = s.run("VIEWS.payment().html"), total = s.run("money(totals().total)"); // रू 1,000, delivery is free
    assert.equal(total, lang === "en" ? "रू 1,000" : "रू १,०००");
    assert.deepEqual([...html.matchAll(/\bid="pay-(\w+)"/g)].map(m => m[1]), ["esewa", "khalti", "cod"], `${email} ${lang}`);
    assert.ok(html.includes(total), `${email} ${lang}: the QR text shows ${total}`);
    assert.doesNotMatch(html, /Fonepay|connectIPS|Bank transfer|PayPay|Rakuten|konbini|Pay-easy|￥|¥|JPY/, `${email} ${lang}`);
    if (lang === "en") for (const name of ["eSewa", "Khalti", "Cash on delivery"]) assert.ok(html.includes(name), name);
  }
});

test("checkout is two pages: details and items first, then payment on its own page; no delivery speed or fee", () => {
  for (const lang of ["en", "ne"]) {
    const s = withProducts([saved(1001, rs(1000))], { lang });
    s.run("cartAdd(1001, 1)");
    // page 1: details and items, and the button goes on to payment
    const html = s.run("VIEWS.checkout().html");
    assert.deepEqual([...html.matchAll(/<h2 id="h-(\w+)"[^>]*>(\d)\. /g)].map(m => m[1] + m[2]), ["you1", "items2"], lang);
    assert.doesNotMatch(html, /id="pay-|id="payBox"|h-pay/, `${lang}: no payment on the details page`);
    assert.match(html, new RegExp(`form="coForm">${s.run('t("Continue to payment")')}<`), lang);
    assert.match(html, new RegExp(s.run('t("Step {n} of {total}", { n: num(1), total: num(2) })')), lang);
    assert.doesNotMatch(html, /speed|h-speed|data-chg="ship"/, lang);
    assert.ok(!html.includes(s.run("money(20)")) && !html.includes(s.run("money(30)")), `${lang}: no रू 20 or रू 30 fee`);
    // page 2 without the details: back to page 1
    const early = s.run("VIEWS.payment().html");
    assert.match(early, /href="#\/checkout"/, lang);
    assert.doesNotMatch(early, /id="pay-/, lang);
    // page 2 with the details: who it is for, the three methods, and Place order
    s.run("Object.assign(CO, { first: 'Asha', last: 'Rai', email: 'asha@example.com', phone: '9812345678' })");
    const pay = s.run("VIEWS.payment().html");
    assert.match(pay, /Asha Rai/);
    assert.match(pay, /9812345678 · asha@example\.com/);
    assert.deepEqual([...pay.matchAll(/\bid="pay-(\w+)"/g)].map(m => m[1]), ["esewa", "khalti", "cod"], lang);
    assert.match(pay, /<form id="payForm"/);
    assert.match(pay, new RegExp(`form="payForm">${s.run('t("Place order")')}<`), lang);
    assert.match(pay, new RegExp(s.run('t("Step {n} of {total}", { n: num(2), total: num(2) })')), lang);
    assert.doesNotMatch(pay, /id="co_/, `${lang}: no details form on the payment page`);
  }
});

test("product cards, the product page and the sign-in page no longer mention a free-delivery limit", () => {
  const s = withProducts([saved(1001, rs(100)), saved(1002, rs(9000))], { lang: "en" });
  const html = s.run("card(PM.get(1001))") + s.run("card(PM.get(1002))") + s.run("VIEWS.product({ id: 1001 }).html");
  assert.doesNotMatch(html, /Free delivery|रू 5,300/);
  assert.match(s.run("VIEWS.product({ id: 1001 }).html"), /Arrives/);
  assert.doesNotMatch(fs.readFileSync(path.join(PUBLIC, "js", "core", "auth.js"), "utf8"), /Free delivery/);
});

test("each payment method explains itself in rupees, in every language", () => {
  for (const lang of ["en", "ne"]) {
    const s = withProducts([saved(1001, rs(1000))], { lang });
    s.run("cartAdd(1001, 1)");
    const total = s.run("money(totals().total)");
    for (const k of ["esewa", "khalti", "cod"]) {
      s.run(`CO.pay = "${k}"`);
      const box = s.run("payBox()");
      assert.ok(box.includes(total), `${lang} ${k}: ${total}`);
      assert.doesNotMatch(box, /[{}]|undefined/, `${lang} ${k}: an unfilled {name}`);
    }
    s.run('CO.pay = "khalti"');
    assert.match(s.run("payBox()"), /Khalti/, lang);
  }
});

test("a cash on delivery order shows how to pay, in the rupees of the order; older orders still open", () => {
  const s = withProducts([saved(1001, rs(1000))]);
  s.run("cartAdd(1001, 1); placeOrder('BZ-654321', totals(), 'Cash on delivery', { kind: 'cod' })");
  const cod = s.run("payHowTo(state.orders[0])");
  assert.ok(cod.includes("Pay the delivery person") && cod.includes("रू 1,000"));
  s.run("cartAdd(1001, 1); placeOrder('BZ-111222', totals(), 'eSewa')"); // a QR order has nothing left to do
  assert.equal(s.run("payHowTo(state.orders[0])"), "");
  // orders placed with the methods that are gone (bank transfer, konbini, cash on delivery in yen) still open without an error
  assert.equal(s.run("payHowTo({ id: 'BZ-8', total: 1750, payInfo: { kind: 'bank', due: 'Nov 18, 23:59' } })"), "");
  assert.equal(s.run("payHowTo({ id: 'BZ-9', total: 1583, cur: 'JPY', payInfo: { kind: 'konbini', store: 'Lawson', number: '1', jpy: '￥1,583', due: 'x' } })"), "");
  assert.match(s.run("payHowTo({ id: 'BZ-7', total: 1583, cur: 'JPY', payInfo: { kind: 'cod', jpy: '￥1,583' } })"), /￥1,583/);
});

test("Continue to payment checks the details first; Place order on the payment page places the order", () => {
  const s = withProducts([saved(1001, rs(1000))], { lang: "en" });
  // the fake page has no .field boxes or toast area, so give each input a box and record toasts; go() records where the shop would go next
  s.run("cartAdd(1001, 1); var went = [], toasts = []; go = p => { went.push(p); }; toast = m => { toasts.push(m); };" +
    "['first', 'last', 'email', 'phone'].forEach(k => { $('#co_' + k).closest = () => ({ classList: { toggle() {} } }); });");
  const submit = values => plain(s.run(`Object.entries(${JSON.stringify(values)}).forEach(([k, v]) => { $('#co_' + k).value = v; }); FORM.coForm(); went.slice()`));
  // a phone number that is not a Nepali mobile: stays on the details page, with the reason under the field
  assert.deepEqual(submit({ first: "Asha", last: "Rai", email: "asha@example.com", phone: "12345" }), []);
  assert.equal(s.text("#err_phone"), "Enter a 10-digit mobile number, like 98XXXXXXXX.");
  assert.equal(s.text("#err_first"), "");
  assert.deepEqual(plain(s.run("toasts")), ["Please fix the highlighted fields."]);
  // fixed: on to the payment page
  assert.deepEqual(submit({ phone: "98 1234 5678" }), ["/payment"]);
  assert.equal(s.text("#err_phone"), "");
  assert.equal(s.run("detailsOk()"), true);
  // cash on delivery: Place order saves the order and opens its confirmation page
  s.run("CO.pay = 'cod'; FORM.payForm()");
  const went = plain(s.run("went"));
  assert.match(went[1], /^\/done\/BZ-\d{6}$/);
  assert.deepEqual(plain(s.run("state.orders[0].to")), { name: "Asha Rai", phone: "9812345678" });
  assert.equal(s.run("state.cart.length"), 0);
  // the payment page without details (opened from an old link) goes back to the details page
  s.run("cartAdd(1001, 1); FORM.payForm()");
  assert.equal(plain(s.run("went")).at(-1), "/checkout");
});

test("a placed order keeps the shopper's name and phone (no email, no address), and the form empties", () => {
  const s = withProducts([saved(1001, rs(1000))], { lang: "en" });
  s.run("Object.assign(CO, { first: 'Asha', last: 'Rai', email: 'asha@example.com', phone: '98-1234 5678' }); cartAdd(1001, 1); placeOrder('BZ-123456', totals(), 'Cash on delivery', { kind: 'cod' })");
  assert.deepEqual(plain(s.run("state.orders[0].to")), { name: "Asha Rai", phone: "9812345678" });
  assert.deepEqual(plain(s.run("[CO.first, CO.last, CO.email, CO.phone]")), ["", "", "", ""]);
  const done = s.run("VIEWS.done({ id: 'BZ-123456' }).html");
  assert.match(done, /Thank you, Asha!/);
  assert.match(done, /Phone number: <b class="mono">9812345678<\/b>/);
  assert.match(done, /Arrives /);
  assert.doesNotMatch(done, /undefined|\{place\}/);
  assert.match(s.run("VIEWS.orders({}).html"), /Asha Rai/);
});

test("Sell form rules", () => {
  const R = openStore({ email: OWNER }).run("SELL_RULES");
  assert.notEqual(R.title("ab"), true);
  assert.equal(R.title("Clay vase"), true);
  assert.notEqual(R.price("0"), true);
  assert.equal(R.price("19.99"), true);
  assert.notEqual(R.stock("1.5"), true);
  assert.notEqual(R.stock("-1"), true);
  assert.equal(R.stock("0"), true);
});
