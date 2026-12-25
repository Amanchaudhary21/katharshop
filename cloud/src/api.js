/* ==================================================================
   api.js - The shop's API for the online server (Cloudflare Worker + D1 database).

   The store's JavaScript (public/js) calls these addresses:

     GET    /api/health              {ok, products}  is the server up? (the Sell page shows it)
     GET    /api/products/state      {"rev": 12}  goes up at every change (a new product, a new price, a sale);
                                     every shopper checks it and fetches the products again only when it changed
     GET    /api/products/added      {"rev": 12, "products": [...]}  all products (their photos are links, see below)
     GET    /api/media/{id}          a photo or video (the browser keeps it for a year)
     GET    /api/products/{id}/photo the photo of a product from before products had many photos
     POST   /api/orders              a shopper's order: saves it and takes the items out of the stock

   Only for the owner (with the token from the sign-in):
     POST   /api/owner/google        the owner's Google sign-in -> {token}
     POST   /api/products            add a product
     PUT    /api/products/{id}       change a product (send only what changed)
     DELETE /api/products/{id}       delete a product
     PUT    /api/media/{id}/{n}/{count}  part n of a photo or video that has "count" parts of 1 MB (the last one is smaller).
                                     The Sell page makes up the id, sends all parts, then names the ids in the product's "media".
     GET    /api/orders              the newest orders, with the customers' names, phones and addresses
     POST   /api/orders/{id}/status  {"status": "done"} or {"status": "cancelled"} (the items go back into the stock)

     GET    /api/push/key            {key}: what a browser needs to turn on notifications
     POST   /api/push                the owner's phone or computer wants a notification for every order (push.js)

   Every answer is JSON. A problem is answered like {"error": "Enter a price above 0."}.

   The photos and videos: a product does not carry them, only their links, like "/api/media/3f2a...". That keeps the list small, so it is fast
   and fits in the free plan (and in the browser's storage). The store's JavaScript puts the server's
   address in front of the link (fromServer in public/js/core/core.js).

   This file uses only what every JavaScript runtime has (Request, Response, crypto), so the tests run
   it in plain Node. Where the data is kept is the "store" (d1-store.js: the D1 database).
   ================================================================== */
import { DEPARTMENTS } from "./departments.js";
import { PART } from "./media-files.js";
import { goodSubscription, publicKey, sendPush } from "./push.js";

export const MAX_BODY = 2 * 1024 * 1024;       // 2 MB
export const MAX_PHOTO = 1_500_000;            // a data: address; the Sell page shrinks photos to 600 px (about 100 KB)
export const MAX_PHOTOS = 10, MAX_VIDEOS = 2;  // of one product
export const MAX_PARTS = 50;                   // a video can have 50 MB
const MEDIA_TYPE = /^(image\/(jpeg|png|webp|gif)|video\/(mp4|webm))$/;
export const ORDERS_PER_HOUR = 20;             // from one internet address, so nobody can empty the shop with false orders
export const HOUR_MS = 60 * 60 * 1000;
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

/* ---------- settings (wrangler.jsonc "vars") ---------- */

/** "a, b,,c" -> ["a", "b", "c"] */
const list = text => String(text ?? "").split(",").map(s => s.trim()).filter(Boolean);

function settingsFrom(env) {
  return {
    ownerEmails: list(env.OWNER_EMAILS ?? "amanecdy@gmail.com").map(s => s.toLowerCase()),
    googleClientId: String(env.GOOGLE_CLIENT_ID ?? ""),
    corsOrigins: list(env.CORS_ORIGINS ?? "https://amanchaudhary21.github.io")
  };
}

/** Is this one of the owner's emails? Capital letters and spaces around it don't matter. */
const isOwnerEmail = (cfg, email) => typeof email === "string" && cfg.ownerEmails.includes(email.trim().toLowerCase());

/* ---------- small helpers ---------- */

const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
const sha256Hex = async text => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))));
const text = v => (typeof v === "string" ? v.trim() : "");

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
  const media = (p.media || []).map(m => ({ id: m.id, type: m.type.startsWith("video/") ? "video" : "photo", src: "/api/media/" + m.id }));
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
    photo: media.length ? media[0].src : `/api/products/${p.id}/photo?v=${p.photoV}`, // the main photo
    media,
    created: new Date(p.created).toISOString()
  };
}

/* ---------- the entry point ---------- */

/**
 * Answers one request to /api/...
 * @param request a standard Request
 * @param env     the settings: OWNER_EMAILS, GOOGLE_CLIENT_ID, CORS_ORIGINS (any can be missing)
 * @param store   where the data is kept (d1-store.js)
 * @param clock   the time in milliseconds (the tests change it to jump ahead)
 * @param googleKeys gives Google's public keys (the tests use their own)
 */
export async function handleApi(request, env, store, clock = Date.now, googleKeys = fetchGoogleKeys) {
  const cfg = settingsFrom(env);
  const now = clock();

  /* the live site (CORS_ORIGINS) may call the API from the shopper's browser */
  const origin = request.headers.get("Origin");
  const cors = {};
  if (origin && cfg.corsOrigins.includes(origin)) {
    cors["Access-Control-Allow-Origin"] = origin;
    cors["Vary"] = "Origin";
    if (request.method === "OPTIONS") { // the browser asks first whether it may call the API
      cors["Access-Control-Allow-Methods"] = "GET, POST, PUT, DELETE";
      cors["Access-Control-Allow-Headers"] = "Content-Type, Authorization";
      cors["Access-Control-Max-Age"] = "7200";
    }
  }
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

  try {
    return await route(request, cfg, store, now, cors, googleKeys);
  } catch (e) {
    if (e instanceof ApiError) return reply(e.status, { error: e.message }, cors);
    console.error(e);
    return reply(500, { error: "The server had a problem. Try again in a moment." }, cors);
  }
}

async function route(request, cfg, store, now, cors, googleKeys) {
  const { pathname } = new URL(request.url);
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const method = request.method;
  let m;

  let handler = null;
  if (method === "GET" && path === "/api/health") handler = async () => reply(200, { ok: true, products: await store.count() }, cors);
  else if (method === "GET" && path === "/api/products/state") handler = async () => reply(200, { rev: await store.rev() }, cors);
  else if (method === "GET" && path === "/api/products/added") handler = () => listProducts(store, now, cors);
  else if (method === "GET" && (m = /^\/api\/products\/(\d{1,15})\/photo$/.exec(path))) handler = () => sendPhoto(Number(m[1]), store, cors);
  else if (method === "GET" && (m = /^\/api\/media\/([0-9a-f]{32})$/.exec(path))) handler = () => sendMedia(m[1], request, store, cors);
  else if (method === "POST" && path === "/api/orders") handler = () => placeOrder(request, store, now, cors);
  else if (method === "POST" && path === "/api/owner/google") handler = () => ownerSignIn(request, cfg, store, now, cors, googleKeys);
  /* from here on only the owner */
  else if (method === "POST" && path === "/api/products") handler = () => addProduct(request, cfg, store, now, cors);
  else if (method === "PUT" && (m = /^\/api\/products\/([^/]+)$/.exec(path))) handler = () => changeProduct(m[1], request, cfg, store, now, cors);
  else if (method === "DELETE" && (m = /^\/api\/products\/([^/]+)$/.exec(path))) handler = () => removeProduct(m[1], request, cfg, store, now, cors);
  else if (method === "PUT" && (m = /^\/api\/media\/([0-9a-f]{32})\/(\d{1,3})\/(\d{1,3})$/.exec(path))) handler = () => saveMediaPart(m[1], Number(m[2]), Number(m[3]), request, cfg, store, now, cors);
  else if (method === "GET" && path === "/api/orders") handler = () => listOrders(request, cfg, store, now, cors);
  else if (method === "POST" && (m = /^\/api\/orders\/(KS-\d{1,12})\/status$/.exec(path))) handler = () => setOrderStatus(m[1], request, cfg, store, now, cors);
  else if (method === "GET" && path === "/api/push/key") handler = () => pushKey(request, cfg, store, now, cors);
  else if (method === "POST" && path === "/api/push") handler = () => addPushDevice(request, cfg, store, now, cors);
  if (!handler) throw new ApiError(404, "Not found");

  await store.setUp(); // the first time: makes the database tables
  return handler();
}

/* ---------- owner sign-in, with Google ----------
   The browser sends the signed token Google gave it. The signature is checked with Google's public keys, so nobody
   can make one up; then the email inside must be the owner's. There is no password. */

let savedKeys = { at: 0, keys: [] };
async function fetchGoogleKeys(again = false) {
  if (again || Date.now() - savedKeys.at > HOUR_MS) {
    const res = await fetch("https://www.googleapis.com/oauth2/v3/certs");
    if (!res.ok) throw new Error("Google's keys: " + res.status);
    savedKeys = { at: Date.now(), keys: (await res.json()).keys };
  }
  return savedKeys.keys;
}
const fromBase64Url = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));

/** What a Google token says (email and so on), or null if it is not a real, fresh token for this shop */
async function readGoogleToken(token, clientId, now, googleKeys) {
  let head, claims, signature;
  const parts = token.split(".");
  try {
    [head, claims] = parts.slice(0, 2).map(p => JSON.parse(new TextDecoder().decode(fromBase64Url(p))));
    signature = fromBase64Url(parts[2]);
  } catch (e) {
    return null;
  }
  if (parts.length !== 3 || !head || !claims || head.alg !== "RS256") return null;
  const find = keys => keys.find(k => k.kid === head.kid);
  const jwk = find(await googleKeys()) || find(await googleKeys(true)); // Google changes its keys now and then
  if (!jwk) return null;
  const key = await crypto.subtle.importKey("jwk", { kty: "RSA", n: jwk.n, e: jwk.e }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  if (!(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, signature, new TextEncoder().encode(parts[0] + "." + parts[1])))) return null;
  const issuer = claims.iss === "https://accounts.google.com" || claims.iss === "accounts.google.com";
  return issuer && clientId && claims.aud === clientId && claims.exp * 1000 > now && claims.email_verified === true ? claims : null;
}

async function ownerSignIn(request, cfg, store, now, cors, googleKeys) {
  const { credential } = await readBody(request);
  const google = await readGoogleToken(text(credential), cfg.googleClientId, now, googleKeys);
  if (!google) throw new ApiError(401, "Google sign-in did not work. Try again.");
  if (!isOwnerEmail(cfg, google.email)) throw new ApiError(403, "This Google account is not the shop's owner.");
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  /* only a hash of the token is kept, so a copy of the database can't be used to sign in */
  await store.saveOwnerSession(await sha256Hex(token), google.email.trim().toLowerCase(), now + SESSION_MS, now);
  return reply(200, { token }, cors);
}

/** The owner's requests carry the token from /api/owner/google, sent as "Authorization: Bearer <token>" */
async function requireOwner(request, cfg, store, now) {
  const header = request.headers.get("Authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (/^[0-9a-f]{64}$/.test(token)) {
    const email = await store.ownerEmailFor(await sha256Hex(token), now);
    if (email && isOwnerEmail(cfg, email)) return;
  }
  throw new ApiError(401, "Sign in as the owner first.");
}

/* ---------- products ---------- */

async function listProducts(store, now, cors) {
  const rev = await store.rev(); // read first: a change in between is then fetched again, never missed
  return reply(200, { rev, products: (await store.products()).map(p => toJson(p, now)) }, cors);
}

/** Checks a product's fields. b = what the Sell page sent; all of them for a new product, only the changed ones for an old one. */
async function readProduct(b, store) {
  const out = {};
  if ("title" in b) {
    out.title = text(b.title);
    if (out.title.length < 3 || out.title.length > 90) throw new ApiError(400, "The name must be 3 to 90 letters.");
  }
  if ("cat" in b) {
    if (!DEPARTMENTS.includes(b.cat)) throw new ApiError(400, "Unknown department.");
    out.cat = b.cat;
  }
  if ("price" in b) {
    out.price = round4(number(b.price));
    if (!(out.price > 0 && out.price <= 1_000_000)) throw new ApiError(400, "Enter a price above 0.");
  }
  if ("was" in b) out.was = round4(number(b.was) || 0);
  if ("stock" in b) {
    out.stock = number(b.stock);
    if (!(Number.isInteger(out.stock) && out.stock >= 0 && out.stock <= 1_000_000)) throw new ApiError(400, "Enter a stock of 0 or more.");
  }
  if ("media" in b) {
    out.media = await readMedia(b.media, store);
    out.photo = "";
  } else if ("photo" in b) { // one photo inside the request: how a store page from before "media" sends it
    out.media = [];
    out.photo = typeof b.photo === "string" ? b.photo : "";
    if (!PHOTO_TYPE.test(out.photo) || out.photo.length > MAX_PHOTO || !isBase64(out.photo.slice(out.photo.indexOf(",") + 1)))
      throw new ApiError(400, "Add a photo (JPG or PNG, up to about 1 MB).");
  }
  if ("bullets" in b) {
    out.bullets = (Array.isArray(b.bullets) ? b.bullets : []).map(text).filter(Boolean).slice(0, 10);
    if (out.bullets.some(x => x.length > 600)) throw new ApiError(400, "Each point can have up to 600 letters.");
    if (!out.bullets.length) out.bullets = ["Added by the shop owner"];
  }
  return out;
}
/** The ids of the photos and videos the Sell page has just sent -> [{id, type}], photos first (the first one is the main photo) */
async function readMedia(ids, store) {
  if (!Array.isArray(ids) || ids.length > MAX_PHOTOS + MAX_VIDEOS || new Set(ids).size !== ids.length || !ids.every(id => /^[0-9a-f]{32}$/.test(id))) throw new ApiError(400, "Bad photos.");
  const files = await Promise.all(ids.map(async id => ({ id, type: ((await store.files.info(id)) || {}).type })));
  if (files.some(f => !f.type)) throw new ApiError(400, "A photo or video did not arrive. Try again.");
  const isVideo = f => f.type.startsWith("video/"), videos = files.filter(isVideo), photos = files.filter(f => !isVideo(f));
  if (!photos.length) throw new ApiError(400, "Add a photo.");
  if (photos.length > MAX_PHOTOS || videos.length > MAX_VIDEOS) throw new ApiError(400, `Up to ${MAX_PHOTOS} photos and ${MAX_VIDEOS} videos.`);
  return [...photos, ...videos];
}
/** Deletes photos and videos no product uses any more. A problem here must not stop the owner's work: next time again. */
async function cleanMedia(store, now) {
  try {
    await store.files.clean((await store.products()).flatMap(p => p.media.map(m => m.id)), now - DAY_MS);
  } catch (e) {
    console.error("clean:", e);
  }
}
/** 0 = no old price; otherwise it must be higher than the price */
function checkOldPrice({ price, was }) {
  if (was !== 0 && !(was > price && was <= 1_000_000)) throw new ApiError(400, "The old price must be higher than the price.");
}

/** "Save item to the shop" on the Sell page */
async function addProduct(request, cfg, store, now, cors) {
  await requireOwner(request, cfg, store, now);
  const b = await readBody(request);
  const fields = await readProduct({ title: "", cat: "", price: 0, was: 0, stock: null, photo: "", bullets: [], ...b }, store);
  checkOldPrice(fields);
  const product = {
    art: "box", rating: 0, n: 0, colors: [{ name: "Default", hex: "#8A9BA8" }],
    specs: [["Seller", text(b.seller).slice(0, 60) || "Katharshop"]], kw: "", created: now, photoV: now, ...fields
  };
  const id = await store.insert(product); // a new number after the highest one ever used (owner products start at 1001)
  await cleanMedia(store, now);
  return reply(201, toJson({ ...product, id }, now), cors);
}

/** "Save changes" on the Sell page */
async function changeProduct(idText, request, cfg, store, now, cors) {
  await requireOwner(request, cfg, store, now);
  const id = productId(idText), fields = await readProduct(await readBody(request), store);
  const old = (await store.products()).find(p => p.id === id);
  if (!old) throw new ApiError(404, "No product " + id);
  checkOldPrice({ ...old, ...fields });
  if (fields.photo) fields.photoV = Math.max(now, old.photoV + 1);
  if (Object.keys(fields).length) await store.update(id, fields);
  if (fields.media) await cleanMedia(store, now);
  return reply(200, toJson((await store.products()).find(p => p.id === id) || { ...old, ...fields }, now), cors);
}
function productId(idText) {
  if (!/^\d{1,15}$/.test(idText)) throw new ApiError(400, "Bad product id.");
  return Number(idText);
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

/* ---------- photos and videos ---------- */

/** One part of a photo or video from the Sell page. In parts, a slow phone can send a big video too, and show how far it is. */
async function saveMediaPart(id, n, count, request, cfg, store, now, cors) {
  await requireOwner(request, cfg, store, now);
  const type = request.headers.get("Content-Type") || "";
  if (!MEDIA_TYPE.test(type)) throw new ApiError(400, "Only photos (JPG, PNG) and videos (MP4).");
  if (count > (type.startsWith("video/") ? MAX_PARTS : 2) || Number(request.headers.get("Content-Length") || 0) > PART) throw new ApiError(413, "That is too big.");
  const data = await request.arrayBuffer();
  if (n >= count || !data.byteLength || data.byteLength > PART || (n < count - 1 && data.byteLength !== PART)) throw new ApiError(400, "Bad part.");
  await store.files.save(id, n, count, type, data, now);
  return reply(200, { saved: n }, cors);
}

/** A photo or video. Videos are asked for in pieces ("Range: bytes=0-1"): iPhones play nothing without that. */
async function sendMedia(id, request, store, cors) {
  const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("Range") || "") || [];
  const ranged = Boolean(from || to);
  let n = Math.floor((Number(from) || 0) / PART);
  let part = await store.files.read(id, n);
  if (!part) throw new ApiError(404, "No such photo or video");
  const { type, size } = part;
  const start = from || !ranged ? Number(from || 0) : Math.max(0, size - Number(to)); // "-500" = the last 500 bytes
  const end = from && to ? Math.min(Number(to), size - 1) : size - 1;
  if (start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}`, ...cors } });

  let at = start;
  const next = async () => { // the bytes from "at" to the end of their part
    const k = Math.floor(at / PART);
    if (k !== n) { n = k; part = await store.files.read(id, n); }
    const bytes = new Uint8Array(part.data).subarray(at - n * PART, end + 1 - n * PART);
    at += bytes.length;
    return bytes;
  };
  const length = end - start + 1;
  let body = await next();
  if (at <= end) { // more than one part: one after the other, so the server never holds a whole video
    const first = body;
    const parts = new ReadableStream({
      start(c) { c.enqueue(first); },
      async pull(c) { if (at > end) c.close(); else c.enqueue(await next()); }
    });
    body = globalThis.FixedLengthStream ? parts.pipeThrough(new FixedLengthStream(length)) : parts;
  }
  return new Response(body, {
    status: ranged ? 206 : 200,
    headers: {
      "Content-Type": type,
      "Content-Length": String(length),
      "Accept-Ranges": "bytes",
      ...(ranged ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "cross-origin",
      ...cors
    }
  });
}

async function removeProduct(idText, request, cfg, store, now, cors) {
  await requireOwner(request, cfg, store, now);
  const id = productId(idText);
  if (!(await store.delete(id))) throw new ApiError(404, "No product " + id);
  await cleanMedia(store, now);
  return reply(200, { deleted: id }, cors);
}

/* ---------- orders ----------
   No money is paid here: the owner sees the order, contacts the customer and agrees on payment and delivery. */

/** "Place order": the price comes from the database, never from the browser, and the stock goes down in the same step */
async function placeOrder(request, store, now, cors) {
  const b = await readBody(request);
  const to = { name: text(b.name), phone: text(b.phone).replace(/[\s-]/g, ""), address: text(b.address), note: text(b.note) };
  if (!to.name || to.name.length > 80) throw new ApiError(400, "Enter your name.");
  if (!/^\+?\d{10,15}$/.test(to.phone)) throw new ApiError(400, "Enter your phone number.");
  if (to.address.length < 5 || to.address.length > 300) throw new ApiError(400, "Enter your address.");
  if (to.note.length > 300) throw new ApiError(400, "The note is too long.");
  const key = text(b.key); // made by the browser for each order: the same order sent twice (a slow connection) is saved once
  if (!/^[\w-]{16,64}$/.test(key)) throw new ApiError(400, "Bad order.");
  const again = await store.orderByKey(key);
  if (again) return reply(200, again, cors);

  const lines = Array.isArray(b.items) ? b.items : [];
  const good = l => l && Number.isInteger(l.id) && Number.isInteger(l.q) && l.q >= 1 && l.q <= 10;
  if (!lines.length || lines.length > 30 || !lines.every(good) || new Set(lines.map(l => l.id)).size !== lines.length) throw new ApiError(400, "Bad order.");
  const products = new Map((await store.products()).map(p => [p.id, p]));
  const items = lines.map(l => {
    const p = products.get(l.id);
    if (!p || p.stock < l.q || p.price !== l.price) throw new ApiError(409, CHANGED); // the shopper's page is a little old
    return { id: p.id, title: p.title, q: l.q, price: p.price };
  });

  const ip = await sha256Hex(request.headers.get("CF-Connecting-IP") || "unknown"); // only a hash is kept, for an hour
  if (await store.countOrder(ip, now, HOUR_MS) > ORDERS_PER_HOUR) throw new ApiError(429, "Too many orders. Try again in an hour.");
  const order = await store.placeOrder({ key, created: now, status: "new", to, items });
  if (!order) throw new ApiError(409, CHANGED); // somebody else bought the last one a moment ago
  return reply(201, order, cors);
}
const CHANGED = "The price or stock has changed.";

async function listOrders(request, cfg, store, now, cors) {
  await requireOwner(request, cfg, store, now);
  return reply(200, { orders: await store.orders(200) }, cors);
}

async function setOrderStatus(id, request, cfg, store, now, cors) {
  await requireOwner(request, cfg, store, now);
  const { status } = await readBody(request);
  if (!["new", "done", "cancelled"].includes(status)) throw new ApiError(400, "Unknown status.");
  if (!(await store.setOrderStatus(id, status))) throw new ApiError(409, "This order was cancelled, or does not exist.");
  return reply(200, { id, status }, cors);
}

/* ---------- notifications for the owner (push.js sends them; worker.js starts that after an order) ---------- */

async function pushKey(request, cfg, store, now, cors) {
  await requireOwner(request, cfg, store, now);
  return reply(200, { key: await publicKey(store) }, cors);
}
/** Remembers the device after a first message has really gone out to it */
async function addPushDevice(request, cfg, store, now, cors) {
  await requireOwner(request, cfg, store, now);
  const { endpoint, keys } = await readBody(request), device = { endpoint, keys: { p256dh: text(keys?.p256dh), auth: text(keys?.auth) } };
  if (!goodSubscription(device)) throw new ApiError(400, "This device can't get notifications.");
  const status = await sendPush(store, device, { hello: true }, now);
  if (status >= 300) {
    console.error("push:", status);
    throw new ApiError(502, "The notification could not be sent.");
  }
  await store.addPush(device);
  return reply(201, { on: true }, cors);
}
