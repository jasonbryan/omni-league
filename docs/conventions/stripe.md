# Stripe conventions

Applies to any code that creates charges, subscriptions, refunds, or invoices, onboards connected accounts, or handles Stripe events. Decisions: [ADR 0001](../decisions/0001-core-platform.md) (Stripe), [ADR 0012](../decisions/0012-stripe-connect.md) (Connect, the application fee, webhooks, testing).

## Keys and modes

- Agents use test keys only (`sk_test_…`, `pk_test_…`) from a Stripe **sandbox** the owner created, stored as Convex environment variables, never in the repo.
- Sandbox keys go only on owner-named cloud dev deployments. Previews and staging get no Stripe variable; the deploy check fails if one is set (ADR 0012, Decision 7). Staging runs on the fake gateway instead.
- Live-mode keys, live webhook endpoints, and live product/price configuration belong to the owner and change only through `gate:production`.

## Client

- Use the `stripe` package in Convex's default runtime: `new Stripe(key, { httpClient: Stripe.createFetchHttpClient(), apiVersion: '2026-09-30.endive' })`. No `"use node"` for Stripe code.
- Every Stripe call goes through `convex/stripe/gateway.ts`. It returns the fake gateway under `IS_TEST`, and on staging when `STRIPE_SECRET_KEY` is unset; `usesFakeStripe` in `convex/lib/stripeConfig.ts` is the one test for it ([ADR 0012, Amendment: simulated payments on staging](../decisions/0012-stripe-connect.md#amendment-simulated-payments-on-staging-2026-12-27)). Everywhere else the real gateway answers, and throws `stripe_not_configured` before any network call when the key is unset.
- A function that only the fake gateway calls starts with `assertUsesFakeStripe`. A screen shows `SimulatedPaymentsNotice` when `payments.configured` returns `simulated`.
- Two steps run only in the simulation, and `paymentsSimulated` alone decides both: `payments.storeCheckoutSession` schedules an early Checkout check, and the fake gateway answers it with a paid session. No other code asks whether payments are simulated before it changes a payment ([ADR 0012, Amendment: a simulated Checkout finishes on staging](../decisions/0012-stripe-connect.md#amendment-a-simulated-checkout-finishes-on-staging-2026-12-27)).
- External calls happen only in actions and HTTP actions (Convex conventions).

## Connect

- Each organization has one v2 `Account`: `dashboard: full`, `fees_collector: stripe`, `losses_collector: stripe`, with the `merchant` and `customer` configurations. Onboarding uses Stripe-hosted Account Links.
- Player and team payments are **direct charges**: a Checkout Session created with the `Stripe-Account` header and `payment_intent_data.application_fee_amount`.
- Only org admins of that organization start onboarding or read its status.
- The connected account id comes only from Stripe's API response. No public function takes an account id, amount, fee, or currency as an argument. Only an organizer's price edit (`seasons.create`, `seasons.setPrices`, `tournaments.create`, `tournaments.setPrices`, `trainings.setPrices`, `campSessions.add`, `campSessions.setPrice`) takes a price, in cents; no payment function takes one.
- The application fee is the **greater of** a percentage of the payment and a per-player floor for the roster entries and prepaid slots the payment pays for the first time (ADR 0012, "Application fee calculation"). Compute every fee, on Checkout and on a bill, with the one server helper `convex/payments/fee.ts`, never inline.
- The helper uses integer cents only: the percentage in basis points (`APPLICATION_FEE_PERCENT_BPS`) and the floor in cents (`APPLICATION_FEE_FLOOR_CENTS`), both copied onto the season, tournament, camp, or training program at publish; a camp published before its sessions could have prices takes them with its first price. Round only the percentage part, once per payment, half up to the cent.
- Read the three fee settings, `APPLICATION_FEE_PERCENT_BPS`, `APPLICATION_FEE_FLOOR_CENTS`, and `APPLICATION_FEE_SHOWN_TO_PAYER`, only through `feeSettings(env)` in `convex/payments/feeSettings.ts`, which checks them (ADR 0012, "Amendment: fee settings").
- `application_fee_amount` must be positive and below the charge. Send at most `amount − 50` cents and bill the rest as a shortfall. Omit the parameter when the carried fee is 0.
- Store the fee inputs and parts on the payment record, so every fee can be recomputed from it.
- Fees that no payment carries are **billed**: a `billedFees` row, written only by `convex/lib/feeAssessmentWrites.ts` in the transaction that makes the fee owed, with no Stripe call. Nothing is recomputed at invoice time. An offline payment bills its fee in the mutation that records it; no other path marks a team, an entry, or a registration paid outside Checkout ([ADR 0012, Amendment: one invoice item per season and reason](../decisions/0012-stripe-connect.md#amendment-one-invoice-item-per-season-and-reason-2026-12-27)).
- A payment of the kind `registration` names one camp or training registration and no team, season, or tournament, and is that registration's fee record. So is an `offlinePayments` row of that kind, which also names the camp or the training program. Read what a registration owes, and whether it is paid, only through `convex/payments/registration.ts`, which takes off a class credit ([ADR 0012, Amendment: a class credit](../decisions/0012-stripe-connect.md#amendment-a-class-credit-2026-12-28)) and counts no second floor for a series with `floorCovered`.
- Every other `payments` or `offlinePayments` row, and every `feeAssessments` row, names exactly one parent, a season or a tournament, with the fields `parentFieldsOf` answers (`convex/lib/parent.ts`). A `billedFees` or `billedFeeGroups` row also takes a camp or a training program, with the fields `feeParentFieldsOf` answers. Look a row up by the index of its own parent: `eq('seasonId', undefined)` matches the rows of every tournament.
- The monthly run is `convex/platformBills.ts`. `closeBill` moves an organization's pending `billedFeeGroups` rows (one per season, tournament, camp, or training program and reason) onto a draft bill in one transaction with no Stripe call. `sendBill` then creates the invoice on the organization's account (`customer_account`) and one item per group, and resumes from the stored ids after a failure. So never delete a fee, a group, or a bill, and never build a key or a parameter from anything the close did not store ([ADR 0012, Amendment: the monthly run](../decisions/0012-stripe-connect.md#amendment-the-monthly-run-2026-12-27)).
- A sent bill is marked `past_due` only by `platformBills.checkUnpaidBill`, which asks Stripe first and applies the answer. An answer that fails, does not match, does not say whether a payment is processing, or shows a payment that succeeded on an invoice still `open` marks nothing. `past_due` is never sent to the page as a status, because an earlier release has no words for it. Read what an organization owes after its due date with `overdueBillsOf` (`convex/lib/billingRestrictions.ts`) ([ADR 0012, Amendment: past-due bills](../decisions/0012-stripe-connect.md#amendment-past-due-bills-2026-12-28)).
- `platformBills` rows are written only by `convex/lib/platformBillWrites.ts`, which moves a bill's status forward only. An invoice is finalized or applied only when its account, currency, and total match the bill.
- Billing runs only when `billsPlatformFees` (`convex/lib/stripeConfig.ts`) says so: never without a Stripe key, and never while payments are simulated.
- A roster entry is active only when its place is paid for. Ask `isEntryActive` or `activeRosterEntryIds` (`convex/lib/teamConfirmation.ts`), never the roster status alone, before a player appears in a score report or a stat line.
- A paid place passes on when its player leaves before the start date and, in a tournament, before `firstGameAt` and `firstStartAt`: `placePassesOn` (`convex/lib/placeReuse.ts`) is the one rule, for the server and the page. The exception is what a free agent paid before they were placed, which leaves the team with them on any date. So no function may move a season's start date that has passed, and one that moves a tournament's goes through `updateTournamentDetails`, which sets `firstStartAt` and `dueStartDate`. No function may clear or move a tournament's `firstGameAt`, which `markFirstGame` (`convex/lib/tournamentBracket.ts`) sets once. Everything that makes a tournament's pool games or bracket calls it.
- Every reader of a player's payment matches each kind in `PLAYER_PAYMENT_KINDS` (`convex/lib/payments.ts`).

## Flows

- A payment's price and amount come from the server (Convex), never from the client.
- Every way a team takes a place in a season or a tournament calls `assertTeamPlacePayable` (`convex/payments/teamPlace.ts`) before its first write, so no team takes a place that nobody can pay for. Joining a waitlist takes no place and does not call it.
- Every way a person takes a place in a camp session, a training series, or a class calls `assertPlacePayable` (`convex/payments/registration.ts`) after its own checks and before its first write. A series calls `assertSeriesPayable` in the same file instead, because its classes can leave nothing to pay, or have collected the floor already. A place with no price adds a billed fee, so both refuse it with `platform_bill_past_due` while the organization has an overdue bill. Joining a waitlist calls neither.
- Every way a roster entry joins an existing team calls `assertEntriesPayable` (`convex/payments/playerEntry.ts`) before its first write, with the number of entries it adds: with a player price, an entry that no free prepaid slot covers is refused while the organization takes no payments. The one exception is the placement of a free agent who has paid: their payment moves to the entry, so nothing is left to charge. A page shows what the entry costs from `quoteNewEntry` in the same file, which counts the fee as the charge does.
- Registering as a free agent calls `assertFreeAgentPayable` (`convex/payments/freeAgent.ts`) after its own checks and before its first write, so nobody registers who then can't pay.
- Every user action that adds a billed fee goes through `assertTeamPlacePayable`, `assertEntriesPayable`, or, for a camp or training place, the two functions above, which refuse it with `platform_bill_past_due` while the organization has an overdue bill. An offline mark checks `billingRefusal` (`convex/lib/billingRestrictions.ts`) itself, and publishing a season or a tournament calls `assertNoBillingRefusal`. Checkout and webhooks never call any of them. The refusal carries only its code, because players get it too ([ADR 0012, Amendment: a past-due bill pauses billed additions](../decisions/0012-stripe-connect.md#amendment-a-past-due-bill-pauses-billed-additions-2026-12-28)).
- A form that registers someone and then pays opens Checkout with `injectCheckoutAfterForm` (`src/app/payments/checkout-after-form.ts`): the form leaves history, and a Checkout that does not open leads to the page where the payment is still due.
- Prefer Stripe-hosted surfaces (Checkout, hosted onboarding, hosted invoice page) over collecting card or identity details in the app; card data never touches the system's code.
- Every mutating Stripe API call sends an idempotency key derived from the system's own record id, `<operation>:<recordId>` (for example `checkout:<paymentId>`). Never a random key.
- A Checkout Session's parameters (line items, email, return URLs, expiry, and carried fee) are fixed on the payment when it is reserved, and every create sends the stored values, so a retry under the same key sends the same body.
- Write Stripe ids returned by a call back through an internal mutation before doing anything else, so a retry finds them.

## Webhooks

- Two routes: `POST /stripe/webhook` (Your account, `STRIPE_WEBHOOK_SECRET`) and `POST /stripe/webhook/connect` (Connected accounts, `STRIPE_CONNECT_WEBHOOK_SECRET`). A route returns 404 when its secret is unset.
- The signature is verified against the raw body before anything else (`constructEventAsync` with the SubtleCrypto provider). Invalid or missing: 400, nothing recorded or logged.
- Both routes share one processed-event store, `stripeEvents`, keyed by event id. One internal mutation checks the id, records the event, and applies the change in the same transaction. A duplicate returns 200 and changes nothing.
- Check `event.livemode` against the deployment. Map `event.account` to exactly one organization; unknown accounts change nothing.
- A handler is registered for one route, in `convex/stripe/handlers.ts`: a platform handler never runs for an event that carries an `account`, and a Connect handler gets the row of the organization that owns it.
- A platform invoice event finds its bill by the stored invoice id. One for an invoice the system did not create is `ignored_unknown_bill`.
- Before applying a `checkout.session.*` event, check that the payment's organization owns `event.account` and that amount, currency, and session id match the stored payment.
- State transitions are monotonic: never move `paid` back, and ignore events that arrive after a later state.
- A refund or a dispute is recorded beside a payment's status (`applyRefund`, `applyDispute` in `convex/lib/paymentWrites.ts`), matched by PaymentIntent, so also for a roster entry since removed. It never changes `paid`, the fee, a fee assessment, the roster, or the team's confirmation. A refund applies when its total rises, and a dispute when its event is newer than the last one applied. Every page takes the words from `convex/lib/paymentAdjustments.ts`, and only the payer and the organizers get them.
- Call Stripe after the 2xx, from a scheduled internal action, not inside the route.
- The database is updated from webhook events or the Checkout check (`payments.checkCheckout`, which asks Stripe about a payment whose events may be lost), never from the client's redirect after checkout; the redirect only shows status. Both go through `applyCheckoutSession`, with the same checks.
- Handle at least: successful payment, failed payment, expiry, refund, and dispute for any flow that takes money; account status and disconnection for Connect; paid, failed, voided, and uncollectible for platform bills. ADR 0012, Decision 5 lists each event and its outcome.

## Tests

- Payment PRs include tests for success, failure, duplicate webhook delivery, an invalid signature, an unknown connected account, and a payment event from another organization's account.
- The fee helper has unit tests for: the percentage part larger, the floor part larger, rounding at half a cent, the cap with a shortfall, and a carried fee of 0.
- E2E and `ci` never call Stripe and hold no Stripe secret: the fake gateway runs under `IS_TEST`, and tests sign their own webhook events with per-run secrets.
- Payment code merges on the fake gateway and its tests. The first production release with payments waits for a passing sandbox scratch test (ADR 0012, amendment 2026-12-27).
- Manual verification uses a Stripe sandbox, test cards, and the Stripe CLI (installed per machine, never in `ci`) against an owner-named dev deployment.
