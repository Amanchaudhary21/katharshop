/* ==================================================================
   api.js - The shop's API for the online server (Cloudflare Worker + D1 database).

   It answers the same addresses as the Java server (backend/.../ShopApi.java), so the store's
   JavaScript (public/js) works with either one without any change:

     GET    /api/health            {ok, products, ownerReady}  is the server up? (the Sell page shows it)
     POST   /api/owner/login       owner email + owner password -> {token}  (the "Connect" box on the Sell page)
     GET    /api/products/state    {"added": [ids]}  the ids of all products; every shopper checks this every 30 s
     GET    /api/products/added    all products (their photos are links, see below)
     GET    /api/products/{id}/photo   the photo itself (a JPG/PNG picture the browser keeps for a year)
     POST   /api/products          owner: add a product
     DELETE /api/products/{id}     owner: delete a product

   Every answer is JSON. A problem is answered like {"error": "Enter a price above 0."}.

   The photos: the Java server sends each photo inside the product (a long data: text). Here a product
   carries only the link "/api/products/1001/photo?v=...". That keeps the list small, so it is fast
   and fits in the free plan (and in the browser's storage). The store's JavaScript puts the server's
   address in front of the link (fromServer in public/js/core/core.js).

   This file uses only what every JavaScript runtime has (Request, Response, crypto), so the tests run
   it in plain Node. Where the data is kept is the "store" (d1-store.js: the D1 database).
   ================================================================== */
import { DEPARTMENTS } from "./departments.js";

export const MAX_BODY = 2 * 1024 * 1024;       // 2 MB
export const MAX_PHOTO = 1_500_000;            // a data: address; the Sell page shrinks photos to 600 px (about 100 KB)
export const LOCK_AFTER = 10;                  // wrong passwords from one address ...
export const LOCK_MS = 15 * 60 * 1000;         // ... and that address waits 15 minutes
export const SESSION_MS = 30 * 24 * 60 * 60 * 1000; // the owner stays connected for 30 days
const DAY_MS = 24 * 60 * 60 * 1000;
const PHOTO_TYPE = /^data:(image\/(?:jpeg|png|webp|gif));base64,/; // only pictures a browser shows safely (no SVG)

/** A problem with the request: answered with this status and message */
export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/* ---------- settings (wrangler.jsonc "vars", and the OWNER_PASSWORD secret) ---------- */

/** "a, b,,c" -> ["a", "b", "c"] */
const list = text => String(text ?? "").split(",").map(s => s.trim()).filter(Boolean);

function settingsFrom(env) {
  return {
    ownerEmails: list(env.OWNER_EMAILS ?? "amanecdy@gmail.com").map(s => s.toLowerCase()),
    ownerPassword: typeof env.OWNER_PASSWORD === "string" ? env.OWNER_PASSWORD : "",
    corsOrigins: list(env.CORS_ORIGINS ?? "https://amanchaudhary21.github.io")
  };
}

/** Is this one of the owner's emails? Capital letters and spaces around it don't matter. */
const isOwnerEmail = (cfg, email) => typeof email === "string" && cfg.ownerEmails.includes(email.trim().toLowerCase());

/* ---------- small helpers ---------- */

const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
const sha256 = async text => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
const sha256Hex = async text => hex(await sha256(text));

/** Compares the hashes, which takes the same time either way, so the password can't be guessed from timing */
async function sameText(a, b) {
  const [x, y] = await Promise.all([sha256(a), sha256(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

/** An answer in JSON (never saved by the browser: the shop changes all the time) */
const reply = (status, body, headers = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers }
});

/** The request's JSON, like {"title": "Clay vase", ...}. Nothing sent: empty. Over 2 MB: 413. Not JSON: 400. */
async function readBody(request) {
  if (Number(request.headers.get("Content-Length") || 0) > MAX_BODY) throw new ApiError(413, "That is too big. Try a smaller photo.");
  const text = await request.text();
  if (text.length > MAX_BODY) throw new ApiError(413, "That is too big. Try a smaller photo.");
  if (text === "") return {};
  let json;
  try {
    json = JSON.parse(text);
  } catch (e) {
    throw new ApiError(400, "Bad JSON.");
  }
  return json && typeof json === "object" && !Array.isArray(json) ? json : {};
}

/** A JSON value as a number: 19.5 or "19.5" -> 19.5. Anything else (text, nothing) -> NaN ("not a number"). */
const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
function number(value) {
  if (typeof value === "number") return value;
  if (typeof value === "string" && NUMBER.test(value.trim())) return Number(value.trim());
  return NaN;
}

/** Prices are US dollars with 4 decimals, so rupee prices typed on the Sell page convert back exactly */
const round4 = n => Math.round(n * 10000) / 10000;

/** A product as the store's JavaScript wants it (see fromServer() in public/js/core/core.js) */
export function toJson(p, now = Date.now()) {
  return {
    id: p.id,
    cat: p.cat,
    art: p.art,
    title: p.title,
    price: p.price,
    was: p.was,
    rating: p.rating,
    n: p.n,
    stock: p.stock,
    colors: p.colors,
    bullets: p.bullets,
    specs: p.specs,
    kw: p.kw,
    age: 1 + Math.max(0, Math.floor((now - p.created) / DAY_MS)), // days since it was added
    photo: `/api/products/${p.id}/photo?v=${p.created}`,         // a link; "v" changes if an id is ever used again
    created: new Date(p.created).toISOString()
  };
}

/* ---------- the entry point ---------- */

/**
 * Answers one request to /api/...
 * @param request a standard Request
 * @param env     the settings: OWNER_EMAILS, OWNER_PASSWORD, CORS_ORIGINS (any can be missing)
 * @param store   where the data is kept (d1-store.js)
 * @param clock   the time in milliseconds (the tests change it to jump ahead 15 minutes)
 */
export async function handleApi(request, env, store, clock = Date.now) {
  const cfg = settingsFrom(env);
  const now = clock();

  /* the live site (CORS_ORIGINS) may call the API from the shopper's browser */
  const origin = request.headers.get("Origin");
  const cors = {};
  if (origin && cfg.corsOrigins.includes(origin)) {
    cors["Access-Control-Allow-Origin"] = origin;
    cors["Vary"] = "Origin";
    if (request.method === "OPTIONS") { // the browser asks first whether it may call the API
      cors["Access-Control-Allow-Methods"] = "GET, POST, DELETE";
      // ngrok-skip-browser-warning: the store's JavaScript sends it to every server (the free ngrok link needs it)
      cors["Access-Control-Allow-Headers"] = "Content-Type, Authorization, ngrok-skip-browser-warning";
      cors["Access-Control-Max-Age"] = "7200";
    }
  }
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

  try {
    return await route(request, cfg, store, now, cors);
  } catch (e) {
    if (e instanceof ApiError) return reply(e.status, { error: e.message }, cors);
    console.error(e);
    return reply(500, { error: "The server had a problem. Try again in a moment." }, cors);
  }
}

async function route(request, cfg, store, now, cors) {
  const { pathname } = new URL(request.url);
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const method = request.method;
  let m;

  let handler = null;
  if (method === "GET" && path === "/api/health") handler = () => health(cfg, store, cors);
  else if (method === "POST" && path === "/api/owner/login") handler = () => login(request, cfg, store, now, cors);
  else if (method === "GET" && path === "/api/products/state") handler = async () => reply(200, { added: await store.productIds() }, cors);
  else if (method === "GET" && path === "/api/products/added") handler = async () => reply(200, (await store.products()).map(p => toJson(p, now)), cors);
  else if (method === "POST" && path === "/api/products") handler = () => addProduct(request, cfg, store, now, cors);
  else if (method === "GET" && (m = /^\/api\/products\/(\d{1,15})\/photo$/.exec(path))) handler = () => sendPhoto(Number(m[1]), store, cors);
  else if (method === "DELETE" && (m = /^\/api\/products\/([^/]+)$/.exec(path))) handler = () => removeProduct(m[1], request, cfg, store, now, cors);
  if (!handler) throw new ApiError(404, "Not found");

  await store.setUp(); // the first time: makes the database tables
  return handler();
}

/* ---------- the server itself ---------- */

async function health(cfg, store, cors) {
  return reply(200, { ok: true, products: await store.count(), ownerReady: !!cfg.ownerPassword && cfg.ownerEmails.length > 0 }, cors);
}

/* ---------- owner sign-in ---------- */

async function login(request, cfg, store, now, cors) {
  if (!cfg.ownerPassword || !cfg.ownerEmails.length)
    throw new ApiError(503, "The shop server has no owner password yet. Set OWNER_PASSWORD (see the README).");
  /* Slow down password guessing (the server is on the internet): after 10 wrong passwords from one address,
     that address waits 15 minutes */
  const ip = request.headers.get("CF-Connecting-IP") || request.headers.get("X-Forwarded-For") || "unknown";
  const misses = await store.misses(ip);
  if (misses && now - misses.first <= LOCK_MS && misses.count >= LOCK_AFTER)
    throw new ApiError(429, "Too many wrong passwords. Wait 15 minutes, then try again.");

  const { email, password } = await readBody(request);
  if (!isOwnerEmail(cfg, email) || !(await sameText(password == null ? "" : String(password), cfg.ownerPassword))) {
    await store.addMiss(ip, now, LOCK_MS);
    throw new ApiError(401, "Wrong owner email or password.");
  }
  await store.clearMisses(ip);
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  /* only a hash of the token is kept, so a copy of the database can't be used to sign in */
  await store.saveOwnerSession(await sha256Hex(token), email.trim().toLowerCase(), now + SESSION_MS, now);
  return reply(200, { token }, cors);
}

/** Adding and deleting: only with a token from /api/owner/login, sent as "Authorization: Bearer <token>" */
async function requireOwner(request, cfg, store, now) {
  const header = request.headers.get("Authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (/^[0-9a-f]{64}$/.test(token)) {
    const email = await store.ownerEmailFor(await sha256Hex(token), now);
    if (email && isOwnerEmail(cfg, email)) return;
  }
  throw new ApiError(401, "Connect to the shop server as the owner first.");
}

/* ---------- products ---------- */

/** "Save item to the shop" on the Sell page */
async function addProduct(request, cfg, store, now, cors) {
  await requireOwner(request, cfg, store, now);
  const b = await readBody(request);
  const title = typeof b.title === "string" ? b.title.trim() : "";
  const photo = typeof b.photo === "string" ? b.photo : "";
  const price = number(b.price), stock = number(b.stock);
  let was = number(b.was);
  if (Number.isNaN(was)) was = 0;
  const bullets = (Array.isArray(b.bullets) ? b.bullets : [])
    .filter(x => typeof x === "string" && x.trim() !== "").map(x => x.trim()).slice(0, 10);

  if (title.length < 3 || title.length > 90) throw new ApiError(400, "The name must be 3 to 90 letters.");
  if (!DEPARTMENTS.includes(b.cat)) throw new ApiError(400, "Unknown department.");
  if (!(price > 0) || price > 1_000_000) throw new ApiError(400, "Enter a price above 0.");
  if (was !== 0 && !(was > price && was <= 1_000_000)) throw new ApiError(400, "The old price must be higher than the price.");
  if (!(stock >= 0 && stock <= 1_000_000 && Number.isInteger(stock))) throw new ApiError(400, "Enter a stock of 0 or more.");
  if (!PHOTO_TYPE.test(photo) || photo.length > MAX_PHOTO || !isBase64(photo.slice(photo.indexOf(",") + 1)))
    throw new ApiError(400, "Add a photo (JPG or PNG, up to about 1 MB).");
  if (bullets.some(x => x.length > 600)) throw new ApiError(400, "Each point can have up to 600 letters.");
  let seller = typeof b.seller === "string" && b.seller.trim() !== "" ? b.seller.trim() : "Katharshop";
  if (seller.length > 60) seller = seller.slice(0, 60);

  const product = {
    cat: b.cat, art: "box", title, price: round4(price), was: round4(was), rating: 0, n: 0, stock,
    colors: [{ name: "Default", hex: "#8A9BA8" }],
    bullets: bullets.length ? bullets : ["Added by the shop owner"],
    specs: [["Seller", seller]],
    kw: "", photo, created: now
  };
  const id = await store.insert(product); // a new number after the highest one ever used (owner products start at 1001)
  return reply(201, toJson({ ...product, id }, now), cors);
}

/** Is this really base64 text (what the Sell page makes)? atob() does the checking. */
function isBase64(text) {
  try {
    return atob(text).length > 100;
  } catch (e) {
    return false;
  }
}

/** The photo as a picture. Its link ends in ?v=..., which changes if the product changes, so browsers may keep it for a year. */
async function sendPhoto(id, store, cors) {
  const photo = await store.photo(id);
  const type = photo && PHOTO_TYPE.exec(photo);
  if (!type) throw new ApiError(404, "No photo");
  const text = atob(photo.slice(type[0].length));
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return new Response(bytes, {
    headers: {
      "Content-Type": type[1],
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "cross-origin", // the store (another web address) shows it
      ...cors
    }
  });
}

async function removeProduct(idText, request, cfg, store, now, cors) {
  await requireOwner(request, cfg, store, now);
  if (!/^-?\d{1,15}$/.test(idText)) throw new ApiError(400, "Bad product id.");
  const id = Number(idText);
  if (!(await store.delete(id))) throw new ApiError(404, "No product " + id);
  return reply(200, { deleted: id }, cors);
}
