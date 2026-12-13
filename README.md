# Antmigo

*Har kaam ka amigo.* Book a verified helper by the hour for errands, shopping help, care and pet walks.

- Product spec: [docs/SPEC.md](docs/SPEC.md)
- Progress, decisions and open questions: [docs/PROGRESS.md](docs/PROGRESS.md)

| Folder | What |
| --- | --- |
| `server` | REST API + Socket.IO (Node.js, Express, MongoDB) |
| `packages/shared` | Billing, constants, zod schemas shared by every app |
| `apps/customer`, `apps/helper` | Android apps (Expo), from Phase 5 |
| `apps/admin`, `apps/web` | Admin panel and public website (React + Vite), from Phase 8 |

## Local setup (macOS)

You need Node.js 22.9 or newer and Homebrew.

### 1. Docker runtime: Colima

The local database runs in Docker. We use [Colima](https://github.com/abiosoft/colima) (free and open source) rather than Docker Desktop or OrbStack, which need paid licences for commercial use.

```sh
brew install colima docker docker-compose
colima start
```

Homebrew installs Compose as a Docker plugin. Tell Docker where to find it by adding this to `~/.docker/config.json` (create the file if it doesn't exist):

```json
{
  "cliPluginsExtraDirs": ["/opt/homebrew/lib/docker/cli-plugins"]
}
```

Check it works with `docker compose version`. After a reboot, run `colima start` again.

### 2. Install, configure, run

```sh
npm install
cp server/.env.example server/.env
# In server/.env: set both secrets (openssl rand -base64 48) and ADMIN_EMAIL.

npm run db:up        # MongoDB single-node replica set on 127.0.0.1:27018
npm run seed         # admin, 2 verified helpers, 1 pending helper, 2 customers
npm run dev:server   # API on http://localhost:4000, restarts on file changes
```

In development, login OTPs, emails and push notifications are printed in the server log instead of being sent, Google sign-in accepts mock tokens shaped `mock:<id>:<email>:<name>`, and uploaded documents are stored in `server/uploads-private/` (git-ignored).

Helper sign-up is off by default (`HELPER_SIGNUP_OPEN=false`). Set it to `true` in `server/.env` to try sign-up locally.

### 3. Try a login

```sh
curl -s localhost:4000/auth/otp/send -H 'Content-Type: application/json' -d '{"phone":"9876543210"}'
# read the 6-digit code from the server log, then:
curl -s localhost:4000/auth/otp/verify -H 'Content-Type: application/json' \
  -d '{"phone":"9876543210","code":"<code>","role":"customer"}'
```

## Scripts

| Command | What it does |
| --- | --- |
| `npm run db:up` / `db:down` | Start or stop local MongoDB |
| `npm run seed` | Load development data (refuses to run in production) |
| `npm run purge:rejected-docs` | Delete documents of applicants rejected more than `REJECTED_DOCS_RETENTION_DAYS` ago |
| `npm run dev:server` | Run the API with auto-restart |
| `npm test` | All tests. Server tests use an in-memory replica set, so they don't need Docker. |
| `npm run lint` | ESLint |

## Login API (Phase 1)

| Method and path | Body | Result |
| --- | --- | --- |
| POST /auth/otp/send | `phone` | Sends a 6-digit OTP |
| POST /auth/otp/verify | `phone`, `code`, `role` (customer or helper), optional `phoneVerifyToken` | Tokens and user |
| POST /auth/google | `idToken`, `role` | Tokens, or `phone_verification_required` with a `phoneVerifyToken` |
| POST /auth/refresh | `refreshToken` | New access and refresh tokens (the old refresh token stops working) |
| POST /auth/logout | `refreshToken` | Signs out this device |
| POST /auth/admin/google | `idToken` | Sets admin cookies, if the email is in `admins` |
| POST /auth/admin/refresh | (cookie) + header `X-Requested-With: antmigo-admin` | New admin cookies |
| POST /auth/admin/logout | (cookie) + same header | Clears admin cookies |
| GET /me | Bearer token or admin cookie | Current user |
| GET /health | | API and database status |

## Helper sign-up and verification API (Phase 2)

| Method and path | Who | What it does |
| --- | --- | --- |
| GET /public/config | Anyone | `helperSignupOpen`, `allowedIdTypes`, `rejectedDocsRetentionDays` |
| GET /helpers/me/application | Helper | Stage (`not_applied`, `under_review`, `verified`, `rejected`), uploaded documents, rejection reason |
| PUT /helpers/me/documents/:kind | Helper | Multipart upload, field `file` (max 5 MB); `kind` is `selfie`, `id_front` or `id_back`; ID documents also need field `idType` |
| POST /helpers/apply | Helper | Details, `idType`, `idLast4`, declaration and consent |
| POST /me/devices | Customer, helper | Register a push token: `token`, `platform: "android"` |
| GET /admin/helpers?stage=under_review | Admin | Verification queue, oldest first (`page`, `limit`) |
| GET /admin/helpers/:id | Admin | Full application (no document links) |
| POST /admin/helpers/:id/documents/:kind/view | Admin | A signed link valid for 5 minutes; logged |
| POST /admin/helpers/:id/verify | Admin | `{ "decision": "verified" }` or `{ "decision": "rejected", "reason": "..." }` |
| GET /files/:token | Anyone with a link | The document (local storage only); logged |

Errors always look like `{ "error": { "code": "OTP_INVALID", "message": "...", "details": ... } }`. Apps should switch on `code`; `message` is safe to show to users.
