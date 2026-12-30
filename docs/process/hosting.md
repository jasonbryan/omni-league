# Hosting: staging and production

How staging and production are set up and checked on Netlify and Convex. Decisions: [ADR 0010](../decisions/0010-hosting-and-deployment.md) (hosting), [ADR 0008](../decisions/0008-auth-provider.md) (auth), [ADR 0009](../decisions/0009-ci-pipeline.md) (no deploy workflow), [ADR 0011](../decisions/0011-transactional-email.md) (email). Issue: #15. The flow itself is in [dev cycle, Deploy](dev-cycle.md#8-deploy).

The Netlify project (site name, `<site>` below) is **`charming-longma-28c00d`**. The site name is not a secret.

| Deploy     | URL                                                                            | Convex deployment                                                                         | Netlify context |
| ---------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- | --------------- |
| Staging    | `https://main--charming-longma-28c00d.netlify.app`                             | preview `staging`, permanent, reset to the demo data on every merge ([Staging](#staging)) | `branch-deploy` |
| Production | `https://charming-longma-28c00d.netlify.app` (private until the first release) | production (US East)                                                                      | `production`    |

## Owner setup (one time)

1. Create the Netlify project on the Free plan and link this repository through the Netlify GitHub App, installed on this repository only.
2. Production branch `production` (created at the first release); branch deploys for `main` only, public; no Deploy Previews (`netlify.toml` skips them); the production site stays private until the first release; the Deploy Request Policy keeps its default (builds only for recognized authors). Deploy logs stay **private**: agents have no Netlify access, so the owner pastes log excerpts. The orchestrator may read build logs in the owner's own Netlify session, with the owner's consent; it never changes settings or reads secrets there.
3. Create a Convex **preview** deploy key. Set the Netlify variable `CONVEX_DEPLOY_KEY` for the **Branch deploys** context only. No Production value until the first release.
4. Set the Convex **default preview environment variables** (Convex dashboard, project settings), listed under [Preview variables](#preview-variables).
5. In the Netlify UI, try to name a project with `--` (for example `deploy-preview-1--charming-longma-28c00d`) and record whether it is refused.
6. Permanent staging, once, after the first merge that deploys to `staging`: in the Convex dashboard, open the preview deployment `staging`, **Settings**, and change its expiration to never. Until then Convex deletes it 5 days after it is created, and the next merge creates it again. Repeat this step whenever `staging` was created anew.
7. Demo login password (#98), once:
   1. Generate a passphrase of 15 to 128 characters in a password manager, used nowhere else.
   2. In the Convex dashboard, open project `omni-league`, then **Settings**, **Environment Variables**, **Default environment variables for preview deployments**. Add `DEMO_ACCOUNT_PASSWORD` with that value. Do not add it to production.
   3. **If it is missing**, the build log shows `skipped:unset` for each account. The accounts are not created, the demo data is still seeded, and the orchestrator reports `Needs owner: set DEMO_ACCOUNT_PASSWORD`. Set it on the deployment `staging` too. The next merge applies it, or Netlify **Deploys**, **Trigger deploy**, **Deploy site** on `main`.
   4. **Rotating or cutting off access:** change the default value. Then change it on the deployment `staging` too: Convex copies a default only when it creates a deployment. Unsetting the variable does not remove accounts that already exist on a live deployment. Rotate instead.

## Where secrets live

- **Netlify context values only.** `CONVEX_DEPLOY_KEY` holds the preview key in the Branch deploys context. The production key goes in the Production context at the first release, and only the owner handles it.
- **Never in GitHub.** No workflow, deploy job, repository secret, environment secret, or Dependabot secret holds a deploy key or token.
- **Convex dashboard.** `BETTER_AUTH_SECRET` and `DEMO_ACCOUNT_PASSWORD` (preview-only values, the second held by the owner and never given to an agent) are Convex default preview variables.

## Preview variables

The staging deployment gets these Convex default preview variables when it is created:

| Name                     | Value                                              | Secret |
| ------------------------ | -------------------------------------------------- | ------ |
| `SITE_URL`               | `https://main--charming-longma-28c00d.netlify.app` | no     |
| `PREVIEW_ORIGIN_PATTERN` | the string below                                   | no     |
| `BETTER_AUTH_SECRET`     | a preview-only value (never the production one)    | yes    |
| `AUTH_EMAIL_DISABLED`    | `true`                                             | no     |
| `DEMO_ACCOUNT_PASSWORD`  | the owner's passphrase for the demo accounts       | yes    |
| `VAPID_PUBLIC_KEY`       | the public key of the preview-only VAPID pair      | no     |
| `VAPID_PRIVATE_KEY`      | the private key of that pair                       | yes    |
| `VAPID_SUBJECT`          | a `mailto:` or `https:` contact                    | no     |

`PREVIEW_ORIGIN_PATTERN` is copied exactly from its single source, `convex/lib/previewOrigin.ts`:

```text
^https://(deploy-preview-[1-9][0-9]*|main|[0-9a-f]{24})--charming-longma-28c00d\.netlify\.app$
```

- **Changing a default.** Convex applies defaults only when it creates a deployment, so the owner also changes the value on the deployment `staging`. The [deploy check](#deploy-environment-check) does not catch a changed `SITE_URL` or `PREVIEW_ORIGIN_PATTERN`.
- **Optional:** without `DEMO_ACCOUNT_PASSWORD` the demo accounts are not created; without the `VAPID_*` variables the notifications page shows "Not available". `DEMO_ACCOUNT_PASSWORD` must not be set on production.
- **Never set on staging:** `IS_TEST` (it turns on test-only functions and turns off the breached-password check and the per-IP limit), `GOOGLE_*`, `RESEND_API_KEY`, and `STRIPE_*`. So staging offers email and password sign-in only and sends no email.
- **Payments are simulated on staging** by the fake Stripe gateway, only while `SITE_URL`, `PREVIEW_ORIGIN_PATTERN`, and `AUTH_EMAIL_DISABLED` have the values above ([ADR 0012, Amendment: simulated payments on staging](../decisions/0012-stripe-connect.md#amendment-simulated-payments-on-staging-2026-12-27)).

## Demo data

Every staging build clears the data and runs the internal action `seed:demo` (`convex/seed.ts`), so each merged feature shows on staging with fresh data. `convex/seed.ts` is the list of what exists, and `convex/seed.test.ts` holds the row counts. Dates count from the build.

**Demo accounts.** Every address ends in `@demo.omni-league.test` and shares the password in `DEMO_ACCOUNT_PASSWORD`, which only the owner holds ([Owner setup, step 7](#owner-setup-one-time)):

| Account      | Shows                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `owner@`     | Owner of the four organizations of `admin@`, with everything that account shows. It can also connect Stripe for Port Aransas Beach Volleyball Club, and add or change owners and admins. Rockport Sand Volleyball's past-due platform bill has no link to pay it, so `owner@` can't create an organization or connect another Stripe account until the bill is paid                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `admin@`     | Admin of four organizations. It can't connect Stripe, pay a platform bill, or change owners and admins, and each screen says to ask an owner. Gulf Coast Sport & Social has data for most features, with an open dispute of a team price, a camp registrant who has paid, a training registrant who has not and can be marked paid offline, a free agent who has paid and can be placed, one who has not and can be marked paid offline, one who is owed a refund in a season whose registration has closed, and free camp and training registrations and the 18 players of a free season on its next platform bill. That season, the Current season of Sunday Reverse Coed 4s, has a schedule of six published games, with results in round 1 and a score report to confirm in round 2, and one draft that can't be published while Sunburnt is not confirmed; Shore Thing v Sandstorm in round 1 has both teams' stat lines, which can be corrected; Rockport Sand Volleyball has a past-due platform bill, with no link to pay it, so its draft season can't be published, and `admin@` can't create an organization; Saguaro Valley Softball owes exactly the billed fee cap, so nothing that adds a fee goes on until its first platform bill is paid; Port Aransas Beach Volleyball Club shows the empty state, and has no Stripe account, so it can’t publish a season, tournament, camp, or training program |
| `organizer@` | Manager of one league and one tournament of Gulf Coast Sport & Social. The tournament has a confirmed team, and teams with a team price due that can be marked paid offline. The league's Current season has a published schedule and one draft game held for a team that is not confirmed. Generate games there shows the 3 games Sunburnt has not played, on 3 game days. Round 1 has two results that can be corrected or cleared, Shore Thing v Sandstorm has both teams' stat lines, which can be corrected, and Sandstorm v Driftline has a score report to confirm                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `season@`    | Manager of one season, the Current season of Sunday Reverse Coed 4s in Gulf Coast Sport & Social. The organization's link in the sidebar opens that season, and the league's address says the account can't manage it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `coach@`     | Coach of the Junior Beach Volleyball Camp and the Thursday Drop-in Clinic of Gulf Coast Sport & Social, listed under You coach on Home. Each shows its schedule and who is registered, with no payments and nothing to change, and the clinic has someone waiting. The account both manages and coaches the Fall Break Camp, so it has a manager's controls there                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `captain@`   | Captain of a team with a team price due, and of a team with a player price paid. The Games panel of Shore Thing reads 1st of 4, with a link to the season's standings, and has a score to report against Tide Pool, a result with stat lines that can be edited for 7 days after the build, and a later game                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `player@`    | A rostered player, the captain of a tournament team with a team price due, a waiting free agent with a player price due, a camp registrant who has paid, and a training registrant with a price due                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `guardian@`  | A guardian of minors on teams, in camps, and on waitlists. Maya R. has a paid class of the Tuesday Serving Clinic, so its series costs her $20.00 less                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

Anyone signed out sees the four-row standings of that season, from its round 1 results, at `/organizations/gulf-coast-sport-social/leagues/sunday-reverse-coed-4s/seasons/current-season#standings`.

Other demo people have a discarded random password, so nobody can sign in as them. Anyone who holds the shared password can change demo data until the next merge resets it.

**Rules for the seed.**

- **Every change keeps it current.** A PR that adds or changes a table, a field, or a user-visible feature updates `convex/seed.ts`. `convex/seedCoverage.test.ts` fails when a table has no rows and no reason in `SEED_EXCEPTIONS`, or when a second run changes anything.
- **Insert-only.** It adds missing rows through the same writers the app uses, and never changes or deletes one.
- **Never on production.** It throws unless `PREVIEW_ORIGIN_PATTERN` is exactly the constant in `convex/lib/previewOrigin.ts`, and the production deploy check fails while that variable is set.

**Account codes in the build log.** None fails the build:

| Code                                      | Meaning                                           | What to do                                     |
| ----------------------------------------- | ------------------------------------------------- | ---------------------------------------------- |
| `created`, `exists`                       | The account is there and the password works       | Nothing                                        |
| `conflict`                                | The account has another password. It gets no role | Trigger a deploy, which clears and seeds again |
| `skipped:unset`                           | `DEMO_ACCOUNT_PASSWORD` is not set                | Owner sets it                                  |
| `rejected:too_short`, `rejected:too_long` | Outside 15 to 128 characters                      | Owner sets another passphrase                  |
| `rejected:breached`                       | The passphrase is in a known breach               | Owner sets another passphrase                  |
| `rejected:check_unavailable`              | The breach check could not be reached             | Trigger a deploy                               |

**Trying the accounts locally.** Use the sequence under [Service worker, With data](#service-worker), and run its seed step as `DEMO_ACCOUNT_PASSWORD='<throwaway of 15 or more characters>' node scripts/e2e-convex.mjs seed-demo`. Never use the owner's value locally.

## First production deploy

The first production deploy validates every stored row against every field `convex/schema.ts` declares without `v.optional`, and a row that lacks one fails `npx convex deploy` with `Schema validation failed`. No function fills a missing field, so the production deployment must hold no rows when that deploy starts.

**Before the first deploy.** The owner checks that the production deployment holds no rows: in the Convex dashboard, on the production deployment, open Data and confirm that no table holds a document. Only the owner holds production access ([Where secrets live](#where-secrets-live)), and the release PR or deploy request lists this check as a step.

**Before the first release with payments.** This is any release whose production deployment holds `STRIPE_SECRET_KEY`. The release waits until its PR links a passing sandbox scratch test in [ADR 0012, Test evidence](../decisions/0012-stripe-connect.md#test-evidence).

**Cold-start check, still open.** The first production release waits for a full pass of the cold-start check in [ADR 0010, Consequences](../decisions/0010-hosting-and-deployment.md#consequences): three fresh deploys with no CPU-limit error in Netlify's edge-function log. No full pass is on record.

**If the deploy fails schema validation.** Nothing is published. The owner stops the release, empties every table, which is the state the first release expects, runs the no-rows check again, and deploys again. Keeping such a row instead needs a new expand, backfill, and contract change for that field, planned at that time.

**Program types production keeps closed.** None: leagues, tournaments, camps, and training programs all publish. Production publishes only the types in `PROGRAM_TYPES_WITH_PAYMENTS` (`convex/lib/programTypesOpen.ts`), so a new type stays closed until its payments ship ([#1088](https://github.com/jasonbryan/omni-league/issues/1088)).

## A platform bill that does not match

The log line `Platform bill <id> does not match Stripe invoice <id>, which was not finalized or applied` means the invoice's account, currency, or total differs from the bill's. The bill stays `draft`, shown as "Preparing", and no money moves. The usual cause is a second invoice item for one group, left by a lost response.

The same extra item on a bill of exactly 250 groups, Stripe's limit, makes Stripe refuse the last one. The log then says `Platform bill <id> was not sent: <reason>` every hour, and the fix is the same.

The log line `Platform bill <id> was not checked: Stripe's answer does not match it` means the same difference on a bill that is already sent. The bill keeps its status, and the next hour asks again. In the Stripe Dashboard, compare the invoice with the bill; the steps below are only for a draft.

In production only the owner can fix it, in the Stripe Dashboard:

1. Open the draft invoice named in the log line, or in the bill's `stripeInvoiceId` (Convex dashboard, table `platformBills`), and find the two items with the same `billedFeeGroupId` in their metadata.
2. Delete one of them, the one whose id is not in the group's `stripeInvoiceItemId` (Convex dashboard, table `billedFeeGroups`).
3. Never delete the draft invoice itself: the bill keeps its id and could not be sent.

The next hourly run finalizes the invoice, and Stripe emails it.

## A platform bill that is not paid

A past-due platform bill stops its organization from publishing seasons and tournaments, and from anything that would add a billed fee ([requirements](../product/requirements.md#free-seasons-and-offline-payments)). It also stops its owners and admins, and the user who created it, from creating an organization or connecting another Stripe account. It lifts by itself when the organization pays. In production only the owner can end it without a payment. Find the invoice in the Stripe Dashboard under Invoices, or by the bill's `stripeInvoiceId` (Convex dashboard, table `platformBills`).

- **Forgive the bill.** Open the invoice, choose Change invoice status, then Void. The pause ends at once, unless another of its bills is past due or uncollectible. The fees on the bill are never billed again, and a void cannot be undone.
- **Give up on the bill but keep the pause.** Open the invoice, choose Change invoice status, then Uncollectible. The organization can still pay it, which ends the pause.
- **End the pause of an uncollectible bill.** In the Convex dashboard, open Functions, choose `billing:clearRestriction`, and run it with `{ "platformBillId": "<the bill's _id>" }`. The pause ends, and its owners and admins no longer see the bill as past due. The bill stays uncollectible, and can still be paid or voided. While the organization has never paid a platform bill, this one still counts toward its billed fee cap: void the invoice in Stripe to free that room. For a bill with any other status the function fails and changes nothing.

A later bill that goes past due pauses the organization again.

## An organization without an owner

When the account of an organization's last owner is deleted, its oldest admin becomes the owner. With no admin left, the log says `organization_without_owner` with the organization's id, and nobody can connect its Stripe account, pay its platform bill, or choose its admins. No screen deletes an account today, so this follows only from a deletion by hand.

Ask the organization which of its staff should own it. In production only the owner of the project can appoint them: in the Convex dashboard, open Functions, choose `memberships:appointOwner`, and run it with `{ "organizationId": "<its _id>", "userId": "<the person's _id>" }`. It fails, and changes nothing, for someone who is not on its staff.

## A payment that can't be confirmed

An organization can disconnect its Stripe account while a payment is open. Stripe then no longer answers for that account, so the payment stays `pending`, and its payer reads "This payment can't be confirmed. Ask the organizer if they received it." The log says `Payment <id> can't be confirmed, because its Stripe account is disconnected: <reason>` once. While the payment is for a class, the same person can't be registered for its series either, and the organizer who tries is told to contact support.

An event from Stripe that still arrives settles the payment by itself. Otherwise only the owner can settle it in production. Ask the organizer to look for the payment in their own Stripe Dashboard, and look for its application fee in the platform's own, under Connect, Collected fees: the money arrived only if both show it. Where the two disagree, leave the payment as it is and ask Stripe. Then, in the Convex dashboard, open Functions, choose `payments:settleUnconfirmed`, and run it:

- **The money arrived:** `{ "paymentId": "<id>", "paid": true }`. The payment is paid, as if Stripe had said so. It has no PaymentIntent id until an event for it arrives, so a refund or dispute of it does not show in the app before that.
- **It did not arrive:** `{ "paymentId": "<id>", "paid": false }`. The payment is `expired`, and the payer can pay again once another account is connected.

Neither can be undone. The function fails and changes nothing for a payment that is not pending, whose Checkout has not expired yet, or whose Stripe account is still connected.

## Web Push keys

Each deployment that sends push notifications has its own VAPID key pair ([ADR 0013](../decisions/0013-pwa-stack.md) section 6):

| Deployment           | Keys                                                              | Who sets them                                   |
| -------------------- | ----------------------------------------------------------------- | ----------------------------------------------- |
| Local e2e            | none; the notifications page shows "Not available"                | nobody                                          |
| Developer dev        | the developer's own throwaway pair                                | the developer, on their own local backend       |
| Previews and staging | one preview-only pair, as [preview variables](#preview-variables) | the owner, once                                 |
| Production           | the production pair, never used elsewhere                         | the owner only, at the first production release |

- `VAPID_PUBLIC_KEY` is base64url, a 65-byte uncompressed P-256 point; `VAPID_PRIVATE_KEY` is base64url, the 32-byte private scalar; `VAPID_SUBJECT` is `mailto:` or `https:` (Apple refuses anything else). Production uses `mailto:support@<domain>`.
- `node scripts/vapid-keys.mjs --out <file>` writes a new pair to a new file, created with mode 600. It refuses an existing file or a path inside the repository, and prints only the public key and the path, so the private key never reaches a terminal, a log, or a transcript. Set both keys from the file, then the subject: `npx convex env set --from-file <file>` for a local backend, or the Convex dashboard for previews and production. Delete the file afterwards. No key goes in the repository, GitHub, or Netlify.
- The browser reads the public key from the public query `push.getConfig`, never from the build, so a new pair needs no rebuild. A new pair ends every existing subscription.
- `check-deploy-env.mjs production` fails while any of the three names is unset ([Deploy environment check](#deploy-environment-check)).

## Deploy environment check

`scripts/check-deploy-env.mjs` fails the Netlify build when a Convex deployment has the wrong variables. It never prints a value. The rules are in the script and its tests:

- **`preview` mode** (staging) refuses `IS_TEST`, `RESEND_API_KEY`, `GOOGLE_*`, and `STRIPE_*`, and requires `AUTH_EMAIL_DISABLED` to be exactly `true`. It runs after `npx convex deploy`, because the first deploy creates the deployment, and before the data is cleared. When it fails, staging's backend already runs the new functions, but Netlify publishes nothing.
- **`production` mode** refuses `IS_TEST`, `AUTH_EMAIL_DISABLED`, `PREVIEW_ORIGIN_PATTERN`, and `DEMO_ACCOUNT_PASSWORD`, and requires the email, VAPID, live Stripe, and application fee variables. It runs before `npx convex deploy`, so a failure leaves production untouched.
- **Both** require `BETTER_AUTH_SECRET` and `SITE_URL`.

`--preview-name staging` selects staging with the preview key. Convex's `env` commands accept that option but hide it from `--help`; if an upgrade drops it, the build fails rather than passing.

## `noindex`

Every build except production sends `X-Robots-Tag: noindex`. `npm run build` decides from Netlify's `CONTEXT`: it writes a `_headers` file for static files (`scripts/noindex.mjs`), and a build-time define makes the edge function add the header (`src/server-robots.ts`). A local build sends neither.

## Response headers

Every response sends each of these once:

| Header                       | Value                    | Why                                                                                   |
| ---------------------------- | ------------------------ | ------------------------------------------------------------------------------------- |
| `Cross-Origin-Opener-Policy` | `same-origin`            | A page that opened the app cannot steer its tab during Google sign-in or Stripe pages |
| `Content-Security-Policy`    | `frame-ancestors 'none'` | No page may frame the app and overlay it                                              |
| `X-Frame-Options`            | `DENY`                   | The same, for browsers that ignore `frame-ancestors`                                  |

- **Static files** get them from the `/*` rule in `netlify.toml`. No other rule may set these names: a repeated `Cross-Origin-Opener-Policy` does not parse and turns the protection off.
- **Edge-function responses** get them from `src/server-security-headers.ts`, because Netlify applies no `[[headers]]` rule to them.
- **A popup flow** that needs its window handle would need `same-origin-allow-popups`. No flow has one: Google sign-in, Checkout, and Connect onboarding are full-page redirects.

## Support contact

`SUPPORT_EMAIL` is a public Netlify build variable, set for the Production context only, to the same address as production's `EMAIL_REPLY_TO`. A production build fails without a valid address. Every other build shows no contact.

## Edge-safe server bundle

Netlify Edge Functions refuse filesystem access, `process.cwd()` included, and neither Node nor local Deno reproduces it. So `angular.json` builds the server for `ssr.platform: "neutral"`, which picks packages' non-Node entries, and `npm run build` runs `scripts/edge-bundle.mjs`, which fails when the server bundle contains `createRequire`, `process.cwd`, or an import of `fs`, `path`, or `module`.

## Client-route shells

The edge function answers every client route in `src/app/app.routes.server.ts` with the empty client shell, status 200, and `Cache-Control: public, max-age=0, must-revalidate`. No shared cache may keep it: it names the build's hashed files, which the next deploy deletes, so a stale copy is a blank page. `src/app/app.routes.server.spec.ts` guards this. No auth code runs on the server, and an unknown `/app` path gets the not-found view in the browser.

## Service worker

Production builds register Angular's service worker ([ADR 0013](../decisions/0013-pwa-stack.md)). It keeps the build's own files so the app opens offline. It never keeps Convex data, auth requests, or `/api/` URLs. Development and e2e builds register none.

**Build check.** `npm run build` runs `scripts/sw-config-check.mjs`, which fails when `ngsw.json` could cache anything else, or leaves a hashed file out of the prefetch. It prints `SKIP` when the worker is off.

**One switch.** The `serviceWorker` option in `angular.json` decides both whether the build writes the worker and whether the app registers it. Build with `npm run build`; a plain `ng build` registers nothing.

**Kill switch.** Each path ships through `gate:production`:

1. **Normal release.** A PR on `main` removes the `serviceWorker` option from `angular.json` and changes nothing else. Its Evidence block records a passing kill-switch rehearsal. Each installed app then gets a 404 for `ngsw.json` on its next online visit, deletes its caches, and unregisters.
2. **Emergency release.** A release from `main` would ship everything merged since the last one. Instead, the orchestrator opens a release PR from a branch cut from `production` with only that change. The same change lands on `main` before the next release, or that release turns the worker back on.
3. **If the worker script itself fails to start,** serve the packaged `safety-worker.js` at the `ngsw-worker.js` URL instead, until users have unregistered ([Service worker devops](https://angular.dev/ecosystem/service-workers/devops)).

**Updates.** A new version loads by itself when nothing on the page can be lost, and otherwise shows the new-version prompt. The rules are in `src/app/core/service-worker/app-updates.ts` and [ADR 0013](../decisions/0013-pwa-stack.md).

**Rehearsals.** The job `e2e-production` runs these on every PR that changes the app ([CI](ci.md#the-e2e-production-job)), and `npm run e2e` skips them. To run one locally, build with no Convex URL (`CONVEX_URL` unset, and absent from `.env.local`) and use a free port. Each starts its own server:

```sh
E2E_KILL_SWITCH=1 E2E_BASE_URL=http://localhost:4100 npx playwright test e2e/pwa-kill-switch.spec.ts
E2E_PWA_UPDATE=1 E2E_BASE_URL=http://localhost:4101 npx playwright test e2e/pwa-update.spec.ts --project=chromium-mobile
```

The kill-switch run leaves its build in `dist/`, so run `npm run build` again afterwards.

**Local production-build run.** `npm run e2e` rebuilds `dist/` in development mode, so test the worker against a production build. With no Convex URL:

```sh
npm run build
npm run serve:ssr             # http://localhost:4000; PORT=<port> for another port
E2E_BASE_URL=http://localhost:4000 npx playwright test e2e/pwa.spec.ts
```

A Convex URL whose backend is not running keeps the offline note on the page and fails the spec.

**With data (saved copies).** The saved-copy tests need a build against a seeded backend, with ports 3210, 3211, and 4000 free:

```sh
node scripts/e2e-convex.mjs serve &           # the anonymous local backend; record its PID
E2E_AUTH_EMAIL_DISABLED=true node scripts/e2e-convex.mjs setup
node scripts/e2e-convex.mjs seed-demo
CONVEX_URL=http://127.0.0.1:3210 npm run build
npm run serve:ssr &                           # record its PID
E2E_BASE_URL=http://localhost:4000 npx playwright test e2e/pwa.spec.ts --project=chromium-mobile
```

Stop both processes afterwards ([dev cycle, Local processes](dev-cycle.md#local-processes)).

**Release check.** Every release request (`gate:production`) records, on the release commit, a run of the sequence with data and a run of `e2e/pwa-update.spec.ts`. Every test must pass, not be skipped.

## Staging

Every merge to `main` builds `[context.branch-deploy]`, which runs `scripts/deploy-staging.mjs` ([ADR 0010 amendment](../decisions/0010-hosting-and-deployment.md#amendment-one-permanent-staging-no-pr-previews-2026-12-26)):

1. **Deploy** the functions and build the app against the Convex deployment `staging`, which every merge reuses.
2. **Check** its variables ([Deploy environment check](#deploy-environment-check)).
3. **Clear** its data with `testing:reset`, which refuses any deployment without the staging values of `SITE_URL`, `PREVIEW_ORIGIN_PATTERN`, and `AUTH_EMAIL_DISABLED`. The production check refuses the last two. The auth signing keys (`jwks`) stay: Convex refuses tokens signed with a new key until the key set it holds expires.
4. **Seed** the demo data and the demo logins.

Netlify then publishes the new frontend. Data and sessions created on staging do not survive a merge.

**After a new `BETTER_AUTH_SECRET` on `staging`.** Delete the rows of `jwks` in the `betterAuth` component in the Convex dashboard, or every token request fails with HTTP 500. The next sign-in creates a key.

**A schema that refuses the stored rows.** The script clears the data and deploys once more. Any other failed deploy keeps the data and the published frontend. If the second deploy is refused too, delete the deployment `staging` in the Convex dashboard and trigger a deploy.

**During a build.** For about a minute the published frontend runs against the new functions, and for a few seconds the data is empty.

**After a quiet spell.** The demo dates count from the last merge, so after about a week without one, some demo registrations read closed. Netlify **Trigger deploy** on `main` refreshes them.

## Smoke runs (local)

Chromium only, both widths, no secrets:

```sh
E2E_BASE_URL=https://main--charming-longma-28c00d.netlify.app npm run e2e -- e2e/smoke.spec.ts e2e/cache-key.spec.ts
```

- **Netlify Drawer.** This review toolbar changes the page after the build, which breaks offline use and the keyboard check. It is off (owner decision, 2026-10-09). Remote runs stub it (`e2e/support/netlify-drawer.ts`), and `e2e/harness/netlify-drawer.spec.ts` fails if it comes back.
- **Service worker on remote runs.** Once it controls a page, `page.route` and `request` events miss that page's fetches. A spec that intercepts or counts requests holds the registration with `e2e/support/no-service-worker.ts`.
