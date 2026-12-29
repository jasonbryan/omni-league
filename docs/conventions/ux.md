# UX conventions

Applies to every task flow and screen: planning, building, testing, and reviewing UI. It adds flow and behaviour rules to the design system (`src/styles/tokens.css`, `design/mockup-kit/`, approved mockups in `design/mockups/`) and to the [Angular conventions](angular.md). Where an approved mockup and a rule here disagree, the mockup wins for that screen until an issue changes it. The rules and the [UX checklist](#ux-checklist) apply to what a PR adds or changes. A gap that was already there and has an open issue is a note on the PR linking that issue, not a failure.

## Task flows

- **Fewest steps.** Count the screens, fields, and presses from intent to done, and remove any the server can work out. After a create, offer the next step (a link to the new item, or its next action) in the success status.
- **Defaults and preselection.** Preselect the only choice (one location, one format), derive fields from earlier ones (slug from name), and keep the user's previous answer when the form is reused.
- **Progressive disclosure.** Show the fields the common case needs; put rare options behind a disclosure, never on a second page.
- **Validation.** A field is checked when the user leaves it, then re-checked as they type until it is valid; never on the first keystroke. The rules live in `convex/lib/` and the page reuses them; the server checks again and is the source of truth, and its answer shows under the field it is about. A submit still checks every field and focuses the first invalid one.
- **Feedback.** A press shows its pending state at once (label such as "Saving…", `aria-disabled`). The result appears in a status region next to the action (`AdminAlert`: `role="status"` for success, `role="alert"` for failure). When a press fails, the failure alert takes focus even if the pressed control is still on the page, because the alert often sits away from that control and focus is what brings it into view on a phone. On Staff, a reply that arrives after the user has pressed or focused another control leaves focus there. A success status takes focus only when the element last pressed or focused has gone. A click or tap counts as a press, because it does not focus a link in WebKit. The same holds for the server-error and not-saved views: when one replaces content that held the element last pressed or focused, its `<h1>` (`tabindex="-1"`) takes focus (`focusWhenReplacing` in `src/app/core/replaced-focus.ts`). For a success status and these views, when that element is still on the page, or nothing was pressed, focus stays where it is. A failure with no press behind it (a query that errors) does not take focus. On a form with the sticky footer, a success status that leaves focus on the submit button sits in the footer, above the button, so a phone shows it without a scroll. A jump pressed before its target renders focuses the target when it renders, unless the user has pressed, focused, or scrolled since; a press on text inside the target's section does not cancel it. When a failure alert that holds focus gives way to the content it stood in for, focus moves to the alert's section (`tabindex="-1"`), not to `<main>` (`keepFocusWhenAlertGoes` in `src/app/core/replaced-focus.ts`). Optimistic updates only where a failure can be shown and reverted, and never offline (ADR 0013, Decision 3A).
- **Forms open in a panel.** A form that creates or edits one item of a page opens in `FormPanel`, from a button beside the list or the item. A press outside does not close it, a save closes it, and the page says what was saved. Settings that are the whole page stay on the page.
- **Undo over confirm.** A reversible action acts at once and offers Undo in its status. A confirmation dialog is only for an irreversible or public action (publish, payment, deleting data).
- **Keep input.** An error, a server refusal, or going offline never clears a field. Offline submits follow the offline note rules in [Angular conventions, State and data](angular.md#state-and-data).

## States

Every screen designs, builds, and tests each of these states that applies: **empty**, **loading**, **error**, **offline**, and **success**. A state that cannot occur (sign-in has no empty state, a prerendered page no loading state) is marked N/A with the reason.

- Empty states say what will appear and carry the primary action that fills them (or say who can).
- Loading content uses a skeleton shaped like the content (`bg-muted motion-safe:animate-pulse`) plus an `sr-only` `role="status"`; a spinner (`hlm-spinner` from `src/app/ui/spinner`) is only for a pending button, inside it with `data-icon="inline-start"`, or in the status line beside it, without `data-icon`. A route never renders a blank `<main>` while it loads. A skeleton that stands in for a whole public page sets `data-page-loading` on its host, and the public layout then leaves its footer out until the page loads, so a short page does not pull the footer up into view. Online, that skeleton gives way to the page's error view after `PAGE_LOAD_WAIT_MS` (10 s) of one continuous loading spell, so a query that never answers leaves a way forward. A status region that is in the page from the first render, empty, announces the change without moving focus, and the page shows its content if the answer arrives later (`injectPageLoadWait` and `PageLoadStatus` in `src/app/public-layout/`). The exception is a view that replaces the element last pressed or focused, which takes focus as the Feedback rule in [Task flows](#task-flows) says; the status region still announces. A results skeleton that is the last block above the footer, and whose rows vary in height with their text, also sets `data-page-loading`, with the same wait (Find a program). Its error view is the results' own `role="alert"`, which announces the failure, so it needs no page-load status region.
- Errors say what failed and what to do next (Try again, a link), and keep the rest of the page usable.

## Layout

- Mobile first: build at 360px, then widen. No horizontal scroll at 320px (the axe helper's reflow check, `e2e/support/a11y.ts`).
- Touch targets are at least 44 by 44 CSS px on touch screens (buttons, inputs, list links, pagination).
  - `src/styles/base.css` enlarges `data-slot="button"`, `data-slot="pagination-link"`, `data-slot="input"`, and the rows of check boxes and radio buttons on `pointer: coarse`. Any other link people tap (a sidebar or list link, the title link of a list row) carries `pointer-coarse:min-h-11`; a link inside running text is exempt.
- On phones, a form taller than the screen keeps its primary action visible (sticky to the bottom of the form). The focused field keeps its description and its error above that footer, and a focused chip or check box keeps its group's, except the web address field's description on a create form.
- Spacing, radius, and colour come from tokens and the existing Tailwind scale; no one-off values.

## Navigation

- The user always knows where they are: a breadcrumb on any page more than one level deep, and `aria-current` on the current sidebar or breadcrumb item.
- Every state a user might share or return to has a URL (page numbers, sections, the jump to a form). Back returns to the previous state; a finished one-time form (sign-in, sign-up, create) is replaced in history, not left behind it, and switching between sign-in and sign-up replaces the entry, so the pair is one history entry.
- On the league management page, `#season-<slug>`, `#create-season` and `#details` opened directly (a page load or a route change) land once their target renders: the page scrolls to it and focuses it (`LeagueLanding`). The Leagues page lands the same way on `#create-league`, and the Tournaments, Camps, and Training pages on `#create-tournament`, `#create-camp`, and `#create-training` (`CreateFormLanding`, provided on the admin area). The Payments page lands on `#disputes` once the disputes have answered, failed or gone offline (`PaymentsDisputesLanding`, provided on the admin area too). The training program's page lands on `#schedule` the same way once its classes have answered (`TrainingScheduleLanding`). The team page lands on `#invite`, the invite form or, for a full roster, the full note, once the team, its pending invites, its games, its team payment, and its player prices have answered (`TeamInviteLanding`), and on `#games`, a season team's Games panel, once its games have answered, failed or gone offline (`TeamGamesLanding`). The camp page lands on `#add-session`, the Add session form, once its sessions have answered, failed or gone offline (`CampAddSessionLanding`). The season management page lands on `#schedule`, the Schedule section, and `#add-game`, the Add a game form (the section when the season has too few teams for the form), once its schedule has answered, failed or gone offline (`SeasonScheduleLanding`), and the public season page lands on `#schedule` the same way, and on `#standings` once its schedule, which is above it, and its standings have answered, failed or gone offline (`PublicSeasonLanding`). The last six share `FragmentLanding`, `src/app/core/fragment-landing.ts`. A later choice or a user scroll since the arrival cancels the landing (`onLaterChoiceOrScroll`, `src/app/core/later-choice.ts`), and `<main>`'s own navigation focus is not a choice, nor is a press inside `<main>` on anything other than a control.
- After a route change, focus moves to `<main>` (`provideFocusMainAfterNavigation`, registered once in `app.config.ts`; a change of query string or fragment only does not move it); after an in-page change, focus follows the Feedback rule in [Task flows](#task-flows). When a view that holds focus (the server-error or not-saved view, on its heading or Try again) gives way to the content, focus moves to `<main>`, as after a route change.

## Content

- Plain words a player or organizer would use, from the [glossary](../glossary.md); no internal or technical terms in the UI.
- Labels name the thing; errors say how to fix it ("Use at least 15 characters. This password has 9.").
- Dates and money go through `Intl` formatters in `en-US` and USD at launch (ADR 0012); instants show in the viewer's time zone, season calendar dates exactly as stored.

## Accessibility and performance

- Everything works by keyboard and screen reader: [Angular conventions, Accessibility](angular.md#accessibility) and the [WCAG checklist](../process/wcag-checklist.md).
- The initial bundle (the `Initial total` line of `ng build`) stays under 500 kB: `angular.json` fails the build above 500 kB and warns from 490 kB. From 490 to 500 kB, the PR body states the `Initial total` and the kB the PR adds. Above 500 kB the implementer stops and the orchestrator asks the owner whether to trim or raise ([dev cycle, Phase 4](../process/dev-cycle.md#4-implement)). Raising or removing the `initial` `maximumError` needs the owner's own answer, linked in the PR. Reserve space for content that arrives late (skeletons the size of the content, image width and height) so nothing shifts.

## UX checklist

The implementer copies this list into the PR body and ticks it; the reviewer checks it. It covers what the PR adds or changes; mark an item N/A with the reason, or link the open issue for a gap that was already there.

- [ ] The flow has no step the server or a default could take.
- [ ] Each state that applies (empty, loading with a skeleton, error, offline, success) exists and is tested; the others are N/A with a reason.
- [ ] Fields validate on leaving them; server refusals show under the field; input survives errors.
- [ ] Reversible actions offer Undo; only irreversible or public ones confirm.
- [ ] Touch targets are 44px or more; no horizontal scroll at 320px; long phone forms keep the action visible.
- [ ] Breadcrumb and current marker, a URL for each shareable state, Back works, focus moves after navigation.
- [ ] Copy is plain, errors say how to fix, dates and money use `Intl`.
- [ ] Initial bundle under 500 kB (the build fails above it; the PR body states the `Initial total` from 490 kB); no layout shift as data arrives.
