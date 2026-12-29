# 0012: Stripe Connect for organization payments and the application fee

- **Status:** Accepted
- **Gate:** `gate:technology`
- **Issue:** #57
- **Date:** 2026-10-09 (Stripe docs, Stripe pricing pages, the npm registry, and GitHub releases checked 2026-10-09; merging the PR is the owner's acceptance). Revised the same day for the owner's greater-of fee decision.
- **Amended:** 2026-12-06, by #1027: a third fee variable, `APPLICATION_FEE_SHOWN_TO_PAYER`; test values where the variables are unset on `IS_TEST` and preview deployments, and an error everywhere else; and a production deploy check of all three values. See "Amendment: fee settings (2026-12-06)" at the end. Where "Consequences" disagrees with the amendment, the amendment applies.
- **Amended:** 2026-12-27: payment code may merge before the sandbox scratch test, which must pass before the first production release with payments ("Amendment: sandbox test before production").
- **Amended:** 2026-12-27: staging runs on the fake gateway, marked as a simulation ("Amendment: simulated payments on staging"). Where Decision 7 or Recommendation row 7 disagrees with the amendment, the amendment applies.
- **Amended:** 2026-12-27, by #1031: a Checkout Session expires 35 minutes after its payment is reserved; a scheduled Checkout check writes beside the webhook events; an event for a payment with no stored session id is rejected; and the fake gateway returns the `success_url` with no `session_id`. See "Amendment: Checkout expiry and check (2026-12-27)" at the end. Where Decisions 2, 5, 6, or 7 disagree with the amendment, the amendment applies.
- **Amended:** 2026-12-27, by #1133: a Checkout started on staging finishes by itself, as paid. See "Amendment: a simulated Checkout finishes on staging (2026-12-27)" at the end. Where Decision 7 or the earlier amendments disagree with it, it applies.
- **Amended:** 2026-12-27, by #1035: a billed fee is recorded with no Stripe call, and the monthly run makes one invoice item for each season and reason. See "Amendment: one invoice item per season and reason (2026-12-27)" at the end. Where Decisions 3 or 5, "Application fee calculation", or "Fee rules mapped to Stripe objects" disagree with the amendment, the amendment applies.
- **Amended:** 2026-12-27, by #1036: a removed player's paid place passes to another player until the season's start date, while leagues have no schedule. See "Amendment: place reuse before the season starts (2026-12-27)" at the end. Where "Fee rules mapped to Stripe objects" disagrees with the amendment, the amendment applies.
- **Amended:** 2026-12-27, by #1038: a refund or a dispute is stored in fields beside a payment that stays `paid`, and the Connect route also takes `charge.dispute.updated`. See "Amendment: refunds and disputes beside a paid payment (2026-12-27)" at the end. Where Decision 5 or "Fee rules mapped to Stripe objects" disagrees with the amendment, the amendment applies.
- **Amended:** 2026-12-27, by #1037: an offline payment is a row of its own, final, and billed when it is recorded. See "Amendment: offline payments (2026-12-27)" at the end. Where Decision 3, "Fee rules mapped to Stripe objects", or the fee table disagrees with the amendment, the amendment applies.
- **Amended:** 2026-12-27, by #1039: the monthly run attaches each invoice item to a draft invoice it has already created, and a run that stops anywhere resumes from the stored ids. See "Amendment: the monthly run (2026-12-27)" at the end. Where Decisions 3 or 5, "Fee rules mapped to Stripe objects", or Recommendation row 3 disagree with the amendment, the amendment applies.
- **Amended:** 2026-12-27, by #1044: the parent of a payment and of its fee records is a season or a tournament. See "Amendment: a season or a tournament (2026-12-27)" at the end. Where "one invoice item per season and reason" or "Fee rules mapped to Stripe objects" disagrees with the amendment, the amendment applies.
- **Amended:** 2026-12-27, by #1045: every tournament roster entry carries the fee, and a paid place in a tournament passes on only until its first game is made. See "Amendment: place reuse in a tournament (2026-12-27)" at the end. Where "place reuse before the season starts" or "a season or a tournament" disagrees with the amendment, the amendment applies.
- **Amended:** 2026-12-27, by #1155: an offline payment's parent is a season or a tournament. See "Amendment: offline payments of a tournament (2026-12-27)" at the end. Where "a season or a tournament" disagrees with the amendment, the amendment applies.
- **Amended:** 2026-12-27, by #1046: a camp or training registration can be a payment's parent, and that payment is its fee record. See "Amendment: a registration as a payment's parent (2026-12-27)" at the end. Where "a season or a tournament" or "Fee rules mapped to Stripe objects" disagrees with the amendment, the amendment applies.
- **Amended:** 2026-12-28, by #1047: what a person paid for single training classes comes off the price of the series that replaces them. See "Amendment: a class credit (2026-12-28)" at the end. Where "a registration as a payment's parent" disagrees with the amendment, the amendment applies.
- **Amended:** 2026-12-28, by #1159: an hourly check reads Stripe before it marks a bill past due, and a processing bank payment is not past due. See "Amendment: past-due bills (2026-12-28)" at the end. Where Decision 3's table or "the monthly run" disagrees with the amendment, the amendment applies.
- **Amended:** 2026-12-28, by #1040: a past-due bill pauses tournaments as it pauses seasons, and the owner can clear an uncollectible bill. See "Amendment: a past-due bill pauses billed additions (2026-12-28)" at the end. Where Decision 3's table disagrees with the amendment, the amendment applies.
- **Amended:** 2026-12-28, by #366: a camp or a training program can be a billed fee's parent, and a class's floor is not collected again by the series that replaces it. See "Amendment: free camp and training registrations (2026-12-28)" at the end. Where "a season or a tournament", "a registration as a payment's parent", or "a class credit" disagrees with the amendment, the amendment applies.
- **Amended:** 2026-12-28, by #1163: an offline payment's parent can be a camp or training registration. See "Amendment: offline payments of a registration (2026-12-28)" at the end. Where "offline payments of a tournament", "a registration as a payment's parent", "a class credit", or "free camp and training registrations" disagrees with the amendment, the amendment applies.
- **Amended:** 2026-12-28, by #1034: a free agent's payment comes before their team and roster entry, and moves with them. See "Amendment: a free agent's payment (2026-12-28)" at the end. Where "Fee rules mapped to Stripe objects", "a season or a tournament", or "place reuse before the season starts" disagrees with the amendment, the amendment applies.
- **Amended:** 2026-12-28, by #1162: an offline payment can name a free agent before a roster entry exists. See "Amendment: offline payments of a free agent (2026-12-28)" at the end. Where "offline payments" or "a free agent's payment" disagrees with the amendment, the amendment applies.
- **Amended:** 2026-12-28, by #1072: an organization can owe at most $100.00 in billed fees until it pays its first platform bill. See "Amendment: a cap before the first paid bill (2026-12-28)" at the end. Where Decision 3's table, Decision 6, "a past-due bill pauses billed additions", or "limits on new organizations and accounts" disagrees with the amendment, the amendment applies.
- **Amended:** 2026-12-28, by #1041: a call to close a restricted account's Checkout has a key of its own for each closing and each try. See "Amendment: closing the Checkouts of a restricted account (2026-12-28)" at the end. Where Decision 5 disagrees with the amendment, the amendment applies.
- **Amended:** 2026-12-28, by #1160: a disconnected account's row stays beside the one that replaces it, its fees are closed onto a bill of their own, and the owner settles a payment Stripe can no longer confirm. See "Amendment: a disconnected account (2026-12-28)" at the end. Where Decision 3, 5, or 6, "the monthly run", or "limits on new organizations and accounts" disagrees with the amendment, the amendment applies.
- **Amended:** 2026-12-28, by #1063: `owner_review` and `rejected_mismatch` events reach the owner in a daily email. See "Amendment: the owner's daily email (2026-12-28)" at the end. Where Decision 5 disagrees with the amendment, the amendment applies.
- **Amended:** 2026-12-28, by #1073: a season's paid places pass on only until the earlier of its start date and its earliest published game date. See "Amendment: place reuse cutoff (2026-12-28)" at the end. Where "place reuse before the season starts" or "place reuse in a tournament" disagrees with the amendment about a season, the amendment applies.
- **Amended:** 2026-12-29, by #1228: only an organization's owners start onboarding and get the link that pays a platform bill. See "Amendment: owners connect Stripe and pay (2026-12-29)" at the end. Where this ADR gives either to an org admin, the amendment applies.

## Context

ADR 0001 accepts Stripe, but neither it nor `docs/conventions/stripe.md` covers Stripe Connect. The owner decided that each organization connects its own Stripe account, players pay the organization, and the platform takes an application fee that cannot be avoided by under-registering players ([requirements, Payments](../product/requirements.md#payments), recorded by #68). This ADR decides how that works on Stripe, how Convex talks to Stripe, how webhooks are handled, and how payments are tested without secrets.

On this PR the owner asked whether an organization could still list one player when two or more play ([comment](https://github.com/jasonbryan/omni-league/pull/74#issuecomment-6085088864)). The owner then decided the fee amount (2026-10-09, chat): "Hybrid: % of payment, per-player floor". The fee is the greater of a percentage of each registration payment and a per-player floor. "Application fee calculation" below maps this to Stripe; the requirements and glossary are updated in this PR to match.

It covers the eight decision items of #57:

1. Connected account type
2. Charge type and application fee mechanics
3. Billing the organization's connected account when no player payment carries the fee
4. Stripe client and Stripe CLI
5. Webhooks, failure states, and idempotency
6. Tenancy and authorization
7. Test mode, CI, and per-deployment keys
8. Changes to `docs/conventions/stripe.md` (made in this PR)

### Constraints

| Source                                                                                                          | Constraint used here                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Requirements, Payments](../product/requirements.md#payments) (owner, 2026-10-09)                               | Fee is the greater of a percentage of each registration payment and a per-player floor; the floor applies to every roster entry whatever the pricing; everyone who plays is rostered; minimum roster size per sport format; a team is confirmed only when its roster meets the minimum and every entry's fee is paid; a team payment's floor counts the larger of roster size and minimum; late additions pay before they are active; rosters are visible to opponents. |
| [Requirements, Free seasons and offline payments](../product/requirements.md#free-seasons-and-offline-payments) | The fee applies in free seasons and to offline payments. When no player payment carries the fee, the platform bills the organization's connected account ("Yes, org is invoiced").                                                                                                                                                                                                                                                                                      |
| [Requirements, Organizations and staff](../product/requirements.md#organizations-and-staff)                     | The organization is the access boundary. Org admins manage everything in their organization; league organizers only their assigned leagues.                                                                                                                                                                                                                                                                                                                             |
| AGENTS.md, Secrets; [Stripe conventions](../conventions/stripe.md)                                              | Agents use test keys only. Live keys, live webhook endpoints, and live configuration are the owner's, through `gate:production`. Prices come from the server. Stripe-hosted surfaces only. Webhooks are verified, idempotent, and the source of truth.                                                                                                                                                                                                                  |
| [ADR 0005](0005-e2e-and-accessibility-testing.md), [ADR 0009](0009-ci-pipeline.md)                              | E2E runs on the anonymous local Convex backend with no secrets. Test-only functions are internal and guarded by `IS_TEST`. No `ci` step may call Stripe.                                                                                                                                                                                                                                                                                                                |
| [ADR 0010](0010-hosting-and-deployment.md), [hosting](../process/hosting.md)                                    | Each preview (`pr-<n>`) and staging (`main`) is a Convex preview deployment that is deleted and recreated on every push or merge, so its `*.convex.site` URL is new each time. Previews and staging share one set of Convex default preview variables. Budget: about $25/month for hosting and Convex.                                                                                                                                                                  |
| [ADR 0003](0003-package-manager-and-node.md)                                                                    | Fail-closed `allowScripts`; minimum release age 3 days; no standing exclusions.                                                                                                                                                                                                                                                                                                                                                                                         |
| [ADR 0011](0011-transactional-email.md)                                                                         | Pattern reused: a webhook route that returns 404 when its secret is unset, a deploy check on variable names, and an `IS_TEST`-only test path.                                                                                                                                                                                                                                                                                                                           |

### Stripe facts that shape the decision (checked 2026-10-09)

| Fact                                                                                                                                                                                                                                                                                                                                                                                        | Source                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Standard, Express, and Custom account types are marked **deprecated** for new platforms. Stripe recommends the Accounts v2 API, or Accounts v1 with controller properties where v2 lacks a feature.                                                                                                                                                                                         | [Connected account types](https://docs.stripe.com/connect/accounts)                                                                                            |
| "The Accounts v2 API is GA for Connect users." A v2 `Account` takes configurations: `merchant` (accept payments), `customer` (the platform can bill it), `recipient` (receive transfers). v1 endpoints accept a v2 account id.                                                                                                                                                              | [Accounts v2](https://docs.stripe.com/connect/accounts-v2), [Accounts as customers](https://docs.stripe.com/accounts-v2/use-accounts-as-customers)             |
| `defaults.responsibilities.fees_collector` and `losses_collector` (`stripe` or `application`) are set once, when the merchant configuration is added, and cannot be changed. `losses_collector: application` requires `fees_collector: application`. KYC is Stripe's unless losses are the platform's and `dashboard` is `none`.                                                            | [Configure connected accounts](https://docs.stripe.com/connect/accounts-v2/connected-account-configuration)                                                    |
| Stripe-owned pricing (connected accounts pay Stripe fees, carry their own negative balances, use direct charges): "Stripe doesn't charge your platform in this model." Connect pricing: no monthly active account fee and no payout fee. Platform-handled pricing: $2 per monthly active account, 0.25% + 25¢ per payout, account debits 1.5%.                                              | [SaaS platform](https://docs.stripe.com/connect/saas), [Connect pricing](https://stripe.com/connect/pricing)                                                   |
| `application_fee_amount` "must be positive and less than the amount of the charge. The application fee collected is capped at the captured amount of the charge." Application fees are not refunded on a refund unless `refund_application_fee=true` (whole fee on a full refund, proportional on a partial one). No Stripe fee on the application fee itself.                              | [Direct charges](https://docs.stripe.com/connect/direct-charges?platform=web&ui=stripe-hosted)                                                                 |
| Stripe's no-code Platform Pricing Tool is "only available for platforms responsible for paying Stripe fees", and a fee set on the PaymentIntent overrides it. Under 1A the platform does not pay Stripe fees, so the fee is computed by the platform's own code.                                                                                                                            | [Direct charges, collect fees](https://docs.stripe.com/connect/direct-charges?platform=web&ui=stripe-hosted)                                                   |
| Direct charges: the disputed amount is debited from the connected account; with `fees_collector: stripe` the connected account pays the dispute fee. US dispute fee $15, returned only if the dispute is won.                                                                                                                                                                               | [Connect disputes](https://docs.stripe.com/connect/disputes), [Stripe pricing](https://stripe.com/pricing)                                                     |
| Account debits "only supported for connected accounts where your platform is responsible for negative balances." Otherwise: "create a customer for each connected account and charge them using Stripe Billing."                                                                                                                                                                            | [Debit connected accounts](https://docs.stripe.com/connect/account-debits)                                                                                     |
| "Pay with Stripe balance" is a **preview**, Accounts v2 only, "only ... to charge subscription payments", and the balance must cover the full amount. 1% of volume.                                                                                                                                                                                                                         | [Pay with Stripe balance](https://docs.stripe.com/payments/pay-with-balance), [Connect pricing](https://stripe.com/connect/pricing)                            |
| Stripe Invoicing Starter: 0.4% per paid invoice. Stripe Billing pay-as-you-go: 0.7% of Billing volume, excluding one-off invoices. US cards 2.9% + 30¢; ACH Direct Debit 0.8%, capped at $5.                                                                                                                                                                                                | [Invoicing pricing](https://stripe.com/invoicing/pricing), [Billing pricing](https://stripe.com/billing/pricing), [Stripe pricing](https://stripe.com/pricing) |
| Connect webhooks have two scopes: **Your account** and **Connected accounts**, each its own endpoint and signing secret. Connected-account events carry a top-level `account`. Direct-charge events and v1 `account.updated` for v2 accounts arrive in the Connected accounts scope. A production Connect endpoint "receive[s] both live and test webhooks", so `livemode` must be checked. | [Connect webhooks](https://docs.stripe.com/connect/webhooks), [Webhooks](https://docs.stripe.com/webhooks)                                                     |
| At most **16 event destinations** per account. Live retries for up to 3 days; sandbox retries three times over a few hours. Ordering is not guaranteed. Duplicates happen; dedupe by event id. Signature: HMAC-SHA256 of `t.payload`, `v1` scheme only, default tolerance 5 minutes, constant-time compare, raw body.                                                                       | [Webhooks](https://docs.stripe.com/webhooks)                                                                                                                   |
| v1 idempotency keys: up to 255 characters, pruned after at least 24 hours, parameters compared, the first result (including a 500) replayed. v2: 30 days, scoped per account, failed requests re-executed.                                                                                                                                                                                  | [Idempotent requests](https://docs.stripe.com/api/idempotent_requests), [API v2 overview](https://docs.stripe.com/api-v2-overview)                             |
| General sandboxes: up to five per account, isolated settings, full v2 API support, test keys. The test mode sandbox only partly supports v2. Sandbox Connect platforms cannot connect to accounts in other sandboxes.                                                                                                                                                                       | [Testing use cases](https://docs.stripe.com/testing-use-cases), [Sandboxes](https://docs.stripe.com/sandboxes)                                                 |
| Checkout `expires_at`: 30 minutes to 24 hours (default 24 hours). Minimum charge 0.50 USD.                                                                                                                                                                                                                                                                                                  | [Create a Checkout Session](https://docs.stripe.com/api/checkout/sessions/create), [Currencies](https://docs.stripe.com/currencies)                            |
| `stripe` (npm) **23.0.0**, MIT, published 2026-10-01, pins API version `2026-09-30.endive`, no dependencies, no install script, ships a `worker` build (fetch + SubtleCrypto).                                                                                                                                                                                                              | npm registry; package `CHANGELOG.md`                                                                                                                           |
| Stripe CLI **1.53.0** (2026-09-30; 1.53.1 on 2026-10-07 is inside the 3-day release age). Binary licence Apache-2.0 ([repo](https://github.com/stripe/stripe-cli)); npm wrapper `@stripe/cli` MIT with a `postinstall` script.                                                                                                                                                              | npm registry, GitHub releases                                                                                                                                  |

### Assumptions on questions still open for the owner

These are [requirements, Open](../product/requirements.md#open) 3 to 6. The ADR does not decide them. Each assumption is isolated so the answer changes one value or one branch, not the design.

| Open question                             | Assumption used here                                                                                                                                                                                                                      | What changes with the answer                                                                                                                                                                                                             |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **3. Fee percentage**                     | An integer in basis points, `APPLICATION_FEE_PERCENT_BPS` (500 = 5%), read on the server and copied onto each season when it is published, so a later change never alters an open season. No value is assumed; examples use placeholders. | The value only.                                                                                                                                                                                                                          |
| **4. Per-player floor**                   | An integer in cents, `APPLICATION_FEE_FLOOR_CENTS`, handled the same way.                                                                                                                                                                 | The value only. The floor also sets the lowest prices a season may have (pricing guard below).                                                                                                                                           |
| **5. Fee shown to the payer** or absorbed | **Absorbed:** the Checkout amount is the organization's price; the fee comes out of it.                                                                                                                                                   | If shown: Checkout gets a second line item, "Platform fee", and the amount becomes price + fee. The percentage is still taken of the organization's price, not of price + fee, so the fee never depends on itself. No other change.      |
| **6. Fee on refunds and lost disputes**   | **Kept:** refunds the platform makes send `refund_application_fee=false`; no fee refund on a lost dispute.                                                                                                                                | If returned: refunds send `refund_application_fee=true`, a lost dispute triggers an application fee refund, and the fee is recalculated on what remains, with any floor still owed billed (see "Refunds and disputes under greater-of"). |

Other assumptions the merge confirms (none of them is in the requirements, and each can be changed on review):

- **US organizations and USD** at launch. The platform account and every connected account are US; prices are USD.
- **Unpaid platform bill policy**, **roster removal after payment**, and **late additions under team-only pricing**, as stated under Decision 3 and "Fee rules mapped to Stripe objects".
- **How greater-of is applied:** per Checkout session; on an offline payment, the percentage is taken of the season's listed price; rounding half up to the cent. All under "Application fee calculation".

## Options and decisions

### Decision 1: connected account configuration

#### Option 1A: Accounts v2, `dashboard: full`, Stripe collects fees and carries losses (recommended)

- A v2 `Account` per organization with the `merchant` configuration (`card_payments` requested) and the `customer` configuration (so the platform can invoice it, Decision 3).
- `dashboard: "full"`, `defaults.responsibilities.fees_collector: "stripe"`, `losses_collector: "stripe"`, `defaults.currency: "usd"`. Requirements collection is then Stripe's.
- This is the configuration behind Stripe-owned pricing: **no Connect fee to the platform**, no monthly active account fee, no payout fee.
- The organization pays Stripe's processing fee (2.9% + 30¢ per US card charge) and carries its own refunds, disputes, and negative balances.
- Onboarding is Stripe-hosted: a v2 Account Link (`use_case.type: account_onboarding`, `collection_options.fields: eventually_due`), single-use, expiring within minutes. The organization manages payouts, refunds, and disputes in the full Stripe Dashboard; the app builds none of that.
- Cons: the organization sees a Stripe account, not a white-labelled one. The platform cannot debit the account (account debits need platform loss liability). An organization with the full Dashboard can refund players and disconnect from the platform on its own; both are handled under Decision 5.

#### Option 1B: Accounts v1 with controller properties, same responsibilities

- `controller.fees.payer: account`, `controller.losses.payments: stripe`, `controller.stripe_dashboard.type: full`. Same money flow and cost as 1A.
- Cons: billing the organization needs a separate `Customer` object and a map from account id to customer id ("If you use the Accounts v1 API, you can't pass an Account ID to an endpoint that expects a Customer ID"). Stripe calls v1 the limited option and discourages running both.

#### Option 1C: platform-controlled accounts (`dashboard: express` or `none`, platform carries losses)

- Enables destination charges and account debits.
- Cons: the platform carries every organization's negative balances and dispute losses; Stripe holds a reserve on the platform's balance when a connected account goes negative. Connect fees apply: $2 per monthly active account plus 0.25% + 25¢ per payout. Twenty active organizations cost $40 a month before any payout fee, which on its own is above the whole $25 hosting budget, with no revenue offset beyond the application fee. With `dashboard: none` the platform must build payout, refund, and dispute screens.

#### Option 1D: legacy Standard accounts through OAuth

- Lets organizations that already have a Stripe account connect it.
- Cons: deprecated for new platforms. v2 onboarding already offers networked onboarding, which reuses details from an owner's other Stripe accounts.

**Decision 1: Option 1A.** It costs the platform nothing per account, leaves loss liability with Stripe and the organization, needs no payout or dispute UI, and is the only option that gives the platform a billable customer on the same object (Decision 3).

### Decision 2: charge type and application fee mechanics

#### Option 2A: direct charges through Stripe Checkout with `payment_intent_data.application_fee_amount` (recommended)

- The server creates a Checkout Session **on the connected account** (`Stripe-Account` header), `mode: payment`, `ui_mode: hosted_page`, with the line items, `payment_intent_data.application_fee_amount`, `client_reference_id` and `metadata.paymentId` set to the system's `payments` record id, `metadata.organizationId`, and `expires_at` = now + 30 minutes (the minimum, which bounds slot reservations below).
- The organization is the merchant of record; Checkout shows its branding; the player's statement shows the organization.
- Stripe deducts its processing fee and the application fee from the payment. Example with the fee absorbed and placeholder rates (5%, $1.00 floor; not decided): a $50.00 player price carries max($2.50, $1.00) = $2.50 and nets the organization $50.00 − $1.75 (2.9% + 30¢) − $2.50 = $45.75.
- Stripe recommends direct charges for full-Dashboard accounts and for SaaS platforms.
- Cons: payment objects live on the connected account, so every read uses `Stripe-Account`. The organization can refund from its Dashboard without the platform's involvement (handled by `charge.refunded`).

#### Option 2B: destination charges with `on_behalf_of`

- The charge is on the platform with `transfer_data.destination`; the platform pays Stripe fees and carries refunds and disputes.
- Cons: requires the platform to carry losses (Option 1C) and the `recipient` configuration; Stripe advises against Stripe-liable accounts with destination charges. Same cost problem as 1C.

#### Option 2C: separate charges and transfers

- One platform charge split across several accounts.
- Cons: same liability and cost as 2B, and every transfer and reversal is the platform's code. No payment in this product goes to more than one organization.

**Decision 2: Option 2A.** It matches 1A, costs the platform nothing, and leaves refunds and disputes with the organization.

**Who pays what (2A with 1A):**

| Cost                               | Paid by                                                   |
| ---------------------------------- | --------------------------------------------------------- |
| Card processing (2.9% + 30¢ US)    | Organization, deducted from the payment                   |
| Application fee (greater-of)       | Organization, deducted from the payment, to the platform  |
| Refunds                            | Organization's balance (fee kept, per assumption 6)       |
| Dispute amount and $15 dispute fee | Organization's balance; Stripe carries a negative balance |
| Connect platform fees              | None                                                      |

### Decision 3: billing the connected account when no payment carries the fee

The owner decided the organization is billed (free seasons, offline payments, and any roster entry whose fee no player payment carries). This decision is how.

#### Option 3A: one-off Stripe invoices to the organization's customer-configured account (recommended)

- Each fee that no payment carries becomes a **pending invoice item** on the organization's v2 account (`customer_account`), created when the fee is billed (below), with idempotency key `invoice-item:<billedFeeId>`.
- A monthly Convex cron (the 1st, 06:00 UTC) creates and finalizes one invoice per organization with pending items: `collection_method: send_invoice`, `days_until_due: 14`, `pending_invoice_items_behavior: include`, payment methods card and US bank account (ACH). Stripe emails the hosted invoice link to the account's contact email. A total under $0.50 (Stripe's minimum) rolls to the next month.
- Cost to the platform: Invoicing 0.4% of each paid invoice plus processing on the invoice payment, because the platform is the merchant for its own invoice: card 2.9% + 30¢, or ACH 0.8% (cap $5). Example: 40 billed entries at a $1.00 floor (placeholder) is a $40.00 invoice: $0.16 + $1.46 by card ($1.62, 4.1%), or $0.16 + $0.32 by ACH ($0.48, 1.2%).
- Works whatever the organization's balance, including organizations that only run free seasons and have no balance at all.
- Cons: collection depends on the organization paying; unpaid bills need a policy (below). The platform pays processing on its own invoices (the percentage and floor, Open 3 and 4, can account for this).

#### Option 3B: account debits

- Pulls the fee from the connected account's Stripe balance (`POST /v1/charges` with `source=<account>`).
- Cons: only for accounts whose losses the platform carries, so it forces Option 1C with its Connect fees; 1.5% of debit volume; listed "Not available" under Stripe-owned pricing. An organization with only free seasons has no balance to debit.

#### Option 3C: netting against the organization's next player payment

- Adds unbilled fees to the next Checkout's `application_fee_amount`.
- Cons: never collects from an organization with no further online payments (free-only or offline-only organizations, which are the cases this decision exists for); capped below each charge; makes one player's payment carry other players' fees, which complicates refunds and reporting.

#### Option 3D: a Billing subscription with usage-based pricing, paid from the Stripe balance

- Monthly subscription; billed entries reported as usage; "Pay with Stripe balance" as the payment method.
- Cons: Pay with Stripe balance is a preview, subscriptions only, and fails unless the balance covers the whole amount; organizations with only free seasons have no balance. Costs 0.7% (Billing) plus 1%. Revisit if it becomes generally available and the owner wants automatic collection.

**Decision 3: Option 3A.**

**When a fee is billed** (it becomes a `billedFees` record and a pending invoice item at that moment; amounts from "Application fee calculation"):

- A roster entry is added to a team in a **free season** (zero team and player price): the floor.
- An organizer **marks a team or a roster entry paid offline**: the greater-of on the season's listed price.
- A late addition under **team-only pricing** (no player price; see the rules below): the floor.
- The **shortfall** of a payment whose fee Stripe cannot carry in full (see "Never above the charge").
- If the owner answers Open 6 with "returned": a **refund top-up** when a refund or lost dispute leaves less than the fee still owed.

**Effect on team confirmation:** a **billed** fee counts as paid for rule 4 at once, so free-season and offline teams are confirmed without waiting for the monthly invoice.

**Unpaid bill (proposed; the merge confirms):**

| State                     | Trigger                                                                              | Effect                                                                                                                                                                                                                                                                      |
| ------------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `open`                    | `invoice.finalized`                                                                  | Org admins see the amount and the hosted invoice link. No restriction.                                                                                                                                                                                                      |
| `past_due`                | A daily cron finds an `open` bill past its due date (no Dashboard automation needed) | The organization cannot publish a new season, mark an offline payment, or add a roster entry whose fee would be billed (free-season joins and team-only late additions). Player Checkout payments continue, since they carry their own fee. Confirmed teams stay confirmed. |
| `paid`                    | `invoice.paid`                                                                       | Restrictions lifted at once.                                                                                                                                                                                                                                                |
| `uncollectible` or `void` | `invoice.marked_uncollectible`, `invoice.voided` (owner action in the Dashboard)     | Recorded. `uncollectible` keeps the `past_due` restrictions until the owner clears them; `void` lifts them.                                                                                                                                                                 |
| Payment attempt failed    | `invoice.payment_failed`                                                             | Recorded; the bill stays `open` or `past_due`. Org admins are shown the hosted link again.                                                                                                                                                                                  |

No player loses an active roster entry because of the organization's bill. The cost is that players in a past-due organization's free season cannot join until the bill is paid.

### Application fee calculation

Owner decision, 2026-10-09 (chat): "Hybrid: % of payment, per-player floor". The fee is the greater of a percentage of the payment and a per-player floor for the roster entries the payment pays for.

**One pure helper,** `convex/payments/fee.ts`, computes every fee on the server: each Checkout session's `application_fee_amount` and each billed fee. It uses integer cents and no floating point. No other code computes a fee, and no fee input comes from the client.

```text
inputs (integers)
  base        the organization's price on this payment, in cents:
              the Checkout amount while the fee is absorbed (Open 5), the season's listed price
              for an offline payment, 0 for a free-season entry or a team-only late addition
  bps         the season's percentage in basis points, copied at publish (Open 3)
  floorCents  the season's per-player floor in cents, copied at publish (Open 4)
  count       roster entries and prepaid slots this payment pays the floor for, for the first time
  amount      the charge Stripe takes: base, or base + fee if the fee is shown (Open 5); none if no Checkout

percentPart = floor((base × bps + 5000) / 10000)    rounded half up to the cent
floorPart   = floorCents × count
owed        = max(percentPart, floorPart)
carried     = min(owed, amount − 50)                application_fee_amount; 0 when there is no Checkout
shortfall   = owed − carried                        billed to the organization (Decision 3)
```

- **Rounding:** only the percentage part is rounded, once per payment, half up to the cent. The floor part is exact. A recorded fee never changes, and a platform bill's total is the sum of already-rounded items.
- **Never above the charge:** Stripe requires `application_fee_amount` to be positive and less than the charge, and caps collection at the captured amount. `carried` is at most `amount − 50`, so the organization keeps at least $0.50 of each charge before its processing fee. If `carried` is 0, the parameter is omitted. The rest of `owed` is the shortfall, which is billed. A Checkout is never created with a fee at or above its amount.
- **Pricing guard at publish:** a player price is 0 or at least `floorCents + 50`; a team price is 0 or at least `floorCents × minimum + 50`. The organizer sees these minimums in the pricing form. The checkout-time cap covers any case the guard misses, such as a very large roster or a high percentage.
- **Validation:** the helper throws if `bps` is outside 0 to 9999 (a 100% fee could never be carried) or any input is negative. Publishing a season with invalid copied values fails.
- **Stored on the payment:** `base`, `bps`, `floorCents`, `count`, `percentPart`, `floorPart`, `owed`, `carried`, and `shortfall`, so every fee can be recomputed from its record in tests and reconciliation.

**Where greater-of applies:**

| Option                            | How                                                                                | Pros                                                                                                                                                      | Cons                                                                                                                                                                                |
| --------------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Per Checkout session (chosen)** | Each payment's fee is the greater-of on that payment alone.                        | A fee depends only on its own payment, so refunds, disputes, and reconciliation map to one payment. Matches "a percentage of every registration payment". | Under split pricing a season's total can exceed the greater-of taken over the whole season, because the team payment carries the floor and each player payment adds its percentage. |
| Per team, cumulative              | Each payment's fee is the team's greater-of to date minus fees already taken.      | The team's total is exactly its greater-of.                                                                                                               | A fee depends on earlier payments; refunding an earlier payment changes later fees; many more states to test.                                                                       |
| Floor settled at season end       | Checkout takes the percentage only; a floor top-up is billed when the season ends. | Exact over the season.                                                                                                                                    | Moves the floor from Checkout, where it is collected with the payment, to a bill the organization can leave unpaid.                                                                 |

**Each case** (placeholder rates 5% and a $2.00 floor, not decided):

| Case                                                                                          | `base`                      | `count`                        | Fee                          | Where it goes            |
| --------------------------------------------------------------------------------------------- | --------------------------- | ------------------------------ | ---------------------------- | ------------------------ |
| Team payment, $200, 6 rostered, minimum 4                                                     | $200                        | 6                              | max($10.00, $12.00) = $12.00 | Checkout                 |
| Same team listing only 4 of the 6 who play                                                    | $200                        | 4                              | max($10.00, $8.00) = $10.00  | Checkout                 |
| Team payment, 2 accepted, minimum 4                                                           | team price                  | 4 (2 entries, 2 prepaid slots) | greater-of                   | Checkout                 |
| Split pricing: player payment for an entry the team payment already carried                   | player price                | 0                              | percentage only              | Checkout; omitted if 0   |
| Player payment for an entry not yet carried (per-player pricing, or beyond the prepaid slots) | player price                | 1                              | greater-of                   | Checkout                 |
| Late addition with a player price                                                             | player price                | 1                              | greater-of                   | `late_addition` Checkout |
| Late addition under team-only pricing                                                         | 0                           | 1                              | floor                        | Billed                   |
| Free-season entry                                                                             | 0                           | 1                              | floor                        | Billed                   |
| Offline payment of a team or an entry (proposed)                                              | listed team or player price | as the online payment          | greater-of                   | Billed                   |
| Fee above `amount − 50`                                                                       | as above                    | as above                       | `carried` on Checkout        | Shortfall billed         |

The first two rows answer the owner's question: listing fewer players than play saves at most the floor for each unlisted player, and nothing once the percentage part is the larger.

**Refunds and disputes under greater-of:**

- **Kept (assumption 6):** platform refunds send `refund_application_fee=false`, and a lost dispute returns no fee. The recorded fee does not change. An organization refunding from its own Dashboard does not return the application fee either; the platform records the refund.
- **If Open 6 is "returned":** platform refunds send `refund_application_fee=true`; Stripe returns the whole fee on a full refund and a proportional share on a partial one. A refund the organization makes from its Dashboard, and a lost dispute, are followed by an application fee refund from the platform (same proportion). The helper then recomputes `owed` with `base` = the amount still kept and `count` = this payment's entries still rostered. If the fee the platform still holds from the payment, plus any shortfall billed for it, is below the new `owed`, the difference is billed as a refund top-up. A refund therefore never takes a player who stays rostered below the floor.

**Monthly platform bill:** each billed fee is one pending invoice item with its final amount and a description naming the season and the reason (free season, offline payment, team-only late addition, shortfall, refund top-up). The invoice total is the sum of the items; no percentage or rounding is applied at invoice time. A total under $0.50 rolls to the next month (Decision 3).

### Fee rules mapped to Stripe objects

The floor for each roster entry is paid **exactly once**, by one of three things: a player or team **payment** (application fee on a Checkout direct charge), a **prepaid slot** of a team payment, or a **billed fee**. The percentage is taken on every payment. A sketch of the records (the slices fix the schema):

- `payments`: organization, season, team, payer, kind (`team`, `player`, `late_addition`), amount, the fee fields above, `entriesCarried`, `slotsCarried`, Checkout Session id, status (`pending`, `paid`, `failed`, `expired`, `refunded`, `partially_refunded`, `disputed`, `dispute_lost`).
- `feeAssessments`: one per roster entry (or prepaid slot), status `unassessed`, `reserved` (by a pending payment), `carried` (payment id), `prepaid_slot` (team payment id, no entry yet), `billed` (billed fee id).
- `billedFees`: organization, season, reason (`free_season`, `offline`, `team_only_late_addition`, `shortfall`, `refund_top_up`), the payment or roster entries it covers, amount, invoice item id, status (`pending`, `invoiced`, `collected`, `uncollectible`).
- `platformBills`: organization, Stripe invoice id, period, amount, status.
- `stripeEvents`: the processed-event store (Decision 5).

| Requirement rule                                                          | How it maps                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Greater of a percentage and a per-player floor                            | "Application fee calculation" above, per Checkout session.                                                                                                                                                                                              |
| 1. **Per rostered player**, whatever the pricing                          | Every roster entry gets a `feeAssessment`. A pending invite gets none. A payment's `count` is the entries and slots it carries for the first time.                                                                                                      |
| 2. **Everyone who plays is rostered**                                     | Not a Stripe concern. Score reports and stat lines only accept **active** roster entries: those whose fee is `carried`, `prepaid_slot`-filled, or `billed` (whatever the bill's state).                                                                 |
| 3. **Minimum roster size**                                                | Read from the sport configuration (raised, never lowered, by the organization). A team payment's `count = max(rosterEntries, minimum)`: one floor per current entry plus one **prepaid slot** per missing entry up to the minimum.                      |
| 4. **Confirmed only when** roster ≥ minimum and every entry's fee is paid | A team is confirmed when it has at least `minimum` roster entries and none of them is `unassessed` or `reserved`. Re-evaluated in the mutation that applies each payment, billing, or roster change.                                                    |
| 5. **Late additions pay**                                                 | An entry added after the team's payment, with no free prepaid slot, is inactive until its fee is paid: by a `late_addition` Checkout at the season's player price if there is one, otherwise billed to the organization (team-only pricing; see below). |
| 6. **Rosters visible to opponents**                                       | Not a Stripe concern. A roster slice shows each team's roster entries to the other teams of the season (`gate:ui-design`).                                                                                                                              |
| Free seasons and offline payments                                         | A billed fee (Decision 3). An offline payment never creates a Stripe payment; it only bills the fee.                                                                                                                                                    |

**The cases #57 asks about:**

- **Invite accepted after the team paid for the minimum:** already covered. The accepted entry fills one of the team payment's prepaid slots; nothing is charged again. Only an entry beyond the slots paid for is a late addition.
- **Roster removal after payment (proposed):** the fee is kept; nothing is refunded. A removed entry's slot becomes a free prepaid slot that a replacement can fill without a new fee **until the season's first scheduled game**. After that, every new entry pays its own floor, so a slot cannot be shared by players who both play.
- **Split pricing** (a team price and a player price): the team payment pays the floor for its `count`. A player payment for an entry already carried pays only the percentage; one for an entry not yet carried pays the greater-of with `count` 1.
- **Late addition under team-only pricing (proposed):** there is no player price to charge, and Stripe refuses a charge whose application fee equals the whole amount, so a fee-only Checkout on the organization's account is impossible. The floor is billed to the organization and the entry is active at once. The organization may collect from the player outside the platform.
- **Fee larger than the charge:** the pricing guard and the checkout-time cap above. The shortfall is billed.
- **Zero-price season:** no Checkout at all; every entry's floor is billed.

**Concurrency:** creating a payment reserves its entries and slots (`reserved`) in the same mutation. A second payment cannot reserve them. `checkout.session.expired` or `async_payment_failed` releases them; Checkout's 30-minute expiry bounds the hold.

**Residual gaps:**

- **Under-rostering combined with money taken outside the platform still evades the fee, and the system cannot detect it.** The percentage sees only money paid through Checkout or marked offline; the floor sees only rostered players. An organization that lists only the minimum and collects the other players' money in cash or through another payment app pays nothing on those players. Under-rostering alone, with all money through Checkout, saves at most the floor for each unlisted player (rows 1 and 2 above).
- **Mitigations kept** (requirements, rules 2, 3, and 6): the minimum roster size per format, met by accepted players only, bounds how few players a team can list; only rostered players get scores and stat lines; rosters are visible to opponents, so an unlisted player can be noticed by the other team and the organizer. None of these proves who played or what was paid.
- **Beyond that it is a terms-of-service matter.** Terms that require every player to be rostered and every registration payment to go through the platform or be marked offline, with suspension as the remedy, are the owner's to write. No terms document exists yet, and this ADR does not add one.
- **Collection depends on the organization paying its bill.** There is no automatic debit (Decision 3). The `past_due` restrictions are the only lever.
- **Organization-initiated refunds:** with the full Dashboard an organization can refund a player's payment itself; the platform keeps the fee (assumption 6) and records the refund.
- **Disconnection:** an organization can disconnect its account (Decision 5). Fees billed but not yet invoiced may then be uncollectible if Stripe no longer allows invoicing the account; the sandbox test checks this before the first production release with payments.

### Decision 4: Stripe client and Stripe CLI

#### Option 4A: the `stripe` package in Convex's default runtime (recommended)

- `stripe` **23.0.x** (MIT, no dependencies, no install script), constructed with `httpClient: Stripe.createFetchHttpClient()` and `apiVersion: '2026-09-30.endive'` pinned explicitly. Webhooks are verified with `stripe.webhooks.constructEventAsync(body, header, secret, undefined, Stripe.createSubtleCryptoProvider())` inside the HTTP action.
- Verified in the scratch run (Test evidence): signature verification, rejection of a wrong secret, a tampered body, a 10-minute-old timestamp, and a missing header all worked in a default-runtime HTTP action, and an API call sent the `Stripe-Account`, `Idempotency-Key`, and `Stripe-Version` headers. The `worker` build bundles to about 0.7 MB (0.23 MB minified), far inside Convex's 230 MB deployment limit.
- Pros: Stripe's own signature check and types (v1 and v2), idempotency and `stripeAccount` request options, form encoding of nested v1 parameters, and v2 JSON handled by the package. The Convex Stripe component already uses this same call in the default runtime.
- Cons: a new major roughly every few months, and each major pins a new API version. A major bump is a new decision (not a minor or patch), and webhook endpoints must be moved to the same API version at the same time.

#### Option 4B: the `stripe` package in a `"use node"` action

- Cons: HTTP actions cannot use the Node runtime, so every webhook would hop from the HTTP action to a Node action (`ctx.runAction`), adding a Node cold start on Convex cloud before the 2xx. Node actions use 512 MiB against 64 MiB in the default runtime, so they cost more action compute. Node files cannot hold queries or mutations. It gains nothing over 4A, because the `worker` build already runs in the default runtime.

#### Option 4C: plain `fetch` plus Web Crypto, no package

- A 40-line verifier (HMAC-SHA256 through `crypto.subtle`, constant-time compare, 300-second tolerance) passed the same five cases as 4A in the scratch run.
- Cons: the project would own form encoding of nested v1 parameters, v2 JSON calls, error classes, retries, and response types, and would carry security-relevant verification code. Kept as the fallback if the package ever stops running in the default runtime.

#### Option 4D: the Convex Stripe component `@convex-dev/stripe` 0.1.6 (Apache-2.0)

- Cons: no Connect support: its source has no `Stripe-Account` use, no application fee, and no Connect endpoint. It also requires `react` as a peer and pins `stripe` ^22.

**Decision 4 (client): Option 4A.**

**Stripe CLI.** Used only for manual testing on a developer's cloud dev deployment (`stripe listen --forward-to … --forward-connect-to …`, `stripe trigger`). It is never used in `ci`.

| Option                                                                                                                                                 | Pros                                                                                                            | Cons                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **CLI-A: machine install, not a repo dependency (recommended).** Homebrew `brew install stripe`, or the GitHub release binary, version 1.53.0 or later | Nothing in `package.json`, the lockfile, or `ci`; no install script under ADR 0003; Dependabot is not involved. | Each developer installs it once; the version is documented, not enforced.                                                                                                      |
| CLI-B: `@stripe/cli` as a devDependency                                                                                                                | Version pinned in the lockfile.                                                                                 | A `postinstall` script (needs an `allowScripts` decision), five platform packages, weekly releases in Dependabot, and a binary installed on every `ci` run that never uses it. |
| CLI-C: no CLI                                                                                                                                          | Nothing to install.                                                                                             | Local webhook testing would need a registered endpoint per developer or a tunnelling tool (a new service).                                                                     |

**Decision 4 (CLI): CLI-A.** The CLI's own `stripe sandbox create`, which provisions an anonymous sandbox without the owner's account, is not used: the sandboxes are the owner's (AGENTS.md, Secrets).

### Decision 5: webhooks, failure states, and idempotency

#### Endpoints

Two HTTP routes in `convex/http.ts`, each registered as its own Stripe event destination (snapshot payload, API version `2026-09-30.endive`), each with its own signing secret:

| Route                          | Stripe scope       | Secret variable                 | Events                                                                                                                                                                                                                                                                     |
| ------------------------------ | ------------------ | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /stripe/webhook/connect` | Connected accounts | `STRIPE_CONNECT_WEBHOOK_SECRET` | `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed`, `account.updated`, `account.application.deauthorized` |
| `POST /stripe/webhook`         | Your account       | `STRIPE_WEBHOOK_SECRET`         | `application_fee.created`, `application_fee.refunded`, `invoice.finalized`, `invoice.paid`, `invoice.payment_failed`, `invoice.voided`, `invoice.marked_uncollectible`                                                                                                     |

Thin (v2) events are not used. Stripe's v2 onboarding guide suggests `v2.core.account[requirements].updated`, which needs a third, thin-event destination; v1 `account.updated` is still sent for v2 connected accounts in the Connected accounts scope, and the handler re-reads the account anyway. The sandbox test confirms `account.updated` arrives for a v2 account; if it does not, a thin destination is added under this ADR.

#### Pipeline (both routes)

1. If the route's secret is unset on this deployment: **404**, nothing read or logged (as ADR 0011's `/resend-webhook`).
2. Read the raw body as text and verify the `Stripe-Signature` header (4A, 5-minute tolerance). Invalid or missing signature: **400**, nothing recorded, no body logged.
3. If `event.livemode` does not match the deployment (true only when `STRIPE_SECRET_KEY` starts with `sk_live_`; false when it is a test key or unset): **200**, recorded as `ignored_livemode`.
4. One internal mutation, `stripe.events.apply`, in a single Convex transaction:
   - looks up `stripeEvents` by event id (index `by_eventId`); if present, returns `duplicate`: **200**, no change;
   - for Connect events, maps `event.account` to exactly one organization (index `by_stripeAccountId`); an unknown account is recorded as `ignored_unknown_account` with **200** and no change (sandboxes can hold accounts of other dev deployments, and a 4xx would only cause retries);
   - inserts the event row and applies the state change in the same transaction, so a concurrent duplicate either sees the row or loses the optimistic-concurrency race and then sees it;
   - schedules any Stripe API follow-up (for example re-reading an account) with `ctx.scheduler.runAfter(0, …)` rather than calling Stripe before the 2xx.
5. Unknown event types: **200**, recorded as `ignored_type`.
6. A thrown error rolls the whole transaction back, nothing is recorded, and the route returns **500**, so Stripe retries the delivery (3 days live, a few hours in a sandbox).

**One processed-event store for both endpoints.** `stripeEvents` holds `eventId` (unique), endpoint, type, account, `livemode`, outcome, and time. Both routes write to it, so an event delivered to both endpoints by a misconfiguration is applied once. Rows are kept 90 days (manual resend works up to 30 days) and deleted by a daily cron.

**Second line of defence: state transitions are monotonic.** Stripe can send two distinct events for one change, and order is not guaranteed. Every handler checks the current state first: `paid` is never moved back to `pending`, an `expired` event after `completed` is ignored, and a `completed` event for a payment that is already `paid` changes nothing.

#### Each event and the state it leaves

| Event                                                                                                           | Outcome                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `checkout.session.completed`, `payment_status: paid`                                                            | After the tenancy checks (Decision 6), the payment becomes `paid`; its reserved entries become `carried` and its prepaid slots are recorded; the team is confirmed if rule 4 holds.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `checkout.session.completed`, `payment_status: unpaid` (delayed method)                                         | Payment stays `pending` with the reservation held; waits for the async event.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `checkout.session.async_payment_succeeded`                                                                      | As `completed` with `paid`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `checkout.session.async_payment_failed`                                                                         | Payment `failed`; reservation released; entries stay unpaid; the team stays unconfirmed. The payer can start a new payment.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `checkout.session.expired`                                                                                      | Payment `expired` (unless already `paid`); reservation released; entries stay unpaid; the team stays unconfirmed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `charge.refunded`                                                                                               | Refunded amount recorded; payment `refunded` or `partially_refunded`. Roster entries are **not** changed automatically (an organizer removes players). Fee kept (assumption 6); if Open 6 is "returned", recalculated as in "Refunds and disputes under greater-of".                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `charge.dispute.created`                                                                                        | Payment `disputed`; org admins are told. Roster entries stay active during the dispute.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `charge.dispute.closed`                                                                                         | `won` or `warning_closed`: back to `paid`. `lost`: `dispute_lost`. The organization has absorbed the amount and the $15 fee (direct charge, `fees_collector: stripe`); the platform keeps the fee (assumption 6); entries stay rostered unless an organizer removes them.                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `account.updated`                                                                                               | Schedules an action that retrieves the v2 account and stores status: `active` when `configuration.merchant.capabilities.card_payments` is `active` (v1 `charges_enabled: true`), otherwise `restricted` with "requirements due". On a change to `restricted`: new Checkouts for the organization are refused (registration that needs online payment closes), and its open Checkout Sessions are expired through the API. Paid entries stay paid. Teams that already paid for the minimum still confirm as invites are accepted, because prepaid slots need no payment. Entries that need a new payment wait. Free seasons and offline marking continue (billing does not depend on `card_payments`). |
| `account.application.deauthorized`                                                                              | Organization status `disconnected`: everything under `restricted`, plus offline marking and billed additions are blocked, because the account may no longer be invoiced. Pending invoice items are invoiced at once (best effort). An org admin can onboard again, which creates a new account; past payments keep their old account id.                                                                                                                                                                                                                                                                                                                                                              |
| `application_fee.created`                                                                                       | The fee id is stored on the payment, for reconciliation and any future fee refund.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `application_fee.refunded`                                                                                      | Refunded fee amount recorded. Under assumption 6 the platform never refunds fees itself, so this only follows an owner action in the Dashboard; it is flagged for owner review. (If Open 6 is answered "returned", the fee is recalculated and any floor still owed is billed as a refund top-up.)                                                                                                                                                                                                                                                                                                                                                                                                    |
| `invoice.finalized`, `invoice.paid`, `invoice.payment_failed`, `invoice.voided`, `invoice.marked_uncollectible` | Update `platformBills` and the organization's billing state as in Decision 3's table.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

**Duplicate delivery:** the second delivery of an event id returns 200 and changes nothing. **Invalid signature:** 400, nothing recorded. Both are tested on both routes (Consequences).

#### Outgoing calls: idempotency keys

Every mutating Stripe call sends an idempotency key built from the system's own record id, never a random value, so a retried action cannot create a second object:

| Call                                       | Key                                                             | Note                                                                                                                                             |
| ------------------------------------------ | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Create v2 account                          | `account-create:<organizationId>`                               | v2 keys last 30 days. The account id is stored from the response; before creating, the action checks whether the organization already has one.   |
| Create Account Link                        | `account-link:<onboardingAttemptId>`                            | A new attempt id per click, because a link is single-use and expires in minutes.                                                                 |
| Create Checkout Session (`Stripe-Account`) | `checkout:<paymentId>`                                          | One session per payment record. A retry after the 24-hour v1 window is impossible: the session has expired by then and the payment is `expired`. |
| Expire Checkout Session (`Stripe-Account`) | `checkout-expire:<paymentId>`                                   |                                                                                                                                                  |
| Refund (`Stripe-Account`)                  | `refund:<refundRequestId>`                                      | If refunds are offered in the app; organizations can also refund from their Dashboard.                                                           |
| Create invoice item                        | `invoice-item:<billedFeeId>`                                    |                                                                                                                                                  |
| Create and finalize monthly invoice        | `invoice:<platformBillId>`, `invoice-finalize:<platformBillId>` |                                                                                                                                                  |

Stripe ids returned by a call are written back by an internal mutation, so a later retry finds them and does not call Stripe again.

### Decision 6: tenancy and authorization

| Function                                                | Kind            | Who may call it, and the check                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stripeConnect.startOnboarding({ organizationId })`     | public action   | Signed-in **org admin of that organization** only (shared helper in `convex/lib/`); league organizers and others get `FORBIDDEN`. Creates the account if none exists, then an Account Link; returns only the link URL.                                                                                                |
| `stripeConnect.status({ organizationId })`              | public query    | Org admins of that organization only. Returns status, billing state, and whether requirements are due. Never returns keys, secrets, or other organizations' data.                                                                                                                                                     |
| `payments.start({ teamId or rosterEntryId, kind })`     | public action   | The captain (team payment), the player or guardian (player payment), per the payment slice. **No amount, fee, currency, price, or account id is accepted from the client.** It reads the season's prices and fee and the organization's account id on the server, reserves entries, and creates the Checkout Session. |
| `payments.markOffline({ teamId or rosterEntryId })`     | public mutation | Org admins, or the league organizer assigned to that league. Bills the greater-of on the season's listed price, computed on the server; refused while the organization is `past_due` or `disconnected`.                                                                                                               |
| `stripe.events.apply`, billing crons, Stripe follow-ups | internal        | Only the webhook routes and the scheduler.                                                                                                                                                                                                                                                                            |

Rules:

- **The connected account id comes only from Stripe's API response**, written by an internal mutation. No public function takes an account id as an argument.
- **Each Connect event's `event.account` maps to exactly one organization** through a unique index. Events for unknown accounts change nothing.
- **A payment event cannot cross tenants.** Before applying `checkout.session.*`, the handler loads the payment by `metadata.paymentId` and requires all of: the payment's organization has `stripeAccountId === event.account`; `amount_total` and `currency` equal the stored payment; the session id equals the stored session id (once set). Any mismatch is recorded as `rejected_mismatch` with no state change. So a session on organization A's account can never mark organization B's roster entry as paid, even if metadata were wrong.
- **Billing events** must reference a `platformBills` row the system created (`invoice.id` stored at creation).
- **Tests** for every public function above: happy path, unauthenticated caller, caller from another organization, and a league organizer of another league (Convex conventions).

### Decision 7: testing, CI, and keys per deployment

#### E2E in `ci` with no secrets and no Stripe call

| Option                                                                                 | Verdict                                                                                                                             |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| **7A: fake gateway under `IS_TEST`, plus locally signed webhook events (recommended)** | No secret, no network, real verification and real handlers.                                                                         |
| 7B: `stripe-mock` (Stripe's OpenAPI-driven mock server, MIT, v0.206.0)                 | A new tool and binary in `ci`; stateless, so it never sends webhooks and cannot drive the payment flow. Rejected.                   |
| 7C: a Stripe sandbox key in `ci`                                                       | A repository secret (fork PRs lose it), network calls from `ci`, and shared mutable state. Forbidden by ADR 0009 and #57. Rejected. |

How 7A works:

- **One seam.** Every Stripe call goes through `convex/stripe/gateway.ts`. When `process.env["IS_TEST"] === "true"`, the factory returns `FakeStripeGateway`, which records each call (operation, account, idempotency key, amount, fee) in a `testStripeCalls` table and returns deterministic fake ids. For a Checkout it returns the payment's own `success_url` with `session_id=cs_fake_<paymentId>`, so the browser goes straight to the "payment processing" page and no test-only screen is needed. Otherwise the real gateway is used, and it throws `stripe_not_configured` if `STRIPE_SECRET_KEY` is unset, before any network call. `IS_TEST` can never reach a cloud deployment: #15's deploy check already fails on it.
- **Webhooks.** Playwright `globalSetup` generates two random per-run secrets (never stored) and sets `STRIPE_WEBHOOK_SECRET` and `STRIPE_CONNECT_WEBHOOK_SECRET` with `npx convex env set`, as ADR 0008 does for `BETTER_AUTH_SECRET`. An e2e helper builds the event JSON, signs it with `stripe.webhooks.generateTestHeaderString` (or `node:crypto` HMAC), and posts it to `http://127.0.0.1:3211/stripe/webhook/connect`. The page then updates live through the Convex subscription.
- **What e2e covers:** a team payment through to a confirmed team; a failed payment (`async_payment_failed`) and an expired one; a duplicate delivery changing nothing; an invalid signature returning 400.
- **`testing:readStripeCalls`** (internal, `IS_TEST`-guarded) lets specs assert the amount, fee, account, and idempotency key that would have been sent. `testing:reset` clears `testStripeCalls` and `stripeEvents`.
- **Convex tests (`convex-test`, ADR 0004):** the same signed fixtures through `t.fetch` on both routes (the edge-runtime environment has `crypto.subtle`); each event row of the outcome table; duplicate, invalid signature, unknown account, livemode mismatch, cross-tenant mismatch; every fee case above; the real gateway throwing without a key.
- **Fee helper unit tests:** the percentage part larger, the floor part larger, and equal; rounding at exactly half a cent (rounds up) and just below; `count` 0 (percentage only); the cap at `amount − 50` with the shortfall; a carried fee of 0 (parameter omitted); invalid `bps` and negative inputs; refund recompute under both answers to Open 6.

#### Keys and webhook endpoints per deployment

Each preview and staging gets a new `*.convex.site` URL on every push or merge, and Stripe allows only 16 event destinations per account, so per-preview endpoints are impossible. Previews and staging also share one set of Convex default preview variables, so a key given to staging would be readable by every PR's code.

| Deployment                                                                   | Stripe keys                                                                                                                                                                            | Webhook endpoints                                                                                                                                                                                                                                                                                                | Payments                                                                                                         |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| **Local e2e and `ci`** (anonymous local backend)                             | None                                                                                                                                                                                   | Per-run random secrets; events signed by the test                                                                                                                                                                                                                                                                | Fake gateway (`IS_TEST`)                                                                                         |
| **Developer cloud dev deployment** (stable `https://<dev-name>.convex.site`) | Optional. The owner sets the **development sandbox's** test secret key with `npx convex env set STRIPE_SECRET_KEY …` on a dev deployment the owner names.                              | Either `stripe listen --forward-to https://<dev-name>.convex.site/stripe/webhook --forward-connect-to https://<dev-name>.convex.site/stripe/webhook/connect` (one CLI secret, stable across restarts, set as both secrets), or two event destinations registered in the development sandbox for that stable URL. | Real Stripe, sandbox only. Without a key, payment screens show "Payments are not configured on this deployment". |
| **Per-PR preview `pr-<n>`**                                                  | **None.** The deploy check fails if `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, or `STRIPE_CONNECT_WEBHOOK_SECRET` is set.                                                           | None (both routes return 404)                                                                                                                                                                                                                                                                                    | Disabled, with the notice above                                                                                  |
| **Staging `main`**                                                           | **None** (same default preview variables and check)                                                                                                                                    | None                                                                                                                                                                                                                                                                                                             | Disabled                                                                                                         |
| **Production**                                                               | Live key, set by the owner at the first release that ships payments (`gate:production`). The deploy check fails if any of the three variables is missing or the key is not `sk_live_`. | Two live event destinations (platform and Connect) to `https://<prod>.convex.site/…`, created by the owner                                                                                                                                                                                                       | Live                                                                                                             |

- **Sandboxes, not the test mode sandbox:** general sandboxes support the v2 API fully and keep settings separate from live mode. The owner creates a **development** sandbox now; a **release rehearsal** sandbox (or the same one) is used for an owner check on a dev deployment before the first production release with payments.
- **Hosted payments are therefore never exercised on previews or staging.** Previews show only the "not configured" notice. Payment flows are covered by e2e (fake gateway) and run against Stripe on the named dev deployment. This is the main cost of the decision.
- **Rejected:** a build step that rewrites one sandbox endpoint's URL to staging's new `*.convex.site` URL on every merge. It needs a Stripe key in Netlify's build environment and in the shared preview variables, so every PR's code could use it, and still gives PR previews no webhooks.

### Decision 8: conventions

`docs/conventions/stripe.md` is updated in this PR with the Connect rules: account configuration, direct charges with the greater-of fee from one helper, no amounts or account ids from the client, the two endpoints and shared event store, the tenancy checks, the idempotency key format, the `IS_TEST` gateway, and the per-deployment key rules. Glossary entries are added for **per-player floor**, **platform bill**, **prepaid slot**, and **Stripe sandbox**, and **application fee** is updated.

## Recommendation

| Item                        | Decision                                                                                                                                                                                |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Account type             | Accounts v2, `dashboard: full`, Stripe collects fees and carries losses; `merchant` + `customer` configurations; Stripe-hosted onboarding.                                              |
| 2. Charge type              | Direct charges through hosted Checkout with `application_fee_amount`; greater of a percentage and a per-player floor, per session, from one server helper; fee absorbed (assumption 5). |
| 3. Billing the organization | One-off monthly Stripe invoices of pending invoice items to the customer-configured account; billed counts as paid; `past_due` restrictions.                                            |
| 4. Client and CLI           | `stripe` 23.0.x in the default runtime (no `"use node"`); Stripe CLI installed per machine, never in `ci`.                                                                              |
| 5. Webhooks                 | Two snapshot endpoints, one `stripeEvents` store, one transactional mutation per event, monotonic states, record-id idempotency keys.                                                   |
| 6. Tenancy                  | Org-admin-only onboarding and status; account id only from Stripe; `event.account` → one organization; amount, account, and session cross-checked.                                      |
| 7. Testing and keys         | Fake gateway under `IS_TEST` plus locally signed events in `ci`; sandbox keys only on owner-named dev deployments; none on previews or staging.                                         |
| 8. Conventions              | `docs/conventions/stripe.md` updated in this PR.                                                                                                                                        |

Together these cost the platform nothing until a fee is collected, keep every loss and refund with the organization that took the payment, and keep secrets out of `ci`, previews, and staging.

## Cost

| Item                                       | Cost                                                                                                                                                                                                                                                       |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Connect platform fees (1A + 2A)            | **$0.** No monthly active account fee, no payout fee.                                                                                                                                                                                                      |
| Player payments                            | Paid by the organization: 2.9% + 30¢ per US card charge, plus the application fee.                                                                                                                                                                         |
| Platform bills (3A)                        | Paid by the platform out of the fees collected: 0.4% per paid invoice, plus 2.9% + 30¢ by card or 0.8% (cap $5) by ACH. About 4.1% by card or 1.2% by ACH on a $40 bill.                                                                                   |
| Disputes on player payments                | Organization: $15 per dispute, returned if won.                                                                                                                                                                                                            |
| Convex usage                               | About 8 function calls per online payment (start, Checkout, two webhook routes and mutations) and about 5 per monthly bill. At 1,000 payments and 50 organizations a month, about 10,000 calls: 1% of the 1M included in ADR 0010's plan. No Node actions. |
| Against the about $25/month hosting budget | **No fixed cost.** Stripe charges are per transaction, paid from payment and fee revenue, not from the hosting budget. Option 1C would have added $2 per active organization per month, which is why it is rejected.                                       |
| Sandboxes, Stripe CLI                      | $0.                                                                                                                                                                                                                                                        |

## Consequences

- **New service:** Stripe Connect on the platform's Stripe account (Accounts v2, Invoicing). No monthly fee.
- **New dependency:** `stripe` ~23.0 (MIT), runtime dependency. No dependencies of its own, no install script, so ADR 0003's `allowScripts` map is unchanged; 23.0.0 is past the 3-day release age. A major bump (24) is a new decision, because it changes the pinned API version; the webhook endpoints' API version moves with it.
- **New tool (outside the repo):** Stripe CLI 1.53.0 or later, installed per machine. Not in `package.json` or `ci`.
- **Environment variables:** `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_CONNECT_WEBHOOK_SECRET`, `APPLICATION_FEE_PERCENT_BPS`, `APPLICATION_FEE_FLOOR_CENTS`. Set only on owner-named dev deployments (sandbox values) and production (live values). Never in the repo, GitHub, Netlify, or the Convex default preview variables.
- **Deploy check (`scripts/check-deploy-env.mjs`, extended by the first payment slice):** previews fail if any `STRIPE_*` variable is set; production fails if any of the three is missing or the key's prefix is not `sk_live_`. Names only; the key's prefix is compared in memory and never printed, as for `AUTH_EMAIL_DISABLED`.
- **Owner setup (once, no values in any issue or PR):**
  1. Create a **development** general sandbox; enable Connect in it; set the platform profile (SaaS, direct charges); set branding.
  2. Give the agent's or tester's named cloud dev deployment the sandbox's test secret key with `npx convex env set`.
  3. Either register the two event destinations above for that dev deployment's stable URL, or have the tester use `stripe listen`.
  4. At the first production release with payments: live Connect setup, the live key, and the two live endpoints, through `gate:production`.
- **Sandbox scratch test before the first production release with payments** (#57's test plan; needs step 1 and 2): create a v2 account as in 1A; onboard it with test data; one Checkout direct charge with an application fee; both webhooks received and verified on the dev deployment; confirm `account.updated` arrives for the v2 account; create, finalize, and pay a $1 invoice to the account's `customer_account`; disconnect the test account and record whether it can still be invoiced. The result is appended to Test evidence below in a follow-up PR; if any check fails, this ADR is amended and the affected code changes before that release.
- **Slices that follow (each `Blocked by: #57`; UI through `gate:ui-design`):**
  1. Organization onboarding and status (Decisions 1 and 6), the two webhook routes, `stripeEvents`, the gateway seam and fake, and the deploy check.
  2. The fee helper, season pricing with the pricing guard, team payment through Checkout, prepaid slots, and team confirmation.
  3. Player payments, split pricing, and late additions.
  4. Free seasons, offline payments, and platform bills with the `past_due` restrictions.
  5. Refund and dispute handling and their organizer and player views.
- **`docs/product/requirements.md`** and **`docs/glossary.md`** are updated in this PR with the owner's greater-of decision, rule 6 (rosters visible to opponents), the residual gap, and the open questions renumbered 3 to 6. The owner's answers to Open 3 to 6 and the confirmations above are recorded there when given.
- **What becomes harder:**
  - Hosted Stripe payments cannot be smoke-tested on previews or staging; only on a named dev deployment and, after release, production.
  - Collecting from free-only or offline-only organizations depends on them paying an invoice.
  - Each `stripe` major is a new decision, with an API version move on both endpoints.
- **What would change this decision:**
  - Pay with Stripe balance becoming generally available for one-off charges: re-compare 3D for automatic collection.
  - Organizations needing a white-labelled experience: Option 1C, with its Connect fees and loss liability.
  - Organizations outside the US: currency and country handling, and account debit availability, change.
  - `account.updated` not arriving for v2 accounts in the sandbox test: add a thin-event destination for `v2.core.account[configuration.merchant].capability_status_updated`.

## Test evidence

### Offline scratch run (2026-10-09), outside the repository

macOS arm64, Node 24.16.0, npm 11, `convex` 1.46.0, `stripe` 23.0.0 (`npm install --ignore-scripts`; the lockfile marks `hasInstallScript` only on `esbuild`), anonymous local backend `precompiled-2026-10-06-a3538c6` on ports 3290/3291. No Stripe key and no Stripe network call: the webhook secret was a throwaway local value, and API calls went to a local stand-in server. The scratch code is not committed.

<details><summary>Evidence</summary>

Three HTTP routes received the same signed `checkout.session.completed` event (`account: acct_scratch`), signed with `stripe.webhooks.generateTestHeaderString`:

| Case                     | `/stripe/sdk` (4A, default runtime) | `/stripe/raw` (4C, Web Crypto) | `/stripe/node` (4B, HTTP action → `"use node"` action) |
| ------------------------ | ----------------------------------- | ------------------------------ | ------------------------------------------------------ |
| Valid                    | 200, `account` read                 | 200                            | 200                                                    |
| Wrong secret             | 400                                 | 400                            | 400                                                    |
| Tampered body            | 400                                 | 400                            | 400                                                    |
| Timestamp 10 minutes old | 400                                 | 400                            | 400                                                    |
| No header                | 400                                 | 400                            | 400                                                    |
| Warm round trips (ms)    | 6, 4, 4, 5, 5                       | 2, 2, 3, 3, 3                  | 5, 4, 4, 4, 4 (first call 19)                          |

Local timings do not include Convex cloud's Node cold start, which 4B would add.

An HTTP action in the default runtime called `stripe.checkout.sessions.create(…, { stripeAccount: 'acct_scratch', idempotencyKey: 'checkout:payment_abc123' })` with the fetch client pointed at a local stand-in. The stand-in received `POST /v1/checkout/sessions` with headers `Stripe-Account: acct_scratch`, `Idempotency-Key: checkout:payment_abc123`, `Stripe-Version: 2026-09-30.endive`, and the body `mode=payment&line_items[0][quantity]=1&line_items[0][price_data][currency]=usd&line_items[0][price_data][unit_amount]=5000&…&payment_intent_data[application_fee_amount]=600&success_url=…`.

Bundle size of `import Stripe from 'stripe'` (esbuild, `platform=browser`, which resolves the `worker` build): 698,527 bytes; minified 227,116; gzipped 30,591.

Processes: the local backend (started PID and its listening child on 3290/3291) was stopped and both ports confirmed free.

</details>

### Sandbox scratch test

**Pending the owner prerequisite** (Consequences, owner setup steps 1 and 2). Not run: the system holds no Stripe key.

## Amendment: sandbox test before production (2026-12-27)

The owner chose "Merge now, test before production", answering "Let payments code merge before the Stripe sandbox test is done?". The option read: "Payments is built on the fake Stripe gateway. The sandbox test must pass before go-live, and a failed check may mean reworking some code."

- **What changes:** payment code merges to `main` on the fake gateway and its tests. The sandbox scratch test ([#1029](https://github.com/jasonbryan/omni-league/issues/1029)) no longer holds a merge.
- **What holds the release:** the first production release with payments (`gate:production`) lists a passing scratch test in Test evidence above. A release without it stops.
- **Risk accepted:** invoicing an account, or `account.updated` for a v2 account, may behave differently from this ADR. The code built on it then changes before the release.
- **No charge is possible meanwhile:** without a Stripe key, the real gateway refuses every call before it reaches the network.

## Amendment: simulated payments on staging (2026-12-27)

The owner has not asked for or approved this. The project's coordinator chose it as an easily reversed default, so that connecting an account can be reviewed on staging before go-live, and the owner can reverse it. To reverse it, make `paymentsSimulated` in `convex/lib/stripeConfig.ts` return `false`.

| Part of this ADR                                                                   | Was                                                   | Now                                                                                                                                                                |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Decision 7, staging row, Payments                                                  | Disabled                                              | Simulated: the fake gateway, with a notice on the Payments page. Paying on staging comes with [#1133](https://github.com/jasonbryan/omni-league/issues/1133)       |
| Decision 7, "One seam"                                                             | The fake only under `IS_TEST`                         | The fake under `IS_TEST`, or by the staging rule below                                                                                                             |
| Decision 7, "Hosted payments are therefore never exercised on previews or staging" | Payment screens show only the "not configured" notice | Staging exercises the app's own steps on the fake gateway. Stripe itself, its hosted pages, and its webhooks are still never exercised there                       |
| Recommendation row 7                                                               | The fake only in `ci`                                 | The fake under `IS_TEST` and on staging, plus locally signed events in `ci`; sandbox keys only on owner-named dev deployments; still no key on previews or staging |

- **Selection rule.** Without `IS_TEST`, the factory returns the fake only when `STRIPE_SECRET_KEY` is unset and all three staging values hold: `SITE_URL` equals `STAGING_ORIGIN`, `PREVIEW_ORIGIN_PATTERN` equals the constant in `convex/lib/previewOrigin.ts`, and `AUTH_EMAIL_DISABLED` is `true`. `testing:reset` tests the same three through the same function, `isStagingDeployment`. A deployment with a key always gets the real gateway.
- **Guard.** `recordCall` and `accountCreated`, the fake's own functions, check the same rule again and refuse everywhere else. The functions in `convex/testing.ts` still need `IS_TEST`, except `reset` and its batches.
- **Production stays out.** Its `SITE_URL` is never the staging origin, so it cannot select the fake even if a dashboard change after a build sets the pattern and removes the key. The production deploy check also fails when `PREVIEW_ORIGIN_PATTERN` or `AUTH_EMAIL_DISABLED` is set, or the live key is missing.
- **Which deployments match.** The three values are Convex default preview variables, so any preview deployment created with those defaults matches, not only `staging`. It holds no key, so no call can reach Stripe.
- **No key and no webhook.** Staging still holds no Stripe variable, and both of its webhook routes still return 404.
- **What holds the release is unchanged.** Real Stripe is still untested on staging, so the sandbox scratch test still holds the first production release with payments (the amendment above).

## Sources

Checked 2026-10-09.

- Stripe: [Connected account types (deprecated)](https://docs.stripe.com/connect/accounts), [Accounts v2](https://docs.stripe.com/connect/accounts-v2), [Configure connected accounts](https://docs.stripe.com/connect/accounts-v2/connected-account-configuration), [SaaS platform payments and billing with Accounts v2](https://docs.stripe.com/connect/accounts-v2/saas-platform-payments-billing), [Accounts as customers](https://docs.stripe.com/accounts-v2/use-accounts-as-customers), [Integration recommendations](https://docs.stripe.com/connect/integration-recommendations), [Build a SaaS platform](https://docs.stripe.com/connect/saas), [Onboard connected accounts](https://docs.stripe.com/connect/saas/tasks/onboard)
- Stripe: [Direct charges (hosted Checkout)](https://docs.stripe.com/connect/direct-charges?platform=web&ui=stripe-hosted), [Debit connected accounts](https://docs.stripe.com/connect/account-debits), [Connect subscriptions and billing connected accounts](https://docs.stripe.com/connect/subscriptions), [Pay with Stripe balance](https://docs.stripe.com/payments/pay-with-balance), [Connect disputes](https://docs.stripe.com/connect/disputes)
- Stripe: [Webhooks](https://docs.stripe.com/webhooks), [Connect webhooks](https://docs.stripe.com/connect/webhooks), [Event types](https://docs.stripe.com/api/events/types), [Idempotent requests](https://docs.stripe.com/api/idempotent_requests), [API v2 overview](https://docs.stripe.com/api-v2-overview), [Create a Checkout Session](https://docs.stripe.com/api/checkout/sessions/create), [Currencies and minimum amounts](https://docs.stripe.com/currencies)
- Stripe: [Sandboxes](https://docs.stripe.com/sandboxes), [Testing use cases](https://docs.stripe.com/testing-use-cases), [`stripe listen`](https://docs.stripe.com/cli/listen), [Stripe CLI repository and install methods](https://github.com/stripe/stripe-cli), [stripe-mock](https://github.com/stripe/stripe-mock)
- Stripe pricing: [Payments](https://stripe.com/pricing), [Connect](https://stripe.com/connect/pricing), [Billing](https://stripe.com/billing/pricing), [Invoicing](https://stripe.com/invoicing/pricing)
- npm registry: `stripe` 23.0.0 (2026-10-01, MIT, `CHANGELOG.md` "pinned API version `2026-09-30.endive`"), `@stripe/cli` 1.53.0 and 1.53.1, `@convex-dev/stripe` 0.1.6
- Convex: [Runtimes](https://docs.convex.dev/functions/runtimes), [Limits](https://docs.convex.dev/production/state/limits), [Convex Stripe component](https://www.convex.dev/components/stripe)

## Amendment: fee settings (2026-12-06)

#1027 adds the fee helper `convex/payments/fee.ts` and the settings it is given, `convex/payments/feeSettings.ts`. This ADR's Open 3 to 5 are [requirements](../product/requirements.md#open) Open 2 to 4: the fee percentage, the per-player floor, and whether the fee is shown to the payer. The owner answered them on 2026-12-07 ([requirements, Fee values](../product/requirements.md#payments)).

| Point                                 | Was                                                                                                          | Now                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Fee variables                         | `APPLICATION_FEE_PERCENT_BPS` and `APPLICATION_FEE_FLOOR_CENTS`; Open 5 (shown to the payer) has no variable | Also `APPLICATION_FEE_SHOWN_TO_PAYER`, exactly `true` or `false`. The percentage is an integer from 0 to 9999 and the floor a safe integer of 0 or more, both digits only. Code reads the three only through `feeSettings.ts`, which takes the environment as a parameter                                                                  |
| Unset on a test or preview deployment | Not stated                                                                                                   | When `IS_TEST` is `true`, or `PREVIEW_ORIGIN_PATTERN` equals the constant in `convex/lib/previewOrigin.ts` (the guard `seed:demo` uses), an unset variable reads its test value: 500 basis points, 200 cents, `false`. Previews and staging set none of them, so demo seasons price at 5% and $2.00                                        |
| Unset anywhere else                   | Not stated                                                                                                   | `feeSettings` throws `fee_settings_unset` naming the variable, on production and on cloud dev deployments, which set all three as "Environment variables" above says                                                                                                                                                                       |
| Set but invalid                       | Not stated                                                                                                   | `feeSettings` throws `fee_settings_invalid` naming the variable, on every deployment, including for an empty or whitespace value. An invalid value never reads as the test value. No error names a value                                                                                                                                   |
| Production deploy check               | The three `STRIPE_*` names and the key's prefix                                                              | Also fails when any of the three fee variables is unset or breaks its rule. The values are not secrets, but they are compared in memory and never printed. `scripts/check-deploy-env.mjs` keeps its own copy of the rules, because Node cannot resolve the extension-less imports of `feeSettings.ts`; both test files run the same values |

**Why.** A later change of the owner's [fee values](../product/requirements.md#payments) changes a variable, not code. Production runs the deploy check before the deploy, and `fee_settings_unset` and `fee_settings_invalid` stop a season's publish as a second guard, so production never prices with the test values.

**The sandbox scratch test** runs before the first production release with payments (the amendment above).

## Amendment: Checkout expiry and check (2026-12-27)

#1031 builds the first payment, the team price. These details differ from the decisions above.

| Part of this ADR                           | Was                                                     | Now                                                                                                                                                                                 |
| ------------------------------------------ | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Decision 2A, `expires_at`                  | Now + 30 minutes                                        | Reserve time + 35 minutes, stored on the payment with every other session parameter. A create that failed is retried under the same key while at least 31 minutes are left          |
| Decision 5, what changes a payment         | Webhook events only                                     | Webhook events, or the Checkout check: a scheduled action that reads the session from Stripe 15 minutes after its expiry and applies the same transition with the same cross-checks |
| Decision 6, session id of a Checkout event | Must equal the stored one, once set                     | Must equal the stored one, which must be set. An event that arrives before the id is stored records `rejected_mismatch`, and the Checkout check applies its result                  |
| Decision 7, the fake's session URL         | The `success_url`, with Stripe's `session_id` filled in | The `success_url` as it is. It names the system's payment id, so no `session_id` is needed                                                                                          |

**Why.** Stripe refuses an `expires_at` under 30 minutes away, so a value of exactly 30 minutes fails on any delay and leaves no time to retry. A lost webhook delivery would otherwise hold a team's payment and its reserved places until someone resends the event from the Dashboard.

**When the check stops.** It asks again every 15 minutes while the session is open or Stripe fails, and every 24 hours while a bank payment is in progress. It stops 14 days after the expiry, and as soon as the session does not match the payment, each with a log line that names the payment. After a mismatch the payment stays pending until someone acts on that line.

## Amendment: a simulated Checkout finishes on staging (2026-12-27)

The owner has not asked for or approved this. The project's coordinator chose it as an easily reversed default, so that the payment screens can be reviewed on staging before go-live, and the owner can reverse it. To reverse only this part, make `paymentsAvailability` in `convex/payments/availability.ts` treat simulated payments as not configured. To reverse the whole simulation, make `paymentsSimulated` in `convex/lib/stripeConfig.ts` return `false`.

It extends "Amendment: simulated payments on staging" above.

| Part of this ADR                                           | Was                                                                        | Now                                                                                                                                                   |
| ---------------------------------------------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Decision 7, staging row, Payments                          | An org admin connects a pretend account, and paying reads "not configured" | Paying works too, through the fake gateway, for an organization whose account is `active`. The team page shows the simulation notice                  |
| Checkout expiry and check, when the check first runs       | 15 minutes after the session expires                                       | The same, and on staging also 8 seconds after the session is stored, because no webhook reaches staging                                               |
| Decision 7, what the fake returns for a session it created | `open` until a test sets another state                                     | The same under `IS_TEST`. On staging, `complete` and `paid`, with the recorded account and amount, `usd`, and the PaymentIntent `pi_fake_<paymentId>` |

- **What marks it paid.** The Checkout check applies the fake's answer through `applyCheckoutSession`, with the same cross-checks as an event. No other code marks a payment paid, and no public function is added.
- **Guard.** `paymentsSimulated()` alone decides the early check and the paid answer. The fake's `checkoutSession` query refuses first wherever the fake is not selected. So a payment left pending by the simulation stays pending if a key is set, or if any of the three staging values changes.
- **Not simulated.** A failed, expired, cancelled, or bank payment, a refund, a dispute, and a platform bill. Stripe's Checkout page is never shown on staging. E2e covers those states under `IS_TEST`.

## Amendment: one invoice item per season and reason (2026-12-27)

#1035 records the first billed fees: the floor of each free-season roster entry, and the shortfall of each paid payment. Billing one is a database write in the transaction that makes the fee owed. The fees of one season and reason share a `billedFeeGroups` row, and the monthly run (#1039) turns each group into one invoice item.

| Part of this ADR                                     | Was                                                                                         | Now                                                                                                                                                                                 |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Decision 3A, first bullet                            | Each fee becomes a pending invoice item when it is billed, key `invoice-item:<billedFeeId>` | Each fee is a `billedFees` row with no Stripe call. At the monthly run, each pending group becomes one invoice item with the sum of its fees, key `invoice-item:<billedFeeGroupId>` |
| Decision 3, "When a fee is billed"                   | It becomes a `billedFees` record and a pending invoice item at that moment                  | It becomes a `billedFees` record, counted in its group, at that moment                                                                                                              |
| "Monthly platform bill"                              | Each billed fee is one pending invoice item, described by its season and reason             | Each season and reason is one invoice item. The per-player detail stays in `billedFees`. The total is still the sum of amounts fixed when billed, with nothing recomputed           |
| "Fee rules mapped to Stripe objects", `billedFees`   | Holds the invoice item id                                                                   | Holds its `groupId`. `billedFeeGroups` holds the organization, season, reason, count, amount, and status, and later the invoice item id                                             |
| Decision 5, idempotency key of "Create invoice item" | `invoice-item:<billedFeeId>`                                                                | `invoice-item:<billedFeeGroupId>`                                                                                                                                                   |
| Decision 5, `account.application.deauthorized`       | Pending invoice items are invoiced at once                                                  | Pending groups are invoiced at once                                                                                                                                                 |

**Why.** Stripe allows at most 250 invoice items on an invoice ([invoice items](https://docs.stripe.com/api/invoiceitems/create)), so one item per fee would refuse the bill of a free season with 300 players. A free-season fee is also billed wherever a team's confirmation is refreshed, account deletion included, and that code can only use the database.

**The run closes a group first.** #1039 moves a group out of `pending` in a mutation before it calls Stripe, so a fee billed during the run opens a new group. It stores the item id on the group before invoicing, so a retry after Stripe's 24-hour key window finds the id.

Recommendation row 3 is unchanged: one-off monthly invoices to the customer-configured account.

## Amendment: place reuse before the season starts (2026-12-27)

#1036 makes a player added after the team has paid inactive until their fee is paid (rule 5), and lets a paid place pass on. Leagues have no schedule yet, so the season's start date stands in for the first scheduled game.

| Part of this ADR                                                              | Was                                                                         | Now                                                                                                                                                                                                                                                               |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Roster removal after payment", until when a removed player's place is reused | Until the season's first scheduled game                                     | Until the season's start date begins, read in UTC−12 as the registration deadline is, by when the player left. #1064 makes it the earlier of that and the first scheduled game, never later                                                                       |
| The same, what happens to the slot                                            | The removed entry's slot becomes a free prepaid slot                        | The entry's `feeAssessments` row keeps naming it and gets `releasedAt`. One new free row takes over with the same payment or billed fee and `releasedFromAssessmentId`: `billed` when the released row was, otherwise `prepaid_slot`. So a place is replaced once |
| The same, an account deleted                                                  | Not stated                                                                  | As a removal. A deleted entry has no time of leaving, so its place passes on only when the team is looked at again before the start date                                                                                                                          |
| The same, a player removed while their payment is pending                     | Not stated                                                                  | The place passes on once the payment is paid, if they left before the start date. The exception: their account is deleted too and the payment is paid after the start date, and then the place stays theirs                                                       |
| A team payment's `count`                                                      | The larger of the roster and the minimum, less the entries already paid for | Also less the free places already paid for, so a team never pays for one paid place twice. The place of a leaver whose own payment is still pending is not counted, because that Checkout may expire                                                              |

**Late additions.** With a player price, the Checkout is stored with the kind `late_addition`. Without one, the floor is billed in the transaction that adds the player, once the team price is paid. While the team payment is pending nothing is billed, because its places may still cover the player.

## Amendment: refunds and disputes beside a paid payment (2026-12-27)

#1038 records what Stripe says about refunds and disputes, with the fee kept (Recommendation row 6). `paid` keeps its meaning, "the fee was carried", so nothing that reads it changes, and a refund and a dispute on one payment can both show.

| Part of this ADR                                        | Was                                                                       | Now                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Fee rules mapped to Stripe objects", `payments` status | Includes `refunded`, `partially_refunded`, `disputed`, and `dispute_lost` | `pending`, `paid`, `failed`, or `expired`. A refund is `refundedAmount` (the total) and `refundedAt`; a dispute is `disputeId`, `disputeAmount`, `disputeStatus` (`open`, `closed`, or `lost`), `disputeNeedsResponse`, `disputeEvidenceDueBy`, and `disputeEventCreated`                            |
| Decision 5, events of `POST /stripe/webhook/connect`    | No `charge.dispute.updated`                                               | `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.updated`, `charge.dispute.closed`, `account.updated`, `account.application.deauthorized` |
| Decision 5, `charge.refunded`                           | Payment `refunded` or `partially_refunded`                                | The payment stays `paid`. `refundedAmount` only rises, so a late event changes nothing                                                                                                                                                                                                               |
| Decision 5, `charge.dispute.created` and `.closed`      | Payment `disputed`, then `paid` or `dispute_lost`; org admins are told    | The payment stays `paid`. `created`, `updated`, and `closed` share one rule: the newer event wins, one of the same second never reopens a finished dispute, and another dispute replaces only a finished one. Org admins are told on the Payments page and in Needs your attention, from #1065       |
| Decision 5, `application_fee.created`                   | The fee id is stored on the payment                                       | No handler: only a fee refund by the platform would need the id                                                                                                                                                                                                                                      |
| Decision 5, `application_fee.refunded`                  | Refunded fee amount recorded, and flagged for owner review                | Recorded as `owner_review`, with no amount stored                                                                                                                                                                                                                                                    |

**Finding the payment.** The handlers match the event's PaymentIntent, then check the organization that owns the account, the payment's account, the currency, and the amount (a refund's charge must equal the payment, a dispute may be for a part of it). An organization's own charges match no payment and are ignored. The payment is found whether or not its roster entry is still on the roster, so a player who was removed during Checkout, rostered again, and paid twice can get either payment back.

**Known gaps.** A refund or a dispute that arrives before the event that marks its payment paid is ignored, because the PaymentIntent is not stored yet. A later event for the same charge carries the total or the current state, but a full refund has no later event, so it shows only in Stripe. A refund that fails at the bank after `charge.refunded` still reads as refunded, and a smaller refund after it changes nothing. A payment stores only its newest dispute, so after two lost partial disputes the amount shown as owed is too high by the first.

## Amendment: offline payments (2026-12-27)

#1037 lets an organizer of the league or an org admin mark a team price or a player price as paid outside the platform. It makes no Stripe call.

| Part of this ADR                                                         | Was                             | Now                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------ | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| "Fee rules mapped to Stripe objects", where an offline payment is stored | Not stated                      | An `offlinePayments` row with the fee's inputs and parts, never a `payments` row, so the Checkout code, its events, and refunds never meet a payment with no Stripe objects. Only `convex/payments/offline.ts` writes it                                                                                     |
| The fee table, "Offline payment of a team or an entry (proposed)"        | As the online payment, proposed | Accepted. The base is the listed price and the count is the one Checkout reserves, so a mark never bills less than the online payment. The whole fee is one billed fee with the reason `offline`, in the same transaction. The places it is the first to pay for are `billed`, entries and free places alike |
| Decision 3, undoing a mark                                               | Not stated                      | A mark is final ([requirements](../product/requirements.md#free-seasons-and-offline-payments)). Removing the player or deleting an account leaves the row and its fee                                                                                                                                        |
| Decision 3, who can be billed                                            | Not stated for an offline mark  | A mark is refused (`billing_unavailable`) while the connected account is missing, `creating`, or `onboarding`, because its fee could not be invoiced. `active` and `restricted` are allowed                                                                                                                  |

**Never paid twice.** A mark is refused while a Checkout for the same price is open (`payment_in_progress`) or a bank payment is processing (`payment_processing`), and while a pending team payment holds the player's place. Checkout is refused (`already_paid`) once a mark exists. Both read the same rows in one transaction, so exactly one of a mark and a Checkout takes effect.

## Amendment: the monthly run (2026-12-27)

#1039 closes each organization's pending groups into one platform bill a month and sends it as a Stripe invoice.

| Part of this ADR                                     | Was                                                                                           | Now                                                                                                                                                                                                                                                                              |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Decision 3A, second bullet, and Recommendation row 3 | One invoice of the account's pending invoice items, `pending_invoice_items_behavior: include` | An empty draft invoice in `usd` with `exclude` and `auto_advance: false`, then one item per group attached to it by id. The invoice is finalized with `auto_advance: true`, so Stripe emails it                                                                                  |
| Decision 3A, when it runs                            | The 1st, 06:00 UTC                                                                            | The 1st, 06:07 UTC, off the top of the hour that Convex asks scheduled work to avoid                                                                                                                                                                                             |
| Decision 3A, which organizations and fees            | Every organization with pending items                                                         | Organizations whose account is `active` or `restricted`. A bill takes the oldest 250 groups, Stripe's limit. Other groups stay `pending` for a later month                                                                                                                       |
| "Fee rules mapped to Stripe objects", `billedFees`   | Status `pending`, `invoiced`, `collected`, `uncollectible`                                    | No status. A `billedFeeGroups` row is `pending`, then `invoiced` with its `platformBillId`, item description, and item id. Its bill's status says whether it was collected                                                                                                       |
| The same, `platformBills`                            | Organization, Stripe invoice id, period, amount, status                                       | Also the connected account it was closed for, the hosted link, and the due date. Status `draft`, `open`, `paid`, `void`, or `uncollectible`. `past_due` follows in #1040                                                                                                         |
| Decision 5, invoice events                           | Update the bill and the billing state                                                         | A bill only moves forward: `draft`, `open`, then `uncollectible`, then `paid` or `void`, which are final. An event for another account, currency, or total is `rejected_mismatch`, and one for no known bill is `ignored_unknown_bill`. `invoice.payment_failed` changes nothing |

**Why `exclude`.** `include` takes whatever is pending on the account, so an item left by a lost response could be billed next to its replacement. With items attached by id, the invoice holds only what the run put there, and the run can compare its total with the bill.

**No fee is billed twice or lost.** One transaction creates the bill and moves its groups out of `pending`, with no Stripe call. Sending it stores each Stripe id before the next call, and every key and parameter comes from what that transaction stored. An hourly cron sends again each bill still in `draft`.

**After Stripe forgets a key.** A response lost more than 24 hours ago can leave an unused draft, which is never finalized, or a second item on the invoice. The invoice is finalized only when its total equals the bill's, so a second item stops it until the owner deletes that item ([hosting, A platform bill that does not match](../process/hosting.md#a-platform-bill-that-does-not-match)).

**Not yet proven.** The sandbox scratch test must show that Stripe invoices a v2 `customer_account`, returns `customer_account` on the invoice and its events, accepts items attached by invoice id, and emits `invoice.sent` after the finalize.

## Amendment: a season or a tournament (2026-12-27)

#1044 lets a captain pay a tournament's team price through the code that charges a season's.

| Part of this ADR                                                                                           | Was                                      | Now                                                                                                                                                                                                                                  |
| ---------------------------------------------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| "Fee rules mapped to Stripe objects", `payments`, `feeAssessments`, `billedFees`, `billedFeeGroups` parent | `seasonId`                               | Exactly one of `seasonId` and `tournamentId`                                                                                                                                                                                         |
| "Amendment: one invoice item per season and reason", the group                                             | One pending group per season and reason  | One per season or tournament and reason. Each parent has its own index, because every tournament's row has the same missing `seasonId`, so the season's index would return a group of another tournament, or of another organization |
| "Amendment: the monthly run", the item description                                                         | League, season, and reason               | The same for a season. For a tournament, its name and the reason                                                                                                                                                                     |
| "Application fee calculation", the count of a team payment                                                 | The larger of the roster and the minimum | The same. A tournament's minimum is its players per side, so a 2v2 team pays for 2 places                                                                                                                                            |

**Not yet.** An offline payment of a tournament's price is refused until #1155, so `offlinePayments` rows name a season only.

## Amendment: place reuse in a tournament (2026-12-27)

#1045 applies the season's fee rules to every tournament roster entry: the player price, late additions, the billed fees of a free tournament, and whether a team is confirmed. One rule differs, because a tournament has games before a league has a schedule.

| Part of this ADR                                                                                 | Was                                     | Now                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------------ | --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Amendment: place reuse before the season starts", until when a removed player's place is reused | Until the season's start date begins    | The same for a season. For a tournament, until its start date begins or its first pool or bracket game is made, whichever is earlier, by when the player left                                                                                                                                                                                                                                                                                                                                                                             |
| The same, making the games again                                                                 | Not stated                              | Changes nothing: `tournaments.firstGameAt` is set once and never cleared                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| The same, moving the start date                                                                  | No function moves a season's start date | A tournament's can. Moved before it has come, places pass on until the new date. Once it has come in a tournament with a team, moving it later stores that date's first moment as `tournaments.firstStartAt`, and places never pass on again, also after an Undo. Otherwise an organizer could move the date, swap players at no fee, and move it back. A date that had already come when it was saved over one still ahead does not count: `tournaments.dueStartDate` keeps the one that was ahead, so undoing a mistake changes nothing |

## Amendment: offline payments of a tournament (2026-12-27)

#1155 lets an organizer of the tournament or an org admin mark a tournament's team price or player price paid outside the platform.

| Part of this ADR                                                      | Was                                       | Now                                                                                                                                          |
| --------------------------------------------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| "Amendment: offline payments", the parent of an `offlinePayments` row | A season                                  | Exactly one of `seasonId` and `tournamentId`, as for `payments`                                                                              |
| "Amendment: a season or a tournament", "Not yet"                      | A mark on a tournament's price is refused | A mark is taken, with the refusals and the fee of a season's mark. Its billed fee joins the tournament's own group with the reason `offline` |

## Amendment: a registration as a payment's parent (2026-12-27)

#1046 lets a person pay for a camp session, a training series, or one class as they register, through the code that charges a team price.

| Part of this ADR                                                                                | Was                                                                  | Now                                                                                                                                                                   |
| ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Amendment: a season or a tournament", the parent of a `payments` row                           | Exactly one of `seasonId` and `tournamentId`, with a `teamId`        | The same, or, with the kind `registration`, exactly one of `campRegistrationId` and `trainingRegistrationId` and no `teamId`. The other tables' parents do not change |
| "Fee rules mapped to Stripe objects", the fee record                                            | One `feeAssessments` row for each place the fee is first charged for | The payment itself for a registration, with a count of 1. Nobody replaces a person in a registration, so no place passes on and no `feeAssessments` row is written    |
| The same, a shortfall                                                                           | A billed fee                                                         | None can arise, because a camp or training price is at least the floor plus $0.50. The reserve throws before it writes if one does                                    |
| Decision 5, `checkout.session.*`, `charge.refunded`, `charge.dispute.*`, and the Checkout check | Apply to a team's payments                                           | The same code applies to a registration's, and skips the fee assessments and the team's confirmation                                                                  |

**The place is kept.** The registration is written before Checkout opens, so a Checkout that is left, fails, or expires leaves a place whose price is due. An organization that cannot take payments gives nobody a priced place, by registration or from a waitlist.

**A series in place of a paid class.** A series registration deletes the participant's single classes. One that is paid, or whose payment is pending, refuses the series until #1047 credits it, so no payment loses its registration.

**A deleted account.** Its registrations go and its payment rows stay, so a later event still finds its payment.

**Not yet.** A camp or training price cannot be marked paid offline until #1163, and a free registration bills no fee until #366.

## Amendment: a class credit (2026-12-28)

#1047 lets a participant with paid single classes move to the whole series and pay the series price minus what they paid for those classes, never below $0 ([requirements, Prices, places, and publishing](../product/requirements.md#prices-places-and-publishing)).

| Part of this ADR                                                                       | Was                                                     | Now                                                                                                                                                                 |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Amendment: a registration as a payment's parent", "A series in place of a paid class" | A paid class, or one with a pending payment, refuses it | Only a pending payment refuses it. A paid class is credited                                                                                                         |
| The same, the fee record of a registration                                             | Its own payment, with a count of 1                      | For a series that replaced a paid class, the class payment, which names it in `creditedToRegistrationId`. The series payment has a count of 0: the percentage alone |

**The credit is fixed at the switch.** The transaction that deletes the class rows adds up their `paid` payments: each one's `base`, less what was refunded, and less a lost dispute. The sum is stored on the series registration as `creditCents`. The class rows are gone after it, so nothing is credited twice, and a refund or a lost dispute that comes later changes no price.

**Under $1.00 left, the series is paid.** No Checkout opens and `payments.start` refuses `already_paid`, because Stripe's minimum charge is $0.50 and the fee must fit above it. The organization then needs no active account for that registration.

**A series with no price** stores no credit. The class payment still names it, so #366 can see that the floor was carried.

## Amendment: past-due bills (2026-12-28)

#1159 finds the platform bills that are unpaid after their due date and shows them to the org admins with a link that works. #1040 adds the restrictions.

| Part of this ADR                                           | Was                                             | Now                                                                                                                                                                                                    |
| ---------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Decision 3, "Unpaid bill", what triggers `past_due`        | A daily cron finds an `open` bill past its date | An hourly cron asks Stripe about each `open` bill past its date, applies the answer, and marks the bill only if Stripe says `open` and no payment on the invoice is `processing` or has just succeeded |
| The same, the 14 days                                      | From Stripe's due date                          | Also from when the bill became `open`, stored as `openedAt`. Stripe counts `days_until_due` from the draft, so a bill finalized late would have less                                                   |
| "Amendment: the monthly run", the order of a bill's status | `draft`, `open`, `uncollectible`, then final    | `draft`, `open`, `past_due`, `uncollectible`, then `paid` or `void`. Stripe has no `past_due`: its `open` for such a bill updates the link and the due date, and keeps the status                      |
| Decision 5, a lost invoice event                           | Not stated                                      | The same check asks about every `past_due` and `uncollectible` bill too, so a payment shows at most about an hour late. An organization that has paid is never marked for a lost event                 |

**No clear answer marks nothing.** Stripe leaves `payments` off an invoice unless the request expands `payments.data.payment.payment_intent`. An answer without it, one whose list stops short, one for another account, currency, or total, or a failed call leaves the bill as it was, and the next hour asks again.

**The link.** A hosted invoice link [expires 30 days after the due date](https://docs.stripe.com/invoicing/hosted-invoice-page.md), and one read through the API works for at least 10 more days. The check stores the link it reads, so the pages never show an expired one.

**A bank payment made after the bill is past due** changes nothing until it settles, which takes up to 4 business days. `invoice.paid` then makes the bill `paid`.

## Amendment: a past-due bill pauses billed additions (2026-12-28)

#1040 builds the restrictions of Decision 3, "Unpaid bill".

| Part of this ADR                                   | Was                                                                                       | Now                                                                                                                                                                                                              |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Decision 3, "Unpaid bill", what `past_due` stops   | Publishing a season, an offline mark, and a season roster entry whose fee would be billed | The same for a tournament. A team's registration, a promotion from a waitlist, and a free agent's place count as roster entries. All refuse with the code `platform_bill_past_due`, before the first write       |
| The same, an entry whose fee is not billed         | Not stated                                                                                | Goes on: one with a player price to pay, one in a place that is already paid for, one whose team still owes the team price, and a place on a waitlist                                                            |
| The same, "until the owner clears" `uncollectible` | No way to clear it                                                                        | The owner runs `billing:clearRestriction`, which stores `restrictionClearedAt` on the bill. It then restricts nothing, no page shows it as past due, and the hourly check skips it. Its later events still apply |
| The same, `void`                                   | Lifts the restrictions                                                                    | Also forgives the fees: their groups stay on the voided bill, so no later bill takes them                                                                                                                        |

**Nothing is stored about the pause.** Each action reads the bills, so `paid`, `void`, or a clear lifts it for the next press.

**Players learn no reason.** The code reaches the browser, but the page says only that joining is paused.

## Amendment: free camp and training registrations (2026-12-28)

#366 bills the floor for a registration that no payment carries a fee for.

| Part of this ADR                                                                             | Was                                                                 | Now                                                                                                                                                                                          |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Amendment: a season or a tournament", the parent of a `billedFees` or `billedFeeGroups` row | Exactly one of `seasonId` and `tournamentId`                        | Exactly one of `seasonId`, `tournamentId`, `campId`, and `trainingId`, each with its own index. The parent of `payments`, `offlinePayments`, and `feeAssessments` does not change            |
| "Amendment: a registration as a payment's parent", "Not yet"                                 | A free registration bills no fee                                    | It bills one floor, with the reason `free_season`, in the transaction that writes the registration. The fee names the registration. A place on a waitlist bills nothing until it is promoted |
| "Amendment: the monthly run", the item description                                           | League, season, and reason, or the tournament's name and the reason | The same. For a camp or a training program, its name and "Free registration: 3 registrants"                                                                                                  |
| "Amendment: a class credit", the count of a series payment                                   | 0 after a paid class, otherwise 1                                   | Also 0 after a class whose floor was billed. The series stores `floorCovered` in both cases, and a series with no price then bills nothing                                                   |
| "Amendment: a past-due bill pauses billed additions", what is refused                        | Seasons and tournaments                                             | Also a registration, or a promotion from a waitlist, that would bill a floor                                                                                                                 |

**A fee is never taken back.** It stays when the class it was for is replaced, and when the registrant deletes their account.

**No backfill.** Production has never opened camp or training registration, and staging clears its data on every build. A program with no copied fees bills nothing.

## Amendment: offline payments of a registration (2026-12-28)

#1163 lets an organizer of the camp or training program or an org admin mark a registration's price paid outside the platform. The owner decided it on 2026-12-27: "Yes, and bill the fee".

| Part of this ADR                                                                       | Was                                                           | Now                                                                                                                                                                                                                             |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Amendment: offline payments of a tournament", the parent of an `offlinePayments` row  | Exactly one of `seasonId` and `tournamentId`, with a `teamId` | The same, or, with the kind `registration`, exactly one of `campId` and `trainingId`, the id of the registration, and no `teamId`                                                                                               |
| "Amendment: a registration as a payment's parent", "Not yet"                           | A camp or training price cannot be marked                     | It can, with the refusals of a team's mark. A price the class credit covers is refused `already_paid`, and a registration with no price `not_priced`, because its floor is already billed                                       |
| The same, the fee record of a registration                                             | Its own payment                                               | Its payment, or its mark. The mark's fee is what a Checkout of the same registration would carry, as one billed fee with the reason `offline` in the camp's or the training program's group. No `feeAssessments` row is written |
| "Amendment: a class credit", what the credit adds up                                   | The `paid` payments of the replaced classes                   | Also the marks of the replaced classes, each at its `base`. Each names the series in `creditedToRegistrationId`                                                                                                                 |
| "Amendment: free camp and training registrations", when a series stores `floorCovered` | After a class that was paid online or whose floor was billed  | Also after a class that was marked, whose fee took the floor                                                                                                                                                                    |

**One of two wins.** A mark and `payments.start` read the same rows in one transaction each, so a price is never both marked and in a Checkout. A mark is refused while a Checkout is open or its payment is processing.

## Amendment: a free agent's payment (2026-12-28)

#1034 lets a free agent pay the player price as they register, before they have a team. The owner decided it on 2026-12-27.

| Part of this ADR                                                                                | Was                                                 | Now                                                                                                                                                                                                                          |
| ----------------------------------------------------------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Amendment: a season or a tournament", the parent of a `payments` row                           | A `seasonId` or a `tournamentId`, with a `teamId`   | The same. A free agent's payment, of the kind `player`, names its season and the `freeAgentId`, and has a `teamId` and a `rosterEntryId` only while they are on a team                                                       |
| "Fee rules mapped to Stripe objects", the fee record of a player price                          | One `feeAssessments` row, reserved with the payment | The payment itself, with a count of 1, until placement. Placement then writes one `carried` row that names it                                                                                                                |
| The same, a shortfall                                                                           | A billed fee                                        | None can arise, because a player price is at least the floor plus $0.50. The reserve throws before it writes if one does                                                                                                     |
| "Amendment: place reuse before the season starts", the place of a player who leaves             | Stays with the team as a free place                 | Also for a free agent who deletes their account. One who is taken off the team keeps it: the row is released with no free place, the payment loses its team and entry, and the next placement attaches it again, on any date |
| Decision 5, `checkout.session.*`, `charge.refunded`, `charge.dispute.*`, and the Checkout check | Apply to a team's payments and a registration's     | The same code applies to a free agent's, before and after placement                                                                                                                                                          |

**Only a paid free agent is placed** in a season with a player price, so the entry is paid from the start and takes no place the team has paid for. A placement then charges and bills nothing, and goes on while the account is `restricted` or a platform bill is past due.

**A refund changes no place.** The platform keeps its fee, and the organizers decide whether to place someone they have refunded.

**A deleted account.** The free agent goes and the payment row stays, so a later event still finds its payment.

## Amendment: offline payments of a free agent (2026-12-28)

#1162 lets an organizer of the league or an org admin mark a waiting free agent's player price paid outside the platform.

| Part of this ADR                                                   | Was                                                                                       | Now                                                                                                                                        |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| "Amendment: offline payments", what a mark of a player price names | A team and a roster entry                                                                 | The same, or a season and a `freeAgentId`. It then has a `teamId` and a `rosterEntryId` only while the free agent is on a team             |
| The same, its fee record                                           | A billed fee and a `billed` row in `feeAssessments`                                       | The mark and its billed fee, with a count of 1, until placement. Placement then writes one `billed` row that names both, and bills nothing |
| The same, what refuses a mark                                      | The price is not priced, already paid, or being paid, or the organization can't be billed | Also `not_waiting`, for a free agent who is already on a team                                                                              |
| "Amendment: a free agent's payment", what goes with the free agent | Their payment                                                                             | Their payment or their mark. Taken off a team, they keep it, and the next placement attaches it again                                      |

**A deleted account.** The mark and its billed fee stay.

## Amendment: limits on new organizations and accounts (2026-12-28)

#1060 stops a user from leaving a platform bill behind on one organization and starting again in another. The owner decided the limits on 2026-12-07 ([requirements, Platform bill limits](../product/requirements.md#platform-bill-limits)).

| Part of this ADR                                                      | Was                                             | Now                                                                                                                                                                  |
| --------------------------------------------------------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Amendment: a past-due bill pauses billed additions", what is refused | What would add to that organization's next bill | Also a new organization, and a first connected account for any organization, to that organization's org admins and to the user who created it, wherever they press   |
| "Fee rules mapped to Stripe objects", Residual gaps, "the only lever" | The `past_due` restrictions of one organization | Also this refusal, and at most 3 organizations and 3 connected accounts per user in any 30 days                                                                      |
| Decision 6, `startOnboarding`                                         | Refused to anyone but an org admin              | Also refused by the two rules above, before any Stripe call and only while the organization has no connected account row. An account already started can be finished |

**The creator counts after they leave,** so a change of role does not end the refusal. They are not told which organization it is.

**Residual gap.** The limits are per account, so a person with several email addresses gets several limits, and one mailbox can supply several (`name+2@`). A person cannot reset them by deleting the account, because self-serve deletion is off (#1177). The cap before the first paid bill limits what each new organization can leave unpaid.

## Amendment: a cap before the first paid bill (2026-12-28)

#1072 limits what a new organization can leave unpaid. The owner decided it on 2026-12-07 ([requirements, Platform bill limits](../product/requirements.md#platform-bill-limits)).

| Part of this ADR                                                        | Was                                                            | Now                                                                                                                                                                                                     |
| ----------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Decision 3, "Unpaid bill", the `open` row                               | No restriction                                                 | None for an organization that has paid a platform bill. Before that, an action is refused with `billed_fee_cap` when its fee would take the unpaid billed fees over $100.00. Exactly $100.00 is allowed |
| The same, "No player loses an active roster entry" and its cost         | Players cannot join a past-due organization's free season      | Also, players cannot join the free season of a new organization at the cap, until it pays                                                                                                               |
| "Amendment: a past-due bill pauses billed additions", what is refused   | What `platform_bill_past_due` refuses                          | The cap refuses the same actions, with camp and training registrations, except publishing, which adds no fee                                                                                            |
| Decision 6, `payments.markOffline`                                      | Refused while the organization is `past_due` or `disconnected` | Also over the cap                                                                                                                                                                                       |
| "Amendment: limits on new organizations and accounts", "the only lever" | The `past_due` refusals and the limits per user                | Also the cap. A new organization can leave at most $100.00 unpaid through these actions                                                                                                                 |

**What counts.** The fees that wait for the next bill, and the total of each bill that is `draft`, `open`, `past_due`, or `uncollectible`. A voided bill's fees do not count, because they are forgiven. An uncollectible bill counts even after the owner ends its pause, because it is still unpaid.

**What lifts it.** One paid platform bill, whatever its amount, for good. There is no early bill: an organization at the cap waits for the monthly run.

**One transaction.** The check reads the same rows that the billed fee is written to, so two actions at once cannot both pass on the same room.

**Who is told what.** An org admin gets the cap and what lifts it. A league organizer is told to ask an org admin. A player gets the code and the page says only that joining is paused, as for a past-due bill.

**What the cap never refuses.** Checkout, a shortfall, and the fees that Stripe's events or an account's refresh record. They count toward the cap, and can take the total over it.

## Amendment: closing the Checkouts of a restricted account (2026-12-28)

#1041 closes an organization's open Checkouts when Stripe restricts its account, as Decision 5 says for `account.updated`.

| Part of this ADR                             | Was                                | Now                                                                                                                                                                                                                                                                                 |
| -------------------------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Decision 5, key of "Expire Checkout Session" | `checkout-expire:<paymentId>`      | `checkout-expire:<paymentId>:<startedAt>` for the first try, then the same with `:<attempt>`. `startedAt` is when this closing started. Stripe answers a repeated key with the first answer, so the old key could never succeed after a failure, in this restriction or a later one |
| The same, `account.updated`                  | Open Checkout Sessions are expired | Also a session that is stored after the restriction. A failed call is tried again after 1 minute, then after twice as long each time, until the Checkout expires by itself. What Stripe refuses is not tried again                                                                  |

**Closing changes no payment.** The payment becomes `expired` only through `checkout.session.expired`, or through the Checkout check when that event is lost. Stripe refuses to expire a completed Checkout, so money that arrives always counts.

**A restriction that is lifted** stops the closing: each page and each call first reads the account's status. A Checkout already closed is replaced at the next press of Pay, once its event has arrived.

## Amendment: a disconnected account (2026-12-28)

#1160 builds what Decision 5 says for `account.application.deauthorized`.

| Part of this ADR                                                         | Was                                                                       | Now                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Decision 5, `account.application.deauthorized`, pending groups           | Pending groups are invoiced at once                                       | The event's transaction closes them onto one more bill, `closedOnDisconnect`, for the disconnected account and the current month. It is one bill of at most 250 groups and at least $0.50, only for an account that could be billed. What is left waits for the next account's bill |
| The same, billed additions                                               | Blocked                                                                   | Refused with `stripe_disconnected`, with publishing, until another account can be billed. A past-due bill comes first                                                                                                                                                               |
| The same, "An org admin can onboard again"                               | Creates a new account; past payments keep their old account id            | Also a new `connectedAccounts` row. The old row stays, so the old account's events, refunds, and disputes still apply                                                                                                                                                               |
| Decision 5, key of "Create v2 account"                                   | `account-create:<organizationId>`                                         | The same for the first account, then `account-create:<organizationId>:<accountNumber>`, from 2. The old key would answer with the disconnected account                                                                                                                              |
| "Amendment: the monthly run", one bill per organization and month        | One                                                                       | One, and one more for each account disconnected in that month                                                                                                                                                                                                                       |
| "Amendment: limits on new organizations and accounts", `startOnboarding` | The limits apply only while the organization has no connected account row | Also when its newest account is disconnected. The new account counts for the user who connects it, and the old one still counts for the user who connected that                                                                                                                     |

**An open payment.** Its Checkout is on an account the platform can no longer read or close. The payment stays `pending`, because money that arrives always counts. Its payer is told to ask the organizer and gets no Pay, also after another account is connected. An event that still arrives applies. Otherwise the owner settles it with `payments.settleUnconfirmed`, once the organizer's Stripe Dashboard and the application fees in the platform's agree.

**Late and repeated events.** `disconnected` is final for a row: a check that ends later, and every `account.updated`, changes nothing. A second disconnect event closes no second bill.

**Still open.** Whether Stripe lets the platform invoice an account after it disconnects. The sandbox scratch test records it before the first production release with payments. If Stripe refuses, the bill stays a draft, tried again every hour, and counts toward the cap.

## Amendment: the owner's daily email (2026-12-28)

#1063 gives "flagged for owner review" (Decision 5) a surface. Before it, `owner_review` and `rejected_mismatch` were only a log line and a `stripeEvents` row.

Every day at 00:20 UTC, `stripe/ownerDigest.send` emails `OWNER_ALERT_EMAIL` ([ADR 0011](0011-transactional-email.md)) the events of the previous UTC day with either outcome. A day with none sends nothing. The email gives each outcome's count and what it means, then at most 50 events by time, type, event id, and connected account id. It holds no name, email address, amount, or metadata.

| Outcome             | Every case that records it today                                                                                                                                                                                                                                                                                 |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `owner_review`      | A fee refunded by hand in the platform's Dashboard; a paid Checkout whose payment is already `failed` or `expired`, also one the owner settled as not paid; a refund or a dispute of a payment that is not `paid`                                                                                                |
| `rejected_mismatch` | A Checkout event whose account, currency, amount, or session id is not the payment's, also one that comes before the session id is stored, which the Checkout check then settles; a refund or a dispute whose account, currency, or amount does not fit the payment; an invoice event that does not fit its bill |

**Order.** `owner_review` events come first, because an organization can cause any number of mismatches with sessions of its own.

**Known gaps.** The email uses the daily email quota. One that is skipped, because the quota is used up or a setting is missing, is not sent later, and its events stay only in the table and the log. What the system finds when it asks Stripe itself is no event, so it is only logged: the Checkout check (`payments.checkCheckout`), and, for a platform bill, `platformBills.sendBill` and the check of an unpaid bill (`platformBills.checkUnpaidBill`), which can also end in `rejected_mismatch`.

## Amendment: place reuse cutoff (2026-12-28)

#1073 supersedes the start-date cutoff of #1036's amendment. Its released row and replacement slot stand, and so do a tournament's limits (#1045).

A removed entry's paid place passes to the next player added only before the cutoff. The cutoff is the earlier of the season's start date and `seasons.earliestPublishedGameDate`: the earliest date any game of the season has had while published.

- **What moves it.** Publishing a game, or moving a published game earlier, lowers it. A later move, an Undo, or a delete never raises it. Publish holds a draft dated before today, and a published game moves only to today or later, so the stored date is never lowered below today.
- **When it passes.** Both dates are calendar dates read at UTC−12 (`dateAtUtcMinus12`), so the cutoff passes at 12:00 UTC on that date. A game's start time has no time zone, so it does not count. A first game that starts before 12:00 UTC on its date leaves reuse open until then: before 7:00 AM Eastern, 4:00 AM Pacific, or 2:00 AM Hawaii in winter.
- **A game on its own date.** A game published, or moved, on its own date (today at UTC−12) sets a cutoff that passed at 12:00 UTC on that date, up to a day earlier. A release still pending then follows it, so an entry removed earlier that day while its payment was pending keeps its place.

## Amendment: owners connect Stripe and pay (2026-12-29)

#1228 adds the staff role Owner, above Admin. The owner decided on 2026-12-29 what only an owner can do, and an admin can't: "Payments setup, bills, owners and admins".

| Part of this ADR                                                       | Was                                                   | Now                                                                                                                         |
| ---------------------------------------------------------------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Decision 6, `stripeConnect.startOnboarding`                            | An org admin of that organization                     | An owner of that organization. An admin gets `FORBIDDEN`                                                                    |
| Decision 5, `account.application.deauthorized`, who can onboard again  | An org admin                                          | An owner                                                                                                                    |
| Decision 3, a bill that is `open`, or whose payment failed             | Org admins see the amount and the hosted invoice link | Owners see both. Admins see the amount and the due date, and are told to ask an owner. The server never sends them the link |
| "Amendment: past-due bills", who gets the link                         | Org admins                                            | Owners                                                                                                                      |
| "Amendment: limits on new organizations and accounts", a past-due bill | Refuses its org admins and its creator                | Refuses its owners, its admins, and its creator                                                                             |

**What does not change.** Owners and admins both read the account's status, the open disputes, the next platform bill, and the platform bills, and both mark payments offline.
