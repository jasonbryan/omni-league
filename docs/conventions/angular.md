# Angular conventions

Applies to everything under the Angular app. Use the latest stable major (ADR 0001). When unsure whether an API exists or is stable in the installed version, check `node_modules/@angular/*` types or angular.dev for that version rather than relying on memory.

## Components

- Standalone components only; no NgModules. `standalone: true` is the default, so the decorator leaves it out.
- `ChangeDetectionStrategy.OnPush` on every component; the app runs zoneless.
- `input()`, `input.required()`, `output()`, `model()` and signal queries (`viewChild()`, `contentChildren()`) in place of decorator-based equivalents.
- Host bindings and listeners go in the `host` object of the decorator.
- `inject()` for dependencies, not constructor injection.
- One responsibility per component; inline templates for small components, relative paths for external templates and styles.

## State and data

- Signals for state: `signal()`, `computed()`, `linkedSignal()`, `effect()` only for side effects that leave Angular (logging, storage, imperative DOM APIs).
- Update signals with `set()` and `update()`.
- Convex data reaches components through signal-based services wrapping the Convex client; components never call the Convex client directly.
- Mutations and actions go only through the adapter's `injectMutation()` and `injectAction()`, which carry the offline guard (ADR 0013, Decision 3A): `run()` refuses a change with `ConvexOfflineError` when there is no connection, so nothing is queued and sent later.
- Submit buttons that need the server look disabled while `injectOnline()` is false: `aria-disabled="true"` and 50% opacity, never the `disabled` attribute, so they stay focusable and the Tab order does not change. A press while offline, or a `ConvexOfflineError` from `run()`, shows the destructive form alert "You're offline. Nothing was sent." with one line saying what is unchanged, then "Try again when you're connected." (`design/mockups/88-offline-note.html`, states 2 and 3). When the site answered and the Convex socket is still down, the title and the offline note read "Can't reach Omni League right now." instead (ADR 0013, 2026-10-28 amendment). The title comes from the connection's cause through `offlineTitle()` in `src/app/core/data/convex/`, and `app-admin-offline-alert` and `app-invite-offline-alert` take it themselves, so a form never writes the literal.
- Saved copies (ADR 0013 section 3, #82): a public page whose query is on `OFFLINE_SAVED_QUERIES` shows the saved-copy note (`SavedCopyNote`) under its `h1` while `injectOnline()` is false and `QueryRef.savedAt()` is set, and the not-saved view (`NotSavedView`) when it is offline with no value (`design/mockups/82-offline-pages.html`). Only deliberately public queries whose result does not depend on the caller join the list, each with the query's own `returns` validator, which every saved copy must match before it is shown ([adapter README](../../src/app/core/data/convex/README.md#saved-copies-adr-0013-section-3-82)).
- Signed-in pages have no saved copy. A page with nothing to show offline passes the queries it waits on to `injectOfflineWithoutAnswer()` (`src/app/offline/`), which is true while `injectOnline()` is false and one of them has neither a value nor an error, and shows `NotSavedView` with `body="signedIn"` while it is true. An admin area tab does this through `injectAdminTabOffline()` (`admin-tab-offline.ts`), which also gives the retry path and the host class, and passes its `shown` to `bindAdminTitle()` so the tab's own title returns when the view goes. A section of a loaded page whose own query has not answered shows one offline line (`OfflineLine`, `src/app/offline/offline-line.ts`: the wifi-off icon and a `text` that names the section, with no role) in place of its skeleton, and the page around it keeps its content (Account settings, Your details and Minors; the team page, Pending invites, Teams in this season, and Report score). The component that owns the section's query lists it in `injectOfflineWithoutAnswer()` only while that query is asked: a query skipped because the page has not answered, or because the viewer cannot see the section, is never listed. A component whose query is never skipped lists it with no guard (Report score, the waitlists), and a component that renders a query it does not own takes an `offline` input (the registrants list, the team page's sections). The section's template checks its error first, then the line, then its rows, then the skeleton.
- Async loading of non-Convex data uses `resource()` / `httpResource()`.
  - In Angular 22.2, `resource` sits in the same file as `computed`, which eager code imports, and esbuild keeps a whole file in one chunk. So its code (about 5 kB) is in the initial bundle whichever page uses it, and once one page uses it, no other lazy page saves bytes by avoiding it. #574 paid that cost once.

## Templates

- Built-in control flow: `@if`, `@for` (with `track`), `@switch`, `@defer`, `@let`.
- `class` and `style` bindings, not `ngClass`/`ngStyle`.
- No logic beyond simple expressions; derive values with `computed()`.
- `NgOptimizedImage` for static images.

## Forms

Use Angular's signal-based forms API when present in the installed version; fall back to typed reactive forms otherwise. Record which one the scaffold chose in its ADR.

## UI components

UI is built from spartan/ui: brain primitives from `@spartan-ng/brain` and helm styles copied into `src/app/ui` ([ADR 0007](../decisions/0007-ui-library-and-styling.md)).

### Rules

- **New UI uses `src/app/ui`.** New screens and controls use the `src/app/ui` component for the pattern, also when the control goes into a form whose native controls are not replaced yet (for example, a new dropdown uses `ui/select`, or a new component is copied under the next rule). Native elements stay only for the exceptions in the table.
- **Copying a missing component.** Where spartan has a component that `src/app/ui` lacks, the PR copies the helm source into `src/app/ui/<name>` and lists it as vendored (ADR 0007). It copies from the spartan tag that matches the installed `@spartan-ng/brain`.
- **Local changes are recorded.** Each copied file, or its folder's `index.ts`, names the tag and lists its local changes from upstream, as `ui/sheet/hlm-sheet-content.ts` does. That keeps ADR 0007's re-copy-and-diff upkeep reviewable.
- **Static classes.** Copied helm code sets its classes as static strings (a host `class` or an exported constant), not through `classes()` or `hlm()`, so chunks carry no class-merging code. A PR that needs them states the chunk cost.
  - Existing exceptions: `ui/button/hlm-button.ts` and the `ui/sheet` files (`hlm-sheet-content.ts`, its header, footer, title, and description through `classes()`, and `hlm-sheet-overlay.ts` through `hlm()`).
  - New buttons use the `ui/button/button-classes.ts` constants on a native `<button>` or `<a>` with `data-slot="button"`, not `HlmButton`.
  - A component that only lazy pages use stays out of the initial bundle ([ux.md, Accessibility and performance](ux.md#accessibility-and-performance)).
- **Overlay hosts.** A component that hosts an overlay (select, popover, tooltip, dropdown menu, dialog, sheet, and the like) lists `provideSpartanOverlay(...)` with its openers in its `providers` (ADR 0007, [Amendment: overlay default per host](../decisions/0007-ui-library-and-styling.md#amendment-overlay-default-per-host-2026-10-30)). `scripts/overlay-hosts.test.mjs` checks this, and a PR that adds a new kind of host adds it to that test.
- **Native controls are checked.** `scripts/ui-controls.test.mjs` (part of `npm run test:scripts`) fails when a `.ts` or `.html` file under `src/app`, outside `src/app/ui`, gains a native `<select>`, `<textarea>`, or `<input>` that a `src/app/ui` component replaces. A new exception is added to `EXCEPTIONS` in `scripts/ui-controls.mjs` and to the Component map, with its reason and the same wording in both; the test fails when the map lacks the file or the reason. `PENDING` is empty: every native `<select>` is replaced.
- **Gate.** A helm component whose source imports a package outside ADR 0007 needs `gate:technology` before it is copied; carousel and chart are the examples (see the table). The PR checks the imports at the tag it copies.
- **Existing native controls** wait for their slice issue in the table. A feature PR that changes a form may replace that form's native controls early; if it does, it replaces all of them in that form and says so in the PR. Otherwise it leaves them for the slice.

### Component map

Audited at `main` 76189e1 (2026-10-31).

| Pattern | Where | spartan component | Decision |
| --- | --- | --- | --- |
| Dropdown `<select>` | `ui/select` (`HlmSelectImports`) in `league-division-fields.ts` (Age group, Adult and Youth groups), `custom-level-panel.ts` (Filters as), and `program-filter-bar.ts` (Sport, Location) | brain `select` + helm `select` | Done: #428. The trigger is a component on the page's own `<button brnSelectTrigger hlmSelectTrigger>`, and the page sets `forceInvalid` for the error. Recorded in `ui/select/index.ts` |
| Text, email, password inputs | sign-in, sign-up, create organization | helm `input` (brain `input`) | Replace: #429 |
| Text, email, and number inputs | league create, league details, division fields, custom level, staff invite, organization details, location fields, season create, limit edit, team forms | helm `input` | Done: #430 (organization details, locations, staff invite), #643 (league create, league details, division fields, custom level), #644 (season create, limit edit), #645 (team forms) |
| Date inputs | `season-create-form.ts` (start, end, registration deadline) | helm `input` on the native date input | Keep the native element; #644 adds `hlmInput`. Phones show the system date picker and typing works. The spartan date picker adds an overlay and a calendar for 3 fields |
| Search inputs | `find/find-content.ts`, `public-layout/top-bar-find.ts` | none | Keep native: server-rendered GET forms that work before hydration. They use the pill style from mockup `300-public-site-index.html`, and the top bar is in the initial bundle |
| League filters: checkbox chips, `<details>` disclosure | `organizations/league-filters.ts` (also on Find a program) and `organizations/league-filter-overlays.ts` | none for a GET form | Keep native: league filter checkbox chips in a server-rendered GET form (`method="get"`) that filters before hydration and with no script. The chips use the `ui/chip` choice classes, and `<details>` opens without script |
| Hidden inputs | `organizations/league-filters.ts`, `organizations/league-filter-overlays.ts`, `find/find-content.ts` (`type="hidden"` passes in every file) | none | Keep native: carries GET form state; not a visible control |
| File input | `admin-logo.ts` | none | Keep native: spartan has no file input |
| Textarea | `invite-link.ts` (read-only staff and coach invite link), `team-invite-panel.ts` (read-only link) | helm `textarea` | Done: #430 (`ui/textarea`, organization staff invite link), #645 (team invite link) |
| Labels, field, field group, fieldset, legend, description, error | `ui/field` (`HlmFieldImports`, `HlmFieldSetImports`) in every form; `src/app/ui/testing/helm-form-templates.spec.ts` checks the parts of each form | helm `label`, helm `field` | Done: #429, #430 (organization details, locations, staff), #643, #644, #645. The field note (`FIELD_NOTE`) is app-specific and stays beside helm `field`, in `organizations/admin/field-note.ts` |
| Radio groups | staff role (`staff-role-choice.ts`), team choice (`place-free-agent-dialog.ts`), and the chips (`chip-radio-group.ts`: Sport, Gender, Format, Level, and the tournament form), all on `ui/radio-group` | brain `radio-group` + helm `radio-group` | Done: #431 (staff role, team choice), #657 (chips). The chips keep their look: the helm radio draws each chip through `RADIO_CHIP_CLASSES`, with the radio group on an inner `div` and a `<label>` around each chip. Recorded in `chip-radio-group.ts` |
| Checkbox in forms | `ui/checkbox` (in-repo `FormCheckboxControl` with helm checkbox classes) | brain `checkbox` | Keep. It already has the helm look, and ADR 0006 uses a `ControlValueAccessor` only where a library requires one |
| Buttons | `ui/button/button-classes.ts` constants on a native `<button>` or `<a>` with `data-slot="button"` in most files; `HlmButton` (`hlmBtn`) in `shell-sheet.ts` and the sheet's close button (`hlm-sheet-content.ts`); the shell's menu button (`shell.ts`) and the update prompt (`update-prompt.ts`) write the `hlmBtn` classes inline | helm `button` | Already spartan. New buttons use the constants. `HlmButton` is not the default, because it uses `classes()` |
| Sheet | `ui/sheet`, used by `shell-sheet.ts`, `league-filter-overlays.ts`, and `FormPanel` (`src/app/core/forms/form-panel.ts`), which holds every create and edit form | helm `sheet` | Already spartan. Its files use `classes()` and `hlm()` (see Static classes) |
| Popover | none | helm `popover` | Rule only: new popovers use helm `popover` |
| Alert dialogs | `ConfirmDialog` (`confirm-dialog.ts`) on brain `alert-dialog` with the `ui/alert-dialog` parts (content, header, media, title, description, footer); `src/app/ui/testing/alert-sources.spec.ts` fails on a part written outside `src/app/ui` | helm `alert-dialog` | Done: #432. Not copied: helm's `hlm-alert-dialog`, overlay, action, cancel, portal, and trigger. The scrim stays `bg-foreground/50`, and the buttons use the `button-classes.ts` constants. Recorded in `ui/alert-dialog/index.ts` |
| Alerts | `ui/alert` (`hlmAlert`, `hlmAlertTitle`, `hlmAlertDescription`) in `AdminAlert`, the offline and invite alerts, and the inline alerts of sign-in, sign-up, create organization, account, registration, and find | helm `alert` | Done: #432. `hlmAlert` sets no `role`; each use sets `status`, `alert`, or `note`. No `hlmAlertAction`. Recorded in `ui/alert/index.ts` |
| Badges | `ui/badge` (`HlmBadge`, `hlmBadge`) on every admin, team, account, notification, and public page; `src/app/ui/testing/badge-sources.spec.ts` fails on a badge written outside `src/app/ui` | helm `badge` | Done: #656. Local variants `outline-destructive`, `outline-muted`, and `muted`, and a `size` input (`fit` for the 22px public badges), recorded in `hlm-badge.ts` |
| Skeletons | `ui/skeleton` (`hlmSkeleton`) in every loading view; the shell files (`shell.ts`, `account-row.ts`, `home-sidebar.ts`) use `SKELETON_CLASSES` with `data-slot="skeleton"`; `scripts/skeleton-sources.test.mjs` fails on `animate-pulse` outside `src/app/ui` | helm `skeleton` | Done: #433, #646. The skeleton keeps `bg-muted motion-safe:animate-pulse` (ux.md), and each use sets its own radius and display class. Recorded in `ui/skeleton/index.ts` |
| Spinners | `ui/spinner` (`hlm-spinner`) in every pending button; `scripts/spinner-sources.test.mjs` fails on `animate-spin` outside `src/app/ui` | helm `spinner` | Done |
| Cards | `ui/card` (`hlmCard`) on every page; the update prompt and its fallback (`update-prompt-provider.ts`) write `FLOATING_CARD_CLASSES` inline, because the fallback is in the initial chunk; `scripts/card-sources.test.mjs` fails on any copy of the card surface outside `src/app/ui` | helm `card` | Done: #434 (home, public, auth, invite, and view pages), #658 (signed-in pages). A `bare` size (the surface only) keeps each page's own layout, since no `tailwind-merge` can take the stacked size's flex, gap, and padding off; recorded in `hlm-card.ts` |
| Pagination, breadcrumbs | `ui/pagination` and `ui/breadcrumb`, used by `page-control.ts`, the public league and season trails, `program-breadcrumb.ts`, and season management | helm `pagination`, helm `breadcrumb` | Done. The current crumb stays a link with `aria-current="page"` (owner decision on #435), not helm's `role="link"` span |
| Sidebars (admin, league, account) | `admin-sidebar.ts`, `league-sidebar.ts`, `home-sidebar.ts` | helm `sidebar` | Keep. helm `sidebar` is a full layout system that would replace the app shell; its links already follow ux.md |
| Link chips | `ui/chip` link classes, `sport-chips.ts`, `find/find-sport-chips.ts`, `find/find-type-chips.ts`, and the status chips of `program-filter-bar.ts` | none (helm `toggle-group` is buttons, not links) | Keep. They are links with `aria-current` |
| Toasts | none | helm `sonner` on brain `sonner` | Rule only. At v1.6.0 helm `sonner` imports only brain `sonner`, `@ng-icons/*`, and `clsx`, so no new package. Its `hlm()` call and `HlmButtonImports` become static classes and the button constants when copied (see Static classes). Use a fixed theme (ADR 0007, Server rendering and hydration, caveat 2) |
| Tooltips, tabs, tables, menus | none | helm `tooltip`, `tabs`, `table`, `dropdown-menu` | Rule only: new UI uses these |
| Carousel, charts | none | helm `carousel`, helm `chart` | `gate:technology` first. At v1.6.0 they import `embla-carousel` and `embla-carousel-angular`, and `@tanstack/charts`, which are not in ADR 0007 |

## Routing

Lazy-load every feature route with `loadComponent` / `loadChildren`. Guards and resolvers are functions. Public organization routes go in `src/app/app.routes.organizations.ts`, so a new public page adds nothing to the initial bundle.

## Rendering

Hybrid rendering per ADR 0006: every route has a render mode in `src/app/app.routes.server.ts`.

| Route kind | Mode |
| --- | --- |
| Public pages that read Convex data (organization, location, league, registration) | `RenderMode.Server`, with an explicit entry ahead of `**` |
| Public pages with no Convex data (landing, about, help) | `RenderMode.Prerender` |
| Signed-in app, everything under `/app/**` | `RenderMode.Client` |
| Sign-up and sign-in (`/sign-up`, `/sign-in`) | `RenderMode.Client` |
| Anything else (`**`) | `RenderMode.Server`: the not-found page with status 404 |

Client routes set `headers: { 'Cache-Control': 'public, max-age=0, must-revalidate' }`, and nothing that lets a shared cache keep the client shell (`s-maxage`, `stale-while-revalidate`, `stale-if-error`, `CDN-Cache-Control`, `Netlify-CDN-Cache-Control`). The shell names the build's content-hashed bundles, which the next deploy deletes ([ADR 0010](../decisions/0010-hosting-and-deployment.md) item 4, amended; PR #102). `src/app/app.routes.server.spec.ts` checks every Client route.

Server routes:

- **Anonymous only.** Server renders never read cookies, the `Authorization` header, or any per-user state, and never call `setAuth`. Personalised content loads after hydration (`@defer` or a Client route).
- **Cacheable.** Public Server routes set `headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300' }`.
- **Query strings and the CDN** (PR #90). Netlify's CDN stores these responses, and on PR #90's preview it ignored the query string when matching a stored one, so `/x?token=B` got the HTML rendered for `/x?token=A`. A query string can carry a one-time token (`?ott=`, ADR 0008), so:
  - Server HTML never contains the raw query string, and never a value read from it unless the page needs it to render (a filter or a page number, never a token). The skip link drops the query on the server and the browser adds it back (`skipLinkHref` in `src/app/shell/skip-link.ts`).
  - A server `href` therefore never has the query string, so a link to a row on the current page (`/path#row`) would drop it on a plain click. After hydration such a link calls `FollowLink.clicked($event)` (`src/app/shell/follow-link.ts`), which navigates through the router to the current path, the current query string, and the link's fragment, then scrolls to the row. The phone sheet follows every plain link click through `FollowLink.follow` once it has closed: a link to the current path as above, a link to another path through the router with its own query string, and a link to another site as a full page load. In the page, a link to another path or origin is left to the browser, and so is any modified click (Ctrl, Cmd, Shift, Alt, or the middle button).
  - Every edge-function response sends `Netlify-Vary: query` (`src/server-cache.ts`), which puts the whole query string in the cache key. A route may set a narrower `Netlify-Vary` (`query=season|page`) in its `headers`; its HTML then depends on no other parameter.
  - Every response with a `Location` is `Cache-Control: no-store`, because a `Location` can copy the query string: the `//` redirect, and every redirect the engine sends (a future `redirectTo`, or the router normalizing `/x//` to `/x/` and `/x/(y)` to `/x`). The handler sets it (`withSafeRedirect` in `src/server-redirect.ts`), and turns an engine response with a `Location` and a status other than 301, 302, 303, 307, or 308 into a 302.
  - Each new server route adds a sample path to `e2e/cache-key.spec.ts`, which checks that no response holds the request's query string and that a request never gets the body or `Location` of one with another query string. Run it against staging after the merge as well (`E2E_BASE_URL=… npm run e2e -- e2e/cache-key.spec.ts`).
- **Query args derive only from the route and URL** (params, query string), so server and browser compute the same args.
- **SSR-safe code.** No `window`, `document`, `localStorage`, or `navigator` outside `afterNextRender`/`afterEveryRender`; no `isPlatformBrowser` branches in templates; no direct DOM manipulation. `ngSkipHydration` only on a browser-only widget's host, with a one-line comment giving the why. The issue link goes in the PR, not the code.
- **Meta tags** are set with `Title` and `Meta` (`og:title`, `og:description`, `og:url`, `og:type`, `og:image` when one exists, `<link rel="canonical">`) from the same query results, during the server render. `bindPageMeta()` (`src/app/core/page-meta.ts`) does this: `og:url` and the canonical are the request origin plus a path built from the query result, never the request URL, so no query string reaches them.
- **Status codes.** A public page whose primary query returns `null` sets status 404 through `RESPONSE_INIT` with `setNotFoundStatus()` (`src/app/core/not-found-status.ts`) and renders the not-found view. The function leaves the status unset when the engine will redirect a URL the router normalized, so the engine sends a 302 and not a 404 with a `Location`. If the primary query fails or times out during the server render, the page renders the server-error view (`src/app/server-error/`), which sets status 503 and `Cache-Control: no-store` with `setServerErrorStatus()` (`src/app/core/server-error-status.ts`), so the CDN never stores it.

Prerender routes must not read Convex data: they render during `ng build`, which has no Convex URL in CI.

A template listener on server-rendered markup that calls `preventDefault` or `composedPath` returns first when `isReplayedEvent(event)` (`src/app/core/replayed-event.ts`). Angular replays any event made before hydration (a click, a submit, a keydown) with those two methods made to throw, and the browser has already acted on the event. `dispatchClick` and `dispatchSubmit` in `src/app/core/testing/dispatch-event.ts` dispatch a replayed event in a unit spec.

Hydration uses `provideClientHydration()` with the v22 defaults. Hydration mismatch checks run only in development builds; a production build logs nothing. Text differences and an `@if` that takes a different branch on server and browser are replaced silently in both modes, so a test that deliberately causes a mismatch must use a structural one (for example `<table><tr>` with no `<tbody>`).

## Service worker

ADR 0013 sections 1 and 4 (#81):

- **No manual registration.** The worker is registered only by `provideServiceWorker()` in `app.config.ts`, with `serviceWorkerRegistration(SERVICE_WORKER_BUILD, isDevMode())`, never by `navigator.serviceWorker.register()` or a second provider. Development builds, the e2e build, and a build without `angular.json`'s `serviceWorker` option (the kill switch) register none ([hosting, Service worker](../process/hosting.md#service-worker)).
- **No data groups** in `ngsw-config.json`, and no `resources.urls` in an asset group: the worker keeps only same-origin build files. Convex data, auth requests, and signed-in data never pass through it. `npm run build` fails otherwise (`scripts/sw-config-check.mjs`; [hosting, Service worker](../process/hosting.md#service-worker)). Offline page data comes from saved copies kept by the app (#82).
- **Updates go through `AppUpdates`** (`src/app/core/service-worker/app-updates.ts`): the automatic reload into a new version, the new-version prompt (shown only while unsaved input holds that reload), the unrecoverable message, and the visibility check. Components do not subscribe to `SwUpdate` themselves.

## Accessibility

Every screen passes automated axe checks and meets WCAG 2.2 AA: keyboard reachable, visible focus, labelled controls, sufficient contrast. Players use phones, so layouts work from 360px wide.

## Tests

Each component and service with logic has a unit test. Test runners are chosen via `gate:technology`. A check goes to the first of these that can prove it:

1. **`*.spec.ts`** (jsdom, `npm run test`): logic, bindings, and text. jsdom has no layout.
2. **`*.browser.spec.ts`** (Chromium, `npm run test:browser`, [ADR 0016](../decisions/0016-component-tests-in-chromium.md)): size, position, focus, Tab order, and axe of one component, with the fakes of its unit spec. Helpers are in `src/app/core/testing/browser/`. `src/app/testing/screens/` opens every screen on a phone and a desktop: add each new screen to its lists, and each new dialog to `overlays.browser.spec.ts`. A test never lets a link or form load another page, which ends the run.
3. **e2e:** a main user journey across pages, server rendering, offline, and sign-in.
