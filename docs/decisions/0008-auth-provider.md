# 0008: Authentication provider

- **Status:** Accepted
- **Gate:** `gate:technology`
- **Issue:** #7
- **Date:** 2026-10-08 (accepted by the owner, who chose Better Auth after asking for Convex Auth to be re-analysed. Proposed 2026-10-07, revised the same day for the owner's email + password answer, and again to re-run Option A, Convex Auth, at the owner's request)
- **Amended:** 2026-10-09, by #62 (PR #102): `returnTo` is validated on the parsed path, and a skipped test is exempt from the unused-allowance check. See "Amendment: return-to parsed path (2026-10-09)" at the end. Where the sections above disagree with the amendment, the amendment applies.
- **Amended:** 2026-10-10, by #63: the per-address throttle counts an attempt when it starts, not when it ends, and the hard limit has its own answer. See "Amendment: sign-in throttle (2026-10-10)" at the end.
- **Amended:** 2026-11-01, by #163: on Convex cloud, `cf-connecting-ip` is the caller's address and a client cannot set it. See "Amendment: client-IP probe (2026-11-01)" at the end.
- **Amended:** 2026-11-01, by #481: the per-IP limit is on outside `IS_TEST`, for sign-in and sign-up only, counted in the project's `ipRateLimits` store. It supersedes the client-IP probe amendment's "Still off" item. See "Amendment: per-IP limit on (2026-11-01)" at the end.
- **Amended:** 2026-11-01, by #164: a `signInFailures` row below the threshold expires a day after its last attempt (so an address kept below 5 failures a day never reaches the hard limit, accepted by the owner), a success still deletes the whole row, and an unsafe `returnTo` after sign-in goes to `/app`. See "Amendment: throttle cleanup and return-to default (2026-11-01)" at the end.
- **Amended:** 2026-11-09, by #599: `signedIn` is also true for a kept session, a stored unexpired token the server has not answered for yet, so "Angular wiring" no longer derives it from the session store alone. See [ADR 0013, "Amendment: a kept session on an offline fresh load (2026-11-09)"](0013-pwa-stack.md#amendment-a-kept-session-on-an-offline-fresh-load-2026-11-09). The token, its storage, and the Better Auth configuration are unchanged.
- **Amended:** 2026-11-10, by #452: `better-auth` 1.7.18 with `@convex-dev/better-auth` 0.13.0, and the `vitest` override is gone. See "Amendment: better-auth 1.7 and component 0.13 (2026-11-10)" at the end. Where "Packages" or the per-IP limit amendment disagree, this amendment applies.
- **Amended:** 2026-11-28, by #606: the auth client stops writing the user's name and email to `localStorage`. The raw session token stays in `better-auth_cookie` as this ADR decided, and the Better Auth configuration is unchanged. See [ADR 0013, "Amendment: no name or email in the auth client's storage (2026-11-28)"](0013-pwa-stack.md#amendment-no-name-or-email-in-the-auth-clients-storage-2026-11-28).
- **Amended:** 2026-12-06, by #218: a password account verifies its address by an emailed link, opened with the account's password, before it can sign in, while sending is on. See "Amendment: email verification by link (2026-12-06)" at the end. Where "Deferred until #26" disagrees, the amendment applies.
- **Amended:** 2026-12-07, by #214: password reset by an emailed link while sending is on, and a completed reset marks a password account verified, a second way for it to become verified and so link Google. See "Amendment: password reset by link (2026-12-07)" at the end. Where "Deferred until #26" or "Identity key and account linking" disagree, the amendment applies.
- **Amended:** 2026-12-07, by #216: Google sign-in and sign-up. See "Amendment: Google sign-in (2026-12-07)" at the end. Where "Server configuration" or "Angular wiring" disagree, the amendment applies.
- **Amended:** 2026-12-07, by #1076: a completed reset records `passwordChangedAt`, and `/reset-password` refuses every link created at or before it, with no row limit. See "Amendment: reset links refused after a reset (2026-12-07)" at the end. It supersedes the scan and 1000-row sentences of the reset amendment's "Link format" bullet.
- **Amended:** 2026-12-28, by #1177: self-serve account deletion is off, because a deletion resets the platform bill limits. See "Amendment: self-serve account deletion off (2026-12-28)" at the end. Where "Tokens, sessions, rate limits, redirects", "Server configuration", or "Data, ages, and deletion" disagrees with the amendment, the amendment applies.

## Context

Every Convex function authorises its caller through `ctx.auth.getUserIdentity()` (`docs/conventions/convex.md`). The project therefore needs one identity provider whose JWTs Convex accepts through `convex/auth.config.ts`, and an Angular client that hands those JWTs to the Convex client. ADR 0001 leaves the provider open.

### Owner answers (fixed requirements, from #7)

1. **Sign-in methods at launch:** **email + password, plus Google.** Email one-time codes are dropped for now ([owner decision on #7](https://github.com/jasonbryan/omni-league/issues/7), replacing the earlier "email code or magic link" answer).
2. **Budget:** the provider's free tier at launch. This ADR states the monthly cost at 1,000 and 10,000 monthly active users (MAU).
3. **Ages:** adults only hold accounts at launch. Minors are roster entries managed by a guardian or organizer.
4. **E2E sign-in:** e2e tests sign in a seeded user against the anonymous local Convex backend, with no secrets and no real inbox.
5. **Public pages:** public pages are server-rendered or prerendered. Sign-in stays client-side and must not break server rendering of public routes. A visitor moves from a public registration page to sign-in and back.
6. **Email and domain:** email verification and password-reset emails are added **before the first production release**, when a domain is bought. The domain purchase is deferred until then. During development no project-owned sending domain is needed. The transactional-email decision (#26) therefore blocks the first production release, not sign-in features.

Other constraints:

- Convex local, dev, per-PR preview, and production deployments must all work.
- Google OAuth clients accept no wildcard redirect URIs.
- Production secrets are owner-held (AGENTS.md).
- Hosting plus Convex share a budget of about $25/month (`docs/product/requirements.md`).

### Assumptions taken from other decisions

ADRs 0002 to 0007 are accepted and merged on `main`. Each row below was checked against the merged text. #9 is still open, so its row remains an assumption: **if #9 decides differently, this ADR is revised to match.**

| Source                                                                                                          | Assumption used here                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Where it matters                                    |
| --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| ADR 0005, e2e (`docs/decisions/0005-e2e-and-accessibility-testing.md`, #4; accepted, merged in #17)             | Playwright runs against the **anonymous local backend** started by `CONVEX_AGENT_MODE=anonymous npx convex dev`, with no Convex login. Test-only functions live in `convex/testing.ts` as internal functions (`internalAction` where seeding must call the auth component), each guarded by `process.env.IS_TEST === "true"`. `IS_TEST` is set only on the local e2e deployment, in Playwright `globalSetup`. `globalSetup` runs `testing:reset` and `testing:seedBase`, and a per-test fixture seeds each test's tenant with `testing:seedLeague`. ADR 0005 already records this ADR's e2e additions: seeding through `auth.api.signUpEmail`, `BETTER_AUTH_SECRET` and `SITE_URL` set per run, `testing:reset` clearing the component's tables (including `jwks`) and `signInFailures`, and the breached-password check and per-IP limiter off under `IS_TEST`. The e2e app build is a development build. Session-timeout checks for WCAG 2.2.1 are deferred to this ADR. | E2E sign-in path, guard, reset, rate limits         |
| ADR 0006, Angular baseline (`docs/decisions/0006-angular-app-baseline.md`, #5; accepted, merged in #18)         | Hybrid rendering: Convex-backed public routes use `RenderMode.Server`, static pages use `RenderMode.Prerender`, and signed-in routes (`/app/**`) use `RenderMode.Client`. **Server renders are anonymous** and never call `setAuth`; `CONVEX_AUTH` is ignored on the server. The adapter declares `provideConvexAuth(source: ConvexAuthSource)` with `fetchToken`, `signedIn: Signal<boolean>`, and an optional `onChange`; the #7 follow-up implements it. When `CONVEX_AUTH` is provided, the browser client calls `setAuth` on creation, `clearAuth()` when `signedIn` goes from true to false, and `setAuth` again when it goes from false to true. `CONVEX_URL` and `CONVEX_SITE_URL` reach both bundles through build-time `define`s (`__CONVEX_URL__`, `__CONVEX_SITE_URL__`) set by `scripts/ng-convex.mjs`, which derives the site URL from the Convex URL.                                                                                                       | Angular wiring, SSR coexistence, URL configuration  |
| ADR 0004, test runners (`docs/decisions/0004-unit-and-convex-test-runners.md`, #3; accepted, merged in #19)     | `convex-test` 0.0.60 on `vitest` 5.0.3, with the `edge-runtime` environment and a root `vitest.config.mts`. `t.withIdentity({...})` fakes the caller, and `tokenIdentifier` is `${issuer}\|${subject}`. ADR 0004's test pattern keys users on `identity.subject`, as this ADR decides, and it records the `better-auth` `vitest` peer conflict this ADR resolves.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Identity key, Convex tests                          |
| ADR 0003, npm and Node (`docs/decisions/0003-package-manager-and-node.md`, #1; accepted, merged in #21)         | npm 11 on Node 26.11, `strict-allow-scripts=true` with a five-entry `allowScripts` map, `min-release-age=1`. An `overrides` entry is allowed only when recorded in the ADR that needs it; ADR 0003 already lists this ADR's `better-auth` entry, added by the sign-in feature rather than #10.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Install-script check, `overrides` entry             |
| ADR 0002, lint and format (`docs/decisions/0002-lint-and-format.md`, #2; accepted, merged in #16)               | ESLint's core `no-restricted-imports` rule is already in use (for `convex/browser` outside the adapter), so restricting `react` imports needs no new package.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `react` import ban                                  |
| ADR 0007, UI library and styling (`docs/decisions/0007-ui-library-and-styling.md`, #6; accepted, merged in #20) | spartan/ui (brain + copied helm) on Tailwind CSS 4 provides the components and design tokens. It adds no auth-related package.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Sign-in and sign-up screens                         |
| #9, hosting (open issue), and owner answer 6                                                                    | Each PR gets a preview with its own Convex preview deployment, built by `npx convex deploy --preview-create`. The web app uses the host's default domain until the first production release. A project domain is bought before that release, for verification and password-reset email. No host is chosen yet, so preview hostnames are unknown.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Callback URLs, allowed origins, email sender domain |

## Options

#7 listed six candidates. Two are compared in full below. The other four are ruled out, each against a numbered owner answer.

### Ruled out

| Candidate                                                                                   | Reason (owner answer)                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Clerk** (`@clerk/clerk-js` 6.38.1, MIT; Hobby plan free to 50,000 monthly retained users) | **Answer 4.** Clerk's Playwright helpers need `CLERK_SECRET_KEY` to mint testing tokens through the Backend API ([Clerk testing docs](https://clerk.com/docs/guides/development/testing/playwright/overview)). Seeding a user also needs the Backend API, and every e2e sign-in runs against Clerk's cloud instead of the local backend. |
| **WorkOS AuthKit** (`@workos-inc/authkit-js` 0.20.4, MIT; free to 1M MAU)                   | **Answer 4.** Sign-in happens on WorkOS-hosted AuthKit pages. Creating or signing in a test user without the hosted UI needs the WorkOS API key.                                                                                                                                                                                         |
| **Auth0** (`@auth0/auth0-spa-js` 2.28.2, MIT; Free plan to 25,000 MAU)                      | **Answer 4.** Sign-in runs on Auth0's hosted Universal Login, and seeding users needs a Management API client secret.                                                                                                                                                                                                                    |
| **Custom OIDC/JWT provider**                                                                | **Answer 1.** Password hashing, breached-password checks, attempt throttling, Google OAuth, sessions, and key rotation would all be written and security-reviewed in this repository. The two libraries below already provide these, and a custom provider gains nothing on any other answer.                                            |

The three hosted services also send verification and reset email themselves, and would cost $0 at both 1,000 and 10,000 MAU. They fail only answer 4. If the owner relaxes answer 4 (for example, by allowing a CI secret and accepting that fork PRs skip e2e sign-in), Clerk becomes the hosted candidate to compare.

### Option A: Convex Auth (`@convex-dev/auth`)

- **What it is:** Convex's own auth library. It runs inside the Convex deployment (tables in the app schema, HTTP actions for OAuth) and issues RS256 JWTs signed with a key held in the deployment's environment. It is built on Auth.js provider definitions (`@auth/core`).
- **Version and licence:** `@convex-dev/auth` 0.0.96 (2026-09-30, Apache-2.0, still `latest` on 2026-10-07), peer `@auth/core` ^0.41.1 (0.41.3, ISC), `convex` ^1.17.0, and `react` ^18.2 || ^19 marked **optional** (`peerDependenciesMeta`). No install scripts in its tree.
- **Status:** **beta, and React-only by Convex's own statement.**
  - Convex's docs say it "is currently a beta feature", "may change in backward-incompatible ways", and "currently supports client-side React web apps served from a CDN and React Native mobile apps" ([docs.convex.dev/auth](https://docs.convex.dev/auth), [Convex Auth page](https://docs.convex.dev/auth/convex-auth)). Angular is not a supported client.
  - The repository README (main) says v1 is the current stable line and points to a WIP v2 rewrite on the `reboot` branch (`2.0.0-alpha.2`, 2026-09-16; its README's "Getting Started" is still "TODO"). v2 is under daily development (commits 2026-10-05 and 2026-10-06), is built as Convex components, adds a framework-agnostic `./browser` export, and has `convex-auth-v2-migration` branches, so moving from v1 to v2 is a planned migration. v1 still gets fix releases (0.0.95 on 2026-08-11, 0.0.96 on 2026-09-30).
  - v1 depends on `lucia` 3 and `@oslojs/crypto`, `@oslojs/binary`, and `@oslojs/asn1`, all marked deprecated on npm. Every fresh `npm install` prints the four deprecation warnings.
- **Sign-in methods:** the `Password` provider and Google (`@auth/core/providers/google`).
- **Password handling (from source, `dist/providers/Password.js`, `dist/server/implementation/mutations/*.js`, `lucia/dist/crypto.js`; measured on the anonymous local backend, Test evidence item 14):**
  - **Default hash:** `Scrypt` from the deprecated `lucia` package (pure-JS scrypt, N=2^14, r=16, p=1, 64-byte key, NFKC input), the same work factor as Better Auth's default. About 97 ms per sign-in attempt.
  - **Hashing runs inside a mutation.** Both hash (sign-up) and verify (sign-in) run in the library's `auth:store` internal mutation, which has Convex's **1-second user-code limit** and the same 64 MB memory limit. Mutations cannot call `fetch`.
  - **The OWASP 32 MiB setting fits.** A project `crypto: { hashSecret, verifySecret }` with `@noble/hashes` at N=2^15, r=8, p=3 worked end to end: sign-up 388 ms, sign-in 382 ms. N=2^16 (64 MiB) and N=2^17 (128 MiB) ran out of memory inside the mutation, as they do in an action. The 1-second limit leaves less margin on a slower cloud host than Better Auth's HTTP action, which has no 1-second limit.
  - **Policy:** length 8 or more by default, replaceable through `validatePasswordRequirements`. That hook is called synchronously and not awaited, and the hash runs in a mutation that cannot `fetch`, so **a breached-password check needs a project-owned copy of the `Password` provider** (an async `authorize` built on `ConvexCredentials`). None is built in.
  - **Per-account limit (verified):** 10 failed sign-ins per hour per account (`signIn.maxFailedAttempsPerHour`, refilling at 10 per hour). The 11th attempt, and then the **correct** password, both failed with `TooManyFailedAttempts`. There is no hard limit (about 240 guesses a day at the default) and no per-IP limit.
  - **Enumeration (verified):** an unknown address fails with `InvalidAccountId` in about 14 ms, without hashing, and a wrong password fails with `InvalidSecret` in about 97 ms. Sign-up for an existing address with another password fails with `Account <email> already exists`. Production deployments redact these non-`ConvexError` messages to "Server Error", which hides the message but also hides "too many attempts" from the UI. The timing difference remains unless the project's own provider hashes a dummy password for unknown addresses.
  - Reset and verification run through an `Email` provider (codes), whose sender the project supplies.
- **Who sends the email:** the project, through a separate sender (verification and reset only).
- **Angular (verified at the protocol level, Test evidence item 14):** the published client is React-only (`@convex-dev/auth/react`, 376 lines in `dist/react/client.js`). Underneath, the protocol is two public actions:
  - `auth:signIn` with `{ provider, params }` for password sign-in, `{ refreshToken }` for refresh, and `{ params: { code }, verifier }` for the OAuth return; `auth:signOut` to end the session.
  - With `convex/browser` only (no React), a seeded user signed in, `ConvexClient.setAuth(fetchToken, onChange)` authenticated a live query (`onChange(true)`), `fetchToken({ forceRefreshToken: true })` refreshed through `{ refreshToken }`, sign-out returned `{ tokens: null }` for the old refresh token, and `client.client.clearAuth()` cleared the client. This fits ADR 0006's `ConvexAuthSource` with no adapter change.
  - **The project would write and own that client**, about 150 to 200 lines of security-relevant code: JWT and refresh-token storage in `localStorage`, the refresh mutex across tabs (`navigator.locks`), cross-tab sync through `storage` events, the OAuth verifier and `?code=` exchange, and retries. The action argument shapes are undocumented internals of a beta library, so any `@convex-dev/auth` patch can change them, and v2 replaces them.
  - Not built: an `ng new --ssr` app with this client. The client would be created only in the browser, as `AUTH_CLIENT` is for Option B.
- **Identity shape (verified):** `sub` is `<userId>|<sessionId>`, `iss` is `CONVEX_SITE_URL`, `aud` is `convex`, and there are no other claims. **`subject` and `tokenIdentifier` change on every new session** (verified: a second sign-in gave a different `sub` with the same user part), so helpers must use the library's `getAuthUserId(ctx)`. `convex-test` `withIdentity({ subject: "<userId>|<sessionId>" })` with `getAuthUserId` passed on `vitest` 5.0.3.
- **Account linking (from source, `dist/server/implementation/users.js`, `dist/server/provider_utils.js`, `@auth/core/providers/google.js`):**
  - Google's default profile maps no `emailVerified`, and the library then treats every OAuth email as verified (`provider.allowDangerousEmailAccountLinking !== false`). Google's `email_verified` is ignored unless the project writes a `profile()`.
  - An OAuth sign-in links only to an existing user whose email is **verified** (`emailVerificationTime` set). A password user whose email is unverified (every password user before #26) is not found, so a Google sign-in with the same address **creates a second user with the same email**. The reverse also holds: a password sign-up for an address that already has a Google user creates a second user. That is not a takeover, but it leaves duplicate accounts.
  - Both are fixable with project code: `callbacks.createOrUpdateUser` can refuse when any user already has that email, which matches Option B's default refusal.
- **Defaults (from source, verified):** JWT 1 hour (TTL 3,600 s observed); session 30 days in total and 30 days inactive. The OAuth return carries an 8-digit code that is valid for 2 minutes and is bound to a verifier the starting browser keeps in `localStorage`.
- **E2E (verified, Test evidence item 14):** an `IS_TEST`-guarded `internalAction` seeded a password user through the library's own `createAccount`, and the user then signed in through `auth:signIn`. With `IS_TEST` removed, seeding failed with `testing functions are disabled: IS_TEST is not set`. The signing keys (`JWT_PRIVATE_KEY`, `JWKS`) are environment variables generated per run, and the auth tables are in the app schema, so ADR 0005's "delete every schema table" reset already clears them and no `jwks` step is needed.
- **Install (verified):** `@convex-dev/auth` 0.0.96 and `@auth/core` 0.41.3 resolve next to `convex` 1.46.0, `vitest` 5.0.3, `typescript` 6.0.3, and Angular 22.2 **with no `overrides` entry and no `react` install**. The scratch `convex/` code type-checked under TypeScript 6.0.3 with `skipLibCheck: true` (the Convex and Angular default); with `skipLibCheck: false`, the declaration files of `@auth/core` 0.41.3 and `@convex-dev/auth` 0.0.96 fail to compile.
- **Pros:**
  - First-party, with no component boundary; its tables are in the app schema.
  - A per-account failure limit is built in, and it refuses the correct password while locked.
  - No `overrides` entry and no stray `react` package.
  - The OAuth return is bound to the browser that started it.
  - Lower function-call count (1-hour JWT).
  - Convex is actively building its successor (v2), which adds a framework-agnostic browser client.
- **Cons and risks:**
  - Beta, with a v2 rewrite in progress, so adopting v1 now means a migration to v2 later. Convex documents it for React and React Native only.
  - The project writes and maintains the Angular client against undocumented action shapes.
  - Linking duplicates users by default, and Google's `email_verified` is ignored by default. The project adds `createOrUpdateUser` and `profile()`.
  - Unknown addresses are distinguishable by timing, and a breached-password check needs a project copy of the `Password` provider.
  - Its default hash and four of its dependencies are deprecated.
  - Hashing runs inside a mutation under a 1-second limit.

### Option B: Better Auth through the Convex component (`@convex-dev/better-auth`)

- **What it is:** Better Auth, a framework-agnostic TypeScript auth library, running inside Convex as a Convex component maintained by Convex (`get-convex/better-auth`).
  - Its tables (user, session, account, verification, jwks, rateLimit) live in the component.
  - Its routes are HTTP actions under `/api/auth/*` on the deployment's `.convex.site` URL.
  - The `convex` plugin issues RS256 JWTs for Convex. `convex/auth.config.ts` lists one `customJwt` provider whose issuer is `CONVEX_SITE_URL`.
  - Docs: [labs.convex.dev/better-auth](https://labs.convex.dev/better-auth).
- **Versions and licences:** `@convex-dev/better-auth` 0.12.5 (Apache-2.0, still the latest on 2026-10-07), with peer `better-auth >=1.6.11 <1.7.0`. `better-auth` is therefore pinned to **1.6.33** (2026-09-14, MIT, the `release-1.6` tag), although upstream `latest` is 1.7.7. All 30 packages in its tree are MIT, Apache-2.0, ISC, or `(MIT OR CC0-1.0)` (`type-fest`), and none has an install script.
- **Sign-in methods:** core `emailAndPassword` and Google (`socialProviders.google`). Email + password is Better Auth core, not a plugin. The component's [supported plugins](https://labs.convex.dev/better-auth/supported-plugins) page says "any Better Auth plugin may be used". The `haveIBeenPwned` plugin used below is not on the supported list. It adds no tables and only wraps the hash function, and it worked in the scratch run.
- **Who sends the email:** the project, through a separate sender. It is used only for verification and reset, which are deferred to the first production release (answer 6).
- **Password handling (from source, `better-auth` 1.6.33 and `@better-auth/utils` 0.4.2):**
  - **Hashing:** scrypt, N=2^14, r=16, p=1, 64-byte key, 16-byte random salt, NFKC-normalised input. Stored as `salt:key` in hex on the `credential` account row. The hash can be replaced through `emailAndPassword.password.{hash,verify}`.
  - **Runtime:** in the Convex V8 runtime, `process.versions.node` is absent, so the pure-JS `@noble/hashes` scrypt runs instead of `node:crypto`. **Measured on the local backend: about 100 ms per hash.**
  - **Policy:** 8 to 128 characters by default (`minPasswordLength`, `maxPasswordLength`), with no composition rules. A breached-password check is available through the `haveIBeenPwned` plugin.
  - **Throttling:** per-IP only. `/sign-in/*` and `/sign-up/*` allow 3 requests per 10 s per IP, through the same IP-dependent limiter as before. **There is no per-account lockout.**
  - **Enumeration:** sign-in for an unknown address hashes a dummy password and returns the same `401 INVALID_EMAIL_OR_PASSWORD`. Sign-up for an existing address returns `422 USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL`, unless `requireEmailVerification` or `autoSignIn: false` is set.
- **Angular:** `better-auth/client` is a framework-agnostic client (nanostores), so no React is needed. Because the app and `.convex.site` are different sites, the component's `crossDomain` client plugin keeps the session in `localStorage`. **Verified in the scratch app** (Test evidence).
- **Identity shape (observed on the local backend):**
  - Claims: `sub`, `iss`, `aud` (`convex`), `iat`, `exp`, `email`, `emailVerified`, `name`, `sessionId`, `createdAt`, `updatedAt`.
  - **`sub` is the Better Auth user id, stable across sessions.** `iss` is `CONVEX_SITE_URL`.
  - A password user's `emailVerified` is `false` until verification exists (answer 6).
- **Defaults (from source):**
  - Convex JWT: 15 minutes.
  - Session: 7 days, extended once a day while used (`updateAge`).
  - Per-IP rate limit: 100 requests per 10 s, plus the special rules above.
  - Rate limiting is on only when `NODE_ENV` is production unless it is set explicitly. Its default store is in-memory, which does not persist between Convex function runs, so the store must be set to `storage: "database"`.
- **Account linking (`dist/oauth2/link-account.mjs`):** an OAuth sign-in links to an existing user only if both of these hold:
  - the provider reports the email as verified (Google's `email_verified`);
  - the existing user's email is verified (`requireLocalEmailVerified`, default true).

  Otherwise the sign-in is **refused** with `account not linked`. It is neither merged nor duplicated. See "Identity key and account linking" for what users see.

- **Pros:**
  - One library covers both methods, with a framework-agnostic client.
  - `sub` is a stable user id.
  - Linking is refused on unverified email by default.
  - A breached-password plugin is available.
  - Account deletion is built in (`deleteUser`).
  - The component is maintained by Convex, and Better Auth itself is widely used and MIT.
- **Cons and risks:**
  - **The component lags upstream.** It is pinned below `better-auth` 1.7 and its last release was 2026-06-27; its last code commit was 2026-08-11. The 1.7 migration is open as [get-convex/better-auth#430](https://github.com/get-convex/better-auth/issues/430) (since 2026-08-21), with [#433](https://github.com/get-convex/better-auth/issues/433) reporting that the `convex()` plugin fails to bundle on 1.7. Security fixes reach 1.6.x only while upstream patches that line (the last 1.6 patch was 2026-09-14).
  - **It installs React.** `@convex-dev/better-auth` 0.12.5 declares `react` ^18.3.1 || ^19 as a **required** peer (no `peerDependenciesMeta`), so npm installs `react` 19.3.0 into the Angular project (lockfile resolution, 2026-10-07). It is never imported by the app and adds nothing to the bundle, but it sits in `node_modules` and in Dependabot's view.
  - **Default scrypt cost is below OWASP's minimum** (see "Passwords"). It is raised with a project hash function.
  - **No per-account throttle.** The project adds one (see "Rate limits and lockout").
  - **Peer conflict with ADR 0004's Vitest 5.** `better-auth` 1.6.33 declares an optional peer `vitest ^2 || ^3 || ^4`, so `npm install` fails with `ERESOLVE` next to `vitest` 5.0.3. An npm `overrides` entry fixes it (`"better-auth": { "vitest": "$vitest" }`, verified). `better-auth` 1.7 accepts Vitest 5, so the override goes away once the component supports 1.7.
  - **HTTP actions on the local backend get no client IP.** Better Auth logged "Rate limiting could not determine a client IP and is falling back to a single shared per-path bucket". A community report on Convex cloud ([get-convex/better-auth#247](https://github.com/get-convex/better-auth/issues/247)) shows a `cf-connecting-ip` header reaching HTTP actions, but Convex does not document it. The database rate-limit store has open issues: [#432](https://github.com/get-convex/better-auth/issues/432) (write contention on a hot bucket returns 500), [#446](https://github.com/get-convex/better-auth/issues/446), and [#312](https://github.com/get-convex/better-auth/issues/312).
  - **The session token is in `localStorage`** (the `crossDomain` plugin), where any script injected through XSS can read it. Option A stores its refresh token the same way.
  - The `crossDomain` plugin sets `skipStateCookieCheck: true`. An OAuth flow is therefore bound to its state record in the database, but not to the browser that started it.
  - **The JWKS private key is encrypted with `BETTER_AUTH_SECRET`.** Changing the secret without clearing the `jwks` table makes every token request fail with HTTP 500 ("Failed to decrypt private key").

### Summary

|                                                              | A: Convex Auth                                                                                            | B: Better Auth component                                                   |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Status                                                       | Beta; React and React Native only (Convex docs); v2 rewrite in alpha, actively developed                  | Component 0.12.x, pinned to `better-auth` 1.6; no release since 2026-06-27 |
| Email + password and Google                                  | Yes                                                                                                       | Yes                                                                        |
| Default password hash                                        | scrypt N=2^14 r=16 (deprecated `lucia`); replaceable                                                      | scrypt N=2^14 r=16; replaceable                                            |
| OWASP 32 MiB scrypt (N=2^15 r=8 p=3)                         | Fits; about 385 ms, **inside a mutation** (1 s limit), verified                                           | Fits; about 385 ms in an HTTP action, verified                             |
| Breached-password check                                      | None; needs a project copy of the `Password` provider                                                     | `haveIBeenPwned` plugin (k-anonymity, no key)                              |
| Per-account failure limit                                    | 10 per hour, built in (verified)                                                                          | None; project hook (verified)                                              |
| Unknown address vs wrong password                            | Distinguishable (14 ms vs 97 ms, different errors)                                                        | Identical (dummy hash, same 401)                                           |
| Sends its own email                                          | No                                                                                                        | No                                                                         |
| Angular client                                               | Project writes it (about 150 to 200 lines) on undocumented action shapes; protocol verified without React | `better-auth/client`, documented; verified in an `ng new --ssr` app        |
| Stable user id in `sub`                                      | No (`user\|session`); use `getAuthUserId`                                                                 | Yes                                                                        |
| Google sign-in, same email as an unverified password account | Creates a duplicate user (source), unless the project adds `createOrUpdateUser`                           | Refused (`account not linked`)                                             |
| Account deletion API                                         | None; the project deletes its auth tables                                                                 | `deleteUser`, verified                                                     |
| E2E with no secrets                                          | **Run locally: seed, sign in, refresh, sign out** (protocol level, no browser)                            | **Run locally, passes** (Playwright, 3/3)                                  |
| npm `overrides` / extra packages                             | None / none                                                                                               | One `vitest` override / `react` 19 installed as a required peer            |
| Main risk                                                    | v1 to v2 migration; a hand-written client on a beta protocol                                              | Component lag behind upstream; per-IP limiting needs a client IP           |

## Cost

Both libraries are free (Apache-2.0 / MIT, which permit commercial use). Their cost is the Convex usage they add, plus the email sender once verification and reset exist. Convex prices are from [convex.dev/pricing](https://www.convex.dev/pricing) on 2026-10-07:

- Free and Starter include 1M function calls, 1 GB of database I/O, 0.5 GB of storage, and 20 GB-hours of action compute per month.
- Starter overage is $2.20 per 1M calls and $0.22 per GB.

Whether the Convex plan's terms allow commercial use is #9's check, because the plan is shared with the app.

**Convex usage measured for Option B.** These are scratch-app counts on the local backend, logging nested `runQuery`/`runMutation` calls per HTTP request, with rate limiting on. Each count includes the HTTP action itself.

| Request                                                        | Function calls |
| -------------------------------------------------------------- | -------------- |
| Sign up (email + password)                                     | 8              |
| Sign in (email + password), including the per-address throttle | 8              |
| Get session                                                    | 5              |
| Convex token                                                   | 5 to 6         |
| Sign out                                                       | 4              |

**Usage assumptions per MAU per month:**

- 10 app visits, each with one session check, one token fetch, and one 15-minute token refresh: about 170 calls.
- 1.5 password sign-ins: about 12 calls. (Email-code sign-in took about 26.)
- That totals about 180 calls. The estimate stays at **250 calls per MAU** for headroom.

Other usage:

- **DB I/O:** estimated at 2 KB per call (session, user, rate-limit row, and JWKS on token calls). It was not measured.
- **Storage:** under 0.05 GB at 10,000 users.
- **Password hashing:** it runs inside the HTTP action. At about 0.4 s and at most 64 MB per sign-in or sign-up, 10,000 MAU use under 0.5 GB-hours of the 20 included.
- **Client setting:** the Angular client sets `sessionOptions.refetchOnWindowFocus: false`, because by default every tab focus fetches the session.
- **Option A** was not measured. Its 1-hour JWT means fewer refreshes, so it is estimated at 150 calls per MAU.

**Email: none until the first production release.** Sign-in sends no email. Verification and reset are deferred (answer 6), and dev and preview need no sender. From the first production release, email covers verification and password reset only:

- **Volume assumption: 0.5 emails per MAU per month.** That allows one verification email per new password account (up to about 30% of MAU in a registration-heavy month, with Google users needing none) and resets for about 10% to 20% of users.
- **Reference price:** Resend ([resend.com/pricing](https://resend.com/pricing)). Free gives 3,000 emails/month **and at most 100/day**; Pro costs $20/month for 50,000.
- #26 chooses the actual sender.

| Monthly cost                                                         | 1,000 MAU                                                                                                                                                          | 10,000 MAU                                                                                                                                              |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **B: Better Auth.** Convex usage                                     | 0.25M calls and about 0.5 GB I/O, within the included amounts: **$0**. That is a quarter of the included calls and half the included I/O, which the app also uses. | 2.5M calls and about 5 GB I/O: **about $4.20** on Starter ($3.30 calls + $0.88 I/O), **up to $6.60** if the app alone already uses the included amounts |
| **B.** Email, before the first production release                    | **$0** (none sent)                                                                                                                                                 | **$0** (none sent)                                                                                                                                      |
| **B.** Email, from the first production release (500 / 5,000 emails) | **$0** (Resend Free, within 3,000/month; the 100/day cap allows about 100 new password accounts a day)                                                             | **$20** (Resend Pro; 5,000/month exceeds the free tier)                                                                                                 |
| **B: total**                                                         | **$0**                                                                                                                                                             | **about $4 to $7** before release; **about $24 to $27** after                                                                                           |
| **A: Convex Auth.** Convex usage                                     | 0.15M calls: **$0**                                                                                                                                                | 1.5M calls: **about $1.10 to $3.30**, plus I/O                                                                                                          |
| **A.** Email                                                         | Same as B                                                                                                                                                          | Same as B                                                                                                                                               |
| **A: total**                                                         | **$0**                                                                                                                                                             | **about $2 to $4** before release; **about $22 to $24** after                                                                                           |

**Against the shared hosting-plus-Convex cap (about $25/month, #9):**

- At 1,000 MAU, auth adds $0. It does use part of the included Convex quota, which #9's estimate must count.
- At 10,000 MAU, auth adds about $4 to $7 of Convex usage to that cap.
- Email is a separate service outside the cap, and #26 decides it. At 0.5 emails per MAU, a 3,000/month free tier lasts to about 6,000 MAU, or until the first day with more than 100 new password accounts, whichever comes first.

## Recommendation

**Option B: Better Auth through the Convex component, with email + password and Google.**

**Owner decision (2026-10-08):** at the owner's request, Convex Auth (Option A) was re-analysed in full, including a scratch run (below and Test evidence item 14). With that analysis in hand, the owner chose Better Auth and approved this ADR.

- It is the only candidate whose whole e2e sign-in path ran locally with no secrets and no inbox.
- Its client works from Angular without a port, and its `sub` is a stable user id.
- It refuses to link Google to an unverified password account instead of creating a duplicate.
- It has a free breached-password check that needs no key.
- Its password hash and per-account throttle can be configured to the levels below, and both were verified.

**Convex Auth, re-examined at the owner's request (2026-10-07).** It also meets every owner answer, and the scratch run confirmed the parts that matter: password sign-in, refresh, and sign-out from `convex/browser` with no React; the OWASP 32 MiB hash; `IS_TEST`-guarded seeding; and an install with no `overrides` entry. Being "already on Convex" does not separate the two, because Option B also runs entirely inside the project's Convex deployment and is also maintained by Convex. It is not chosen because, against this project's constraints, it moves more security-relevant code into this repository:

- the Angular client (token and refresh-token storage, cross-tab refresh lock, OAuth code exchange) on action shapes that Convex does not document, for a library Convex documents only for React and React Native;
- a `createOrUpdateUser` callback and a Google `profile()` to stop duplicate users and to honour `email_verified`;
- a project copy of the `Password` provider for the breached-password check and for equal handling of unknown addresses.

Option B's project code is the hash function and the per-address throttle, both verified. Option A's real advantages are the built-in per-account limit, no `overrides` entry, no `react` install, and Convex's active v2 work. **What would switch this to Convex Auth:** v2 reaching a stable release with its framework-agnostic `./browser` client, or `@convex-dev/better-auth` staying without a release that supports `better-auth` 1.7 while 1.6 stops receiving patches (see "What would reverse this").

### Packages

| Package                   | Version                                                                                                        | Type       | Licence    |
| ------------------------- | -------------------------------------------------------------------------------------------------------------- | ---------- | ---------- |
| `@convex-dev/better-auth` | 0.12.x                                                                                                         | dependency | Apache-2.0 |
| `better-auth`             | 1.6.x (pinned below 1.7 by the component's peer range)                                                         | dependency | MIT        |
| `@noble/hashes`           | 2.x (2.4.0 in the scratch run; already in `better-auth`'s tree, now imported directly for the scrypt settings) | dependency | MIT        |

- `convex` is already accepted (ADR 0001).
- Transitive packages include `convex-helpers`, `jose`, `zod`, `kysely`, `nanostores`, `better-call`, `@noble/*`, and `@better-auth/*`. All have permissive licences and none has an install script, so ADR 0003's `allowScripts` map is unchanged.
- `package.json` gains `"overrides": { "better-auth": { "vitest": "$vitest" } }` until the component accepts `better-auth` 1.7.
- npm also installs `react` 19.x, because the component declares it as a required peer. No app code imports it, and it is not an approved framework for this project. The sign-in feature adds `react`, `react-dom`, and `@convex-dev/better-auth/react` to ESLint's core `no-restricted-imports` rule (ADR 0002 already uses that rule), so an accidental import fails lint.
- Moving to `better-auth` 1.7 or the component to 0.13 is a minor bump and needs no gate, but it must pass the e2e sign-in spec.

### Server configuration (summary for the sign-in feature)

- `convex/convex.config.ts` uses the component. `convex/auth.config.ts` contains **only** `getAuthConfigProvider()`.
- `convex/auth.ts` `createAuth(ctx)`:
  - `baseURL: CONVEX_SITE_URL`.
  - `trustedOrigins`: `SITE_URL`, plus on previews the request's `Origin` if it matches `PREVIEW_ORIGIN_PATTERN` (see Deployments).
  - `session: { expiresIn: 7 days, updateAge: 1 day }`.
  - `emailAndPassword: { enabled: true, minPasswordLength: 15, maxPasswordLength: 128, requireEmailVerification: false, password: { hash, verify } }`. `hash` and `verify` come from `convex/lib/password.ts` (see Passwords). `requireEmailVerification` turns on with #26 (see "Deferred until #26").
  - `account.accountLinking: { enabled: true, trustedProviders: [] }`. Google is **not** a trusted provider, so linking needs both emails verified.
  - `user.deleteUser.enabled: true`.
  - `rateLimit: { enabled: !IS_TEST, storage: "database" }`.
  - `advanced.ipAddress.ipAddressHeaders: ["cf-connecting-ip"]` (to be verified; see "Rate limits and lockout").
  - `hooks.before` and `hooks.after` on `/sign-in/email`: the per-address throttle.
  - `socialProviders.google`, only when `GOOGLE_CLIENT_ID` is set.
  - Plugins: `haveIBeenPwned({ enabled: !IS_TEST })`, `crossDomain({ siteUrl })`, and `convex({ authConfig })`. No `emailOTP` plugin.
- `convex/http.ts`: `authComponent.registerRoutes(http, createAuth, { cors: true })`.

### Passwords

- **Hashing: scrypt N=2^15, r=8, p=3 (32 MiB),** one of the settings in [OWASP's Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html). It is implemented in `convex/lib/password.ts` with `@noble/hashes`.
  - **Format:** the hash is stored as `scrypt$15$8$3$<salt>$<key>` (16-byte random salt, 32-byte key, NFKC-normalised input), so the parameters can be raised later without breaking stored hashes.
  - **Comparison:** keys are compared in constant time.
  - **Why not the default:** Better Auth's default (N=2^14, r=16, p=1) does about a quarter of the work OWASP's settings do.
  - **Why not stronger:** OWASP's 64 MiB and 128 MiB settings **run out of memory** in the Convex V8 runtime (64 MB limit, [Convex limits](https://docs.convex.dev/production/state/limits)), verified. The 32 MiB setting is the strongest one that fits.
  - **Measured:** about 385 ms per hash on the local backend, against about 100 ms for the default. A full sign-in request takes about 0.5 s.
  - **Alternatives rejected for launch:** argon2id and native scrypt need the Node runtime. HTTP actions cannot run there, so every hash would need an extra action call.
  - **Check for the sign-in feature:** it measures sign-in on a cloud dev deployment. If a request takes over 1.5 s there, the feature drops to N=2^14, r=8, p=5 (16 MiB, also on OWASP's list) and records the timing.
- **Policy** ([NIST SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b.html), section on password verifiers):
  - **Minimum 15 characters.** NIST requires 15 when a password is the only factor, as it is here. It allows 8 only when the password is part of multi-factor authentication. Better Auth's default is 8.
  - **Maximum 128 characters.** NIST asks for at least 64.
  - **No composition rules.** NIST forbids them.
  - Paste and password managers are allowed: `autocomplete="email"`, `new-password`, and `current-password`. This also meets WCAG 2.2 3.3.8.
  - The sign-up screen says "at least 15 characters; a phrase of several words works".
- **Breached-password check:** the `haveIBeenPwned` plugin checks new passwords on sign-up, change, and reset against the [Pwned Passwords range API](https://haveibeenpwned.com/API/v3).
  - **Privacy:** it sends only the first 5 hex characters of the password's SHA-1 (k-anonymity) and uses `Add-Padding`.
  - **Terms:** the API is free, needs no API key, has no rate limit, and has "no licencing or attribution requirements".
  - **Measured:** `passwordpassword` (16 characters) returned `400 PASSWORD_COMPROMISED`.
  - **Failure mode:** it fails closed. If the API is unreachable, sign-up returns "Failed to check password. Please try again later." Existing users can still sign in, because only new passwords are checked.
  - **E2E:** disabled under `IS_TEST`, so e2e makes no outside network calls. A unit test with a mocked `fetch` covers it instead.
- **Changing a password** (signed-in settings, a later slice): `changePassword` requires the current password and is called with `revokeOtherSessions: true`. A Google-only user can add a password through the server-only `setPassword` API from a signed-in screen.

### Identity key and account linking

- **Helpers in `convex/lib/` key users on `identity.subject`** (the Better Auth user id), stored as `users.authUserId` with an index.
- **Why not `tokenIdentifier`:**
  - It is `${CONVEX_SITE_URL}|${subject}`. The issuer part is the deployment's HTTP-action URL. That URL changes if production later moves HTTP actions to a custom domain, and every stored key would then stop matching.
  - `auth.config.ts` has exactly one provider, so `subject` alone cannot collide across issuers.
  - If a second issuer is ever added, that ADR migrates the key to `tokenIdentifier`.
- **App user record:** created on the first sign-up through the component's user triggers (`triggers.user.onCreate`) and deleted through `onDelete`. The sign-in feature verifies that a trigger failure also fails the sign-up. Functions read the app's own `users` table by index and do not call the component on each request.
- **Email verification state:** password users have `emailVerified: false` until verification email exists (#26). Google users get Google's `email_verified` (true for Google accounts).
- **Exact behaviour when one address uses both methods:**

| Case                                                                                                                        | What happens                                                                                                                        | What the user sees                                                                                                                                                               |
| --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Google sign-in; a **verified** account with that email exists (created by Google, or a password account after verification) | Linked to that account                                                                                                              | Signed in                                                                                                                                                                        |
| Google sign-in; an **unverified password account** with that email exists (**every password account before #26**)           | **Refused** (`account not linked`). No link, no new account. Better Auth redirects to the error URL with `error=account_not_linked` | The sign-in page reads: "This email already has a password account. Sign in with your password." Google stays unusable for that address until the email is verified (after #26). |
| Password sign-up; an account with that email exists (Google or password)                                                    | `422 USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL`                                                                                         | "An account with this email already exists. Sign in instead, or use Google if you signed up with Google."                                                                        |
| Password sign-in for a Google-only account                                                                                  | `401 INVALID_EMAIL_OR_PASSWORD` (dummy hash, same timing)                                                                           | The generic "Email or password is incorrect" message, with a hint that the address may use Google                                                                                |
| Google sign-in for a new email                                                                                              | New account, email verified                                                                                                         | Signed in                                                                                                                                                                        |

No account is ever linked on an unverified email, so no account takeover through linking is possible.

**The consequence until #26: address squatting.** Anyone can create a password account for an address they do not own. The squatter gets nothing of the real owner's. It does block the real owner from using that address, both for password sign-up and for Google, until the squatted account is removed. Before #26 only dev and preview exist, with no real users, so this is accepted there. "Deferred until #26" lists the production fix.

### Tokens, sessions, rate limits, redirects

- **Convex JWT:** 15 minutes (component default), fetched from `/api/auth/convex/token`. The Convex client refetches before expiry through `fetchToken({ forceRefreshToken: true })`. Sign-out deletes the session at once. A JWT already issued stays valid for at most 15 minutes.
- **Session:** 7 days from last use, extended at most once a day while used (sliding). There is no absolute cap at launch. `freshAge` (1 day) means account deletion needs a session younger than a day, or the user signs in again.
- **WCAG 2.2.1 (Timing Adjustable), deferred here by ADR 0005:** the only time limit on a signed-in user is the 7-day idle expiry, which is beyond the criterion's 20-hour exception. No in-page timeout or warning is needed. The throttle delay below is a security limit, and the message states the wait. The sign-in feature's tester checks this under ADR 0005's manual 2.2.1 row.

### Rate limits and lockout

- **Per address (project code, no package; verified).**
  - **Mechanism:**
    - `hooks.before` on `/sign-in/email` reads a `signInFailures` row keyed on the normalised email.
    - `hooks.after` records the outcome: a `401` counts as a failure, and a success deletes the row.
  - **Schedule:** 5 failures are free. Then each further attempt waits 1 minute, doubling up to a 1-hour cap.
  - **While throttled:** the answer is `429 TOO_MANY_ATTEMPTS`, **even for the correct password**, so the throttle is not an oracle.
  - **Unknown addresses** get exactly the same responses, so the throttle reveals nothing about which addresses exist.
  - **Hard limit:** at **100 consecutive failures** (NIST SP 800-63B-4's ceiling), password sign-in for that address is disabled. Before #26 the owner clears it in the dashboard; after #26 a password reset clears it.
  - **Bound and trade-off:** this caps online guessing at about 35 tries per address on the first day and 24 a day after that, so the 100-failure limit is reached in about 4 days. An attacker can keep a victim's address throttled with about one attempt an hour. The victim sees "Too many attempts. Try again in N minutes" and can still use Google if it is linked. This trade-off is accepted instead of a hard lockout.
- **Per IP (Better Auth, `storage: "database"`):**
  - Limits: 3 requests per 10 s on `/sign-in/*` and `/sign-up/*`, and 100 per 10 s on all auth paths.
  - **Verified with a `cf-connecting-ip` header:** the fourth sign-in from one address got 429, and a different address was still allowed.
  - **This depends on a client IP reaching the HTTP action.** The first sign-in feature must log request headers on a cloud dev deployment and confirm that `cf-connecting-ip` carries the browser's address and cannot be set by the client.
  - If it does not, the per-IP limiter is turned off, because a single shared bucket would block every user after three sign-ins in 10 s. The per-address throttle stays.
- **Under `IS_TEST`:** the per-IP limiter is off, because local e2e has no client IP. The per-address throttle stays on, because it needs no IP. `convex-test` and unit tests cover the limiter configuration.

### Return-to-registration URL

- The sign-in route takes `returnTo` as a query parameter.
- `returnTo` is accepted only if all of these hold: it starts with `/`; it does not start with `//` or `/\`; and, when parsed against a placeholder origin, it keeps that origin. Anything else becomes `/`.
- For Google, `returnTo` is passed as a **relative** `callbackURL`. The `crossDomain` plugin resolves it against `SITE_URL`, and Better Auth's origin check rejects any other origin.
- The scratch e2e run shows `returnTo=//evil.example/steal` landing on `/`.

### Angular wiring (fits ADR 0006 with no adapter API change)

The `ConvexAuthSource` passed to `provideConvexAuth()` is a root service. This is abridged from the scratch app (`src/app/core/auth.ts`):

```ts
export const AUTH_CLIENT = new InjectionToken<AuthClient | null>('AUTH_CLIENT', {
  providedIn: 'root',
  // Browser only: no Better Auth client exists during a server render.
  factory: () =>
    isPlatformBrowser(inject(PLATFORM_ID)) && __CONVEX_SITE_URL__ ? makeClient() : null,
});

@Injectable({ providedIn: 'root' })
export class AuthService implements ConvexAuthSource {
  private readonly client = inject(AUTH_CLIENT);
  private readonly _signedIn = signal(false);
  readonly signedIn = this._signedIn.asReadonly();
  private cached: string | null = null;
  constructor() {
    this.client?.useSession.subscribe((s) => {
      // Better Auth session store
      if (!s.data?.session) this.cached = null;
      this._signedIn.set(!!s.data?.session);
    });
    // also: exchange a one-time `ott` query parameter after a Google redirect
  }
  fetchToken = async ({ forceRefreshToken }: { forceRefreshToken: boolean }) => {
    if (!this.client) return null;
    if (this.cached && !forceRefreshToken) return this.cached;
    const { data } = await this.client.convex.token({ fetchOptions: { throw: false } });
    return (this.cached = data?.token ?? null);
  };
  signInWithPassword = (email: string, password: string) =>
    this.client!.signIn.email({ email, password });
}
// app.config.ts: provideConvexAuth(...) with the AuthService instance
```

- **`fetchToken`, `signedIn`, and `onChange`** match ADR 0006's interface exactly. `onChange` is not needed.
- **Sign-out** calls `authClient.signOut()`. That deletes the session row and the stored cookie. The session store then emits no session, `signedIn` turns false, and the adapter's effect calls `clearAuth()`. Live queries rerun as anonymous (verified).
- **One addition outside the adapter API, already in ADR 0006:** the client needs the deployment's HTTP-action URL. `scripts/ng-convex.mjs` (ADR 0006) also defines `__CONVEX_SITE_URL__`, derived from `CONVEX_URL`: `.convex.cloud` becomes `.convex.site` for cloud deployments, and port 3210 becomes 3211 for the local backend. Like `CONVEX_URL`, it is public.
- **Google redirect return:** after Google, the `crossDomain` plugin redirects to `SITE_URL + returnTo + ?ott=<one-time token>`. `AuthService` exchanges `ott` for a session on start-up and removes it from the URL, mirroring the component's React provider. This was **not exercised** in the scratch run, which had no Google client, so the Google slice verifies it on a dev deployment.

### Server-rendered public pages

- **No auth code runs during a server render.** `AUTH_CLIENT` is `null` on the server, `CONVEX_AUTH` is ignored there (ADR 0006), and public pages inject nothing from auth.
- **The SDK is in the server bundle.** `provideConvexAuth()` is registered in the shared `app.config.ts`, so the Better Auth client modules **are** in the server bundle. They **touch no browser globals at module evaluation**: the `crossDomain` client plugin checks `typeof window` only when the client is created. The scratch build prerendered `/` and server-rendered `/leagues/abc` in Node with no errors. The rule for features: the Better Auth client is created only in the `AUTH_CLIENT` factory.
- **Hand-off:**
  1. A public league page (`RenderMode.Server`, anonymous) links to `/sign-in?returnTo=/leagues/<slug>/register`.
  2. The sign-in route uses `RenderMode.Client`. A sign-up route works the same way.
  3. After a successful password sign-in or sign-up, the router navigates to the validated `returnTo`.
  4. If that target is a Server route, its personalised parts load after hydration (ADR 0006).

  The scratch e2e run covers this path end to end, and the raw server HTML of the public page contains no JWT.

### Deployments, callbacks, and secrets

The Google redirect URI for every deployment is `<CONVEX_SITE_URL>/api/auth/callback/google`. Google requires HTTPS except for loopback hosts, forbids wildcards, and requires the host's suffix to be on the Public Suffix List. `convex.site` is on that list ([Google redirect URI rules](https://developers.google.com/identity/protocols/oauth2/web-server)).

Email + password needs **no email sender on any deployment** until #26.

| Deployment                                                                | Email + password | Verification and reset email                                                                                    | Google                                                                                                                                                                                                                                                                                                                           | Callback / allowed origins                                                                                                                                                                                                                                                                               | Environment and secrets (where)                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Local e2e** (anonymous local backend, ADR 0005)                         | Yes              | None                                                                                                            | **No** (no Google variables set, button hidden)                                                                                                                                                                                                                                                                                  | `SITE_URL=http://localhost:4000`. No callback                                                                                                                                                                                                                                                            | Set by Playwright `globalSetup` with `npx convex env set`: `BETTER_AUTH_SECRET` (random, generated per run, never stored), `SITE_URL`, `IS_TEST=true`. **No stored secret**, so fork PRs work.                                                                                                   |
| **Developer dev deployment** (`npx convex dev`, cloud, one per developer) | Yes              | None until #26. After #26, as #26 decides (owner-only sandbox or none)                                          | Optional: the owner adds `https://<dev-name>.convex.site/api/auth/callback/google` to a **non-production** Google OAuth client (consent screen in Testing mode, listed test users only)                                                                                                                                          | `SITE_URL=http://localhost:4200` (or the local SSR port)                                                                                                                                                                                                                                                 | Set by the developer on their own dev deployment with `npx convex env set`: `BETTER_AUTH_SECRET`, `SITE_URL`, and optionally `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` (dev client). No email key before #26.                                                                                    |
| **Per-PR preview** (#9, #15)                                              | Yes              | None until #26. After #26, as #26 decides                                                                       | **No.** Every preview gets a new random `*.convex.site` callback that cannot be registered in advance, and wildcards are refused. A proxy through a fixed deployment (Better Auth's `oAuthProxy`) is rejected for launch: it is not on the component's supported list, and it shares an identity-asserting secret with previews. | `SITE_URL` cannot be set per preview through default env vars. `trustedOrigins` therefore also accepts a request `Origin` that matches `PREVIEW_ORIGIN_PATTERN`. That is the host's **project-specific** preview hostname pattern, fixed by #15 once #9 names the host (never a bare `*.<host-domain>`). | **Convex default preview environment variables** (dashboard, set once): `BETTER_AUTH_SECRET` (a preview-only value, never the production one), `SITE_URL`, `PREVIEW_ORIGIN_PATTERN`. **Not** `IS_TEST`, **not** Google, no email key before #26.                                                 |
| **Production**                                                            | Yes              | **Required before the first production release**, through #26's sender on the project's verified sending domain | Yes. The owner registers `https://<prod-name>.convex.site/api/auth/callback/google` on the **production** Google OAuth client                                                                                                                                                                                                    | `SITE_URL` is the production app URL: the host's default domain until the first release, then the custom domain                                                                                                                                                                                          | **Owner-held**, set by the owner in the production deployment's environment: `BETTER_AUTH_SECRET`, `SITE_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and #26's email API key. The Angular host needs **no** auth secret, only the public `CONVEX_URL` and `CONVEX_SITE_URL` at build time. |

## Deferred until #26 (verification and password reset)

**What waits for #26.** These are a release-blocking feature slice, `Blocked by: #26` and #7:

- **Verification email:** `emailVerification: { sendVerificationEmail, sendOnSignUp: true }` and `emailAndPassword.requireEmailVerification: true`.
  - Unverified password accounts can then no longer sign in. Better Auth returns `403 EMAIL_NOT_VERIFIED`, and the screen offers to resend the email.
  - Sign-up for an existing address then gets Better Auth's generic response instead of `422`, which closes the sign-up enumeration above.
- **Password reset:** `emailAndPassword.sendResetPassword` and `revokeSessionsOnPasswordReset: true`. A reset also clears the per-address throttle's hard limit.
- **Squatted addresses:** a scheduled function deletes password accounts whose email is still unverified 7 days after sign-up. A squatted address is then freed for its real owner, including for Google sign-in.
- **Format choice:** links or codes. Better Auth sends a verification link to `CONVEX_SITE_URL/api/auth/verify-email`. The `emailOTP` plugin offers `email-verification` and `forget-password` codes instead. That slice chooses between them. A code avoids the "link opens in the mail app's browser" problem described in the earlier revision of this ADR.

**What users experience before then.** This applies to dev and preview only, because production is blocked:

- There is no "Forgot password?" link. `/request-password-reset` returns `400 RESET_PASSWORD_DISABLED`, and `/send-verification-email` returns `400 VERIFICATION_EMAIL_NOT_ENABLED` (both verified).
- **No self-serve reset:** a tester who forgets a password asks the owner to delete the account in the dev or preview dashboard, or signs up again with another address. E2E users are seeded fresh on every run.
- Emails stay unverified, so Google cannot link to a password account (see the linking table).
- No email is sent from any deployment, and no sender key exists anywhere.

**The first production release is blocked** until #26 is accepted and the verification and reset slice is merged. The production deploy request (`gate:production`) lists both as prerequisites.

## Testing

### E2E sign-in with no secrets and no inbox (answer 4)

- **Path:** the e2e test seeds a user, then signs in with **email + password through the real UI**. No email, code, or outbox is involved. **E2E covers the password path; Google sign-in is not exercised in e2e.**
- **Seeding:** `testing:seedLeague` is an `internalAction` behind the `IS_TEST` guard.
  - It calls Better Auth's own `auth.api.signUpEmail` with an email and a password that the test generates per run (random, never stored). That creates the user and a `credential` account with a real scrypt hash.
  - It then calls an internal mutation that writes the app's `users` row (keyed on the Better Auth id) and the tenant's leagues.
  - It is an action because the sign-up runs through the component's adapter (`ctx.runMutation`). ADR 0005's list of test-only function kinds already includes `internalAction` for this.
- **Reset:** `testing:reset` (ADR 0005) also clears the component's tables, **including `jwks`**, and the `signInFailures` table. Otherwise a new per-run `BETTER_AUTH_SECRET` cannot decrypt the old key, and every token request returns HTTP 500. Amended 2026-12-29: only a run with `IS_TEST` clears `jwks`; the staging reset keeps it, as [ADR 0005](0005-e2e-and-accessibility-testing.md) says.
- **Guard, and why the path cannot be used elsewhere:**
  - The only test-only piece is seeding. Sign-in itself is the production code path, so there is no test sign-in backdoor at all.
  - The seeding functions are internal, so no client can call them, and they throw unless `IS_TEST` is set.
  - `IS_TEST` is never set on dev, preview, or production deployments (ADR 0005). #15 adds a deploy step that fails if `npx convex env get IS_TEST` returns a value on a preview or production deployment.
  - `IS_TEST` also turns off the breached-password check and the per-IP limiter, so the #15 check protects those as well.
  - No test issuer is added to `auth.config.ts`, so no alternative token path exists.
- **Evidence (local runs, 2026-10-07; details in Test evidence):**
  - With `IS_TEST` set, Playwright signed the seeded user in with a password from the public page and returned to the registration route. A wrong password showed the generic message, and `returnTo=//evil.example/steal` landed on `/`: 3/3 passed, with no console errors.
  - With `IS_TEST` removed from the same deployment, `testing:seedLeague` failed with `testing functions are disabled: IS_TEST is not set`, and the e2e sign-in test failed at its seeding step.

### Convex function tests with faked identities (ADR 0004)

`withIdentity` fakes the claims that the real backend produced. The scratch run decoded a real token: `sub` is the Better Auth user id and `iss` is `CONVEX_SITE_URL`, plus `email`, `emailVerified`, `name`, and `sessionId`. Convex exposed it as `subject`, `issuer`, and `tokenIdentifier` (`http://127.0.0.1:3211|<id>`), with the other claims as custom fields.

```ts
const asUser = (authUserId: string, email: string, emailVerified = false) => ({
  subject: authUserId,
  issuer: 'http://127.0.0.1:3211',
  email,
  emailVerified,
  name: email,
  sessionId: 's1',
});
await t
  .withIdentity(asUser('auth-alice', 'alice@example.test'))
  .query(api.leagues.getForMember, { leagueId: leagueA }); // seeded member: ok
await expect(t.query(api.leagues.getForMember, { leagueId: leagueA })).rejects.toThrow(
  /UNAUTHENTICATED/,
); // unauthenticated
await expect(
  t
    .withIdentity(asUser('auth-bob', 'bob@example.test')) // other league
    .query(api.leagues.getForMember, { leagueId: leagueA }),
).rejects.toThrow(/FORBIDDEN/);
```

- Seeding inserts `users` rows with `authUserId` equal to the faked `subject`.
- A fourth test asserts that the faked identity's `subject`, `issuer`, `tokenIdentifier` format, `email`, and `emailVerified` match the real token's shape.
- Password users carry `emailVerified: false` until #26, so tests fake both values wherever a function's behaviour depends on it.
- The suite passed 4/4 on `convex-test` 0.0.60 and `vitest` 5.0.3.
- Functions that call the component directly (for example `authComponent.getAuthUser`) would need the component registered in `convex-test` (`@convex-dev/better-auth/test`). The helper design above avoids that.

## Data, ages, and deletion

|                                     | A: Convex Auth                                                                                                                                                                                                                                                                               | B: Better Auth component                                                                                                                                                                                                                                                                                 |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Where identity data is stored       | The project's Convex deployment (app-schema tables), including password hashes                                                                                                                                                                                                               | The project's Convex deployment (component tables), including password hashes on the `account` row                                                                                                                                                                                                       |
| Region                              | The deployment's region: US East (N. Virginia) or EU West (Ireland), chosen when the deployment is created and not changeable afterwards ([Convex regions](https://docs.convex.dev/production/regions)). #9 picks it. #26 covers the email sender's region. Google holds the Google account. | Same                                                                                                                                                                                                                                                                                                     |
| Deleting an account at the provider | No API. A project mutation deletes the user's `authAccounts`, `authSessions`, `authRefreshTokens`, and `authVerificationCodes` rows and the user.                                                                                                                                            | `deleteUser`: from the client it needs a session younger than `freshAge` (or the current password); on the server it is `auth.api.deleteUser`. Verified: afterwards the user row and its sessions were gone.                                                                                             |
| Deleting in Convex app data         | Same mutation                                                                                                                                                                                                                                                                                | The component's `onDelete` user trigger deletes or anonymises the app's `users` row and dependent records (feature work). Convex backups keep data until they rotate out. The user revokes Google access in their Google account. The app stores no Google refresh token beyond the deleted account row. |

**Ages:** accounts are **adults only** at launch.

- Minors are roster entries (for example a `players` record with a `guardianUserId`) managed by a guardian or organizer. They never have an auth identity, so the auth design does not change when guardian-managed profiles arrive.
- Neither library has terms on user age.
- Google accounts are open to users from 13 (older in some countries), so Google sign-in does not prove adulthood.
- The adults-only rule is a product rule, enforced by the sign-up and registration flow (for example an 18+ confirmation), not by the provider.

## Transactional email: a separate decision is needed

**Yes, but it blocks the first production release, not sign-in features.** Option B, like every library option, sends no email. Sign-in at launch is email + password and Google, and neither sends email. Verification and reset are needed before the first production release (answer 6). #26 (`decision: transactional email`, `gate:technology`) covers:

- **The sender** (for example Resend, Postmark, or Amazon SES) and how Convex calls it: plain `fetch` from an action, or a Convex component such as `@convex-dev/resend` 0.2.8 (Apache-2.0), which has retries and status webhooks.
  - Better Auth runs `sendVerificationEmail` and `sendResetPassword` as background tasks. The HTTP response therefore reports success even when the send throws, so failures surface only in logs.
  - #26 states how failures are noticed.
- **A sending domain the project controls, with SPF, DKIM, and DMARC records.** It is bought before the first production release (answer 6). Neither the host's default domain nor `*.convex.site` can carry the project's DNS records.
- **Dev and preview before that domain exists:** no sending at all, or an owner-only sandbox. For example, Resend's `resend.dev` sender returns 403 for any other recipient ([Resend docs](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain)). Any approach that exposes a verification or reset token outside email needs a guard as strict as `IS_TEST`.
- **Free-tier fit:** at 0.5 emails per MAU, 1,000 MAU is about 500 emails a month and 10,000 MAU is about 5,000. A 100/day cap limits a busy registration day to about 100 new password accounts.
- **Email template visuals.** They are user-visible, so `gate:ui-design` applies to them. Later product notifications beyond sign-in are also out of this ADR's scope.

Sign-in feature issues carry `Blocked by: #7` only. The verification and reset slice carries `Blocked by: #26` and blocks the first production release.

## Consequences

- **New dependencies:** `@convex-dev/better-auth` 0.12.x, `better-auth` 1.6.x, and `@noble/hashes` 2.x (already transitive), plus one `overrides` entry, and `react` 19.x installed as the component's required peer (never imported). None has an install script, so ADR 0003's `allowScripts` map is unchanged. No paid service before the first production release.
- **External call:** the Pwned Passwords API (`api.pwnedpasswords.com`) is called from Convex on sign-up and on password change. It is free, keyless, and sends only a 5-character hash prefix.
- **No prebuilt or hosted sign-in UI.** Better Auth is headless.
  - The sign-in and sign-up screens are built in Angular with ADR 0007's spartan/ui components and design tokens, and they go through **`gate:ui-design`** in the sign-in feature issue. That includes the password rules text, error states (wrong password, throttled, breached password, existing account, `account not linked`), and the show-password control.
  - The one hosted screen is **Google's account chooser and consent page**, which cannot be styled. It shows the app name from the Google consent configuration, and the redirect domain `<prod-name>.convex.site` until production moves HTTP actions to a custom domain.
  - Convex custom domains need the Convex Pro plan ($25 per developer per month), which is beyond the #9 budget at launch. The other route is a host-level rewrite of `/api/auth/*`, which would be #9's decision or a later ADR's.
- **Sign-in feature slices:**
  1. **Email + password sign-up and sign-in (first slice).**
     - The server configuration above, `convex/lib/password.ts` with its timing check on a cloud dev deployment, and the `haveIBeenPwned` plugin.
     - The per-address throttle and its 100-failure limit.
     - `AuthService` and `AUTH_CLIENT`; sign-in and sign-up routes as `RenderMode.Client`; `returnTo` validation with tests.
     - The `user.onCreate` and `onDelete` triggers.
     - Verifying the client-IP header on a cloud dev deployment.
     - The e2e seeding (`internalAction`) and reset additions.
     - `Blocked by: #7`.
  2. **Google.** After the owner creates the dev and production Google OAuth clients. Includes the `account not linked` message. `Blocked by: #7`.
  3. **Email verification and password reset**, with the unverified-account cleanup (see "Deferred until #26"). `Blocked by: #26`. It blocks the first production release.
- **`convex/` code is type-checked by the Angular app's compiler** through `convex/_generated/api.d.ts`. The app's `noPropertyAccessFromIndexSignature` therefore applies to it, and `process.env["NAME"]` must use bracket access. Under TypeScript 6, `convex/tsconfig.json` needs `"types": ["node"]` for `process`. Both were found in the scratch build, and #10 and #11 apply them.
- **Secrets runbook:** changing `BETTER_AUTH_SECRET` on any deployment requires rotating the JWKS. Delete the `jwks` rows, and a new key is created on the next token request. The rotation signs everyone out, because existing session tokens are tied to the old secret. Password hashes do not depend on the secret. Production rotation is an owner step under `gate:production`.
- **Ongoing risk:** the component lags `better-auth` releases.
  - Upstream security fixes on 1.7 that are not back-ported to 1.6 would force waiting for the component, or a local install of the component's code.
  - The weekly dependency update (#8) surfaces component releases. Any `better-auth` advisory is checked against 1.6.x.
- **What would reverse this:**
  - The per-IP limiter cannot get a trustworthy client IP, and the per-address throttle proves insufficient.
  - The 32 MiB scrypt setting is too slow on Convex cloud, and the 16 MiB fallback is too.
  - The component stays pinned to an unpatched `better-auth` line.

  If any of these happens, revisit Convex Auth v2 once it leaves alpha (it then offers a framework-agnostic client), or a hosted provider if the owner relaxes answer 4.

- **Acceptance:** accepted by the owner on 2026-10-08, after the re-analysis of Convex Auth, choosing Better Auth.

## Test evidence

**Environment:** run on 2026-10-07 on macOS arm64 with Node 26.11.0 and npm 11.20.0, in a scratch directory outside the repository.

**Versions:** `@angular/core` 22.2.1 (CLI 22.2.2, `ng new web --ssr`), `convex` 1.46.0, `@convex-dev/better-auth` 0.12.5, `better-auth` 1.6.33, `@noble/hashes` 2.4.0, `convex-test` 0.0.60, `vitest` 5.0.3, `@playwright/test` 1.64.0 (Chromium headless shell), local backend `precompiled-2026-10-06-a3538c6`.

**History:** the first revision of this ADR ran the same scratch app with email codes. This revision changed it to email + password and re-ran the steps that depend on the sign-in method.

1. **Install:** `npm install @convex-dev/better-auth@0.12.5 better-auth@1.6.33` next to the CLI's `vitest` 5 failed with `ERESOLVE` (`peerOptional vitest@"^2.0.0 || ^3.0.0 || ^4.0.0" from better-auth@1.6.33`). With the `overrides` entry it installed, and `npm ls` showed a single `vitest@5.0.3`. The lockfile marks `hasInstallScript` only on `esbuild`, which ADR 0003 already lists.
2. **Anonymous local backend, no login:** `CONVEX_AGENT_MODE=anonymous npx convex dev` ran with an empty `HOME` and stdin from `/dev/null`. It printed `[Local] Port 3210 • No Convex account`, installed the `betterAuth` component, and pushed the functions.
3. **Password hashing in the Convex V8 runtime** (internal action; times are per call, three calls each):
   - Better Auth's default `hashPassword`: about 95 to 110 ms. The hash had the shape `<32 hex>:<128 hex>`, and `process.versions.node` was undefined.
   - `@noble/hashes` `scryptAsync` at N=2^15, r=8, p=3: 383 to 386 ms.
   - N=2^16, r=8, p=2 and N=2^17, r=8, p=1: both `JavaScript execution ran out of memory (maximum memory usage: 64MB)`.
   - With `convex/lib/password.ts` wired in, the stored hash had the shape `scrypt$15$8$3$<32 hex>$<64 hex>`. Sign-in with the right password took 495 ms, sign-in with an unknown address 442 ms, and sign-up 500 ms.
4. **Policy, over HTTP:**
   - 14 characters: `400 PASSWORD_TOO_SHORT`.
   - 129 characters: `400 PASSWORD_TOO_LONG`.
   - `passwordpassword`: `400 PASSWORD_COMPROMISED`, with the Pwned Passwords API called from the local backend.
   - A random 24-character password: `200`.
   - The same email again: `422 USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL`.
   - `/request-password-reset`: `400 RESET_PASSWORD_DISABLED`.
   - `/send-verification-email`: `400 VERIFICATION_EMAIL_NOT_ENABLED`.
5. **Per-address throttle:**
   - Known address: wrong passwords 1 to 5 returned `401 INVALID_EMAIL_OR_PASSWORD`. The 6th wrong password, and then the **correct** password, returned `429 TOO_MANY_ATTEMPTS`.
   - Unknown address: the identical sequence (401 ×5, then 429).
6. **Per-IP limiter** (enabled for this check, with `cf-connecting-ip` set): from `203.0.113.1`, sign-ins 1 to 3 returned 401 and the 4th returned 429. From `203.0.113.2`, the next sign-in returned 401.
7. **Rejection without `IS_TEST`:** `testing:seedLeague` failed with `testing functions are disabled: IS_TEST is not set`, and the Playwright sign-in test failed at its seeding step.
8. **Scratch `ng new --ssr` app:**
   - Wiring: the ADR 0006 surface (`CONVEX_CLIENT` browser-only, `CONVEX_AUTH`, `provideConvexAuth`), with `AuthService` as the `ConvexAuthSource`.
   - Routes: `''` Prerender, `leagues/:id` Server, `sign-in` and `leagues/:id/register` Client.
   - Build: `ng build` (development configuration) printed `Prerendered 1 static route.`. The production configuration was built in the first revision, and the sign-in method does not affect it.
   - Server: `node dist/web/server/server.mjs` returned 200 for `/leagues/abc`.
9. **Playwright against that server and the local backend** (development build, so hydration checks were active), 3/3 passed. This was run before and after the scrypt change.
   - (a) The raw server HTML was checked (no JWT). Then: public page → Register → sign-in with `returnTo` → email + seeded password → back on the registration route showing "signed in as \<seeded email\>" → sign-out shows "anonymous". No console errors.
   - (b) A wrong password showed "Invalid email or password" and stayed on `/sign-in`.
   - (c) `returnTo=//evil.example/steal` ended on `/`.
10. **Function calls** (Cost section): an instrumented `ctx` logged nested calls per request. Sign-in made 7 nested calls (8 with the HTTP action), and so did sign-up.
11. **`convex-test`:** 4/4 passed (Testing section).
12. **From the first revision, unchanged by the sign-in method:**
    - Token TTL is 900 s with `aud` `convex`.
    - `ConvexHttpClient` with that token: the user's own league returned data, the other league threw `FORBIDDEN`, and no token threw `UNAUTHENTICATED`.
    - After sign-out, the token endpoint returned 401.
    - `deleteUser` removed the user and its sessions.
    - Regenerating `BETTER_AUTH_SECRET` without clearing `jwks` made `/api/auth/convex/token` return 500 (`Failed to decrypt private key`). Clearing `jwks` fixed it.
13. **Not run:** Google sign-in and the `account not linked` refusal, because there was no Google OAuth client. The behaviour is taken from `dist/oauth2/link-account.mjs` in `better-auth` 1.6.33, and the Google slice verifies it on a dev deployment.
14. **Option A, Convex Auth (added at the owner's request, 2026-10-07; Node 24.16.0, npm 11.13.0, local backend `precompiled-2026-10-06-a3538c6`):**
    - **Install resolution** (`npm install --package-lock-only --ignore-scripts`) next to `convex` 1.46.0, `vitest` 5.0.3, `typescript` 6.0.3, `@angular/core` and `@angular/build` 22.2.1, `convex-test` 0.0.60:
      - `@convex-dev/auth` 0.0.96 + `@auth/core` 0.41.3: resolved with **no override**; no `react` in the lockfile; `hasInstallScript` only on the five packages ADR 0003 already denies (`esbuild` appears twice, including `convex`'s nested copy); deprecated: `lucia`, `@oslojs/crypto`, `@oslojs/binary`, `@oslojs/asn1`.
      - `@convex-dev/better-auth` 0.12.5 + `better-auth` 1.6.33, same tree: `ERESOLVE` without the override; with it, resolved, and the lockfile contains `react` 19.3.0 marked as a peer.
    - **Anonymous local backend** (`CONVEX_AGENT_MODE=anonymous npx convex dev`), `authTables` in the app schema, `Password` plus a second `Password({ id: "password-strong", crypto })` with `@noble/hashes` N=2^15 r=8 p=3. `JWT_PRIVATE_KEY` and `JWKS` were generated per run with `jose` and set with `npx convex env set`, with `SITE_URL` and `IS_TEST`.
    - **Client round trip with `convex/browser` only:**
      - `testing:seedUser` (`internalAction`, `createAccount`): user created.
      - `auth:signIn` `{ provider: "password", params: { email, password, flow: "signIn" } }`: tokens returned in 126 ms. JWT claims: `sub` `<userId>|<sessionId>`, `iss` `http://127.0.0.1:3211`, `aud` `convex`, TTL 3,600 s.
      - `ConvexClient.setAuth(fetchToken, onChange)` + `onUpdate(me.whoami)`: identity returned, `getAuthUserId` equal to the seeded id, `onChange` called with `true`.
      - `auth:signIn` `{ refreshToken }`: new JWT, same session. `auth:signOut`, then the old refresh token: `{ tokens: null }`.
      - A second sign-in: different `sub`, same user part.
    - **Errors and limits:** unknown address `InvalidAccountId` (14 ms); wrong password `InvalidSecret` ×10 (about 97 ms each); 11th attempt `TooManyFailedAttempts` (11 ms); then the correct password `TooManyFailedAttempts`; sign-up for the existing address with another password `Account <email> already exists`.
    - **Hash cost:** `password-strong` sign-up 388 ms and sign-in 382 ms end to end. Inside an internal mutation, N=2^16 r=8 p=2 and N=2^17 r=8 p=1 both failed three times out of three with `JavaScript execution ran out of memory (maximum memory usage: 64 MB)`.
    - **Guard:** with `IS_TEST` removed, `testing:seedUser` failed with `testing functions are disabled: IS_TEST is not set`.
    - **Types and tests:** `tsc -p convex` (TypeScript 6.0.3, `skipLibCheck: true`) passed; `convex-test` 0.0.60 on `vitest` 5.0.3 with `withIdentity({ subject: "<userId>|session1" })` and `getAuthUserId`: 1/1 passed.
    - **Not run for Option A:** an Angular build with the hand-written client, Playwright, and Google.

## Sources

- **Convex:** [Authentication overview](https://docs.convex.dev/auth), [Convex Auth (labs)](https://labs.convex.dev/auth), [Better Auth component](https://labs.convex.dev/better-auth), [React framework guide](https://labs.convex.dev/better-auth/framework-guides/react), [supported plugins](https://labs.convex.dev/better-auth/supported-plugins), [local install](https://labs.convex.dev/better-auth/features/local-install), [limits](https://docs.convex.dev/production/state/limits), [pricing](https://www.convex.dev/pricing), [regions](https://docs.convex.dev/production/regions), [custom domains](https://docs.convex.dev/production/custom-domains).
- **Better Auth:** [email and password](https://www.better-auth.com/docs/authentication/email-password), [OAuth proxy plugin](https://www.better-auth.com/docs/plugins/oauth-proxy).
  - Source of `better-auth` 1.6.33: `dist/context/create-context.mjs`, `dist/crypto/password.mjs`, `dist/api/routes/{sign-in,sign-up,password,update-user}.mjs`, `dist/api/rate-limiter/index.mjs`, `dist/api/dispatch.mjs`, `dist/plugins/haveibeenpwned/index.mjs`, `dist/oauth2/link-account.mjs`, `dist/auth/trusted-origins.mjs`, `dist/client/session-refresh.mjs`.
  - Source of `@better-auth/utils` 0.4.2: `dist/password.mjs`, `dist/password.node.mjs`.
  - Source of `@convex-dev/better-auth` 0.12.5: `dist/plugins/convex/index.js`, `dist/plugins/cross-domain/*`, `dist/client/create-client.js`, `dist/component/schema.js`.
- **Convex Auth:** source of `@convex-dev/auth` 0.0.96 (`dist/providers/Password.js`, `dist/server/implementation/{tokens,sessions,refreshTokens,rateLimit,redirects,signIn,users,index}.js`, `dist/server/implementation/mutations/{retrieveAccountWithCredentials,createAccountFromCredentials,userOAuth}.js`, `dist/server/provider_utils.js`, `dist/react/client.js`), `@convex-dev/auth` 2.0.0-alpha.2 (`package.json` exports), `@auth/core` 0.41.3 (`providers/google.js`), `lucia` 3.2.2 (`dist/crypto.js`), the [repository README](https://github.com/get-convex/convex-auth) on `main` and on [`reboot`](https://github.com/get-convex/convex-auth/tree/reboot), the [Convex Auth docs page](https://docs.convex.dev/auth/convex-auth), and [Convex limits](https://docs.convex.dev/production/state/limits) (1-second mutation limit).
- **Password guidance:** [NIST SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b.html), [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), [Have I Been Pwned API v3 (Pwned Passwords)](https://haveibeenpwned.com/API/v3).
- **GitHub issues:** [get-convex/better-auth#247](https://github.com/get-convex/better-auth/issues/247), [#312](https://github.com/get-convex/better-auth/issues/312), [#432](https://github.com/get-convex/better-auth/issues/432), [#446](https://github.com/get-convex/better-auth/issues/446).
- **Hosted providers:** [Clerk pricing](https://clerk.com/pricing), [Clerk testing](https://clerk.com/docs/guides/development/testing/overview), [Clerk Playwright](https://clerk.com/docs/guides/development/testing/playwright/overview), [WorkOS pricing](https://workos.com/pricing), [Auth0 pricing](https://auth0.com/pricing).
- **Google:** [OAuth 2.0 for web server apps, redirect URI validation](https://developers.google.com/identity/protocols/oauth2/web-server); [Public Suffix List](https://publicsuffix.org/list/public_suffix_list.dat) (`convex.site`).
- **Email:** [Resend pricing](https://resend.com/pricing), [Resend 403 on resend.dev](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain).
- **npm registry** (versions, licences, peers, dist-tags, publish dates), checked 2026-10-07: `@convex-dev/auth`, `@auth/core`, `@convex-dev/better-auth`, `better-auth`, `@noble/hashes`, `@clerk/clerk-js`, `@workos-inc/authkit-js`, `@auth0/auth0-spa-js`, `@convex-dev/resend`, `convex`, `convex-test`.

## Amendment: return-to parsed path (2026-10-09)

The #62 tester found that ADR 0008's `returnTo` rule, which checks the raw input, lets a dot-segment path through: `/..//evil.example/x` (also `/.//…`, `/%2e%2e//…`, `/./\…`, `/../\…`) parses to `//evil.example/x`, and a router that does not collapse the empty segment would treat it as another host. `safeReturnTo` in PR #102 checks the parsed path too. This is stricter than the ADR.

| Rule in "Return-to-registration URL"         | Was                                                                                                       | Now                                                                                                                                                                                                                          |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Checks on the raw input                      | Starts with `/`; does not start with `//` or `/\`; parsed against a placeholder origin, keeps that origin | Unchanged                                                                                                                                                                                                                    |
| Checks on the parsed result                  | None                                                                                                      | The parsed `pathname` must not start with `//` or `/\`. A path that does becomes `/`                                                                                                                                         |
| What `safeReturnTo` returns                  | The raw input                                                                                             | The parsed path, query, and fragment. The parser removes dot segments and turns `\` into `/`, so the result holds neither and resolves to this site's origin against any base                                                |
| Unused allowance in a test that skips itself | Not specified                                                                                             | A skipped test does not fail for unused `expectedFailedRequests`, `expectedConvexErrors`, or `expectedConsoleWarnings` entries. This narrows the unused-entry rule in ADR 0005 (see its console-warnings amendment, PR #109) |

**Why.** A same-site check has to run on the value the router receives, not on the string the user typed. #63 shares the validator and inherits the rule.

**Sources.** [PR #102 test report](https://github.com/jasonbryan/omni-league/pull/102#issuecomment-6092160741), [PR #102 review](https://github.com/jasonbryan/omni-league/pull/102#issuecomment-6092463987).

## Amendment: sign-in throttle (2026-10-10)

#63 builds the per-address throttle of "Rate limits and lockout". These details differ from that section's wording; the schedule, the 100-failure limit, and the identical answers for unknown addresses do not.

| Point                      | Was                                                                         | Now                                                                                                                                                                                                                                                                                  |
| -------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| When an attempt is counted | `hooks.after` records a 401 as a failure                                    | `hooks.before` counts the attempt at once, in the same transaction that checks the wait, and `hooks.after` deletes the row when the sign-in returned a session. Any other outcome leaves the count                                                                                   |
| Why                        | Not stated                                                                  | A password check takes about 0.4 s, so a burst of parallel guesses would all pass a check made before any of them is recorded. Convex runs the mutations one after another, so counting first lets at most 5 guesses reach the password: a test sends 9 at once and 5 get 401        |
| The wait's anchor          | The end of the failed attempt                                               | The start of the attempt, under a second earlier                                                                                                                                                                                                                                     |
| Answers                    | `429 TOO_MANY_ATTEMPTS` while throttled; the hard limit's answer not stated | While waiting: `429 TOO_MANY_ATTEMPTS` with `retryAfterSeconds` in the body and a `Retry-After` header. At the hard limit: `429 SIGN_IN_LOCKED`. A refused attempt changes nothing, so asking again cannot extend the wait                                                           |
| The key                    | The normalised email                                                        | The email lowercased, exactly as Better Auth looks the user up, so every spelling of one address shares a row. An address past 254 characters is replaced by its SHA-256 digest, so a row stays small. A body with no string `email` is not counted: Better Auth answers it with 400 |

**Reset.** `testing:reset` clears `signInFailures` with the other tables of `convex/schema.ts`. `testing:seedSignInFailures` (internal, `IS_TEST` only) sets one row, so an e2e test reaches the hard limit without 100 attempts.

**Not yet done.** The per-IP limiter ships off (`rateLimit.enabled: false`), as #62 shipped it, until the `cf-connecting-ip` probe of #163 shows that the header is the caller's address. Rows for addresses with fewer than 5 failures are never deleted except by a successful sign-in; a cleanup job is a later issue.

## Amendment: client-IP probe (2026-11-01)

#163 ran the `cf-connecting-ip` check of "Rate limits and lockout" on PR #478's preview (`*.convex.site`, Convex cloud). Browser auth requests go straight to `*.convex.site` (ADR 0010), so Netlify is not on the path.

- **Method.** A temporary wrapper around the auth handler, on previews only, answered `/sign-in/email` and `/sign-up/email` with an `x-ip-probe` header: the raw `cf-connecting-ip` value and the address `getIp` (`better-auth/api`) resolves from it. The answer replaced a log line, because reading a preview's Convex logs needs a dashboard login or deploy key that no agent holds. The probe is removed in the same PR.
- **The header is the caller's address.** Without a forged header, sign-in (401) and sign-up (400, no account made) both carried `cf-connecting-ip` equal to the address Cloudflare's own trace endpoint saw for the same client, and Better Auth resolved the same address.
- **A client cannot set it.** Every request that sent its own `cf-connecting-ip` (IPv4 or IPv6 value, any letter case, HTTP/1.1 and HTTP/2) got Cloudflare's `403` `error code: 1000` and never reached the HTTP action.
- **Not shown.** Two different real client addresses (the test machine's IPv4 and IPv6 paths reached Cloudflare as one address). `convex-test` covers separate buckets per address.
- **Still off.** The probe removes the reason in "Not yet done" above. The limiter stays `enabled: false` until sign-in and sign-up handle its answer: Better Auth's `429` carries no `code` (`{"message":"Too many requests. Please try again later."}` and `X-Retry-After`), which both pages show today as an unexpected error.

## Amendment: per-IP limit on (2026-11-01)

#481 turns the per-IP limit on. This supersedes the "Still off" item of "Amendment: client-IP probe (2026-11-01)": both pages now handle the limiter's code-less `429`. Where "Rate limits and lockout" or "Server configuration" disagree, this amendment applies.

| Point          | Was                                                                             | Now                                                                                                                                                                                                                                                                                                                                                         |
| -------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| On or off      | `rateLimit: { enabled: false, storage: "database" }`                            | `enabled: !IS_TEST`. Under `IS_TEST` (local e2e) it stays off, as before                                                                                                                                                                                                                                                                                    |
| Paths          | 3 per 10 s on `/sign-in/*` and `/sign-up/*`, and 100 per 10 s on all auth paths | `customRules`, in this order: `/sign-in/*` and `/sign-up/*` at 3 per 10 s, then `'/**': false`. The first matching key wins, so every other auth path (`/get-session`, `/convex/token`, `/sign-out`, and the rest) is not limited                                                                                                                           |
| Store          | Better Auth's database store, in the component's `rateLimit` table              | `rateLimit.customStorage`, whose `consume` runs one internal mutation, `ipRateLimits.consume`, on the project table `ipRateLimits` (`key`, `count`, `lastRequest`, `expiresAt`)                                                                                                                                                                             |
| A failed count | Not stated                                                                      | Fails closed: the request gets `429` with `X-Retry-After` equal to the window, and the error is logged                                                                                                                                                                                                                                                      |
| Cleanup        | The database store deletes rows older than 60 s on each new window              | An hourly cron, `ipRateLimits.prune`, deletes rows whose `expiresAt` has passed, 500 at a time, and runs again until none is left. Each row expires by its own rule's window                                                                                                                                                                                |
| Page answer    | Shown as an unexpected error                                                    | Sign-in maps a `429` whose `code` is neither `TOO_MANY_ATTEMPTS` nor `SIGN_IN_LOCKED`, and sign-up maps any `429`, to the alert "Too many attempts. Try again in 10 seconds." with "Several sign-ins came from this network in a short time." or "Several sign-ups came from this network in a short time. No account was created." (copy for owner review) |

**Why the project store.** `@convex-dev/better-auth` 0.12.6 has no atomic `incrementOne`, so the database store's `consume` falls back to a read, then an update guarded only by the count. Parallel requests that all read the same count are all allowed. One Convex mutation per request is serializable: a test sends 9 sign-ins at once and at most 3 get their normal answer. The project store also keeps the component's open issues off the path: write contention on a hot bucket ([get-convex/better-auth#432](https://github.com/get-convex/better-auth/issues/432)) and the unindexed prune ([#446](https://github.com/get-convex/better-auth/issues/446)), both open on 0.12.6. Better Auth calls only `consume` when a store has one, so the store's `get` and `set` refuse.

**Why every other path is exempt.** A `429` or `500` on `/get-session` or `/convex/token` makes a signed-in user look signed out, and one address can be shared by many people (venue Wi-Fi, a carrier's shared address). Any later endpoint that checks a password or sends email adds its own rule before `'/**'`, because `'/**': false` also removes Better Auth's default limits on endpoints such as `/change-password` and `/send-verification-email`.

**The window.** A request is allowed again only when more than the window has passed since the last allowed one (`now - lastRequest > window`); at exactly 10 s it is still refused. A refused request writes nothing, so asking again cannot stretch the wait, and 10 s is the longest wait the alert can promise. The page does not read `X-Retry-After`, which Better Auth does not list in the CORS exposed headers.

**The key.** `<address>|<path>`, from `cf-connecting-ip` only. A request with no usable address (missing, malformed, or several comma-separated values) shares one bucket per path: `no-trusted-ip|<path>` on a deployment, and `127.0.0.1|<path>` under `NODE_ENV` `test` or `development`. IPv6 addresses share a bucket per /64 (Better Auth's default). A key is at most 300 characters; a longer one fails closed.

**Sources.** `better-auth` 1.6.33 `dist/api/rate-limiter/index.mjs` (`onRequestRateLimit`, `resolveRateLimitConfig`, `createDatabaseStorageWrapper`), `@better-auth/core` `dist/utils/ip.mjs` (`getIp`), [#481 plan reviews](https://github.com/jasonbryan/omni-league/issues/481).

## Amendment: throttle cleanup and return-to default (2026-11-01)

#164 takes up the follow-ups of the #63 review ([PR #162](https://github.com/jasonbryan/omni-league/pull/162#issuecomment-6104135149)). It supersedes the last sentence of the 2026-10-10 amendment's "Not yet done" ("Rows for addresses with fewer than 5 failures are never deleted …").

| Point                                         | Was                                                           | Now                                                                                                                                                                                                                                                                                                                                                |
| --------------------------------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rows below the threshold (1 to 4 failures)    | Kept until a successful sign-in                               | Deleted a day (`IDLE_ROW_LIFETIME_MS`) after the last attempt. The insert schedules `signInThrottle.expire` for that row; a later attempt moves the expiry, and the job reschedules itself to it. Each row has at most one pending job, so nothing scans the table, and no cron or index is needed                                                 |
| Rows at 5 failures or more                    | Kept until a successful sign-in                               | Unchanged: they never expire. A row that reaches 5 failures within a day of its previous attempt keeps counting toward the hard limit until a sign-in; failures in a row that expired first are forgotten. See "The trade-off" below                                                                                                               |
| Why a day, not the 1-hour longest wait        | Not stated                                                    | Below the threshold the count is the only state. With a 1-hour expiry, 4 guesses an hour would never be throttled (about 96 a day, against the 24 a day of "Bound and trade-off"). With a day, an address that stays below the threshold gets at most 4 guesses a day                                                                              |
| A success during another caller's guesses     | `clear` deletes the row, so a guess counted before it is lost | Unchanged, accepted. A success ends the run of consecutive failures, as NIST counts them. A guess whose count the success removes is one that started before it; the effect is at most about 5 extra guesses per legitimate sign-in, and only when a burst overlaps one. Subtracting `begin`'s count needs per-request state between the two hooks |
| An unsafe or missing `returnTo` after an auth | Becomes `/` ("Return-to-registration URL")                    | Becomes `/app` (`returnToOrApp`) after a sign-in or sign-up, and for a signed-in visitor of `/sign-in` or `/sign-up` (`redirectSignedIn`). A safe `returnTo` of `/` also becomes `/app`, since the public home has nothing for a signed-in user. The top bar's Sign in link (`safeReturnTo`) still falls back to `/`                               |

**The trade-off.** This departs from "Rate limits and lockout": the hard limit at "100 consecutive failures" and the bound "reached in about 4 days" now hold only for an address that reaches 5 failures within a day of its previous attempt. An address kept below 5 failures a day is never throttled and never locked: about 4 guesses a day, about 1,460 a year, and it never reaches the 100-failure lock. Each guess is against a password of at least 15 characters that is checked against breached passwords. The alternatives were a 30-day expiry (about 49 guesses a year) and no expiry (the 100 ceiling exact, with a table that only grows). The owner accepted the 1-day expiry ([decision on #164](https://github.com/jasonbryan/omni-league/issues/164#issuecomment-6580485935)).

**Existing rows.** Rows written before this change have no pending expiry. Staging gets a new deployment on every merge, previews expire, and production has no users before the first release, so no backfill is needed.

## Amendment: better-auth 1.7 and component 0.13 (2026-11-10)

#452 moves `better-auth` from 1.6 to **1.7.18** (`~1.7.18`) and `@convex-dev/better-auth` from 0.12 to **0.13.0** (`^0.13.0`, peer `better-auth >=1.7.16 <1.8.0`). As "Packages" records, the move needs no gate. It adds no package and no install script; the lockfile loses `remeda`, `@opentelemetry/semantic-conventions`, and a nested `@better-auth/utils`. It closes GHSA-965c-763c-88jm, GHSA-r4xp-prcw-77qf, GHSA-q84f-53jg-9ppm, and GHSA-44jh-23m7-hpcf, none of which applied to the plugins in use.

| Point                       | Was (1.6 and 0.12)                                                                       | Now (1.7.18 and 0.13.0)                                                                                                                                                                                                                                                                                                                       |
| --------------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `overrides`                 | `"better-auth": { "vitest": "$vitest" }`                                                 | Removed. 1.7.18's optional `vitest` peer is `^2 \|\| ^3 \|\| ^4 \|\| ^5`, and `npm ls vitest` shows one copy                                                                                                                                                                                                                                  |
| Per-IP store                | `customStorage` with `consume`, plus `get` and `set` that refuse                         | `consume` only. 1.7's `BetterAuthRateLimitStorage` has no `get` or `set`, and Better Auth no longer falls back to them                                                                                                                                                                                                                        |
| Component tables            | `oauthApplication`, `oauthAccessToken`, and `oauthConsent` declared (for `oidcProvider`) | No longer declared; `testing:reset` stops clearing them. Convex keeps undeclared tables and any documents in them. Added: indexes `account.accountId_providerId_userId` and `rateLimit.lastRequest`, and optional `jwks.alg`, `jwks.crv`, `twoFactor.failedVerificationCount`, and `twoFactor.lockedUntil`                                    |
| Sign-in over 128 characters | `401 INVALID_EMAIL_OR_PASSWORD` after the user lookup                                    | Better Auth answers `400 PASSWORD_TOO_LONG` before the lookup, for a known and an unknown address alike. The per-address throttle still counts the attempt (its hook runs first), and `AuthService` maps the code to `incorrect` on sign-in, so the page shows "Email or password is incorrect." as before. Sign-up keeps `password-too-long` |
| Convex JWT                  | Signed on sign-in and sign-up as well, which created the first `jwks` row                | Signed only on `/convex/token`, or on `/get-session` with a live session. The `convex_jwt` cookie is expired on sign-in, sign-up, and sign-out. The client still asks `/convex/token`, so the app is unchanged                                                                                                                                |
| Dependabot hold             | `better-auth >=1.7.0` ignored                                                            | `>=1.8.0` ignored, because 0.13.0 needs `<1.8.0`. 1.7.x patches and security updates still arrive                                                                                                                                                                                                                                             |

**Why the project store stays.** 0.13.0 adds an atomic `incrementOne`, so the component's database store no longer has the race the per-IP limit amendment describes. The project store is kept because its window rule is its own: `ipRateLimits.consume` starts a new window only when `now - lastRequest > window`, so a request at exactly 10 s is still refused, while Better Auth 1.7 moved its own store to `>=`. Moving the limit to the component's store is out of scope.

**Upgrade in place.** A local backend with `main` pushed, an account signed up, its session token kept, and a `jwks` row, then the branch pushed without a reset: the old token still returns its session on `/get-session`, `/convex/token` signs with the same key, `users.me` accepts the JWT, and the same password signs in (PR evidence).

**Sources.** `better-auth` 1.7.18 `dist/api/routes/sign-in.mjs`, `dist/utils/password.mjs`, `dist/api/rate-limiter/index.mjs`, and `@better-auth/core` `dist/types/init-options.d.mts`; the component's [CHANGELOG](https://github.com/get-convex/better-auth/blob/main/CHANGELOG.md) (0.12.7, 0.13.0) and its published `src/` of 0.12.6 and 0.13.0; [#452 plan reviews](https://github.com/jasonbryan/omni-league/issues/452).

## Amendment: email verification by link (2026-12-06)

#218 turns on email verification for password accounts. It applies while sending is on (`AUTH_EMAIL_DISABLED` unset: production and local e2e, [ADR 0011](0011-transactional-email.md)). With sending off (developer dev, previews, staging), sign-up signs in at once as before.

- **Links, not codes.** The `emailOTP` plugin is not used. It would also add `/sign-in/email-otp` passwordless sign-in and its own password reset, which the owner dropped on #7.
- **The password comes first.** The page the link opens sends the token only after the account's password gets `403 EMAIL_NOT_VERIFIED` in that browser. Then it signs in again with the same password. `autoSignInAfterVerification` is off, so the server never makes a session from an emailed token. A link alone therefore verifies no squatted account (which Google linking would then take over), signs no one in to another person's account (login CSRF), and a mail scanner that runs scripts verifies nothing. A browser marker that skips the password was rejected: a duplicate sign-up answers like a new one, so the real owner of a squatted address would get the marker too, and opening the link would verify the squatter's account.
- **Link format.** `<SITE_URL>/verify-email?returnTo=<returnTo>#<token>`, built from the callback's `token`, not Better Auth's `url`, so the token is only in the fragment. `returnTo` comes from the `callbackURL` in Better Auth's `url`, must be on `SITE_URL`'s origin, and passes this ADR's return-to rule on the parsed path (`convex/lib/returnTo.ts`, shared with the app). Anything else, and `/`, is left out. A route guard moves the token into `sessionStorage` and replaces the URL, and the route sends `Referrer-Policy: no-referrer`. The token is valid for 1 hour.
- **`requireEmailVerification` follows `AUTH_EMAIL_DISABLED`,** read per request. With sending off it is false, a duplicate address still gets `422`, and `/send-verification-email` answers `400 VERIFICATION_EMAIL_NOT_ENABLED`.
- **Per-IP rules, sending on, first match wins:** `/sign-in/*` 3 per 10 s; `/sign-up/email` 10 per hour; `/sign-up/*` 3 per 10 s; `/send-verification-email` 5 per hour; everything else off. With sending off they stay as in "Amendment: per-IP limit on". The per-recipient limits of ADR 0011 apply as well.
- **Throttle.** A correct password on an unverified account (`403 EMAIL_NOT_VERIFIED`) clears the address's `signInFailures` row, as a successful sign-in does.
- **Sign-up enumeration is limited, not closed.** A duplicate sign-up answers with the same status and body keys as a new one and queues nothing. A caller who signs up and then signs in with the same password still tells them apart (`403` for an account it created, `401` for one that existed), and response times differ. Probing is bounded by the 10-per-hour sign-up rule, and probing an unused address creates an account and emails its owner. No response-time floor is added.
- **Seeding.** Demo accounts and e2e seed users are created verified, and seeding sends no email.
- **Still deferred.** Password reset (#214) and deleting accounts still unverified after 7 days (#1057).

## Amendment: password reset by link (2026-12-07)

#214 adds password reset. It applies while sending is on (`AUTH_EMAIL_DISABLED` unset: production and local e2e, [ADR 0011](0011-transactional-email.md)). With sending off (developer dev, previews, staging), `sendResetPassword` is not configured, `/request-password-reset` answers `400 RESET_PASSWORD_DISABLED`, and the app hides every reset link.

- **Request.** "Forgot password?" on sign-in, and a link in the throttled and locked alerts, open `/forgot-password`, which carries the typed address in navigation state, not the URL. Every address gets Better Auth's same `200` answer, and the page says "If an account exists for <email>, we sent a link". A request refused by ADR 0011's per-recipient limits or a suppression gets the same answer and sends nothing. Response times can still differ, because `enqueue` runs before the answer for a known address; this is accepted under ADR 0011, as for sign-up in "Amendment: email verification by link".
- **Link format.** `<SITE_URL>/reset-password?returnTo=<returnTo>#<token>`, built from the callback's `token`, not Better Auth's `url`, so the token is only in the fragment. `returnTo` comes from the request's `redirectTo`, resolved on `SITE_URL`, and passes this ADR's return-to rule as the verification link's does (`convex/lib/returnTo.ts`). A route guard moves the token into `sessionStorage` and replaces the URL, the route sends `Referrer-Policy: no-referrer`, and the page sends the token only in the body of `POST /reset-password`. The token is valid for 1 hour (`resetPasswordTokenExpiresIn`) and is deleted on use. A completed reset also deletes the user's other outstanding reset links (`convex/passwordReset.ts`), because Better Auth 1.7 consumes only the link used: an earlier link, perhaps requested by someone who held the mailbox, would otherwise still set a password and revoke the new sessions. The links are read by the component's `identifier` index (the range `reset-password:` up to `reset-password;`, at most 1000 rows) and matched on the user id in code, because `verification` has no index on `value`. The 1000 rows are a limit, not a guarantee. Every request the per-IP rule allows for an existing account adds a row, even when ADR 0011's per-recipient limits refuse the email, and the per-IP rule caps each address, not the total. While more than 1000 unexpired reset rows exist, which takes requests from more than 200 addresses within an hour, a completed reset logs `reset_links_read_limit_reached`, and any of the user's other links that sorts after the first 1000 identifiers stays usable until it expires.
- **New password.** Sign-up's rules: 15 to 128 characters and the breached-password check, which already covers `/reset-password`.
- **After a reset.** `revokeSessionsOnPasswordReset: true` deletes every session of the user. `onPasswordReset` deletes the address's `signInFailures` row, hard limit included, and sets `emailVerified: true` on an unverified account (`convex/passwordReset.ts`). A Google-only account gains a credential account and stays verified.
- **Reset verifies the address.** The token is bound to the user id and sent only to the account's address, so completing a reset proves control of the mailbox as a verification link does: same channel, same 1-hour lifetime. Without it, an unverified account whose owner resets would still get `403 EMAIL_NOT_VERIFIED`. This is a second way for a password account to become verified, and so for Google to link to it ("Identity key and account linking"); it also returns a squatted address to its owner, whose new password replaces the squatter's and whose sessions are revoked. The rule assumes the address cannot change between request and reset: a later slice that lets a user change the address must invalidate pending reset tokens when it does.
- **Per-IP rule, sending on:** `/request-password-reset` 5 per hour, listed before `'/**': false` and counted in `ipRateLimits`. Its `429` has no code, and the page answers it with "Too many reset requests from this network. Try again in an hour." `/reset-password` has no per-IP rule; its token is 24 random characters.

## Amendment: Google sign-in (2026-12-07)

#216 adds "Continue with Google" to sign-in and sign-up, on `better-auth` 1.7.29. Google runs only where `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are both set (a developer's dev deployment and production); the public query `auth.googleSignInEnabled` tells the pages, which show no button elsewhere.

- **Provider.** `socialProviders.google` with `disableImplicitSignUp: true` and `disableIdTokenSignIn: true`. The ID-token branch of `/sign-in/social` skips the OAuth state that carries the 18+ confirmation, and the app never uses it; 1.7 answers it with `404 ID_TOKEN_NOT_SUPPORTED` before reading the token (1.6 answered `401 INVALID_TOKEN`).
- **Sign-in creates no account.** From `/sign-in` the request has no `requestSignUp`, so a new address returns to the error URL with `error=signup_disabled`, and the page sends the user to sign-up.
- **18+.** Sign-up sends `requestSignUp: true` with `additionalData.adultConfirmed: true`. The before hook refuses `/sign-in/social` with `requestSignUp` and no such confirmation (`ADULT_CONFIRMATION_REQUIRED`), and records it with `addOAuthServerContext`, which a client cannot write. `databaseHooks.user.create.before` refuses every user created outside `/sign-up/email` whose OAuth state lacks that record.
- **An address Google has not verified** creates no account (`GOOGLE_EMAIL_NOT_VERIFIED`): it would hold the address with no password, and the 7-day removal spares accounts with Google.
- **Name.** Google's name is stored trimmed and cut to 100 characters; a blank one becomes the part of the address before `@`, so no account has a blank name.
- **Return.** `callbackURL` is the validated `returnTo` as a relative path, with this tab's nonce added to its query ("One-time token" below), and `errorCallbackURL` is `/sign-in` with the same `returnTo` and no nonce. The sign-in page reads `error`: `signup_disabled` ("No account uses this Google address. Create one first."), `account_not_linked` ("This email already has a password account. Sign in with your password."), `GOOGLE_EMAIL_NOT_VERIFIED` ("Google has not verified this email address. Use another Google account, or create an account with a password.", with a link to sign-up), and anything else ("Google sign-in didn't work. Try again."). While Google is on, the wrong-password alert adds "If you signed up with Google, use Continue with Google." on every such answer.
- **One-time token.** `AuthService` exchanges the return's `ott` once at `/cross-domain/one-time-token/verify`, and only when the return belongs to a Google sign-in this tab started.
  - **Why.** The `crossDomain` plugin sets `skipStateCookieCheck: true`, so nothing else ties a return to the browser that started it. Another person's token would sign the user in as that person and replace any session they had (login CSRF). It can arrive in a link, as that person's unopened Google callback URL, or from a page on another site that opened this tab and still holds its window handle, so it can navigate the tab during the Google step.
  - **Nonce.** `continueWithGoogle` writes a new `crypto.randomUUID()` nonce and the time to `sessionStorage` (`omni.google-sign-in-started`) just before the request, and adds the nonce to `callbackURL` as the `googleSignIn` query parameter. It uses `searchParams.set`, ahead of any fragment, so a `returnTo` that already names the parameter cannot supply its value. It removes the record when the request is refused, throws, or rejects, and answers `unexpected` for the last two. A press that throws before the request, as on an origin outside a secure context, where `crypto.randomUUID` is undefined, sends nothing, leaves no record, and answers `unexpected`, so the form is usable again. A record of the start alone is not enough: it shows that the tab started a sign-in, not which return is its own.
  - **Where the nonce goes.** To Better Auth in the request body, into the stored OAuth state, and back in the redirect to the app. The URL sent to Google carries the state's id, not `callbackURL`. `crossDomain` adds `ott` with `searchParams.set`, so the nonce comes back beside it, and an `ott` that `callbackURL` already named is replaced.
  - **Start-up.** `AuthService` reads and removes the record when it is created, before the router's first navigation. If the URL has `ott` or `googleSignIn`, it takes both out with one `history.replaceState`, also when only one of them is there, so no `returnTo`, Back, or reload carries them. It exchanges the token only when the URL's nonce equals the recorded one and the record is at most 10 minutes old, the OAuth state's lifetime.
  - **Not exchanged.** A token with no record, with no nonce, with another nonce, or with a record older than 10 minutes is removed and never sent, and a stored session stays. `sessionStorage` is per tab, so a return that lands in another tab is not exchanged, and the user signs in again. The same holds where `sessionStorage` is blocked.
  - The record is browser-only; a server render has no auth client and reads nothing. A refused token leaves the user signed out. Invite tokens stay in `sessionStorage` across the round trip.
- **After a password reset,** a Google account keeps its Google account and signs in with either.
- **Not verified with real Google:** the owner's manual check on the owner's dev deployment ([owner decision on #216](https://github.com/jasonbryan/omni-league/issues/216#issuecomment-7491802274)); every rule above is tested with a test double for Google's token endpoint.

## Amendment: reset links refused after a reset (2026-12-07)

#1076 replaces the scan that ended a user's other reset links after a reset. That scan read at most 1000 reset rows, so past 1000 an earlier link kept working until it expired. It supersedes the sentences of "Amendment: password reset by link", "Link format", from "A completed reset also deletes the user's other outstanding reset links" to the end of the bullet. The reason stays: Better Auth 1.7 consumes only the link used.

- **Recorded time.** A completed reset sets `passwordChangedAt` (ms) on the user's `users` row (`passwordReset.completed`).
- **Refusal.** The request guard refuses `POST /reset-password` with Better Auth's own `400 INVALID_TOKEN` when the link's `verification` row has `createdAt <= passwordChangedAt`, so the page shows the same view as for a used or expired link. The guard takes the token as the endpoint does, `body.token || query.token`. Earlier links stay in place until they expire within the hour, and Better Auth deletes expired rows as it reads.
- **No row limit.** The check reads one `verification` row (`findVerificationValue`) and one `users` row (`by_authUserId`, through `passwordReset.changedAt`), whatever the number of reset rows, and `completed` reads no `verification` row.
- **Changing a password.** The later change-password slice ("Passwords", "Changing a password") sets the same field, so a link sent before a password change is refused too.
- **Still open.** The check and the password write are separate transactions, as the deletion was: a link used at the same moment another link's reset completes can still go through. A link created in the same millisecond as the reset is refused, and the user requests another.

## Amendment: self-serve account deletion off (2026-12-28)

#1177 removes `user.deleteUser.enabled: true` from `createAuth`. A signed-in person could call `POST /api/auth/delete-user`, though no screen offers it, and sign up again with the same address. The new `users` row has no link to what the person created, so the platform bill limits started again ([ADR 0012, "Amendment: limits on new organizations and accounts"](0012-stripe-connect.md#amendment-limits-on-new-organizations-and-accounts-2026-12-28)).

| Section                                      | Was                                                                  | Now                                                                                                                                           |
| -------------------------------------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| "Server configuration"                       | `user.deleteUser.enabled: true`                                      | Not set. `/delete-user` answers 404 to a signed-in caller and 401 to a signed-out one, and `/delete-user/callback` answers 404                |
| "Tokens, sessions, rate limits, redirects"   | `freshAge` means account deletion needs a session younger than a day | No session can delete the account, whatever its age                                                                                           |
| "Data, ages, and deletion", the deletion row | `deleteUser` from the client, or `auth.api.deleteUser` on the server | Neither. Only the server's `internalAdapter.deleteUser` deletes an account, in the job that removes password accounts unverified after 7 days |

- **What a deletion does is unchanged.** The `user.onDelete` trigger still removes the app's rows (`deleteUserRecord`).
- **Not chosen.** Refusing a deletion while a bill is past due, or within 30 days of a creation, still lets a person delete after day 30 and before the bill is past due. Remembering the creations under a hash of the address keeps personal data about a person who asked to be deleted.
- **Open.** Until the owner answers [how a person gets their account deleted](https://github.com/jasonbryan/omni-league/issues/252#issuecomment-8150699081), there is no supported way. Whichever way is chosen must keep the platform bill limits.
