# RIGHT FURNITURE — Backend Build Checklist (Hostinger VPS)

Version 1.0 · written 28 Nov 2026 · for: the implementing agent and the owner

> **What this is.** A step-by-step, nothing-skipped plan to build the secure, scalable backend for
> (1) the customer storefront `RIGHT_FURNITURE.html` and (2) the staff dashboard `RIGHT_FURNITURE_dashboard.html`,
> hosted on one Hostinger VPS.
> **What this is not.** Not a microservice platform. One API, one PostgreSQL database, one reverse proxy.
> Every piece below exists because the shop needs it.

---

## 0. RULES FOR THE AGENT (read first, obey always)

1. Work **one phase at a time, in order**. Do not start phase N+1 until every box in phase N is ticked.
2. A box is ticked **only when its "Done when" check passes** and you have pasted the command output or screenshot as evidence in `PROGRESS.md`.
3. If something is unclear, missing, or two instructions conflict: **STOP and write the question in `QUESTIONS.md`**, then continue with another unblocked task. Never guess about money, security, or data deletion.
4. **Never** do any of these: commit secrets or `.env` files; run `DROP`, `TRUNCATE`, `rm -rf`, or `docker compose down -v` on the production server without a verified fresh backup AND the owner's explicit approval; disable a security feature "to make it work"; trust a price, total, or status sent by a browser.
5. Before using any library, **read its current official documentation** (versions change; do not rely on memory). Pin exact versions in `package.json` and commit the lockfile.
6. One small commit per task, message format `P6.3: add product image upload`. Keep `main` always deployable.
7. Write tests for every rule marked **[TEST]**.
8. Keep a `DECISIONS.md` for any choice you make that is not already decided in section 2.
9. All code in TypeScript, strict mode. No `any` without a comment explaining why.
10. All money is **integer piastres** in the database (1 LE = 100 piastres). Never use floating point for money.
11. All timestamps are stored in UTC (`timestamptz`). Business-day calculations use the `Africa/Cairo` time zone from the tz database. Never hard-code a UTC offset (Egypt uses daylight saving time).

Evidence format in `PROGRESS.md`:
```
## P3.4 — Orders table migration
- Command: npm run db:migrate
- Output: (paste)
- Verified by: psql \d orders (paste)
```

---

## 1. WHAT ALREADY EXISTS (facts extracted from the two HTML files)

### 1.1 Storefront (`RIGHT_FURNITURE.html`) — single file, ~8 MB
- Products are a JavaScript array `ITEMS` with: `id` (slug, e.g. `right-sofa`), `n` name, `c` kind label ("Sofa", "Armchair"), `g` group/category (Seating, Bedroom, Dining, Storage), `m` materials, `f` finish, `d` description, `v[]` variants `{l: label, p: price, z: dimensions, sx: 3D width scale}`, plus 3D pose `ay`, `hs`.
- Product photos are base64 WebP in the object `POSTER`. 3D models are base64 GLB blobs in `<script id="m-<id>">` tags (5 models today).
- Cart is browser-only (`localStorage` key `rf-cart`), with `{i: itemIndex, vi: variantIndex, q: qty}`.
- Checkout is a **demo** (`toast('Checkout is a demo here')`). Wishlist and newsletter are fake (client only).
- Currency format: `LE 34,900`. Delivery promise: "14–21 days", "2-year warranty".
- Search and the "all products" page are client-side.

### 1.2 Dashboard (`RIGHT_FURNITURE_dashboard.html`) — single file, ~50 KB, demo data
It already isolates all data access in one object, `API`, which the file says to replace with `fetch()` while keeping the shapes. Existing methods and shapes:

| Dashboard `API` method | Meaning |
|---|---|
| `login(email, pw)` → `{name, email}` | staff sign-in (currently fake, stored in `localStorage["rf-admin"]`) |
| `orders()` / `order(id)` | order list / one order |
| `setOrderStatus(id, st)` | status change; also sets `paid=true` when delivered and payment is COD |
| `products()`, `saveProduct(p)`, `patchProducts(ids, {visible})`, `deleteProducts(ids)` | product CRUD, bulk show/hide, bulk delete |
| `customers()` | customer list (stats are computed in the browser from orders) |

Order object: `{id:"RF-1001", cid, at(ms), items:[{pid,name,opt,price,qty}], sub, ship, total, st, pay:"Card"|"Cash on delivery", paid, addr, note, history:[{s,t}]}`
Order statuses: `new → confirmed → shipped → delivered`, and `cancelled` (button "Cancel order"; confirmation text says the customer will see it as cancelled).
Product object: `{id, name, cat, stock, visible, mat, desc, opts:[{l,p}], img(dataURL)}`; categories: Seating, Bedroom, Dining, Storage, Other. "Low stock" = stock ≤ 5.
Customer object: `{id:"C100", name, email, phone, city, area, joined}`; list sorts: top spenders, most orders, recent activity, name.
Screens: Login · Overview · Orders (search, status chips) · Order detail (timeline, next-status button, cancel) · Products (search, filters All/Visible/Hidden/Low stock, bulk bar) · Product form (name, category, stock, description, materials, options+prices, visibility switch, photo upload) · Customers · Customer detail · Analytics (7/30/90 days: revenue, orders per day/week, top products, sales by category, status split, payment split, average order).
Demo shipping rule in the dashboard data: shipping `LE 450`, free when subtotal ≥ `LE 30,000`.

### 1.3 Gaps between the two files and a real backend (the agent must close these — see Phase 12)
- Storefront has **no checkout, no accounts, no real products API**. Dashboard has **no 3D model, finish, dimensions or gallery fields** that the storefront needs.
- Dashboard keeps **one stock number per product**; beds/sofas/wardrobes have **several sizes** → stock must be per size (variant).
- Dashboard loads **all orders into the browser** and calculates analytics there → must become server-side (pagination + aggregate endpoints).
- Dashboard login is fake; photo upload is base64 in the browser → must be real sessions and multipart upload.
- The storefront removed the "LE 30,000 more for free delivery" nudge. Whether free delivery still exists is an **owner decision (D6)**.

---

## 2. DECISIONS (locked unless the owner changes them)

| # | Decision | Choice | Why |
|---|---|---|---|
| D1 | Server | Hostinger **KVM 2** (2 vCPU, 8 GB RAM, 100 GB NVMe) minimum, OS **Ubuntu 24.04 LTS** (use Hostinger's "Ubuntu 24.04 with Docker" template, or plain 24.04 + official Docker apt repo) | Enough for years of a furniture shop; upgrade in place later |
| D2 | Runtime | **Node.js current Active LTS** (as of Nov 2026 = **Node 26**; Node 24 is the fallback if a dependency fails). Pin with `.nvmrc` and Docker base image tag | Supported until 2029 |
| D3 | Language / framework | **TypeScript + Fastify** (REST/JSON), **Zod** for validation and OpenAPI generation | Fast, typed, small, good security plugins |
| D4 | Database | **PostgreSQL 18** in Docker (use a stable major; do not adopt a brand-new major until its first minor patches) | Transactions, constraints, JSON, full-text/trigram search; scales far beyond this shop |
| D5 | DB access | **Drizzle ORM + drizzle-kit migrations** (SQL migrations committed to git). Raw SQL is allowed for stock/aggregates | Explicit, typed, reviewable migrations |
| D6 | Shipping rule | **OWNER MUST CONFIRM.** Default: flat `LE 450` shipping, free when subtotal ≥ `LE 30,000`, both stored in `settings` (changeable from dashboard), computed only by the server | Matches dashboard demo data |
| D7 | Process model | **Single API container** (it also runs background jobs through **pg-boss**, a Postgres-based queue). No Redis in v1 | One less moving part |
| D8 | Reverse proxy | **Caddy** (automatic HTTPS) in Docker Compose | Simplest correct TLS |
| D9 | Auth (staff) | Server-side sessions in Postgres, **HttpOnly + Secure + SameSite=Strict cookie**, **argon2id** passwords, **TOTP 2FA mandatory for owner and manager roles** | Safest simple option |
| D10 | Roles | `owner`, `manager`, `staff` (matrix in Phase 5) | Minimum useful RBAC |
| D11 | Customers | **Guest checkout only in v1** (no customer accounts). Customers are created/matched from orders by normalized phone, else email | Matches storefront today |
| D12 | Payments | **Cash on delivery (COD)** + **Card via Paymob** (Egypt, Unified Checkout / Intention API, hosted page). **Never store card numbers.** | Matches dashboard "Card / Cash on delivery" |
| D13 | Stock | Stock **per variant (size)**; reserved at order creation; unpaid card orders release stock after **30 minutes** | Prevents overselling |
| D14 | Email | Transactional email provider via SMTP/API (owner picks: Brevo, Resend, Postmark, or Amazon SES). SPF + DKIM + DMARC mandatory | Deliverability |
| D15 | Origins | `https://<domain>` = storefront + `/api/v1/store/*`; `https://admin.<domain>` = dashboard + `/api/v1/admin/*`. Both proxied to the same API container. **Same-origin → no CORS.** | Safer cookies, no CORS bugs |
| D16 | Files | Uploads on a Docker volume on the VPS, served by Caddy with long cache headers; every upload is re-encoded by `sharp`. 3D models (`.glb`) served as static files | No extra service |
| D17 | CI/CD | **GitHub** private repo, **GitHub Actions** (lint, typecheck, test, build image → GHCR), deploy by SSH running `deploy.sh` | Simple, auditable |
| D18 | Backups | Hostinger weekly backups + manual snapshots **plus our own nightly encrypted `pg_dump` and uploads sync to off-site storage** (Backblaze B2 or Cloudflare R2 via `rclone`) | Provider backups alone are not enough |
| D19 | Staging | A second Compose project on the same VPS (`staging.<domain>`, Paymob **test** keys, HTTP basic auth) | Test payments safely |
| D20 | CDN/WAF | Cloudflare free proxy in front: **recommended, enabled after go-live is stable** (Phase 17) | Hides origin IP, absorbs junk traffic |

### 2.1 Owner tasks (the agent cannot do these; the owner must provide the results before the listed phase)
- [ ] **O1 (before P1)** Buy/confirm the Hostinger VPS (KVM 2 or bigger). Choose the **data-center location closest to Egypt that is offered** at checkout. Provide the agent SSH access via **public key** (never share the root password in chat).
- [ ] **O2 (before P1)** Domain name registered; owner can edit DNS. Decide the exact hostnames: `rightfurniture.<tld>` (storefront), `admin.…`, `staging.…`, `staging-admin.…`.
- [ ] **O3 (before P8)** Paymob merchant account (Egypt) activated; provide **test** and later **live**: API secret key, public key, HMAC secret, card **integration ID**, and (optional) wallet integration ID. Put them in the server `.env` yourself.
- [ ] **O4 (before P10)** Email provider account; domain verified.
- [ ] **O5 (before P10)** Off-site backup bucket (Backblaze B2 / Cloudflare R2) + access keys; a **separate encryption key** for backups stored offline by the owner (password manager + printed copy).
- [ ] **O6 (before go-live)** Business/legal items to confirm **with a lawyer/accountant** (the agent must not decide these): (a) Egyptian **Personal Data Protection Law No. 151 of 2020** and its Executive Regulations (issued Nov 2025, compliance deadline was 1 Nov 2026) — whether a Personal Data Protection Centre license/permit is required for this shop, and whether hosting the database **outside Egypt counts as a cross-border transfer** needing a license/permit; (b) privacy policy, terms of sale, returns/warranty policy texts (Arabic + English); (c) consumer-protection duties for online sellers; (d) tax/e-invoice or e-receipt obligations. *(Verify all — this document does not give legal advice.)*
- [ ] **O7 (before P1)** Owner answers D6 (shipping rule) and confirms the delivery promise text ("14–21 days"), warranty text, business contact details.
- [ ] **O8 (before go-live)** A real phone number and email for order alerts; list of staff accounts with roles.

---

## 3. ARCHITECTURE (one picture)

```
Internet
   │ 443/80
┌──▼───────────────────────── Hostinger VPS (Ubuntu 24.04) ─────────────────────────┐
│ hPanel firewall + UFW (only 22, 80, 443)                                           │
│  ┌────────┐  rightfurniture.tld        → static storefront + /api/v1/store/*      │
│  │ Caddy  │  admin.rightfurniture.tld  → static dashboard  + /api/v1/admin/*      │
│  │ (TLS)  │  /media/*  → uploads volume (images, glb)                              │
│  └───┬────┘                                                                        │
│      │ internal Docker network only                                                │
│  ┌───▼────┐        ┌───────────┐       ┌──────────────┐                           │
│  │  API   │───────►│ PostgreSQL│       │ nightly      │──► encrypted dump ─► B2/R2│
│  │Fastify │ pg-boss│    18     │◄──────│ backup job   │                           │
│  └───┬────┘ jobs   └───────────┘       └──────────────┘                           │
└──────┼─────────────────────────────────────────────────────────────────────────────┘
       ├──► Paymob (create payment, receive signed webhook)
       └──► Email provider
```
Rules: PostgreSQL has **no published port**. Only Caddy publishes 80/443. The API is reachable only through Caddy.

---

## PHASE 1 — Provision and harden the Hostinger VPS

Goal: a patched, locked-down server with Docker and a deploy user, nothing else.

- [ ] **P1.1 Create the VPS** in hPanel with the Ubuntu 24.04 (+Docker) template; add the agent's **SSH public key** during setup; set a long random root password stored only in the owner's password manager.
  - Done when: `ssh root@<ip>` works with the key.
- [ ] **P1.2 Take a "fresh install" snapshot** in hPanel (manual snapshot). Done when: snapshot visible in hPanel.
- [ ] **P1.3 System update**: `apt update && apt full-upgrade -y`, reboot. Done when: `uname -r` shows new kernel and `apt list --upgradable` is empty.
- [ ] **P1.4 Create users**: `deploy` (member of `docker`, no sudo) for deployments and `admin` (sudo) for maintenance. Copy the SSH key to both. Done when: both can log in with a key.
- [ ] **P1.5 SSH hardening** in `/etc/ssh/sshd_config.d/99-hardening.conf`: `PermitRootLogin no`, `PasswordAuthentication no`, `PubkeyAuthentication yes`, `KbdInteractiveAuthentication no`, `MaxAuthTries 3`, `AllowUsers admin deploy`, `X11Forwarding no`. **Test a second SSH session before closing the first.** Done when: `ssh -o PreferredAuthentications=password` is refused and root login is refused.
- [ ] **P1.6 Firewall (two layers)**:
  - hPanel firewall: allow TCP 22 (restrict to the owner's static IP if there is one), 80, 443; deny everything else inbound.
  - UFW on the server: `ufw default deny incoming`, `ufw default allow outgoing`, `ufw allow 22/tcp`, `80/tcp`, `443/tcp`, `ufw enable`.
  - **Docker bypasses UFW for published ports**, so: never publish any container port except Caddy's 80/443 (checked in P13).
  - Done when: from an outside machine, `nmap -Pn <ip>` shows only 22/80/443.
- [ ] **P1.7 Brute-force protection**: install and enable `fail2ban` (sshd jail, ban 1 h after 5 failures) — or CrowdSec if the owner prefers. Done when: `fail2ban-client status sshd` works.
- [ ] **P1.8 Automatic security updates**: `unattended-upgrades` enabled for security patches; reboot window 04:00 Cairo time only if required. Done when: `systemctl status unattended-upgrades` is active.
- [ ] **P1.9 Time and locale**: `timedatectl set-timezone UTC` (server stays UTC), `systemd-timesyncd` active. Done when: `timedatectl` shows "synchronized: yes".
- [ ] **P1.10 Swap** 2 GB (`/swapfile`), `vm.swappiness=10`. Done when: `free -h` shows swap.
- [ ] **P1.11 Docker**: verify `docker --version` and `docker compose version` (v2). Configure `/etc/docker/daemon.json` with `{"log-driver":"json-file","log-opts":{"max-size":"10m","max-file":"5"},"live-restore":true}`; restart Docker. Done when: `docker info` shows the log options.
- [ ] **P1.12 Directory layout** owned by `deploy`: `/srv/rf/prod`, `/srv/rf/staging`, `/srv/rf/backups`, `/srv/rf/uploads-prod`, `/srv/rf/uploads-staging`. Permissions `750`.
- [ ] **P1.13 Hostinger backups**: confirm weekly backups are on; enable **daily backups** if the plan allows it; take a snapshot **before every risky change** (OS upgrade, migration with data changes). Done when: screenshot in `PROGRESS.md`.
- [ ] **P1.14 Basic auditing**: install `auditd` or at least enable `journald` persistent storage; install `logwatch` or equivalent weekly summary to the owner's email (optional).
- [ ] **P1.15 DNS records** (owner edits, agent specifies): `A` for apex and `www` (redirect www→apex in Caddy), `A` for `admin`, `staging`, `staging-admin`; optional `AAAA` only if IPv6 is configured; `CAA 0 issue "letsencrypt.org"`. Done when: `dig +short <host>` returns the VPS IP for each.

---

## PHASE 2 — Repository and project scaffold

- [ ] **P2.1 Create a private GitHub repo `rightfurniture`** (monorepo) with this layout:
```
/apps/api            Fastify API (TypeScript)
/apps/storefront     RIGHT_FURNITURE.html (+ extracted assets later)
/apps/dashboard      RIGHT_FURNITURE_dashboard.html
/infra               docker-compose.yml, Caddyfile, scripts/ (deploy.sh, backup.sh, restore.sh)
/docs                OPENAPI.json (generated), RUNBOOK.md, DECISIONS.md, PROGRESS.md, QUESTIONS.md
/.github/workflows   ci.yml, deploy.yml
```
- [ ] **P2.2 Repo security**: branch protection on `main` (PR + passing CI required), enable Dependabot alerts + security updates + secret scanning + push protection, enable 2FA on all GitHub accounts with access.
- [ ] **P2.3 `.gitignore`** includes `.env*` (except `.env.example`), `node_modules`, `dist`, `uploads`, `*.sql`, `*.dump`, `*.pem`, `*.key`. Done when: `git check-ignore .env` prints `.env`.
- [ ] **P2.4 API scaffold**: `npm init`, TypeScript strict, ESLint + Prettier, `tsx` for dev, `vitest` for tests. Dependencies (read current docs before use): `fastify`, `@fastify/helmet`, `@fastify/rate-limit`, `@fastify/cookie`, `@fastify/multipart`, `@fastify/swagger`, `fastify-type-provider-zod`, `zod`, `drizzle-orm`, `drizzle-kit`, `pg`, `pg-boss`, `argon2`, `otplib`, `sharp`, `pino`, `libphonenumber-js`, `nodemailer` (or the provider SDK), `file-type`.
- [ ] **P2.5 Env validation**: `src/env.ts` parses `process.env` with Zod and **exits the process on any missing/invalid variable**. Provide `.env.example` listing every variable from Appendix C with comments and **no real secrets**.
- [ ] **P2.6 Health endpoints**: `GET /healthz` (process alive, no DB) and `GET /readyz` (DB reachable). Done when: both return 200 locally.
- [ ] **P2.7 CI** (`ci.yml`): on every PR run `npm ci --ignore-scripts` (then rebuild only trusted native deps such as argon2/sharp explicitly), `lint`, `typecheck`, `test` (with a Postgres service container), `npm audit --audit-level=high`. Done when: CI is green on a sample PR.
- [ ] **P2.8 Dockerfile** (multi-stage): build stage compiles TS; runtime stage = slim Node 26 image, `NODE_ENV=production`, runs as **non-root user**, only `dist` + production dependencies, `HEALTHCHECK` hitting `/healthz`. Done when: `docker build` works and `docker run` serves `/healthz`.

---

## PHASE 3 — Database (PostgreSQL) design and migrations

Use Drizzle migrations; every table below must exist with the listed constraints. Full column list in **Appendix A**.

- [ ] **P3.1 Extensions**: `pgcrypto`, `citext`, `pg_trgm`, `unaccent`. Done when: `\dx` lists them.
- [ ] **P3.2 Database roles** (least privilege):
  - `rf_migrate` (owner of schema, used only by the migration step),
  - `rf_app` (SELECT/INSERT/UPDATE/DELETE on tables, **no DDL, not superuser**),
  - `rf_backup` (read-only, for `pg_dump`).
  - `password_encryption = scram-sha-256`; `pg_hba.conf` only allows the Docker internal network.
  - Done when: connecting as `rf_app` and running `CREATE TABLE x()` fails.
- [ ] **P3.3 Core tables** per Appendix A: `users`, `sessions`, `categories`, `products`, `product_variants`, `assets`, `product_images`, `customers`, `orders`, `order_items`, `order_events`, `payments`, `refunds`, `webhook_events`, `stock_movements`, `settings`, `audit_log`, `newsletter_subscribers`, `governorates`.
- [ ] **P3.4 Constraints [TEST]**: `CHECK (stock >= 0)`, `CHECK (price_minor > 0)`, `CHECK (qty > 0)`, `CHECK (total_minor = subtotal_minor + shipping_minor - discount_minor)`, status columns as Postgres enums, foreign keys with `ON DELETE RESTRICT` (never cascade-delete business history), unique `order_no`, unique `idempotency_key`, unique `provider_txn_id`.
- [ ] **P3.5 Sequences**: `order_no_seq START 1001` → order numbers `RF-1001`; `customer_no_seq START 1001` → `C1001`. **Never compute "max+1".**
- [ ] **P3.6 Indexes**: `orders(status, placed_at DESC)`, `orders(customer_id, placed_at DESC)`, `orders(placed_at)`, `order_items(order_id)`, `order_items(product_id)`, `product_variants(product_id)`, `products(is_visible, deleted_at)`, `stock_movements(variant_id, created_at)`, `sessions(user_id)`, `sessions(expires_at)`; trigram GIN indexes on `products.name`, `customers.name`, `customers.email`, `customers.phone_e164`, `orders.order_no`.
- [ ] **P3.7 Seed data** (migration or seed script, idempotent): the 27 governorates (Appendix B), the 5 categories (Seating, Bedroom, Dining, Storage, Other), default `settings`, the 7 existing products with their variants and prices from the dashboard demo (RIGHT SOFA, FLICK, RIGHT BED, COUCHY, ETY, DROBE 3, TRI) and their storefront fields. **No demo orders or fake customers in production.**
- [ ] **P3.8 Postgres tuning** for 8 GB RAM (Compose `command` or config file): `shared_buffers=2GB`, `effective_cache_size=5GB`, `work_mem=16MB`, `maintenance_work_mem=256MB`, `max_connections=100`, `log_min_duration_statement=500`, `log_connections=off`, `timezone='UTC'`. App pool size 10.
- [ ] **P3.9 Migration workflow**: `npm run db:generate` (create), `npm run db:migrate` (apply). Rule: **never edit an applied migration; add a new one.** Production deploy runs a backup first (P14), then migrations, then the new API.
- [ ] **P3.10 [TEST] Migration test in CI**: apply all migrations to an empty DB, run seed, assert row counts.

---

## PHASE 4 — API foundations (applies to every endpoint)

- [ ] **P4.1 URL structure**: `/api/v1/store/...` (public), `/api/v1/admin/...` (staff), `/api/v1/webhooks/...`. JSON only. UTF-8 everywhere (Arabic must work in names/addresses — **[TEST]** with Arabic text).
- [ ] **P4.2 Validation**: every route declares Zod schemas for params, query, body **and response**. Unknown body fields are rejected (`strict()`). Max JSON body 1 MB. Strings trimmed and length-limited.
- [ ] **P4.3 Standard error format**: `{ "error": { "code": "STOCK_INSUFFICIENT", "message": "…", "details": {…} } }` with correct HTTP status (400 validation, 401, 403, 404, 409 conflict, 422 business-rule, 429 rate limit, 500). **Never leak stack traces or SQL in production responses.** Error codes list in Appendix E.
- [ ] **P4.4 Security headers** via helmet: HSTS (1 year, includeSubDomains), `X-Content-Type-Options`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY` (admin) , `Permissions-Policy` minimal. **CSP** set in Caddy per site (see P13.4).
- [ ] **P4.5 Rate limiting** (per IP, with `trustProxy` configured correctly so the real client IP is used): default 120 req/min; `POST /admin/auth/login` 5 per 15 min per IP **and** per email; `POST /store/orders` 10/hour per IP; newsletter 5/hour per IP; webhook route exempt but signature-verified. **[TEST]** that the 6th login attempt returns 429.
- [ ] **P4.6 Logging**: pino JSON logs with request id; **redact** `authorization`, `cookie`, `password`, `token`, `totp`, `hmac`, card-like fields. Log customer phone/email **only** where necessary and never at info level in bulk. No payload logging of payment webhooks beyond ids.
- [ ] **P4.7 Graceful shutdown**: handle SIGTERM (stop accepting, finish in-flight requests, close DB pool, stop pg-boss) within 20 s.
- [ ] **P4.8 Timeouts**: server request timeout 30 s; DB statement timeout 10 s (`SET statement_timeout`); outbound HTTP (Paymob, email) timeout 10 s with retry/backoff only where safe.
- [ ] **P4.9 OpenAPI**: generate `docs/OPENAPI.json` from the Zod schemas in CI; fail CI if it is stale. Done when: the file lists every endpoint in Appendix B.
- [ ] **P4.10 Money & date serializers (single place)**: `toLE(minor)` = `minor / 100` (number); `toISO(date)`. All API responses use **LE numbers** and **ISO-8601 UTC strings**; the frontends convert (see Phase 12). **[TEST]** round-trip.
- [ ] **P4.11 Pagination convention**: `?limit=` (default 25, max 100) and `?cursor=` (opaque) or `?page=`; response `{items, nextCursor, total}`. Sorting only by whitelisted fields.
- [ ] **P4.12 Request id** returned in `X-Request-Id` header; included in error JSON.

---

## PHASE 5 — Staff authentication and permissions

- [ ] **P5.1 Password rules**: min 12 chars, check against a small common-passwords list, hashed with **argon2id** (library defaults or stronger; read current OWASP guidance). Never log or return hashes.
- [ ] **P5.2 Sessions**: on login generate a 256-bit random token; store only its **SHA-256 hash** in `sessions`; cookie `rf_admin=<token>`; flags `HttpOnly; Secure; SameSite=Strict; Path=/`; host-only (no `Domain`). Idle timeout 8 h, absolute 7 days; rotate token on login and after 2FA. Logout deletes the session row. Password change/reset **revokes all other sessions**.
- [ ] **P5.3 Login endpoint**: `POST /api/v1/admin/auth/login {email, password, totp?}`. Same error message for unknown email and wrong password; constant-time-ish behavior; failed-attempt counter and temporary lock (5 failures → 15 min). Done when **[TEST]** passes for: wrong password, locked account, inactive user, good login.
- [ ] **P5.4 TOTP 2FA**: setup endpoint returns an `otpauth://` URI (render QR in dashboard); secret stored **encrypted** (AES-256-GCM using `APP_ENCRYPTION_KEY`); verification accepts ±1 time step; **10 one-time recovery codes** stored hashed. **2FA is mandatory for `owner` and `manager`** (block all other admin routes until enrolled).
- [ ] **P5.5 CSRF defense** (cookie auth): SameSite=Strict **plus** require header `X-RF-CSRF: 1` on every non-GET admin request **plus** verify `Origin` equals the admin origin. **[TEST]** request without header/with foreign Origin → 403.
- [ ] **P5.6 Endpoints**: `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` → `{id,name,email,role}`, `POST /auth/totp/setup`, `POST /auth/totp/verify`, `POST /auth/password` (change). Owner-only: `GET/POST/PATCH /admin/users` (create, change role, deactivate, force password reset).
- [ ] **P5.7 RBAC matrix [TEST every cell]**:

| Capability | staff | manager | owner |
|---|:-:|:-:|:-:|
| View orders, change status forward (confirm/ship/deliver), add internal note | ✅ | ✅ | ✅ |
| Cancel order | ❌ | ✅ | ✅ |
| Refund card payment | ❌ | ❌ | ✅ |
| View/edit products, images, stock adjust, visibility | ❌ | ✅ | ✅ |
| Bulk delete products | ❌ | ✅ | ✅ |
| View customers | ✅ (name, phone, address only) | ✅ | ✅ |
| Overview + analytics | ❌ | ✅ | ✅ |
| Settings (shipping, thresholds) | ❌ | ❌ | ✅ |
| Users, audit log | ❌ | ❌ | ✅ |

- [ ] **P5.8 Authorization at the data layer**: every admin route has an explicit `requireRole([...])` guard; a missing guard fails a CI test that enumerates all routes and checks they declare one. Done when: that test exists and passes.
- [ ] **P5.9 First owner account**: created by a one-time CLI command `npm run user:create-owner` (prompts for email/password, never via URL). Done when: login + 2FA enrolment works end-to-end.
- [ ] **P5.10 Audit log**: every admin write (create/update/delete, status change, login success/failure, role change, settings change) inserts into `audit_log` with user id, action, entity, before/after (no secrets), IP, user-agent. Done when: changing a product price creates a row.


---

## PHASE 6 — Catalog (products, variants, images, 3D models)

- [ ] **P6.1 Product identity**: `products.id` is an **immutable text slug** (e.g. `right-sofa`) generated server-side from the name on create (lowercase, hyphens, ASCII; add `-2`, `-3` on collision). The browser never invents IDs (the dashboard currently makes `p-<timestamp>` → remove). Done when: creating "Test Sofa" returns `id: "test-sofa"`.
- [ ] **P6.2 Variants = "options"** in the dashboard UI. Each has: `label`, `price_minor`, `stock`, optional `sku`, `dimensions` (storefront `z`), `model_scale_x` (storefront `sx`, default 1), `sort_order`, `is_active`. At least one active variant per visible product. **[TEST]** saving a product with zero options → 422.
- [ ] **P6.3 Soft delete only**: "Delete" sets `deleted_at` on the product and its variants; order history keeps working because `order_items` stores **name/option/price snapshots**. Hidden ≠ deleted (`is_visible=false` hides from the store only). Hard delete only through a manual owner-approved script.
- [ ] **P6.4 Admin product endpoints** (Appendix B): list with `filter=all|visible|hidden|low` (low = any active variant with stock ≤ `settings.low_stock_threshold`, default 5) and `q` (trigram search on name/category); get one; create; update (full replace of fields + options in one transaction); bulk visibility `PATCH /admin/products/bulk {ids, visible}`; bulk delete `DELETE /admin/products {ids}` (soft). Response shape matches the dashboard (`{id,name,cat,stock,visible,mat,desc,opts:[{l,p,stock?}],img}`) where `stock` = sum of active variant stocks.
- [ ] **P6.5 Optimistic locking**: product has `version`; `PUT` must send the version it loaded; mismatch → 409 `VERSION_CONFLICT` (two staff editing the same product). **[TEST]**.
- [ ] **P6.6 Stock adjustments**: `POST /admin/variants/:id/stock-adjust {delta, reason, note}` writes a `stock_movements` row and updates stock in one transaction; stock can never go below 0. Editing stock in the product form calls the same logic (it creates movements, not silent overwrites).
- [ ] **P6.7 Image upload** `POST /admin/products/:id/images` (multipart): max 8 MB, allowed types detected from **file content** (`file-type`: jpeg/png/webp/avif) not from the filename or header; re-encode with `sharp` (auto-rotate, **strip EXIF/GPS**, max 2400 px) and create WebP sizes 400/800/1600; store under random filenames (UUID) in `/uploads/images/…`; record in `assets`. Limit: 12 images per product. Reject SVG and anything else. **[TEST]** a `.php` renamed `.jpg` is rejected.
- [ ] **P6.8 3D model upload** (`.glb`) `POST /admin/products/:id/model`: max 30 MB; validate the glTF binary magic bytes (`glTF`) and JSON chunk parse; **no draco/external URIs**; stored as static file; fields `pose_ay`, `pose_hs` editable. Only `manager`/`owner`.
- [ ] **P6.9 Serving files**: Caddy serves `/media/*` from the uploads volume read-only with `Cache-Control: public, max-age=31536000, immutable` (filenames are content-unique), `X-Content-Type-Options: nosniff`, and **never executes anything**. The API container mounts uploads read-write; Caddy read-only.
- [ ] **P6.10 Public catalog endpoints**: `GET /store/products` returns only `is_visible AND deleted_at IS NULL` products with: `id, name (n), kind (c), category (g), materials (m), finish (f), description (d), variants[{label (l), price (p, LE), dimensions (z), scaleX (sx), inStock}], images[{url,w,h}], model{url, ay, hs}|null`. **Never expose** cost, internal notes, exact stock counts (only `inStock` and optionally "low stock" boolean). Support `ETag`/`If-None-Match` and `Cache-Control: public, max-age=60, stale-while-revalidate=300`.
- [ ] **P6.11 [TEST]** hidden/deleted products never appear in public endpoints, public search, or cart quotes.

---

## PHASE 7 — Cart quote, orders, stock reservation (the money-critical part)

**Golden rule: the server recomputes every price, total, and stock check from the database. Browser values are only "what the customer wants" (variant ids + quantities).**

- [ ] **P7.1 Cart quote** `POST /store/cart/quote {items:[{productId, variant(label or id), qty}]}` → `{lines:[{…,unitPrice, lineTotal, available}], subtotal, shipping, total, warnings[]}`. Validates qty 1–20 per line, max 30 lines, hidden/deleted/inactive → warning and removed. **[TEST]**.
- [ ] **P7.2 Create order** `POST /store/orders` with header `Idempotency-Key: <uuid>` (required) and body: `items[]`, `customer{name, phone, email?}`, `address{governorate, city/area, street, building?, notes?}`, `paymentMethod: "cod"|"card"`, `customerNote?`, `acceptTerms: true`.
  - Validation: Egyptian mobile numbers normalized to E.164 (`+20 1[0125]xxxxxxxx`) using libphonenumber; name 2–80 chars; governorate must exist in `governorates`; reject obviously fake input; honeypot field + rate limit (P4.5). Optional bot protection (Cloudflare Turnstile) can be added if spam appears.
  - Behavior in **one database transaction**: lock/verify variants, decrement stock with `UPDATE product_variants SET stock = stock - $qty WHERE id=$id AND stock >= $qty RETURNING …` (**0 rows → 409 `STOCK_INSUFFICIENT`, whole transaction rolls back**), insert `stock_movements`, upsert customer (match normalized phone, else email), insert `orders` (+ price/name/option **snapshots** in `order_items`), insert first `order_events` row, compute shipping from `settings`, `order_no` from the sequence.
  - Same `Idempotency-Key` returns the **same order** (never a duplicate). **[TEST]** double-submit and concurrent submit.
  - **[TEST] oversell race**: 20 parallel requests for the last 3 units → exactly 3 succeed.
  - COD: `status=new`, `payment_status=unpaid`, response `{orderNo, status, total, trackingToken}`.
  - Card: `status=new`, `payment_status=pending`, `stock reserved`, `payment_expires_at = now()+30min`; response includes the Paymob checkout URL (Phase 8).
- [ ] **P7.3 Status machine [TEST each transition]** (server-enforced; the UI is not trusted):
  - Allowed: `new→confirmed`, `confirmed→shipped`, `shipped→delivered`; cancel allowed from `new|confirmed|shipped` (manager/owner only); **no transitions out of `delivered` or `cancelled`**; no skipping steps. Invalid → 422 `INVALID_TRANSITION`.
  - Every change inserts an `order_events` row (`from`, `to`, actor, note) and sets the matching timestamp (`confirmed_at`…).
  - On `delivered` with COD → `payment_status = paid` (dashboard behavior).
  - On `cancelled` → **restock** (insert positive `stock_movements`, increase stock) **once** (guard against double restock), set `cancel_reason`; if card was paid → mark `refund_required` and show it in the dashboard to the owner.
  - Use optimistic locking (`orders.version`) so two staff clicking at once cannot double-apply. 409 on conflict.
- [ ] **P7.4 Admin order endpoints** (Appendix B). `GET /admin/orders` supports `status`, `q` (order no, customer name, phone), `from`, `to`, pagination, and returns counts per status for the chips. `GET /admin/orders/:orderNo` returns the dashboard shape plus `timeline` from `order_events`. `POST /admin/orders/:orderNo/status {to, note?}`. `POST /admin/orders/:orderNo/cancel {reason}`. `PATCH /admin/orders/:orderNo/note {internalNote}`.
- [ ] **P7.5 Guest tracking** `GET /store/orders/:orderNo?token=…` where the token is a random 128-bit value stored hashed on the order and sent in the confirmation email; returns status + timeline only (no full address/phone). Rate limited.
- [ ] **P7.6 Abandoned card orders**: pg-boss job every 5 min cancels orders where `payment_status=pending AND payment_expires_at < now()`, restocks, writes an event `system`. Before cancelling, **ask Paymob** (Transaction Inquiry by merchant order id) whether it was actually paid, to avoid cancelling a paid order (race with a late webhook). **[TEST]**.
- [ ] **P7.7 Shipping calc** in one function `calcShipping(subtotalMinor, settings)`; unit tests for boundaries (29,999.99 / 30,000 / 30,000.01).
- [ ] **P7.8 Totals never stored from the client**; DB `CHECK` enforces `total = subtotal + shipping - discount`.
- [ ] **P7.9 Order data retention**: orders and invoices are kept (accounting); customers' personal data retention period decided with the lawyer (O6) and documented in `RUNBOOK.md`.

---

## PHASE 8 — Payments: COD + Paymob card

Read the **current** Paymob Egypt docs first: `https://developers.paymob.com/egypt` (Unified Checkout / Intention API, Manage Callback, Transaction Inquiry, Refund/Void). Do not implement from memory.

- [ ] **P8.1 Secrets in env only**: `PAYMOB_SECRET_KEY`, `PAYMOB_PUBLIC_KEY`, `PAYMOB_HMAC_SECRET`, `PAYMOB_CARD_INTEGRATION_ID`, `PAYMOB_BASE_URL` (`https://accept.paymob.com`). Test keys on staging, live keys on production only.
- [ ] **P8.2 Create payment** (server-side only): call the Intention endpoint with amount in **piastres from our DB total**, currency `EGP`, `special_reference = order_no`, billing data from the order, `notification_url` = `https://<domain>/api/v1/webhooks/paymob`, `redirection_url` = `https://<domain>/order/thanks?o=<orderNo>`. Save the intention/payment row (`payments`), return the checkout URL (built from `client_secret` + public key). **Amount and order number are never taken from the browser.**
- [ ] **P8.3 Webhook** `POST /api/v1/webhooks/paymob?hmac=…` (the "Transaction Processed" server-to-server callback):
  1. Verify the **HMAC-SHA512** exactly as Paymob documents (ordered concatenation of specified fields, using `PAYMOB_HMAC_SECRET`), compare with `crypto.timingSafeEqual`. **Invalid → 401, log id only.**
  2. Insert into `webhook_events` with a unique key (transaction id + event kind); duplicates return 200 without reprocessing (**idempotent**).
  3. Read the outcome from the boolean fields (`success`, `pending`, `is_refunded`, `is_voided`…), not from an event name.
  4. **Do not trust the payload alone**: call Paymob **Transaction Inquiry** by transaction id to confirm status and amount before marking paid.
  5. Check: amount equals `orders.total_minor`, currency EGP, `special_reference` matches an existing pending order. Mismatch → record `payment_status=review` and alert the owner; never auto-fulfil.
  6. Success → `payment_status=paid`, order stays `new` (staff confirm it), send email; failure → `payment_status=failed` (keep stock reserved until expiry so the customer can retry).
  7. Respond **200 quickly**; do heavy work in pg-boss.
- [ ] **P8.4 Redirect/return page**: the browser redirect (GET) is **informational only**; the page asks the API for the order's real payment status (set by the webhook). Never mark paid from the redirect.
- [ ] **P8.5 Reconciliation job** (every 15 min): for orders `payment_status=pending` older than 10 min, query Paymob Inquiry and update. Daily summary email of mismatches to the owner.
- [ ] **P8.6 Refunds** (owner only): `POST /admin/orders/:orderNo/refund {amount, reason}` calls Paymob refund API, records `refunds`, sets `payment_status = refunded | partially_refunded`. Idempotent; amount ≤ paid − refunded. **[TEST]** with mocked Paymob.
- [ ] **P8.7 PCI scope = minimal (SAQ-A style)**: customers type card data **only on Paymob's hosted page**. Our servers/logs/DB must never see or store PAN/CVV. **[TEST]** log-redaction test and grep the DB schema for card fields (none).
- [ ] **P8.8 Webhook test suite**: fixtures for success, failed, pending, duplicate, forged HMAC, wrong amount, unknown order, refund, void. All **[TEST]**.
- [ ] **P8.9 Go-live switch**: a documented checklist to switch staging → live keys (P17), including one real small-value card payment and a refund.
- [ ] **P8.10 COD rules**: COD orders are created `unpaid`; consider (owner decision) a **minimum phone verification / confirmation call** by staff before `confirmed` (the dashboard's "Confirm order" step already supports this). Optional: COD limit per order value and per phone per day to reduce fake orders (settings).

---

## PHASE 9 — Customers and statistics

- [ ] **P9.1 Customer upsert rule** (inside order creation): match by `phone_e164`; if none, match by lower-case email; else create. Update name/city/area from the newest order. **[TEST]**.
- [ ] **P9.2 Customer endpoints**: `GET /admin/customers?q=&sort=spent|n|last|name&limit=&cursor=` returns `{id, name, email, phone, city, area, joined, n (orders), spent (non-cancelled total), last (latest order date)}` computed in SQL. `GET /admin/customers/:id` returns the profile + order history. Staff role sees only name/phone/address (no email, no spend).
- [ ] **P9.3 Overview endpoint** `GET /admin/stats/overview` returns for the **last 30 days vs the previous 30 days**: revenue, order count, average order value, new customers, "needs attention" counts (new orders, shipped but not delivered > N days, low-stock products), 30-day revenue series, last 5 orders. Cancelled orders excluded from revenue.
- [ ] **P9.4 Analytics endpoint** `GET /admin/stats/analytics?days=7|30|90` returns: revenue total, orders count, series (per day, or per week when days > 30), status distribution, top products (qty + revenue), sales by category, payment-method split, average order value, repeat-customer rate. Bucket by **`Africa/Cairo`** days in SQL (`date_trunc('day', placed_at AT TIME ZONE 'Africa/Cairo')`). Cache results 60 s in memory.
- [ ] **P9.5 [TEST]** a seeded dataset gives known totals; cancelled orders excluded; Cairo midnight boundary correct (including a DST-change date).
- [ ] **P9.6 Performance check**: with 100,000 synthetic orders, list/stats endpoints respond < 300 ms (`EXPLAIN ANALYZE` pasted for the 3 slowest queries; add indexes if needed).

---

## PHASE 10 — Emails and background jobs

- [ ] **P10.1 Email provider setup**: sending domain verified; **SPF, DKIM, DMARC (start `p=none`, move to `quarantine` after 2 weeks of clean reports)** DNS records added (owner). Done when: a test email passes SPF/DKIM/DMARC in the recipient's headers.
- [ ] **P10.2 Jobs (pg-boss)** with retries + dead-letter: `send-email`, `cancel-expired-card-orders`, `reconcile-payments`, `daily-owner-digest`, `cleanup-sessions`, `purge-old-webhook-payloads` (keep ids, drop raw payload after 90 days).
- [ ] **P10.3 Templates** (English first; Arabic version if the owner wants it): customer order confirmation (with order no, items, total, payment method, tracking link), customer "shipped", "delivered", "cancelled"; staff alert "new order RF-xxxx" to `ORDER_ALERT_EMAILS`; low-stock alert (once per day per product); newsletter double-opt-in confirmation. Plain-text + simple HTML. **Escape all dynamic values** (**[TEST]** with `<script>` in the customer name).
- [ ] **P10.4 Outbox pattern**: emails are enqueued **inside the same DB transaction** as the order/status change, so an order never exists without its email job.
- [ ] **P10.5 Optional later (not v1)**: WhatsApp/SMS order updates. Record the idea in `DECISIONS.md`; do not build now.

---

## PHASE 11 — Settings, newsletter, misc

- [ ] **P11.1 Settings endpoints** (owner only): `GET/PUT /admin/settings` for `shipping_fee`, `free_shipping_threshold` (or disabled), `low_stock_threshold`, `cod_enabled`, `card_enabled`, `store_phone`, `store_email`, `order_alert_emails`, `payment_hold_minutes` (default 30). Validated ranges. Changes are audit-logged. Public `GET /store/settings` exposes only the safe subset (shipping rule, payment methods enabled, contact).
- [ ] **P11.2 Newsletter**: `POST /store/newsletter {email}` → stores `pending`, sends confirmation link; `GET /store/newsletter/confirm?token=` activates; every email has an unsubscribe link (`GET /store/newsletter/unsubscribe?token=`). Rate-limited; duplicates are silent (don't reveal whether an email exists). Export for the owner via `GET /admin/newsletter.csv` (owner only, CSV-injection-safe: prefix cells starting with `= + - @` with `'`).
- [ ] **P11.3 Audit log viewer** `GET /admin/audit-log?…` (owner): filter by user, entity, date.
- [ ] **P11.4 Data-subject requests** (runbook, not UI): documented SQL-safe procedure to export or anonymize one customer's personal data on request (keep order totals for accounting; replace name/phone/email/address with placeholders). Confirm required timeframes with the lawyer (O6).
