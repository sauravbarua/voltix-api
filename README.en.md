# Voltix API

[Français](README.md) | **English**

The back end of **Voltix**, a French electronics shop: a catalog with variants, specifications, facets and search; a server-side cart; payment with **Stripe Checkout (test mode)**; orders, reviews, an admin API and a dashboard.

The web app lives in its own repository (`voltix-web`). This repository holds the API only. Product content, emails and seed data are in French; code, comments and commits are in English. The French README is [README.md](README.md). The currency is EUR, the business time zone is `Europe/Paris`, and everything is stored in UTC.

- [What the API does](#what-the-api-does)
- [Stack](#stack)
- [Architecture](#architecture)
- [How stock stays correct](#how-stock-stays-correct)
- [Cart](#cart)
- [Checkout and orders](#checkout-and-orders)
- [Stripe webhook and the Stripe CLI flow](#stripe-webhook-and-the-stripe-cli-flow)
- [Catalog, search and facets](#catalog-search-and-facets)
- [Authentication](#authentication)
- [Reviews](#reviews)
- [Background jobs](#background-jobs)
- [API contract summary](#api-contract-summary)
- [Environment variables](#environment-variables)
- [Scripts](#scripts)
- [Local setup](#local-setup)
- [Docker](#docker)
- [Tests, coverage and CI](#tests-coverage-and-ci)
- [Postman](#postman)
- [Security notes](#security-notes)
- [Limits](#limits)
- [Troubleshooting](#troubleshooting)
- [Project layout and conventions](#project-layout-and-conventions)

## What the API does

**Customers**

- Browse a category tree (3 levels at most), brands, and product pages with variants (color, storage, memory and so on), specification tables, availability, ratings and reviews.
- Filter listings by brand, price, availability, rating, sale and category-specific specifications, with a result count per facet. Sort, search with suggestions, compare up to 3 products.
- Use a cart as a guest or signed in (merged at sign-in), manage an address book, pay through Stripe Checkout, follow orders, download the invoice of a paid order, and rate purchased products.
- Sign up with an email and a 6-digit code, or sign in with Google.

**Administrator**

- Manage brands, categories, specification definitions, products, variants, images and stock (with the movement history).
- Ship and deliver orders, moderate reviews, and read the dashboard (`GET /admin/stats`).

Customers have the role `CUSTOMER`. The administrator has the role `ADMIN` and is created by the seed from `ADMIN_EMAIL` and `ADMIN_PASSWORD`.

## Stack

| Area              | Choice                                                                                   |
| ----------------- | ---------------------------------------------------------------------------------------- |
| Runtime           | Node.js 26.15.0, pnpm 12.25.1, TypeScript 6 (strict)                                     |
| Framework         | NestJS (Express adapter), a modular monolith                                             |
| Database          | PostgreSQL 18 with `pg_trgm` and `unaccent`; Drizzle ORM v1 RC through `@nestjs/drizzle` |
| Queues            | Redis (AOF on) and BullMQ                                                                |
| Validation        | Zod 4 with `nestjs-zod`                                                                  |
| Authentication    | Our own JWT design (`@nestjs/jwt`), `bcrypt`, httpOnly cookies; Google sign-in with PKCE |
| Payments          | The official `stripe` package, Checkout sessions in test mode                            |
| Images            | Multer (memory storage) and Cloudinary                                                   |
| Email             | Nodemailer (MailHog locally, Gmail SMTP in production)                                   |
| Logs and security | Pino with redaction, helmet, `@nestjs/throttler`                                         |
| Tests             | Vitest (with SWC), Supertest, Testcontainers                                             |
| Quality           | ESLint, Prettier, `tsc --noEmit`, Husky, lint-staged, commitlint                         |
| Delivery          | Docker, Docker Compose, GitHub Actions, GHCR, an OVH VPS                                 |

Versions are pinned: `.npmrc` has `save-exact=true` and `engine-strict=true`, `.nvmrc` holds the Node version, and `package.json` has `engines` and `packageManager`.

## Architecture

One image runs as two processes: the **API** (HTTP) and the **worker** (queue processing). They share Postgres and Redis.

```mermaid
flowchart LR
  Web[voltix-web] -->|HTTPS, cookies| API[API process<br/>NestJS, /api/v1]
  Stripe[Stripe] -->|signed webhook| API
  API --> PG[(PostgreSQL)]
  API -->|enqueue after commit| Redis[(Redis + BullMQ)]
  API --> Cloud[Cloudinary]
  API -->|create session, refund| Stripe
  Redis --> Worker[Worker process]
  Worker --> PG
  Worker -->|email| SMTP[SMTP]
  Worker -->|delete images| Cloud
  Worker -->|expire sessions| Stripe
```

The modules are in `src/modules/*`: `auth`, `users`, `addresses`, `brands`, `categories`, `admin-catalog`, `products`, `catalog`, `search`, `inventory`, `cart`, `checkout`, `orders`, `invoices`, `webhooks`, `reviews`, `dashboards`, `reconciliation`, `health`. Infrastructure (Redis, queues, mail, assets, payments, housekeeping) is in `src/infrastructure/*`. Controllers stay thin; the rules live in services.

Three rules hold the design together:

1. **The database is the guard.** Stock, order status and review aggregates change only through their owning service, with conditional updates inside transactions. Code never reads a value in order to write it back later.
2. **Enqueue after commit.** A job is added to a queue only once the transaction that justifies it has committed.
3. **Every job and webhook handler is safe to replay.** A retry, a duplicate delivery or a second worker causes no damage.

Migrations are a separate step (`pnpm db:migrate`). The API never migrates at start.

## How stock stays correct

The risky moment in a shop is two customers buying the last unit. The API prevents overselling with the database, not with checks in code.

- `product_variants.stock_available` is the number of sellable units, already net of reservations. It has a `CHECK (stock_available >= 0)`.
- Every change writes a row to `stock_movements` in the **same transaction** (`RECEIPT`, `ADJUSTMENT`, `RESERVE`, `RELEASE`). The invariant: for each variant, `stock_available` equals the sum of the deltas of its movements. The initial stock of the seed is a `RECEIPT`.
- Stock changes only through `InventoryService`.

**Reserving.** `reserve(lines, orderId, tx)` sorts the lines by variant id, then runs one statement per line:

```sql
UPDATE product_variants
SET stock_available = stock_available - :qty
WHERE id = :id AND is_active AND stock_available >= :qty
RETURNING ...
```

If a statement changes no row, the call throws `409 INSUFFICIENT_STOCK` (with the variant id and the remaining quantity) and the whole transaction rolls back: a reservation is all or nothing.

Why it is safe under concurrency:

- **No lost update.** The check (`stock_available >= :qty`) and the decrement are one statement. PostgreSQL locks the row for the statement, so two parallel reservations of the last unit are serialized. The first one matches, the second re-evaluates the condition on the new value, matches nothing and fails. Only one wins, and stock never goes below zero. The `CHECK` is a second net.
- **No deadlock.** Two orders holding the same variants in a different order would each lock one row and wait for the other. Sorting the lines by `variant_id` gives every transaction the same locking order.
- **Release happens once.** `release(orderId, tx)` is called only in the same transaction that moves the order from `PENDING_PAYMENT` to `EXPIRED` or `CANCELLED`. That move is itself a conditional update (`WHERE status = 'PENDING_PAYMENT' RETURNING`), and only one caller can win it. When the expiry job, a Stripe webhook and a customer cancellation fire at the same time, the stock comes back exactly once.

**Availability** shown to customers: `OUT_OF_STOCK` at 0, `LOW_STOCK` from 1 to 5 (the quantity is returned only in this case), `IN_STOCK` otherwise. A product is as available as its best active variant.

**Tests.** The concurrency tests run on a real PostgreSQL (Testcontainers), never with mocks: 20 parallel reservations of the last unit, multi-line reservations in opposite orders, double release, and the invariant checked after each test. `pnpm test:concurrency:repeat` repeats the suite about 50 times. The same races are tested again at HTTP level (parallel `POST /checkout`, webhook against expiry).

## Cart

- The cart is server-side for everyone. A guest gets an httpOnly `cart_token` cookie (32 random bytes, only the SHA-256 hash is stored) at the first add. A signed-in user has one cart.
- **Merge at sign-in.** Login (and the Google callback) merges the guest cart into the user's cart: quantities are added and capped at 10 per line, the guest cart is deleted and the cookie cleared.
- Prices are always read from the database. `price_at_add_cents` is used only for the `priceChanged` flag.
- Adding or changing a quantity above the stock answers `409 INSUFFICIENT_STOCK` with the remaining quantity. Inactive variants and products that are not `ACTIVE` cannot be added, and existing lines for them come back with `issue: 'UNAVAILABLE'`.
- Totals are computed on the server. Shipping is `SHIPPING_FEE_CENTS`, free from `FREE_SHIPPING_THRESHOLD_CENTS`. The VAT included in the total is `round(total * 20 / 120)`, computed once on the total (the single rounding rule).
- The cart does **not reserve** stock. Expired guest carts are deleted by a housekeeping job.

## Checkout and orders

`POST /checkout` requires a customer with a verified email, an `Idempotency-Key` header and a body `{ shippingAddressId }`. The client never sends a price, a total or a shipping fee.

```mermaid
stateDiagram-v2
  [*] --> PENDING_PAYMENT: POST /checkout
  PENDING_PAYMENT --> PAID: webhook completed
  PENDING_PAYMENT --> EXPIRED: expiry job or expired webhook
  PENDING_PAYMENT --> CANCELLED: cancelled by the customer
  EXPIRED --> PAID: paid after expiry, stock reserved again
  EXPIRED --> CANCELLED: paid after expiry, stock gone, refunded
  PAID --> SHIPPED: shipped by the admin
  SHIPPED --> DELIVERED: delivered by the admin
```

1. **One transaction.** Lock the user's cart row, read the lines again with current prices, refuse an empty cart or an unavailable line, compute the totals, call `InventoryService.reserve`, then create the order as `PENDING_PAYMENT` with `expires_at = now() + CHECKOUT_RESERVATION_MINUTES`, the line snapshots and the address snapshot.
2. **One pending order per user.** If the user already has one, it is expired first (conditional update, stock released, Stripe session expired on a best-effort basis). The partial unique index `orders_user_pending_uq` (`UNIQUE (user_id) WHERE status = 'PENDING_PAYMENT'`) is the guard: two parallel checkouts of one user give one winner, and the other gets `409 CHECKOUT_IN_PROGRESS`.
3. **Idempotency.** The same `Idempotency-Key` from the same user returns the existing order and its payment link with a `200`, instead of creating another one.
4. **After commit**, the API creates the Stripe Checkout session (mode `payment`; one line per item, plus the shipping fee as a separate line; `client_reference_id` and the metadata carry the order id; the session expires with the order). The session id is stored on the order.
5. **If Stripe fails** after the commit, the order is expired and the stock released in a new transaction, and the answer is `502 PAYMENT_PROVIDER_ERROR`. A housekeeping sweep also expires `PENDING_PAYMENT` orders that never got a session after 2 minutes, in case the process stops between the two.
6. The cart is **not** emptied by checkout; it is emptied when the payment succeeds. The return from Stripe is never trusted: the web app polls `GET /orders/:id` until the status is `PAID`.

`POST /orders/:id/cancel` works for the owner, on a `PENDING_PAYMENT` order only. Every other case answers `409 ORDER_NOT_CANCELLABLE`.

Each order has a readable number (`VX-2026-000123`, from a sequence). Order lines are price snapshots: later catalog changes never alter an old order. A paid order has a PDF invoice at `GET /orders/:id/invoice` (never cached; an unpaid order answers 404).

Stripe requires a Checkout session to last at least 30 minutes, so `CHECKOUT_RESERVATION_MINUTES` has a minimum of 30 and the API refuses to start below it.

## Stripe webhook and the Stripe CLI flow

`POST /api/v1/webhooks/stripe` is public (no login), excluded from the throttler, and protected by the **signature** of the raw request body.

1. An invalid or missing signature answers `400` and nothing is processed.
2. The event id is inserted into `payment_events` (`ON CONFLICT DO NOTHING`). An event already processed answers `200` at once. Processing is also safe to replay, because every state change is a conditional update.
3. `checkout.session.completed` with `payment_status = paid`: conditional move `PENDING_PAYMENT -> PAID`, record `paid_at` and the payment intent, remove the purchased variants from the buyer's cart, enqueue the confirmation email.
4. `checkout.session.expired`: conditional move `PENDING_PAYMENT -> EXPIRED` and release of the stock.
5. **Paid after expiry** (the order is already `EXPIRED` or `CANCELLED` when the payment arrives): try to reserve all lines again, atomically. If that works, the order becomes `PAID`. If not, the payment is refunded (with an idempotency key), the order becomes `CANCELLED` with `cancel_reason = 'PAID_AFTER_EXPIRY_REFUNDED'`, and a refund notice is enqueued.
6. Unknown event types answer `200` and are ignored. A transient failure (database unavailable) answers `500` so that Stripe retries. The API never answers `200` for an event it did not record.

Only test mode is supported. With `NODE_ENV=production`, the API refuses to start with a live key (`sk_live_...`).

### Try it locally with the Stripe CLI

The Stripe CLI is installed and logged in outside this repository (`stripe login`).

```bash
# 1. In one terminal: forward to the local API the two events it handles
pnpm stripe:listen
# It prints a signing secret that starts with whsec_

# 2. Put that secret in your local .env as STRIPE_WEBHOOK_SECRET, then restart the API
pnpm dev

# 3. Run the worker (emails, order expiry) in another terminal
pnpm worker:dev
```

Then use the web app (or Postman) to place an order, and pay on the Stripe page with a test card from the Stripe documentation (for example `4242 4242 4242 4242`, any future expiry date, any CVC). The order moves to `PAID`, and the confirmation email appears in MailHog at <http://localhost:8025>.

The webhook is not in the Postman collection, because it needs a valid signature.

## Catalog, search and facets

- The public catalog endpoints are cache-friendly (`Cache-Control: public, max-age=30`). Cart, authentication, order and admin routes are never cached. Only `ACTIVE` products of active categories are visible.
- **Filters** (query parameters): `category` (slug, includes descendants), `brand` (comma-separated slugs), `q`, `minPrice` and `maxPrice` (cents), `inStock=true`, `minRating` (1 to 5), `onSale=true`, and specifications as `attr[<key>]=v1,v2` (ENUM, TEXT, BOOLEAN) or `attr[<key>][min]` and `attr[<key>][max]` (NUMBER). A price, availability or variant specification filter keeps a product when **one active variant** matches.
- **Sort**: `relevance` (only with `q`), `price_asc`, `price_desc`, `rating_desc`, `newest`, with stable tie-breaks. `page` and `pageSize` (24 by default, 48 at most).
- **Facets** come in the same response and are **disjunctive**: the counts of a facet ignore the selection of that same facet, so a customer who ticks one brand still sees the other brands and their counts. Specification facets are returned only for a listing of a single leaf category; parent categories and searches return the brand, price, availability and rating facets.
- **Search** combines PostgreSQL full-text search (French configuration, accents removed) with trigram similarity for typos. Exact SKU and EAN matches come first. `GET /search/suggestions?q=` needs 2 characters, is rate limited, and returns up to 5 products, 3 categories and 3 brands.
- **Compare**: `GET /products/compare?slugs=a,b,c` takes 2 or 3 products of the same category and returns aligned rows with an `allEqual` flag.
- `GET /home`, `GET /products/:slug/related` and `GET /sitemap` are computed on the server.
- `products.min_price_cents` and `max_compare_at_cents` are denormalized so that listings sort and filter by price without joining the variants. They are updated in the transaction of every variant change.

Notes on the data model: specification definitions (`attribute_definitions`) belong to a leaf category and have a scope, `PRODUCT` or `VARIANT`. Those with VARIANT scope are the **axes** of a product: all variants of a product fill the same axes, and a combination of values is unique per product. Products belong to leaf categories only. The search indexes (GIN full-text on unaccented text, trigrams on names) use an immutable wrapper around `unaccent`, created by a migration.

## Authentication

This is our own JWT design, without an authentication framework.

- **Access token**: a JWT (HS256, the algorithm is enforced at verification, `iss` and `aud` are set) with `sub` and `role`, lasting `ACCESS_TOKEN_TTL_MINUTES`.
- **Refresh token**: an opaque random value (32 bytes), stored only as a SHA-256 hash in `refresh_tokens`, lasting `REFRESH_TOKEN_TTL_DAYS`, **rotated on every refresh** and grouped in a `family_id`.
- **Cookies**: both tokens are httpOnly, `SameSite=Lax`, `Secure` in production, named `access_token` and `refresh_token`. The refresh cookie is limited to the authentication routes (`Path=/api/v1/auth`). No token is returned in a response body or stored in the browser. `Authorization: Bearer <token>` is also accepted, for Postman and the tests.
- **Guards**: a global `JwtAuthGuard` (routes opt out with `@Public()`), then `RolesGuard` with `@Roles(...)`. After verifying the JWT, the guard **loads the user by id** and uses the role from the database, so a demoted admin loses access immediately.

**Token lifecycle**

```mermaid
sequenceDiagram
  participant W as Web
  participant A as API
  W->>A: POST /auth/login
  A-->>W: Set-Cookie access_token, refresh_token (family F)
  Note over W,A: the access token expires
  W->>A: POST /auth/refresh (refresh cookie)
  A->>A: UPDATE ... SET revoked_at = now() WHERE id = ? AND revoked_at IS NULL
  A-->>W: new cookies (same family F)
  W->>A: POST /auth/refresh (the old token again)
  alt rotated less than 10 s ago
    A-->>W: 401 TOKEN_ROTATED (family kept: two tabs racing)
  else rotated more than 10 s ago
    A-->>W: 401 and the whole family F is revoked (a stolen token was replayed)
  end
```

Rotation is atomic: only one of several simultaneous refreshes wins. Logout revokes the family. A password reset revokes all the families of the user.

**CSRF (Origin guard).** A global guard compares the `Origin` header with `WEB_ORIGIN` on `POST`, `PUT`, `PATCH` and `DELETE` requests that rely on a cookie (session cookies or the guest cart cookie), and on login, refresh and logout. A missing or wrong `Origin` is refused, in every environment. Bearer requests are not concerned. The Stripe webhook is exempt, because it is verified by its signature.

**Passwords**: `bcrypt` with cost `BCRYPT_COST` (at least 12 in production). Passwords are 8 to 72 bytes (longer ones are refused, never silently truncated). Login runs a dummy comparison when the email does not exist, so that the response time does not reveal accounts.

**One-time codes (OTP, Redis).** Purposes: `EMAIL_VERIFICATION` and `PASSWORD_RESET`.

- 6 digits from `crypto.randomInt`, stored as an HMAC (key `OTP_HMAC_SECRET`) of the purpose and the email, valid for 10 minutes, 5 attempts at most.
- 60 seconds between two sends, and a daily cap per email and purpose.
- Verification is an **atomic check and consume** (a single Redis script), so a code works only once even if two requests race.
- The sending endpoints give the same generic answer and follow the same path whether the email exists or not. The email is only **enqueued**; the worker sends it.

**Sign-up and login.** `POST /auth/sign-up` (with `acceptsTerms: true`) creates an unverified account and emails a code. `POST /auth/verify-email` consumes it. Login refuses an unverified email with `403 EMAIL_NOT_VERIFIED`. A sign-up with an already verified address answers exactly as for a new one, and a new sign-up on an unverified address takes it over, so that nobody can squat an address.

**Google sign-in** (authorization code with PKCE and a `state` check):

1. The web app calls `POST /auth/google/start` with `{ acceptsTerms }`. The API answers `{ url }` and sets a short-lived httpOnly state cookie (10 minutes).
2. The web app redirects the browser to that URL. Google redirects to `GOOGLE_REDIRECT_URI`, which must be a page of `WEB_ORIGIN`.
3. That page sends `{ code, state }` to `POST /auth/google/callback`. The API compares the state with the cookie, exchanges the code, verifies the ID token (signature, expiry, audience) and opens the session.

Accounts are matched by the Google identifier. An existing unverified account with the same email is linked, but its password is removed and its sessions are closed, so that nobody keeps access to an account they did not verify. An email already linked to another Google account is refused.

**Admin**: created by the seed from `ADMIN_EMAIL` and `ADMIN_PASSWORD` (verified, idempotent). The seed sends no email.

## Reviews

- Only a customer with a `PAID`, `SHIPPED` or `DELIVERED` order containing a variant of the product can rate it, once per product. They can edit or delete their review. Rating from 1 to 5, title up to 100 characters, text up to 2000, plain text.
- A review is published at once. An admin can hide it or show it again; a hidden review is neither listed nor counted, and its author cannot write a second one.
- The rating columns of the product (average, count and the five tallies) change **in the same transaction** as any review change. The transaction first locks the product row, then recomputes the aggregates from the published reviews, so parallel reviews of one product cannot lose an update and the figures cannot drift.
- The author is shown with their first name and the initial of their last name. The last name, the email and the user id are never in the response.
- `GET /products/:slug/reviews/eligibility` tells a signed-in customer whether they can rate, and if not, why.

## Background jobs

Redis runs with AOF on. The worker (`src/worker.ts`, same image, other command) runs four BullMQ queues, with retries, backoff and graceful shutdown.

| Queue          | Jobs                                                                                                                                                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `email`        | Email verification and reset codes, order confirmation, order shipped, refund notice                                                                                                                                |
| `orders`       | A delayed job `expire:<orderId>` at the order's `expires_at`, which calls the same conditional expiry as the webhook                                                                                                |
| `housekeeping` | Every 5 minutes: expire stale `PENDING_PAYMENT` orders (past `expires_at`, or without a Stripe session after 2 minutes) and delete expired guest carts. Every night at 03:30 Paris time: reconciliation (see below) |
| `assets`       | Remove a deleted image from Cloudinary                                                                                                                                                                              |

**Nightly reconciliation.** Denormalized columns can drift only if a bug or a manual change bypasses the service that maintains them. Every night, the job lists the products whose `min_price_cents` or `max_compare_at_cents` differs from their active variants, or whose rating columns differ from their published reviews, and repairs them in a transaction that holds the product lock. It also checks the stock invariant, but **never changes stock**: a mismatch is logged at error level, because the ledger and the stock column both record real events and only a person can say which one is wrong.

## API contract summary

Everything is under `/api/v1`. The shapes (`ProductCard`, `ListingResponse`, `ProductDetail`, `Cart`, `Order`, `Review` and the others) are frozen, because the web app is designed against them: fields may be added, never renamed or removed without an explicit decision. The full list of routes and shapes is the generated `openapi.json` file.

- **Amounts** are integer cents, VAT included. Times are ISO strings in UTC.
- **Pagination**: `page` and `pageSize` (the default and the maximum depend on the list: products 24 and 48, most others 20 and 100), answered as `{ items, page, pageSize, total }`.
- **Errors** have the body `{ statusCode, code, message, details? }`. Messages are in English, and the web app maps the stable `code` to French. Codes: `INSUFFICIENT_STOCK`, `VARIANT_UNAVAILABLE`, `CART_EMPTY`, `CHECKOUT_IN_PROGRESS`, `IDEMPOTENCY_KEY_REQUIRED`, `ORDER_NOT_CANCELLABLE`, `INVALID_ORDER_TRANSITION`, `PAYMENT_PROVIDER_ERROR`, `REVIEW_NOT_ALLOWED`, `REVIEW_ALREADY_EXISTS`, `EMAIL_NOT_VERIFIED`, `OTP_INVALID`, `OTP_EXPIRED`, `TOKEN_EXPIRED`, `TOKEN_ROTATED`, `VALIDATION_ERROR`, `NOT_FOUND`, `BAD_REQUEST`, `GOOGLE_NOT_ALLOWED`, `TOO_MANY_REQUESTS`, `INTERNAL_ERROR`, `SERVICE_UNAVAILABLE`.
- **Rate limits**: a global limit of 100 requests per minute, and stricter limits on login, sign-up, OTP sends, refresh, the Google routes, checkout (5 per minute), review creation (5 per minute) and search suggestions.

| Area           | Endpoints                                                                                                                                                                                                                                                                                  |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Public catalog | `GET /home`, `/categories/tree`, `/categories/:slug`, `/brands`, `/brands/:slug`, `/products` (listing, filters, facets), `/products/:slug`, `/products/:slug/related`, `/products/compare`, `/search/suggestions`, `/sitemap`, `/products/:slug/reviews`                                  |
| Authentication | `POST /auth/sign-up`, `/auth/verify-email`, `/auth/resend-verification`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/forgot-password`, `/auth/reset-password`, `/auth/google/start`, `/auth/google/callback`                                                                    |
| Customer       | `GET` and `PATCH /me`, `GET` and `POST /me/addresses`, `PATCH` and `DELETE /me/addresses/:id`, `GET /me/reviews`                                                                                                                                                                           |
| Cart           | `GET /cart`, `POST /cart/items`, `PATCH` and `DELETE /cart/items/:id`                                                                                                                                                                                                                      |
| Orders         | `POST /checkout`, `GET /orders`, `GET /orders/:id`, `POST /orders/:id/cancel`, `GET /orders/:id/invoice`                                                                                                                                                                                   |
| Reviews        | `GET /products/:slug/reviews/eligibility`, `POST /products/:slug/reviews`, `PATCH` and `DELETE /reviews/:id`                                                                                                                                                                               |
| Webhook        | `POST /webhooks/stripe`                                                                                                                                                                                                                                                                    |
| Admin          | Brands, categories, specification definitions, products, variants, images, stock (`POST /admin/variants/:id/stock`, `GET /admin/variants/:id/stock-movements`, `GET /admin/inventory?lowStock=true`), orders (list, detail, ship, deliver), reviews (list, hide, show), `GET /admin/stats` |

**Swagger** is served at `/api/docs` only when `SWAGGER_ENABLED=true` (set `false` in production). To write the OpenAPI document that the web app reads:

```bash
pnpm openapi:export    # writes openapi.json at the root of the repository
```

`openapi.json` is generated and committed. Run the export again when a route or a shape changes.

## Environment variables

Copy `.env.example` to `.env`. `.env` is ignored by Git and never committed. A test checks that `.env.example`, the Zod schema (`src/config/env.schema.ts`) and the two tables below list the same variables. The API **fails at start** with a message that lists every missing or invalid variable.

Secrets (the Stripe, Cloudinary, Google and SMTP values, and the passwords) are filled in by you, in `.env` locally, in `.env.production` on the server, and in GitHub Secrets. They are never committed or pasted anywhere.

| Variable                        | Required   | Default | Description                                                                                                                         |
| ------------------------------- | ---------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                      | yes        |         | `development`, `test` or `production`                                                                                               |
| `PORT`                          | yes        |         | HTTP port of the API (`4000` in `.env.example`)                                                                                     |
| `WEB_ORIGIN`                    | yes        |         | Origin of the web app, without a path or a trailing slash. Used for CORS, the Origin guard, and the links in emails and Stripe URLs |
| `SWAGGER_ENABLED`               | yes        |         | `true` or `false`. Serves Swagger at `/api/docs`                                                                                    |
| `DATABASE_URL`                  | yes        |         | PostgreSQL URL. Locally it must use the `POSTGRES_*` values below                                                                   |
| `REDIS_URL`                     | yes        |         | Redis URL, with no path or with a database number                                                                                   |
| `SMTP_HOST`                     | yes        |         | Mail server (`localhost` with MailHog)                                                                                              |
| `SMTP_PORT`                     | yes        |         | `1025` for MailHog, `465` for Gmail                                                                                                 |
| `SMTP_SECURE`                   | yes        |         | `true` for port 465, `false` for MailHog                                                                                            |
| `SMTP_USER`                     | production | blank   | SMTP login. Mandatory in production (no unauthenticated mail). Set together with `SMTP_PASS`                                        |
| `SMTP_PASS`                     | production | blank   | SMTP password (a Gmail app password). Set together with `SMTP_USER`                                                                 |
| `MAIL_FROM`                     | yes        |         | Sender, for example `Voltix <no-reply@voltix.local>`                                                                                |
| `JWT_ACCESS_SECRET`             | yes        |         | Signs access tokens. At least 32 characters                                                                                         |
| `OTP_HMAC_SECRET`               | yes        |         | Key of the one-time code hashes. At least 32 characters                                                                             |
| `GOOGLE_CLIENT_ID`              | yes        |         | Google OAuth client id                                                                                                              |
| `GOOGLE_CLIENT_SECRET`          | yes        |         | Google OAuth client secret                                                                                                          |
| `GOOGLE_REDIRECT_URI`           | yes        |         | A page of `WEB_ORIGIN` that receives the Google code                                                                                |
| `ACCESS_TOKEN_TTL_MINUTES`      | no         | `15`    | 1 to 60                                                                                                                             |
| `REFRESH_TOKEN_TTL_DAYS`        | no         | `7`     | 1 to 90                                                                                                                             |
| `BCRYPT_COST`                   | no         | `12`    | 4 to 15. At least 12 in production (tests use a low cost)                                                                           |
| `CART_TTL_DAYS`                 | no         | `30`    | Lifetime of a guest cart                                                                                                            |
| `SHIPPING_FEE_CENTS`            | no         | `490`   | Shipping fee                                                                                                                        |
| `FREE_SHIPPING_THRESHOLD_CENTS` | no         | `5000`  | Subtotal from which shipping is free                                                                                                |
| `STRIPE_SECRET_KEY`             | yes        |         | A **test** secret key (`sk_test_...`). A live key is refused in production                                                          |
| `STRIPE_WEBHOOK_SECRET`         | yes        |         | The `whsec_...` printed by `pnpm stripe:listen`, or the one of the dashboard endpoint                                               |
| `CHECKOUT_RESERVATION_MINUTES`  | no         | `30`    | How long a pending order holds its stock. 30 to 1380 (Stripe's limits)                                                              |
| `CLOUDINARY_CLOUD_NAME`         | yes        |         | From the Cloudinary dashboard                                                                                                       |
| `CLOUDINARY_API_KEY`            | yes        |         | From the Cloudinary dashboard                                                                                                       |
| `CLOUDINARY_API_SECRET`         | yes        |         | From the Cloudinary dashboard                                                                                                       |
| `ADMIN_EMAIL`                   | yes        |         | Email of the admin created by the seed                                                                                              |
| `ADMIN_PASSWORD`                | yes        |         | Password of the admin created by the seed. At least 12 characters in production                                                     |
| `DEMO_PASSWORD`                 | no         | blank   | When set, the seed also creates 5 demo customers, orders and reviews. Leave blank in production                                     |

**Read by Docker Compose only** (not by the API):

| Variable            | Required | Default | Description                              |
| ------------------- | -------- | ------- | ---------------------------------------- |
| `POSTGRES_USER`     | yes      |         | Database user of the local container     |
| `POSTGRES_PASSWORD` | yes      |         | Database password of the local container |
| `POSTGRES_DB`       | yes      |         | Database name of the local container     |

In production, the API also refuses: a live Stripe key, a blank `SMTP_USER`, an `ADMIN_PASSWORD` shorter than 12 characters, and a `BCRYPT_COST` below 12.

## Scripts

Every script works with `pnpm` on Windows (cmd.exe) and in Git Bash. Scripts with `reset` in their name destroy data.

| Script                    | Purpose                                                                                                                                                                    |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dev`                     | Run the API in watch mode                                                                                                                                                  |
| `build`                   | Clean `dist/` and compile the project                                                                                                                                      |
| `start`                   | Run the compiled API                                                                                                                                                       |
| `start:prod`              | Run the compiled API with `NODE_ENV=production`                                                                                                                            |
| `worker:dev`              | Run the worker in watch mode                                                                                                                                               |
| `worker:start`            | Run the compiled worker                                                                                                                                                    |
| `lint`                    | ESLint                                                                                                                                                                     |
| `lint:fix`                | ESLint with fixes                                                                                                                                                          |
| `format`                  | Prettier                                                                                                                                                                   |
| `typecheck`               | `tsc --noEmit`                                                                                                                                                             |
| `test`                    | Run all tests once (Docker must be running)                                                                                                                                |
| `test:watch`              | Vitest in watch mode                                                                                                                                                       |
| `test:cov`                | Run all tests with the coverage report (written to `coverage/`)                                                                                                            |
| `test:e2e`                | Run the HTTP-level tests only                                                                                                                                              |
| `test:concurrency`        | Run the inventory concurrency suite once                                                                                                                                   |
| `test:concurrency:repeat` | Run that suite about 50 times                                                                                                                                              |
| `test:concurrency:demo`   | Run the inventory concurrency demonstration                                                                                                                                |
| `db:generate`             | Generate a migration from the Drizzle schema                                                                                                                               |
| `db:migrate`              | Apply the migrations to `DATABASE_URL`                                                                                                                                     |
| `db:migrate:dist`         | Builds, then applies the migrations with the compiled runner that the Docker image uses (it needs no `drizzle-kit`)                                                        |
| `db:seed`                 | Compile, then insert the reference data, the admin and, outside production, the products. With `DEMO_PASSWORD`, adds demo customers, orders and reviews. Safe to run again |
| `seed:images`             | Upload generated placeholder images to Cloudinary and attach them to the seeded products                                                                                   |
| `db:studio`               | Open Drizzle Studio (local only, never exposed on a server)                                                                                                                |
| `openapi:export`          | Compile, then write `openapi.json`                                                                                                                                         |
| `audit`                   | `pnpm audit` for advisories of high severity or more. Run it with `pnpm run audit`                                                                                         |
| `docker:up`               | Start Postgres, Redis and MailHog in the background, and wait for their health checks                                                                                      |
| `docker:down`             | Stop them and keep the data                                                                                                                                                |
| `docker:logs`             | Follow their logs                                                                                                                                                          |
| `docker:ps`               | List them                                                                                                                                                                  |
| `docker:reset`            | **Destructive.** Stop them and delete their volumes (the database and the Redis data)                                                                                      |
| `docker:build`            | Build the API image, tagged `voltix-api:local`                                                                                                                             |
| `stripe:listen`           | Forward Stripe test events to the local webhook (needs the Stripe CLI)                                                                                                     |
| `prepare`                 | Install the Git hooks (Husky). Runs by itself after `pnpm install`                                                                                                         |

A test checks that this table and the `scripts` of `package.json` list the same names.

## Local setup

Requirements on Windows with Git Bash: **Node.js 26.15.0** (the version in `.nvmrc`), **pnpm 12.25.1** (`corepack enable` picks it from `packageManager`), and **Docker Desktop** running (for the containers and for the tests). Optional: the Stripe CLI, for payments.

```bash
# 1. Install
pnpm install

# 2. Configure
cp .env.example .env
# Edit .env. Choose POSTGRES_PASSWORD and put the same password in DATABASE_URL.
# Generate each secret with:
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
# Needed for the API to start: JWT_ACCESS_SECRET, OTP_HMAC_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD,
# the Google values, the Stripe test key and its webhook secret, and the three Cloudinary values.

# 3. Start Postgres, Redis and MailHog
pnpm docker:up

# 4. Create the tables, then the data
pnpm db:migrate
pnpm db:seed
pnpm seed:images      # optional: needs the Cloudinary values

# 5. Run the API and, in a second terminal, the worker
pnpm dev
pnpm worker:dev
```

The API answers at <http://localhost:4000/api/v1/health>. With `SWAGGER_ENABLED=true`, Swagger is at <http://localhost:4000/api/docs>. Emails sent locally appear in MailHog at <http://localhost:8025>.

Set `DEMO_PASSWORD` before `pnpm db:seed` to get 5 demo customers, 35 demo orders in every status and 40 reviews. The admin can sign in with `ADMIN_EMAIL` and `ADMIN_PASSWORD`.

The worker is needed for emails (verification codes, confirmations) and for the expiry of unpaid orders. Without it the API still runs, but those jobs wait in Redis.

## Docker

`compose.dev.yml` (project `voltix`) defines the local services. Every port is bound to `127.0.0.1` only.

| Service    | Image                    | Ports                             | Notes                                   |
| ---------- | ------------------------ | --------------------------------- | --------------------------------------- |
| `postgres` | `postgres:18-alpine`     | 5432                              | Data in the `postgres_data` volume      |
| `redis`    | `redis:8-alpine`         | 6379                              | AOF on, data in the `redis_data` volume |
| `mailhog`  | `mailhog/mailhog:v1.0.1` | 1025 (SMTP), 8025 (web interface) | Captures every email, sends none        |

The `Dockerfile` builds the production image in several stages (Node 26.15.0 base, dependencies installed from the lockfile, production dependencies only in the last stage, run as the unprivileged `node` user). The same image runs the API (`node dist/main.js`) and the worker (other command). It also holds the SQL migrations, applied by `node dist/database/migrate.js` (the image has no `drizzle-kit`). `pnpm docker:build` builds it as `voltix-api:local`. On `main`, once CI is green, the `Publish image` workflow pushes it to GitHub Container Registry as `ghcr.io/sauravbarua/voltix-api`, tagged with the first 12 characters of the commit SHA and `latest`. The package is public, so it holds code only and never a secret. The API and the worker are not started by `docker:up`; run them with `pnpm dev` and `pnpm worker:dev`.

## Tests, coverage and CI

```bash
pnpm test               # everything, once
pnpm test:e2e           # HTTP-level tests only
pnpm test:concurrency   # inventory races
pnpm test:cov           # with the coverage report
```

- **Docker must be running.** The integration and end-to-end tests start throwaway PostgreSQL and Redis containers with Testcontainers and apply the real migrations. The first run pulls the images. There is no mocked database.
- Unit tests sit next to the code (`*.spec.ts`). Integration tests (`*.int.spec.ts`) and end-to-end tests (`*.e2e.spec.ts`) are under `test/`, with factories that insert rows directly, and helpers that mint tokens with the real `TokenService`.
- Messages such as `connect ECONNREFUSED 127.0.0.1:1` in the output are expected: some tests point the app at a closed port on purpose, to check how it behaves when a service is down.
- Stripe is replaced by a fake in tests. Webhook tests sign their payloads with Stripe's own test helper.
- Tests also check this README: the environment tables and the scripts table.

**Coverage.** `pnpm test:cov` prints a summary and writes an HTML report to `coverage/` (ignored by Git). No threshold is enforced.

**CI** (`.github/workflows/ci.yml`) runs on every push to `main`, on pull requests, and every Monday:

- `check`: install from the lockfile, lint, typecheck, `pnpm test:cov` (the runner has Docker, so Testcontainers works), and upload the coverage report as an artifact.
- `audit`: `pnpm run audit`, which fails on advisories of high severity or more.

Node comes from `.nvmrc` and pnpm from the `packageManager` field, so CI cannot drift from local versions.

## Postman

`postman/voltix-api.postman_collection.json` is one complete collection with its variables.

1. Import it into Postman.
2. Fill the credential variables (they start empty and are never committed): the customer and admin emails and passwords.
3. Run **Login (customer)** and **Login (admin)** in the `Auth` folder. Their scripts read `access_token` from the `Set-Cookie` header and store it in `customerToken` and `adminToken`. The `Customer` and `Admin` folders use those as Bearer tokens.
4. Other requests store `categorySlug`, `brandSlug`, `productSlug`, `variantId`, `cartItemId`, `addressId`, `orderId` and `reviewId` when they read or create them.

`baseUrl` already contains `/api/v1`. Every request sends `Origin: {{origin}}` (`http://localhost:3000`), which the Origin guard requires for cookie-based requests. Guest-cart requests use Postman's cookie jar for `cart_token`. Upload requests use form-data with `image` (File) and `data` (Text, a JSON string).

## Security notes

- Secrets are only in `.env` (ignored), `.env.production` on the server, and GitHub Secrets. `.env.example` has placeholders only.
- Logs are redacted: cookies, `Authorization`, the Stripe signature, `Set-Cookie`, passwords and one-time codes. The URL of a request has its `code`, `state` and `token` values removed (the Google callback carries a code). Stripe payloads are never logged, only the event id and type. A test checks the logger against real secrets.
- Google sign-in errors are logged without the token or payload text that the library puts in its messages.
- Uploads are limited to 2 MB and to JPEG, PNG, WebP and AVIF, checked by their **first bytes**, not by the declared type.
- `pnpm run audit` checks the dependencies. At the time of writing (December 2026) it reports a few low and moderate advisories, all in development-only dependencies (Testcontainers and the Nest CLI), and none in production dependencies (`pnpm audit --prod`).
- The API trusts exactly one reverse proxy (`trust proxy` is 1), so the rate limits use the visitor address from `X-Forwarded-For`. The API port is never published: a client that reached it directly could forge that header.

## Limits

- **Payments are in Stripe test mode only.** No real money moves, and the API refuses a live key in production.
- **France only** (metropolitan France): French postal codes and phone numbers, one currency (EUR), one language.
- **No refunds or cancellations of paid orders from the admin.** The only refund is automatic: a payment that arrives after the order expired and whose stock is gone.
- Tracking is a free-text carrier and number. There are no carrier integrations.
- Not built: coupons, wishlists, pickup points, returns and warranties, product Q&A, guest checkout, two-factor authentication, newsletters, multiple currencies or languages.
- Orders cannot be edited after payment.

## Troubleshooting

| Symptom                                                              | Cause and fix                                                                                                                                                                                       |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Invalid environment configuration:` at start                        | The message lists each missing or invalid variable. Fix them in `.env`. In production, a live Stripe key, a blank `SMTP_USER`, a short admin password or a low `BCRYPT_COST` are refused on purpose |
| `Unsupported engine` or a pnpm version error on install              | `engine-strict` is on. Use Node 26.15.0 and pnpm 12.25.1 (`corepack enable`)                                                                                                                        |
| `POSTGRES_PASSWORD` is not set, when running `docker:up`             | Copy `.env.example` to `.env` and fill the three `POSTGRES_*` values                                                                                                                                |
| Cannot connect to Postgres                                           | `pnpm docker:ps` should show the services healthy. `DATABASE_URL` must use the same user, password and database as the `POSTGRES_*` values                                                          |
| Port 5432, 6379, 1025 or 8025 already in use                         | Another Postgres, Redis or MailHog is running. Stop it, or change the port mapping in `compose.dev.yml`                                                                                             |
| `relation ... does not exist`                                        | The migrations were not applied: `pnpm db:migrate`                                                                                                                                                  |
| Tests fail at start with a Docker error                              | Docker Desktop is not running. Start it and run the tests again                                                                                                                                     |
| The first test run is very slow                                      | It pulls the Postgres and Redis images. Later runs only start containers                                                                                                                            |
| `403` on every `POST` from Postman or the web app                    | The Origin guard. Send `Origin: http://localhost:3000` (the value of `WEB_ORIGIN`)                                                                                                                  |
| `403 EMAIL_NOT_VERIFIED` at login                                    | Verify the email with the code (MailHog shows it), or seed with `DEMO_PASSWORD` to get verified demo customers                                                                                      |
| No email arrives                                                     | The worker is not running (`pnpm worker:dev`), or MailHog is down. Check <http://localhost:8025>                                                                                                    |
| The Stripe webhook answers `400`                                     | The signing secret is wrong or stale. Restart `pnpm stripe:listen`, copy the new `whsec_...` into `.env` and restart the API                                                                        |
| An order stays `PENDING_PAYMENT` after paying                        | The webhook did not arrive: `pnpm stripe:listen` must be running with the matching secret                                                                                                           |
| Checkout answers `422` or `400` about the reservation time           | `CHECKOUT_RESERVATION_MINUTES` is under 30, Stripe's minimum                                                                                                                                        |
| `ERROR [ReconciliationService] Stock mismatch ...` in the worker log | A variant's `stock_available` differs from its movements. The job never changes stock. Inspect the variant's `stock_movements` and correct it with an adjustment                                    |
| `bcrypt` fails to build on install                                   | pnpm blocks build scripts by default. `bcrypt` must be in the allowlist of the workspace settings                                                                                                   |
| `pnpm audit` in a script does nothing useful                         | `pnpm audit` is a built-in command. Run the script with `pnpm run audit`                                                                                                                            |

## Project layout and conventions

```
src/
  main.ts  worker.ts  openapi-export.ts  app.module.ts  worker.module.ts  configure-app.ts
  config/            env.schema.ts  app.config.ts
  common/            decorators  guards  filters  errors  logging  ...
  database/          schema/  migrations/  seeds/
  infrastructure/    redis  queues  mail  assets  payments  housekeeping
  modules/           auth  users  addresses  brands  categories  admin-catalog  products
                     catalog  search  inventory  cart  checkout  orders  invoices
                     webhooks  reviews  dashboards  reconciliation  health
test/                factories  helpers  integration  e2e  fixtures
postman/             voltix-api.postman_collection.json
.github/workflows/   ci.yml
Dockerfile  compose.dev.yml  .npmrc  .nvmrc  openapi.json
```

- Files are kebab-case with a role suffix (`inventory.service.ts`, `orders.table.ts`, `*-admin.controller.ts`). Code is camelCase, SQL is snake_case, environment variables are `UPPER_SNAKE_CASE`.
- Money is always integer cents. Times are stored in UTC and converted to `Europe/Paris` only at the edges.
- Commits follow Conventional Commits (`type(scope): subject`), checked by commitlint. Lines of the body stay under 100 characters.
- The API contract is frozen. A gap found while building the web app is fixed in a separate, named API patch with its own tests, Postman update and commit.
