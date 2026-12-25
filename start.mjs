/* start.mjs - Opens the store on this computer at http://localhost:8080 (start.bat runs it).
   It only hands the files in public/ to the browser. Close the window to stop it. */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { exec } from "node:child_process";

const PUBLIC = fileURLToPath(new URL("public", import.meta.url));
const URL_HERE = "http://localhost:8080";
const TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json"
};
const openBrowser = () => { if (process.platform === "win32" && !process.argv.includes("--no-open")) exec(`start "" ${URL_HERE}`); };

const server = createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(req.url.split("?")[0]);
    const file = normalize(join(PUBLIC, path.endsWith("/") ? path + "index.html" : path));
    if (!file.startsWith(PUBLIC + sep)) throw new Error("outside public/");
    const body = await readFile(file);
    res.writeHead(200, { "Content-Type": TYPES[extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" });
    res.end(body);
  } catch (e) {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not found");
  }
});
server.on("error", e => {
  if (e.code !== "EADDRINUSE") throw e;
  console.log("Port 8080 is already in use. Close the other store window (or program) that uses it, then start again.");
  process.exitCode = 1;
});
server.listen(8080, "127.0.0.1", () => { // only this computer can open it
  console.log(`Katharshop is open at ${URL_HERE}\nClose this window to stop it.`);
  openBrowser();
});
