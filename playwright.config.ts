import { defineConfig, type PlaywrightTestConfig } from '@playwright/test';
import {
  baseURL,
  chromiumExecutable,
  LOCAL_BASE_URL,
  LOCAL_PORT,
  remoteBaseUrl,
  runOutput,
  webkitEnabled,
} from './e2e/support/env';
import { projectFilter } from './e2e/support/viewport-agnostic';

const ci = !!process.env['CI'];
const executablePath = chromiumExecutable();
const chromiumLaunch = executablePath === undefined ? {} : { launchOptions: { executablePath } };
const output = runOutput(process.env['E2E_RUN_NAME']);

// No `channel` anywhere: headless Chromium runs the headless shell, which CI installs with
// `npx playwright install --only-shell chromium`.
const projects: PlaywrightTestConfig['projects'] = [
  {
    name: 'chromium-mobile',
    use: {
      browserName: 'chromium',
      viewport: { width: 360, height: 800 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 1,
      ...chromiumLaunch,
    },
  },
  {
    name: 'chromium-desktop',
    use: {
      browserName: 'chromium',
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 1,
      ...chromiumLaunch,
    },
  },
];
if (webkitEnabled) {
  // iOS Safari proxy, run in CI only by the `E2E` `workflow_dispatch` with `webkit: true`.
  projects.push({
    name: 'webkit-mobile',
    use: {
      browserName: 'webkit',
      viewport: { width: 360, height: 800 },
      isMobile: true,
      hasTouch: true,
    },
  });
}

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  forbidOnly: ci,
  // Per-test groups: a shard is cut by test count, and whole-file groups left one shard with the
  // slowest specs. A describe that needs its order sets `mode: 'serial'`.
  fullyParallel: true,
  // 2 on CI: one worker ran the ~500 tests past the 25-minute job timeout. Specs share one local
  // Convex backend and SSR server and each seeds its own uniquely named data, so they are
  // independent of order and of each other.
  workers: ci ? 2 : undefined,
  retries: ci ? 1 : 0,
  outputDir: output.outputDir,
  // The JSON report names the failing tests in the nightly run's issue.
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: output.htmlReport }],
    ['json', { outputFile: output.jsonReport }],
  ],
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: process.env['E2E_VIDEO'] === '1' ? 'on' : 'off',
  },
  projects: projects.map((project) => ({ ...project, ...projectFilter(project.name ?? '') })),
  // The push and the build run before Playwright (`npm run e2e`), so a failure there is its own
  // step, not a server-start timeout. With E2E_BASE_URL set, no local server or backend starts.
  webServer: remoteBaseUrl
    ? undefined
    : [
        {
          name: 'convex',
          command: 'node scripts/e2e-convex.mjs serve',
          // Not `url`: `/version` answers before the first push ends, and the setup calls that
          // follow would then meet a backend without the functions. A busy port makes `serve` exit
          // 1, which Playwright reports as a failed start.
          wait: { stderr: /Convex functions ready!/ },
          // The first start in a fresh checkout or runner downloads the pinned backend (63.7 MB).
          timeout: 120_000,
          gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
        },
        {
          name: 'app',
          command: 'npm run serve:ssr',
          url: `${LOCAL_BASE_URL}/`, // the prerendered placeholder; reads no Convex data
          env: { PORT: String(LOCAL_PORT) },
          // Never reuse a server that is already running: it may serve a stale or production build.
          reuseExistingServer: false,
          // Readiness accepts HTTP 400, so a rejected Host would look like a 400 in every test;
          // the piped server log names the rejected host instead.
          stdout: 'pipe',
          gracefulShutdown: { signal: 'SIGTERM', timeout: 2_000 },
        },
      ],
});
