# 0014: minimatch 11 for `@convex-dev/eslint-plugin` through an npm override

- **Status:** Accepted
- **Gate:** `gate:technology`
- **Issue:** #930
- **Date:** 2026-12-01 (npm registry, package sources, and a scratch install checked 2026-12-01)

## Context

Dependabot alert 26 ([GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249), CVE-2026-118764, medium) covers `minimatch` `>= 7.0.0, < 11.0.1`: denial of service through glob-part amplification. The fix is 11.0.1. There is no fixed 10.x.

On main (94375d61), `minimatch` 10.2.6 is installed once, as a development dependency. Nothing in the built app or the Convex functions loads it. Four packages depend on it:

| Package                                                                                       | On main            | First version on `minimatch` 11                                                                                                                                                     |
| --------------------------------------------------------------------------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `eslint`                                                                                      | 10.14.0, `^10.2.6` | 10.15.0, `^11.0.5` (latest 10.16.0, 2026-11-27)                                                                                                                                     |
| `@eslint/config-array` (from `eslint`)                                                        | 0.23.5, `^10.2.4`  | 0.23.6, `^11.0.5`, which `eslint` 10.15+ brings                                                                                                                                     |
| `@typescript-eslint/typescript-estree` (from `typescript-eslint`)                             | 8.72.1, `^10.2.2`  | 8.73.0, `^11.0.1` (`typescript-eslint` latest 8.74.0, 2026-11-23)                                                                                                                   |
| `@typescript-eslint/typescript-estree` 8.58.2, nested under `@convex-dev/eslint-plugin` 5.0.1 | `^10.2.2`          | **None.** Every plugin release, 6.0.0 (2026-11-24) included, pins `@typescript-eslint/{parser,types,utils}` `~8.58.0`, and `typescript-estree` 8.58.0 to 8.58.2 all need `^10.2.2`. |

Constraints:

- [ADR 0002](0002-lint-and-format.md) accepted ESLint, typescript-eslint, and `@convex-dev/eslint-plugin`, and recorded that the plugin bundles its own `@typescript-eslint` `~8.58`.
- [ADR 0003](0003-package-manager-and-node.md#npm-overrides) allows an `overrides` entry only when the ADR that needs it records it, with the conflict it resolves and the condition for removing it. `package.json` has no `overrides` today (ADR 0003, 2026-11-10 amendment). `.npmrc` sets `min-release-age=3`, and `--force` and `--legacy-peer-deps` are not used.
- AGENTS.md: minor and patch bumps of accepted packages need no gate. An npm major needs `gate:technology` ([CI, Merge procedure](../process/ci.md#merge-procedure)). Forcing `minimatch` from 10 to 11 under the plugin is a major change to a transitive dependency.

Open Dependabot PRs:

- **#926**, the minor and patch group with 30 updates, already moves `eslint` to 10.16.0 and `typescript-eslint` to 8.74.0. Its lockfile moves three paths to `minimatch` 11.0.9, but it keeps `node_modules/minimatch` 10.2.6 for the plugin, so the alert stays open.
- **#927**, `@convex-dev/eslint-plugin` 5.0.1 to 6.0.0, is an npm major with its own gate. Its lockfile keeps 10.2.6 on every path.

## Options

### Option A: bump `eslint` and `typescript-eslint` only

- `eslint` `^10.16.0` and `typescript-eslint` `^8.74.0`. These are minor bumps, so no gate, and #926 already carries them.
- Pros: no override and no ADR change.
- Cons: three of the four paths move, but the plugin's path stays on 10.2.6. The alert stays open, and `npm audit` still lists it.

### Option B: Option A plus an override scoped to the plugin (recommended)

- `"overrides": { "@convex-dev/eslint-plugin": { "minimatch": "^11.0.1" } }`. The key carries no version, so it applies to the plugin's whole subtree, whatever the plugin's version.
- `minimatch` 11.0.9 is BlueOak-1.0.0 with engines `20 || >=22`, which covers ADR 0003's Node 26. It adds one new transitive package, `@isaacs/nonrecursive-glob-match` 1.1.0 (BlueOak-1.0.0, same author, no install script).
- Pros:
  - It clears the alert.
  - It touches only the one path no release fixes. `eslint` and `typescript-eslint` reach 11 through their own declared ranges.
  - It is safe for the code it affects. `typescript-estree` 8.58.2 calls `minimatch` in one place, `dist/useProgramFromProjectService.js:204`: `minimatch(filePath, pattern, { dot: true })` for `allowDefaultProject`. 8.74.0 makes the same call against `minimatch` 11. Version 11 removes `makeRe()`, `Minimatch#regexp`, `AST`, the `debug` option, and `matchOne()`, `slashSplit()` and `levelTwoFileOptimize()` ([changelog](https://github.com/isaacs/minimatch/blob/main/changelog.md)). The call uses none of these. `eslint.config.mjs` sets `projectService: true` with no `allowDefaultProject`, so lint never reaches the call.
- Cons:
  - The plugin runs against a `minimatch` major its pinned `typescript-estree` does not declare.
  - The entry must be removed by hand once it is no longer needed.
  - Until then, Dependabot security updates for `minimatch` resolve within `^11`.

### Option C: an override at the top level, without the bumps

- `"overrides": { "minimatch": "^11.0.1" }`.
- Pros: one line clears the alert.
- Cons: it forces 11 on `eslint` 10.14.0 and `@eslint/config-array` 0.23.5, which declare `^10` and use more of the API. It is wider than the one path that needs it, and it hides when that path no longer needs it.

### Option D: dismiss the alert as tolerable risk

- Dismiss the alert, recording that it is development-only and that the patterns come from the repository's own config, not from users.
- Pros: no dependency change.
- Cons: nothing is fixed, and `npm audit` still lists the advisory. It is an owner decision that has to be revisited at each new `minimatch` advisory.

### Option E: wait for a plugin release

- Wait until `@convex-dev/eslint-plugin` depends on `@typescript-eslint` ≥ 8.73.0.
- Pros: no override.
- Cons: no date is known. 6.0.0, released 2026-11-24, still pins `~8.58.0`. The alert stays open until then.

## Recommendation

Option B. The bumps are routine minor updates. The override is the narrowest change that clears the alert: it covers only the subtree no release fixes, and the one `minimatch` call in that subtree is the same call the current `typescript-estree` already makes on version 11.

## Decision

- `package.json`:
  - `eslint` `^10.16.0` and `typescript-eslint` `^8.74.0`, unless #926 has already merged them.
  - `"overrides": { "@convex-dev/eslint-plugin": { "minimatch": "^11.0.1" } }`, with no other entry.
- **Conflict it resolves:** `@convex-dev/eslint-plugin` (5.0.1 and 6.0.0) pins `@typescript-eslint/*` `~8.58.0`. Its `typescript-estree` 8.58.2 needs `minimatch` `^10.2.2`, and every 10.x is in the advisory's range.
- **Effect:** npm resolves one `minimatch` 11.x for all four paths (11.0.9 under `min-release-age=3` on 2026-12-01), and no 10.x stays in the lockfile.
- **Removed when:** a `@convex-dev/eslint-plugin` release depends on `@typescript-eslint` ≥ 8.73.0, which needs `minimatch` `^11.0.1`. The upgrade to that release removes the entry and the ADR 0003 pointer in the same PR. `npm ls minimatch --all` must still show no 10.x afterwards.
- **#926** stays open. It carries 28 other updates, and Dependabot rebases it once the #930 PR merges. Neither Dependabot PR is superseded or closed because of this decision.
- **#927** keeps its own gate. If it is accepted, the override still applies, because the key has no version. It is removed only under the condition above, which 6.0.0 does not meet.
- `allowScripts` is unchanged. The lockfile's `hasInstallScript` entries are the same six as on main (ADR 0003's five names).

## Consequences

- `package.json` has one `overrides` entry again, and ADR 0003's "npm `overrides`" section points here.
- Dependabot alert 26 closes as fixed after the #930 PR merges, and `npm audit` lists no `minimatch` entry. It still lists `cross-spawn` (GHSA-ghv9-86vm-4v8m), which #932 tracks.
- One new transitive development package: `@isaacs/nonrecursive-glob-match` 1.1.0.
- A future plugin release that moves to `typescript-eslint` ≥ 8.73 should be checked for this removal condition in its PR review.

## Test evidence (2026-12-01, scratch directories outside the repository)

npm 11.20.0, Node 26.13.0, with the repository's `.npmrc`, run on a copy of main 94375d61:

- **Bumps only** (`npm install --package-lock-only --ignore-scripts`): `npm ls minimatch --all` still shows 10.2.6 under `@convex-dev/eslint-plugin`, and `npm audit` lists GHSA-g3hv-75wg-m249.
- **Bumps plus the override:**
  - `npm ls minimatch --all` shows one `minimatch@11.0.9`, deduped for the plugin, `eslint`, `@eslint/config-array`, and `typescript-eslint`. `npm audit` has no `minimatch` entry.
  - Compared with main, the lockfile adds only `@isaacs/nonrecursive-glob-match` 1.1.0 and removes nothing. It changes `minimatch`, `eslint`, `@eslint/config-array`, `typescript-eslint` and its `@typescript-eslint/*` packages, and nothing else. The plugin's nested `@typescript-eslint/*` stay at 8.58.2.
  - `hasInstallScript` covers the same six entries as main.
- **Lint with the override** (`npm ci`, then `npm run lint`): exit 0. A scratch file under `convex/` with a query that has no `args` still fails with `@convex-dev/require-args-validator`, so the plugin's rules run.

## Sources

- Advisory: [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249).
- [minimatch changelog](https://github.com/isaacs/minimatch/blob/main/changelog.md).
- Registry, via `npm view <pkg>@<version> dependencies`: `eslint` 10.14.0 to 10.16.0, `@eslint/config-array` 0.23.5 to 0.23.7, `@typescript-eslint/typescript-estree` 8.58.0 to 8.58.2 and 8.72.1 to 8.74.0, `@convex-dev/eslint-plugin` 5.0.1 and 6.0.0, and `minimatch` 11.0.9.
- Package source: `@typescript-eslint/typescript-estree` 8.58.2 and 8.74.0 tarballs, `dist/useProgramFromProjectService.js`.
