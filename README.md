# Omni League

League management for recreational sports. Angular (hybrid rendering) on the frontend, Convex on the backend. Product requirements: [docs/product/requirements.md](docs/product/requirements.md). Contributor and agent rules: [AGENTS.md](AGENTS.md).

## Local development

### Prerequisites

- Node.js 26.11 or later, with the npm 11 it bundles (ADR 0003). `nvm install` in the repo root reads `.nvmrc`. Other Node or npm versions fail the install with `EBADDEVENGINES`.
- No Convex account is needed: development uses an anonymous local Convex backend.

### Install

```sh
npm ci
```

`.npmrc` enforces the install policy: dependency install scripts fail unless listed in `allowScripts`, and versions published less than 3 days ago are not resolved (ADR 0003).

### Run the Convex backend

Before the first run, copy the committed example so the CLI keeps the variable name `CONVEX_URL`. Without it, the CLI sees `vite` in `package.json` and writes `VITE_CONVEX_URL`, which the app does not read.

```sh
cp .env.example .env.local
CONVEX_AGENT_MODE=anonymous npx convex dev
```

The first run downloads the local backend binary, starts it on `http://127.0.0.1:3210`, and writes the deployment name and `CONVEX_URL` to `.env.local` (gitignored). Its state lives in `.convex/` (gitignored). It keeps watching `convex/` and pushes changes. Add `--once` to push once and exit. Anonymous mode is in beta in the Convex CLI.

Sign-up (Better Auth, [ADR 0008](docs/decisions/0008-auth-provider.md)) also needs two variables on that backend: the app's origin, and a secret of your own that you never commit or share.

```sh
npx convex env set SITE_URL http://localhost:4200
npx convex env set BETTER_AUTH_SECRET "$(openssl rand -base64 32)"
```

Changing `BETTER_AUTH_SECRET` later signs everyone out and needs the component's `jwks` rows deleted (ADR 0008, "Secrets runbook").

Turn auth email off on your dev deployment, as previews have it ([ADR 0011](docs/decisions/0011-transactional-email.md)). Dev deployments send no email, so without it verification and password reset would wait for email that never comes:

```sh
npx convex env set AUTH_EMAIL_DISABLED true
```

Google sign-in is optional on a dev deployment and off unless both variables below are set. They come from a non-production Google OAuth client (consent screen in Testing mode) whose authorized redirect URI is `https://<dev-name>.convex.site/api/auth/callback/google`. The secret is yours alone: never commit or share it. Previews and staging never have Google ([ADR 0008, Deployments](docs/decisions/0008-auth-provider.md#deployments-callbacks-and-secrets)).

```sh
npx convex env set GOOGLE_CLIENT_ID <client-id>
npx convex env set GOOGLE_CLIENT_SECRET <client-secret>
```

Anything that prices a season also needs the three application fee settings on that backend, which reads no test values (ADR 0012, "Amendment: fee settings"). These are the values previews use:

```sh
npx convex env set APPLICATION_FEE_PERCENT_BPS 500
npx convex env set APPLICATION_FEE_FLOOR_CENTS 200
npx convex env set APPLICATION_FEE_SHOWN_TO_PAYER false
```

### Run the app

```sh
npm start              # ng serve on http://localhost:4200
```

`npm start` and `npm run build` run through `scripts/ng-convex.mjs`. It takes the Convex URL from `CONVEX_URL` in the environment or else from `.env.local`, checks it, and compiles it in. It prints `Convex URL: <url> (from <source>), site: <site-url>`, or `Convex URL: none`, in which case the app runs with no Convex client (see [the adapter README](src/app/core/data/convex/README.md)). Extra arguments go to `ng`: `npm run build -- --configuration development`.

### Build and run the SSR server

```sh
npm run build          # browser bundle, server bundle, and prerendered routes in dist/omni-league/
npm run serve:ssr      # local SSR runner (scripts/serve-ssr.mjs) on http://localhost:4000 (set PORT to change)
```

The local SSR runner serves the build the way Netlify does (ADR 0010): static files from `dist/omni-league/browser/` with Netlify's cache headers, and every other request through `netlifyAppEngineHandler`, the same handler the Netlify edge function runs. It listens on loopback only (`127.0.0.1` and `::1`), so `http://localhost:<port>` works whichever address `localhost` resolves to first. Server-rendered responses (any request not answered by a file in `browser/`) need a `Host` of `localhost` or `127.0.0.1` (`security.allowedHosts` in `angular.json`); any other host gets HTTP 400. Static files from `browser/` are served whatever the `Host`, as on Netlify, where the CDN serves them without the server entry. A request with an empty or missing `Host` gets HTTP 400.

### Checks

All checks run without a cloud Convex deployment, `.env.local`, or Convex credentials; `npm run e2e` starts its own anonymous local backend.

```sh
npm run lint           # ESLint
npm run format:check   # Prettier (npm run format to fix)
npm run typecheck      # tsc over the app, specs, tooling files, and convex/
npm test               # Angular unit tests (Vitest through ng test)
npm run test:serial    # the same specs in one worker, like the 2-vCPU CI runner
npm run test:browser   # component layout, focus, and axe tests in Chromium (*.browser.spec.ts)
npm run test:convex    # Convex function tests (convex-test on Vitest)
npm run test:scripts   # tests of the Node scripts in scripts/ (node:test)
npm run build
npm run e2e            # e2e and accessibility tests (see "E2E tests")
```

### Mockup kit

`npm run design:css` builds the mockup kit (`ng build --configuration production,mockup-kit`, entry `design/mockup-kit/mockup-kit.css`) and writes it into every `design/mockups/**/*.html` as one `<style id="mockup-kit">` block, so each mockup stays a single offline file with the app's tokens, helm classes, and Inter (ADR 0007). Run it after changing a mockup's classes, `src/styles/tokens.css`, or `src/styles/base.css`. `-- --skip-build` reuses `dist/mockup-kit/`. The kit is not part of `npm run build`.

### App icons

The icons that make Omni League installable (`public/icons/*.png`, `public/favicon.ico`) are exported from the SVG masters in `design/icons/`, which are copied from the approved mockup `design/mockups/80-app-icon.html` (#80). `npm run icons` rewrites the SVGs from the mockup and re-exports every file with the Chromium that the e2e tests install (`npx playwright install --only-shell chromium`); it adds no package. Run it after changing the mockup's SVG masters and commit the changed files. `npm run test:scripts` fails when a committed file no longer matches its SVG: each PNG records the SHA-256 of its source in a `tEXt` chunk, and where Chromium is installed the test also re-renders and compares pixels.

### E2E tests

Playwright with `@axe-core/playwright` ([ADR 0005](docs/decisions/0005-e2e-and-accessibility-testing.md)). Install the browser once (and again after a Playwright upgrade):

```sh
npx playwright install --only-shell chromium   # add: npx playwright install webkit, for E2E_WEBKIT=1
```

**Local run.** `npm run e2e` (`scripts/e2e.mjs`) runs three steps:

1. `node scripts/e2e-convex.mjs push`: it first deletes `convex_local_backend.sqlite3*` and `convex_local_storage/` in `.convex-e2e/.convex/local/default/` and keeps `config.json`, so every run starts from empty data. `convex dev --once` then pushes `convex/` to the anonymous local Convex backend and regenerates `convex/_generated/`.
2. `npm run build -- --configuration development` with `CONVEX_URL=http://127.0.0.1:3210`, so the bundles name the local backend and the hydration mismatch checks run.
3. `playwright test`. It starts the backend (`node scripts/e2e-convex.mjs serve`, ready at the first `Convex functions ready!` that `convex dev` prints, once its first push has finished) and `npm run serve:ssr` with `PORT=4000`. `globalSetup` then puts two new random secrets, `E2E_STRIPE_WEBHOOK_SECRET` and `E2E_STRIPE_CONNECT_WEBHOOK_SECRET`, in the environment of `setup` and the test workers, which sign Stripe events with them. It sets `IS_TEST=true`, `SITE_URL=http://localhost:4000`, a new random `BETTER_AUTH_SECRET`, and `STRIPE_WEBHOOK_SECRET` and `STRIPE_CONNECT_WEBHOOK_SECRET` from those two (none stored or printed) on the backend and runs `testing:reset` once. Every test in `e2e/` runs in the `chromium-mobile` (360 x 800) and `chromium-desktop` (1280 x 720) projects, except raw-HTTP tests and `e2e/convex-backend.spec.ts`, which open no page and run in `chromium-desktop` only.

Ports 3210, 3211 (the backend's HTTP actions), and 4000 must be free: a running server or backend is never reused, so stop your own `npx convex dev` first. Arguments go to `playwright test`, for example `npm run e2e -- e2e/smoke.spec.ts`. A run that fails with no failed tests (a failed global setup, or a crash) keeps the earlier `--last-failed` list, which differs from Playwright's documented behaviour, where the empty list replaces it. The HTML report is in `playwright-report/` (`npx playwright show-report`); failure screenshots and traces are in `test-results/`.

**A stalled backend.** Every Convex call in e2e has a timeout (`e2e/support/convex-timeouts.json`): 20 s for `convexRun` and `node scripts/e2e-convex.mjs run`, which are HTTP requests, and 60 s for each attempt of `setup` (`env set`, `testing:reset`) and for `seed-demo`, which run the CLI. In a full-suite run on GitHub runners ([42446363530](https://github.com/jasonbryan/omni-league/actions/runs/42446363530)) the slowest test call was 6.6 s (`testing:seedLeague`), a seed batch took up to 3.4 s, and each of the 9 `testing:seedWaitingFreeAgents` calls of a 201-account seed took up to 3.9 s; each call's duration is a `convexRun <name>` step in the JSON report. A seed of more than 25 accounts (`ACCOUNTS_PER_SEED_CALL` in `convex/lib/seedCallLimits.ts`) is split across sequential calls by `seedAccountsInCalls()` in `e2e/support/seed-accounts.ts`, because one transaction of 201 accounts ran 17.1 s on a runner and past the backend's transaction limit on a slower one, and `testing:seedWaitingFreeAgents` and `testing:seedStaff` refuse a larger `count`. Raising the call limit alone cannot fix a slow test: Playwright's 30 s test timeout covers the whole seed chain and fires first. Each `convexRun` is one HTTP request to the backend, and each user signed up with a password costs a scrypt hash in the backend (about 1 s on a runner, and 12 of them took over 20 s on a slow one), so a test seeds in one `seedBatch()` call and gives the people it never signs in as an account with no password. A `convexRun` or `run` that gets no answer aborts its request and fails with `http://127.0.0.1:3210` and `convex-local-backend` in the message, and it starts no process, so nothing is left to clean up. A CLI call of `setup` or `seed-demo` that gets no answer stops the CLI and everything the CLI started and deletes the call's `.convex-e2e/target-*.env` file, and a `SIGTERM` or `SIGINT` to the script cleans up the same way. So a test whose Convex call meets a stalled backend fails within 25 s of that call (5 s for the target check's `/instance_name`, then 20 s for the request), in a test body, a fixture setup, or a fixture teardown, instead of holding its worker for minutes. A wait on the page alone ends at Playwright's own timeout and names no backend. Heavy load from other sessions on the same machine can slow the local backend, and the e2e lock serialises only e2e runs, so look at `uptime` when a local run is slow. `setup` retries each of its six calls for up to 120 s of awake time, counted from that call's first attempt. `env set` is retried after a refusal (a failed call that is not a timeout) and after a timeout, because setting a variable twice has the same effect as once. `testing:reset` is retried after a refusal only: a reset that timed out may still be deleting rows, and it would delete what tests seed after a retry returns, so a timed-out reset fails setup at once and names `convex run testing:reset`. **Host sleep.** A laptop that sleeps during a run (clamshell sleep with Power Nap, for example) stops every process, and at the wake every test in flight times out at once, with a duration as long as the sleep. While Playwright runs, `npm run e2e` ticks every second on `performance.now()`, which counts the sleep on macOS (where the clock stops in sleep, as on Linux, timers stop with it and nothing times out). When a tick comes more than 11 s after the last one, it prints `e2e: the host was suspended for <n> s (<hh:mm:ss> to <hh:mm:ss>, from Date.now()) during the playwright step; tests running then time out`, and after the step a total. Such a run is no result: rerun the failures with the host awake. `setup` runs the same tick, so the time the host slept does not count against its 120 s; a setup call that still fails ends its message with `; the host was suspended for <n> s during the wait`, and a reset that timed out in a sleep fails setup with that message too.

**The e2e backend (#59).** It runs in anonymous mode with no Convex account or secret, pinned to the backend release and ports in `e2e/support/convex-backend.json` (bumping the release needs no gate). The first run downloads that release (63.7 MB on Linux) to `~/.cache/convex`. The pin covers only the backend that runs: to mint the admin key for a new deployment, the CLI also contacts `version.convex.dev` and may download the latest backend release, so a run can fetch a second binary. Behind an HTTPS proxy, as in a Claude Code cloud session, `scripts/convex-cli-proxy.mjs` answers that lookup with the pinned release and downloads the assets with `curl`. While Playwright runs, the CLI also serves Convex's local dashboard on port 6790 (or the next free port), which it downloads on first use; the CLI has no option to turn it off. Every Convex call goes through `scripts/e2e-convex.mjs` (`convexRun` loads it with one `import()` per worker), which never targets anything but this backend:

- The CLI runs from its own project directory, `.convex-e2e/` (gitignored), never the repository root. Your `.env.local`, which may name your cloud dev deployment, is never read and stays byte-identical, and your own local dev backend's data in `.convex/` is never reset.
- Every `CONVEX_*` variable is removed from the CLI's environment.
- Before `env set` or `run`, and before every `convexRun`, a target check requires the anonymous deployment on `http://127.0.0.1:3210`, recorded in `.convex-e2e/` and reported by the backend on that port. The call then carries that backend's own URL and admin key: the CLI reads them from a `.convex-e2e/target-*.env` file that lives as long as the call, and `run` and `convexRun` send the admin key over HTTP in the `Authorization` header and write no file.

Test-only functions live in `convex/testing.ts`: internal functions only, each starting with the `IS_TEST` guard (`convex/lib/testOnly.ts`), which throws unless `IS_TEST` is exactly `true`. `testing:reset` also runs on staging, whose deploy clears the demo data ([hosting, Staging](docs/process/hosting.md#staging)). `testing:reset` (an `internalAction` that clears 500 documents per transaction, so any amount of leftovers stays under Convex's 4,096-read limit) deletes the documents of every table in `convex/schema.ts` and of every Better Auth component table, including `jwks` (whose key the previous run's secret encrypted), cancels pending scheduled functions, and deletes stored files. Tests isolate themselves by their own data, not by more resets: `seedTenant()` in `e2e/support/tenant.ts` creates the test's own organization, with a unique name and slug, its locations, and its leagues through `testing:seedLeague` (#60), and `testing:addLeague` adds a league to it. `seedUser()` in `e2e/support/users.ts` creates a password user through Better Auth's own sign-up (`testing:seedLeague` with `users`, an `internalAction`) with a random per-run password, and `accountByEmail()` reads what sign-up wrote (#62). `seedBatch()` in `e2e/support/seed-batch.ts` seeds a test's tenant, seasons, memberships, teams with their players, invites, and minors, waitlist entries, and free agents in one `testing:seedBatch` call (an `internalAction`). Its `users` sign up through Better Auth like `seedUser()`; its `accounts` get a Better Auth user and a `users` row with no credential, so they store no password and cannot sign in. In a spec, `convexRun('testing:<name>', args)` from `e2e/support/convex.ts` runs one of them. The self-test `e2e/convex-backend.spec.ts` (`chromium-desktop` only) calls `testing:ping` and checks that the built bundles name only `http://127.0.0.1:3210` and its HTTP-action URL `http://127.0.0.1:3211`, which the Better Auth client calls. The breached-password check and the per-IP limiter are off under `IS_TEST`, so e2e makes no outside call.

**Against a URL.** `E2E_BASE_URL=<url> npm run e2e -- e2e/smoke.spec.ts` targets an already running app (for example staging). It starts no local server and no Convex backend, and makes no Convex CLI call; `scripts/e2e-convex.mjs` refuses every command while `E2E_BASE_URL` is set. Staging is a production build, so the hydration checks cannot run: the `Angular hydrated <n> component(s)` assertion and the `/%E0%A4%A` 400 check are reported as skipped, and the run prints so. The Netlify Drawer is off (owner decision 2026-10-09 (PR #87); setting observed off 2026-11-09), so no run needs the stub the fixtures keep for its script `/.netlify/scripts/cdp`; it guards against the Drawer coming back, and `e2e/harness/netlify-drawer.spec.ts` fails if it does ([hosting, Smoke runs](docs/process/hosting.md#smoke-runs-local)).

**Service worker.** `e2e/pwa.spec.ts` needs a production build, which `npm run e2e` never makes, so it runs only with `E2E_BASE_URL` set and `ci` skips it; the nightly `E2E` job `e2e-production` runs it ([CI, The `e2e-production` job](docs/process/ci.md#the-e2e-production-job)). Run it with `npm run build`, `npm run serve:ssr`, then `E2E_BASE_URL=http://localhost:4000 npx playwright test e2e/pwa.spec.ts` ([hosting, Service worker](docs/process/hosting.md#service-worker)).

**WebKit.** `E2E_WEBKIT=1 npm run e2e` adds the `webkit-mobile` project (360 x 800, touch), the iOS Safari proxy. CI runs it only on a dispatched `E2E` run with `webkit: true` (`gh workflow run E2E --ref <branch> -f webkit=true`); on macOS it is a closer Safari proxy than CI's Linux WebKit.

**E2E in CI.** On a PR, the `Proof` workflow runs the changed tests with and without the change (`npm run proof`) and the PR's own specs (`npm run e2e:own`; `--list` prints them, up to 20 screen specs, else each file's closest specs plus the mockup specs). See [dev cycle, Proof](docs/process/dev-cycle.md#5-proof) and [CI, Own e2e specs](docs/process/ci.md#own-e2e-specs). The full suite runs once a day on `main` in the `E2E` workflow (`.github/workflows/e2e.yml`), which opens a `type:bug` issue when it fails. A new spec file needs a place in the mapping, or in `FULL_SUITE_ONLY` in `scripts/e2e-affected.test.mjs`, which fails until it has one. See [CI](docs/process/ci.md#affected-e2e-specs-and-the-nightly-run).

**Affected specs and the lock.** `npm run e2e:affected` (`scripts/e2e-affected-local.mjs`) runs on demand; it is not the per-PR run, though `npm run e2e:own` reuses its selection for each changed `src/` and `design/` file. It lists the files the branch changed since it left `origin/main` (commits, edits, and untracked files), selects the specs they map to with the rules above (a changed file with no rule takes the specs of the files that import it), and runs them through `npm run e2e`; it runs the full suite when the rules say `full` or the files cannot be listed. Extra arguments go to `playwright test`, so `npm run e2e:affected -- e2e/season-page.spec.ts` adds that spec. Every local run (`e2e`, `e2e:affected`, `e2e:screenshots`) takes a machine-wide lock (`~/.cache/omni-league/e2e.lock`, `scripts/e2e-lock.mjs`) before it pushes or starts anything and releases it when it ends, fails, or gets Ctrl-C. A run that finds the lock held prints the holder's PID and waits; a lock whose process is gone is taken over. CI and runs with `E2E_BASE_URL` set skip it.

**Screenshots.** `npm run e2e:screenshots` saves a full-page PNG of `/` at each Chromium width to `e2e/screenshots/<route-slug>-<width>.png` (gitignored), for example `home-360.png` and `home-1280.png`. Other routes: `E2E_SCREENSHOT_ROUTES=/,/some/route npm run e2e:screenshots` (`/some/route` is saved as `some-route-<width>.png`). A route may be a 404 document, such as the not-found page; each saved path is printed with the document's HTTP status. `/sign-up` and `/app/...` are Client routes: the server sends the empty shell (HTTP 200) and the browser renders the page, so the command waits for its heading instead of hydration; `/app` itself needs a signed-in browser, so `e2e/sign-up.spec.ts` saves its `62-*` screenshots there instead. CI uploads the folder in the `e2e-report` artifact.

**Writing specs.** Import `test` and `expect` from `e2e/support/fixtures.ts`, not `@playwright/test`:

- The **console fixture** fails a test on any page error, any `console.error`, and any `console.warn` (Angular's development warnings come with an `NG05xx` code and without one, #94). Four opt-ins, per test: `test.use({ expectedDocumentStatus: 404 })` for a page that is a 404 document, `test.use({ expectedConvexErrors: ['module:function'] })` for an expected rejected Convex mutation or action, `test.use({ expectedFailedRequests: [{ status: 422, path: '/api/auth/sign-up/email' }] })` for a request expected to fail with that status, and `test.use({ expectedConsoleWarnings: ['Start of the warning', /pattern/] })` for an expected `console.warn` (a string matches the start of the message, a RegExp anywhere), with a comment linking the issue that removes it. An unused entry of any of the three lists fails the test, unless the test skips itself (`test.skip()` in its body); console and page errors still fail a skipped test.
- The **axe helper**, `expectAccessible(page)` in `e2e/support/a11y.ts`, runs axe with the ADR tags, the Tab walk (2.1.2, 2.4.3, 2.4.7, 2.4.11; pass `expectedOrder` when the focus order deliberately differs from DOM order), and the 320px reflow check.
- **Raw server HTML:** `fetchRawHtml(request, path)` in `e2e/support/raw-html.ts` for status, headers, and the HTML string, and `test.use({ javaScriptEnabled: false })` for locator assertions on the same HTML. Public pages assert their content both ways, and a non-empty `toHaveTitle` on the JavaScript-disabled page.
- **Raw-HTTP tests**, which use only `request` or `rawGet` (`e2e/support/raw-get.ts`) and open no page, pass `RAW_HTTP` from `e2e/support/raw-http.ts` as the test details: `test(title, RAW_HTTP, async () => …)`. `playwright.config.ts` then runs them in `chromium-desktop` only (#91).
- **Viewport-agnostic tests** (#181) open a page but check nothing that depends on the screen size: backend and security probes, token handling, throttling, the session store, permissions, redirects, harness self-tests. Pass `VIEWPORT_AGNOSTIC` from `e2e/support/viewport-agnostic.ts` as the details of the test or of its `test.describe`: `test(title, VIEWPORT_AGNOSTIC, async ({ page }) => …)`. `playwright.config.ts` then leaves the test out of `chromium-mobile` (`chromium-desktop` runs it, and `webkit-mobile` on a WebKit run, because that project exists to catch browser-engine differences). A test that checks layout, accessibility (axe, Tab order, reflow), a screenshot, focus, or responsive behaviour stays untagged and runs at both widths; when only part of a test is visual, split the visual part into its own untagged test. `npm run test:scripts` fails a tagged test that does any of those, directly, through a helper (including an aliased import or an object method), or in a `beforeEach`, `afterEach`, `beforeAll`, or `afterAll` that runs around it. It checks element positions (`boundingBox`, `toBeInViewport`), focus (`toBeFocused`, `document.activeElement`, a `'Tab'` or `'Shift+Tab'` key press), and the other names `scripts/e2e-viewport-agnostic.mjs` lists. It also finds a tag passed through a variable or written as `@viewport-agnostic` in a title.
- **Screenshots in specs:** `screenshot(page, testInfo, name)` from `e2e/support/screenshot.ts` saves `e2e/screenshots/<name>-<width>.png` (`-webkit` added for WebKit, which shares the 360 width). A WebKit capture keeps only the top 32767 device px of the page, because Playwright refuses a taller WebKit capture on Linux. Give each test its own `name`: two tests on different workers that share one write the same file.
- Wait with web-first assertions and `expect.poll`, never `page.waitForTimeout`.

The manual accessibility checks are in [docs/process/wcag-checklist.md](docs/process/wcag-checklist.md).

### Regenerating `convex/_generated/`

`convex/_generated/` is committed. After changing anything under `convex/`, regenerate it and commit the result:

```sh
CONVEX_AGENT_MODE=anonymous npx convex dev --once
```

`node scripts/e2e-convex.mjs push` (the first step of `npm run e2e`) regenerates it the same way without touching `.env.local`. CI runs it, then fails if `git diff --exit-code convex/_generated` shows a difference ([CI, E2E steps](docs/process/ci.md#e2e-steps)).

`npx convex ai-files install` refreshes `convex/_generated/ai/guidelines.md`. It also writes Convex sections into `AGENTS.md` and `CLAUDE.md` and installs agent skills under `.claude/` and `.agents/`; those extra changes are not committed.
