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
import { projectFilter } from './e2e/support/screen-size';

const ci = !!process.env['CI'];
const executablePath = chromiumExecutable();
const chromiumLaunch = executablePath === undefined ? {} : { launchOptions: { executablePath } };
const output = runOutput(process.env['E2E_RUN_NAME']);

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
  fullyParallel: true,
  workers: ci ? 2 : undefined,
  retries: ci ? 1 : 0,
  outputDir: output.outputDir,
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
  webServer: remoteBaseUrl
    ? undefined
    : [
        {
          name: 'convex',
          command: 'node scripts/e2e-convex.mjs serve',
          wait: { stderr: /Convex functions ready!/ },
          timeout: 120_000,
          gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
        },
        {
          name: 'app',
          command: 'npm run serve:ssr',
          url: `${LOCAL_BASE_URL}/`,
          env: { PORT: String(LOCAL_PORT) },
          reuseExistingServer: false,
          stdout: 'pipe',
          gracefulShutdown: { signal: 'SIGTERM', timeout: 2_000 },
        },
      ],
});
