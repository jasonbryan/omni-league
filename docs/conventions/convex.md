# Convex conventions

Applies to everything under `convex/`. Once the project is scaffolded, read `convex/_generated/ai/guidelines.md` (installed with `npx convex ai-files install`) before writing Convex code; it overrides training-data knowledge of the Convex API.

## Functions

- Every public `query`, `mutation`, and `action` declares `args` and `returns` validators.
- Every public function authenticates the caller (`ctx.auth.getUserIdentity()`) and checks that the caller may access the specific league, team, or record, unless the function is deliberately public (e.g. a published schedule). Never trust an id or role passed in `args` as proof of identity.
- Logic only the backend calls is `internalQuery` / `internalMutation` / `internalAction`.
- A query on the app's saved-copy allow-list (`OFFLINE_SAVED_QUERIES`, #82) takes its `returns` validator from `convex/lib/publicPage.ts`, which imports only `convex/values` and other `convex/lib/` files that themselves import only `convex/values`, and the app imports the same validator to check saved copies. Change the result there, never by restating it in the function.
- Shared authorization lives in helper functions under `convex/lib/`, reused by every function rather than re-implemented. What a staff role may do is in `convex/lib/permissions.ts` only, which the app imports too: ask it for an action, never compare a role with a literal. `npm run lint` enforces this outside tests and the files that set or name a role.
- A public write to a program, or to anything inside one, refuses an archived program with `requireNotArchived` or `requireTeamNotArchived` (`convex/lib/archived.ts`). `convex/programsArchivedWrites.test.ts` fails on a public write it does not list.
- Actions call the database only through `ctx.runQuery` / `ctx.runMutation`; external API calls (Stripe) happen only in actions or HTTP actions.
- **14-day compatibility** ([ADR 0013](../decisions/0013-pwa-stack.md) section 4). The service worker lets an open tab or installed app run the previous frontend until it reloads. The app reloads a safe page by itself no later than 7 days after it loaded plus the time until it is next shown, and a page held by unsaved input waits until that input leaves it (ADR 0013, 2026-10-27 amendment). So every public function keeps accepting the previous release's arguments, and keeps returning what the previous frontend reads, for at least 14 days after a release (expand/contract, as for schema changes): add an optional argument or a new function first, and remove the old form in a release at least 14 days later. The reviewer checks it on every change to a public function's `args` or `returns`.

## Data

- `convex/schema.ts` defines every table with validators.
- Queries read through indexes (`withIndex`); `.filter()` on large tables is a bug.
- Changes that affect existing data ship with the PR template's Migration section filled in. Schema changes run one PR at a time (see the dev cycle).
  - The Migration section covers production only. Staging holds demo data that every merge clears and seeds again, and a schema that refuses its stored rows makes the build clear them first, so a plan needs no staging backfill, reset, or recovery step ([hosting, Staging](../process/hosting.md#staging)).
  - A developer's own backend is outside the Migration section: the `npx convex dev` local backend, whose state is in `.convex/` ([README](../../README.md#run-the-convex-backend)), or an agent's own dev deployment (see Environments). Both keep rows across pushes. When its push fails schema validation, clear it. For the local backend, stop it, then delete `convex_local_backend.sqlite3*` and `convex_local_storage/` under `.convex/local/default/`, as `scripts/e2e-convex.mjs push` does in `.convex-e2e/`. For a cloud dev deployment, clear its tables. The e2e backend needs neither: `push` deletes its data, and `setup` runs `testing:reset`.

## Environments

Agents work against their own dev deployment or a preview deployment. Production deploys go through `gate:production`.

Environment variable reads under `convex/` use bracket access, `process.env["NAME"]`, never `process.env.NAME`: the Angular app's compiler also checks `convex/` code (through `convex/_generated/api.d.ts`) with `noPropertyAccessFromIndexSignature` (ADR 0006). `lint` also runs `@convex-dev/no-process-env` (ADR 0002), which points to the typed `env` exported by `./_generated/server`.

`convex/_generated/` is committed. After any change under `convex/`, regenerate it with `npx convex dev` (or `CONVEX_AGENT_MODE=anonymous npx convex dev --once` with no Convex account) and commit the result.

## Tests

Every public function has tests covering the happy path, the unauthenticated caller, and a caller from a different league or team. The test library is chosen via `gate:technology`.

In `convex-test`, a test does not run an action that calls `ctx.storage.store` alongside another function, because the stored file can land in the other function's transaction and the store can throw `Write outside of transaction` ([convex/convex-test#151](https://github.com/convex/convex-test/pull/151)).
