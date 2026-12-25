# Katharshop

An online store made with plain HTML, CSS and JavaScript (no frameworks).
Search, filters, cart, orders, a wish list and sign-in with Google. The owner adds products with a photo,
the stock goes down by itself with every order, and payment is agreed with the customer by contact (WhatsApp or phone). In two languages: नेपाली (default) and English.

## Live site

**https://amanchaudhary21.github.io/katharshop/**

The same shop on Vercel: **https://katharshop.vercel.app/** (Vercel also publishes every push to `main`).

Every push to the `main` branch publishes the `public/` folder again
(see `.github/workflows/deploy.yml`). It takes about a minute.

## Install it as an app

Katharshop is a Progressive Web App (PWA): `public/manifest.webmanifest` gives it a name and icons,
and `public/sw.js` saves its files so it also opens with no internet.

- **Windows (Edge or Chrome):** open the live site, then click the install icon in the address bar
  (or menu **Apps > Install Katharshop**). It gets its own window, Start menu entry and taskbar icon.
- **Android:** Chrome menu **Add to Home screen / Install app**.
- **iPhone:** Safari **Share > Add to Home Screen**.

## Publish it in the Microsoft Store

The Store version is made from the live site with Microsoft's free tool **PWABuilder**,
so every push to `main` also updates the Store app (no new upload needed for normal changes).

1. **Partner Center account:** sign up at <https://partner.microsoft.com/dashboard/registration>
   (individual developer account).
2. **Reserve the name:** Partner Center > Apps and games > **New product > MSIX or PWA app** >
   reserve a name, e.g. *Katharshop*.
3. Open the new app > **Product management > Product identity**. Copy **Package/Identity/Name**,
   **Package/Identity/Publisher** and **Package/Properties/PublisherDisplayName**.
4. Go to <https://www.pwabuilder.com>, enter `https://amanchaudhary21.github.io/katharshop/`,
   click **Package For Stores > Windows > Generate Package**, and paste the three values from step 3.
5. Unzip the download. Back in Partner Center, **Start your submission**:
   - **Packages:** upload the `.msixbundle` (and the `.classic.appxbundle` if one was made)
   - **Properties:** category *Shopping*; privacy policy URL
     `https://amanchaudhary21.github.io/katharshop/privacy.html`
   - **Age ratings:** answer the questionnaire
   - **Store listings:** description and at least one screenshot
6. **Submit to the Store.** Certification usually takes a few days.

## How to run it

**Easiest:** double-click `public/index.html`. It opens in your browser. No internet needed
(with internet you also get the nicer Google fonts).

**With `start.bat`** (needed for "Sign in with Google"): double-click it. The store opens at
<http://localhost:8080> by itself. Close the window to stop it. It needs [Node.js](https://nodejs.org) (the LTS version).

Everything is HTML, CSS and JavaScript: the store the browser shows (`public/`), and the small online server that keeps
the products and orders (`cloud/`, see [Put the shop online](#put-the-shop-online-free-cloudflare)).

## Project structure

```
katharshop/
├── public/                  everything the browser loads
│   ├── index.html           the page: header, menu, footer; loads the CSS and JS
│   ├── css/
│   │   └── style.css        colors (light and dark), buttons, cards, cart, sign-in pop-up
│   └── js/
│       ├── core/            shared pieces, loaded first
│       │   ├── i18n.js      languages: the language menu and t("English text")
│       │   ├── data.js      money, departments, home page banners, where products come from
│       │   ├── auth.js      Google sign-in (the pop-up), accounts, and the guest cart that joins an account
│       │   ├── art.js       shows the product photos
│       │   └── core.js      helpers, saved cart and wish list, price maths, page switcher
│       ├── i18n/            the Nepali translations (ne.js); English is the text written in the code
│       ├── pages/           one file per page
│       │   ├── home.js      home page, product lists, search results, filters
│       │   ├── product.js   single product page and reviews
│       │   ├── cart.js      cart, order summary, wish list
│       │   ├── checkout.js  checkout form, order confirmation with the WhatsApp button, Orders page
│       │   ├── sell.js      the owner's pages: "Sell an item" (add, change, delete) and "Customer orders"
│       │   └── account.js   the header's Sign in button, the account menu (avatar) and "Your profile" page
│       └── main.js          starts the store: menus, search box, theme button, clicks
├── design/                  the logo as drawings (SVG); public/img/app/ has the pictures made from them
├── .github/workflows/
│   └── deploy.yml           publishes public/ to GitHub Pages on every push
├── cloud/                   the ONLINE shop server: a free Cloudflare Worker with a D1 database
│   ├── src/
│   │   ├── worker.js        Cloudflare starts here: sends /api calls to api.js, and shows a small "it works" page
│   │   ├── api.js           the shop API at /api: owner sign-in, products, photos, orders
│   │   ├── live.js          tells every open store at once when something changed
│   │   ├── push.js          sends the owner a notification for every order
│   │   ├── media.js         where the photos and videos are kept (with media-files.js)
│   │   ├── d1-store.js      the D1 database (plain SQL): the tables and every query
│   │   └── departments.js   the department list, copied from public/js/core/data.js (made by itself, don't edit)
│   ├── scripts/
│   │   ├── setup.mjs        what deploy-cloud.bat runs: Cloudflare login, deploy, writes SHOP_SERVER, publishes the shop
│   │   └── departments.mjs  copies the department ids into src/departments.js (runs before every deploy)
│   ├── test/                the online server's tests (npm test)
│   ├── wrangler.jsonc       Cloudflare's settings: name, database, owner email, Google sign-in, which site may call it
│   └── package.json         wrangler (Cloudflare's tool) and the commands
├── test/
│   └── store.test.js        the store's JavaScript: prices, cart, search, pages (no browser needed)
├── deploy-cloud.bat         double-click: put the shop online for free (see "Put the shop online")
├── start.bat                double-click to open the store on your computer (runs start.mjs)
├── start.mjs                hands the files in public/ to your browser at http://localhost:8080
├── vercel.json              tells Vercel to publish public/ as it is (nothing to build)
├── package.json             `npm test` (the store's and the online server's tests) and `npm start` (the same as start.bat)
└── README.md
```

The JS files must load in the order listed at the bottom of `public/index.html`.
Each file uses things made by the files above it.

## Tests

The store and the online server (needs [Node.js](https://nodejs.org) 20.12 or newer; nothing to install.
The SQL tests need Node 22.13 or newer and are skipped on an older one):

```bash
npm test
```

`test/store.test.js` loads the store's own JavaScript in the order index.html gives into a pretend browser
and checks prices in every currency, the cart and totals, search and filters, the pages, sign-in, the
checkout form, sending an order, and the owner's pages. It also checks that every text is translated into Nepali.

`cloud/test/` checks the online server: `api.test.js` runs every rule of the API twice, on a store kept in
memory and on the real SQL (over SQLite, which D1 is too); `contract.test.js` reads the store's own files
and checks that the server answers what they ask for, so one can't change without the other; `setup.test.js`
checks the small parts of `deploy-cloud.bat`.

## Easy things to try

Edit, save with Ctrl+S, then press F5 in the browser.

- `public/index.html`: find `<span>katharshop</span>` and type your own shop name.
- `public/js/core/data.js`: change the words of a department in `CATS`. It changes everywhere.
- `public/css/style.css`: the colors are the variables at the very top (`--brand`, `--accent` ...).
  The first block is the light theme; the dark theme blocks come right after it.

If something looks broken after an edit, undo with Ctrl+Z and save again.
A small typing mistake in a JS file can stop the whole page.

## Languages

Pick नेपाली or English with the globe menu in the header.
The choice is remembered in this browser. Nepali is the default (also for anyone who had chosen
हिन्दी or 日本語 before; those two were removed).

The text is written in English in the code, wrapped like `t("Add to cart")`. The file
`public/js/i18n/ne.js` maps the English text to Nepali, so to change a translation, edit it there.
When you add new text, add it to that file too; anything missing shows in English, and `npm test` lists it.
To add a language again: copy `ne.js`, add a row to `LANGS` in `public/js/core/i18n.js`, and list the new
file in `index.html` and in `sw.js`.
Text in `index.html` marked with `data-t` is translated the same way.
Products you add with "Sell an item" keep the words you typed.

### Prices: always Nepali rupees

Every price is in Nepali rupees, in every language. Only the digits follow the language:
रू १,९९९ in नेपाली and रू 1,999 in English.

On the Sell page you type the price in rupees. It is saved in US dollars with 4 decimals,
so it comes back exactly as you typed it. Delivery is free on every order and there are no coupons, so the total is just the items.
Orders placed before the shop used rupees only keep the currency they were paid in.

The rupee rate is `CURRENCIES.ne` at the top of `public/js/core/data.js` (how much 1 US dollar is).
Don't change it once the shop has products: every price would change with it.

### Ordering: no payment on the site

Checkout is one page: name, phone number (a mobile from Nepal or Japan), address, a note and the items.
Nobody has to sign in, and nobody pays here. **Place order** sends the order to the shop server, which

1. checks the price and the stock (what the browser says is not trusted),
2. takes the items out of the stock, so two people can't buy the last one,
3. saves the order for the owner, who then contacts the customer about payment and delivery.

The confirmation page has a **Send the order on WhatsApp** button: WhatsApp opens with the whole order written.
For that, put your number in `SHOP_WHATSAPP` in `public/js/core/data.js`: country code first, no `+` and no `0`
in front, like `9779812345678` (Nepal) or `818012345678` (Japan). Everybody can see this number. Empty = no WhatsApp buttons.

Without a shop server the order only goes to the owner as that WhatsApp message (and the stock does not change).
With neither a server nor a number, checkout says the shop can't take orders right now.

**The owner** sees every order under **Customer orders** (in the menu of the round button): WhatsApp the customer,
**Mark as finished**, or **Cancel order**, which puts the items back into the stock.

### How many are left

Every product card shows how many are left in stock ("12 left in stock"). From 5 down it turns orange:
"Only 3 left in stock". The product page and the cart show the number too. With the shop server it goes down by itself
with every order, and every open store shows it at once.

## Signing in

The store opens straight on the products, like any online shop. **Nobody has to sign in to look around**:
search, filter, open a product, keep a wish list and fill the cart all work for a guest (they are kept in
this browser), and so does **placing an order**. Signing in with **Google** is needed only to:

- see **Your profile** and **write a review**,
- and, for the owner, to use **Sell an item** and **Customer orders**.

A guest sees a **Sign in** button in the top bar (next to the shop's name on a phone). It opens a small pop-up with
Google's button. When a guest signs in, the guest cart, wish list, orders and recently viewed items are added to the
account's (the same item adds up, never more than 10 or what is in stock), then the store opens again where the
shopper was. Signing out leaves the store open as a guest.
If the store is open in two tabs, signing in or out in one makes the other follow.

Google sign-in needs a one-time setup (below)
and only works at http://localhost:8080 or the live site, not on a double-clicked `index.html`.

Each account has its own cart, wish list and orders. Click the round letter button in the
top-right corner of the store to sign out.

### Turning on "Sign in with Google" (one-time, free)

1. Start the store with `start.bat` (Google sign-in does not work from a double-clicked `index.html`).
2. Go to <https://console.cloud.google.com>, make a project, then open **APIs & Services → Credentials**.
3. Click **Create credentials → OAuth client ID**, type **Web application**.
   Under **Authorized JavaScript origins** add `http://localhost`, `http://localhost:8080`
   and, for the live sites, `https://amanchaudhary21.github.io` and `https://katharshop.vercel.app`.
4. Copy the Client ID (it ends with `.apps.googleusercontent.com`).
5. Open `public/js/core/auth.js`, find `const GOOGLE_CLIENT_ID = "";` and paste it between the quotes.
6. Save and reload. Press **Sign in** in the top bar: the Google button shows in the pop-up.

Accounts are saved per address, so accounts made on the double-clicked `index.html`
and on `http://localhost:8080` are separate.

## Adding, changing and deleting your items

Click the **+** button in the header to sell an item: choose up to 10 photos and 2 videos (50 MB each), add a name and price, and save.
Every item has an **Edit item** and a red **Delete item** button. Only you see these buttons.
For a discount, type the percent: the form shows the new price, and shoppers see the old one crossed out.

**Where is it saved?** The note at the top of the Sell page always says:

- **Saved only in this browser** (amber): there is no shop server yet. Only this browser has your items,
  **other shoppers do not see them**, not even the photo. Put the shop online (next section) to fix it.
- **Sign in again to save online** (amber): press the button and choose your Google account.
- **Saved online** (green): every item you add, with its photo, goes to the online database
  (its address is in the note) and every shopper sees it. The last line of the note says if the server answers.

## Put the shop online (free, Cloudflare)

Without a shop server, what the owner adds is kept **only in the owner's own browser**: nobody else sees it,
and the photo is not shared. For everybody to see the same products, they must be kept on a server on the
internet. The `cloud/` folder is that server: a small **Cloudflare Worker** with a **D1** database (it is SQLite).
It is always on (your laptop can be off), needs **no credit card**, and the free plan is far more than a small shop uses.

1. Install [Node.js](https://nodejs.org) 22.12 or newer (the LTS version), if you have not.
2. Double-click **`deploy-cloud.bat`**. It does everything in order and says what it is doing:
   - installs wrangler (Cloudflare's tool), the first time
   - opens your browser to log in to Cloudflare (a free account: <https://dash.cloudflare.com/sign-up>): click **Allow**
   - puts the server online and makes the database by itself (if it asks for a `workers.dev` name, type a short name)
   - checks that the server answers, and writes its address into `public/js/core/data.js`, like
     `const SHOP_SERVER = "https://katharshop-api.your-name.workers.dev";`
   - publishes the shop (commits those two lines and pushes to `main`). The live site updates in a minute or two.
3. Open the live shop and sign in with the owner's Google account (sign out first if you were signed in).
   The note on the **Sell an item** page is green: **Saved online**.

From then on every product the owner adds is saved in the online database with its photo, and every shopper's store
shows it at once, without reloading. Deleting works the same way, for everyone.
You can run `deploy-cloud.bat` again any time, for example after the server's code changed.
Your products stay.

**By hand** (the same, without the .bat), in the `cloud` folder:

```bash
npm install
npx wrangler login
npm run deploy        # prints the server's address; the first run makes the D1 database
```

then put the address in `data.js` as above. `https://your-server-address/api/health` in a browser shows
`"ok":true` when the server works.

**How it works.** `worker.js` receives every request; `api.js` answers the addresses the store calls
(the list is at the top of that file); `d1-store.js` keeps the data in small tables (`products`, `orders`,
`owner_sessions`, `order_counts`, `counters`, `push_devices`, `settings`; made by themselves). The product list carries each photo as a link and not as
a long text, so the list stays small and fast. A photo is kept by the visitor's browser for a year.
The photos and videos are kept in a Durable Object (5 GB free), and deleted when no product uses them any more.

**Who may do what.** There is no password: the owner signs in with Google, the server checks Google's signature on
that sign-in and that the email is the owner's (`OWNER_EMAILS` in `wrangler.jsonc`), and gives a key for 30 days
(only a hash of it is stored). Only with that key can anybody change products or see the orders. Shoppers can only place
orders, at most 20 an hour from one internet address. Only the live sites and `start.bat` on your computer (`CORS_ORIGINS`)
may call the server from a browser.

**The free plan** (Cloudflare's numbers in November 2026; they can change): the Worker may answer 100,000 requests a day;
D1 may read 5 million rows and write 100,000 rows a day and keep 5 GB. Every store page on screen keeps one open line (a WebSocket to a
Durable Object, also 100,000 requests a day); the server sends changes down that line, so waiting pages cost nothing. If a day's limit were ever used up, the live site still opens and shows the products it saw last,
and everything works again after midnight UTC. Nothing is lost.

**Looking at the data, and backups.** In the `cloud` folder:

```bash
npx wrangler d1 execute katharshop --remote --command "SELECT id, title, price, created FROM products"
npx wrangler d1 time-travel info katharshop      # D1 keeps 7 days of history: you can restore the database to any minute
```

**Trying it on your own computer** (no Cloudflare account needed): in `cloud`, run `npm install` once,
then `npm run dev` starts the server at <http://localhost:8787> with a throw-away local database.
