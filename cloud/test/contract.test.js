/* The online server and the store's JavaScript (public/js) must agree. These tests read the store's own
   files and check that what they ask for is what the server answers, so one can't be changed without the other.
   Run:  npm test */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { handleApi, toJson, MAX_PARTS, MAX_PHOTOS, MAX_VIDEOS } from "../src/api.js";
import { PART } from "../src/media-files.js";
import { DEPARTMENTS } from "../src/departments.js";
import { DATA_JS, OUT_JS, readDepartments, render } from "../scripts/departments.mjs";
import { MemoryStore } from "./memory-store.js";

const publicFile = name => readFileSync(fileURLToPath(new URL("../../public/" + name, import.meta.url)), "utf8");
const core = publicFile("js/core/core.js");
const sell = publicFile("js/pages/sell.js");
const main = publicFile("js/main.js"), checkout = publicFile("js/pages/checkout.js"), auth = publicFile("js/core/auth.js");

test("the department list on the server is the store's own list (run: npm run departments)", () => {
  assert.deepEqual(DEPARTMENTS, readDepartments(readFileSync(DATA_JS, "utf8")));
  // (a Windows checkout may have turned the line ends into CRLF: that is the same text)
  assert.equal(readFileSync(OUT_JS, "utf8").replace(/\r\n/g, "\n"), render(DEPARTMENTS), "src/departments.js is not what scripts/departments.mjs makes");
  assert.ok(DEPARTMENTS.length >= 5);
});

test("the server sends every field the store's fromServer() reads", () => {
  const body = core.slice(core.indexOf("const fromServer"), core.indexOf("/* Keep a copy of the server's products"));
  const wanted = new Set([...body.matchAll(/\bj\.(\w+)/g)].map(m => m[1]));
  assert.ok(wanted.size >= 14, [...wanted].join(","));
  const sent = toJson({ id: 1001, cat: "home", art: "box", title: "t", price: 1, was: 0, rating: 0, n: 0, stock: 1, colors: [], bullets: [], specs: [], kw: "", created: Date.now(), photoV: 1 });
  for (const key of wanted) assert.ok(key in sent, `the store reads "${key}", the server does not send it`);
  assert.ok(sent.photo.startsWith("/"), "the store puts the server's address in front of a photo that starts with /");
});

test("the store only calls addresses the server has", async () => {
  const calls = [...[sell, main, core, checkout, auth].join("\n").matchAll(/\bapi\(\s*(["`])(\/[^"`]*)\1(?:\s*,\s*\{\s*method:\s*"(\w+)")?/g)]
    .map(m => ({ path: m[2].replace("/orders/${id}", "/orders/KS-1001").replace(/\$\{[^}]*\}/g, "1001"), method: m[3] || "GET" }));
  assert.ok(calls.length >= 5, JSON.stringify(calls));
  for (const needed of [["GET", "/products/state"], ["GET", "/products/added"], ["DELETE", "/products/1001"], ["POST", "/owner/google"], ["GET", "/health"], ["GET", "/orders"], ["POST", "/orders"], ["POST", "/orders/KS-1001/status"]])
    assert.ok(calls.some(c => c.method === needed[0] && c.path === needed[1]), `the store should call ${needed.join(" ")}: ${JSON.stringify(calls)}`);
  for (const { path, method } of calls) {
    const res = await handleApi(new Request("https://shop.test/api" + path, { method, headers: { "Content-Type": "application/json" }, body: method === "GET" ? undefined : "{}" }), {}, new MemoryStore());
    assert.notEqual(res.status, 404, `${method} /api${path} is not an address of the server`);
  }
});

test("the store sends headers the server allows in the browser's check (CORS)", async () => {
  const api = core.slice(core.indexOf("async function api("), core.indexOf("/* A product the owner added"));
  const sent = new Set(["content-type", "authorization"].filter(h => new RegExp(h, "i").test(api)));
  assert.equal(sent.size, 2, "api() in core.js should send Content-Type and Authorization");
  const res = await handleApi(new Request("https://shop.test/api/products", { method: "OPTIONS", headers: { Origin: "https://amanchaudhary21.github.io" } }), {}, new MemoryStore());
  const allowed = res.headers.get("Access-Control-Allow-Headers").toLowerCase().split(",").map(s => s.trim());
  for (const h of sent) assert.ok(allowed.includes(h), `${h} is sent by the store but not allowed by the server`);
  for (const m of ["GET", "POST", "PUT", "DELETE"]) assert.ok(res.headers.get("Access-Control-Allow-Methods").includes(m), m);
});

test("adding and changing a product: the Sell page's calls and fields are what the server reads", () => {
  assert.match(sell, /api\(old \? `\/products\/\$\{old\.id\}` : "\/products", \{ method: old \? "PUT" : "POST"/);
  const line = /const item = \{(.*)\};/.exec(sell)[1];
  const sent = [...line.matchAll(/\b(\w+):/g)].map(m => m[1]);
  assert.deepEqual(sent.sort(), ["bullets", "cat", "media", "price", "stock", "title", "was"]);
  const server = readFileSync(fileURLToPath(new URL("../src/api.js", import.meta.url)), "utf8");
  for (const key of [...sent, "seller"]) assert.match(server, new RegExp(`\\bb\\.${key}\\b`), `api.js does not read "${key}"`);
});

test("photos and videos: the Sell page sends the parts to an address the server has, with the same limits", async () => {
  assert.match(sell, /`\$\{API_URL\}\/api\/media\/\$\{id\}\/\$\{n\}\/\$\{count\}`, \{ method: "PUT"/);
  const res = await handleApi(new Request("https://shop.test/api/media/" + "a".repeat(32) + "/0/1", { method: "PUT", body: "x" }), {}, new MemoryStore());
  assert.equal(res.status, 401);
  assert.match(sell, new RegExp(`MAX_PHOTOS = ${MAX_PHOTOS}, MAX_VIDEOS = ${MAX_VIDEOS}, MAX_VIDEO_MB = ${MAX_PARTS}\\b`));
  assert.match(sell, /const PART = 1024 \* 1024;/);
  assert.equal(PART, 1024 * 1024);
});

test("the server knows the same Google sign-in and the same owner as the store", () => {
  const settings = readFileSync(fileURLToPath(new URL("../wrangler.jsonc", import.meta.url)), "utf8");
  const id = /const GOOGLE_CLIENT_ID = "([^"]+)"/.exec(auth)[1], owner = /const OWNER_EMAILS = \["([^"]+)"\]/.exec(auth)[1];
  assert.ok(settings.includes(`"GOOGLE_CLIENT_ID": "${id}"`));
  assert.ok(settings.includes(`"OWNER_EMAILS": "${owner}"`));
});
