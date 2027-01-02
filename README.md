# PropManager

A property management web app for managers and tenants. Managers track
properties, units, leases, rent, and maintenance. Tenants log in to view
their lease, pay rent online, and submit maintenance requests with photos.

## Features

- Manager dashboard: occupancy, vacant units, and overdue rent
- Managers invite tenants by email to set up their own account, or add them without a login
- Several management companies on one site, each seeing only its own properties, tenants, leases, payments and repairs
- Admin area: add companies and managers, choose which properties each one can work with, see every account, when it was last used, and disable or enable it
- Unused accounts are disabled automatically after an email warning: managers after 90 days, tenants after 180 days if they have no active or upcoming lease and no unpaid rent. Admins never are. Without working email, nobody is disabled
- Role-based access (admin, manager and tenant) with per-record permission checks
- Online rent payments through Stripe Checkout
- Free and Paid plans for companies, with a 30-day trial and public sign-up
- Automatic monthly rent charges (scheduled job)
- Maintenance requests with photo uploads and status tracking

## Tech stack

Next.js (App Router, TypeScript), PostgreSQL + Prisma, Auth.js, Tailwind CSS,
Stripe, Vercel Blob, Vitest, Playwright, GitHub Actions.

## Getting started

Prerequisites: Node.js 24+ (CI and Vercel use 26), a PostgreSQL database, a Stripe account (test
mode), and the Stripe CLI for local webhooks.

```bash
git clone https://github.com/YOUR-USERNAME/YOUR-REPO.git
cd YOUR-REPO
npm install
cp .env.example .env     # then fill in the values
npx prisma generate      # also after changing prisma/schema.prisma
npx prisma migrate dev
npx prisma db seed
npm run dev
```

Open http://localhost:3000.

### Test accounts (seed data, development only)

| Role | Email | Password |
|---|---|---|
| Admin | admin@example.com | ChangeMe123! |
| Manager and company owner | manager@example.com | ChangeMe123! |
| Manager, Maple Court only | limited@example.com | ChangeMe123! |
| Manager at a second company | riverside@example.com | ChangeMe123! |
| Tenant | avery@example.com | ChangeMe123! |

The admin and manager accounts ask you to set up two-step login the first time you sign
in: use your device's fingerprint, face or PIN, or any authenticator app. Seeding again clears it.

The seed script wipes existing data and refuses to run in production.

### Stripe webhooks (local)

```bash
stripe listen --forward-to localhost:3000/api/webhooks/stripe
```

Copy the `whsec_...` secret it prints into `STRIPE_WEBHOOK_SECRET`. For plans, run a second one with
`--forward-to localhost:3000/api/webhooks/stripe-billing` and use its secret for `STRIPE_BILLING_WEBHOOK_SECRET`.

## Environment variables

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string. The app should use the pooled one, migrations the direct one |
| `AUTH_SECRET` | Session signing secret (`npx auth secret`). Also protects authenticator apps and recovery codes: after changing it, everyone who uses an app needs a reset, and recovery codes stop working. Passkeys keep working |
| `AUTH_URL` | Base URL of the app |
| `NEXT_PUBLIC_APP_URL` | Public base URL, used for Stripe redirects and emailed sign-in links. Passkeys belong to this address: after changing it to another domain, everyone has to add their devices again |
| `RESEND_API_KEY` | Resend key for reminder and sign-in emails. Without it, emails are only logged (in development the sign-in link is printed to the server console) |
| `EMAIL_FROM` | Sender, e.g. `PropManager <no-reply@your-domain.com>`. Use an address on a domain verified in Resend, or emails only reach your own Resend account. In production the "Email link" sign-in option only appears once this is set |
| `STRIPE_SECRET_KEY` | Stripe secret key for rent (test or live) |
| `STRIPE_WEBHOOK_SECRET` | Signing secret of the rent webhook |
| `STRIPE_BILLING_SECRET_KEY` | Stripe secret key for companies' subscriptions. Apart from the one for rent, so it can be in test mode on its own. Until this and the next two are set, nobody can subscribe and no company is limited or read-only |
| `STRIPE_BILLING_WEBHOOK_SECRET` | Signing secret of the billing webhook |
| `STRIPE_BILLING_PRICE_ID` | The price per unit (`price_...`), see "Plans and billing" |
| `SIGNUP_ENABLED` | `true` opens the public "Start free trial" sign-up. Needs `EMAIL_FROM` in production |
| `PRIVATE_BLOB_READ_WRITE_TOKEN` | Token of the **private** Vercel Blob store for maintenance photos. `PRIVATE_BLOB_STORE_ID` works too, on Vercel. Without either, requests can only be sent without a photo |
| `BLOB_READ_WRITE_TOKEN` | Token of the older public Blob store, only needed to move its photos to the private one on `/admin/photos` (not in the menu) |
| `CRON_SECRET` | Protects the scheduled jobs (rent, lease expiry, reminders). Required, at least 16 characters; without it every cron request is refused |
| `MAINTENANCE_MODE` | `true` turns maintenance mode on (see below). Anything else, or not set, is off |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Cloudflare Turnstile keys for the bot check on sign-in. Off unless both are set. In Vercel, set them for Production only: preview URLs aren't on the widget's hostname list, so sign-in would fail there |

Never commit `.env`. Only `.env.example` (with empty values) belongs in Git.

## Maintenance mode

While `MAINTENANCE_MODE` is exactly `true`, every page shows "PropManager is down for
maintenance, back soon" (status 503). Still working:

- the Stripe webhooks (`/api/webhooks/stripe` and `/api/webhooks/stripe-billing`) and the scheduled jobs (`/api/cron`),
  which also means reminder emails still go out
- signing in, for admins who go to `/login` themselves. No page mentions this. Admins can use the admin area;
  managers and tenants who sign in still get the maintenance page, with a button to sign out

To turn it on in Vercel:

1. Project > Settings > Environment Variables: add `MAINTENANCE_MODE` with the value
   `true` for Production only.
2. Deployments > the current production deployment > Redeploy. Vercel only applies
   changed variables to new deployments, so nothing happens until this finishes.

To turn it off, delete the variable (or set it to `false`) and redeploy again.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the development server |
| `npm run build` | Production build |
| `npm run lint` | Lint the code |
| `npm run typecheck` | Type-check with TypeScript |
| `npm test` | Unit tests (Vitest) |
| `npm run test:e2e` | End-to-end tests (Playwright) |
| `npm run admin:create -- EMAIL "NAME"` | Create an admin account and print its password once. Uses `DATABASE_URL`, so point that at the right database |
| `npm run two-step:reset -- EMAIL` | Turn off two-step login for someone who lost their devices and recovery codes. Admins can do this for managers and tenants on the account page, so this is for admins. Uses `DATABASE_URL`, so point that at the right database |
| `npx prisma studio` | Browse the database |

## How rent payments work

1. On the 1st of each month, a scheduled job creates one `PENDING` payment
   per active lease. It runs at 11:00 UTC, and the one that ends leases daily at 10:00 UTC, so that
   the new day has begun in every US state.
2. The tenant clicks **Pay rent**, and a Stripe Checkout session is created
   from the amount stored in the database.
3. Stripe sends a webhook after payment, and only the webhook marks a
   payment as `PAID`.
4. Charges past their due date that are still unpaid appear as overdue on
   the manager dashboard. A charge is overdue from the day after its due date, in the time zone
   of the property (from its state and ZIP code, see `lib/time-zone.ts`).
5. A tenant who types in their bank details by hand has to verify the account on Stripe's page first.
   Until then the charge is `VERIFYING`: still owed, reminded about, and payable by card instead.
6. The lease's History shows payments, failed bank payments, refunds and accounts to verify (`PaymentEvent`,
   `lib/payment-history.ts`). A refund made in the Stripe Dashboard appears there too. The charge stays `PAID`, so it isn't
   owed again, and shows as "Refunded" or "Paid · $100 refunded".

Online rent all goes to the site's one Stripe account, so only companies with
`onlinePayments` have it. New companies don't: their managers mark rent as paid by hand.

## Plans and billing

| Plan | Units | How a company gets it |
|---|---|---|
| Free trial | No limit | Every new company, for 30 days, without a card |
| Free | Up to 3 | When the trial or a subscription ends with 3 units or fewer |
| Paid | No limit; the first 3 are free, the rest cost an amount each per month | The owner subscribes on the Billing page |
| Read-only | No adding or editing | When the trial or a subscription ends with more than 3 units |
| Internal | No limit, never billed | Only ProHome Management. Set by the migration; the database refuses to change it |

- In a read-only company nothing is deleted and tenants notice no difference. Managers can still see everything, mark
  rent as paid, end leases, handle maintenance requests and contractors, remove managers, and archive or delete units. It ends when the
  owner subscribes or the company is down to 3 units. `lib/read-only.test.ts` lists what works and what doesn't.
- What can't be saved is turned off on the page (`components/locked.tsx`): in a read-only company forms and buttons that add
  or edit, and at 3 units on the Free plan adding and restoring units. The server checks again, and that is what counts.
- Units with a history can't be deleted, but can be archived: they keep their history and don't count.
- The daily `send-reminders` job emails owners 7 and 2 days before a trial ends (day 23 and 28), ends trials, and
  corrects anything Stripe missed. A trial that ended also counts at once when someone opens a page.
- Stripe is told about every change in the number of units, and charges or credits part of a month on the next invoice.
  Every message from Stripe makes the app read the subscription again, so their order doesn't matter.
- Subscribing during the trial isn't charged before it ends. Cancelling works from the end of the paid period. While
  Stripe retries a failed payment the company keeps the Paid plan. Billing is paused while a company is disabled.
- Admins see each company's plan on the Companies page and can change when its trial ends.

Setting it up in Stripe (test mode first):

1. Product catalog: a product "PropManager Paid" with a recurring, **monthly** price, pricing model **tiered, graduated**:
   units 1 to 3 at $0 per unit, unit 4 and up at the price per unit, no flat fees. Usage is **not** metered. The app
   refuses to start a subscription with any other kind of price. Its id is `STRIPE_BILLING_PRICE_ID`.
2. Settings > Billing > Customer portal: allow changing payment methods and billing details, seeing invoices, and
   cancelling **at the end of the billing period**. Turn off switching plans and changing quantities. Save it once, or
   the portal doesn't open.
3. Developers > Webhooks: `https://YOUR-DOMAIN/api/webhooks/stripe-billing` with `checkout.session.completed`,
   `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`
   and `invoice.payment_failed`. Its signing secret is `STRIPE_BILLING_WEBHOOK_SECRET`.
4. Settings > Billing > Subscriptions and emails: retry failed payments for about 2 weeks, then **cancel the
   subscription**. Email customers about failed payments.
5. Settings > Payments > Checkout: limit customers to one subscription.

Going from test to live mode means making all of this again in live mode and changing the three variables. Subscriptions
made in test mode then no longer count, so those companies are treated as not subscribed.

## Terms and Privacy Policy

`/terms` and `/privacy` are linked in the footer of every page, and signing up requires agreeing to them. Both are marked as
drafts. Before opening sign-up:

1. Fill in the business name, contact email, mailing address and governing state in `lib/legal.ts`.
2. Have a lawyer review both pages, and change `LEGAL_UPDATED` when a text changes. The history keeps that date with each sign-up.
3. Set `LEGAL_DRAFT` to `false`. A test fails if a placeholder is left.

They describe what the app does, so a change to plans, data, or outside services may need a change there too.

## Contractors and visits

- Each company has its own contractors, shared by its managers. Someone with past jobs is hidden when removed, not deleted.
- A request is Open, Assigned (to a contractor or in-house), Scheduled (with a visit) or Completed. The database keeps the
  older OPEN, IN_PROGRESS and RESOLVED; `lib/visits.ts` works the rest out from the visit. Requests that were in
  progress before this count as assigned in-house.
- Visit times are at the property's local time, stored as they were typed.
- The tenant is emailed when a visit is set, changed or cancelled. The contractor is emailed a link (`/job`) that needs
  no account. It works until the job is done, at most 14 days after the visit, or 30 days without one. A newer link, another
  assignment, a new contractor email or a disabled company ends it. Only its hash is stored.
- A contractor whose visit is cancelled, or whose job goes to someone else, is emailed that the visit is cancelled, with
  only the address and the time. Someone who keeps the job keeps the link. Without a visit there is no email.
- The managers who worked on a request are emailed when the contractor confirms the visit or marks the job as done. If
  none of them can see it any more, the owner is.
- Contractor photos (5 per request, 5 MB each) are made smaller in the browser, because Vercel takes at most about 4.5 MB per
  request, and again on the server, which also removes the location. They are in the private Blob store.
- "Find nearby" is a plain link to Google Maps with the trade and the property's address. It needs no key.
- Managers see the history of a request and a contractor on their pages. Admins don't.
- All of this works in a read-only company.

## Companies

- Admins add and rename companies on the admin Companies page, and choose the company when
  they add a manager. A manager recorded there as the owner always has all of the company's properties.
- Every manager and tenant account, and every property, belongs to one company for good.
  Units, leases, payments and requests get their company from the property. The database
  refuses to change it, and refuses a lease between two companies.
- The owner invites and removes managers on the Team page. Admins can do it for any company, from the Companies page.
  An invitation is an emailed link that works once, for 7 days. They choose a password when they
  accept, which makes the account, in that company only.
- A removed manager is signed out at once and can't sign in. Their account is kept and marked "Removed". The owner
  can invite them again, and an admin can enable the account. An account an admin disabled can't be reopened by the owner.
- An email can only have one account, so nobody can be in two companies.
- An admin can disable a company. Its managers can't sign in, its tenants can look but not
  pay online or send requests, and rent charges and reminder emails stop. Leases still end on
  their end date. Nothing is deleted. Enabling it adds the current month's rent if it was skipped, not earlier months.
- Which admin added, renamed, disabled or enabled a company, or changed its owner, is kept in the history.
- Admins are above all companies. They see names and counts, not leases or payments.

## Security notes

- Every Server Action and API route checks permissions itself, not just
  middleware.
- Password sign-in allows 5 failures per email and address (30 per address)
  every 15 minutes. The limits and the Turnstile check run on the server, so
  skipping the form doesn't skip them.
- Sign-in replies are the same whether or not an email has an account. Someone whose account is
  turned off is told so by email when they ask for a link, or on the page after the right password.
- Admins and managers need a second step after the password or emailed link: a passkey
  (the device's fingerprint, face or PIN), a code from an authenticator app, or a one-time
  recovery code. Tenants can turn this on for themselves on the Security page. Until the second step
  is done the session has the role `TWO_STEP_PENDING`, which every check for a real role refuses.
- Passkeys are checked on the server: the address, the signature, that the device checked the
  person, and a challenge that works once. Only public keys are stored.
- Adding or removing a device or app, making new recovery codes and turning two-step login off ask for
  the second step again. The last way to confirm can't be removed.
- An admin can reset the two-step login of a manager or tenant. It ends their sessions and is kept in the history.
- On the live site, `*.vercel.app` addresses redirect to `NEXT_PUBLIC_APP_URL`, because passkeys only work
  there. The Stripe webhook and scheduled jobs are left out, since they don't follow redirects.
- Tenants are invited by email (`/join`, `lib/tenant-invites.ts`): the link works once, for 7 days, and lets them fill in
  their name and phone and choose a password. Until then `User.email` is empty and the address is only in `TenantInvitation`,
  so nobody can sign in, and an address that already has an account looks the same to the manager. They can have a
  lease and charges before they accept. Emails about those go to the invited address until the invitation is cancelled.
  Use `lib/tenant-contact.ts` for a tenant's name and address, never `user.name` and `user.email` directly.
- A tenant without an email address can be added without inviting them. They have no login, and managers record their payments.
- Everyone can change their password on the Security page. It needs the current
  one and ends all their other sessions. Managers who joined by invitation before that asked for
  a password can set their first one there without it. "Forgot password?" emails a one-time
  link instead. That, and a manager's reset, end all of the person's sessions.
- Account status is checked on every request, so disabling an account ends its
  sessions at once. Admins see accounts and property names, not leases or payments.
- Which company a manager belongs to is read from the database on every request. If it
  can't be read, access is refused.
- A manager can be limited to certain properties of their company. Queries made for a manager use the
  filters from `requireManagerFilters`, which also decide which tenants they see. A
  limited manager can't change a tenant who leases at someone else's property.
- A manager can share a property they have with another active manager in their company. It is
  recorded in the account history. The manager who created the property, or an admin,
  can remove it again. Admins can set the creator on the admin Properties page.
- Maintenance photos are private. `/api/photos/[id]` serves them after checking that the
  visitor manages the property or sent the request.
- Payment amounts always come from the database, never from the client.
- Card details never touch this server (Stripe-hosted checkout).

## Deployment

1. Create a hosted PostgreSQL database. Use its pooled URL for the app and
   its direct URL for migrations.
2. Import the repo into Vercel and set the environment variables above.
3. Add a Vercel Blob store with **private** access for photo uploads, and connect it with
   the environment variable prefix `PRIVATE_BLOB` and a read-write token.
4. Create a live Stripe webhook at `https://YOUR-DOMAIN/api/webhooks/stripe`
   subscribed to `checkout.session.completed`,
   `checkout.session.async_payment_succeeded`,
   `checkout.session.async_payment_failed`, `checkout.session.expired`,
   `refund.created` and `refund.failed`.
   Under Settings > Payment methods, turn on **Cards** and **ACH Direct Debit** (US bank
   account). Rent checkout offers only these two, and only while they are on there.
5. In GitHub, create a `production` environment with a
   `PRODUCTION_DATABASE_URL` secret (direct connection string). The
   `Migrate production database` workflow uses it after CI passes on `main`.

## Contributing

1. `git switch -c feature/short-description`
2. Small, focused commits
3. Open a pull request and wait for CI to pass

## License

Add a `LICENSE` file (for example MIT) before sharing the code publicly.

Deployed on Vercel.
