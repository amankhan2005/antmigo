# Progress

Last updated: 2026-12-13

## Done

### Phase 1: scaffold, server base, login, billing ✅

- npm workspaces monorepo (`server`, `packages/*`; `apps/*` join in later phases), ESLint, Vitest.
- `docker-compose.yml`: MongoDB 8 single-node replica set, auto-initiated by its health check. Runs on Colima (see README).
- Express server: zod-checked config, JSON logs with secret redaction, helmet, strict CORS, per-IP rate limits, zod body validation, one error format, no stack traces in production. The server refuses to start if MongoDB is not a replica set.
- Providers: `SmsProvider` (console in dev) and a Google verifier (mock in dev). Config refuses both dev versions in production.
- Login:
  - SMS OTP with all spec limits.
  - Google sign-in followed by phone verification.
  - Admin Google sign-in with httpOnly cookies.
  - JWT access tokens and rotating refresh tokens with reuse detection.
  - `GET /me`.
- `packages/shared/src/billing.js` with tests for every spec example.
- Seed script: admin (from `ADMIN_EMAIL`), 2 verified helpers, 1 pending helper, 2 customers.

## Next

**Phase 2:** helper onboarding API, private file uploads (`StorageProvider`), admin verification queue, activation email (`EmailProvider`). Not blocked on legal: the code collects no real data while `HELPER_SIGNUP_OPEN=false`.

## Decisions

| Date | Decision |
| --- | --- |
| 2026-12-13 | `calculateBill()` returns `subtotalPaise` and `totalPaise` (rounded up to the next rupee); `roundingPaise` goes to Antmigo. 1h10 quick errand: subtotal ₹222.50, total ₹223, Antmigo ₹58. Spec updated. |
| 2026-12-13 | Distance fee counts every started km over 5 km one way (6.3 km → 2 km → ₹20 to the helper). Distance is passed as whole metres (`oneWayMeters`) to keep the maths in integers. Spec updated. |
| 2026-12-13 | Billing takes `durationSeconds` from server timestamps, so the 5-minute grace is exact to the second (65:00 bills 1 hour, 65:01 bills 1.5 hours). |
| 2026-12-13 | Hourly rates must be an even number of paise (each 30-minute block is half the rate). `calculateBill` throws otherwise; the rates admin screen must validate this. |
| 2026-12-13 | Admins sign in with Google Sign-In only, restricted to active emails in the `admins` collection. The first login pins the Google account ID to that admin. Seeded from `ADMIN_EMAIL`. |
| 2026-12-13 | Local MongoDB runs in Docker on Colima, not OrbStack or Docker Desktop (licensing). |
| 2026-12-13 | The container publishes MongoDB on host port **27018** (127.0.0.1 only) because a Homebrew `mongodb-community@8.0` service already uses 27017 on this Mac. Connect with `mongodb://127.0.0.1:27018/antmigo?directConnection=true`; `localhost` would resolve to IPv6 and miss the container. |
| 2026-12-13 | One phone number can have both a customer and a helper account (separate collections). The app sends its `role` at login. |
| 2026-12-13 | Google sign-in without a verified phone returns a 10-minute `phoneVerifyToken`; full tokens are issued only after the phone OTP. Google links are per role. |
| 2026-12-13 | Daily OTP SMS limit resets at midnight IST. The hourly limit is a 1-hour window from the first send. |
| 2026-12-13 | 3 wrong login OTPs lock the number for 1 minute and void the code, so a new code must be requested (subject to the SMS limits). |
| 2026-12-13 | `otp_requests` TTL index is on `purgeAt` (25 h after the last send), not `expiresAt`: deleting at OTP expiry would reset the SMS counters and defeat the cost guard. |
| 2026-12-13 | New `sessions` collection (not in the spec) holds one document per signed-in device, with the HMAC of the current refresh token. Refresh tokens are opaque (`<sessionId>.<random>`), valid 30 days from last use, rotated on every refresh. Reusing an old token revokes all of that user's sessions. |
| 2026-12-13 | Added endpoints not in the spec: `POST /auth/logout`, `/auth/admin/google`, `/auth/admin/refresh`, `/auth/admin/logout`, `GET /me`, `GET /health`. |
| 2026-12-13 | Admin cookies: `SameSite=Strict`, httpOnly, `Secure` in production. Cookie-authenticated writes also need the header `X-Requested-With: antmigo-admin` (CSRF). |
| 2026-12-13 | OTPs and refresh tokens are hashed with HMAC-SHA256 using `HASH_SECRET` and compared in constant time (no bcrypt dependency). |
| 2026-12-13 | Mongoose fields are camelCase (`phoneVerified`, `googleId`); collection names follow the spec (`otp_requests`, `wallet_ledger`, …). |
| 2026-12-13 | **`HELPER_SIGNUP_OPEN=false` by default.** Helper sign-up stays closed until legal sign-off on ID collection; the owner turns it on. Phase 2 is built and tested with the flag off in config and on in tests. |
| 2026-12-13 | ID documents are configurable with `ALLOWED_ID_TYPES` (`masked_aadhaar`, `voter_id`, `driving_licence`). Store `idType` and only the last 4 characters of the ID number, never the full number. |
| 2026-12-13 | Masked Aadhaar upload text: "Upload the masked Aadhaar from myAadhaar (only last 4 digits visible)". No automatic rejection of documents; the admin checks them in the verification queue. |
| 2026-12-13 | Packages added beyond the guide (approved): jsonwebtoken, google-auth-library, cookie-parser, pino, pino-http, eslint, @eslint/js, globals, mongodb-memory-server. Node's `--env-file` and `--watch` replace dotenv and nodemon. |

## Notes for later phases

- **Aadhaar (Phase 2):** do not collect the full Aadhaar number and do no OCR. Sign-up stays off (`HELPER_SIGNUP_OPEN=false`) until legal sign-off. Helpers upload the **masked Aadhaar** downloaded from UIDAI (only the last 4 digits visible). Also accept a **voter ID** or **driving licence** instead. Store only the last 4 digits as text; documents go to private storage behind short-lived signed URLs, and every admin view is logged. *The owner will confirm this approach with a lawyer before Phase 2 starts.*
- **Late cancellation (Phase 3 and 7):**
  - Cancelled tasks carry no booking fee.
  - The ₹29 late-cancel fee (cancelling within 1 hour of the scheduled time) is recorded as **customer dues**: an append-only, ledger-style record, never edited.
  - Customer dues are added to the customer's next bill.
  - Add a config flag (e.g. `WAIVE_LATE_CANCEL_FEE=true`) to waive the fee during the pilot.
  - `calculateBill` will need a `customerDuesPaise` input then.
- **Google Play location declaration (Phase 6):** the helper app's foreground location service must be declared in Play Console, probably with a demo video. Handle it in Phase 6.
- **Real SMS (before pilot):** DLT registration (sender ID + template) is not ready. Production config refuses `SMS_PROVIDER=console`, so a real provider is required before deploying.
- **Rate limiter store:** per-IP limits use in-memory counters, which is fine for one server instance. If we run more than one instance, move the limiter to a shared store.

## Open questions

- Aadhaar and ID approach: awaiting lawyer confirmation. This gates turning on `HELPER_SIGNUP_OPEN`, not building Phase 2.
- GitHub remote: waiting for the repo URL.
