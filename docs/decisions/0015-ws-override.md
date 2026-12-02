# 0015: ws 8.23 for `convex` through an npm override

- **Status:** Accepted
- **Gate:** `gate:technology`
- **Issue:** #952
- **Date:** 2026-12-01 (npm registry, package sources, the `ws` release notes, and a scratch install with the Convex CLI on the e2e local backend checked 2026-12-01)

## Context

Dependabot alert 28 ([GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr), CVE-2026-140009, high) covers `ws` `>= 8.0.0, < 8.23.0`. A peer that floods Ping frames while it stops reading makes `ws` queue automatic Pongs until the process runs out of memory. The fix is 8.23.0.

On main (098b4fe8), `ws` 8.21.0 is installed once, in runtime scope, and only `convex` depends on it. Every `convex` release from 1.49.0 to 1.51.0 pins it exactly, so no lockfile update reaches the fix:

| `convex`                            | `ws` dependency |
| ----------------------------------- | --------------- |
| 1.49.0 (on main, `^1.49.0`)         | `8.21.0`        |
| 1.50.0 (2026-11-12)                 | `8.21.0`        |
| 1.51.0-alpha.0 (2026-11-16)         | `8.21.0`        |
| 1.51.0 (2026-11-18, `latest`), #941 | `8.21.0`        |

Where `ws` runs in this repository:

- **The Convex CLI.** `dist/cli.bundle.cjs` requires `ws` twice: in `subscribe()` (`src/cli/lib/run.ts:441`) and in the hidden `network-test` command. `subscribe()` backs `runSystemQuery`, so `convex env list` and `env get`, `convex run --watch`, and the system queries in `convex dev` and `convex deploy` open a socket. The CLI passes no `ws` options (`new this.webSocketConstructor(this.uri)`, `src/browser/sync/web_socket_manager.ts:362`), so `ws`'s defaults apply. The peer is always a Convex deployment: cloud dev, a preview, or the e2e local backend.
- **Not the app.** The browser client uses the browser's `WebSocket`. On the server, `convex-client.ts` creates no `ConvexClient`, and SSR reads through `ConvexHttpClient` over HTTP.
- **An inlined copy, out of reach.** The `node` entry of `convex/browser` (`dist/*/browser/simple_client-node.js`) bundles its own copy of `ws` 8.21.0 at Convex's build time. No override changes it, and neither Dependabot nor `npm audit` sees it. The app never loads it. The browser build has no `node` condition, so it resolves the `import` entry (`dist/esm/browser/index.js`), which uses the browser's `WebSocket`. On the server, `scripts/edge-bundle.mjs` fails the SSR build on `createRequire`, which that file contains. The specs that build a real `ConvexClient` inject a fake socket.

Constraints:

- [ADR 0003](0003-package-manager-and-node.md#npm-overrides) allows an `overrides` entry only when the ADR that needs it records it, with the conflict it resolves and the condition for removing it. The one entry today is ADR 0014's. `.npmrc` sets `min-release-age=3`. `--force` and `--legacy-peer-deps` are not used.
- `npm audit fix --force` offers `convex` 1.31.7, a downgrade of 18 minors. That is not an option.

## Options

### Option A: an override scoped to `convex` (recommended; the owner chose it on #952)

- `"overrides": { "convex": { "ws": "^8.23.0" } }`, next to ADR 0014's entry. The key carries no version, so it applies to `convex` 1.49.0 and to 1.51.0 from #941.
- `ws` 8.23.1 (2026-11-27, MIT, engines `node >=10.0.0`) has the same exports and no dependencies. Its optional peers, `bufferutil` and `utf-8-validate`, are unchanged and stay uninstalled.
- Pros:
  - It clears the alert, and it touches only the subtree that pins the vulnerable version.
  - It stays within major 8, and the changes from 8.21.0 to 8.23.1 leave the CLI's use unchanged (below).
- Cons:
  - `convex` runs against a `ws` it does not declare.
  - The entry must be removed by hand once it is no longer needed.
  - It does not reach the inlined copy in `convex/browser`'s `node` entry.

**What changes from 8.21.0 to 8.23.1** ([release notes](https://github.com/websockets/ws/releases)):

| Release | Change                                                                                                                                                                       | Effect on the Convex CLI                                                                                                                        |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 8.21.1  | Empty fragments count toward the limit. Client defaults fall: `maxBufferedChunks` from 1,048,576 to 262,144, and `maxFragments` from 131,072 to 16,384.                      | The CLI sets neither option, so the lower defaults apply. `maxPayload` stays 100 MiB. The sync sessions in the scratch run below had no errors. |
| 8.21.2  | A test fix.                                                                                                                                                                  | None.                                                                                                                                           |
| 8.21.3  | A server-side `permessage-deflate` check.                                                                                                                                    | None. The CLI is a client.                                                                                                                      |
| 8.22.0  | A new `protocols` option. `close()` with invalid arguments no longer moves to `CLOSING`.                                                                                     | None. The CLI uses neither.                                                                                                                     |
| 8.22.1  | Masking uses Node's `http.websocketMask()` and `websocketUnmask()` when they exist. `Sender.frame()` no longer returns empty chunks. IPC URL paths are no longer cut at `:`. | Node 26.13.0 has both functions, so masking moves to Node's built-in. Frames on the wire are the same.                                          |
| 8.22.2  | URL userinfo is percent-decoded. The constructor no longer mutates `URL` objects.                                                                                            | None. The CLI passes a string URL with no userinfo.                                                                                             |
| 8.23.0  | The fix: `maxPendingAutoPongs`, default 60. A Pong stays pending until it is written, and at the cap `ws` terminates the socket.                                             | Pongs pile up only when the peer stops reading what it is sent. A dropped socket reconnects through `BaseConvexClient`, as on any network drop. |
| 8.23.1  | Stricter `permessage-deflate` window-bits and `Sec-WebSocket-Version` parsing. Cross-realm `ArrayBuffer`s are not masked in place. Redirect request errors are handled.      | None found. The CLI's handshakes and sync sessions passed in the scratch run.                                                                   |

No release in the range removes an API or changes the constructor, `send`, `close`, or the event handlers that the CLI's `BaseConvexClient` uses.

### Option B: dismiss the alert as tolerable risk

- Dismiss alert 28, recording that only the CLI loads `ws` and that its peer is a Convex deployment.
- Pros: no dependency change.
- Cons: nothing is fixed. `npm audit` keeps six high entries (`ws`, plus five packages flagged only because they depend on `convex`). The decision has to be revisited at each new `ws` advisory.

### Option C: wait for a `convex` release

- Check each `convex` bump for `ws` >= 8.23.0.
- Pros: no override.
- Cons: no date is known. Three releases since the fix (1.51.0, published six days after `ws` 8.23.0) still pin 8.21.0. The alert stays open until then.

### Option D: an override at the top level

- `"overrides": { "ws": "^8.23.0" }`.
- Pros: one line, with the same result as A today, because `convex` is the only dependent.
- Cons: it would also force 8.23 onto any future package that depends on `ws` 7 or another range, and it hides when `convex` no longer needs it.

## Recommendation

Option A. It is the narrowest change that clears the alert. The CLI drives `ws` through the browser-style API that none of these releases change, and the scratch run below exercised that path against a real backend.

## Decision

- `package.json` `overrides` gains `"convex": { "ws": "^8.23.0" }`. ADR 0014's entry stays, and no other entry is added.
- **Conflict it resolves:** `convex` 1.49.0 through 1.51.0 pins `ws` to exactly `8.21.0`, which is inside the advisory's range `< 8.23.0`.
- **Effect:** npm resolves one `ws` 8.23.x for `convex` (8.23.1 under `min-release-age=3` on 2026-12-01). In the lockfile, only `node_modules/ws` changes.
- **Removed when:** a `convex` release depends on `ws` >= 8.23.0. The PR that moves to that release removes the entry and the ADR 0003 pointer together. `npm ls ws --all` must still show nothing below 8.23.0 afterwards.
- **Not covered:** the copy of `ws` inlined in `convex/browser`'s `node` entry. The app does not load it (Context). It changes only when Convex rebuilds that file with a fixed `ws`.
- **#941** (the minor and patch group, `convex` 1.51.0) stays open. Dependabot rebases it once the #952 PR merges, and the override then applies to 1.51.0 too.
- `allowScripts` is unchanged. The lockfile's `hasInstallScript` entries are the same six as on main (ADR 0003's five names).

## Consequences

- `package.json` has two `overrides` entries, and ADR 0003's "npm `overrides`" section points here.
- Dependabot alert 28 closes as fixed after the #952 PR merges. `npm audit` loses its six high entries and still lists `cross-spawn` (GHSA-ghv9-86vm-4v8m), which #932 tracks.
- A later `ws` 8.x fix inside `^8.23.0` arrives through a lockfile update, with no gate. A fix that needs `ws` 9 changes this entry and needs a new gate.
- Each PR that moves `convex`, including a Dependabot group PR such as #941, runs `npm view convex@<version> dependencies.ws` in its review and checks the result against the removal condition.

## Test evidence (2026-12-01, a scratch worktree of main 098b4fe8)

npm 11.20.0, Node 26.13.0, the repository's `.npmrc`:

- **Main:** `npm ls ws --all` shows `convex@1.49.0 → ws@8.21.0`. `npm audit` reports 7 vulnerabilities (6 high, all through `ws`, and 1 critical, `cross-spawn`).
- **With the override** (`npm install --package-lock-only --ignore-scripts`, then `npm ci`):
  - The lockfile diff is three lines: the `version`, `resolved`, and `integrity` of `node_modules/ws`, 8.21.0 to 8.23.1. Nothing is added or removed.
  - `npm ci` exits 0. `npm ls ws --all` shows only `ws@8.23.1`. `npm audit` lists only `cross-spawn`.
  - `hasInstallScript` covers the same six entries as main.
  - With `convex` set to `^1.51.0` as well, `npm ls ws --all` shows `convex@1.51.0 → ws@8.23.1`.
  - A plain `npm install` on macOS also writes six unrelated `@tailwindcss/oxide-wasm32-wasi` bundled entries, which `--package-lock-only` does not.
- **The Convex CLI on the e2e harness's anonymous local backend** (`precompiled-2026-10-06-a3538c6`). A `--require` hook outside the repository logged every `ws` load and connection:
  - `node scripts/e2e-convex.mjs serve` (`convex dev`) pushed the functions ("Convex functions ready"). `setup` (three `convex env set` calls and `convex run testing:reset`) and `seed-demo` (two `convex env set` calls and `convex run seed:demo`) exited 0.
  - Every CLI process loaded `ws@8.23.1` from the root `node_modules/ws`.
  - `convex env list`, `convex env get IS_TEST`, and `convex run --watch organizations:getPublicPage` each opened `ws://127.0.0.1:3210/api/1.49.0/sync`, received their results, and closed the socket when the command ended.
- **Not run here:** `convex deploy` to a cloud preview, which only the Netlify deploy preview of the #952 PR can run, and the full check suite. Both are acceptance criteria on #952.

## Sources

- Advisory: [GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr), and the fix commit [ace7248f](https://github.com/websockets/ws/commit/ace7248f685b10a87eff882e66c5b37fbee03d63).
- [`ws` releases](https://github.com/websockets/ws/releases), 8.21.0 to 8.23.1.
- Registry, via `npm view`: `convex@{1.49.0,1.50.0,1.51.0-alpha.0,1.51.0} dependencies.ws`, and `ws@{8.21.0,8.23.0,8.23.1}` `engines`, `exports`, `peerDependenciesMeta`, and `license`.
- Package source: the `convex` 1.49.0 and 1.51.0 tarballs (`src/cli/lib/run.ts`, `src/cli/lib/networkTest.ts`, `src/browser/sync/web_socket_manager.ts`, `src/browser/simple_client-node.ts`, `dist/cli.bundle.cjs`), and the `ws` 8.21.0 and 8.23.1 tarballs (`lib/websocket.js` `initAsClient` defaults, and `lib/buffer-util.js`).
