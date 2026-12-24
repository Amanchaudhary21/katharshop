# Katharshop

An online store made with plain HTML, CSS and JavaScript (no frameworks).
Search, filters, cart, checkout, orders, a wish list, selling your own items
with a photo, and sign-in with Google. In two languages: नेपाली (default) and English.

## Live site

**https://amanchaudhary21.github.io/katharshop/**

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

**With the server** (needed for "Sign in with Google" and for saving products in MySQL):
double-click `start.bat`. The store opens at <http://localhost:8080> by itself. Close the window to stop it.

You need [Java](https://adoptium.net) 25 or newer and MySQL
(see [Adding and deleting products for everyone](#adding-and-deleting-products-for-everyone-java-server--mysql)).
Maven (the Java build tool) is not needed: `backend/mvnw.cmd` downloads it, and the Java libraries,
the first time (a few minutes, only once).

### Which part is Java, which part is JavaScript

- **The online server is JavaScript on Cloudflare** (`cloud/`, free): it keeps the products the owner adds
  in an online database, so every shopper sees them, photos too. See
  [Put the shop online](#put-the-shop-online-free-cloudflare). It is always on, your laptop can be off.
- **The other server is Java** (`backend/`, with Spring Boot): it runs on your own computer, gives the store's
  files to the browser, checks the owner's password, and saves products in MySQL.
  Use it to work on the shop at home; the online server is for the live site.
- **The store you click on is HTML, CSS and JavaScript** (`public/`), because a web browser can only run
  JavaScript. It is also what GitHub Pages publishes as the live site, where there is no Java server.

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
│       │   ├── checkout.js  checkout form, order confirmation, Orders page
│       │   ├── sell.js      "Sell an item": add your own product with a photo
│       │   └── account.js   the header's Sign in button, the account menu (avatar) and "Your profile" page
│       └── main.js          starts the store: menus, search box, theme button, clicks
├── .github/workflows/
│   └── deploy.yml           publishes public/ to GitHub Pages on every push
├── cloud/                   the ONLINE shop server: a free Cloudflare Worker with a D1 database
│   ├── src/
│   │   ├── worker.js        Cloudflare starts here: sends /api calls to api.js, and shows a small "it works" page
│   │   ├── api.js           the shop API at /api (the same addresses as the Java server): owner sign-in, add and delete, photos
│   │   ├── d1-store.js      the D1 database (plain SQL): the tables and every query
│   │   └── departments.js   the department list, copied from public/js/core/data.js (made by itself, don't edit)
│   ├── scripts/
│   │   ├── setup.mjs        what deploy-cloud.bat runs: Cloudflare login, deploy, owner password, writes SHOP_SERVER
│   │   └── departments.mjs  copies the department ids into src/departments.js (runs before every deploy)
│   ├── test/                the online server's tests (npm test)
│   ├── wrangler.jsonc       Cloudflare's settings: name, database, owner email, which site may call it
│   ├── .dev.vars.example    for trying the server on your computer (npm run dev)
│   └── package.json         wrangler (Cloudflare's tool) and the commands
├── backend/                 the shop server on your own computer, in Java (Spring Boot + MySQL)
│   ├── pom.xml              Maven's build file: Java version and libraries
│   ├── mvnw.cmd             runs Maven (downloads it the first time)
│   └── src/
│       ├── main/java/com/katharshop/
│       │   ├── KatharshopApplication.java starts the server
│       │   ├── ShopApi.java    the shop API at /api: owner sign-in, add and delete products
│       │   ├── ApiFilter.java  before every /api call: the live site may call it, no caching, 503 without MySQL
│       │   ├── MySqlStore.java MySQL (plain SQL): the tables and every query
│       │   ├── ShopStore.java  what a product store can do (MySqlStore; the tests use a pretend one)
│       │   ├── Product.java    one product, as it is kept in MySQL
│       │   ├── Departments.java reads the department list from public/js/core/data.js
│       │   ├── Settings.java   the settings from .env (owner email and password, CORS_ORIGINS)
│       │   ├── StartUp.java    at start: connect to MySQL, open the ngrok link and the browser
│       │   ├── NgrokLink.java  the ngrok link for your phone and the live site
│       │   ├── WebConfig.java  shows the files in public/ at http://localhost:8080
│       │   └── Json.java       JSON text <-> Java
│       ├── main/resources/application.properties   Spring Boot settings (port 8080, MySQL address)
│       └── test/java/com/katharshop/                 the server's tests (see "Tests" below)
├── test/
│   └── store.test.js        the store's JavaScript: prices, cart, search, pages (no browser needed)
├── deploy-cloud.bat         double-click: put the shop online for free (see "Put the shop online")
├── .env.example             copy to .env: MySQL password and owner password (.env is not uploaded)
├── start.bat                double-click to start the server and open the store
├── package.json             only for `npm test` (the store's and the online server's JavaScript tests)
└── README.md
```

The JS files must load in the order listed at the bottom of `public/index.html`.
Each file uses things made by the files above it.

## Tests

**The Java server** (in a terminal, in the `backend` folder):

```bash
mvnw test
```

- `ShopApiTests.java` starts the real server with a pretend database in memory (`FakeStore.java`), so it
  needs no MySQL. It checks the API's rules: owner sign-in, adding and deleting, bad input, the 15-minute
  wait after 10 wrong passwords, and that the store's own pages are shown.
- `MySqlTests.java` checks the server against your real MySQL, using its own `shopnest_test` database
  (made and dropped by the test, never your real `shopnest`). When MySQL is not running, it is skipped.
- `SmallPartsTests.java` checks the small parts: departments, price rounding, settings, the ngrok link.

**The store's JavaScript and the online server** (needs [Node.js](https://nodejs.org) 20.12 or newer; nothing to install.
The SQL tests need Node 22.13 or newer and are skipped on an older one):

```bash
npm test
```

`test/store.test.js` loads the store's own JavaScript in the order index.html gives into a pretend browser
and checks prices in every currency, the cart and totals, search and filters, the pages, sign-in, the
checkout form, free delivery and the payment methods. It also checks that every text is translated into Nepali.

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

On the Sell page you type the price in rupees. It is saved in US dollars with 4 decimals (also in MySQL),
so it comes back exactly as you typed it. Delivery is free on every order and there are no coupons, so the total is just the items.
Orders placed before the shop used rupees only keep the currency they were paid in.

The rupee rate is `CURRENCIES.ne` at the top of `public/js/core/data.js` (how much 1 US dollar is).
Don't change it once the shop has products: every price would change with it.

### Paying: the Nepali way

Checkout has two pages. First: first name, last name, email and a Nepali mobile number
(10 digits starting 96, 97 or 98, like 98XXXXXXXX; +977 in front is fine) and a look at the items.
Then **Continue to payment** opens the payment page, where you pick a way to pay and press **Place order**.
There is no address, postal code or card form.
The eSewa and Khalti QR codes are not connected to the wallets yet (they point to a placeholder address),
so no money moves until a real merchant account is set up.

- **eSewa and Khalti**: a QR code opens. Scan it with the app and press **I have paid**.
- **Cash on delivery**: pay the delivery person in cash. The confirmation page shows the amount.

Every amount is in rupees. The owner and every shopper pay the same way.
The list is the `PAY` table in `public/js/pages/checkout.js`.

### How many are left

Every product card shows how many are left in stock ("12 left in stock"). From 5 down it turns orange:
"Only 3 left in stock". The product page and the cart show the number too. The number is the stock the owner
typed on the Sell page; orders don't lower it (they are saved only in the shopper's browser).

## Signing in

The store opens straight on the products, like any online shop. **Nobody has to sign in to look around**:
search, filter, open a product, keep a wish list and fill the cart all work for a guest (they are kept in
this browser). Signing in with **Google** is needed only to:

- **place an order** (Go to checkout / Buy now asks a guest to sign in; the cart is kept),
- see **Your orders** and **Your profile**,
- **write a review**, and, for the owner, to use **Sell an item**.

A guest sees a **Sign in** button in the top bar (next to the shop's name on a phone). It opens a small pop-up with
Google's button. When a guest signs in, the guest cart, wish list and recently viewed items are added to the
account's (the same item adds up, never more than 10 or what is in stock), then the store opens again where the
shopper was, or at the checkout if that is why they signed in. Signing out leaves the store open as a guest.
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
   and, for the live site, `https://amanchaudhary21.github.io`.
4. Copy the Client ID (it ends with `.apps.googleusercontent.com`).
5. Open `public/js/core/auth.js`, find `const GOOGLE_CLIENT_ID = "";` and paste it between the quotes.
6. Save and reload. Press **Sign in** in the top bar: the Google button shows in the pop-up.

Accounts are saved per address, so accounts made on the double-clicked `index.html`
and on `http://localhost:8080` are separate.

## Selling and deleting your items

Click the **+** button in the header to sell an item: choose a photo, add a name and price, and save.
Your items have a red **Delete item** button on their card and a **Delete this item** button on
their product page. Only you see these buttons.

**Where is it saved?** The note at the top of the Sell page always says:

- **Saved only in this browser** (amber): there is no shop server yet. Only this browser has your items,
  **other shoppers do not see them**, not even the photo. Put the shop online (next section) to fix it.
- **Connect to save online** (amber): the server is set up; type the owner password under **Shop server**.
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
   - asks for the **owner password** (nothing shows while you type; it is kept as a Cloudflare secret, never in a file)
   - writes the server's address into `public/js/core/data.js`, like
     `const SHOP_SERVER = "https://katharshop-api.your-name.workers.dev";`
3. Publish it: in the main folder run `git add -A`, `git commit -m "Put the shop online"`, `git push`.
   The live site updates in a minute or two.
4. Open the live shop, sign in as the owner, open **Sell an item**, type the owner password under **Shop server** and
   press **Connect**. The note at the top turns green: **Saved online**.

From then on every product the owner adds is saved in the online database with its photo, and every shopper's store
shows it within 30 seconds (straight away on their next visit). Deleting works the same way, for everyone.
You can run `deploy-cloud.bat` again any time, to change the owner password or after the server's code changed.
Your products stay.

**By hand** (the same, without the .bat), in the `cloud` folder:

```bash
npm install
npx wrangler login
npm run deploy                          # prints the server's address; the first run makes the D1 database
npx wrangler secret put OWNER_PASSWORD  # asks for the owner password
```

then put the address in `data.js` as above. `https://your-server-address/api/health` in a browser shows
`"ok":true` when the server works.

**How it works.** `worker.js` receives every request; `api.js` answers the same addresses as the Java server
(`/api/owner/login`, `/api/products/state`, `/api/products/added`, `POST /api/products`, `DELETE /api/products/{id}`)
plus `/api/health` and `/api/products/{id}/photo`; `d1-store.js` keeps the data in three small tables (`products`,
`owner_sessions`, `login_misses`; made by themselves). The product list carries each photo as a link and not as
a long text, so the list stays small and fast. A photo is kept by the visitor's browser for a year.
The owner's sign-in lasts 30 days (only a hash of it is stored), and after 10 wrong passwords from one address
that address waits 15 minutes. Only the owner's email (`OWNER_EMAILS` in `wrangler.jsonc`) can add and delete,
and only the live site (`CORS_ORIGINS`) may call the server from a browser.

**The free plan** (Cloudflare's numbers in November 2026; they can change): the Worker may answer 100,000 requests a day;
D1 may read 5 million rows and write 100,000 rows a day and keep 5 GB. Every open store page asks for changes twice a minute,
only while it is on screen. If a day's limit were ever used up, the live site still opens and shows the products it saw last,
and everything works again after midnight UTC. Nothing is lost.

**Looking at the data, and backups.** In the `cloud` folder:

```bash
npx wrangler d1 execute katharshop --remote --command "SELECT id, title, price, created FROM products"
npx wrangler d1 time-travel info katharshop      # D1 keeps 7 days of history: you can restore the database to any minute
```

**Trying it on your own computer** (no Cloudflare account needed): in `cloud`, copy `.dev.vars.example` to `.dev.vars`,
then `npm run dev` starts the server at <http://localhost:8787> with a throw-away local database.

## Adding and deleting products for everyone (Java server + MySQL)

> The live site needs the **online server** above (free, always on). This Java server runs on your own computer:
> it is for working on the shop at home, or if you prefer MySQL. The store works with either one.

The store in the browser talks to the Java server in `backend/` on your computer (**Spring Boot**).
Products are kept in **MySQL** (with plain SQL in `MySqlStore.java`).

The owner (admin) is amanecdy@gmail.com; anyone who signs in with another Google account is a shopper.
The owner adds and deletes products; shoppers only shop. Everyone, the owner too, can buy: the cart,
checkout and Orders work the same for both.

- When the owner **adds** a product on the Sell page, it is saved in the MySQL `products` table
  (with its photo and the date and time it was added, column `created`).
- When the owner **deletes** a product, its row is removed from the database.

The shop starts empty: there are no sample products. Every product is one the owner added.
Every shopper's store shows a change within 30 seconds (straight away on their next visit).
A deleted product is gone for good.

1. Copy `.env.example` to `.env` (it is not uploaded to GitHub) and fill in your MySQL password
   and an owner password:

   ```properties
   DB_USER=root
   DB_PASSWORD=your-mysql-password
   OWNER_PASSWORD=choose-a-long-password
   ```

2. Start MySQL, then `start.bat`. The `shopnest` database and its two tables
   (`products` and `owner_sessions`) are made on the first start. Everything runs at <http://localhost:8080>.
   The window says `Connected to MySQL` (or what went wrong).
3. Sign in to the store as the owner, open **Sell an item**, and enter the owner password under
   **Shop server** to connect. Now **Save item to the shop** adds a product for every shopper,
   and **Delete item** removes one for every shopper.

The database kept the shop's first name, `shopnest` (DB_NAME in `.env`), so nothing had to move when the shop
became Katharshop. To look at the data: `SELECT id, title, price, created FROM shopnest.products;` in MySQL Workbench or the
MySQL command line. `created` is in UTC (Japan time minus 9 hours).

## The same products on your phone and every other device (ngrok link)

Your laptop is the server: the products live in its MySQL database. A free **ngrok** link gives the
laptop a fixed `https://….ngrok-free.app` address on the internet, and the live site (GitHub Pages)
gets its products from there. So the laptop, your phone and every shopper see the same products.

1. Make a free account at <https://ngrok.com>. In the ngrok dashboard copy **Your Authtoken**, and under
   **Domains** your free domain (like `something.ngrok-free.app`).
2. Install the ngrok program once. In a terminal: `winget install ngrok.ngrok`
3. Put both in `.env` (never in GitHub):

   ```properties
   NGROK_AUTHTOKEN=your-authtoken
   NGROK_DOMAIN=something.ngrok-free.app
   ```

4. Run `start.bat`. The Java server starts ngrok for you, and the window says
   `Other devices reach this shop server at https://something.ngrok-free.app`.
5. Put that address in `public/js/core/data.js` at `const SHOP_SERVER = "";` and push to GitHub.
6. On the phone, open the live site as usual. To add or delete products there, open **Sell an item** and
   connect with the owner password once (set `OWNER_PASSWORD` in `.env`, so it stays the same).

While the laptop is off, the live site shows the products it saw last, and adding or deleting waits until
the laptop runs `start.bat` again. The store only checks for changes while it is on screen, because the
free ngrok plan has a monthly limit. After 10 wrong owner passwords, sign-in from that address waits 15 minutes.

Tables made by older versions (`product`, `product_color`, ... from the first Java backend, and `shop_meta`)
are no longer used. You can drop them if you like.
