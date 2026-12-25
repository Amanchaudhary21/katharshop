/* ==================================================================
   sell.js - The owner's pages: "Sell an item" (add, change and delete products, with photos and videos)
   and "Customer orders". With the shop server (API_URL) products are saved in its database and every
   shopper sees them; without it they are saved in this browser only (key bz:mine).
   The note at the top of the Sell page always says which of the two it is (saveNote).
   (file 11 of 13; the load order is at the bottom of index.html)
   ================================================================== */

/* ---------- Sell an item ---------- */
const MAX_PHOTOS = 10, MAX_VIDEOS = 2, MAX_VIDEO_MB = 50; // of one product; the same numbers are in cloud/src/api.js
let editing = null;  // the product being changed (#/sell?edit=1001), or null for a new one
let sellMedia = [];  // its photos, then its videos: {type: "photo" or "video", src, id}. No id yet = not on the server yet
const SELL_RULES = {
  title: v => (/[\u0900-\u097F]/.test(v) ? t("Write the name in English letters.") : v.length >= 3 || t("Give your item a name (at least 3 letters).")),
  price: v => Number(v) > 0 || t("Enter a price above 0."),
  off: v => (Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 99 && (salePrice() > 0 || !Number($("#sl_price").value))) || t("Enter a whole number from 0 to 99."),
  stock: v => (Number.isInteger(Number(v)) && Number(v) >= 0) || t("Enter a whole number, like 10.")
};

/* What the shopper pays: the price minus the discount */
function salePrice() {
  const price = Number($("#sl_price").value) || 0, off = Number($("#sl_off").value) || 0;
  if (editing && price === (editing.was || editing.price) && off === disc(editing)) return editing.price; // not touched: exactly as it was
  return off ? roundCur(price * (1 - off / 100)) : price;
}
const showSalePrice = () => { $("#sl_after").textContent = CUR.symbol + salePrice().toLocaleString("en-US"); };
document.addEventListener("input", e => { if (e.target.id === "sl_price" || e.target.id === "sl_off") showSalePrice(); });

/* Make a photo smaller (max 1000 px, about 150 KB), so the shop opens fast. "" = not a picture this browser can read */
function shrinkPhoto(file) {
  return new Promise(done => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, 1000 / Math.max(img.width, img.height));
      const cv = document.createElement("canvas");
      cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
      const g = cv.getContext("2d");
      g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height);
      g.drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      done(cv.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); done(""); };
    img.src = url;
  });
}
/* Can this browser play the video? Some phones save videos that others can't show. No answer in 10 s = yes. */
function canPlay(src) {
  return new Promise(done => {
    const v = document.createElement("video");
    v.onloadedmetadata = () => done(v.videoWidth > 0);
    v.onerror = () => done(false);
    setTimeout(() => done(true), 10000);
    v.muted = true; v.preload = "metadata"; v.src = src;
  });
}

/* Save your products. Returns false if the browser storage is full or blocked. */
function saveMine() {
  const mine = P.filter(p => p.mine);
  try { localStorage.setItem("bz:mine", JSON.stringify(mine)); return true; } catch (e) { return false; }
}
/* Only the store owner (OWNER_EMAILS in auth.js) can add or remove items. isMine = items the owner added. */
const isMine = p => p.mine && IS_OWNER;
function unlist(id) {
  const i = P.findIndex(p => p.id === id);
  if (i >= 0) P.splice(i, 1);
  PM.delete(id);
  state.cart = state.cart.filter(l => l.id !== id); save("cart");
  state.wish = state.wish.filter(x => x !== id); save("wish");
  state.recent = state.recent.filter(x => x !== id); save("recent");
  updateCounts();
}

function sellField(id, label, attrs, hint) {
  return `<div class="field"><label for="sl_${id}">${label}</label><input id="sl_${id}" name="${id}" autocomplete="off" aria-describedby="slerr_${id}" ${attrs}>${hint ? `<span class="muted" style="font-size:.82rem">${hint}</span>` : ""}<div class="err" id="slerr_${id}"></div></div>`;
}

/* what everybody else sees on the owner's pages; null for the owner */
function ownerOnly() {
  if (!USER) return signInPage("sell");
  return IS_OWNER ? null : { html: `<h1 class="sr" tabindex="-1">${t("Only for the store owner")}</h1>${emptyState(t("Only for the store owner"), t("You can still shop everything in the store."), "#/", t("Start shopping"))}` };
}
VIEWS.sell = (r = {}) => {
  const no = ownerOnly();
  if (no) return no;
  editing = PM.get(r.edit) || null;
  sellMedia = editing ? [...mediaOf(editing)] : [];
  const e = editing || {}, title = editing ? t("Edit item") : t("Sell an item");
  const priceAttrs = CUR.digits ? 'type="number" min="0.01" step="0.01" inputmode="decimal"' : 'type="number" min="1" step="1" inputmode="numeric"';
  const mine = P.filter(isMine);
  return {
    html: `<div class="sec-head" style="margin-top:0"><h1 id="sellTitle" tabindex="-1">${title}</h1><div class="row">${API_URL ? `<a class="btn small" href="#/customers">${t("Customer orders")}</a>` : ""}${editing ? `<a class="btn small" href="#/sell">${t("Add a new item instead")}</a>` : ""}</div></div>
    ${saveNote()}
    <form id="sellForm" class="panel stack sell-form" novalidate>
      <div class="field"><b>${t("Photos and videos")}</b>
        <div class="media-edit" id="mediaEdit">${mediaTiles()}</div>
        <input id="sl_photo" type="file" accept="image/*" multiple class="sr" data-chg="photo" aria-describedby="slerr_photo">
        ${API_URL ? `<input id="sl_video" type="file" accept="video/*" multiple class="sr" data-chg="video" aria-describedby="slerr_photo">` : ""}
        <div class="err" id="slerr_photo" role="status"></div>
      </div>
      ${sellField("title", t("Item name (in English letters)"), `type="text" maxlength="90" value="${esc(e.title || r.title || "")}"`)}
      ${/* the price is typed in rupees and saved in US dollars */
        sellField("price", t("Price ({symbol})", { symbol: CUR.symbol.trim() }), `${priceAttrs} value="${e.was || e.price || ""}"`)}
      ${sellField("off", t("Discount (%)"), `type="number" min="0" max="99" step="1" inputmode="numeric" placeholder="0" value="${editing && disc(e) ? disc(e) : ""}"`, t("Leave it empty if there is no discount."))}
      <div class="field"><b>${t("Price after the discount")}</b><output id="sl_after" for="sl_price sl_off" class="after-price">${CUR.symbol}${(e.price || 0).toLocaleString("en-US")}</output></div>
      ${sellField("stock", t("How many in stock"), `type="number" min="0" step="1" value="${editing ? e.stock : 10}" inputmode="numeric"`, t("It goes down by itself when somebody orders."))}
      <div class="field"><label for="sl_cat">${t("Department")}</label><select id="sl_cat" name="cat">${CATS.map(c => `<option value="${c.id}" ${c.id === (e.cat || r.cat) ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></div>
      <div class="field"><label for="sl_about">${t("About this item")}</label><textarea id="sl_about" name="about" maxlength="600" placeholder="${t("One point per line")}">${editing ? esc(e.bullets.join("\n")) : ""}</textarea></div>
      <button class="btn brand block" type="submit">${editing ? t("Save changes") : t("Save item to the shop")}</button>
      <p class="muted" style="font-size:.82rem">${API_URL ? t("Saved on the shop server. Every shopper sees it.") : t("Saved only in this browser.")}</p>
    </form>
    <section class="sec" aria-labelledby="h-mine"><div class="sec-head"><h2 id="h-mine">${t("Your items ({n})", { n: num(mine.length) })}</h2></div>
      ${mine.length ? `<div class="grid">${mine.map(card).join("")}</div>`
        : `<p class="muted">${t("You have not added any items yet.")}</p>`}
    </section>`,
    mount: API_URL ? checkShopServer : null
  };
};

const OWNER_SIGNIN = `<div><button class="btn small" type="button" data-act="signin" data-reason="sell">${t("Sign in with Google")}</button></div>`;
/* Where will the items be saved? Said at the top of the page, so the owner never has to guess.
   Without a server only this browser has them: other shoppers see nothing. */
function saveNote() {
  const host = esc(API_URL.replace(/^https?:\/\//, ""));
  const [kind, title, text] = !API_URL
    ? ["", t("Saved only in this browser"), t("Other shoppers can't see the items you add. To save them online for everyone, set up the free shop server (README.md, Put the shop online).")]
    : !ownerToken()
      ? ["", t("Sign in again to save online"), t("Press the button and choose your Google account. Until then nothing can be saved or deleted online.")]
      : ["ok", t("Saved online"), t("Every item you add is kept in the shop's online database ({host}), and every shopper sees it.", { host })];
  return `<div class="note save-note ${kind}" id="saveNote" role="status"><b>${title}</b><span>${text}</span>${API_URL && !ownerToken() ? OWNER_SIGNIN : ""}${API_URL ? `<span class="muted" id="saveLive">${t("Checking the shop server...")}</span>` : ""}</div>`;
}
/* After the page is shown: ask the shop server if it is working, and say so in the note */
async function checkShopServer() {
  let say, bad = false;
  try {
    const h = await api("/health");
    say = t("The shop server is working. Items online: {n}.", { n: num(h.products) });
  } catch (e) {
    bad = true;
    say = serverError(e);
  }
  const live = $("#saveLive"), note = $("#saveNote");
  if (!live || !note) return; // the owner already left this page
  live.textContent = say;
  note.classList.toggle("bad", bad);
  if (bad) note.classList.remove("ok");
}

/* ---------- the photos and videos on the form ---------- */
const countMedia = type => sellMedia.filter(m => m.type === type).length;
function mediaTiles() {
  const add = (id, type, text, max) => (countMedia(type) < max ? `<label class="media-add" for="${id}"><svg aria-hidden="true"><use href="#i-plus"/></svg><b>${text}</b><span class="muted">${num(countMedia(type))} / ${num(max)}</span></label>` : "");
  return sellMedia.map((m, i) => `<div class="media-tile">${m.type === "video" ? `<video src="${esc(m.src)}#t=0.1" muted playsinline preload="metadata"></video><span class="tag">${t("Video")}</span>`
    : `<img src="${esc(m.src)}" alt="">${i ? `<button class="tag" type="button" data-act="mediamain" data-n="${i}">${t("Make main")}</button>` : `<span class="tag main">${t("Main photo")}</span>`}`}
      <button class="x" type="button" data-act="mediadel" data-n="${i}" aria-label="${t("Remove")}">×</button></div>`).join("")
    + add("sl_photo", "photo", t("Add photos"), MAX_PHOTOS) + (API_URL ? add("sl_video", "video", t("Add videos"), MAX_VIDEOS) : "");
}
const showMedia = () => { const box = $("#mediaEdit"); if (box) box.innerHTML = mediaTiles(); };
ACT.mediadel = el => { sellMedia.splice(Number(el.dataset.n), 1); showMedia(); };
ACT.mediamain = el => { sellMedia.unshift(...sellMedia.splice(Number(el.dataset.n), 1)); showMedia(); };

/* Files were chosen (several at once is fine): check each one and put it on the form */
async function addMedia(el, type, max, read) {
  const list = sellMedia, files = [...el.files], room = max - countMedia(type), save = $('#sellForm button[type="submit"]'), say = $("#slerr_photo");
  el.value = ""; // so the same file can be chosen again
  let problem = files.length > room ? t(type === "photo" ? "Up to {n} photos. The rest were left out." : "Up to {n} videos. The rest were left out.", { n: num(max) }) : "";
  save.disabled = true;
  for (const [i, file] of files.slice(0, Math.max(0, room)).entries()) {
    say.textContent = t("Loading {n} of {all}...", { n: num(i + 1), all: num(Math.min(files.length, room)) });
    const [src, bad] = await read(file);
    if (list !== sellMedia) return; // the owner already left this form
    if (bad) problem = bad;
    else if (type === "photo") sellMedia.splice(countMedia("photo"), 0, { type, src });
    else sellMedia.push({ type, src });
    showMedia();
  }
  save.disabled = false;
  say.textContent = problem;
}
CHG.photo = el => addMedia(el, "photo", MAX_PHOTOS, async file => {
  const src = await shrinkPhoto(file);
  return [src, src ? "" : t("Could not read that picture. Try another one.")];
});
CHG.video = el => addMedia(el, "video", MAX_VIDEOS, async file => {
  if (file.size > MAX_VIDEO_MB * 1024 * 1024) return ["", t("That video is too big. It can have {n} MB (about half a minute).", { n: num(MAX_VIDEO_MB) })];
  const src = URL.createObjectURL(file);
  return [src, await canPlay(src) ? "" : t("This video can't be played here. Choose an MP4 video.")];
});

FORM.sellForm = async () => {
  if (!IS_OWNER) return;
  let first = null;
  const bad = (el, errEl, msg) => {
    const ok = !msg;
    const f = el.closest(".field"); if (f) f.classList.toggle("bad", !ok);
    el.setAttribute("aria-invalid", String(!ok));
    errEl.textContent = msg || "";
    if (!ok && !first) first = el;
  };
  bad($("#sl_photo"), $("#slerr_photo"), countMedia("photo") ? "" : t("Add a photo of your item."));
  Object.keys(SELL_RULES).forEach(k => {
    const el = $("#sl_" + k), r = SELL_RULES[k](el.value.trim());
    bad(el, $("#slerr_" + k), r === true ? "" : r);
  });
  if (first) { first.focus(); toast(t("Please fix the highlighted fields.")); return; }

  const val = k => $("#sl_" + k).value.trim();
  const about = val("about").split("\n").map(s => s.trim()).filter(Boolean);
  const full = Number(val("price")), price = salePrice(); // typed in rupees, saved in US dollars
  const item = { cat: val("cat"), title: val("title"), price: toUsd(price), was: full > price ? toUsd(full) : 0, stock: Number(val("stock")), bullets: about, media: sellMedia };
  if (API_URL) return saveToServer(item);
  const old = editing, id = old ? old.id : Math.max(1000, ...P.map(p => p.id)) + 1;
  const p = old || mk(id, "", "box", "", 0, 0, 0, 0, 0, C(["Default", "#8A9BA8"]), [], [["Seller", USER.first]], "", 1);
  const before = { ...p };
  const { price: usd, was, ...rest } = item;
  Object.assign(p, rest, { bullets: about.length ? about : ["Added by you on this device"], mine: true, owner: USER.id, usd, usdWas: was, photo: sellMedia[0].src });
  inShopCurrency(p);
  if (!old) { P.push(p); PM.set(id, p); }
  if (!saveMine()) {
    if (old) Object.assign(p, before); else unlist(id);
    toast(t("Not saved: your browser storage is full or blocked. Try a smaller photo or remove some items."));
    return;
  }
  savedNote(p, old);
};
function savedNote(p, old) {
  toast(t(old ? "{name} was changed" : "{name} is now in the shop", { name: `"${p.title}"` }), { href: `#/p/${p.id}`, label: t("View item") });
  if (route.name !== "sell") return; // the owner went on to another page while the photos were being sent
  if (old) go("/sell"); else rerender("#sellTitle");
}

/* Sends one photo or video to the server in parts of 1 MB (sendMedia in cloud/src/api.js). A part that gets lost is sent again. */
const PART = 1024 * 1024;
async function uploadMedia(m, sent) {
  const blob = await (await fetch(m.src)).blob();
  const type = blob.type === "video/quicktime" ? "video/mp4" : blob.type; // an iPhone's .mov is the same inside
  const id = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, "0")).join("");
  const count = Math.ceil(blob.size / PART);
  for (let n = 0; n < count; n++) {
    for (let left = 2; ; left--) {
      try {
        const res = await fetch(`${API_URL}/api/media/${id}/${n}/${count}`, { method: "PUT", body: blob.slice(n * PART, (n + 1) * PART, type), headers: { "Content-Type": type, Authorization: "Bearer " + ownerToken() } });
        if (res.ok) break;
        throw Object.assign(new Error("Server error " + res.status), { status: res.status });
      } catch (e) {
        if (!left || (e.status && e.status < 500)) throw e;
        await new Promise(r => setTimeout(r, 1500));
      }
    }
    sent((n + 1) / count);
  }
  m.id = id;
}

/* With the shop server: the product is saved in its database, and every shopper's store shows it at once (goLive in core.js) */
async function saveToServer(item) {
  if (!ownerToken()) { toast(t("Sign in with Google again first, then save the item.")); return; }
  const btn = $('#sellForm button[type="submit"]'), old = editing;
  const media = item.media, label = btn.textContent;
  if (old) { // only what changed: an order that came in meanwhile keeps its place in the stock
    if (media.map(m => m.src).join() === mediaOf(old).map(m => m.src).join()) delete item.media;
    if (item.stock === old.stock) delete item.stock;
  }
  btn.disabled = true; $("#mediaEdit").inert = true;
  let j;
  try {
    if (item.media) {
      const todo = media.filter(m => !m.id); // after a problem, what is already there is not sent again
      for (const [i, m] of todo.entries()) await uploadMedia(m, part => { btn.textContent = t("Sending photos and videos: {n}%", { n: num(Math.floor((i + part) / todo.length * 100)) }); });
      item.media = media.map(m => m.id);
    }
    j = await api(old ? `/products/${old.id}` : "/products", { method: old ? "PUT" : "POST", body: JSON.stringify(old ? item : { ...item, seller: USER.first || "" }) });
  } catch (e) {
    btn.disabled = false; btn.textContent = label; $("#mediaEdit").inert = false;
    toast(serverError(e)); if (e.status === 401) openSignIn({ reason: "sell" });
    return;
  }
  const p = fromServer(j);
  if (PM.has(p.id)) Object.assign(PM.get(p.id), p); else { P.push(p); PM.set(p.id, p); }
  saveSrvAdded();
  savedNote(p, old);
}

/* With the shop server, products are deleted from its database, so every shopper stops seeing them */
ACT.unsell = async el => {
  const id = Number(el.dataset.id), p = PM.get(id);
  if (!p || !IS_OWNER) return;
  if (API_URL && !ownerToken()) { go("/sell"); toast(t("Sign in with Google again first, then delete the item.")); return; }
  if (!confirm(t(API_URL ? "Delete {name} from the shop for every shopper?" : "Delete {name} from the shop?", { name: `"${p.title}"` }) + "\n\n" + t("It will also be removed from carts and wish lists."))) return;
  if (API_URL) {
    try { await api(`/products/${id}`, { method: "DELETE" }); }
    catch (e) { if (e.status !== 404) { toast(serverError(e)); if (e.status === 401) openSignIn({ reason: "sell" }); return; } /* 404: already gone */ }
  }
  unlist(id);
  if (API_URL) saveSrvAdded(); else saveMine();
  if (route.name === "product") go("/sell"); else rerender();
  toast(t(API_URL ? "{name} was deleted for everyone" : "{name} was deleted", { name: `"${p.title}"` }));
};

/* ---------- Customer orders (owner only) ----------
   Every order the shop server has: who, where, what, and buttons to contact the customer or to finish or cancel the order. */
let shopOrders = [];
VIEWS.customers = () => {
  const no = ownerOnly();
  if (no) return no;
  const head = `<div class="sec-head" style="margin-top:0"><h1 id="cuTitle" tabindex="-1">${t("Customer orders")}</h1><a class="btn small" href="#/sell">${t("Sell an item")}</a></div>`;
  if (!API_URL) return { html: `${head}<p class="note">${t("There is no shop server yet, so orders only come to you as WhatsApp messages.")}</p>` };
  if (!ownerToken()) return { html: `${head}<div class="note save-note"><b>${t("Sign in again to see the orders")}</b>${OWNER_SIGNIN}</div>` };
  return { html: `${head}<div class="stack" id="cuList" style="gap:16px"><p class="muted">${t("Loading orders...")}</p></div>`, mount: loadOrders };
};
async function loadOrders() {
  let html;
  try {
    shopOrders = (await api("/orders")).orders;
    html = shopOrders.length ? shopOrders.map(customerOrder).join("") : `<p class="muted">${t("No orders yet")}</p>`;
  } catch (e) { html = `<div class="note bad save-note"><span>${serverError(e)}</span>${ownerToken() ? "" : OWNER_SIGNIN}</div>`; }
  const list = $("#cuList");
  if (list) list.innerHTML = html;
}
function customerOrder(o) {
  const c = o.to, wa = waNumber(c.phone), id = `data-id="${esc(o.id)}"`;
  const items = o.items.map(l => ({ ...l, price: toCur(l.price) }));
  const total = roundCur(items.reduce((s, l) => s + l.price * l.q, 0));
  const status = { new: t("New"), done: t("Finished"), cancelled: t("Cancelled") }[o.status];
  return `<article class="order" aria-label="${t("Order {id}", { id: esc(o.id) })}">
    <div class="order-head"><div><span class="muted">${t("Order number")}</span><b class="mono">${esc(o.id)}</b></div><div><span class="muted">${t("Order placed")}</span><b>${esc(longDate(o.created))}</b></div><div><span class="muted">${t("Total")}</span><b>${money(total)}</b></div><div><span class="pill">${status}</span></div></div>
    <div class="order-body"><p style="padding-top:6px;overflow-wrap:anywhere"><b>${esc(c.name)}</b> · <a href="tel:${esc(c.phone)}">${esc(c.phone)}</a><br>${esc(c.address)}${c.note ? `<br><span class="muted">${t("Note")}: ${esc(c.note)}</span>` : ""}</p>
      ${items.map(l => orderLine(l, false, CUR.code)).join("")}
      <div class="row" style="padding-block:8px">${wa ? waButton(waLink(wa, t("Hello {name}! This is {shop}, about your order {id}.", { name: c.name, shop: BRAND, id: o.id })), t("WhatsApp the customer"), "wa small") : ""}
        ${o.status === "cancelled" ? "" : `<button class="btn small" type="button" data-act="ostatus" ${id} data-to="${o.status === "done" ? "new" : "done"}">${o.status === "done" ? t("Not finished yet") : t("Mark as finished")}</button><button class="btn danger small" type="button" data-act="ostatus" ${id} data-to="cancelled">${t("Cancel order")}</button>`}</div></div></article>`;
}
ACT.ostatus = async el => {
  const { id, to } = el.dataset;
  if (to === "cancelled" && !confirm(t("Cancel order {id}? Its items go back into the stock.", { id }))) return;
  el.disabled = true;
  try { await api(`/orders/${id}/status`, { method: "POST", body: JSON.stringify({ status: to }) }); }
  catch (e) { if (e.status !== 409) { el.disabled = false; toast(serverError(e)); return; } /* 409: already cancelled on another device */ }
  await loadOrders();
  if (to === "cancelled") syncShop();
};
