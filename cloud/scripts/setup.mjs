/* ==================================================================
   setup.mjs - Puts the shop online, step by step. Double-click deploy-cloud.bat (it runs this),
   or in the cloud folder:   node scripts/setup.mjs

     1. checks Node.js and installs wrangler (Cloudflare's own tool)
     2. logs you in to Cloudflare (your browser opens: log in and click Allow; the account is free)
     3. puts the server online (the free D1 database is made by itself)
     4. asks for the owner password (typed hidden, kept as a Cloudflare secret, never in a file)
     5. writes the server's address into public/js/core/data.js (SHOP_SERVER)
     6. checks that the server answers

   You can run it again any time: to change the owner password, or after the server's code changed.
   (Messages are in simple English only: the Windows console can't show Nepali letters.)
   ================================================================== */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

export const NEEDS_NODE = [22, 12]; // wrangler needs Node.js 22.12 or newer
const URL_PATTERN = /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+$/i;

/** true if this Node.js version ("22.3.0") is older than the one wrangler needs */
export function nodeTooOld(version, needs = NEEDS_NODE) {
  const [major, minor] = version.split(".").map(Number);
  return major < needs[0] || (major === needs[0] && minor < needs[1]);
}

/** The server's address from wrangler's output file (one JSON per line; the "deploy" line has "targets"), or "" */
export function deployedUrl(ndjson) {
  for (const line of String(ndjson).split(/\r?\n/)) {
    let entry;
    try {
      entry = JSON.parse(line);
    } catch (e) {
      continue;
    }
    if (entry && entry.type === "deploy" && Array.isArray(entry.targets)) {
      const target = entry.targets.find(t => /workers\.dev/.test(t));
      if (target) return /^https?:\/\//.test(target) ? target.replace(/^http:/, "https:").replace(/\/+$/, "") : "https://" + target.replace(/\/+$/, "");
    }
  }
  return "";
}

/** data.js with SHOP_SERVER set to this address (the line endings and everything else stay as they are) */
export function withShopServer(dataJs, url) {
  const line = /const SHOP_SERVER = "[^"]*";/;
  if (!line.test(dataJs)) throw new Error('No line like: const SHOP_SERVER = "";');
  if (!URL_PATTERN.test(url)) throw new Error("That is not a web address: " + url);
  return dataJs.replace(line, () => `const SHOP_SERVER = "${url}";`);
}

/* ------------------------------------------------------------------ the steps */

async function main() {
  const CLOUD = fileURLToPath(new URL("..", import.meta.url));
  const DATA_JS = fileURLToPath(new URL("../../public/js/core/data.js", import.meta.url));
  const windows = process.platform === "win32";

  const say = (text = "") => console.log(text);
  const step = (n, title) => say(`\n=== Step ${n} of 6: ${title} ===`);
  const stop = message => {
    say("\nSTOPPED: " + message);
    say("Nothing is broken: fix what it says above, then double-click deploy-cloud.bat again.");
    process.exit(1);
  };
  /* runs a command in the cloud folder; you see what it prints (and can answer what it asks) */
  const run = (command, args, options = {}) => spawnSync(command, args, { cwd: CLOUD, stdio: "inherit", shell: windows, ...options });
  /* one question; the keyboard goes back to the commands after it */
  const ask = async question => {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try {
      return (await rl.question(question)).trim();
    } finally {
      rl.close();
    }
  };

  say("Katharshop: put the shop online (free)");
  say("This saves what the owner adds in an online database, so every shopper sees it, with the photos.");

  step(1, "Node.js and wrangler");
  if (nodeTooOld(process.versions.node)) stop(`Node.js ${NEEDS_NODE.join(".")} or newer is needed, and this is ${process.versions.node}. Install the LTS version from https://nodejs.org .`);
  say(`Node.js ${process.versions.node} is fine.`);
  if (!existsSync(join(CLOUD, "node_modules", "wrangler"))) {
    say("Installing wrangler (Cloudflare's tool). This takes a minute, only the first time...");
    if (run("npm", ["install", "--no-audit", "--no-fund"]).status !== 0) stop("npm install did not work. Check the internet connection.");
  }

  step(2, "Cloudflare login");
  const who = run("npx", ["wrangler", "whoami", "--json"], { stdio: ["inherit", "pipe", "inherit"], encoding: "utf8" });
  if (who.status === 0) {
    let email = "";
    try {
      email = JSON.parse(who.stdout).email || "";
    } catch (e) { /* the name is only for showing */ }
    say("You are logged in to Cloudflare" + (email ? " as " + email : "") + ".");
  } else {
    say("You are not logged in to Cloudflare yet.");
    say("Your browser will open now. Log in (or make a free account at https://dash.cloudflare.com/sign-up ), then click Allow.");
    if (run("npx", ["wrangler", "login"]).status !== 0) stop("The Cloudflare login did not finish.");
  }

  step(3, "Putting the server online");
  say("If it asks for a workers.dev name, type any short name (letters and numbers, like your own name).");
  const outDir = mkdtempSync(join(tmpdir(), "katharshop-"));
  const outFile = join(outDir, "deploy.ndjson");
  const deploy = run("npx", ["wrangler", "deploy"], { env: { ...process.env, WRANGLER_OUTPUT_FILE_PATH: outFile } });
  if (deploy.status !== 0) stop("The deploy did not work. Read the message above.");
  let url = existsSync(outFile) ? deployedUrl(readFileSync(outFile, "utf8")) : "";
  rmSync(outDir, { recursive: true, force: true });
  while (!URL_PATTERN.test(url)) {
    url = (await ask("Copy the address that looks like https://katharshop-api.xxxx.workers.dev from above and paste it here: ")).replace(/\/+$/, "");
  }
  say("The server is at: " + url);

  step(4, "Owner password");
  say("Pick a long password that only you know. You type it here (nothing shows while you type),");
  say("and once on the Sell page of the shop ('Shop server' box, Connect). It is kept at Cloudflare, not in a file.");
  const again = await ask("Set the owner password now? (Press Enter for yes, or type n if you set it before and it is fine): ");
  if (!/^n/i.test(again) && run("npx", ["wrangler", "secret", "put", "OWNER_PASSWORD"]).status !== 0) stop("The owner password was not saved.");

  step(5, "Telling the shop where the server is");
  try {
    writeFileSync(DATA_JS, withShopServer(readFileSync(DATA_JS, "utf8"), url));
    say(`Written to public/js/core/data.js:  const SHOP_SERVER = "${url}";`);
  } catch (e) {
    say(`Could not change public/js/core/data.js (${e.message}). Put this line in it yourself:`);
    say(`  const SHOP_SERVER = "${url}";`);
  }

  step(6, "Checking the server");
  let health = null;
  for (let tries = 0; tries < 8 && !health; tries++) {
    try {
      const res = await fetch(url + "/api/health");
      if (res.ok) health = await res.json();
    } catch (e) { /* a new address can take a minute to be known everywhere */ }
    if (!health) {
      say("Waiting for the new address to be known (it can take a minute)...");
      await new Promise(done => setTimeout(done, 5000));
    }
  }
  if (!health) say("The server did not answer yet. Wait a minute, then open " + url + "/api/health in your browser: it should show ok.");
  else if (!health.ownerReady) say("The server works, but it has no owner password yet. Run this again and set it in step 4.");
  else say("The server works. Items in the shop now: " + health.products + ". The owner password is set.");

  say("\n========================================================");
  say("DONE. Two things are left:");
  say("  1. Publish the shop, so the live site learns the server's address. In the main folder:");
  say("       git add -A");
  say('       git commit -m "Put the shop online"');
  say("       git push");
  say("     (the live site updates in a minute or two)");
  say("  2. Open the live shop, sign in as the owner, open 'Sell an item', type the owner password in the");
  say("     'Shop server' box and press Connect. The note at the top turns green: saved online.");
  say("========================================================");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(e => {
    console.error("\nSTOPPED:", e && e.message ? e.message : e);
    process.exit(1);
  });
}
