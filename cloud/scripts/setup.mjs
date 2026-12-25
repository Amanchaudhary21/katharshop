/* ==================================================================
   setup.mjs - Puts the shop online, step by step. Double-click deploy-cloud.bat (it runs this),
   or in the cloud folder:   node scripts/setup.mjs

     1. checks Node.js and installs wrangler (Cloudflare's own tool)
     2. logs you in to Cloudflare (your browser opens: log in and click Allow; the account is free)
     3. puts the server online (the free D1 database is made by itself)
     4. checks that the server answers
     5. writes the server's address into public/js/core/data.js (SHOP_SERVER)
     6. publishes the shop (git commit and push of those two files), so the live site uses the server

   You can run it again any time, for example after the server's code changed.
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

/** index.html with the next version number for data.js, so browsers fetch the changed file and not their saved copy */
export function withNextDataVersion(html) {
  const link = /(js\/core\/data\.js\?v=)(\d+)/;
  if (!link.test(html)) throw new Error("No data.js?v= in index.html");
  return html.replace(link, (_, start, n) => start + (Number(n) + 1));
}

/* ------------------------------------------------------------------ the steps */

async function main() {
  const CLOUD = fileURLToPath(new URL("..", import.meta.url));
  const ROOT = fileURLToPath(new URL("../..", import.meta.url));
  const FILES = ["public/js/core/data.js", "public/index.html"];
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

  step(4, "Checking the server");
  let health = null;
  for (let tries = 0; tries < 24 && !health; tries++) {
    try {
      const res = await fetch(url + "/api/health");
      if (res.ok) health = await res.json();
    } catch (e) { /* a new address can take a minute to be known everywhere */ }
    if (!health) {
      if (!tries) say("Waiting for the new address to be known (it can take a minute or two)...");
      await new Promise(done => setTimeout(done, 5000));
    }
  }
  if (!health) stop("The server did not answer yet. Wait a few minutes, then run this again.");
  say("The server works. Items in the shop now: " + health.products + ".");

  step(5, "Telling the shop where the server is");
  const [dataJs, html] = FILES.map(f => readFileSync(join(ROOT, f), "utf8"));
  const newData = withShopServer(dataJs, url);
  if (newData !== dataJs) {
    writeFileSync(join(ROOT, FILES[0]), newData);
    writeFileSync(join(ROOT, FILES[1]), withNextDataVersion(html));
  }
  say(`public/js/core/data.js has:  const SHOP_SERVER = "${url}";`);

  step(6, "Publishing the shop");
  const git = (...args) => spawnSync("git", args, { cwd: ROOT, stdio: "inherit" }).status === 0; // no shell: the message has spaces
  const changed = !git("diff", "--quiet", "HEAD", "--", ...FILES);
  if (changed && !git("commit", "-m", "Connect the shop to its online server", "--", ...FILES)) stop("The git commit did not work.");
  if (!git("push", "origin", "HEAD:main")) stop("The git push did not work. Read the message above.");

  say("\n========================================================");
  say("DONE. The live shop uses the server in a minute or two.");
  say("Open it, sign in with the owner's Google account, and press + to add an item.");
  say("If you were signed in already, sign out and in again once.");
  say("========================================================");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(e => {
    console.error("\nSTOPPED:", e && e.message ? e.message : e);
    process.exit(1);
  });
}
