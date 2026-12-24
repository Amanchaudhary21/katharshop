/* ==================================================================
   cart.js - Cart, order summary and wish list.
   (file 9 of 13; the load order is at the bottom of index.html)
   ================================================================== */

/* ---------- Cart, order summary, wish list ---------- */
const focusFirst = (...sels) => { for (const s of sels) { const el = $(s); if (el && !el.disabled) { el.focus({ preventScroll: true }); return; } } };
const SANS = "font-family:var(--font-body)";

/* The receipt-style box used on the cart, checkout and payment pages: the items and the total
   (delivery is free and there are no coupons, so the total is what the items cost).
   mode: "cart" (go to checkout), "checkout" (continue to payment) or "payment" (place the order). */
function summaryInner(mode) {
  const tot = totals();
  /* a guest is asked to sign in at this point (the cart is kept) */
  const cta = mode === "cart" ? (USER ? `<a class="btn primary block" href="#/checkout">${t("Go to checkout")}</a>` : `<button class="btn primary block" type="button" data-act="signin" data-reason="buy" data-next="/checkout">${t("Go to checkout")}</button>`)
    : mode === "checkout" ? `<button class="btn primary block" type="submit" form="coForm">${t("Continue to payment")}</button>`
    : `<button class="btn primary block" type="submit" form="payForm">${t("Place order")}</button>`;
  return `<h2>${t("Order summary")}</h2>
    <div class="r"><span>${t("Items ({n})", { n: num(tot.count) })}</span><span>${money(tot.sub)}</span></div>
    <div class="r total"><span>${t("Total")}</span><span>${money(tot.total)}</span></div>
    ${cta}`;
}

function cartLine(l) {
  const p = l.p, key = `data-id="${p.id}"`;
  return `<div class="line">
    <a class="line-art" href="#/p/${p.id}" tabindex="-1" aria-hidden="true">${art(p)}</a>
    <div class="line-info">
      <a href="#/p/${p.id}">${esc(p.title)}</a>
      ${stockLeft(p)}
      <div class="row">
        <div class="qty"><button type="button" data-act="cqty" ${key} data-d="-1" aria-label="${t("Decrease quantity of {name}", { name: esc(p.title) })}" ${l.q <= 1 ? "disabled" : ""}>-</button><output aria-label="${t("Quantity")}">${num(l.q)}</output><button type="button" data-act="cqty" ${key} data-d="1" aria-label="${t("Increase quantity of {name}", { name: esc(p.title) })}" ${l.q >= maxQty(p) ? "disabled" : ""}>+</button></div>
        <button class="link" type="button" data-act="cremove" ${key}>${t("Remove")}</button>
        <button class="link" type="button" data-act="csave" ${key}>${t("Move to wish list")}</button>
      </div>
    </div>
    <div class="line-total">${money(p.price * l.q)}${l.q > 1 ? `<div class="muted" style="${SANS};font-weight:400;font-size:.8rem">${t("{amount} each", { amount: money(p.price) })}</div>` : ""}</div>
  </div>`;
}

VIEWS.cart = () => {
  const tot = totals();
  if (!tot.items.length) return { html: `<h1 class="sr" id="cartTitle" tabindex="-1">${t("Your cart")}</h1>${emptyState(t("Your cart is empty"), t("Add something you like and it will wait for you here."), "#/", t("Start shopping"))}` };
  return {
    html: `<div class="sec-head" style="margin-top:0"><h1 id="cartTitle" tabindex="-1">${t("Your cart")} <span class="muted" style="font-size:1rem;font-weight:600">(${t(tot.count === 1 ? "{n} item" : "{n} items", { n: num(tot.count) })})</span></h1><a class="link" href="#/">${t("Continue shopping")}</a></div>
    <div class="cart-layout">
      <section class="panel" aria-label="${t("Items in your cart")}">${tot.items.map(cartLine).join("")}</section>
      <aside class="receipt" id="sumBox" aria-label="${t("Order summary")}">${summaryInner("cart")}</aside>
    </div>`
  };
};

ACT.cqty = el => {
  const id = Number(el.dataset.id), d = Number(el.dataset.d);
  const line = state.cart.find(l => l.id === id);
  if (!line) return;
  cartSet(id, line.q + d);
  rerender();
  const base = `[data-act="cqty"][data-id="${id}"]`;
  focusFirst(`${base}[data-d="${d}"]`, `${base}[data-d="${-d}"]`, "#cartTitle");
};
ACT.cremove = el => {
  cartSet(Number(el.dataset.id), 0);
  rerender(); focusFirst("#cartTitle", "#main");
  toast(t("Removed from your cart"));
};
ACT.csave = el => {
  const id = Number(el.dataset.id);
  cartSet(id, 0);
  if (!state.wish.includes(id)) toggleWish(id);
  rerender(); focusFirst("#cartTitle", "#main");
  toast(t("Moved to your wish list"), { href: "#/wishlist", label: t("View") });
};

/* ---------- Wish list ---------- */
VIEWS.wishlist = () => {
  const items = state.wish.map(id => PM.get(id)).filter(Boolean);
  if (!items.length) return { html: `<h1 class="sr" id="wishTitle" tabindex="-1">${t("Your wish list")}</h1>${emptyState(t("Your wish list is empty"), t("Tap the heart on any product to save it here for later."), "#/", t("Browse products"))}` };
  const inStock = items.filter(p => p.stock > 0).length;
  return {
    html: `<div class="sec-head" style="margin-top:0"><h1 id="wishTitle" tabindex="-1">${t("Your wish list")} <span class="muted" style="font-size:1rem;font-weight:600">(${num(items.length)})</span></h1>
      <div class="row">${inStock ? `<button class="btn brand small" type="button" data-act="wishall">${t("Add all in-stock items to cart")}</button>` : ""}<button class="btn small" type="button" data-act="wishclear">${t("Clear wish list")}</button></div></div>
      <div class="grid">${items.map(card).join("")}</div>`
  };
};
ACT.wishall = () => {
  let n = 0;
  state.wish.map(id => PM.get(id)).filter(p => p && p.stock > 0).forEach(p => { if (cartAdd(p.id, 1)) n++; });
  toast(n ? t(n === 1 ? "Added {n} item to your cart" : "Added {n} items to your cart", { n: num(n) }) : t("Nothing in stock to add"), n ? { href: "#/cart", label: t("View cart") } : null);
};
ACT.wishclear = () => {
  state.wish = []; save("wish"); updateCounts();
  rerender(); focusFirst("#wishTitle", "#main");
  toast(t("Wish list cleared"));
};
