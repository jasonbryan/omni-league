import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { PRODUCTION_RUNS } from './e2e-production-check.mjs';

const PRODUCTION_OTHER_SETUP_MINUTES = 4;
const SPARE_MINUTES = 1;
const GLOBAL_TIMEOUT_MS = 1_800_000;
const E2E_OTHER_SETUP_MINUTES = 3;
const SLOWEST_WITH_DEPS_INSTALL_SECONDS = 737;
const FALLBACK_SPARE_MINUTES = 3;
const BROWSERS_TIMEOUT_MINUTES = 16;
const CHROMIUM_INSTALL =
  'npx playwright install --only-shell chromium\nnode scripts/chromium-launch.mjs\n';
const E2E_MARGIN_MINUTES = 2;
const workflow = readFileSync(
  join(import.meta.dirname, '..', '.github', 'workflows', 'e2e.yml'),
  'utf8',
);

function job(name) {
  const block = new RegExp(`^ {2}${name}:\\n([\\s\\S]*?)(?=^ {2}\\S|(?![\\s\\S]))`, 'm').exec(
    workflow,
  );
  assert.ok(block, `job ${name} not found`);
  return block[1];
}

function jobSteps(jobName) {
  const steps = [];
  for (const [, block] of job(jobName).matchAll(/^ {6}- ([\s\S]*?)(?=^ {6}- |(?![\s\S]))/gm)) {
    const uses = /^(?: {8})?uses: (\S+)/m.exec(block)?.[1];
    const name = /^name: (.+)$/m.exec(block)?.[1] ?? uses;
    const id = /^ {8}id: (.+)$/m.exec(block)?.[1];
    const condition = /^ {8}if: (.+)$/m.exec(block)?.[1];
    const envBlock = /^ {8}env:\n((?: {10}.*\n)+)/m.exec(block)?.[1] ?? '';
    const env = Object.fromEntries(
      [...envBlock.matchAll(/^ {10}(\w+): (.+)$/gm)].map((match) => [match[1], match[2]]),
    );
    const run =
      /^ {8}run: \|\n((?: {10}.*\n|\n)+)/m.exec(block)?.[1]?.replace(/^ {10}/gm, '') ??
      /^ {8}run: (.+)$/m.exec(block)?.[1];
    steps.push({ name, id, condition, uses, env, run, block });
  }
  return steps;
}

function jobTimeout(jobName) {
  return Number(/^ {4}timeout-minutes: (\d+)$/m.exec(job(jobName))?.[1]);
}

function stepTimeout(step) {
  const minutes = /^ {8}timeout-minutes: (\d+)$/m.exec(step.block)?.[1];
  return minutes === undefined ? undefined : Number(minutes);
}

function e2eSteps() {
  return jobSteps('e2e').filter((step) => step.block.startsWith('name: '));
}

describe('the E2E workflow', () => {
  it('runs when ci calls it and on dispatch, with no trigger of its own', () => {
    const on = /^on:\n([\s\S]*?)(?=^\S)/m.exec(workflow)?.[1] ?? '';
    const triggers = [...on.matchAll(/^ {2}(\w+):/gm)].map((match) => match[1]);
    assert.deepEqual(triggers, ['workflow_call', 'workflow_dispatch']);
  });

  it('keeps read-only default permissions and uses no secret', () => {
    assert.match(workflow, /^permissions:\n {2}contents: read\n/m);
    assert.doesNotMatch(workflow, /secrets\./);
  });

  it('pins every action to a full commit SHA', () => {
    const uses = [...workflow.matchAll(/^\s*(?:- )?uses: (\S+)/gm)].map((match) => match[1]);
    assert.ok(uses.length >= 3, uses.join(', '));
    for (const reference of uses) {
      assert.match(reference, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/, reference);
    }
  });

  it('puts a timeout on every job', () => {
    for (const name of ['e2e', 'e2e-production']) {
      assert.match(job(name), /^ {4}timeout-minutes: \d+$/m, name);
    }
  });
});

describe('the e2e-production job', () => {
  const steps = jobSteps('e2e-production');
  const names = steps.map((step) => step.name);
  const step = (name) => {
    const found = steps.find((candidate) => candidate.name === name);
    assert.ok(found, `step ${name} not found in ${names.join(', ')}`);
    return found;
  };
  const runNames = PRODUCTION_RUNS.map((run) => run.name);

  it('runs beside e2e within 38 minutes, except on a WebKit dispatch', () => {
    const production = job('e2e-production');
    assert.match(production, /^ {4}if: \$\{\{ !inputs\.webkit \}\}$/m);
    assert.doesNotMatch(production, /^ {4}needs:/m);
    assert.equal(jobTimeout('e2e-production'), 38);
    assert.doesNotMatch(production, /^ {4}permissions:/m, 'the top-level contents: read only');
  });

  it('starts the backend, sets it up, seeds it, builds, serves, runs the four runs, checks, then uploads', () => {
    assert.deepEqual(names, [
      names[0],
      names[1],
      'install',
      'e2e browsers',
      'e2e backend',
      'e2e setup',
      'seed demo',
      'build',
      'app server',
      ...runNames,
      'expected tests',
      'e2e report',
    ]);
    assert.match(steps[0].uses ?? '', /^actions\/checkout@/);
    assert.match(steps[0].block, /persist-credentials: false/);
    assert.match(steps[1].uses ?? '', /^actions\/setup-node@/);
  });

  it('starts the local backend in the background and waits up to 60 s for /version', () => {
    const backend = step('e2e backend');
    assert.match(
      backend.run ?? '',
      /^node scripts\/e2e-convex\.mjs serve > "\$RUNNER_TEMP\/\S+" 2>&1 &$/m,
    );
    assert.match(
      backend.run ?? '',
      /curl [^\n]*--retry-max-time 60 [^\n]*http:\/\/127\.0\.0\.1:3210\/version/,
    );
  });

  it('sets up auth on the local backend with the script, sending off, and no secret', () => {
    const setup = step('e2e setup');
    assert.equal(setup.run, 'node scripts/e2e-convex.mjs setup');
    assert.deepEqual(setup.env, { E2E_AUTH_EMAIL_DISABLED: "'true'" });
    assert.doesNotMatch(job('e2e-production'), /secrets\./);
  });

  it('seeds the demo data with no demo password', () => {
    assert.equal(step('seed demo').run, 'node scripts/e2e-convex.mjs seed-demo');
    assert.doesNotMatch(job('e2e-production'), /DEMO_ACCOUNT_PASSWORD/);
  });

  it('builds for production against the local backend', () => {
    const build = step('build');
    assert.equal(build.run, 'npm run build');
    assert.deepEqual(build.env, { CONVEX_URL: 'http://127.0.0.1:3210' });
  });

  it('serves the build in the background and waits up to 60 s for /', () => {
    const app = step('app server');
    assert.match(app.run ?? '', /^PORT=4000 npm run serve:ssr > "\$RUNNER_TEMP\/\S+" 2>&1 &$/m);
    assert.match(
      app.run ?? '',
      /curl [^\n]*--retry-max-time 60 [^\n]*http:\/\/localhost:4000\/(?:[\s;]|$)/,
    );
  });

  it('runs each spec of the table in its own project, under its own run name', () => {
    for (const run of PRODUCTION_RUNS) {
      const found = step(run.name);
      assert.equal(found.run, `npx playwright test ${run.spec} --project=${run.project}`, run.name);
      assert.equal(found.env.E2E_RUN_NAME, run.name, run.name);
    }
    assert.equal(step('pwa').env.E2E_BASE_URL, 'http://localhost:4000');
    assert.equal(step('no-service-worker').env.E2E_BASE_URL, 'http://localhost:4000');
    assert.deepEqual(step('pwa-update').env, {
      E2E_RUN_NAME: 'pwa-update',
      E2E_PWA_UPDATE: "'1'",
      E2E_BASE_URL: 'http://localhost:4101',
    });
    assert.deepEqual(step('kill-switch').env, {
      E2E_RUN_NAME: 'kill-switch',
      E2E_KILL_SWITCH: "'1'",
      E2E_BASE_URL: 'http://localhost:4100',
    });
    assert.doesNotMatch(job('e2e-production'), /^ {4}env:/m, 'no job-level env, so no CONVEX_URL');
  });

  it('runs the first run after a working setup, and every later run after a failed one', () => {
    assert.equal(step('pwa').condition, undefined);
    assert.equal(
      step('no-service-worker').condition,
      "${{ !cancelled() && steps.app.outcome == 'success' }}",
    );
    for (const name of ['pwa-update', 'kill-switch']) {
      assert.equal(
        step(name).condition,
        "${{ !cancelled() && steps.browsers.outcome == 'success' }}",
        name,
      );
    }
    assert.equal(step('app server').id, 'app');
    assert.equal(step('e2e browsers').id, 'browsers');
  });

  it('gives each run a step timeout, so a hang still leaves time for the check and the upload', () => {
    const timeouts = Object.fromEntries(
      runNames.map((name) => [
        name,
        Number(/^ {8}timeout-minutes: (\d+)$/m.exec(step(name).block)?.[1]),
      ]),
    );
    assert.deepEqual(timeouts, {
      pwa: 4,
      'no-service-worker': 2,
      'pwa-update': 6,
      'kill-switch': 5,
    });
    const limit = jobTimeout('e2e-production');
    assert.equal(limit, 38);
    const runs = Object.values(timeouts).reduce((sum, minutes) => sum + minutes, 0);
    const setup = (stepTimeout(step('e2e browsers')) ?? limit) + PRODUCTION_OTHER_SETUP_MINUTES;
    assert.ok(
      runs + setup <= limit - SPARE_MINUTES,
      `${runs} minutes of runs plus ${setup} of setup leave under ${SPARE_MINUTES} spare in ${limit}`,
    );
    for (const name of ['expected tests', 'e2e report']) {
      assert.doesNotMatch(step(name).block, /timeout-minutes/, name);
      assert.match(step(name).condition ?? '', /!cancelled\(\)/, name);
    }
  });

  it('installs Chromium alone under a 16-minute limit, with no retry and nothing to hide a failure', () => {
    const browsers = step('e2e browsers');
    assert.equal(browsers.run, CHROMIUM_INSTALL);
    assert.equal(stepTimeout(browsers), BROWSERS_TIMEOUT_MINUTES);
    assert.ok(stepTimeout(browsers) < jobTimeout('e2e-production'));
    assert.doesNotMatch(browsers.block, /continue-on-error/);
    const installs = steps.filter((found) => /playwright install/.test(found.run ?? ''));
    assert.deepEqual(
      installs.map((found) => found.name),
      ['e2e browsers'],
    );
    assert.equal(names[names.indexOf('e2e browsers') + 1], 'e2e backend');
  });

  it('passes --with-deps to no install step', () => {
    assert.deepEqual(
      steps.filter((found) => /--with-deps/.test(found.run ?? '')).map((found) => found.name),
      [],
    );
  });

  it('checks every run against the expected table, after a failed run too', () => {
    const check = step('expected tests');
    assert.equal(check.condition, '${{ !cancelled() }}');
    assert.equal(check.run, 'node scripts/e2e-production-check.mjs');
  });

  it("uploads every run's results and report, pass or fail, for 7 days", () => {
    const upload = step('e2e report');
    assert.equal(upload.condition, '${{ !cancelled() }}');
    assert.equal(upload.uses, jobSteps('e2e').find((found) => found.name === 'e2e report')?.uses);
    assert.match(upload.block, /^ {10}name: e2e-production-report$/m);
    assert.match(upload.block, /^ {10}path: \|\n {12}test-results\/\n {12}playwright-report\/\n/m);
    assert.match(upload.block, /^ {10}retention-days: 7$/m);
  });
});

describe('the e2e job', () => {
  const steps = e2eSteps();
  const names = steps.map((step) => step.name);
  const step = (name) => {
    const found = steps.find((candidate) => candidate.name === name);
    assert.ok(found, `step ${name} not found in ${names.join(', ')}`);
    return found;
  };

  it('runs every spec under a global timeout, and only webkit-mobile on a WebKit dispatch', () => {
    const flags = `--global-timeout=${GLOBAL_TIMEOUT_MS}`;
    assert.equal(
      step('e2e').run,
      `if [ "$E2E_WEBKIT" = "1" ]; then\n  npm run e2e -- --project=webkit-mobile ${flags}\nelse\n  npm run e2e -- ${flags}\nfi\n`,
    );
  });

  it('keeps the job limit at 51 minutes, with room after the global timeout for the install, setup, and the report', () => {
    const limit = jobTimeout('e2e');
    assert.equal(limit, 51);
    const globalMinutes = GLOBAL_TIMEOUT_MS / 60_000;
    const setup = (stepTimeout(step('e2e browsers')) ?? limit) + E2E_OTHER_SETUP_MINUTES;
    assert.ok(
      globalMinutes + setup + E2E_MARGIN_MINUTES <= limit,
      `${globalMinutes} minutes of tests, ${setup} of setup and ${E2E_MARGIN_MINUTES} spare do not fit in ${limit}`,
    );
  });

  it('installs Chromium under a 16-minute limit, then WebKit in its own step with no limit of its own', () => {
    const browsers = step('e2e browsers');
    assert.equal(browsers.run, CHROMIUM_INSTALL);
    assert.equal(stepTimeout(browsers), BROWSERS_TIMEOUT_MINUTES);
    const webkit = step('e2e webkit');
    assert.equal(names.indexOf('e2e webkit'), names.indexOf('e2e browsers') + 1);
    assert.equal(webkit.condition, "${{ env.E2E_WEBKIT == '1' }}");
    assert.equal(webkit.run, 'npx playwright install --with-deps webkit');
    assert.equal(stepTimeout(webkit), undefined);
    assert.equal(names[names.indexOf('e2e webkit') + 1], 'e2e backend');
  });

  it('passes --with-deps to no Chromium install, and only WebKit runs apt unconditionally', () => {
    const withDeps = steps.filter((found) => /--with-deps/.test(found.run ?? ''));
    assert.deepEqual(
      withDeps.map((found) => found.name),
      ['e2e webkit'],
    );
  });

  it('sets the Chromium install limit by the fallback-only rule: the slowest with-deps install plus the spare', () => {
    assert.equal(
      BROWSERS_TIMEOUT_MINUTES,
      Math.ceil(SLOWEST_WITH_DEPS_INSTALL_SECONDS / 60) + FALLBACK_SPARE_MINUTES,
    );
    assert.equal(stepTimeout(step('e2e browsers')), BROWSERS_TIMEOUT_MINUTES);
  });

  it('installs each browser once, with no retry and nothing to hide a failed install', () => {
    const installs = steps.filter((found) => /playwright install/.test(found.run ?? ''));
    assert.deepEqual(
      installs.map((found) => found.name),
      ['e2e browsers', 'e2e webkit'],
    );
    for (const install of installs) {
      assert.doesNotMatch(install.block, /continue-on-error/, install.name);
    }
  });

  it('runs e2e after a drift failure, but only once the backend is up', () => {
    assert.equal(
      step('e2e').condition,
      "${{ !cancelled() && steps.e2e-backend.outcome == 'success' }}",
    );
  });

  it('adds WebKit only on a dispatch that asks for it', () => {
    assert.match(job('e2e'), /E2E_WEBKIT: \$\{\{ inputs\.webkit == true && '1' \|\| '0' \}\}/);
  });
});
