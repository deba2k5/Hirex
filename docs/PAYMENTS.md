# Payments (Razorpay)

Students buy **Hirex Pro** passes from the "Go Pro" button on their dashboard. Payments go through Razorpay Checkout
(UPI, cards, net banking, wallets). The recruiter console has a **Payments** tab with revenue, active Pro students and
every order.

| Plan | Price | Pro for |
|---|---|---|
| `pro_month` | ₹199 | 30 days |
| `pro_season` | ₹599 | 182 days |
| `pro_year` | ₹999 | 365 days |

Plans live in `server/lib/razorpay.js` (`PLANS`). Buying again while Pro is active adds the time on top.

## How a payment is trusted

1. `POST /api/billing/orders` creates a Razorpay order for the plan's price (the browser never sets the amount).
2. Checkout returns `order_id`, `payment_id` and a signature. `POST /api/billing/verify` checks the HMAC signature,
   then asks Razorpay for the payment and requires the same order, the same amount and status `captured`
   (an `authorized` payment is captured first).
3. Only then is `users.proUntil` extended, once per order even if the webhook also arrives, and the order marked paid.
   If the server stops in between, the next attempt (checkout or webhook) finishes the job without adding time twice.
4. Optional webhook `POST /api/billing/webhook` (events `payment.captured`, `order.paid`, `payment.failed`) settles
   payments when the student closes the tab before step 2. It is verified with `RAZORPAY_WEBHOOK_SECRET`.

## Settings

```
RAZORPAY_KEY_ID=rzp_live_...      # or rzp_test_... while trying it out
RAZORPAY_KEY_SECRET=...
RAZORPAY_WEBHOOK_SECRET=...       # optional, the secret you typed when adding the webhook
BILLING_ENFORCE=off               # on: one free completed attempt per section; Pro retakes without limit
```

With `BILLING_ENFORCE=off` (default) nothing is locked; Pro is recorded but every student can still retake freely.
Turn it on when you are ready to sell retakes. Deleting a student removes their unfinished checkouts; paid records stay.

## Hirex Enterprise (colleges and institutions)

| Plan | Price | Length | Seats |
|---|---|---|---|
| `ent_quarter` | ₹20,000 | 3 months (91 days) | 2 recruiters, 500 students |
| `ent_year` | ₹60,000 | 1 year (365 days) | 2 recruiters, 500 students |

Plans live in `server/lib/orgs.js` (`ENTERPRISE_PLANS`). Amounts are in paise.

**Buying.** On the recruiter sign-in page, "New college? Get Hirex Enterprise" opens the checkout. The buyer gives the institution name, their name, phone, work email and a password. `POST /api/billing/enterprise/orders` stores these with the order; the password is kept only as a hash and removed once the order is settled. After Razorpay confirms the capture (`/api/billing/enterprise/verify` or the webhook), the server:
- creates the `organizations` record with an 8-character join code;
- creates the first recruiter login (the buyer's email and password);
- signs the buyer straight into the console.

**Renewing.** An institution recruiter clicks Renew under Institution. A renewal adds the time on top of an active licence, or starts from today if the licence has expired. An expired institution can still sign in and see its Institution page, but the rest of the console is blocked until it renews.

**Students.** A student joins an institution in one of two ways: by entering the join code at sign-up (also prefilled from `?code=XXXX` in the link), or later under Go Pro → "Enter its code". A joined student gets Hirex Pro until the licence ends. The student cap (500) and an active licence are checked on every join.

**Recruiters.** The Institution tab adds or removes the second recruiter, with 2 seats at most. A removed recruiter's session stops working at once.

**Separation.** An institution recruiter sees only its own data:
- its own students, their sessions and reports;
- its own scheduled exams, mail and reminders.

Its exams reach only its own students. Payments and System Health are for the platform owner only, which is the `ADMIN_EMAIL` login. That login sees every institution under Institutions.

## Free trial (new accounts)

Every account created from this release on is marked `freeTrial: true` at sign-up. Such an account gets **one attempt at each of the 6 practice sections**, once. Any attempt counts, finished or not, but an attempt still in progress is resumed rather than counted again. A second attempt at a section returns `402 upgrade_required`, and the app opens the Go Pro dialog.
- Hirex Pro and institution students (who get Pro through their college) retake without limit.
- Scheduled exams from a recruiter never count towards the trial.
- Accounts created before the trial are not affected. They retake freely unless `BILLING_ENFORCE=on`, which limits them to one completed attempt per section.
- `GET /api/billing/me` returns `trial: { attemptsPerSection, usedSections }` (or `null`). The dashboard uses it to show the trial banner and "Retake with Pro" on used sections.

## Receipts and refunds

- **Candidate view:** **Payments** in the candidate header lists every payment: plan, amount, currency,
  status (*Paid*, *Pending: not completed*, *Failed* with the reason, *Partly refunded*, *Refunded*), date,
  the Razorpay payment id and refunds.
- **Receipts:** once a payment is confirmed, **Receipt** downloads a printable HTML receipt
  (`GET /api/billing/receipts/:id`). The payer can download it, and for an institution licence so can that
  institution's recruiters. The receipt number (`HX-YYYYMM-XXXXXXXX`) is derived from the payment record
  itself, so repeated callbacks or downloads can never create a second one.
- **Refunds** (platform admin, **Payments → Refund**, `POST /api/admin/billing/payments/:id/refund`):
  - The amount can be full or partial (at least ₹1 and no more than what is left), and needs a reason.
  - Each request carries an **idempotency key**, so a repeated request returns the first result instead of
    refunding twice.
  - A per-payment lock stops two different requests from refunding more than was paid.
  - Razorpay's answer must name the same payment and amount before anything is recorded. Otherwise nothing
    changes and the admin is told to check the dashboard.
  - The payment record is never erased. It gets a `refunds` list (id, amount, status, reason, who, when),
    `refundedAmount`, and status `partially_refunded` or `refunded`.
  - **Access is left unchanged** unless the admin ticks *Also take back the Pro time this refund paid for*.
    That removes the proportional number of days, and the change (before/after) is recorded on the refund.
    Enterprise licences are never changed by a refund; adjust them deliberately.
  - Every refund is audited (`payment.refund`).
- **Reconciling with Razorpay:** the webhook also handles `refund.created`, `refund.processed` and
  `refund.failed`. Enable these events in the Razorpay dashboard.
  - A failed refund stops counting against the payment.
  - Refunds made directly in the Razorpay dashboard are added, marked as external.
  - **Sync** (`POST …/reconcile`) pulls the current refund states on demand.
- **Revenue:** the admin summary shows revenue net of refunds, and the refunded total.
