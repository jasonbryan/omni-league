# 0016: Component tests in Chromium

- **Status:** Accepted
- **Gate:** `gate:technology`
- **Issue:** #1119
- **Date:** 2026-12-27 (npm registry, `@angular/build` 22.3.0 source, and trial runs in this repository checked 2026-12-27)

## Context

The unit suite runs in jsdom ([ADR 0004](0004-unit-and-convex-test-runners.md)), which has no layout. Every check of a size, a position, the focus order, or contrast therefore went to the e2e suite ([ADR 0005](0005-e2e-and-accessibility-testing.md)). That suite now holds 2,449 tests in 101 files, each of which needs a build, a Convex backend, and usually a sign-up. It is too slow to run whole on a PR, so it needs a nightly run and scripts that choose tests.

ADR 0004 rejected Vitest browser mode because the e2e runner was undecided and it saw little gain. ADR 0005 has since chosen Playwright, and it names `@vitest/browser-playwright` as the provider if browser mode is adopted.

## Options

### Option A: a second test target in Chromium, for `*.browser.spec.ts` only

- **What it is.** The same `@angular/build:unit-test` builder with `browsers: ["ChromiumHeadless"]`, on files named `*.browser.spec.ts`. All other specs stay in jsdom. New devDependencies:

  | Package                      | Version   | Licence | Why                                                                                                                               |
  | ---------------------------- | --------- | ------- | --------------------------------------------------------------------------------------------------------------------------------- |
  | `@vitest/browser-playwright` | `^5.1.2`  | MIT     | Runs Vitest in Playwright's browser. Peers: `vitest` at the same exact version, `playwright` at any version                       |
  | `axe-core`                   | `~4.14.1` | MPL-2.0 | Accessibility checks inside a component test. Already installed through `@axe-core/playwright`; importing it needs a direct entry |

  Cost: none. Both use the Playwright version already installed, so there is no second browser download.

- **Pros.**
  - Angular documents it, and the builder supports it without extra configuration.
  - A trial test passed in 1.2 s, 4.4 s with the build. It proved that `src/styles.css`, Tailwind classes, and the font apply, that a 360px and a 1280px viewport switch media queries, that a real Tab key moves focus with `:focus-visible`, and that axe finds a planted fault.
  - Existing tests do not change.
- **Cons and risks.**
  - Two environments, so an author must choose. The file name states the choice.
  - `@vitest/browser-playwright` and `vitest` must be bumped together, because the peer version is exact.
  - The `test` CI job must install Chromium, as `test:scripts` already does.
  - A component test does not cover server rendering, routing between pages, or the real backend. Those stay in e2e.

### Option B: the whole unit suite in Chromium, without jsdom

- **What it is.** The same package, with `browsers` set on the existing `test` target.
- **Pros.** One environment, and the most realistic one.
- **Cons and risks.** The suite does not run to the end today. A test that follows a link or submits a form navigates the test page, and Vitest then stops:

  | Run of the full suite                                  | Files finished | Failed tests | Time before it stopped |
  | ------------------------------------------------------ | -------------- | ------------ | ---------------------- |
  | jsdom (today)                                          | 315 of 315     | 0            | 88 s, complete         |
  | Chromium, shared page                                  | 83 of 315      | 50           | 84 s                   |
  | Chromium, a page per file, two known blockers excluded | 101 of 313     | 30           | 198 s                  |

  About half of the 30 failures are tests that expect a dialog or popover to be gone at once, before its closing animation ends. Fixing them all buys little for the thousands of tests that check logic.

### Option C: keep layout, focus, and accessibility in e2e

- **What it is.** No new package.
- **Cons.** The e2e suite can then shrink only by dropping those checks, or it stays too large to run on every PR.

## Recommendation

**Option A.** It moves the layout, focus, and accessibility checks to tests that take seconds and need no backend, and it leaves the 8,175 passing jsdom tests alone. Option B stays possible later, one file at a time, by renaming a spec.

## Consequences

- **Scripts and CI.** `angular.json` gets a `test-browser` target, and `npm run test:browser` runs it. The `test` target excludes `*.browser.spec.ts`. The `test` CI job runs both. `scripts/proof.mjs` runs a changed `*.browser.spec.ts` in Chromium.
- **Which test goes where.** Logic and template bindings: jsdom. Size, position, focus, and axe on one component: `*.browser.spec.ts`. A journey across pages, server rendering, offline, and sign-in: e2e. `docs/conventions/angular.md` records this.
- **The e2e suite** is cut to about 100 main journeys in later PRs, which list every dropped check. The nightly run and the selection scripts are removed last, with an amendment to [ADR 0009](0009-ci-pipeline.md).
- **WebKit** stays in e2e only, for a release.
- **What becomes harder.** A layout fault that appears only when real data and several components meet on a page is caught only if a remaining journey shows it.
