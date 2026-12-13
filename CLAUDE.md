# Antmigo — project guide for Claude

Antmigo is an Indian hyperlocal helper service: customers book a verified helper **by the hour** for anything Zomato and Blinkit can't do (offline shop pickups, gas cylinder, taking parents to hospital, bank or post-office work, shopping companion, dog walking, calling a plumber). Tagline: "Har kaam ka amigo".

The full product spec is in `docs/SPEC.md`. Read it before starting any phase. If this file and the spec disagree, this file wins; tell me about the conflict.

I am the only developer. I know JavaScript and the MERN stack. Explain choices briefly, then build.

## The four deliverables

| Folder | What | Tech |
| --- | --- | --- |
| `apps/customer` | Customer Android app | React Native (Expo, development builds), JavaScript |
| `apps/helper` | Helper Android app | React Native (Expo, development builds), JavaScript |
| `apps/admin` | Admin panel: verify helpers, assign tasks, live map, settlements | React + Vite |
| `apps/web` | Public brand website: services, rate card, "Become a helper", privacy, terms, refund policy | React + Vite |
| `server` | REST API + Socket.IO | Node.js, Express, MongoDB (Mongoose) |
| `packages/shared` | Billing function, constants, zod schemas, status enums shared by all apps | Plain JS |

- Android only. No iOS work for now.
- Monorepo with npm workspaces. Use Expo with development builds (not Expo Go) because Google Sign-In, background-safe location and FCM need native modules. If you think bare React Native is better for a specific reason, say so before switching.
- JavaScript, not TypeScript. Use JSDoc types on shared functions and zod for validating every request body.

## Brand

- Colors: teal `#0F6E63` (primary), honey `#FFB627` (accent, always with dark text), cream `#FFF7E8` (background), ink `#1C2B2D` (text). Roughly 60% cream, 30% teal, 10% honey.
- Wordmark font: Baloo 2 Bold. UI font: system default or Inter.
- Put these in one theme file per app; never hard-code colors in components.
- Brand art: `assets/brand/mascot-full.png` (full mascot with shopping bag) and `assets/brand/app-icon.png` (app icon, face on teal).

## Core business rules (do not change without asking me)

**Money**
- Store all money as integer **paise**. Never use floats for money.
- Service rates live in a `service_rates` collection so prices change without a release:
  - Quick errands: customer ₹129/hour, helper ₹110/hour
  - Shopping and home help: ₹149 / ₹120 per hour
  - Care and companion: ₹199 / ₹150 per hour
  - Pet walk: ₹99 / ₹80 per 30 minutes (minimum 30 minutes)
- Booking fee: ₹29 on every booking, all to Antmigo.
- Billing: 30-minute blocks, 1-hour minimum (hourly services), 5-minute grace. Implement exactly the `billed_blocks` and `bill` logic in `docs/SPEC.md` ("Billing rules") inside `packages/shared/billing.js`, and unit-test every worked example in that section (25 min → ₹158, 1h04 → ₹158, 1h10 → subtotal ₹222.50 / total ₹223, 1h50 → ₹287).
- Add-ons: priority +₹49 (Antmigo), over 5 km one way ₹10 per started km (helper; 6.3 km → 2 km → ₹20), shop items at bill amount (reimbursed to helper), cancellation within 1 hour of schedule ₹29, tips 100% to helper.
- Round the customer total up to the next rupee; the extra paise go to Antmigo. `bill()` returns both `subtotal` and rounded `total`.

**Task lifecycle**
- Statuses: `requested → assigned → accepted → en_route → in_progress → completed → billed → paid → settled`, plus `cancelled_by_customer`, `cancelled_by_admin`, `disputed`.
- Enforce allowed transitions in one place on the server (a state-machine module). Every change writes a `task_events` row with actor, timestamp and GPS if available.
- Timer start and stop use the **server clock**, never the phone's.
- Admin assigns helpers manually. No auto-matching in the MVP.

**Task OTPs (in-app, no SMS)**
- 4-digit start OTP and end OTP, shown only in the customer app (and pushed by FCM), never in the helper app. Store hashes only.
- Start OTP accepted only if task is `en_route` and helper GPS is within 200 m of the task address.
- 5 wrong attempts locks the task and alerts admin. Codes expire after 12 hours.
- Admin can start/stop manually; mark it `manual_override` in the audit log.

**Helper wallet**
- Append-only `wallet_ledger`. Never update or delete rows; fix mistakes with an `adjustment` row. Balance = sum of rows.
- Customer paid online → credit helper earning. Customer paid cash → debit company share.
- Block new assignments while balance < −₹500 or any cash debit is unpaid for more than 24 hours. Helper app shows a "Pay ₹X to company" banner; block lifts automatically when Razorpay's webhook confirms.
- Weekly settlement every Monday from the admin panel.
- Any write that touches `payments`, `wallet_ledger` and `tasks` together must run in a MongoDB transaction.

## Login

- Both customers and helpers sign in with **mobile SMS OTP** or **Google Sign-In** (OAuth 2.0 / OpenID Connect; verify the ID token on the server). After Google sign-in, require a verified phone number.
- Login OTP: 6 digits, 5-minute expiry, stored as a hash. After 3 wrong attempts, lock that number for 1 minute. Resend after 30 seconds. Max 5 SMS per number per hour, 10 per day, plus a per-IP rate limit.
- JWT access token (15 min) + refresh token (30 days, rotated, stored hashed on the server). Apps keep tokens in encrypted storage (expo-secure-store). Admin panel uses httpOnly cookies.
- Roles: `customer`, `helper`, `admin`. Check role on every route.

## Helper onboarding

- Sign-up collects: full name, phone (OTP-verified), email, home address, live selfie, Aadhaar front and back, emergency contact, UPI ID, and a declaration checkbox ("The information I gave is true. I will follow Antmigo's code of conduct, and I am responsible for my actions during tasks.") saved with a timestamp.
- `verification_status`: `pending` → `verified` or `rejected` (with reason). Pending helpers can log in but see only an "Under review" screen.
- Admin verification queue in the panel. On approve, send an activation email and a push notification.
- **Aadhaar:** store only the last 4 digits as text. Document images go to private storage, opened only through short-lived signed URLs, and every admin view is logged. Never log Aadhaar data, OTPs or tokens.

## Location and ETA

- Customer pins exact location at booking (GPS + draggable map pin + landmark). Store as GeoJSON with a 2dsphere index.
- Helper app sends GPS every 10–15 seconds over Socket.IO, only while a task is `en_route` or `in_progress`, as an Android foreground service with a visible notification. Stop the moment the task ends.
- Server relays location to a per-task Socket.IO room that only that task's customer and admins can join.
- ETA: call the directions/distance API at most every 1–2 minutes or after 300 m of movement; fall back to straight-line distance at 20 km/h.

## Payments

- Razorpay. The app does **not** take payment inside itself: the server creates a Razorpay order, the app opens a web checkout page in a Chrome Custom Tab, and the page returns to the app by deep link.
- Mark a task `paid` **only** from the Razorpay webhook after verifying its signature. Make the webhook idempotent (same event twice must not double-credit).
- Cash: helper taps "Cash received"; customer app shows "Paid in cash: ₹X".
- "Pay to company" for helper dues uses the same web checkout.

## External services: always behind an interface, mocked in development

Create a small provider interface for each, with a `console`/mock version used when `NODE_ENV=development`, so the whole app runs locally with no paid accounts:

- `SmsProvider` (real: an Indian DLT-registered SMS provider — DLT is not ready yet, so dev logs the OTP to the console)
- `EmailProvider` (dev: log to console)
- `StorageProvider` (dev: local `server/uploads-private/`, git-ignored)
- `MapsProvider` (dev: straight-line distance)
- `PaymentProvider` (Razorpay test mode)
- `PushProvider` (FCM; dev: log)

## Security checklist (apply in every phase)

- Secrets only in `.env` files, which are git-ignored. Keep an up-to-date `.env.example` with fake values. Never print real keys.
- `helmet`, strict CORS (admin and web origins only), `express-rate-limit`, request validation with zod, centralized error handler that never leaks stack traces in production.
- Hash OTPs and refresh tokens (bcrypt or sha256 with a server secret). Compare in constant time.
- Every query that loads a task, wallet or document checks that the requester owns it or is admin.

## Local development

- `docker-compose.yml` runs MongoDB as a **single-node replica set** (transactions need a replica set). Production uses MongoDB Atlas.
- Root scripts: `npm run dev:server`, `dev:admin`, `dev:web`, `dev:customer`, `dev:helper`, `test`, `lint`.
- A seed script creates: one admin, two verified helpers, one pending helper, two customers, the four service rates.
- Tests: Vitest for `packages/shared` and server unit tests; Supertest + a test database for API tests.

## How to work with me

1. Work **one phase at a time** from the build order below. At the start of a phase, show me a short plan (files to create, packages to install) and wait for my OK.
2. Before adding any npm package not named in this file, tell me what and why.
3. Write tests for billing, login OTP limits, the task state machine and the wallet ledger before or alongside the code.
4. Before saying a phase is done: run lint and tests, start the server, and show me the result.
5. Keep `docs/PROGRESS.md` updated: what's done, what's next, any decisions made, any open questions.
6. Make small, focused git commits with clear messages. Don't push unless I ask.
7. If something in the spec seems wrong or risky (legal, security, money), stop and tell me instead of guessing.

## Build order

1. Monorepo scaffold, docker-compose Mongo replica set, Express base, config, error handling, logging, roles. Login: SMS OTP (mock provider) with all limits, Google ID-token verification, JWT access + refresh. `packages/shared/billing.js` with tests.
2. Helper onboarding API, private file uploads, admin verification queue, activation email.
3. Service rates, task model, state machine, task events, OTP and geofence checks, billing on completion.
4. Socket.IO rooms, live helper location, ETA.
5. Customer app: login, location pin, booking, tracking with ETA, task OTPs, bill.
6. Helper app: sign-up and "Under review", tasks, navigation link, start/end OTP, timer, shop bill photos, cash received.
7. Razorpay order + web checkout + webhook, wallet ledger, blocking rule, "Pay to company".
8. Admin panel: login, verification queue, bookings, live map, assign, overrides, settlements, rates.
9. Public website: home, services and rate card, Become a helper, privacy policy, terms, refund policy.
10. Pilot hardening: crash reporting, backups, basic analytics, Play Store build.
