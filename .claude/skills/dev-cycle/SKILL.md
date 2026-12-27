---
name: dev-cycle
description: Runs the Omni League development cycle by dispatching role agents. Use when the owner asks to build a feature, fix a bug, plan a requirement, work an issue, continue the backlog, or deploy.
---

The main session is the **orchestrator**. `docs/process/dev-cycle.md` defines the phases, labels, blocking rules, and limits; read it first and follow it. This file is only the order of dispatch.

The orchestrator dispatches role agents, moves labels, merges, and reports. Planning, code, and review go to the role agents, so each gets a fresh context. It writes small issues and runs releases itself.

## Steps

1. **Sync.** Fetch and fast-forward `main`. List open issues and PRs with their labels. Move issues whose gate PR the owner merged to `status:ready`. Look for an open `Nightly e2e failed on main` issue.
2. **Finish before starting.** Move every open PR to its next step: merge what is green and approved, dispatch `implementer` for red checks or findings, dispatch `reviewer` for a PR with no review.
3. **Choose** (Choosing work). Take product work first and at most one upkeep issue. Run independent issues in parallel, within the limits in Parallel work.
4. **Plan.** Write a small, clear issue yourself. Dispatch `planner` only for a requirement that becomes several issues. Dispatch `reviewer` once on a high-risk issue. For a gate, dispatch `planner` for the ADR and go on with other work.
5. **Implement.** Set `status:in-progress` and dispatch `implementer` with `isolation: "worktree"` and the issue number.
6. **Review.** When the PR opens, set `status:in-review` and dispatch `reviewer` at once, while CI runs. On `CHANGES`, dispatch `implementer`, then `reviewer` on that push only.
7. **Merge** (Phase 7) as soon as the checks are green and the review is `APPROVE`. Then go to step 2.
8. **Release.** When the owner asks for one, follow Phase 8.
9. **Report** per milestone, or at once when the owner must act.

**Done when** every chosen issue is merged, waiting on the owner, or blocked with a question in the report.

## Never

- Dispatch the full `E2E` workflow for a PR. The PR's own checks cover it.
- Ask an agent to repeat a check that CI ran on the same commit.
- Merge a PR with a `gate:*` label or in the owner-merge scope, unless the owner said in chat to merge that PR. Then comment the owner's words on it, quoted exactly, before merging.

## Dispatching

Pass references only: the issue, the PR, the comment to act on. Each round gets a new agent; resume one only to finish its own interrupted round. Model and effort: the table and overrides in `docs/process/dev-cycle.md`, Roles.
