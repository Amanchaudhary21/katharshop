/* ==================================================================
   auth.js - Sign in with Google. Anyone can look around the store, search, keep a wish list, fill a
   cart and place an order without signing in (a "guest"). Signing in is needed for the profile and to write
   reviews, and for the owner: only the owner's Google account can change the products and see the orders.
   The sign-in is a pop-up (dialog): the "Sign in" button in the header opens it.
   NOTE: shoppers' accounts are kept in this browser (key bz:users). The owner's sign-in is checked
   by the shop server (cloud/src/api.js), so nobody else can change the shop.
   (file 4 of 14; the load order is at the bottom of index.html)
   ================================================================== */

/* ---------- Google sign-in setup ----------
   Paste your own Google "OAuth client ID" between the quotes to turn on the
   "Sign in with Google" button. README.md explains how to get one (free).
   Google sign-in works on the live site (https://amanchaudhary21.github.io) and on
   http://localhost:8080 (start.bat), as long as both addresses are listed
   under "Authorized JavaScript origins" for your Client ID. It does not work when
   index.html is opened by double-clicking it. */
const GOOGLE_CLIENT_ID = "1014530565910-58qe3k87k41h70bpdu61qc2tckepdths.apps.googleusercontent.com";

/* ---------- Store owner ----------
   Only these accounts see the owner's pages. The shop server has its own list (OWNER_EMAILS in cloud/wrangler.jsonc). */
const OWNER_EMAILS = ["amanecdy@gmail.com"];

/* ---------- Accounts and the signed-in shopper ---------- */
const AUTH = {
  users() { try { return JSON.parse(localStorage.getItem("bz:users")) || []; } catch (e) { return []; } },
  saveUsers(list) { try { localStorage.setItem("bz:users", JSON.stringify(list)); return true; } catch (e) { return false; } },
  /* add a new account, or save changes to one that exists */
  put(user) { const list = AUTH.users().filter(u => u.id !== user.id); return AUTH.saveUsers([...list, user]); },
  /* the signed-in account stays signed in until "Sign out" */
  session() { try { return JSON.parse(localStorage.getItem("bz:session")) || null; } catch (e) { return null; } },
  start(user) { try { localStorage.setItem("bz:session", JSON.stringify({ id: user.id })); } catch (e) { /* blocked */ } },
  end() {
    try { localStorage.removeItem("bz:session"); localStorage.removeItem("bz:ownerToken"); } catch (e) { /* blocked */ }
    try { if (window.google && google.accounts) google.accounts.id.disableAutoSelect(); } catch (e) { /* not loaded */ }
  }
};
/* Account IDs are always unique */
const newId = () => "u" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

const USER = (() => { const s = AUTH.session(); return s ? AUTH.users().find(u => u.id === s.id) || null : null; })();
const IS_OWNER = !!(USER && USER.email && OWNER_EMAILS.includes(USER.email));

const cleanEmail = s => s.trim().toLowerCase();

/* Google sends back a signed token. We read the name, email and photo from it. */
function readGoogleToken(token) {
  const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
  const json = decodeURIComponent([...atob(part)].map(c => "%" + c.charCodeAt(0).toString(16).padStart(2, "0")).join(""));
  return JSON.parse(json);
}
let gsiLoad = null;
const loadGoogle = () => gsiLoad || (gsiLoad = new Promise((ok, fail) => {
  const s = document.createElement("script");
  s.src = "https://accounts.google.com/gsi/client?hl=" + LANG; s.async = true; s.onload = ok; s.onerror = fail;
  document.head.appendChild(s);
}));

/* ---------- Guests ----------
   A guest's cart, wish list, recently viewed items and orders are saved in this browser too (bz:cart, bz:wish, bz:recent, bz:orders;
   an account's own are bz:<account id>:cart and so on). When the guest signs in, they are added to the account's:
   the same item adds up (never more than 10, or what is in stock), the wish list joins, recent items go first,
   and the colour theme the guest picked stays. Then the guest copies are cleared, so nothing is added twice. */
function adoptGuestState(userId) {
  const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* blocked */ } };
  const drop = k => { try { localStorage.removeItem(k); } catch (e) { /* blocked */ } };
  const list = k => { const v = read(k); return Array.isArray(v) ? v : []; };
  const own = k => "bz:" + userId + ":" + k, guest = k => "bz:" + k;
  const stockOf = id => { const p = typeof PM !== "undefined" ? PM.get(id) : null; return Math.min(10, p ? p.stock : 10); };

  const lines = new Map();
  for (const l of [...list(own("cart")), ...list(guest("cart"))]) {
    if (l && Number.isFinite(l.id) && l.q > 0) lines.set(l.id, (lines.get(l.id) || 0) + Math.floor(l.q));
  }
  const cart = [...lines].map(([id, q]) => ({ id, q: Math.min(q, stockOf(id)) })).filter(l => l.q > 0);
  if (cart.length || list(guest("cart")).length) write(own("cart"), cart);

  const wish = list(own("wish"));
  const joined = [...wish, ...list(guest("wish")).filter(id => !wish.includes(id))];
  if (joined.length !== wish.length) write(own("wish"), joined);

  const recent = [...list(guest("recent")), ...list(own("recent"))].filter((id, i, all) => all.indexOf(id) === i).slice(0, 8);
  if (recent.length) write(own("recent"), recent);

  if (list(guest("orders")).length) write(own("orders"), [...list(guest("orders")), ...list(own("orders"))].slice(0, 30));

  const theme = read(guest("theme"));
  if (theme === "light" || theme === "dark") write(own("theme"), theme);
  ["cart", "wish", "recent", "orders", "theme"].forEach(k => drop(guest(k)));
}

/* ---------- The sign-in pop-up ---------- */
const LOGO = `<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M5 15L8 5h24l3 10z" fill="currentColor"/><path d="M12.5 5L11.5 15M20 5v10M27.5 5l1 10" stroke="var(--g-logo-gap)" stroke-width="3"/><path d="M5 15q3.75 5 7.5 0 3.75 5 7.5 0 3.75 5 7.5 0 3.75 5 7.5 0z" fill="var(--accent)"/><path d="M9 21v13h22V21" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"/><rect x="16" y="26" width="8" height="8" fill="currentColor"/></svg>`;
/* the shop's name as separate letters, so the style sheet can drop them in one by one and send a small wave along the word */
const WORD = `<span class="g-word" role="img" aria-label="katharshop">${[..."katharshop"].map((ch, i) => `<span style="--i:${i}" aria-hidden="true">${ch}</span>`).join("")}</span>`;

/* the line under "Welcome to Katharshop": says why the shopper is asked (reason: account, review, sell) */
const signInWhy = reason => ({
  account: t("Your profile and sign-ins are kept under your Google account."),
  review: t("Sign in with Google to write a review."),
  sell: t("Only the store owner can change products and see the orders.")
})[reason] || t("You can also order without signing in.");

function signInHtml(reason) {
  const perks = [t("Your own cart, wish list and orders"), t("Order now, agree on payment with us afterwards")].map(s => `<li>${s}</li>`).join("");
  return `<dialog class="si" id="signIn" aria-labelledby="siHead">
    <div class="si-scene" aria-hidden="true"></div>
    <button class="si-x" type="button" data-act="signinclose" aria-label="${t("Close")}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button>
    <div class="si-body">
      <div class="g-logo g-logo-card">${LOGO}${WORD}</div>
      <h2 id="siHead" tabindex="-1">${t("Welcome to Katharshop")}</h2>
      <p class="g-sub">${signInWhy(reason)}</p>
      <div class="g-google" id="g_google" aria-live="polite"></div>
      <p class="g-err" id="g_err" role="alert"></p>
      <ul class="g-perks">${perks}</ul>
      <button class="link si-later" type="button" data-act="signinclose">${t("Continue shopping")}</button>
    </div>
  </dialog>`;
}

function openSignIn(opts = {}) {
  const old = $("#signIn");
  if (old) old.remove();
  document.body.insertAdjacentHTML("beforeend", signInHtml(opts.reason));
  const dlg = $("#signIn");
  dlg.addEventListener("click", e => { if (e.target === dlg) closeSignIn(); }); // a click on the dark area around the card
  dlg.addEventListener("close", () => { document.documentElement.classList.remove("si-open"); dlg.remove(); });
  const root = document.documentElement;
  root.style.setProperty("--sbw", Math.max(0, innerWidth - root.clientWidth) + "px"); // the page behind keeps its width when its scroll bar goes away
  root.classList.add("si-open");
  if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", ""); // very old browsers: no real pop-up, but it still shows
  $("#siHead").focus();
  mountGoogle($("#g_google"));
}
function closeSignIn() {
  const dlg = $("#signIn");
  if (!dlg) return;
  if (dlg.close) dlg.close(); else { dlg.remove(); document.documentElement.classList.remove("si-open"); }
}

/* Google's own button. It needs your Client ID (top of this file) and a http:// address. */
function mountGoogle(slot) {
  if (!GOOGLE_CLIENT_ID || location.protocol === "file:") {
    slot.innerHTML = `<p class="g-setup"><b>${t("Sign in with Google is not set up yet.")}</b> ${!GOOGLE_CLIENT_ID ? t("Add your Google Client ID at the top of js/core/auth.js.") : ""} ${location.protocol === "file:" ? t("Open the store with start.bat instead of double-clicking index.html.") : ""} ${t("See README.md.")}</p>`;
    return;
  }
  slot.innerHTML = `<div class="g-loading"><span class="g-spin" aria-hidden="true"></span>${t("Loading Google sign-in…")}</div>`;
  loadGoogle().then(() => {
    if (!mountGoogle.ready) {
      /* a random one-time value: Google puts it inside the signed token, and we check it comes back unchanged */
      const nonce = crypto.getRandomValues(new Uint32Array(4)).join("-");
      try { sessionStorage.setItem("bz:nonce", nonce); } catch (x) { /* blocked */ }
      google.accounts.id.initialize({ client_id: GOOGLE_CLIENT_ID, nonce, callback: r => onGoogle(r.credential) });
      mountGoogle.ready = true;
    }
    slot.innerHTML = "";
    google.accounts.id.renderButton(slot, { theme: "outline", size: "large", shape: "pill", text: "continue_with", locale: LANG, width: Math.max(220, Math.min(400, slot.clientWidth || 360)) });
  }).catch(() => {
    slot.innerHTML = `<p class="g-setup">${t("Could not reach Google. Check your internet connection.")}</p><button type="button" class="btn g-retry">${t("Try again")}</button>`;
    slot.querySelector(".g-retry").onclick = () => { gsiLoad = null; document.querySelectorAll('script[src*="accounts.google.com/gsi"]').forEach(s => s.remove()); mountGoogle(slot); };
  });
}
function signInError(msg) { const el = $("#g_err"); if (el) el.textContent = msg; }
async function onGoogle(token) {
  let g;
  try { g = readGoogleToken(token); } catch (x) { return signInError(t("Google sign-in did not work. Please try again.")); }
  let nonce = ""; try { nonce = sessionStorage.getItem("bz:nonce") || ""; } catch (x) { /* blocked */ }
  const issuer = g.iss === "https://accounts.google.com" || g.iss === "accounts.google.com";
  if (g.aud !== GOOGLE_CLIENT_ID || !issuer || (nonce && g.nonce !== nonce) || g.exp * 1000 < Date.now() || !g.email || g.email_verified === false) return signInError(t("Google sign-in did not work. Please try again."));
  const mail = cleanEmail(g.email), users = AUTH.users();
  if (API_URL && OWNER_EMAILS.includes(mail)) { // the server checks Google's signature and gives the owner a key for 30 days
    try { localStorage.setItem("bz:ownerToken", (await api("/owner/google", { method: "POST", body: JSON.stringify({ credential: token }) })).token); }
    catch (e) { return signInError(e.status ? t("Google sign-in did not work. Please try again.") : serverError(e)); }
  }
  let user = users.find(u => u.google === g.sub) || users.find(u => u.email === mail);
  if (user) Object.assign(user, { google: g.sub, picture: g.picture || user.picture });
  else user = { id: newId(), first: g.given_name || g.name || mail.split("@")[0], last: g.family_name || "", email: mail, google: g.sub, picture: g.picture || "", created: new Date().toISOString() };
  if (!AUTH.put(user)) return signInError(t("Your browser is blocking storage, so you can't sign in here."));
  enterAs(user, "Google");
}
/* remember the last 5 sign-ins (when and how) for the profile page, bring the guest's cart along, and open the store again as this shopper */
function enterAs(user, via) {
  user.logins = [{ at: new Date().toISOString(), via }, ...(user.logins || [])].slice(0, 5);
  AUTH.put(user); AUTH.start(user);
  adoptGuestState(user.id);
  try { sessionStorage.setItem("bz:welcome", "1"); } catch (e) { /* blocked */ }
  location.reload();
}
