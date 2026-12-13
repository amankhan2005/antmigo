# Antmigo MVP technical spec

Dec 13, 2026 · @kaju

## Scope and roles

Antmigo has four parts, all on the MERN stack: a customer app and a helper app for Android (React Native), an admin panel where you verify helpers and assign tasks (React + Vite), and a public brand website (React + Vite). Task alerts go out as free push notifications; SMS is used only for login OTPs.

| Part | Who uses it | Main jobs |
| --- | --- | --- |
| Customer app (Android) | Customers | Sign in with phone OTP or Google, pin exact location, book a task, track the helper and ETA, see task OTPs and the bill, pay online or in cash, rate |
| Helper app (Android) | Helpers | Sign up with details, Aadhaar and declaration; wait for verification; then accept tasks, share live location, enter OTPs, run the timer, add shop bills, collect cash or send a payment link, pay dues |
| Admin panel (web) | You | Verify helpers, see bookings on a live map, assign helpers, watch tasks, run settlements, block or unblock helpers |
| Public website | Everyone | Brand, services and rate card, app download links, "Become a helper", privacy policy, terms and refund policy |

Out of scope for the MVP: iOS apps, in-app chat, automatic helper matching, memberships, and SMS or WhatsApp for anything except login OTPs.

## Login and accounts

Customers and helpers sign in with a mobile SMS OTP or Google; both create the same account, linked by phone number.

- **SMS OTP:** 6 digits, valid for 5 minutes, stored only as a hash. After 3 wrong attempts, lock that number for 1 minute.
- **SMS cost guard:** allow a resend after 30 seconds, and at most 5 OTP SMS per number per hour and 10 per day, plus a per-IP limit, so nobody can burn your SMS credit.
- **DLT registration:** commercial SMS in India needs a registered sender ID and message template (DLT) through your SMS provider. It takes days, so start it early.
- **Google sign-in:** use Google Sign-In (OAuth 2.0 / OpenID Connect) on Android and verify the ID token on the server. After a Google sign-in, ask for a phone number and verify it by OTP, since helpers and customers must be reachable by phone.
- **Sessions:** a short-lived access token (15 minutes) plus a refresh token (30 days) in encrypted storage on the phone; httpOnly cookies for the admin panel.
- **Roles:** `customer`, `helper` and `admin`. A helper can sign in while pending, but sees only their verification status until approved.

## Helper onboarding and verification

A helper applies in the app, stays `pending` until you review and approve them, and only then receives an activation email and tasks.

1. **Sign up:** full name, mobile (OTP-verified), email, home address, a live selfie, Aadhaar front and back, an emergency contact and a UPI ID for payouts.
2. **Declaration:** a checkbox and timestamp for "The information I gave is true. I will follow Antmigo's code of conduct, and I am responsible for my actions during tasks."
3. **Pending:** `verification_status = pending`; the app shows "Under review".
4. **Review:** in the admin panel's verification queue, you check the documents and selfie, call the helper and do police verification where applicable.
5. **Decision:** `verified` sends an activation email and push notification and unlocks tasks; `rejected` records a reason and notifies the helper.

Aadhaar handling (confirm with a lawyer; I'm not one):

- Store only the last 4 digits as text, and mask the first 8 digits on the image before saving it.
- Keep document files in private, encrypted storage, open them only through short-lived signed links, and log every admin who views them.
- Show a clear consent notice at upload, and delete the documents of rejected applicants after a fixed period.

The declaration helps set expectations, but it doesn't remove Antmigo's own duty to verify helpers and carry insurance.

## Live location and ETA

The customer pins their exact location at booking, and sees the helper move toward them with an updating arrival time.

- **Customer location:** at booking, capture GPS and let the customer drag a map pin, plus a typed landmark. Store it as a GeoJSON point on the task.
- **Helper location:** while a task is `en_route` or `in_progress`, the helper app sends GPS every 10–15 seconds over Socket.IO, and the server relays it to that task's room. Run tracking as an Android foreground service with a visible notification, and only during an active task. This keeps you clear of Google Play's stricter background-location rules.
- **ETA:** call a directions or distance API from the helper's position to the customer every 1–2 minutes, or after the helper moves 300 m, to keep API costs down. Fall back to straight-line distance at 20 km/h if the API fails.
- **Privacy:** the customer sees the helper only during their own active task; the helper sees the exact address only after accepting.

## Task lifecycle

Every task moves through nine statuses, and each change is written to `task_events` with a timestamp, the actor and GPS where available.

1. `requested`: the customer books in the app with service type, address, scheduled time and notes. For someone who phones in, admin creates the task on their behalf.
2. `assigned`: admin picks a helper; the helper gets a push notification.
3. `accepted`: helper accepts. If they reject or don't respond in 5 minutes, the task returns to `requested`.
4. `en_route`: helper taps "Start travel"; the customer app shows live tracking and the start OTP.
5. `in_progress`: helper enters the start OTP inside the geofence; the timer starts on the server.
6. `completed`: helper enters the end OTP shown in the customer app, or the customer taps "Done" in the app; the timer stops on the server.
7. `billed`: the server calculates the bill, adding shop items from uploaded bill photos.
8. `paid`: payment is recorded as cash (helper confirms) or UPI (gateway webhook confirms).
9. `settled`: the helper's share or dues are cleared in the weekly settlement.

Exits:

- `cancelled_by_customer`: free until 1 hour before the scheduled time; after that, a ₹29 fee.
- `cancelled_by_admin`: no charge to the customer.
- `disputed`: customer flags the bill; admin reviews the timeline and photos, then adjusts and re-bills.

Timer rule: start and stop times come from the server clock, never the phone, so a helper can't change the device time to bill more.

## Billing rules

Billing runs in 30-minute blocks with a 1-hour minimum and a 5-minute grace period, plus a flat ₹29 booking fee on every booking. Store rates in a `service_rates` table so you can change prices without a release.

| Service | Customer rate | Helper rate | Unit | Minimum |
| --- | --- | --- | --- | --- |
| Quick errands | ₹129 | ₹110 | per hour | 1 hour |
| Shopping and home help | ₹149 | ₹120 | per hour | 1 hour |
| Care and companion | ₹199 | ₹150 | per hour | 1 hour |
| Pet walk | ₹99 | ₹80 | per 30 minutes | 30 minutes |

Add-ons:

- Booking fee: ₹29, all to Antmigo.
- Priority (helper within 30 minutes): +₹49, all to Antmigo.
- Distance over 5 km one way: ₹10 per extra km, all to the helper. Every started km counts: 6.3 km one way is 2 extra km, so ₹20.
- Shop items: the bill amount from the uploaded photo, reimbursed to the helper.
- Waiting time counts as working time; the timer never pauses.
- Tips: 100% to the helper, recorded but not part of the company share.

```python
GRACE = 5      # minutes
BLOCK = 30     # minutes

def billed_blocks(minutes, unit):
    if unit == "hour":                 # minimum = 2 blocks (1 hour)
        if minutes <= 60 + GRACE:
            return 2
        return 2 + ceil((minutes - 60 - GRACE) / BLOCK)
    else:                              # 30-minute unit, e.g. pet walk
        if minutes <= 30 + GRACE:
            return 1
        return 1 + ceil((minutes - 30 - GRACE) / BLOCK)

def bill(task, minutes):
    rate = task.service_rate
    per_block = rate.customer / 2 if rate.unit == "hour" else rate.customer
    helper_per_block = rate.helper / 2 if rate.unit == "hour" else rate.helper
    b = billed_blocks(minutes, rate.unit)
    service = b * per_block
    helper_pay = b * helper_per_block
    km_fee = max(0, task.one_way_km - 5) * 10
    total = service + 29 + task.priority_fee + km_fee + task.items_total
    helper_earning = helper_pay + km_fee + task.items_total
    company_share = total - helper_earning   # booking fee + margin + priority
    return total, helper_earning, company_share
```

Worked examples (quick errands, no add-ons, no items):

| Time on timer | Billed | Customer pays | Helper earns | Antmigo keeps |
| --- | --- | --- | --- | --- |
| 25 min | 1 hour | ₹158 | ₹110 | ₹48 |
| 1 hr 4 min | 1 hour | ₹158 | ₹110 | ₹48 |
| 1 hr 10 min | 1.5 hours | ₹223 (subtotal ₹222.50, rounded up) | ₹165 | ₹58 (₹57.50 + ₹0.50 rounding) |
| 1 hr 50 min | 2 hours | ₹287 | ₹220 | ₹67 |

Round the customer total up to the next rupee and keep the paise difference with Antmigo, so UPI amounts stay whole numbers. `bill()` returns both the `subtotal` (₹222.50 in the example above) and the rounded `total` (₹223).

## OTP and location checks

Two OTPs per task, both held by the customer, so neither the start nor the end of the timer depends on the helper alone. These task OTPs live in the app and cost nothing; SMS is used only for login.

- **Start OTP:** a 4-digit code shown in the customer app, with a push notification, when the helper taps "Start travel". The server accepts it only if the helper's GPS is within 200 m of the task address and the task is `en_route`.
- **End OTP:** a new 4-digit code shown in the customer app, or a "Done" button there. Entering it stops the timer.
- **Family accounts:** let one account add family members and addresses. When a son in another city books for his parents, he sees the OTPs in his app and can read them to the helper over a phone call.
- **Expiry and attempts:** codes expire after 12 hours; lock the task after 5 wrong attempts and alert admin.
- **Hashing:** store OTP hashes, never plain codes, and never show the code in the helper app.
- **Fallback:** if the customer has no smartphone, admin can start or stop the timer from the panel after a phone call. Mark these tasks `manual_override` in the audit log.
- **Location pings:** while `in_progress`, record helper GPS every 2 minutes for the task record and safety, and show the live location in the customer app. Stop tracking the moment the task ends.

## Payments and helper wallet

Every helper has one wallet balance built from an append-only ledger: a positive balance means Antmigo owes the helper, and a negative one means the helper owes Antmigo.

**Payment options at the end of a task:**

- **Online (Razorpay, on the web):** when the bill is ready, the server creates a Razorpay order, and the app opens a secure web checkout page in the browser (a Chrome Custom Tab) for the exact amount. After payment, the page redirects back to the app through a deep link. The server marks the task `paid` only from Razorpay's webhook, after verifying its signature; never from the app's word.
- **A note on the web redirect:** Google Play requires its own billing only for digital goods. Physical services like Antmigo's can use Razorpay, even inside the app, so the web redirect is your choice, not a Play rule. Check Google Play's Payments policy once more before launch.
- **Cash:** the helper taps "Cash received" and confirms the amount. The customer app shows "Paid in cash: ₹X" so they can object if it's wrong.
- **Pay to company:** the helper's dues use the same web checkout, and the webhook clears the block.

**Ledger entries:**

| Event | Ledger entry | Example (1-hour errand, ₹158 bill) |
| --- | --- | --- |
| Customer paid by UPI | Credit helper earning | +₹110 |
| Customer paid cash | Debit company share | −₹48 |
| Helper taps "Pay to company" (UPI) | Credit amount paid | +₹48 |
| Weekly payout to helper | Debit amount paid out | − payout |
| Admin adjustment (dispute, bonus, penalty) | Credit or debit with a reason | any |

**Blocking rule:** a helper gets no new task assignments while their balance is below −₹500, or while any cash debit is more than 24 hours old and unpaid. The helper app shows a red "Pay ₹X to company" banner with a UPI button; the block lifts automatically once the gateway confirms payment.

**Weekly settlement:** every Monday, list helpers with a positive balance, pay them by UPI or bank transfer, and record a debit for each payout. Settle the helper's own items reimbursements in the same run.

**Integrity rules:** never edit or delete ledger rows; correct mistakes with a new adjustment row. Compute the balance as the sum of rows, and cache it only for display.

## Data model

The data lives in MongoDB (Atlas, so transactions work), with money stored as whole paise to avoid rounding errors. Use a transaction whenever one payment writes to `payments`, `wallet_ledger` and `tasks` together, and a 2dsphere index on locations to find the nearest free helpers.

| Collection | Key fields |
| --- | --- |
| `customers` | name, phone, phone\_verified, email, google\_id, created\_at |
| `family_members` | customer\_id, name, relation, phone (optional) |
| `addresses` | customer\_id, label, line, landmark, location (GeoJSON point) |
| `helpers` | name, phone, email, google\_id, selfie\_url, address, emergency\_contact, aadhaar\_last4, aadhaar\_doc\_key (private), declaration\_accepted\_at, verification\_status (pending, verified, rejected), verified\_by, verified\_at, rejection\_reason, status (active, blocked, off), last\_location, payout\_upi |
| `admins` | name, email, role |
| `otp_requests` | phone, otp\_hash, expires\_at (TTL index), attempts, locked\_until, sends\_this\_hour, sends\_today |
| `service_rates` | service, customer\_rate\_paise, helper\_rate\_paise, unit (hour, half\_hour), active\_from |
| `tasks` | customer\_id, family\_member\_id, address snapshot with location, service\_rate\_id, helper\_id, status, scheduled\_at, priority, one\_way\_km, notes, start\_otp\_hash, end\_otp\_hash, started\_at, ended\_at, manual\_override |
| `task_events` | task\_id, status, actor (admin, helper, customer, system), location, created\_at |
| `task_items` | task\_id, description, amount\_paise, bill\_photo\_url |
| `payments` | task\_id, method (cash, razorpay), amount\_paise, razorpay\_order\_id, razorpay\_payment\_id, signature\_verified, status, created\_at |
| `wallet_ledger` | helper\_id, task\_id, type (earning, cash\_due, pay\_to\_company, payout, adjustment), amount\_paise (+ or −), reason, created\_at |

Also keep `device_tokens` (user id, role, push token) for notifications, and `ratings` (task id, stars, comment).

## Screens and API endpoints

The MVP needs about 15 screens across the three apps and a small REST API.

**Customer app:** login with phone OTP or Google, location pin, home with the four services, booking form, my tasks, live task (tracking, OTP, timer, bill), payment, rating, family and addresses.

**Helper app:** sign-up with details, Aadhaar and declaration, "Under review" screen, login, today's tasks, task detail (address, notes, navigate), start travel, enter start OTP, running timer with "Add shop bill", enter end OTP, payment (QR or cash), wallet with "Pay to company", earnings history.

**Admin panel:** helper verification queue (documents, approve or reject), new bookings queue, assign helper (live map of free helpers), live tasks, task timeline and audit log, helpers (verify, block), wallet and settlements, rates.

| Method and path | Who calls it | What it does |
| --- | --- | --- |
| POST /auth/otp/send | Customer, helper | Send SMS OTP; enforce lock and send limits |
| POST /auth/otp/verify | Customer, helper | Verify OTP; issue tokens |
| POST /auth/google | Customer, helper | Verify Google ID token; issue tokens |
| POST /auth/refresh | All | New access token |
| POST /helpers/apply | Helper | Submit details, documents and declaration |
| POST /admin/helpers/{id}/verify | Admin | Approve or reject; send activation email |
| POST /tasks | Customer, admin | Create a booking with exact location |
| POST /tasks/{id}/assign | Admin | Assign a helper and notify them |
| POST /tasks/{id}/accept | Helper | Accept or reject |
| POST /tasks/{id}/travel | Helper | Start travel; generate start OTP; open tracking |
| GET /tasks/{id}/track | Customer | Helper location and ETA (live updates over Socket.IO) |
| POST /tasks/{id}/start | Helper | Verify start OTP and geofence; start timer |
| POST /tasks/{id}/items | Helper | Add a shop item with bill photo |
| POST /tasks/{id}/complete | Helper, customer | Verify end OTP or "Done"; stop timer; create bill |
| POST /tasks/{id}/checkout | Customer, helper | Create a Razorpay order and web checkout link |
| POST /webhooks/razorpay | Razorpay | Verify signature; mark paid; write ledger entries |
| POST /tasks/{id}/cash | Helper | Record cash received; write cash-due entry |
| GET /helpers/me/wallet | Helper | Balance, ledger and block status |
| POST /helpers/me/pay | Helper | Create a checkout link to clear dues |
| POST /settlements | Admin | Run weekly payouts |
| POST /tasks/{id}/override | Admin | Manual start or stop, logged |

## Suggested stack and build order

The stack is MERN plus React Native for Android, so one JavaScript developer can build every part.

- **Apps:** two React Native apps for Android (customer and helper), sharing common code in one monorepo.
- **Backend:** Node.js + Express, MongoDB Atlas with Mongoose, Socket.IO for live location.
- **Admin panel and website:** two React + Vite builds on the same API.
- **Login:** an Indian SMS provider with DLT registration for OTPs; Google Sign-In; JWT access and refresh tokens.
- **Maps:** Google Maps on Android, plus a directions or distance API for ETA. These are paid per call above the free credit, so cache results and limit calls.
- **Payments:** Razorpay orders, web checkout and webhooks.
- **Push and email:** Firebase Cloud Messaging for push; a transactional email service for activation mails.
- **Files:** private object storage for selfies, bill photos and Aadhaar documents, opened through short-lived signed links.

Build order:

1. Backend base: Express, MongoDB, roles, SMS OTP and Google login with rate limits. Start DLT registration on day one.
2. Helper onboarding, the admin verification queue and the activation email.
3. Rates and the billing function, with unit tests for every example in the billing table.
4. Task lifecycle API, Socket.IO rooms and the audit log.
5. Customer app: login, location pin, booking, tracking with ETA, OTP display, bill.
6. Helper app: tasks, navigation, start and end OTP, timer, shop bills, cash.
7. Razorpay web checkout, the webhook, the wallet ledger and "Pay to company".
8. Admin panel: live map, assignment, settlements, rates.
9. Public website: landing page, services and rates, "Become a helper", plus the privacy policy, terms and refund policy that Google Play and Razorpay ask for.
10. Pilot with 2–3 helpers and 20–30 families; fix what breaks before adding features.
