/* ==================================================================
   notices.js - The owner's notification center: the bell in the header (with the number of new orders) and the page behind it,
   which says who ordered what, with phone and address. It fills itself: every order changes the shop's "rev" number, the server
   tells the open store at once (goLive in core.js), and then loadNotices() asks for the orders.
   With "Turn on notifications" the phone also gets a message when the store is closed (cloud/src/push.js sends it, sw.js shows it).
   (file 12 of 14; the load order is at the bottom of index.html)
   ================================================================== */
const SEEN = "bz:noticesSeen"; // the time of the newest order the owner has already looked at on this device
let notices = [], newestNotice = null;
const seenUntil = () => { try { return Number(localStorage.getItem(SEEN)) || 0; } catch (e) { return 0; } };
const orderTotal = o => roundCur(o.items.reduce((s, l) => s + toCur(l.price) * l.q, 0));

/* The owner's header has the bell instead of "Your orders" (that one is in the account menu) */
function mountBell() {
  $('.icon-btn[href="#/orders"]').outerHTML = `<a class="icon-btn" href="#/notices" id="bell" aria-label="${t("Notifications")}" data-tip="${t("Notifications")}"><svg aria-hidden="true"><use href="#i-bell"/></svg><span class="count" id="noticeCount"></span></a>`;
  loadNotices();
}
async function loadNotices() {
  if (!IS_OWNER || !API_URL || !ownerToken()) return;
  try { notices = (await api("/orders")).orders; } catch (e) { return; /* the next change asks again */ }
  const newest = Math.max(0, ...notices.map(o => o.created)), before = newestNotice;
  newestNotice = newest;
  if (before !== null && newest > before) {
    const o = notices.find(x => x.created === newest);
    toast(t("New order from {name}: {amount}", { name: o.to.name, amount: money(orderTotal(o)) }), { href: "#/notices", label: t("View") });
  }
  if (route.name === "notices") showNotices(); else countNotices();
}
function countNotices() {
  const n = notices.filter(o => o.created > seenUntil()).length, el = $("#noticeCount");
  if (el) { el.textContent = n ? num(n) : ""; $("#bell").setAttribute("aria-label", n ? t("Notifications: {n} new", { n: num(n) }) : t("Notifications")); }
}

VIEWS.notices = () => {
  const no = ownerOnly();
  if (no) return no;
  const head = `<div class="sec-head" style="margin-top:0"><h1 id="noTitle" tabindex="-1">${t("Notifications")}</h1><a class="btn small" href="#/customers">${t("Customer orders")}</a></div>`;
  if (!API_URL || !ownerToken()) return { html: `${head}<div class="note save-note"><b>${t("Sign in again to see the orders")}</b>${OWNER_SIGNIN}</div>` };
  return { html: `${head}<div class="note save-note" id="pushNote" hidden></div><div class="stack" id="noList" style="gap:12px"><p class="muted">${t("Loading orders...")}</p></div>`, mount: () => { loadNotices(); showPushNote(); } };
};
/* The list. What was not seen yet is marked; from now on it counts as seen. */
function showNotices() {
  const list = $("#noList"), seen = seenUntil();
  if (!list) return;
  list.innerHTML = notices.length ? notices.map(o => notice(o, o.created > seen)).join("") : `<p class="muted">${t("No orders yet. When somebody orders, it shows here at once.")}</p>`;
  if (document.hidden) return; // nobody is looking
  try { localStorage.setItem(SEEN, String(Math.max(seen, newestNotice))); } catch (e) { /* blocked */ }
  countNotices();
}
function notice(o, fresh) {
  const c = o.to, wa = waNumber(c.phone);
  return `<article class="panel notice ${fresh ? "fresh" : ""}">
    <div class="row notice-head"><b>${t("{name} ordered", { name: esc(c.name) })}</b>${fresh ? `<span class="pill">${t("New")}</span>` : ""}${o.status === "cancelled" ? `<span class="pill">${t("Cancelled")}</span>` : ""}<span class="muted">${esc(longDate(o.created))}</span></div>
    <ul>${o.items.map(l => `<li>${esc(l.title)} × ${num(l.q)} = ${money(roundCur(toCur(l.price) * l.q))}</li>`).join("")}</ul>
    <p><b>${t("Total")}: ${money(orderTotal(o))}</b> · <span class="mono">${esc(o.id)}</span></p>
    <dl><dt>${t("Phone")}</dt><dd><a href="tel:${esc(c.phone)}">${esc(c.phone)}</a></dd><dt>${t("Address")}</dt><dd>${esc(c.address)}</dd>${c.note ? `<dt>${t("Note")}</dt><dd>${esc(c.note)}</dd>` : ""}</dl>
    ${wa ? `<div class="row">${waButton(waLink(wa, t("Hello {name}! This is {shop}, about your order {id}.", { name: c.name, shop: BRAND, id: o.id })), t("WhatsApp the customer"), "wa small")}</div>` : ""}
  </article>`;
}

/* ---------- notifications while the store is closed ---------- */
const canPush = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const pushSub = async () => { const reg = canPush() && await navigator.serviceWorker.getRegistration(); return reg ? reg.pushManager.getSubscription() : null; };
async function showPushNote() {
  const on = await pushSub().catch(() => null), box = $("#pushNote");
  if (!box) return;
  const iPhone = /iPhone|iPad/.test(navigator.userAgent);
  const [title, text, act, label] = on ? [t("Notifications are on for this device"), t("You get a message when somebody orders, also when the shop is closed."), "pushoff", t("Turn off")]
    : !canPush() ? [t("Notifications while the shop is closed"), iPhone ? t("On an iPhone, first press Share, then Add to Home Screen. Open the shop from that icon and come back here.") : t("This browser can't do that. Try Chrome or Edge.")]
      : Notification.permission === "denied" ? [t("Notifications are blocked on this device"), t("Allow notifications for this site in the device's settings, then open this page again.")]
        : [t("Get a message for every order"), t("Also when the shop is closed. Press the button on each phone or computer where you want it."), "pushon", t("Turn on notifications")];
  box.className = `note save-note ${on ? "ok" : ""}`;
  box.innerHTML = `<b>${title}</b><span>${text}</span>${act ? `<div><button class="btn small ${on ? "" : "brand"}" type="button" data-act="${act}">${label}</button></div>` : ""}`;
  box.hidden = false;
}
ACT.pushon = async el => {
  if (await Notification.requestPermission() !== "granted") { showPushNote(); return; } // asked first: an iPhone allows the question only right after the press
  el.disabled = true;
  try {
    const reg = await navigator.serviceWorker.ready, { key } = await api("/push/key");
    const bytes = Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
    try { await api("/push", { method: "POST", body: JSON.stringify(sub) }); } // the server sends a first message at once, so the owner sees that it works
    catch (e) { await sub.unsubscribe(); throw e; }
  } catch (e) { toast(e.status || e.name === "TypeError" ? serverError(e) : t("Notifications could not be turned on here.")); }
  showPushNote();
};
/* The server notices by itself: the push service answers "gone" to the next message */
const pushOff = async () => { const sub = await pushSub(); if (sub) await sub.unsubscribe(); };
ACT.pushoff = async () => { await pushOff().catch(() => {}); showPushNote(); };
/* a press on the message, while the store is open: show this page */
if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", e => { if (e.data && e.data.go === "/notices") go("/notices"); });
