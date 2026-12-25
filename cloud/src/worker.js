/* ==================================================================
   worker.js - The online shop server. Cloudflare runs this file for every request to the server's
   address (https://katharshop-api.<your-name>.workers.dev). The store itself (the pages, the pictures)
   stays on GitHub Pages; this server keeps the products the owner adds (so every shopper sees them) and the orders,
   in a free D1 database.

   Settings (wrangler.jsonc, and one secret):
     DB              the D1 database (made by itself the first time you run "npm run deploy")
     OWNER_EMAILS    who may change the shop and see the orders (the owner's Gmail)
     CORS_ORIGINS    the web addresses of the store that may call this server
     GOOGLE_CLIENT_ID the shop's Google sign-in (the same as in public/js/core/auth.js)
   ================================================================== */
import { handleApi } from "./api.js";
import { D1Store } from "./d1-store.js";

const html = body => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Katharshop shop server</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:34rem;margin:12vh auto;padding:0 1rem;color:#1f2933}code{background:#eef1f4;padding:.1em .35em;border-radius:4px}</style>
${body}</html>`;

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);

    if (pathname === "/api" || pathname.startsWith("/api/")) {
      if (!env.DB) {
        return new Response(JSON.stringify({ error: "The database is not connected. Run: npm run deploy (in the cloud folder)." }),
          { status: 503, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
      }
      return handleApi(request, env, new D1Store(env.DB));
    }

    /* the server's own address in a browser: a small "it works" page */
    if (pathname === "/") {
      return new Response(html(`<h1>Katharshop shop server is running &#10003;</h1>
<p>It keeps the shop's products and orders.</p>
<p>The shop: <a href="https://amanchaudhary21.github.io/katharshop/">amanchaudhary21.github.io/katharshop</a></p>
<p>Check: <a href="/api/health"><code>/api/health</code></a></p>`), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
    }
    return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
};
