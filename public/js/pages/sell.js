/* ==================================================================
   sell.js - The owner's pages: "Sell an item" (add, change and delete products, with a photo)
   and "Customer orders". With the shop server (API_URL) products are saved in its database and every
   shopper sees them; without it they are saved in this browser only (key bz:mine).
   The note at the top of the Sell page always says which of the two it is (saveNote).
   (file 11 of 13; the load order is at the bottom of index.html)
   ================================================================== */

/* ---------- Sell an item ---------- */
let sellPhoto = "", editing = null; // editing = the product being changed (#/sell?edit=1001), or null for a new one
const SELL_RULES = {
  title: v => v.length >= 3 || t("Give your item a name (at least 3 letters)."),
  price: v => Number(v) > 0 || t("Enter a price above 0."),
  was: v => v === "" || Number(v) > Number($("#sl_price").value) || t("The old price must be higher than the price."),
  stock: v => (Number.isInteger(Number(v)) && Number(v) >= 0) || t("Enter a whole number, like 10.")
};

/* Make the photo small (max 600 px) so many items fit in the browser's storage */
function shrinkPhoto(file, done) {
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 600 / Math.max(img.width, img.height));
      const cv = document.createElement("canvas");
      cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
      const g = cv.getContext("2d");
      g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height);
      g.drawImage(img, 0, 0, cv.width, cv.height);
      done(cv.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => done("");
    img.src = reader.result;
  };
  reader.onerror = () => done("");
  reader.readAsDataURL(file);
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
  sellPhoto = editing ? editing.photo : "";
  const e = editing || {}, title = editing ? t("Edit item") : t("Sell an item");
  const priceAttrs = CUR.digits ? 'type="number" min="0.01" step="0.01" inputmode="decimal"' : 'type="number" min="1" step="1" inputmode="numeric"';
  const mine = P.filter(isMine);
  return {
    html: `<div class="sec-head" style="margin-top:0"><h1 id="sellTitle" tabindex="-1">${title}</h1><div class="row">${API_URL ? `<a class="btn small" href="#/customers">${t("Customer orders")}</a>` : ""}${editing ? `<a class="btn small" href="#/sell">${t("Add a new item instead")}</a>` : ""}</div></div>
    ${saveNote()}
    <form id="sellForm" class="sell-layout" novalidate>
      <section class="panel stack" aria-labelledby="h-photo"><h2 id="h-photo" style="${H2S}">1. ${t("Photo")}</h2>
        <label class="photo-drop" id="photoDrop" for="sl_photo">
          <img id="photoPrev" alt="" ${editing ? `src="${esc(e.photo)}"` : "hidden"}>
          <span id="photoHint" ${editing ? "hidden" : ""}><svg aria-hidden="true"><use href="#i-plus"/></svg><b>${t("Choose a photo")}</b><span class="muted">${t("JPG or PNG from your phone or computer")}</span></span>
        </label>
        <input id="sl_photo" type="file" accept="image/*" class="sr" data-chg="photo" aria-describedby="slerr_photo">
        <div class="err" id="slerr_photo" style="color:var(--bad)"></div>
      </section>
      <section class="panel stack" aria-labelledby="h-info"><h2 id="h-info" style="${H2S}">2. ${t("Details")}</h2>
        <div class="form-grid">
          <div class="wide">${sellField("title", t("Item name"), `type="text" maxlength="90" value="${esc(e.title || r.title || "")}"`)}</div>
          ${/* the price is typed in rupees and saved in US dollars */
            sellField("price", t("Price ({symbol})", { symbol: CUR.symbol.trim() }), `${priceAttrs} value="${e.price || ""}"`)}
          ${sellField("was", t("Old price ({symbol}), for a discount", { symbol: CUR.symbol.trim() }), `${priceAttrs} value="${e.was || ""}"`, t("Leave it empty if there is no discount."))}
          ${sellField("stock", t("How many in stock"), `type="number" min="0" step="1" value="${editing ? e.stock : 10}" inputmode="numeric"`, t("It goes down by itself when somebody orders."))}
          <div class="field wide"><label for="sl_cat">${t("Department")}</label><select id="sl_cat" name="cat">${CATS.map(c => `<option value="${c.id}" ${c.id === (e.cat || r.cat) ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></div>
          <div class="field wide"><label for="sl_about">${t("About this item")}</label><textarea id="sl_about" name="about" maxlength="600" placeholder="${t("One point per line")}">${editing ? esc(e.bullets.join("\n")) : ""}</textarea></div>
        </div>
        <button class="btn brand block" type="submit">${editing ? t("Save changes") : t("Save item to the shop")}</button>
        <p class="muted" style="font-size:.82rem">${API_URL ? t("Saved on the shop server. Every shopper sees it.") : t("Saved only in this browser.")}</p>
      </section>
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

CHG.photo = el => {
  const file = el.files && el.files[0], err = $("#slerr_photo");
  if (!file) return;
  if (!file.type.startsWith("image/")) { err.textContent = t("That file is not a picture. Choose a JPG or PNG."); return; }
  err.textContent = t("Loading photo...");
  shrinkPhoto(file, url => {
    sellPhoto = url;
    err.textContent = url ? "" : t("Could not read that picture. Try another one.");
    const prev = $("#photoPrev");
    if (!prev) return;
    prev.src = url; prev.hidden = !url;
    $("#photoHint").hidden = !!url;
  });
};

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
  bad($("#sl_photo"), $("#slerr_photo"), sellPhoto ? "" : t("Add a photo of your item."));
  Object.keys(SELL_RULES).forEach(k => {
    const el = $("#sl_" + k), r = SELL_RULES[k](el.value.trim());
    bad(el, $("#slerr_" + k), r === true ? "" : r);
  });
  if (first) { first.focus(); toast(t("Please fix the highlighted fields.")); return; }

  const val = k => $("#sl_" + k).value.trim();
  const usd = k => (val(k) ? toUsd(Number(val(k))) : 0); // typed in rupees, saved in US dollars
  const about = val("about").split("\n").map(s => s.trim()).filter(Boolean);
  const item = { cat: val("cat"), title: val("title"), price: usd("price"), was: usd("was"), stock: Number(val("stock")), bullets: about, photo: sellPhoto };
  if (API_URL) return saveToServer(item);
  const old = editing, id = old ? old.id : Math.max(1000, ...P.map(p => p.id)) + 1;
  const p = old || mk(id, "", "box", "", 0, 0, 0, 0, 0, C(["Default", "#8A9BA8"]), [], [["Seller", USER.first]], "", 1);
  const before = { ...p };
  const { price, was, ...rest } = item;
  Object.assign(p, rest, { bullets: about.length ? about : ["Added by you on this device"], mine: true, owner: USER.id, usd: price, usdWas: was });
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
  if (old) go("/sell"); else rerender("#sellTitle");
}

/* With the shop server: the product is saved in its database, and every shopper's store picks it up within a minute (syncShop) */
async function saveToServer(item) {
  if (!ownerToken()) { toast(t("Sign in with Google again first, then save the item.")); return; }
  const btn = $('#sellForm button[type="submit"]'), old = editing;
  if (old) { // only what changed: a photo that is still the server's stays there, and an order that came in meanwhile keeps its place in the stock
    if (item.photo === old.photo) delete item.photo;
    if (item.stock === old.stock) delete item.stock;
  }
  btn.disabled = true;
  let j;
  try {
    j = await api(old ? `/products/${old.id}` : "/products", { method: old ? "PUT" : "POST", body: JSON.stringify(old ? item : { ...item, seller: USER.first || "" }) });
  } catch (e) {
    btn.disabled = false;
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
