# Development cycle

How work moves from a requirement to production. GitHub is the single record of state: every unit of work is an issue, every change is a PR, and labels say where each issue stands.

Three rules set the pace:

1. **A PR is accepted on proof.** The proof is a test that fails without the change and passes with it, run by CI on the PR's head ([Proof](#5-proof)). An agent's statement that it tested something is not proof.
2. **A machine check runs once.** CI runs the checks. No agent repeats a check that CI runs on the same commit, and nobody re-runs a green one.
3. **Product work comes first.** Upkeep (flaky tests, test speed, CI, process) never has more than one issue in flight ([Choosing work](#choosing-work)).

In Claude Code, the main session orchestrates the cycle with the `/dev-cycle` skill and delegates to the role agents in `.claude/agents/`. Other agents follow the same phases by hand.

## Roles

| Role          | Agent                       | Owns                                                                                                                            | Model, effort      |
| ------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| Orchestrator  | main session (`/dev-cycle`) | Picks the next issue, dispatches, moves labels, merges, reports                                                                 | session's own      |
| Planner       | `planner`                   | Turns a requirement into sliced issues; drafts ADRs                                                                             | `opus`, `high`     |
| Plan reviewer | `plan-reviewer`             | Challenges a [high-risk](#2-plan-review) issue before code is written                                                           | `opus`, `high`     |
| Designer      | `designer`                  | Builds an HTML mockup when the owner asks for one                                                                               | `opus`, `high`     |
| Implementer   | `implementer`               | Writes the code and the proving tests, opens the PR, gets it green                                                              | `sonnet`, `high`   |
| PR reviewer   | `pr-reviewer`               | Reads the diff, judges the proof, probes edge cases                                                                             | `opus`, `high`     |
| Deployer      | `deployer`                  | Prepares and verifies releases                                                                                                  | `sonnet`, `medium` |
| Owner         | the human                   | Merges gate PRs and changes to secrets or security policy ([Who merges](#who-merges)); reviews UI on staging; answers questions |                    |

### Model and effort

The table shows each agent's frontmatter. The orchestrator overrides it per dispatch: `opus`/`high` for an implementer on auth, payments, permissions, or server rendering; `sonnet`/`medium` for a docs change or a dependency bump, in any role; `fable`/`xhigh` only for the last fix round on [high-risk](#2-plan-review) work.

## Issue state machine

Each open issue carries exactly one `status:` label, and the orchestrator owns every transition.

```
status:planning ─┬─► status:plan-review ─┬─► status:needs-approval ─► status:ready
                 └───────────────────────┴─► status:ready
status:ready ─► status:in-progress ─► status:in-review ─► (merged, issue closed)
any state ─► status:blocked  (question for the owner; returns to the prior state once answered)
```

## Labels

- **Status:** `status:planning`, `status:plan-review`, `status:needs-approval`, `status:ready`, `status:in-progress`, `status:in-review`, `status:blocked`
- **Type:** `type:feature`, `type:bug`, `type:chore`, `type:decision` (ADR), `type:design` (mockup)
- **Gate:** `gate:technology`, `gate:production`. Applied to the issue that needs the gate and to the gate PR itself.
- **Area:** `area:frontend`, `area:backend`, `area:payments`, `area:infra`

`scripts/setup-github.sh` creates them all.

## Choosing work

The orchestrator takes `status:ready` issues with no open `Blocked by` issue in this order:

1. a red nightly run on `main`;
2. what the owner named in chat;
3. features and user-facing bugs, oldest first;
4. upkeep, one issue at a time.

**Upkeep limits.** A flaky or slow test gets one PR. If that PR does not settle it in one round, the issue records what was learned and waits. Findings outside a PR's scope become an issue only when a user would notice them.

## Phases

### 1. Plan

The planner writes issues from `.github/ISSUE_TEMPLATE/feature.yml`. Each is a vertical **slice**: one user-visible behaviour, end to end through Convex and Angular, small enough for one PR. It carries:

- a user story and acceptance criteria as checkable Given/When/Then statements, including permission, empty, and failure cases;
- for each criterion, the cheapest test that would prove it: Convex or unit first, e2e only for what needs a browser;
- a **Demo data** criterion when it changes a table, a field, or a user-visible feature ([Demo data](hosting.md#demo-data));
- gates with reasons, and `Blocked by: #n` lines.

A bug or a small change that the owner or the orchestrator can state in a few criteria needs no planner: the orchestrator writes the issue.

**Done when:** every criterion is checkable and every gate is identified.

### 2. Plan review

Only a **high-risk** issue is reviewed before code is written. High-risk means it changes one of these:

- sign-in, sessions, or who may see or do something;
- payments;
- `convex/schema.ts` or stored data;
- personal data of players, guardians, or minors.

The plan reviewer returns `APPROVE` or `CHANGES` once. The planner applies the edits and the issue is ready; there is no second round. An open disagreement about the product goes to the owner as `status:blocked`. Every other issue goes straight to `status:ready`.

### 3. Gates

If the issue has no gate labels, it moves straight to `status:ready`.

Otherwise it moves to `status:needs-approval`, and one gate PR is opened per gate:

- **`gate:technology`:** the planner writes `docs/decisions/NNNN-<slug>.md` from `docs/decisions/0000-template.md` with status `Accepted`, comparing at least two options. PR title `decision: <topic>`.

New screens and visible UI changes need no gate and no mockup (owner, 2026-10-10). When the owner asks for a mockup, the designer writes `design/mockups/<issue>-<slug>.html`, a self-contained static page showing every state (empty, loading, error, populated) at mobile and desktop widths, in an ordinary `type:design` PR titled `design: <screen>` with no gate label, which the orchestrator merges like any reviewed PR after the designer applies the owner's comments.

Gate PRs carry the `gate:*` label, link the issue, and are never merged by an agent on its own judgement (see [Who merges](#who-merges)). The owner merges to approve, or comments with changes, which the authoring agent applies. On merge, the issue moves to `status:ready`.

**ADR status.** The planner writes `Status: Accepted` in the gate PR itself. An open, unmerged PR is by definition a proposal, and merging it is the owner's acceptance, so no follow-up commit is needed to change the status after merge. If the owner rejects the decision, the PR is closed unmerged and the ADR never reaches `main`.

**Approval in chat.** The owner may approve a gate PR by telling the orchestrator in chat to merge it. The orchestrator then merges that PR and comments the owner's words on it, quoted exactly, as the record of approval. This is the only case in which an agent merges a gate PR.

**Done when:** every gate PR for the issue is merged.

### 4. Implement

The implementer works in its own worktree on branch `<type>/<issue>-<slug>`.

- Write the failing test for each criterion first, then the code.
- Build UI against the design system: `src/styles/tokens.css`, `design/mockup-kit/`, [Angular conventions](../conventions/angular.md), and [UX](../conventions/ux.md). Where an approved mockup covers the screen, match it.
- Use only accepted technology. Anything new goes back to [Gates](#3-gates).
- A production build over the 500 kB `initial` budget moves the issue to `status:blocked` with `Needs owner: the initial bundle would be <n> kB, over the 500 kB budget. Trim or raise?`.
- Update `convex/seed.ts` to match the Demo data criterion.
- A new route or source directory adds its rule in `scripts/e2e-affected.mjs`.
- While working, run only the tests of the files being changed. Before pushing, run `npm run format:check`, `npm run lint`, `npm run typecheck`, and `npm run proof`. CI runs everything else.
- Open the PR **ready for review**, not as a draft, from the PR template with `Closes #<issue>`, so CI starts at once. Then fix what CI reports.

**Done when:** `ci`, `proof`, and `own-specs` are green on the head.

### 5. Proof

`npm run proof` (`scripts/proof.mjs`) runs the PR's changed tests twice: on the PR, where they must pass, and on the merge base with only the test files taken from the PR, where at least one must fail. The workflow `Proof` runs it on every push and records the table as an annotation on the `proof` check, so it always belongs to the commit that merges:

| Result                      | Meaning                                                                                                                                                                                                    |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Proof: PASS, <n> test(s)…` | These tests tell the two versions apart. "Cannot run" beside a test means its file cannot load without the change, which is weaker than a failure                                                          |
| `Proof: not needed`         | Only docs or tests changed                                                                                                                                                                                 |
| `Proof: none, <reason>`     | The PR body says why nothing can fail without the change (a refactor, a version bump, styling). The reviewer accepts or rejects the reason. A reason added after the run needs a re-run of the `proof` job |
| `Proof: MISSING` or `FAIL`  | The PR does not merge                                                                                                                                                                                      |

A browser suite that cannot start without the change counts for nothing, and the result says so; such a change needs a unit or Convex test too.

The PR body maps each acceptance criterion to its test. For a screen, a changed e2e test covers the main path, and CI keeps its **recordings** at 360px and 1280px in the `proof-recordings` artifact of the run.

`Proof` shows that the change does what it claims. Two other checks show that it breaks nothing else: `ci` (all unit, Convex, and script tests) and `own-specs` (the browser tests of the screens it touches, [CI, Own e2e specs](ci.md#own-e2e-specs)). **Nobody dispatches the full `E2E` workflow for a PR.**

### 6. PR review

The PR reviewer starts when the PR opens, while CI runs, and reads the diff once. It asks:

1. Does each criterion's test prove that criterion, or would it pass with the feature broken?
2. What did the tests miss: wrong user, wrong league, empty data, two people at once, a repeated webhook, a lost connection?
3. Is the change correct, secure, in scope, and in line with the conventions?

For a new screen or a new kind of control the reviewer also goes through the [WCAG checklist](wcag-checklist.md).

It returns `APPROVE` or `CHANGES`. Only these block: a wrong or unproven behaviour, a security or data risk, an unapproved gate, a missing migration or demo data criterion, a broken accessibility or UX rule that a user would meet. Wording, comments, naming, and evidence format never block; the reviewer lists them under `Fix before merge`, the implementer applies them in the next push, and they need no new review.

On `CHANGES`, the implementer fixes the findings and the reviewer reads only that push. After two rounds the issue goes to `status:blocked` with a summary for the owner.

### 7. Merge

The orchestrator merges when `ci`, `proof`, and `own-specs` are `success` on the head (`skipped` and `cancelled` are not), the review is `APPROVE`, the PR has no `gate:*` label, and it is outside the [owner-merge scope](#who-merges).

1. If the branch is behind `main`, update it. The checks run again on the new head. An update without conflicts keeps the approval.
2. `gh pr merge <n> --squash --delete-branch --match-head-commit <sha>`.

A conflict goes back to the implementer, and the reviewer reads the resolution.

**Dependabot.** A bump within the accepted major merges on green checks and a review of the release notes. For `0.x` versions a minor is a major, and for `0.0.x` a patch is. A major goes through [Gates](#3-gates).

### 8. Deploy

- **Previews.** Every PR gets `https://deploy-preview-<n>--<site>.netlify.app` with its own Convex deployment `pr-<n>`, deleted when the PR closes ([hosting, Cleanup](hosting.md#cleanup)).
- **Staging.** Every merge to `main` updates `https://main--<site>.netlify.app` and resets it to the demo data ([hosting, Staging reset](hosting.md#staging-reset)). No agent step is needed. The owner reviews UI there and requests changes as new issues.
- **Production.** The deployer runs the full `E2E` workflow on the `main` SHA being released, once for Chromium and once with `webkit: true`. When both are green it opens a release PR from `main` into `production`, listing the merged PRs, schema migrations, and Stripe changes. The owner's merge approves and ships it (`gate:production`). The deployer then smoke-tests the production URL.
- **Rollback.** If the smoke tests fail, the deployer opens a `type:bug` issue with the steps, and the owner runs them: Netlify **Publish deploy** of the previous build, then a revert on `production`.

Hosting follows [ADR 0010](../decisions/0010-hosting-and-deployment.md); secrets are in [hosting, Where secrets live](hosting.md#where-secrets-live).

## Nightly run

The full e2e suite runs once a night on `main` and opens or updates the issue `Nightly e2e failed on main` when it fails ([CI](ci.md#affected-e2e-specs-and-the-nightly-run)). It is the net for a regression outside a PR's own specs. When that issue is open:

- a test that fails again on a re-run is a regression. Fixing or reverting its PR comes before other merges, except docs;
- a test that passes on a re-run is flaky and is [upkeep](#choosing-work).

When work resumes after 60 days without activity, check `gh workflow list --all` for `disabled_inactivity` and enable each such workflow.

## Who merges

The owner merges only:

- **Gate PRs** (`gate:technology`, `gate:production`), as in [Phase 3](#3-gates) and [Phase 8](#8-deploy).
- **Changes to secrets or security policy:** the secrets sections of [hosting.md](hosting.md) (Owner setup, Where secrets live), the Secrets and Approval gates sections of [AGENTS.md](../../AGENTS.md), and anything else that changes who holds a secret or who may approve what.

The owner may also tell the orchestrator in chat to merge one of these PRs; the orchestrator then merges it and comments the owner's words on it, quoted exactly, as the record of approval. Only the owner's own chat message counts; no agent's message is an approval.

Every other PR, including changes to this file, `.claude/`, the rest of `AGENTS.md`, and mockups, is merged by the orchestrator in [Phase 7](#7-merge). A PR that touches the owner-merge scope plus other files is owner-merged as a whole; its body says `Needs owner: merge`.

## Reporting to the owner

The orchestrator reports **per milestone**: a feature live on staging (with its link), a release, or a set of issues that finished together. It reports **immediately** only when the owner must act: a gate PR, an owner-merge PR, a `status:blocked` question with a recommendation, or a budget or access problem. Each report follows [AGENTS.md, Writing on GitHub](../../AGENTS.md#writing-on-github).

## Parallel work

Independent issues run at once, each in its own worktree. Issues that change `convex/schema.ts` or shared design tokens run one at a time. No new issue starts while 5 or more PRs are open, not counting Dependabot PRs and PRs that wait on the owner.

### Local processes

Sessions share one machine, and default ports (`ng serve` 4200, Convex local backend 3210) are shared between them. An agent that starts a local process (dev server, SSR server, Convex local backend):

1. Records the PID it started (`$!`), which is often a wrapper (`npm start`, `npx convex dev`) whose child holds the port.
2. Once the server is up, records the port it actually used (which may differ from the default when that port is busy) and the PID listening on it: `lsof -nP -t -iTCP:<port> -sTCP:LISTEN`. It records a listening PID only if it is the started PID or a descendant of it: walk up with `ps -o ppid= -p <pid>` until the started PID is reached (accept) or PID 1 (reject). It does this while the wrapper is still running, because an orphaned child is reparented to PID 1.
3. Stops each recorded listening PID first, then the started PID, before reporting.
4. Confirms all are gone: `kill -0 <pid>` fails for each recorded PID, and the `lsof` line above lists none of them.
5. If a PID it did not record holds the port, leaves it running and mentions it in the report.

It never stops a process the system did not start, whether by name (`pkill`, `killall`) or by a PID found with `lsof`.

Local e2e runs (`npm run e2e`, `e2e:own`, `e2e:affected`, `e2e:screenshots`, and `proof`) also share one machine-wide lock, a file at `~/.cache/omni-league/e2e.lock` that holds the PID of the run in progress. A second run waits and prints that PID, a lock whose process is gone is taken over (a PID reused by another process keeps the lock held until that process ends), and CI (a truthy `CI`) and runs against `E2E_BASE_URL` skip it; nobody deletes the file by hand.

### Cloud sessions

A cloud session runs the browser tests itself: `npm run e2e:own` and `npm run proof` work there. The Convex CLI's downloads go through `scripts/convex-cli-proxy.mjs`, and Playwright uses the session's own Chromium. The session needs the Node version in `package.json` `devEngines`, from `nodejs.org`.

## Escalation

When a decision belongs to the owner (an ambiguous requirement, a gate, a loop that hits its cap), the issue moves to `status:blocked` with the question, the options, and a recommendation, and the orchestrator relays it in chat. Agents do not guess at product requirements. A Dependabot PR that breaks the bundle budget has no issue, so the question goes on the PR.

## Changing this process

This file is the single source of truth for the cycle. Agent files and the skill link to it instead of repeating it. Changes go through a normal PR.
