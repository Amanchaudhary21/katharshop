/* ==================================================================
   help.js - The help chat (the round button in the corner). It answers common questions by itself, in Nepali or English,
   also when Nepali is typed in English letters. It looks up the shop's own products and this browser's orders.
   What it can't solve goes to the owner on WhatsApp, with the question already written.
   Nothing typed here is sent anywhere until the shopper presses WhatsApp.
   To teach it something new: add a line to HELP (the words people use, and the answer).
   (file 13 of 15; the load order is at the bottom of index.html)
   ================================================================== */
const helpLink = (href, label) => `<a class="btn small" href="${href}">${label}</a>`;
/* words: the beginnings of words people type. The topic with the most matching letters answers. ask: send them to WhatsApp for this. */
const HELP = [
  { words: ["order", "kinn", "kinne", "buy", "how to order", "order kasari", "kasari order", "अर्डर", "अर्डर गर्न", "कसरी अर्डर", "किन्न", "किन्ने", "खरिद"],
    say: () => `${t("Open an item, press Add to cart, then open the cart and check out. Write your name, phone number and address. We then contact you.")}${helpLink("#/s", t("See all items"))}` },
  { words: ["pay", "paisa", "tirn", "esewa", "khalti", "bank", "card", "cash", "cod", "भुक्तानी", "पेमेन्ट", "पैसा", "तिर्न", "तिर्ने", "इसेवा", "खल्ती", "बैंक", "कार्डबाट", "क्यास"],
    say: () => t("You don't pay on this site. After you order, we contact you and agree on the payment together.") },
  { words: ["deliver", "shipping", "ship", "pathau", "kahile aau", "kati din", "डेलिभरी", "डेलिभर", "ढुवानी", "पठाउ", "कति दिन", "कहिले आउ", "arrive", "सामान कहिले", "घरमा ल्याइ"],
    say: () => t("After you order, we contact you and tell you the delivery day and cost for your address.") },
  { words: ["my order", "mero order", "track", "where is", "order gareko", "aayena", "aaena", "pugena", "मेरो अर्डर", "अर्डर गरेको", "अर्डर कहाँ", "अर्डर कता", "आएन", "आइपुगेन", "पुगेन"], ask: true,
    say: () => state.orders.length
      ? `${t("Your newest order is {id}. Ask us on WhatsApp where it is now.", { id: esc(state.orders[0].id) })}${helpLink("#/orders", t("Your orders"))}`
      : t("I don't see an order in this browser. Send us your name and phone number on WhatsApp and we will look for it.") },
  { words: ["cancel", "return", "refund", "exchange", "broken", "damage", "wrong item", "firta", "bigre", "futeko", "phuteko", "क्यान्सल", "रद्द", "फिर्ता", "साट्न", "बिग्रे", "बिग्रि", "फुटे", "टुटे", "गलत सामान"], ask: true,
    say: () => t("We solve this with you directly. Send your order number on WhatsApp, and a photo if the item is broken or wrong.") },
  { words: ["sign in", "signin", "login", "log in", "account", "password", "gmail", "google", "लगइन", "साइन", "खाता", "पासवर्ड", "जिमेल", "गुगल"],
    say: () => t("You can order without signing in. To keep your cart and orders under your name, press Sign in at the top and choose your Google account.") },
  { words: ["not work", "doesn't work", "does not work", "error", "problem", "slow", "stuck", "chalena", "chaldaina", "khulena", "samasya", "चलेन", "चल्दैन", "खुलेन", "खुल्दैन", "समस्या", "प्रब्लम", "एरर"], ask: true,
    say: () => t("First press the round arrow at the top to load the page again, and check your internet. If it still doesn't work, tell us on WhatsApp what you see.") },
  { words: ["discount", "offer", "sale", "deal", "chhut", "chut", "छुट", "अफर", "सस्तो"],
    say: () => `${t("Items with a lower price are here:")}${helpLink("#/deals", t("Today's deals"))}` },
  { words: ["whatsapp", "contact", "phone number", "owner", "human", "call", "samparka", "sahuji", "kura garn", "ह्वाट्सएप", "व्हाट्सएप", "व्हाट्सप", "सम्पर्क", "कन्ट्याक्ट", "फोन नम्बर", "मालिक", "साहुजी", "मान्छेसँग", "कुरा गर्न"], ask: true,
    say: () => t("Press the button and write to us on WhatsApp.") },
  { words: ["thank", "dhanyabad", "dhanyawad", "धन्यवाद"], done: true, say: () => t("You're welcome! Write here any time.") },
  { words: ["hello", "hi ", "hey", "namaste", "namaskar", "नमस्ते", "नमस्कार", "हेलो", "हाई"], done: true, say: () => t("Hello! What can I help you with?") }
];
/* words that say nothing about which item is meant */
const HELP_SKIP = new Set("the and for you have any what how much price cost stock is are there cha chha xa kati parcha ho yo tyo malai chahiyo need want show छ छैन कति पर्छ मूल्य दाम हो यो त्यो मलाई चाहियो चाहिन्छ के को मा अनि प्लस देखाउ देखाउनुहोस् सामान स्टक स्टकमा".split(" "));

const helpWords = q => ` ${q.toLowerCase().replace(/[?!.,।"()]+/g, " ").replace(/\s+/g, " ").trim()} `;
function helpTopic(q) {
  const text = helpWords(q);
  let best = null, most = 0;
  for (const topic of HELP) {
    const score = topic.words.reduce((n, w) => n + (text.includes(" " + w) ? w.length : 0), 0);
    if (score > most) { best = topic; most = score; }
  }
  return best;
}
function helpItems(q) {
  const words = helpWords(q).trim().split(" ").filter(w => w.length > 2 && !HELP_SKIP.has(w));
  const all = words.length ? findProducts(words.join(" "), "") : [];
  return (all.length ? all : [...new Set(words.flatMap(w => findProducts(w, "")))]).slice(0, 3);
}
/* WhatsApp opens with the question already written; the shopper only presses Send */
const helpWhatsApp = q => (SHOP_WHATSAPP ? waButton(waLink(SHOP_WHATSAPP, t("Hello {shop}! I need help: {question}", { shop: BRAND, question: q })), t("Write to us on WhatsApp"), "wa small") : "");

/* The answer to one question, as HTML */
function helpAnswer(q) {
  const topic = helpTopic(q);
  if (topic) return `<p>${topic.say()}</p>${topic.done ? "" : `${topic.ask ? "" : `<p class="muted">${t("Not solved yet?")}</p>`}${helpWhatsApp(q)}`}`;
  const items = helpItems(q);
  if (items.length) return `<p>${t("I found this in the shop:")}</p><ul>${items.map(p => `<li><a href="#/p/${p.id}">${esc(p.title)}</a> · ${money(p.price)} · ${p.stock > 0 ? t("{n} left", { n: num(p.stock) }) : t("Sold out")}</li>`).join("")}</ul><p class="muted">${t("Not solved yet?")}</p>${helpWhatsApp(q)}`;
  return `<p>${t("I can't solve this one. Go to WhatsApp and send us the message; your question is already written there.")}</p>${helpWhatsApp(q)}`;
}

/* ---------- the chat window ---------- */
const HELP_ASK = () => [t("How do I order?"), t("How do I pay?"), t("When does it arrive?"), t("Where is my order?"), t("The item is broken or wrong")];
function mountHelp() {
  document.body.insertAdjacentHTML("beforeend", `<button class="help-btn" id="helpBtn" type="button" data-act="help" aria-expanded="false" aria-controls="help" aria-label="${t("Help chat")}"><svg aria-hidden="true"><use href="#i-chat"/></svg></button>
  <section class="help" id="help" role="dialog" aria-label="${t("Help chat")}" hidden>
    <header><b>${t("Help chat")}</b><button type="button" class="help-x" data-act="help" aria-label="${t("Close")}">×</button></header>
    <div class="help-log" id="helpLog" role="log" aria-live="polite"><div class="help-msg"><p>${t("Hello! What is the problem? Press a question or write your own.")}</p></div>
      <div class="help-ask">${HELP_ASK().map(q => `<button type="button" data-act="helpask">${q}</button>`).join("")}</div></div>
    <form id="helpForm" autocomplete="off"><label class="sr" for="helpText">${t("Your question")}</label><input id="helpText" maxlength="300" placeholder="${t("Write your question")}"><button class="btn brand" type="submit">${t("Send")}</button></form>
  </section>`);
  $("#footHelp").insertAdjacentHTML("afterbegin", `<li><button class="link help-foot" type="button" data-act="help">${t("Help chat")}</button></li>`);
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("#help").hidden) ACT.help(); });
  $("#help").addEventListener("click", e => { if (e.target.closest('a[href^="#/"]')) ACT.help(); }); // the page behind opens
  /* an iPhone's keyboard covers the bottom of the page: keep the window above it */
  const view = window.visualViewport;
  if (view) for (const ev of ["resize", "scroll"]) view.addEventListener(ev, () => {
    if (view.scale > 1.01) return; // zoomed in with two fingers: nothing to do with the keyboard
    $("#help").style.setProperty("--kb", Math.max(0, Math.round(innerHeight - view.height - view.offsetTop)) + "px");
    $("#help").style.setProperty("--room", Math.round(view.height) + "px");
  });
}
ACT.help = () => {
  const box = $("#help"), open = box.hidden;
  box.hidden = !open;
  $("#helpBtn").hidden = open;
  $("#helpBtn").setAttribute("aria-expanded", String(open));
  $("#helpLog").scrollTop = $("#helpLog").scrollHeight;
  if (!open) $("#helpBtn").focus();
  else if (matchMedia("(hover: hover) and (min-width: 721px)").matches) $("#helpText").focus(); // on a phone the keyboard would hide the questions
};
function helpSend(q) {
  const log = $("#helpLog");
  log.insertAdjacentHTML("beforeend", `<div class="help-msg me"><p>${esc(q)}</p></div><div class="help-msg wait" aria-hidden="true"><i></i><i></i><i></i></div>`);
  log.scrollTop = log.scrollHeight;
  const dots = log.lastElementChild;
  setTimeout(() => {
    dots.insertAdjacentHTML("afterend", `<div class="help-msg">${helpAnswer(q)}</div>`);
    dots.remove();
    log.scrollTop = log.scrollHeight;
  }, 500);
}
ACT.helpask = el => helpSend(el.textContent);
FORM.helpForm = () => {
  const box = $("#helpText"), q = box.value.trim();
  if (q) { box.value = ""; helpSend(q); }
};
