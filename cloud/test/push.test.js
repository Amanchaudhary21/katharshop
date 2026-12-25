/* Tests for the owner's notifications (src/push.js).  Run:  npm test */
import { test } from "node:test";
import assert from "node:assert/strict";
import { encrypt, fromB64, goodSubscription, publicKey, tellOwner, toB64 } from "../src/push.js";
import { handleApi } from "../src/api.js";
import { MemoryStore } from "./memory-store.js";

const P256 = { name: "ECDH", namedCurve: "P-256" };
const BOSS = "owner@shop.test";
/* the example in RFC 8291, appendix A */
const RFC = {
  keys: { p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" },
  priv: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw", pub: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  out: "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
};
test("the encryption gives exactly the result printed in the standard (RFC 8291)", async () => {
  const b = fromB64(RFC.pub), jwk = { kty: "EC", crv: "P-256", x: toB64(b.slice(1, 33)), y: toB64(b.slice(33)), ext: true };
  const pair = { publicKey: await crypto.subtle.importKey("jwk", jwk, P256, true, []), privateKey: await crypto.subtle.importKey("jwk", { ...jwk, d: RFC.priv }, P256, false, ["deriveBits"]) };
  assert.equal(toB64(await encrypt("When I grow up, I want to be a watermelon", RFC.keys, pair, fromB64(RFC.salt))), RFC.out);
});

test("only the browsers' own push services are accepted", () => {
  const ok = endpoint => goodSubscription({ endpoint, keys: RFC.keys });
  for (const good of ["https://fcm.googleapis.com/fcm/send/a", "https://web.push.apple.com/a", "https://updates.push.services.mozilla.com/wpush/v2/a", "https://wns2-sg2p.notify.windows.com/w/?token=a"]) assert.equal(ok(good), true, good);
  for (const bad of ["http://fcm.googleapis.com/a", "https://evil.example/fcm.googleapis.com/", "https://evilgoogleapis.com/a", "", undefined]) assert.equal(ok(bad), false, String(bad));
  assert.equal(goodSubscription({ endpoint: "https://web.push.apple.com/a", keys: { p256dh: "AA", auth: "AA" } }), false);
});

test("turning on needs the owner; an order goes to every device, signed; a device that was turned off is forgotten", async t => {
  const store = new MemoryStore(), now = Date.now(), token = "ab".repeat(32), sent = [];
  let answer = 201;
  t.mock.method(globalThis, "fetch", async (url, o) => { sent.push([url, o]); return new Response(null, { status: answer }); });
  const call = (method, path, body, tok = token) => handleApi(new Request("https://shop.test/api" + path, { method, headers: { Authorization: "Bearer " + tok }, body: body && JSON.stringify(body) }), { OWNER_EMAILS: BOSS }, store);
  await store.saveOwnerSession(Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))).toString("hex"), BOSS, now + 1e6, now);
  const sub = { endpoint: "https://web.push.apple.com/one", keys: RFC.keys };
  assert.equal((await call("GET", "/push/key", null, "")).status, 401);
  assert.equal((await call("POST", "/push", sub, "")).status, 401);
  assert.equal((await call("POST", "/push", { endpoint: "https://evil.example/" })).status, 400);
  const { key } = await (await call("GET", "/push/key")).json();
  assert.equal(fromB64(key).length, 65);
  assert.equal(key, await publicKey(store), "always the same key");
  answer = 403;
  assert.equal((await call("POST", "/push", sub)).status, 502);
  assert.equal((await store.pushes()).length, 0, "a device that got nothing is not remembered");
  answer = 201;
  assert.equal((await call("POST", "/push", sub)).status, 201);

  sent.length = 0;
  const long = "क".repeat(300);
  await tellOwner(store, { id: "KS-1001", to: { name: long.slice(0, 80), phone: "9812345678", address: long, note: long }, items: Array.from({ length: 30 }, () => ({ title: long.slice(0, 90), q: 10, price: 1234.5678 })) });
  const [url, o] = sent[0];
  assert.equal(url, sub.endpoint);
  assert.ok(o.body.length <= 4096, "the push services take 4096 bytes: " + o.body.length);
  const [, jwt, k] = /^vapid t=([^,]+), k=(.+)$/.exec(o.headers.Authorization), [h, c, sig] = jwt.split(".");
  assert.equal(k, key);
  assert.equal(JSON.parse(Buffer.from(c, "base64url")).aud, "https://web.push.apple.com");
  const pub = await crypto.subtle.importKey("raw", fromB64(k), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  assert.ok(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pub, fromB64(sig), new TextEncoder().encode(h + "." + c)));
  answer = 410;
  await tellOwner(store, { id: "KS-1002", to: { name: "R", phone: "1", address: "K", note: "" }, items: [] });
  assert.equal((await store.pushes()).length, 0);
});
