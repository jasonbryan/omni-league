# Product requirements

Source of truth for what the product must do. The planner turns these into GitHub issues; update this file when the owner adds or changes a requirement.

## Product

A web application for running sports leagues. Organizers set up leagues, teams, schedules, and payments; players register, pay, and follow their games.

## Sports (initial)

- Beach volleyball
- Soccer
- Softball

Sport-specific rules (scoring, team size, standings) must be configurable per sport so more sports can be added without restructuring.

## Organizations and public registration

Leagues belong to an organization.

- Public pages are needed at launch: visitors can view an organization's leagues on public pages, and users can register for those leagues from them (owner's words, [relayed on #5](https://github.com/jasonbryan/omni-league/issues/5#issuecomment-6049202887): "users will need to be able to register to organizations leagues").
- Public pages should be indexed by search engines and show link previews when shared (owner follow-up answer, [relayed on #5](https://github.com/jasonbryan/omni-league/issues/5#issuecomment-6049202887)).
- An organization can have multiple locations where its leagues are held (owner answer on #5).
- **Draft, then publish.** Leagues and seasons stay off public pages until an organizer publishes them (owner answer, 2026-10-09, chat: "Yes, draft then publish"). Until then they are drafts, which the organization's staff see in the signed-in app.

## Organizations and staff

Owner answers, 2026-10-09 (chat), with the roles as changed on 2026-12-29 (chat): "Id like to change the permission and roles a bit. there should be Owner, admin, coach for camps (allow more than one for camps and training), then something for individual or multiple camp and tournament, season, training specific management".

- An organization has four staff roles:
  - **Owners** manage everything in the organization. Only they connect Stripe, pay the platform bill, and add or change owners and admins (owner decision, 2026-12-29, on [#1228](https://github.com/jasonbryan/omni-league/issues/1228): "Payments setup, bills, owners and admins").
  - **Admins** manage everything else, and invite and change managers. They see a platform bill's amount and due date, and are told to ask an owner to pay it.
  - **Managers** run the specific leagues, tournaments, camps, and training programs they are assigned to.
    - A league's manager runs all its seasons, and those added later. Nobody is given a single season (owner, 2026-12-30, chat: "you shouldn't be able to manage specific seasons only the entire, league, tournament, camp" and "and training").
  - **Coaches** see the camps and training programs they coach, and change nothing (owner decision, 2026-12-29, on [#1226](https://github.com/jasonbryan/omni-league/issues/1226): "See the schedule and who signed up").
    - They see the program, drafts included, with its sessions or classes, and who is registered and waiting: the name, a minor's guardian's name and email address, and when they registered. They see no prices or payments, and no other email address (owner, 2027-01-01, chat: "showing the guardians email is fine").
    - An owner or admin gives a coach access by email address, on the page of the camp or training program. Someone on the staff has it at once. Someone with a pending staff invite gets the program added to that invite. Anyone else is invited to the staff, with a link that the owner or admin sends. A coach with no address is only a name on the public page.
    - Removing a coach ends that access or invite. Someone who manages and coaches nothing else then leaves the staff, or their invite is revoked. A training program keeps at least one coach, so its last coach can lose the access and keep the name.
    - A coach may also manage the same camp or training program, or only coach it while someone else manages it (owner, 2026-12-29, chat). Someone who does both has a manager's rights, and each role is given and removed on its own.
- **Leaving the staff.** An owner removes anyone else from the staff, and an admin removes managers and coaches. Access ends at once, in every league and program. The name of a coach stays on the public page of what they coach, without access. To bring someone back, an owner or admin invites them again.
- **An organization keeps an owner.** Nobody changes their own role or removes themselves. When the last owner's account is deleted, its oldest admin becomes the owner. With no admin either, the project owner appoints one ([hosting](../process/hosting.md#an-organization-without-an-owner)).
- **Organizer** means whoever may run a program: an owner, an admin, or a manager of it.
- One person can belong to several organizations, with a role in each.
- **Any signed-in user may create an organization** and becomes its first owner (owner answer, 2026-10-09, chat: "Any signed-in user"), within the limits in [Payments, Platform bill limits](#platform-bill-limits).
- **The organization is the access boundary for staff.** Staff see and change only their own organization's data. A manager is further limited to what is assigned to them, and a coach to what they coach.

## Accounts, players, and guardians

Owner answers, 2026-10-09 (chat), as corrected the same day: "I would like a correction, invites dont require accounts but to actually sign up you need an account."

- **Invites need no account.** A captain or organizer can invite anyone by email, whether or not that person has an account.
- **Joining needs an account.** To accept an invite, a coach's included, join a team, or register, the person signs up for an account (or signs in). Adult rostered players therefore always have accounts.
- **A pending invite is not a roster entry.** The invited person is on the roster only after accepting.
- **Minors** are always roster entries, or camp and training registrants, under a guardian, with no account.
- **Guardian** (owner, chat, 2026-10-10: "As proposed", answering [#139](https://github.com/jasonbryan/omni-league/issues/139#issuecomment-6098208263)): an adult account holder who adds and manages a minor's roster entry, or registers a minor for a camp or training (see Program types), and may also play.
  - A captain invites the guardian's email; on accepting, the guardian joins the roster, adds a minor, or both.
  - A guardian saves their minors on their account, in Account settings, up to 20 (owner, chat, 2027-01-01: "[I] want minors as something users can add to their account and not used as free form text."). A minor's roster entry, and a camp or training registration for a minor, is for one of them, saved first when new; the guardian's rename shows on all of them, and removing the minor from the account leaves them as they are. An organizer's rename changes one roster entry only, until the guardian's next rename.
  - Only the minor's display name is stored.
  - Opponents see a minor's first name and last initial.

## Seasons

A league runs repeated **seasons** (owner answer, 2026-10-09). Registration, teams, the schedule, standings, and fees belong to a season.

**Time settings belong to the season** (owner decision, 2026-11-04, chat, quoted exactly: "anything time related should be part of the Seasons, that includes days of the week games are played"). Dates, deadlines, the days of the week games are played, and game times are set on each season, never on the league. A league name may mention a day, such as Sunday Coed 4s, but the league stores no day or time.

Owner answers, 2026-10-10 (chat):

- **Registration deadline** ("Organizer sets a date"): each season has a registration deadline set by an organizer. Registration also closes when the season starts.
- **Limits:** a season can have a maximum number of teams and a maximum roster size, which is at or above the sport format's minimum roster size.
- **Waitlist:** when a season is full, new teams go on its waitlist, and an organizer promotes teams from it.
- **One team per season** ("No" to playing on two teams): a person is on at most one team in a season, and a rostered player cannot also be a free agent in that season.

Owner decision, 2026-10-27 (chat, "Sounds good", accepting option A of leagues vs seasons):

- **League → Season stays,** as in TeamSnap. The league is the lasting thing players know by name, such as Sunday Coed 4s. A season is **one run of the league**, such as Fall 2027, with its own dates, registration, teams, schedule, and standings. The wording on every screen says so (#324).
- **Public pages lead with what's open now:** the season with registration open and the way to register come first, as in "Sunday Coed 4s · Fall 2027 · Registration open · Register" (#245, #246, #325).
- **Registration stays part of each season:** team registration, joining a team, and free agent registration (see Registration), at the season's team and player prices (#288).

Owner decision, 2026-10-10 (merging the mockup PR #151, which accepted #142's proposal):

- **Public team names:** visitors see the names of a season's registered teams on its public page. Rosters stay visible only to the teams in the season and its organizers.

## Registration

Three ways to take part, all needed (owner answer, 2026-10-09):

1. **Team registration:** a captain registers a whole team.
2. **Free agent:** an individual registers alone, and an organizer places them on a team. In a season with a player price they pay it as they register (see Prices, places, and publishing).
3. **Join a team:** a person joins an existing team, for example through an invite.

Every way ends with the person signed in to an account (see Accounts).

## Schedule, scores, and standings

Owner answers, 2026-10-09 (chat):

- Organizers build and publish the schedule.
- Captains report scores. Organizers can confirm or correct them.
- **Standings defaults** (owner decision, 2026-10-28, chat, quoted exactly: "1A 2Organizer chooses either 3A 4A"; "1A" answers #347): the per-sport defaults below, forfeit scores included, ship as configuration. The owner may change them later without restructuring.

| Sport            | Ranking                                         | Tiebreakers, in order                                                    | Forfeit            |
| ---------------- | ----------------------------------------------- | ------------------------------------------------------------------------ | ------------------ |
| Beach volleyball | Match win percentage                            | Head-to-head, set win percentage, point differential                     | Straight-sets loss |
| Soccer           | Points: 3 for a win, 1 for a draw, 0 for a loss | Goal difference, goals scored, head-to-head                              | 3–0 loss           |
| Softball         | Win percentage (a tie counts as half a win)     | Head-to-head, run differential capped at 7 per game, fewest runs allowed | 7–0 loss           |

Results keep **per-player stat lines**, not only team scores, so that the planned Player Pro tier (see Future) can be added without restructuring.

**Generated round robin** (defaults, on [#1193](https://github.com/jasonbryan/omni-league/issues/1193); the owner can change them):

- Organizers can generate a season's round robin from its game days and start times as draft games. Existing games stay and count, so generating again adds only the missing ones.
- All or nothing: when the games don't fit, none are made.
- One game a day for each team. The limit rises, one at a time, only when the games don't fit otherwise.
- Start times are shared among the teams as evenly as each day's games allow. Earlier times fill first, so when one time holds all of a day's games, they are all at the first time.
- Every team of the season is included, confirmed or not, unless the organizer leaves it out.
- Games at the same time starts at 1, for each location.
- Each pair plays once, or up to 4 times.
- No home and away balance.

**Stat lines of league games** (default, on [#1069](https://github.com/jasonbryan/omni-league/issues/1069); the owner can change it):

- A stat line means that the player played. Beach volleyball records aces, kills, blocks, and digs; soccer records goals, assists, and saves; softball records at bats, hits, runs, and RBIs.
- A team's captain enters its lines, only for active players and only once the game has a result that is not a forfeit. Organizers can enter and correct both teams' lines.
- They lock for the captain 7 days after the result is entered or corrected. For organizers they lock once the season has ended, or with the captain's 7 days if that is later.
- Everyone on a team in the season and its organizers can see them. A minor's full name shows only to their own team and the organizers.

## Payments

Owner answers, 2026-10-09 (chat):

- Each organization connects its own Stripe account (**Stripe Connect**). Players pay the organization.
- The platform takes an **application fee** on those payments.

### Application fee cannot be avoided

Owner's words: "I know of some systems and orgs that will try to cheat the system by having only one person sign up to reduce my cut (application cut). I want to prevent that, so what ever method would prevent that then do that."

**Requirement:** the application fee cannot be avoided by under-registering players.

**Fee amount: greater of a percentage or a per-player floor.** The owner asked on [PR #74](https://github.com/jasonbryan/omni-league/pull/74#issuecomment-6085088864) whether an organization could still claim one player when two or more play. Owner decision, 2026-10-09 (chat): "Hybrid: % of payment, per-player floor".

- The application fee on each registration payment is the **greater of** a percentage of that payment and a **per-player floor** for every roster entry the payment pays for.
- Where no payment carries the fee (free seasons, offline payments), the floor still applies to every roster entry (see below).
- The percentage depends on the money paid, not on how many players are listed, so listing fewer players does not lower it.

**Fee values** (owner decision, 2026-12-07, [on #1025](https://github.com/jasonbryan/omni-league/issues/1025#issuecomment-7491801443): "looks good", accepting each recommended answer):

- **Percentage:** 5% of each registration payment (was Open 2).
- **Per-player floor:** $2.00 per roster entry (was Open 3).
- **Absorbed by the organization** (was Open 4). Checkout charges the organization's price, and the fee comes out of it. The payer sees no separate fee line.
- **Kept on refunds and lost disputes** (was Open 5). The platform returns no application fee when a payment is refunded or a dispute is lost.
- Each season copies the percentage and the floor when it is published, so a later change affects only seasons published after it. The owner sets these values on production at the release; other deployments keep their test values.

**Mechanism** (owner answer, 2026-10-09, chat: "Confirm as proposed"; kept with the hybrid decision):

1. **Per rostered player.** The per-player floor is assessed for every roster entry in a season, whatever the organization's pricing (team fee, per-player fee, or a split). A pending invite is not charged; the floor applies once the invite is accepted.
2. **Everyone who plays is rostered.** Only rostered players can appear in score reports and stat lines.
3. **Minimum roster size per sport format,** set in the sport configuration: the number of players on the field (beach volleyball 2, 4, or 6; soccer 5, 7, or 11; softball 10). An organization may raise it but not lower it. It must be met by rostered players (accepted adults and guardian-managed minors), not by pending invites.
4. **A team is confirmed only when** its roster meets the minimum and the fee for every roster entry is paid. A team payment's floor counts the larger of the roster size and the minimum. In a season with a team price, the team price must also be paid through Checkout, or the team marked paid offline; until then the team reads "Team price due". In a season with both a team price and a player price, every roster entry's player price must also be paid through Checkout, or the entry marked paid offline (owner decision, 2026-12-07, [on #1025](https://github.com/jasonbryan/omni-league/issues/1025#issuecomment-7491801443)).
5. **Late additions pay.** A player added after the team has paid is not active (cannot appear in score reports) until the fee for that roster entry is paid.
6. **Rosters are visible to opponents.** The teams in a season can see each other's rosters, so a player who is not listed is noticed.
7. **Only confirmed teams play** (owner decision, 2026-12-07, [on #1025](https://github.com/jasonbryan/omni-league/issues/1025#issuecomment-7491801443)). A league schedule and its score reports take confirmed teams only. An organizer who takes a team's money in cash marks the team paid offline, which bills the fee, and the team is confirmed at once. In a season with a player price, a roster entry nobody pays for keeps its team unconfirmed, and so off the schedule, until the entry is paid, marked paid offline, or removed. No other rule applies to unpaid entries. The same holds in a tournament (owner decision, 2026-12-27, [on #1155](https://github.com/jasonbryan/omni-league/issues/1155): "Yes, only confirmed teams play"): only confirmed teams go into its pools and bracket. A team that stops being confirmed after its games are made keeps them and their results, and does not go on to the bracket until it is confirmed again.

**Trade-offs:** captains must collect accepts and payments before the team is confirmed and plays; late additions add a checkout step; small fees on a late addition may cost the organization a Stripe processing fee; one unpaid player keeps the whole team off the schedule until the captain or an organizer acts.

### Prices, places, and publishing

Owner decision, 2026-12-07, [on #1025](https://github.com/jasonbryan/omni-league/issues/1025#issuecomment-7491801443):

- **Stripe before publishing.** An organization's connected account must be active, able to take payments, before the organization publishes a season, tournament, camp, or training program. Publishing is refused until then, so every organization can be billed.
- **Prices lock at the first registration.** Once a team, a free agent, or a waitlist entry has registered in a published season, the season's team and player prices cannot change. Until then an organizer can change them.
- **An unpaid registration keeps its place.** Where a season, tournament, camp session, or training class has a limit, a team or registrant that has not paid keeps its place and shows "Payment due". Organizers see it on their management page.
- **A free agent pays before they have a team** (owner decision, 2026-12-27, on [#1034](https://github.com/jasonbryan/omni-league/issues/1034)). In a season with a player price, a free agent pays it when they register, and the organization must refund anyone it never places. Defaults the owner can change: an organizer can place only a free agent who has paid, and one taken off a team keeps what they paid for their next team.
- **Organizers see which free agents to refund** (default, on [#1164](https://github.com/jasonbryan/omni-league/issues/1164); the owner can change it). Once registration closes, the season page lists what the organization owes each paid free agent with no team. One who is taken off a team after the season starts is listed like the others, and the organizer decides about a refund (default, which the owner can change). Their Home page promises none and says to ask the organizer. Someone never placed is still promised a refund, before and after the start. The organization refunds in its own Stripe Dashboard, or by hand for one marked paid offline.
- **A series costs less after paid classes** (owner decision, 2026-12-27, on [#1047](https://github.com/jasonbryan/omni-league/issues/1047): "Series price minus classes already paid"). When a person moves from single training classes to the whole series, what they paid for the replaced classes comes off the series price, never below $0.

### Free seasons and offline payments

Owner answer, 2026-10-09 (chat): "Yes, org is invoiced."

- The per-player floor applies to every roster entry in a free (zero-price) season.
- An organizer may mark a roster entry as paid outside the platform (an **offline payment**). The fee still applies to that roster entry.
- The floor also applies to every registration for a camp session, a training series, or a class with no price. When a participant moves from single classes to the series, a floor already billed or paid for a class is not charged again.
- When no player payment carries the fee, the platform bills the organization's connected account for it.
- **An offline mark cannot be undone** (owner decision, 2026-12-07, [on #1025](https://github.com/jasonbryan/omni-league/issues/1025#issuecomment-7491801443)). Before the organizer marks a team or a player paid offline, the confirmation names the team or player and the fee, and says it cannot be undone. The fee stays on the platform bill, the same fee an online payment would have carried.
- **A camp or training registrant can be marked paid offline too** (owner decision, 2026-12-27, on [#1163](https://github.com/jasonbryan/omni-league/issues/1163): "Yes, and bill the fee"). The same rules apply: the mark is final, and the organization is billed the fee once. A class marked paid offline comes off the series price as a class paid online does.
- **A free agent can be marked paid offline before they have a team** (default, on [#1162](https://github.com/jasonbryan/omni-league/issues/1162); the owner can change it). The same rules apply, and the mark goes with them to each team they are placed on, with no second fee.
- **A past-due platform bill pauses what would add to the next one** (ADR 0012, #1040): joins, places, camp and training registrations, and offline marks that would add a billed fee, and publishing a season or a tournament. Player Checkout payments go on. The pause ends as soon as the bill is paid or voided. For an uncollectible bill, the owner can also end it.
- **A disconnected Stripe account pauses the same actions** (ADR 0012, #1160). Player Checkout payments stop too. The fees owed so far are billed at once. Both start again once an owner has connected an account that can take payments.
- **A voided platform bill is forgiven** (owner decision, 2026-12-27, on #1040): when the owner voids a platform bill in Stripe, its fees are forgiven and never billed again.

**Residual gap:** the platform cannot see who turns up in person or money paid outside the platform. An organization that both lists fewer players than play and takes their money outside the platform still pays less. The minimum roster size, rostered-only scores and stat lines, and visible rosters limit this. Beyond that it is a terms-of-service matter for the owner.

How the fee is collected and calculated (Connect account type, charge type, the greater-of calculation, and how the organization's connected account is billed when no player payment carries the fee) is decided in [ADR 0012](../decisions/0012-stripe-connect.md) (#57).

### Platform bill limits

Owner decision, 2026-12-07, [on #1025](https://github.com/jasonbryan/omni-league/issues/1025#issuecomment-7491801443). These stop a user from leaving an unpaid platform bill on one organization and starting again in another:

- **Organizations and connected accounts per user:** a user may create at most 3 organizations and 3 connected accounts in any 30 days. A user who is an owner, an admin, or the creator of an organization with a past-due platform bill cannot create another organization or connected account.
- **Billed fee cap:** until an organization pays its first platform bill, an action that would add a fee to its platform bill (a free-season join, a free camp or training registration, an offline mark, or a team-only late addition) is refused when its unpaid billed fees would pass $100.00. Player Checkout payments are never refused.
- **Any paid platform bill lifts the cap,** whatever its amount.
- **No early bill:** an organization at the cap waits for its monthly platform bill. An offline mark whose fee alone passes the cap cannot be made before the first bill is paid; its players can still pay online.

### Release scope

Owner decision, 2026-12-07, [on #1025](https://github.com/jasonbryan/omni-league/issues/1025#issuecomment-7491801443) (was Open 9):

- **League registration ships with league payments.** The first production release that offers league registration waits for the league payment slices (#1026 to #1041). It no longer waits for the free agent slices, which ended with #1164.
- Tournament, camp, and training registration stays closed on production until their own payment slices and #366 ship. Tournaments opened with #366, and camps and training with #1163.

## Installable app (PWA)

Owner's words, 2026-10-09 (chat): "I would like to add that the app should be a PWA as well, so i don't have to create a separate mobile application".

The web app is also a progressive web app (**PWA**), so no separate mobile app is built. The owner chose this launch scope the same day (chat):

- **Installable.** Users can install the app to the home screen on iPhone, Android, and desktop. It has its own icon and opens in its own window, without the browser's address bar (standalone display).
- **Works on a weak signal.** The app shell and recently viewed public pages, such as schedules and standings, load offline or on poor field wifi, with a clear note that the user is offline. Changes, such as registering or reporting a score, need a connection.
- **Push notifications:** game reminders, schedule changes, and score updates. On iPhone and iPad they work only after the app is installed to the Home Screen (an Apple limit).
- **Not chosen: offline score entry.** A score cannot be entered offline to be sent later.
- **Updates apply by themselves.** Owner's words, 2026-10-27 (chat): "When a change is made and i load main it sometimes shows an offline warning. Then shortly after is says a new version is avaliable and i have to hit restart or update. This should be automatic". A new version of the app loads without a press and without losing anything the user typed: it waits while a form has unsaved input or a change is being sent, and loads when the user leaves the page.

Who receives each notification, when reminders are sent, and whether users choose per kind are open (#85). The technology is decided in the `gate:technology` proposal for #79.

## Program types

Owner's words, 2026-10-27 (chat): "Sounds good but I also want to be able to support types of programs, like leagues, tournements, camps, and training".

An organization offers **programs** of four **program types**: league, tournament, camp, and training. The owner answered the seven questions on #323 on 2026-10-28 (chat), quoted exactly: "1. A 2. B but make pools optional and allow bracket only. Double elimination in the bracket will need to be an option at some point as well. 3. B a tournament is a one time thing 4. B 5. A", then "6. a 7. a", and on question 3, "One time event". The first "3. B" was clarified by "One time event", so question 3 is resolved as option A: each tournament stands alone.

### Decided (owner, 2026-10-28)

- **Order:** tournaments ship after leagues (question 1).
- **Tournaments** (questions 2 and 3):
  - A tournament is a one-time event with its own page. Running it again means copying it into a new tournament.
  - Its structure is either a bracket only, or pools and then a bracket.
  - Brackets are single elimination first. Double elimination becomes an option later.
- **Camps and training, minors** (question 4): guardians register their saved minors from the start. Only the minor's display name is stored, with the guardian's confirmation that the minor fits the age range. No birth date is stored. Adults register themselves where the ages allow.
- **Training** (question 5): classes only at first. People register for a weekly series, or for a single class where the organizer allows it. There are no bookable private lessons.
- **Grand final** (owner, 2026-10-28, "2Organizer chooses either" in "1A 2Organizer chooses either 3A 4A", on #349): in a double-elimination bracket, the organizer chooses per tournament between a deciding second game if the losers' bracket team wins the first, and a single game.
- **Waitlists** (owner, 2026-10-28, "3A" in the same answer, on #323): full camp sessions and training classes take a waitlist, as full seasons do.
- **Staff** (owner, 2026-10-28, "4A" in the same answer, on #323): an owner or admin can assign managers to tournaments, camps, and training, with the same rights as for a league, including publish.
- **Search** (question 6): one "Find a program" search with type chips. `/leagues` keeps working as the league view. "Program" appears only in the admin area and the search; elsewhere the type names are used.
- **Application fee** (question 7): the same rule as seasons. Each tournament roster entry, and each camp or training registrant, counts as one roster entry. Free and offline registrations go on the platform bill (#366).

### Model

- A program has a name, a slug unique within the organization across all types, a sport, a division where the type uses one, its locations, and draft or published status.
- **Today's league is the league type.** A program record sits above each league, one to one. Leagues keep their slugs, URLs (`/organizations/<org>/leagues/<league>`), seasons, and data, so nothing built so far changes.
- Each type adds its own part: a league's seasons, a tournament's teams and games, a camp's sessions, or a training program's classes.
- Comparable products split this up in different ways. TeamSnap nests program, season, division, and team, with registration per season ([TeamSnap](https://info.teamsnap.com/youth-sports-registration-software.html)). LeagueApps lists camps, clubs, leagues, and tournaments as program types ([LeagueApps](https://leagueapps.com/)). Playpass sells leagues, tournaments, and clubs, plus bookings with a capacity per slot ([Playpass](https://playpass.com/)).
- **Rejected alternative:** adding a `type` field to the `leagues` table. A camp has no format, minimum roster size, or standings, so the league fields would sit empty. A camp would also be called a "league" in code, the glossary, and URLs.

| Type       | People register for                                  | Who registers                                       | Structure                                                                                      | Results                            |
| ---------- | ---------------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------- |
| League     | A season, one run of the league                      | Teams (captain), people joining a team, free agents | Repeating seasons; teams; a schedule of games                                                  | Standings                          |
| Tournament | The tournament, a one-time event of one or more days | Teams (captain) and people joining a team           | A bracket, optionally after pools; maximum teams                                               | Pool standings and bracket results |
| Camp       | A session with dates, for example June 8 to 12       | Adults where the ages allow; guardians for minors   | Sessions, each with places and a deadline; an age range on the camp; up to 10 coaches, or none | None                               |
| Training   | The weekly series, or one class where allowed        | Adults where the ages allow; guardians for minors   | Classes from a weekly pattern, each with places; one to 10 coaches                             | None at first                      |

Every type shares:

- the organization, its staff, and its access boundary. A manager can be assigned any program, with the same rights as for a league, including publish (#338). A coach sees the camps and training programs they coach;
- locations, draft then publish, and a public page that leads with what's open now;
- registration: an account, a deadline, a capacity, and a waitlist when full (#341, #358, #365, #368);
- payments through Stripe Connect, with the application fee. Prices and checkout for each type follow the league checkout slices;
- public listing on the organization page and in Find a program;
- offline saved copies of public pages, and demo data for each type.

### Sequence

Slices are listed on #323. Leagues stay unaffected throughout.

1. **Leagues first:** the public-site milestone (#240 to #262) and season registration (#129 to #145, #288).
2. **The program record** above leagues, with no visible change (#333, then #334).
3. **Tournaments:**
   - create, publish, and list (#335 to #337); staff (#338, then #381); copying (#339)
   - registration (#340, #370), editing details (#369), and the waitlist (#341)
   - the bracket only (#342 to #345)
   - pools and a bracket (#346, #347, #371, #348)
   - double elimination later (#349, #376)
4. **Find a program:** search text (#374), the search (#350), links from every page (#351), and the old league search retired in two later releases (#375, then #383).
5. **Camps:** #352 to #354, the organization page (#372), search (#373), registration (#355 to #357), places (#382), and the waitlist (#358).
6. **Training:** #359 to #364, the waitlists (#365, #368), registrations in `/app` (#367), and billing for camps and training (#366).

## Future (out of scope)

- **Player Pro:** a planned paid subscription for players to track their personal stats across leagues (owner direction, 2026-10-07). Out of scope until the owner raises it; it is why results keep per-player stat lines.

## Platform requirements

- Frontend: newest Angular and its current API features.
- Backend: Convex.
- Payments: Stripe.
- Version control, issues, and PRs: GitHub.
- Installable progressive web app, instead of a separate mobile app (see Installable app (PWA)).

## Constraints

Owner answers. ADRs that apply them go through `gate:technology`; only `Accepted` ADRs in `docs/decisions/` are decided.

- **Sign-in (#7):** email + password, plus Google, at launch. Email one-time codes are dropped for now. Email verification and password-reset emails are added before the first production release ([owner decision, relayed on #7](https://github.com/jasonbryan/omni-league/issues/7#issuecomment-6049577799)).
- **Auth budget (#7):** the auth provider's free tier at launch.
- **Accounts (#7):** adults only at launch. Minors appear as roster entries managed by a guardian or organizer, or as camp and training registrants under a guardian. Adults need an account to join a team or register (see Accounts, players, and guardians).
- **Hosting budget (#9):** up to about $25/month for hosting and Convex combined; the terms of both the host and the Convex plan must allow commercial use.
- **Previews:** pull requests get no preview deployment (owner, 2026-12-26, replacing #9). The owner reviews on staging.
- **Domain (#9):** the host's default domain until the first production release.
- **Staging (#15):** the deploy of the `main` branch at https://main--charming-longma-28c00d.netlify.app ([ADR 0010](../decisions/0010-hosting-and-deployment.md)).
- **Domain (#7):** bought before the first production release; needed for verification and password-reset emails. No project-owned sending domain is needed during development.

## Open

Questions still open for the owner. The planner records them as `status:blocked` issues or in the PR that raises them, rather than inventing requirements. Answered items are removed and the rest keep their numbers, so references to them stay valid.

6. **Push notifications (#85):** who receives each kind, when game reminders are sent, and whether users choose per kind.
7. **Invite email:** whether the platform emails team invites, or the captain sends the link (#131).
8. **Free agents:** what a free agent tells the organizer (position, skill, availability), and whether free agents and waitlisted teams can withdraw (#133, #145).

<!-- A new list after a gap, so Markdown and Prettier keep the item's number. -->

10. **Registration deadline scope:** whether the deadline also stops accepting invites and organizer placement, or only new teams and free agents (#132, #135).

Features beyond the above are not yet specified.
