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

### Phase 2: helper onboarding, private uploads, verification queue, activation email ✅

- Sign-up is behind `HELPER_SIGNUP_OPEN` (default `false`). While it is off, new helper accounts cannot be created; existing and seeded helpers can still sign in. The owner's local `server/.env` has it on for testing.
- Helpers upload a selfie and ID (front, optional back), then apply with their details, ID type, the last 4 characters of the ID number, and the declaration and consent (version and time recorded).
- ID types are configurable with `ALLOWED_ID_TYPES`. The masked Aadhaar accepts images only; voter ID and driving licence also accept PDF. Files are identified by their first bytes, max 5 MB. Nothing is rejected automatically; the admin decides.
- `StorageProvider` (local in dev): random keys, private folder, never returned to clients. Admins open documents through HMAC-signed links valid for 5 minutes; issuing a link and opening it are both logged in the append-only `document_access_logs`. The request logger replaces the token with `/files/[redacted]` and drops query strings; a test checks it.
- Admin queue, application detail, approve or reject (with reason). Approval sends the activation email and a push notification; rejection sends the reason. Rejected helpers can re-apply.
- `requireVerifiedHelper` middleware is ready for the Phase 3 task routes.
- `npm run purge:rejected-docs` deletes rejected applicants' documents after `REJECTED_DOCS_RETENTION_DAYS` (default 30), keeping anything uploaded after the rejection.
- `POST /me/devices` and `device_tokens` for push tokens. `EmailProvider` and `PushProvider` with console versions for dev.
- Seed: the pending helper now has a submitted application with placeholder images.

## Next

**Phase 3:** service rates, task model, state machine, task events, OTP and geofence checks, billing on completion.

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
| 2026-12-13 | Masked Aadhaar: images only (JPEG/PNG/WebP), because the myAadhaar download is a password-protected PDF. Upload text adds "Upload a screenshot or photo of it." PDFs stay allowed for voter ID and driving licence. |
| 2026-12-13 | `HELPER_SIGNUP_OPEN=false` also blocks creating new helper accounts at login, so no new phone numbers are collected while sign-up is closed. |
| 2026-12-13 | Rejected applicants' documents are deleted after `REJECTED_DOCS_RETENTION_DAYS` (default 30). Files uploaded after the rejection (for a new application) are kept. Scheduling the purge comes in Phase 10. |
| 2026-12-13 | Uploads first, then apply: each file is its own request (`PUT /helpers/me/documents/:kind`), so a weak mobile connection only retries one file. Both sides of an ID must be the same ID type; changing the type drops the other side. |
| 2026-12-13 | A rejected helper may edit and re-apply; that clears the rejection fields. An application under review is locked. |
| 2026-12-13 | Helpers see only "uploaded ✓" for their documents, never the files. |
| 2026-12-13 | The server does not edit images. The helper app will re-save photos before upload (Phase 6), which strips EXIF location data from selfies. |
| 2026-12-13 | Signed document links are served by the API only with local storage. A cloud provider (encrypted S3, R2 or GCS) will sign its own URLs; the `link_issued` log row stays, and that provider's access logs record the open. To choose before the pilot. |
| 2026-12-13 | Fixed: hex comparison now refuses non-hex input. `Buffer.from(…, 'hex')` silently stops at the first bad character, so a valid signature with junk appended compared equal. Not a forgery, but now strict. |
| 2026-12-13 | Packages added beyond the guide (approved): jsonwebtoken, google-auth-library, cookie-parser, pino, pino-http, eslint, @eslint/js, globals, mongodb-memory-server, multer (Phase 2). Node's `--env-file` and `--watch` replace dotenv and nodemon. |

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

- **For the lawyer** (gates turning on `HELPER_SIGNUP_OPEN`):
  - ID approach: masked Aadhaar (images only), voter ID or driving licence; only the last 4 characters of the number are stored.
  - How long to keep rejected applicants' documents (now 30 days, `REJECTED_DOCS_RETENTION_DAYS`).
  - The consent text in `packages/shared/src/copy/helperOnboarding.js`.
  - The helper declaration text (from the spec).
- GitHub remote: waiting for the repo URL.
