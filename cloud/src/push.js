/* ==================================================================
   push.js - Sends the owner's phone or computer a notification when somebody orders, also when the shop is closed there.
   This is "Web Push": the browser gives an address (endpoint) at Google, Apple, Mozilla or Microsoft, and two keys.
   The text is encrypted with those keys (RFC 8291), so only the owner's own device can read the customer's details.
   The shop signs each message with its own key pair (VAPID, RFC 8292), made once and kept in the database.
   ================================================================== */
const text = s => new TextEncoder().encode(s);
export const toB64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const fromB64 = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
const join = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
/** a public key as the 65 bytes the other side wants */
const rawKey = jwk => join(new Uint8Array([4]), fromB64(jwk.x), fromB64(jwk.y));

const PLACES = /^https:\/\/[\w.-]+\.(googleapis\.com|push\.apple\.com|mozilla\.com|notify\.windows\.com)\//; // the browsers' own push services
/** Is this what a browser gives when notifications are turned on? */
export function goodSubscription(s) {
  try {
    return PLACES.test(s.endpoint) && s.endpoint.length < 1000 && fromB64(s.keys.p256dh).length === 65 && fromB64(s.keys.auth).length === 16;
  } catch (e) {
    return false;
  }
}

/** the shop's own key pair: made the first time, then always the same */
async function shopKeys(store) {
  let saved = await store.setting("push_keys");
  if (!saved) {
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    await store.addSetting("push_keys", JSON.stringify(await crypto.subtle.exportKey("jwk", pair.privateKey)));
    saved = await store.setting("push_keys"); // two requests at once: the first one's keys count
  }
  return JSON.parse(saved);
}
export const publicKey = async store => toB64(rawKey(await shopKeys(store)));

async function hkdf(salt, secret, info, length) {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}
/** Encrypts a message for one device. (pair and salt are new for every message; the test gives its own.) */
export async function encrypt(message, keys, pair, salt = crypto.getRandomValues(new Uint8Array(16))) {
  const ecdh = { name: "ECDH", namedCurve: "P-256" };
  pair ||= await crypto.subtle.generateKey(ecdh, true, ["deriveBits"]);
  const theirs = fromB64(keys.p256dh), ours = rawKey(await crypto.subtle.exportKey("jwk", pair.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: await crypto.subtle.importKey("raw", theirs, ecdh, false, []) }, pair.privateKey, 256));
  const secret = await hkdf(fromB64(keys.auth), shared, join(text("WebPush: info\0"), theirs, ours), 32);
  const key = await crypto.subtle.importKey("raw", await hkdf(salt, secret, text("Content-Encoding: aes128gcm\0"), 16), "AES-GCM", false, ["encrypt"]);
  const iv = await hkdf(salt, secret, text("Content-Encoding: nonce\0"), 12);
  const locked = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, join(text(message), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, locked); // 4096 = the record size
}

/** Sends one message; gives the push service's answer (201 = sent; 404 or 410 = turned off on that device) */
export async function sendPush(store, sub, data, now = Date.now()) {
  const jwk = await shopKeys(store);
  const claims = { aud: new URL(sub.endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: "https://amanchaudhary21.github.io/katharshop/" };
  const unsigned = toB64(text(JSON.stringify({ typ: "JWT", alg: "ES256" }))) + "." + toB64(text(JSON.stringify(claims)));
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, text(unsigned));
  const res = await fetch(sub.endpoint, {
    method: "POST",
    headers: { TTL: "86400", Urgency: "high", "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", Authorization: `vapid t=${unsigned}.${toB64(signature)}, k=${toB64(rawKey(jwk))}` },
    body: await encrypt(JSON.stringify(data), sub.keys)
  });
  if (res.status === 404 || res.status === 410) await store.dropPush(sub.endpoint);
  return res.status;
}

/** Tells all of the owner's devices about a new order. sw.js in the store makes the words. A message has room for about 3,900 bytes. */
export async function tellOwner(store, order) {
  const cut = (s, n) => (s.length > n ? s.slice(0, n) + "…" : s);
  const data = {
    id: order.id, name: order.to.name, phone: order.to.phone, address: cut(order.to.address, 150), note: cut(order.to.note, 100),
    items: order.items.slice(0, 5).map(l => ({ title: cut(l.title, 60), q: l.q })), more: Math.max(0, order.items.length - 5),
    lines: order.items.map(l => [l.price, l.q])
  };
  await Promise.all((await store.pushes()).map(sub => sendPush(store, sub, data).catch(e => console.error("push:", e))));
}
