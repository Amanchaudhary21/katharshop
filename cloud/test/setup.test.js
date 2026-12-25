/* The small helpers of scripts/setup.mjs (the one-time "put the shop online" script).
   The steps themselves (login, deploy) need a Cloudflare account, so they can only be tried for real. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { deployedUrl, nodeTooOld, withShopServer, withNextDataVersion, NEEDS_NODE } from "../scripts/setup.mjs";

const DATA_JS = readFileSync(fileURLToPath(new URL("../../public/js/core/data.js", import.meta.url)), "utf8")
  .replace(/const SHOP_SERVER = "[^"]*";/, 'const SHOP_SERVER = "";'); // as it was before the shop had a server

test("Node.js older than 22.12 is refused, newer is fine", () => {
  assert.deepEqual(NEEDS_NODE, [22, 12]);
  for (const old of ["20.12.2", "21.7.3", "22.11.0", "18.0.0"]) assert.equal(nodeTooOld(old), true, old);
  for (const fine of ["22.12.0", "22.23.4", "23.0.0", "24.1.0", "25.0.0"]) assert.equal(nodeTooOld(fine), false, fine);
});

test("the server's address is found in wrangler's output file, with or without https://", () => {
  const line = targets => JSON.stringify({ type: "deploy", version: 1, worker_name: "katharshop-api", targets });
  assert.equal(deployedUrl(line(["katharshop-api.aman.workers.dev"])), "https://katharshop-api.aman.workers.dev");
  assert.equal(deployedUrl(line(["https://katharshop-api.aman.workers.dev/"])), "https://katharshop-api.aman.workers.dev");
  assert.equal(deployedUrl(line(["shop.example.com", "katharshop-api.aman.workers.dev"])), "https://katharshop-api.aman.workers.dev");
  const file = [JSON.stringify({ type: "wrangler-session", version: 1 }), "not json", line(["katharshop-api.aman.workers.dev"]), ""].join("\r\n");
  assert.equal(deployedUrl(file), "https://katharshop-api.aman.workers.dev");
  for (const none of ["", "garbage", line([]), line(["shop.example.com"]), JSON.stringify({ type: "version-upload", targets: ["a.workers.dev"] })])
    assert.equal(deployedUrl(none), "", none);
});

test("SHOP_SERVER in data.js is set to the address, and nothing else in the file changes", () => {
  const url = "https://katharshop-api.aman.workers.dev";
  const out = withShopServer(DATA_JS, url);
  assert.ok(out.includes(`const SHOP_SERVER = "${url}";`));
  assert.equal(out.replace(url, ""), DATA_JS, "only the address was added");
  assert.equal(withShopServer(out, "https://katharshop-api.other.workers.dev").includes(url), false, "running again replaces the address");
  assert.equal(withShopServer(DATA_JS.replace(/\n/g, "\r\n"), url).split("\r\n").length, DATA_JS.split("\n").length, "Windows line ends stay");
});

test("a missing SHOP_SERVER line or a made-up address is refused", () => {
  assert.throws(() => withShopServer("const X = 1;", "https://a.workers.dev"), /SHOP_SERVER/);
  for (const bad of ["", "katharshop-api.aman.workers.dev", "http://a.workers.dev", 'https://a.workers.dev";alert(1);"', "https://a b.workers.dev"])
    assert.throws(() => withShopServer(DATA_JS, bad), /not a web address/, bad);
});

test("the version of data.js in index.html goes up by one, and nothing else changes", () => {
  const html = '<script src="js/i18n/ne.js?v=9"></script>\n<script src="js/core/data.js?v=9"></script>';
  assert.equal(withNextDataVersion(html), html.replace("data.js?v=9", "data.js?v=10"));
  assert.throws(() => withNextDataVersion("<html>"));
});
