/* ==================================================================
   checkout.js - Checkout (one page: your details, then Place order),
   the order confirmation with the WhatsApp button, and the Orders page.
   No money is paid in the shop: the owner contacts the customer about payment and delivery.
   (file 10 of 14; the load order is at the bottom of index.html)
   ================================================================== */

/* ---------- Checkout ---------- */
const CO = { name: "", phone: "", address: "", note: "" };
const RULES = {
  name: v => v.length >= 2 || t("Enter your name."),
  phone: v => waNumber(v) !== "" || t("Enter a mobile number from Nepal (98XXXXXXXX) or Japan (080XXXXXXXX)."),
  address: v => v.length >= 5 || t("Enter the address for the delivery."),
  note: () => true
};
const dateFmt = d => fmtDate(d, { year: "numeric", month: "short", day: "numeric" });
const H2S = "font-size:1.15rem";

function field(id, label, attrs) {
  const a = `id="co_${id}" name="${id}" aria-describedby="err_${id}" ${attrs}`;
  return `<div class="field wide"><label for="co_${id}">${label}</label>${id === "address" || id === "note" ? `<textarea ${a} rows="2" maxlength="300">${esc(CO[id])}</textarea>` : `<input ${a} maxlength="80" value="${esc(CO[id])}">`}<div class="err" id="err_${id}"></div></div>`;
}
function miniLine(l) {
  const p = l.p;
  return `<div class="line">${art(p)}<div class="line-info"><a href="#/p/${p.id}">${esc(p.title)}</a><span class="muted">${t("Qty {n}", { n: num(l.q) })}</span></div><div class="line-total">${money(p.price * l.q)}</div></div>`;
}

VIEWS.checkout = () => {
  const tot = totals();
  if (!tot.items.length) return { html: `<h1 class="sr" id="coTitle" tabindex="-1">${t("Checkout")}</h1>${emptyState(t("Nothing to check out"), t("Your cart is empty. Add a few things first."), "#/", t("Start shopping"))}` };
  return {
    html: `<div class="sec-head" style="margin-top:0"><h1 id="coTitle" tabindex="-1">${t("Checkout")}</h1><a class="link" href="#/cart">${t("Back to cart")}</a></div>
    <div class="cart-layout">
      <form id="coForm" novalidate>
        <section class="panel stack" aria-labelledby="h-you"><h2 id="h-you" style="${H2S}">1. ${t("Your details")}</h2>
          <p class="muted">${t("You don't pay here. We contact you about payment and delivery.")}</p>
          <div class="form-grid">${field("name", t("Your name"), 'type="text" autocomplete="name"')}
            ${field("phone", t("Phone number (WhatsApp)"), 'type="tel" inputmode="tel" autocomplete="tel" placeholder="98XXXXXXXX"')}
            ${field("address", t("Address"), 'autocomplete="street-address"')}
            ${field("note", t("Note (you can leave this empty)"), "")}</div></section>
        <section class="panel" aria-labelledby="h-items"><h2 id="h-items" style="${H2S}">2. ${t("Review items")}</h2>${tot.items.map(miniLine).join("")}</section>
      </form>
      <aside class="receipt" id="sumBox" aria-label="${t("Order summary")}">${summaryInner("checkout")}</aside>
    </div>`
  };
};

let lastTry = { body: "", key: "" }; // the same order sent again (slow internet) keeps its key, so the server saves it once
FORM.coForm = async () => {
  let first = null;
  Object.keys(RULES).forEach(k => {
    const el = $("#co_" + k), v = el.value.trim(), r = RULES[k](v), ok = r === true;
    CO[k] = v;
    el.closest(".field").classList.toggle("bad", !ok);
    el.setAttribute("aria-invalid", String(!ok));
    $("#err_" + k).textContent = ok ? "" : r;
    if (!ok && !first) first = el;
  });
  if (first) { first.focus(); toast(t("Please fix the highlighted fields.")); return; }
  const tot = totals();
  if (!tot.items.length) { go("/cart"); return; }

  if (!API_URL) { // no shop server: the order can only travel in the WhatsApp message
    if (!SHOP_WHATSAPP) { toast(t("The shop can't take orders right now. Please try again later.")); return; }
    keepOrder({ id: "BZ-" + (Math.floor(Math.random() * 900000) + 100000), created: Date.now(), items: tot.items.map(l => ({ id: l.id, title: l.p.title, q: l.q, price: l.p.usd })), to: { ...CO } }, false);
    return;
  }
  const btn = $('#sumBox button[type="submit"]');
  if (btn.disabled) return;
  btn.disabled = true;
  const order = { name: CO.name, phone: CO.phone, address: CO.address, note: CO.note, items: tot.items.map(l => ({ id: l.id, q: l.q, price: l.p.usd })) };
  const body = JSON.stringify(order);
  if (lastTry.body !== body) lastTry = { body, key: [...crypto.getRandomValues(new Uint32Array(4))].map(n => n.toString(16).padStart(8, "0")).join("") };
  try {
    keepOrder(await api("/orders", { method: "POST", body: JSON.stringify({ ...order, key: lastTry.key }) }), true);
    syncShop(); // the new stock
  } catch (e) {
    btn.disabled = false;
    if (e.status === 409) { await syncShop(); go("/cart"); toast(t("The price or stock has changed. Please check your cart again.")); }
    else toast(e.status === 429 ? t("Too many orders. Please try again in an hour.") : serverError(e));
  }
};

/* Remember the order in this browser (Your orders), empty the cart and show the confirmation.
   o = the order as the server keeps it: prices in US dollars. online = the server has it. */
function keepOrder(o, online) {
  const items = o.items.map(l => ({ id: l.id, title: l.title, q: l.q, price: toCur(l.price) }));
  const total = roundCur(items.reduce((s, l) => s + l.price * l.q, 0));
  state.orders = [{ id: o.id, date: new Date(o.created).toISOString(), items, cur: CUR.code, sub: total, total, to: o.to, online }, ...state.orders.filter(x => x.id !== o.id)].slice(0, 30);
  state.cart = [];
  ["orders", "cart"].forEach(save);
  updateCounts();
  CO.note = "";
  lastTry = { body: "", key: "" };
  go("/done/" + o.id);
}

/* ---------- WhatsApp ---------- */
/* The message the customer sends: everything the owner needs to know */
const orderText = o => [t("Hello {shop}! This is my order {id}.", { shop: BRAND, id: o.id }), "",
  ...o.items.map(l => `• ${l.title} × ${num(l.q)} = ${money(l.price * l.q, orderCur(o))}`),
  `${t("Total")}: ${money(o.total, orderCur(o))}`, "",
  `${t("Name")}: ${o.to.name}`, `${t("Phone number")}: ${o.to.phone}`, `${t("Address")}: ${o.to.address}`,
  ...(o.to.note ? [`${t("Note")}: ${o.to.note}`] : [])].join("\n");
const waButton = (href, label, kind = "wa") => `<a class="btn ${kind}" href="${esc(href)}" target="_blank" rel="noopener">${label}</a>`;
const sendButton = o => (SHOP_WHATSAPP && o.to.address ? waButton(waLink(SHOP_WHATSAPP, orderText(o)), t("Send the order on WhatsApp")) : "");

/* ---------- Confirmation and Your orders ---------- */
/* the currency an order was made in (orders from before currencies were dollars) */
const orderCur = o => o.cur || "USD";

VIEWS.done = r => {
  const o = state.orders.find(x => x.id === r.id);
  if (!o) return notFound();
  const send = sendButton(o);
  return {
    html: `<div class="done">
      <div class="tick"><svg aria-hidden="true" style="fill:none"><use href="#i-check"/></svg></div>
      <h1 id="doneTitle" tabindex="-1">${o.online === false ? t("One more step: send your order on WhatsApp") : t("Thank you, {name}! We have your order.", { name: esc(o.to.name) })}</h1>
      <p>${t("Order number")} <b class="mono">${esc(o.id)}</b></p>
      <p>${o.online === false ? t("The shop gets your order only when you press Send in WhatsApp.") : t("We contact you on {phone} about payment and delivery.", { phone: `<b class="mono">${esc(o.to.phone || "")}</b>` })}</p>
      ${send ? `${o.online === false ? "" : `<p class="muted">${t("Want a faster answer? Send the order on WhatsApp too.")}</p>`}<div>${send}</div>` : ""}
      <div class="row" style="justify-content:center"><a class="btn" href="#/orders">${t("View your orders")}</a><a class="btn" href="#/">${t("Keep shopping")}</a></div>
    </div>
    <section class="panel" style="max-width:680px;margin:8px auto 0" aria-label="${t("Order details")}">
      ${o.items.map(it => orderLine(it, false, orderCur(o))).join("")}
      <div class="receipt" style="position:relative;top:0;border:0;padding:12px 0 0">
        <div class="r"><span>${t("Items")}</span><span>${money(o.sub, orderCur(o))}</span></div>
        ${/* only orders from before delivery was free and coupons were removed have these two rows */ ""}
        ${o.off ? `<div class="r"><span>${t("Discount")} (${esc(o.coupon)})</span><span>-${money(o.off, orderCur(o))}</span></div>` : ""}
        ${o.ship ? `<div class="r"><span>${t("Delivery")}</span><span>${money(o.ship, orderCur(o))}</span></div>` : ""}
        <div class="r total"><span>${t("Total")}</span><span>${money(o.total, orderCur(o))}</span></div>
      </div>
    </section>`
  };
};

/* again: with a "Buy it again" button. A product that was deleted since then shows by its name only. */
function orderLine(it, again, cur) {
  const p = PM.get(it.id);
  if (!p && !it.title) return "";
  const name = esc(it.title || p.title);
  return `<div class="line">${art(p || { title: it.title })}<div class="line-info">${p ? `<a href="#/p/${p.id}">${name}</a>` : `<b>${name}</b>`}<span class="muted">${t("Qty {n}", { n: num(it.q) })}</span>${again && p ? `<div><button class="btn small" type="button" data-act="again" data-id="${p.id}" ${p.stock < 1 ? "disabled" : ""}>${p.stock < 1 ? t("Unavailable") : t("Buy it again")}</button></div>` : ""}</div><div class="line-total">${money(it.price * it.q, cur)}</div></div>`;
}
VIEWS.orders = () => {
  if (!state.orders.length) return { html: `<h1 class="sr" id="ordTitle" tabindex="-1">${t("Your orders")}</h1>${emptyState(t("No orders yet"), t("Orders you place show up here."), "#/", t("Start shopping"))}` };
  return {
    html: `<div class="sec-head" style="margin-top:0"><h1 id="ordTitle" tabindex="-1">${t("Your orders")}</h1><button class="btn small" type="button" data-act="clearorders">${t("Clear orders")}</button></div>
    <div class="stack" style="gap:16px">${state.orders.map(o => `<article class="order" aria-label="${t("Order {id}", { id: esc(o.id) })}">
      <div class="order-head"><div><span class="muted">${t("Order placed")}</span><b>${esc(dateFmt(o.date))}</b></div><div><span class="muted">${t("Total")}</span><b>${money(o.total, orderCur(o))}</b></div><div><span class="muted">${t("Ship to")}</span><b>${esc(o.to.name)}</b></div><div><span class="muted">${t("Order number")}</span><b class="mono">${esc(o.id)}</b></div></div>
      <div class="order-body">${o.items.map(it => orderLine(it, true, orderCur(o))).join("")}${sendButton(o) ? `<p style="padding-block:8px">${sendButton(o)}</p>` : ""}</div></article>`).join("")}</div>`
  };
};
ACT.again = el => {
  const id = Number(el.dataset.id), p = PM.get(id);
  if (cartAdd(id, 1)) { flyToCart(el); toast(t("Added to your cart"), { href: "#/cart", label: t("View cart") }); }
  else toast(t("{name} is unavailable", { name: p ? p.title : t("That item") }));
};
ACT.clearorders = () => {
  state.orders = []; save("orders");
  rerender(); focusFirst("#ordTitle", "#main");
  toast(t("Orders cleared"));
};
