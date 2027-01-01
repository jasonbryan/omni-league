# Glossary

The words Omni League uses, in code, issues, PRs, and UI text. An entry says what a term means in a sentence or two. How a feature behaves is in [the requirements](product/requirements.md), the [decision records](decisions/), and the code and its tests.

- **Use these terms exactly.** Do not coin a synonym for a term listed here.
- **Add a missing term** in the PR that first uses it, in at most two sentences. Leave out behaviour, screen text, file lists, and issue numbers.
- **The requirements and decision records win** when an entry disagrees with them.

## People and accounts

- **Account:** the sign-in identity of a user. Only adults hold one.
- **Admin:** a staff role that manages everything in one organization but its Stripe account, its platform bills, and who its owners and admins are. [ADR 0012](decisions/0012-stripe-connect.md) calls it an org admin.
- **Adult confirmation:** the required "I am 18 or older" box on sign-up.
- **Captain:** the player who registers a team, invites people to it, and reports its scores.
- **Coach:** the name of a person who leads a camp or a training program, shown on its public page. A program can have several. The name alone gives no access. An owner or admin gives access by email address, at once to someone on the staff and with a staff invite to anyone else. A coach whose name is linked to a staff account also sees that camp or training program in the signed-in app and changes nothing: its schedule, and who is registered and waiting.
- **Free agent:** a person who registers for a season without a team, and pays its player price as they do. They are **waiting** until an organizer places them on a team, then **placed**; the organization refunds one it never places.
- **Guardian:** an adult account holder who saves minors on their account, and adds and manages them in programs.
- **Manager:** a staff role that runs only the whole leagues, tournaments, camps, and training programs assigned to it, never a single season. A manager may also coach one of them, and keeps a manager's rights in it. [ADR 0011](decisions/0011-transactional-email.md) and [ADR 0012](decisions/0012-stripe-connect.md) call it a league organizer.
- **Membership:** a user's stored role in one organization: `owner`, `admin`, or `assigned` with the leagues and programs a manager runs. The list is empty for someone who only coaches, and their membership ends with the last program they coach.
- **Minor:** a person below adult age. They hold no account, and only a display name is stored. A **saved minor** is one a guardian keeps on their own account, by a name no other of their saved minors has. They are who a camp or training registration for a minor points at; one the guardian removes keeps their registrations, and the same name added again is the same minor.
- **Organizer:** whoever may run a program: an owner, an admin, or a manager of it. A manager of a league is an organizer of all its seasons.
- **Owner:** the staff role that manages everything in one organization. Only an owner connects its Stripe account, pays its platform bills, and chooses its owners and admins.
- **Permission table:** `convex/lib/permissions.ts`, the one place that says what each staff role may do.
- **Player:** a person on a team's roster.
- **Registrant:** a person registered for a camp session or training, either the account holder or a minor under a guardian.
- **Staff:** the owners, admins, and managers of an organization, and the coaches with access.
- **User:** a person with an account.
- **Visitor:** anyone viewing a public page without signing in.

## Signing in

- **Auth email:** a verification or password reset email. **Email paused** is the state once the platform's daily sending budget is reached. See [ADR 0011](decisions/0011-transactional-email.md).
- **Auth email digest:** the daily email to the project owner that counts auth email problems. It holds no address.
- **Auth email suppression:** the record that stops auth email to an address that bounced or complained.
- **Check your email:** the screen after sign-up that says a verification link was sent.
- **Continue with Google:** the button that signs in or signs up with a Google account.
- **Email verification:** confirming that a user owns their email address, by a link sent to it.
- **Kept session:** a stored sign-in the app treats as signed in while offline, until the server answers.
- **Password reset:** setting a new password through a link sent by email.
- **Per-IP limit:** the limit on sign-in and sign-up requests from one client address.
- **Return-to URL (`returnTo`):** the query parameter that names where the browser goes after sign-in. Only a same-origin path is accepted.
- **Sign-in throttle:** the limit on failed password sign-ins for one email address. Separate from the per-IP limit. See [ADR 0008](decisions/0008-auth-provider.md#rate-limits-and-lockout).
- **Sign-up:** creating an account with a password or with Google, and the adult confirmation.

## Organizations and programs

- **Archive:** an owner's or admin's action that takes a program off public pages and out of the current program lists, and stops every change to it. A tournament, camp, or training program that finished is also archived by itself on the 8th day after its **finish day**: the later of its last day and the day its latest result was entered, at UTC-12. A tournament with games and no champion has not finished. A league stays open for its next season, so it is archived only by hand. **Restore** puts it back as it was, and it is not archived by itself again until it finishes on a later day.
- **City, state:** an organization's optional place, such as "Corpus Christi, TX".
- **Current program:** a program that still has a day left. Find a program lists only these.
- **Draft:** a league, season, tournament, camp, or training program that is not published yet. Only staff see it.
- **League:** a sports league of one organization that repeats as seasons. Its name stays the same every season.
- **Location:** a place where an organization's programs are held.
- **Organization:** the body that programs belong to, and the access boundary for its staff.
- **Organization limit:** the most organizations, and the most connected accounts, one user may create in 30 days. Each is 3.
- **Organization mark:** an organization's logo, or its initials when it has none.
- **Program:** something an organization offers for registration. The word is shown only in the admin area and Find a program.
- **Program status:** what an admin program list shows on each row and filters by. **Archived** is archived, whatever its dates, and the lists leave it out unless asked for it. **Draft** is not published yet. **In progress** is published with today within its dates; a league is while any published season is. **Ended** is published with dates that have all passed, and never a league. **Published** is every other published program, a league between seasons too. Dates follow `seasonPhase` (UTC-12).
- **Program type:** league, tournament, camp, or training.
- **Publish:** an organizer's action that takes a draft onto public pages. Production publishes only the types in `PROGRAM_TYPES_WITH_PAYMENTS`.
- **Reserved slug:** a slug nobody can choose, because a route or the demo data uses it.
- **Season:** one run of a league, with its own dates, registration, teams, schedule, standings, and prices.
- **Slug:** the short, URL-safe name in a page's address: lowercase letters and digits joined by single hyphens, 3 to 60 characters. The UI calls it the **web address**.
- **Sport:** the game a program plays. Beach volleyball, soccer, and softball at launch.
- **Sport-specific rules (sport configuration):** the rules that differ by sport, such as scoring and standings, in `convex/lib/sports.ts`.
- **Web address:** the UI label of a slug.

## Divisions

- **Age group:** the last part of a division: Adult, an adult bracket such as 40+, or a youth group U6 to U19.
- **Custom level:** an organization's own level label, such as Gold, mapped to a standard level and shown as "Gold (A)".
- **Division:** a league's or tournament's classification: gender, format, level, and age group, shown as "Coed · 4v4 · BB". The values are in `convex/lib/divisions.ts`.
- **Division filters:** the gender, format, level, and age choices on public lists.
- **Format:** the number of players per side, written "4v4" (never "4 v 4").
- **Gender:** the first part of a division: Coed, Men, or Women; with a youth age group, Coed, Boys, or Girls. There is no "Open" gender.
- **Level:** a division's skill tier, from the sport's standard ladder.

## Registration and teams

- **Active roster entry:** a rostered player, in a season or tournament, whose place is paid for. Only active players appear in score reports and stat lines.
- **Expired invite:** an invite whose 14 days have passed. It stays pending until someone revokes it.
- **Full:** at the maximum number of teams, roster entries, or places, or with someone on the waitlist for them.
- **Invite:** a request to join a team (**team invite**) or an organization's staff (**staff invite**), as an owner, an admin, a manager, a coach, or both of the last two. A pending invite is not a roster entry.
- **Invite link / team invite link:** the link an admin, captain, or organizer copies and sends themselves. It is shown once.
- **Join page:** `/teams/join`, the page a team invite link opens.
- **Late addition:** a player added to a season or tournament team after the team price is paid, when no prepaid slot is free.
- **Maximum roster size:** the most roster entries a team may have. Blank means no limit.
- **Maximum teams:** the most teams a season or tournament takes.
- **Minimum roster size:** the fewest roster entries a team needs to be confirmed. An organization may raise the format's number, not lower it.
- **Next step:** the one thing a captain can act on now, shown on their home page.
- **Places:** how many registrants a camp session or class takes, shown as "5 places left" or "Full".
- **Register route:** the signed-in page where a captain registers a team for a season or tournament.
- **Registration (register):** taking part, by registering a team, registering as a free agent, joining a team, or registering for a camp or training program.
- **Registration deadline:** the date after which registration closes.
- **Roster:** the roster entries of a team in one season or tournament.
- **Roster entry:** one player on a roster, an adult user or a minor under a guardian. Every one is written through `convex/lib/rosterWrites.ts`.
- **Team:** a group of players in one season or tournament, with a captain. It is **confirmed** once it has its minimum roster and its fees are paid.
- **Team page:** `/app/teams/<team id>`, the signed-in page of one team. A season team's has the **Games** panel, `#games`, where its captain reports scores.
- **Undo window:** the 10 minutes in which a revoked staff invite can be restored.
- **Waitlist:** the queue for a full season, tournament, camp session, or training program. An organizer **promotes** from it.
- **Waitlist entry:** one team's or participant's place on a waitlist. It is not a team or a registration.

## Camps and training

- **Age box:** the confirmation, when someone registers, that the participant's age fits the program.
- **Camp:** a program of dated sessions for individuals, with places and an age range.
- **Camp registration:** one participant's place in a camp session.
- **Camp session:** one dated run of a camp, such as Week 1. People register for a session.
- **Class:** one dated training meeting, with its own places.
- **Series:** all the classes of a training program, registered for in one step.
- **Single-class registration:** a place in one class only, where the program allows it.
- **Training program:** a program of weekly classes for individuals, led by one or more coaches.
- **Training registration:** one participant's place in a series or in a single class.

## Tournaments, games, and scores

- **Advance per pool:** how many teams go from each pool to the bracket.
- **Bracket:** a tournament's elimination games, in rounds.
- **Bracket type:** single elimination or double elimination.
- **Bye:** a first-round place with no opponent, from which the team goes straight to the next round. In a season, a game day on which a team has no game.
- **Double elimination:** a bracket in which a team goes out after its second loss.
- **Earliest published game date:** the earliest date a published game of a season has had, stored as `seasons.earliestPublishedGameDate`. It never moves later.
- **Forfeit:** a game one team does not play. The other team wins with the sport's forfeit score. The team is stored as `forfeitTeamId`, in `leagueGames` for a season's game.
- **Game:** a single contest between two teams. A season's games are in the table `leagueGames`, a tournament's in `tournamentGames`.
- **Grand final:** the last game of a double-elimination bracket, with a deciding game if the organizer chose one.
- **Losers' bracket / winners' bracket:** in double elimination, the games between teams that have lost once, and between teams that have not lost.
- **Pool:** a group of a tournament's confirmed teams that each play every other once, before the bracket.
- **Result:** the score that settles a game of a season or a tournament, entered or confirmed by an organizer.
- **Round robin:** a season's games in which every pair of teams plays the same number of times. An organizer can generate the missing ones as drafts.
- **Schedule:** the games of a season, each a draft that organizers see or published for everyone. Publishing it holds back a draft whose team is not confirmed or whose date has passed. An organizer can delete all of a season's drafts at once.
- **Score report:** a captain's report of a score. It changes nothing until an organizer confirms or corrects it. A season's are in the table `leagueScoreReports`, and one is accepted from the game's date and only while both teams are confirmed.
- **Seed:** a confirmed team's place in the bracket order, 1 being the top seed. Not the demo seed.
- **Sets per game:** how many sets a beach volleyball game has, 1 or 3, set for a tournament (`tournaments.setsPerGame`) or for a season (`seasons.setsPerGame`, in the Schedule section of the season management page, until its first score report or result). The shared rules are in `convex/lib/sports.ts`.
- **Standings:** the ranking of teams in a season or pool, by the sport's rules in `convex/lib/standings.ts`. A season ranks the teams in a published game, lists level teams by name, and its note says so.
- **Stat line:** one active player's record that they played in one league game, with a whole number for each stat of the sport (`STAT_FIELDS` in `convex/lib/sports.ts`), in the table `statLines`. The team's captain enters it until 7 days after the result, and an organizer until the season has ended or those 7 days are over, whichever is later ([Payments, rule 2](product/requirements.md#application-fee-cannot-be-avoided)).
- **Structure:** how a tournament plays: Bracket only, or Pools, then bracket.
- **Tied game:** a pool game that ended level in soccer or softball. It has a score and no winner.
- **Tournament:** a one-time event where teams play a bracket, optionally after pools.

## Payments

The rules are in [the requirements](product/requirements.md#payments) and [ADR 0012](decisions/0012-stripe-connect.md).

- **Application fee:** the platform's cut of a payment to an organization: 5%, or the per-player floor for its roster entries when that is more.
- **Billed fee:** a platform fee no payment carries, as in a free season, tournament, camp, or training program. The organization owes it on a **platform bill**.
- **Billed fee cap:** the most an organization's unpaid billed fees may reach before it pays its first platform bill.
- **Checkout check:** the server asking Stripe about a pending payment whose events may be lost.
- **Class credit:** what a person paid for single classes, taken off the price of the series that replaces them.
- **Class price / series price:** what a training program charges for one class, and for the whole series.
- **Connected account:** an organization's own Stripe account, linked to the platform. Players' payments go to it.
- **Disconnected:** a connected account whose organization has ended its link to the platform in Stripe. Nobody can pay the organization online, and nothing can be billed to it, until an owner connects another.
- **Dispute:** a payer asking their bank to take a payment back. The organization answers it in Stripe. An open dispute has not ended yet.
- **Fake gateway:** the stand-in for Stripe in tests and on staging. It makes no network call.
- **Fee assessment:** the record that the per-player floor was charged for one roster place.
- **Fee settings:** the application fee's percentage, floor, and visibility, set on each deployment.
- **Free season / free tournament:** a season or tournament with no team price and no player price.
- **Next platform bill:** the list, on the Payments page, of billed fees waiting for the next platform bill.
- **Offline payment:** a team price, a player price, or the price of a camp or training registration, that an organizer marks as paid outside the platform. A free agent's player price can be marked before they have a team. The application fee still applies, as a **billed fee**.
- **Owner review:** the outcome of a Stripe event that the system does not apply, because only the project owner can settle it. The project owner's daily email reports it.
- **Past due:** a platform bill that is unpaid after its due date, while no payment of it is on its way.
- **Payment:** money a player, captain, or guardian pays an organization through Stripe.
- **Per-player floor:** the minimum application fee for each roster entry, $2.00.
- **Place reuse cutoff:** the date from which a removed player's paid place no longer passes to another player: the earlier of a season's start date and its **earliest published game date** (`placeReuseCutoffDate`). It never moves later.
- **Platform bill:** the monthly invoice the platform sends an organization for its billed fees. An owner pays it on Stripe.
- **Player payment / team payment:** the payment of a player price for one roster entry, or by a free agent before they have one, and of a team price by the captain.
- **Player price / team price:** what a season or tournament charges each roster entry, and each team. One with both has **split pricing**.
- **Restricted:** a connected account that could take payments and that Stripe has since stopped. Until Stripe lifts it, nobody can pay the organization online.
- **Session price:** what a camp charges each registrant in one camp session.
- **Prepaid slot:** a roster place on a season or tournament team that is paid for and that nobody has taken.
- **Price line:** the one text that says what a program costs, or "Free".
- **Price lock:** the rule that prices cannot change once someone has registered or joined the waitlist. Each camp session's price locks on its own.
- **Processed-event store:** the `stripeEvents` table, which keeps a repeated Stripe event from being applied twice.
- **Refund:** money an organization gives back to a payer from its Stripe Dashboard.
- **Registration payment:** the payment of a camp session, training series, or class price for one registration. Organizers see its state in the registrants list.
- **Shortfall:** the part of an application fee that a payment cannot carry. It becomes a billed fee.
- **Simulated payments:** how staging runs the payment screens, on the fake gateway with no money.
- **Stripe gateway:** `convex/stripe/gateway.ts`, the one place every Stripe call goes through.
- **Stripe sandbox:** an isolated Stripe test environment with its own keys, created by the project owner.
- **Unconfirmed payment:** a pending payment whose connected account is disconnected, so Stripe can't say whether it was paid. The project owner settles it from what the organizer says.

## Screens

- **Account link / account row:** the signed-in user's initials and name, in the public top bar and at the foot of the app shell's sidebar.
- **Admin area:** the pages at `/app/organizations/<slug>` where owners and admins manage an organization.
- **App shell:** the layout of the signed-in pages under `/app`, with a sidebar. Public pages use the public layout.
- **Details page / Payments page:** the admin pages for an organization's place and logo, and for its Stripe account, open disputes, next platform bill, and platform bills.
- **Find a program:** `/programs`, the public search page.
- **Get set up:** the checklist of an organization's first steps on the admin Overview.
- **Home sidebar:** the app shell's sidebar on `/app` and on pages with no sidebar of their own.
- **Landing:** opening a page at one of its sections, which scrolls to it and focuses it.
- **Management page:** the signed-in page where organizers run one league, season, tournament, camp, or training program.
- **Needs your attention:** the list on the admin Overview of what an owner or admin should act on.
- **Next season:** a league's published season that starts earliest among those that have not ended.
- **Past season:** a published season that has had seven full days since its end date (UTC-12): ended Jan 6, it is past from Jan 14. The league's management and public pages list it under **Past seasons**. It stays public, and organizers manage it as before. A draft season is never past. Nothing is stored.
- **No-access view:** what a page shows a signed-in user who may not open it.
- **Not-found view:** the page for an unknown address, with HTTP 404 on public pages.
- **Open season card:** the card on a public league page for the season whose registration is open.
- **Public layout:** the frame of every page outside `/app`: a top bar, the page, and a footer.
- **Public list page:** one numbered page of a list on a public page.
- **Public page:** a page anyone can view without signing in. Search engines index it.
- **Remove-a-filter suggestion:** a link that drops one filter when no league matches them all.
- **Server-error view:** what a public page shows, with HTTP 503, when its data cannot be read.
- **Skeleton:** the grey shapes shown in place of content that is loading.
- **Sport chips / sport view:** the links that filter an organization's page by sport, and the page they open.
- **Support contact:** the address users can write to for help.

## Installed app and offline

See [ADR 0013](decisions/0013-pwa-stack.md).

- **Controlled page:** a page a service worker controls. A hard reload leaves a page uncontrolled until its next normal load.
- **Install (installed app):** adding the app to a device's home screen.
- **Maskable icon:** the app icon variant an Android launcher can crop to any shape.
- **New-version prompt:** the card that says a new version is ready. The **unrecoverable message** is its other state.
- **Not-saved view:** what a page shows offline when it has nothing to show.
- **Notifications page:** `/app/notifications`, where a user turns push notifications on or off for a device.
- **Offline line:** the one line that replaces a skeleton in a section that cannot load offline.
- **Offline note:** the message shown while there is no usable connection. The app is **unreachable** when the site answers and Convex does not.
- **Push notification:** a message sent to a user's device, shown even when the app is closed.
- **Push subscription:** one browser's permission and address for push notifications.
- **PWA (progressive web app):** a web app that can be installed, works offline, and can receive push notifications.
- **Saved copy:** the last result of a public query, kept on the device for offline use. The **saved-copy note** says when it was saved.
- **Service worker:** the browser script that keeps the app's files and receives push notifications.
- **Test notification:** the push notification a user sends to their own devices.
- **VAPID keys:** the key pair that identifies the platform to browsers' push services.
- **Web app manifest:** the file that gives the installed app its name, icons, and colours.

## Data and backend

- **Convex adapter:** the wrapper through which Angular services read and write Convex. Components never call the Convex client.
- **Deployment (Convex):** one Convex backend: the local e2e backend, a developer's, staging, or production.
- **Internal function / public function:** a Convex function only the backend can call, and one clients can call, which must validate and authorize.
- **Search text:** a program's searchable words, kept on its `programs` row by the tenant writers.
- **Sport location row (`sportLocations`):** one row per organization, sport, and location, which counts the leagues there.
- **Tenant:** an organization as the access boundary. In tests, a seeded organization with its data.
- **Tenant writers:** `convex/lib/tenantWrites.ts`, the only code that writes organizations, locations, and programs, so their counts and copies stay correct.

## Rendering

See [Angular conventions, Rendering](conventions/angular.md#rendering).

- **Client route / prerender route / server route:** a route rendered in the browser (such as `/app` and the sign-in, sign-up, and link pages), at build time, or at request time.
- **Client shell:** the empty HTML page the server sends for a client route.
- **Edge function:** the Netlify function that runs the server entry for requests no static file answers.
- **Hydration:** the browser taking over server-rendered HTML without rendering it again.
- **Initial bundle:** the files every first visit downloads. `angular.json` sets its size limit.
- **Raw server HTML:** what a route returns without JavaScript, as crawlers see it.
- **Server entry:** `src/server.ts`, which uses Web APIs only and never reads the environment.
- **Signed-in app:** everything under `/app`.

## Development process

The process is in [dev cycle](process/dev-cycle.md) and [CI](process/ci.md).

- **Accepted technology:** a package, service, or tool named in an Accepted ADR on `main`.
- **ADR (architecture decision record):** a file in `docs/decisions/` that records a decision and its options.
- **Axe helper:** `expectAccessible(page)`, the accessibility scan, **Tab walk** (the keyboard check), and reflow check of a page.
- **Browser specs:** component tests named `*.browser.spec.ts` that run in Chromium.
- **Demo account / demo data:** the logins and fictional organizations on staging. The **demo seed** (`seed:demo`) creates them.
- **Design tokens:** the shared colours, radius, and font in `src/styles/tokens.css`.
- **E2E tests:** Playwright tests of whole user journeys in a real browser.
- **Frontier:** the `status:ready` issues with nothing open in `Blocked by`.
- **Gate:** an approval only the project owner gives: `gate:technology` or `gate:production`. A **gate PR** carries its proposal.
- **`IS_TEST`:** the variable that turns on test-only functions. Set only on the local e2e backend.
- **Mockup:** a static HTML page in `design/mockups/` that shows a screen's states.
- **Orchestrator, planner, implementer, reviewer:** the main session, and the three agents it sends work to.
- **Owner-merge scope:** the PRs only the project owner merges: gate PRs, and changes to secrets or security policy.
- **`PREVIEW_ORIGIN_PATTERN`:** the pattern of the staging addresses the backend trusts, from `convex/lib/previewOrigin.ts`.
- **Production:** the live environment real users use.
- **Project owner:** the person who runs the project and approves gates. Process docs and records of decisions say "the owner" for short.
- **Proof:** tests that pass with a PR's change and fail without it, run by the `proof` check.
- **Service worker kill switch:** the build option that, when removed, makes every installed app drop its service worker.
- **Slice:** one issue that covers one user-visible behaviour end to end, small enough for one PR.
- **Staging:** the public test site built from `main`, reset to the demo data on every merge.
- **System (the system):** how every agent refers to itself, never "I" or "we".
