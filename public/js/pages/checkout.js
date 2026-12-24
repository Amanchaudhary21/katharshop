/* ==================================================================
   checkout.js - Checkout in two pages (your details, then payment),
   the order confirmation and the Orders page.
   (file 10 of 13; the load order is at the bottom of index.html)
   ================================================================== */

/* ---------- Checkout, confirmation, orders ---------- */
const CO = { first: "", last: "", email: "", phone: "", pay: "esewa" };
/* a Nepali mobile number: 10 digits starting 96, 97 or 98 (98XXXXXXXX), optionally with +977 in front;
   spaces and dashes are allowed while typing */
const phoneDigits = v => v.replace(/[\s-]/g, "");
const RULES = {
  first: v => v.length >= 1 || t("Enter your first name."),
  last: v => v.length >= 1 || t("Enter your last name."),
  email: v => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) || t("Enter an email like name@example.com."),
  phone: v => /^(\+?977)?9[678]\d{8}$/.test(phoneDigits(v)) || t("Enter a 10-digit mobile number, like 98XXXXXXXX.")
};
const detailsOk = () => Object.keys(RULES).every(k => RULES[k](String(CO[k] || "").trim()) === true);
const dateFmt = d => fmtDate(d, { year: "numeric", month: "short", day: "numeric" });
const H2S = "font-size:1.15rem";

function field(id, label, wide, attrs) {
  return `<div class="field${wide ? " wide" : ""}"><label for="co_${id}">${label}</label><input id="co_${id}" name="${id}" value="${esc(CO[id])}" aria-describedby="err_${id}" ${attrs}><div class="err" id="err_${id}"></div></div>`;
}
function miniLine(l) {
  const p = l.p;
  return `<div class="line">${art(p)}<div class="line-info"><a href="#/p/${p.id}">${esc(p.title)}</a><span class="muted">${t("Qty {n}", { n: num(l.q) })}</span></div><div class="line-total">${money(p.price * l.q)}</div></div>`;
}
const stepHead = (id, title, n, back, backLabel) => `<div class="sec-head" style="margin-top:0"><div><h1 id="${id}" tabindex="-1">${title}</h1><p class="muted">${t("Step {n} of {total}", { n: num(n), total: num(2) })}</p></div><a class="link" href="${back}">${backLabel}</a></div>`;
const nothingToCheckOut = id => ({ html: `<h1 class="sr" id="${id}" tabindex="-1">${t("Checkout")}</h1>${emptyState(t("Nothing to check out"), t("Your cart is empty. Add a few things first."), "#/", t("Start shopping"))}` });

/* Page 1 of 2: who the order is for, and the items */
VIEWS.checkout = () => {
  const tot = totals();
  if (!tot.items.length) return nothingToCheckOut("coTitle");
  if (!USER) return signInPage("buy", "/checkout");
  return {
    html: `${stepHead("coTitle", t("Checkout"), 1, "#/cart", t("Back to cart"))}
    <div class="cart-layout">
      <form id="coForm" novalidate>
        <section class="panel stack" aria-labelledby="h-you"><h2 id="h-you" style="${H2S}">1. ${t("Your details")}</h2>
          <div class="form-grid">${field("first", t("First name"), false, 'type="text" autocomplete="given-name"')}${field("last", t("Last name"), false, 'type="text" autocomplete="family-name"')}
            ${field("email", t("Email"), true, 'type="email" inputmode="email" autocomplete="email"')}
            ${field("phone", t("Phone number"), true, 'type="tel" inputmode="tel" autocomplete="tel" placeholder="98XXXXXXXX"')}</div></section>
        <section class="panel" aria-labelledby="h-items"><h2 id="h-items" style="${H2S}">2. ${t("Review items")}</h2>${tot.items.map(miniLine).join("")}</section>
      </form>
      <aside class="receipt" id="sumBox" aria-label="${t("Order summary")}">${summaryInner("checkout")}</aside>
    </div>`
  };
};

/* Page 2 of 2: how to pay. Opened straight from a link without the details, it sends the shopper back to page 1. */
VIEWS.payment = () => {
  const tot = totals();
  if (!tot.items.length) return nothingToCheckOut("payTitle");
  if (!USER) return signInPage("buy", "/checkout");
  if (!detailsOk()) return { html: `<h1 class="sr" id="payTitle" tabindex="-1">${t("Payment")}</h1>${emptyState(t("Add your details first"), t("We need your name, email and phone number before you pay."), "#/checkout", t("Go to checkout"))}` };
  return {
    html: `${stepHead("payTitle", t("Payment"), 2, "#/checkout", t("Back to your details"))}
    <div class="cart-layout">
      <form id="payForm" novalidate>
        <section class="panel stack" aria-labelledby="h-to"><div class="sec-head" style="margin:0"><h2 id="h-to" style="${H2S}">${t("Your details")}</h2><a href="#/checkout">${t("Change")}</a></div>
          <p><b>${esc(`${CO.first} ${CO.last}`)}</b><br><span class="muted">${esc(CO.phone)} · ${esc(CO.email)}</span></p></section>
        <section class="panel stack" aria-labelledby="h-pay"><h2 id="h-pay" style="${H2S}">${t("Choose how to pay")}</h2>
          <div role="radiogroup" aria-labelledby="h-pay">${payOpts()}</div>
          <div id="payBox">${payBox()}</div></section>
      </form>
      <aside class="receipt" id="sumBox" aria-label="${t("Order summary")}">${summaryInner("payment")}</aside>
    </div>`
  };
};
/* ---------- Payment: eSewa, Khalti and cash on delivery ----------
   Nothing here talks to a wallet or a bank. Every amount is in rupees, the shop's currency.
   Each method: [name, short line, kind, badge]. kind decides what happens at "Place order":
   "qr" shows a QR code to scan with the app, "cod" is paid in cash when the parcel arrives. */
const PAY = {
  esewa: ["eSewa", "Scan a QR code with the eSewa app", "qr", "eSewa"],
  khalti: ["Khalti", "Scan a QR code with the Khalti app", "qr", "Khalti"],
  cod: ["Cash on delivery", "Pay the delivery person in cash when it arrives", "cod", "COD"]
};
const payName = k => t(PAY[k][0]);
const payKind = () => PAY[CO.pay][2];
/* the currency an order was paid in (orders made before currencies were dollars) */
const orderCur = o => o.cur || "USD";

function payOpts() {
  return Object.entries(PAY).map(([k, [name, sub, , badge]]) => `<label class="opt"><input type="radio" id="pay-${k}" name="pay" value="${k}" data-chg="pay" ${CO.pay === k ? "checked" : ""}><span class="grow"><b>${t(name)}</b><br><span class="muted">${t(sub)}</span></span><span class="pay-badge pay-${k}" aria-hidden="true">${badge}</span></label>`).join("");
}
function payBox() {
  const amt = `<b>${money(totals().total)}</b>`;
  if (CO.pay === "cod") return `<p class="muted">${t("Pay the delivery person {amount} in cash when your parcel arrives. Please have the exact amount ready.", { amount: amt })}</p>`;
  return `<p class="muted">${t("When you press {button}, a QR code appears. Scan it with the {app} app to pay {amount}.", { button: `<b>${t("Place order")}</b>`, app: payName(CO.pay), amount: amt })}</p>`;
}
CHG.pay = el => {
  CO.pay = PAY[el.value] ? el.value : "esewa";
  $("#payBox").innerHTML = payBox();
};

// QR methods (eSewa, Khalti): load the QR drawing library only when someone picks one
let qrLib = null;
function loadQR() {
  return qrLib || (qrLib = new Promise((ok, fail) => {
    const s = document.createElement("script");
    s.src = "https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js";
    s.integrity = "sha384-mZT2gIty7ZDdOGkxfP6joZcYdMW1Jvj9dRlfpTmaJAKKXTqzygtB22k7FLe+KZC1";
    s.crossOrigin = "anonymous";
    s.onload = () => ok(window.qrcode);
    s.onerror = () => { qrLib = null; fail(new Error("offline")); };
    document.head.appendChild(s);
  }));
}
function qrPay(id, total, done) {
  const app = payName(CO.pay);
  const dlg = document.createElement("dialog");
  dlg.className = "qr-dialog pay-" + CO.pay;
  dlg.setAttribute("aria-labelledby", "qrTitle");
  dlg.innerHTML = `<div class="qr-head"><h2 id="qrTitle">${t("Pay with {app}", { app })}</h2><button class="btn small" type="button" data-qr="cancel" aria-label="${t("Cancel payment")}">${t("Cancel")}</button></div>
    <p class="qr-amount">${money(total)}</p>
    <div class="qr-code" id="qrCode"><span class="muted">${t("Making your QR code…")}</span></div>
    <p class="qr-timer" id="qrTimer" aria-live="polite"></p>
    <ol class="qr-steps"><li>${t("Open the {app} app on your phone.", { app })}</li><li>${t("Tap <b>Scan</b>.")}</li><li>${t("Point the camera at this code and confirm the amount.")}</li></ol>
    <button class="btn primary block" type="button" data-qr="paid">${t("I have paid")}</button>`;
  document.body.appendChild(dlg);
  let left = 300, tick = 0;
  const close = () => { clearInterval(tick); if (dlg.open) dlg.close(); dlg.remove(); };
  const draw = () => {
    loadQR().then(qrcode => {
      const q = qrcode(0, "M");
      q.addData(`https://example.com/katharshop-pay?app=${CO.pay}&order=${id}&npr=${Math.round(total)}`);
      q.make();
      $("#qrCode", dlg).innerHTML = q.createSvgTag({ cellSize: 6, margin: 3, scalable: true });
      $("#qrCode svg", dlg).setAttribute("aria-label", t("QR code to pay {amount} with {app}", { amount: money(total), app }));
      $("#qrCode svg", dlg).setAttribute("role", "img");
    }).catch(() => { $("#qrCode", dlg).innerHTML = `<span class="muted">${t("Could not load the QR code. Check your internet connection.")}</span>`; });
    left = 300; clearInterval(tick);
    const show = () => {
      if (left <= 0) {
        clearInterval(tick);
        $("#qrTimer", dlg).innerHTML = `${t("This code has expired.")} <button class="link" type="button" data-qr="again">${t("Make a new code")}</button>`;
        $("#qrCode", dlg).classList.add("expired");
        return;
      }
      $("#qrTimer", dlg).textContent = t("Code expires in {time}", { time: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` });
      left--;
    };
    $("#qrCode", dlg).classList.remove("expired");
    show(); tick = setInterval(show, 1000);
  };
  dlg.addEventListener("click", e => {
    const b = e.target.closest("[data-qr]");
    if (!b) return;
    if (b.dataset.qr === "cancel") { close(); toast(t("Payment cancelled. Your cart is unchanged.")); }
    else if (b.dataset.qr === "again") draw();
    else if (b.dataset.qr === "paid") {
      if (left <= 0) { toast(t("That code expired. Make a new one first.")); return; }
      b.disabled = true; b.textContent = t("Checking payment…");
      setTimeout(() => { close(); done(app); }, 900);
    }
  });
  dlg.addEventListener("cancel", () => { clearInterval(tick); setTimeout(() => dlg.remove(), 0); toast(t("Payment cancelled. Your cart is unchanged.")); });
  dlg.showModal();
  draw();
}

FORM.coForm = () => {
  if (!USER) { openSignIn({ reason: "buy", next: "/checkout" }); return; }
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
  go(totals().items.length ? "/payment" : "/cart");
};
FORM.payForm = () => {
  if (!USER) { openSignIn({ reason: "buy", next: "/checkout" }); return; }
  const tot = totals();
  if (!tot.items.length) { go("/cart"); return; }
  if (!detailsOk()) { go("/checkout"); return; }
  let id;
  do { id = "BZ-" + (Math.floor(Math.random() * 900000) + 100000); } while (state.orders.some(o => o.id === id));
  if (payKind() === "qr") qrPay(id, tot.total, app => placeOrder(id, tot, app));
  else placeOrder(id, tot, t("Cash on delivery"), { kind: "cod" });
};
function placeOrder(id, tot, payLabel, payInfo) {
  state.orders.unshift({
    id, date: new Date().toISOString(),
    items: tot.items.map(l => ({ id: l.id, q: l.q, price: l.p.price })),
    cur: CUR.code, // the amounts below are in this currency (orders made before currencies have none: dollars)
    sub: tot.sub, total: tot.total, // delivery is free, so these are the same
    eta: deliveryRange(), pay: payLabel, payInfo: payInfo || null,
    to: { name: `${CO.first} ${CO.last}`.trim(), phone: phoneDigits(CO.phone) }
  });
  state.orders = state.orders.slice(0, 30);
  state.cart = [];
  ["orders", "cart"].forEach(save);
  updateCounts();
  Object.assign(CO, { first: "", last: "", email: "", phone: "" });
  go("/done/" + id);
}

VIEWS.done = r => {
  const o = state.orders.find(x => x.id === r.id);
  if (!o) return notFound();
  const first = (o.to.name || "").split(" ")[0];
  return {
    html: `<div class="done">
      <div class="tick"><svg aria-hidden="true" style="fill:none"><use href="#i-check"/></svg></div>
      <h1 id="doneTitle" tabindex="-1">${first ? t("Thank you, {name}! Your order is placed.", { name: esc(first) }) : t("Thank you! Your order is placed.")}</h1>
      <p>${t("Order number")} <b class="mono">${esc(o.id)}</b></p>
      ${o.to.phone ? `<p>${t("Phone number")}: <b class="mono">${esc(o.to.phone)}</b></p>` : ""}
      <p>${t("Arrives {when}", { when: `<b>${esc(o.eta)}</b>` })}</p>
      ${o.pay ? `<p>${o.payInfo ? t("Payment") : t("Paid with")}: <b>${esc(o.pay)}</b></p>` : ""}
      ${payHowTo(o)}
      <div class="row" style="justify-content:center"><a class="btn primary" href="#/orders">${t("View your orders")}</a><a class="btn" href="#/">${t("Keep shopping")}</a></div>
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

// what to do next after a cash-on-delivery order; the amount is the order's own, in its own currency
function payHowTo(o) {
  if (!o.payInfo || o.payInfo.kind !== "cod") return "";
  const title = t("Cash on delivery");
  return `<section class="pay-howto" aria-label="${title}"><h2>${title}</h2><div class="r"><span>${t("Pay the delivery person")}</span><b class="mono">${esc(money(o.total, orderCur(o)))}</b></div><p class="muted">${t("Have the exact amount ready when the parcel arrives.")}</p></section>`;
}

function orderLine(it, again, cur) {
  const p = PM.get(it.id);
  if (!p) return "";
  return `<div class="line">${art(p)}<div class="line-info"><a href="#/p/${p.id}">${esc(p.title)}</a><span class="muted">${t("Qty {n}", { n: num(it.q) })}</span>${again ? `<div><button class="btn small" type="button" data-act="again" data-id="${p.id}" ${p.stock < 1 ? "disabled" : ""}>${p.stock < 1 ? t("Unavailable") : t("Buy it again")}</button></div>` : ""}</div><div class="line-total">${money(it.price * it.q, cur)}</div></div>`;
}
VIEWS.orders = () => {
  if (!USER) return signInPage("orders");
  if (!state.orders.length) return { html: `<h1 class="sr" id="ordTitle" tabindex="-1">${t("Your orders")}</h1>${emptyState(t("No orders yet"), t("Orders you place show up here."), "#/", t("Start shopping"))}` };
  return {
    html: `<div class="sec-head" style="margin-top:0"><h1 id="ordTitle" tabindex="-1">${t("Your orders")}</h1><button class="btn small" type="button" data-act="clearorders">${t("Clear orders")}</button></div>
    <div class="stack" style="gap:16px">${state.orders.map(o => `<article class="order" aria-label="${t("Order {id}", { id: esc(o.id) })}">
      <div class="order-head"><div><span class="muted">${t("Order placed")}</span><b>${esc(dateFmt(o.date))}</b></div><div><span class="muted">${t("Total")}</span><b>${money(o.total, orderCur(o))}</b></div><div><span class="muted">${t("Ship to")}</span><b>${esc(o.to.name)}</b></div><div><span class="muted">${t("Order number")}</span><b class="mono">${esc(o.id)}</b></div></div>
      <div class="order-body"><p class="muted" style="padding-top:6px">${t("Arrives {when}", { when: esc(o.eta) })}${o.pay ? ` · ${t("Paid with")} ${esc(o.pay)}` : ""}</p>${o.items.map(it => orderLine(it, true, orderCur(o))).join("")}</div></article>`).join("")}</div>`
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
