import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import {
  PRODUCTION_RUNS,
  checkReports,
  checkRun,
  listedTests,
  reportPath,
} from './e2e-production-check.mjs';

const script = join(import.meta.dirname, 'e2e-production-check.mjs');
const scratch = mkdtempSync(join(tmpdir(), 'e2e-production-check-'));
after(() => rmSync(scratch, { recursive: true, force: true }));

const run = (name) => {
  const found = PRODUCTION_RUNS.find((candidate) => candidate.name === name);
  assert.ok(found, `no run ${name}`);
  return found;
};

/** A Playwright JSON report in which the run's spec lists `tests` tests with these statuses. */
function reportFor(
  { spec, project, tests },
  { statuses = [], projectName = project, file = spec } = {},
) {
  const relative = file.replace(/^e2e\//, '');
  return {
    suites: [
      {
        title: relative,
        file: relative,
        specs: [],
        suites: [
          {
            title: 'service worker',
            file: relative,
            specs: Array.from({ length: tests }, (_, index) => ({
              file: relative,
              line: 10 + index,
              title: `test ${index + 1}`,
              tests: [{ projectName, status: statuses[index] ?? 'expected', results: [] }],
            })),
          },
        ],
      },
    ],
    errors: [],
  };
}

describe('the expected production runs', () => {
  it('lists the four runs, each with one spec, one project, and its test count', () => {
    assert.deepEqual(
      PRODUCTION_RUNS.map(({ name, spec, project, tests }) => [name, spec, project, tests]),
      [
        ['pwa', 'e2e/pwa.spec.ts', 'chromium-mobile', 4],
        ['no-service-worker', 'e2e/harness/no-service-worker.spec.ts', 'chromium-mobile', 2],
        ['pwa-update', 'e2e/pwa-update.spec.ts', 'chromium-mobile', 1],
        ['kill-switch', 'e2e/pwa-kill-switch.spec.ts', 'chromium-mobile', 1],
      ],
    );
  });

  it('reads each run from its own report folder', () => {
    assert.equal(
      reportPath('test-results', run('pwa-update')),
      join('test-results', 'pwa-update', 'results.json'),
    );
  });
});

describe('the table against the specs', () => {
  // A count the table has not followed fails here before it fails the e2e-production job.
  it('gives each run the number of tests Playwright lists for its spec on its project, so a test added to a spec changes the table in the same PR', () => {
    const root = join(import.meta.dirname, '..');
    const result = spawnSync(
      process.execPath,
      [
        join(root, 'node_modules', '@playwright', 'test', 'cli.js'),
        'test',
        ...new Set(PRODUCTION_RUNS.map((expected) => expected.spec)),
        '--list',
        '--reporter=json',
      ],
      {
        cwd: root,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        env: { ...process.env, E2E_BASE_URL: 'http://localhost:4000', E2E_RUN_NAME: '' },
      },
    );
    assert.equal(result.status, 0, result.stderr);
    const listed = listedTests(JSON.parse(result.stdout));
    const counts = PRODUCTION_RUNS.map((expected) => [
      expected.name,
      listed.filter((test) => test.spec === expected.spec && test.project === expected.project)
        .length,
    ]);
    assert.deepEqual(
      counts,
      PRODUCTION_RUNS.map((expected) => [expected.name, expected.tests]),
    );
  });
});

describe('checkRun', () => {
  it('passes a report in which every expected test ran, passed, failed, or flaky', () => {
    const pwa = run('pwa');
    const statuses = ['expected', 'unexpected', 'flaky'];
    assert.deepEqual(checkRun(pwa, reportFor(pwa, { statuses })).problems, []);
    assert.match(
      checkRun(pwa, reportFor(pwa, { statuses })).summary,
      /^pwa: e2e\/pwa\.spec\.ts on chromium-mobile: 4 of 4 run \(2 passed, 1 failed, 1 flaky\)$/,
    );
  });

  it('fails when one test is skipped, naming the spec, the project, and the test', () => {
    const pwa = run('pwa');
    const statuses = ['expected', 'expected', 'skipped'];
    const { problems } = checkRun(pwa, reportFor(pwa, { statuses }));
    assert.equal(problems.length, 1, problems.join('\n'));
    assert.match(problems[0], /e2e\/pwa\.spec\.ts on chromium-mobile/);
    assert.match(problems[0], /skipped: e2e\/pwa\.spec\.ts:12: service worker › test 3/);
  });

  it('fails when the report has no entry for the spec', () => {
    const worker = run('no-service-worker');
    const { problems } = checkRun(worker, { suites: [], errors: [] });
    assert.equal(problems.length, 1, problems.join('\n'));
    assert.match(
      problems[0],
      /^no-service-worker: e2e\/harness\/no-service-worker\.spec\.ts on chromium-mobile: lists 0 tests, expected 2$/,
    );
  });

  it('fails when the spec is listed under another project', () => {
    const worker = run('no-service-worker');
    const { problems } = checkRun(worker, reportFor(worker, { projectName: 'chromium-desktop' }));
    assert.ok(
      problems.some((problem) =>
        /e2e\/harness\/no-service-worker\.spec\.ts on chromium-mobile: 2 tests listed under chromium-desktop/.test(
          problem,
        ),
      ),
      problems.join('\n'),
    );
    assert.ok(
      problems.some((problem) => /lists 0 tests, expected 2$/.test(problem)),
      problems.join('\n'),
    );
  });

  it('fails when the spec lists 0 tests', () => {
    const update = run('pwa-update');
    const { problems } = checkRun(update, reportFor({ ...update, tests: 0 }));
    assert.deepEqual(problems, [
      'pwa-update: e2e/pwa-update.spec.ts on chromium-mobile: lists 0 tests, expected 1',
    ]);
  });

  it('fails when the spec lists fewer or more tests than expected', () => {
    const pwa = run('pwa');
    const label = 'pwa: e2e/pwa.spec.ts on chromium-mobile';
    for (const listed of [pwa.tests - 1, pwa.tests + 1]) {
      assert.deepEqual(checkRun(pwa, reportFor({ ...pwa, tests: listed })).problems, [
        `${label}: lists ${listed} tests, expected ${pwa.tests}`,
      ]);
    }
  });

  it('fails when the run also lists a spec the table does not give it', () => {
    const kill = run('kill-switch');
    const report = reportFor(kill);
    report.suites.push(...reportFor({ ...kill, spec: 'e2e/smoke.spec.ts' }).suites);
    const { problems } = checkRun(kill, report);
    assert.deepEqual(problems, [
      'kill-switch: e2e/pwa-kill-switch.spec.ts on chromium-mobile: the run also lists e2e/smoke.spec.ts on chromium-mobile (1 test)',
    ]);
  });

  it('fails when there is no report, because the run never finished', () => {
    const { problems } = checkRun(run('kill-switch'), undefined);
    assert.deepEqual(problems, [
      'kill-switch: e2e/pwa-kill-switch.spec.ts on chromium-mobile: no report (test-results/kill-switch/results.json): the run did not finish',
    ]);
  });
});

describe('checkReports and the command line', () => {
  function writeReports(dir, reports) {
    for (const [name, report] of Object.entries(reports)) {
      mkdirSync(join(dir, name), { recursive: true });
      writeFileSync(join(dir, name, 'results.json'), JSON.stringify(report));
    }
  }

  const allPassing = () =>
    Object.fromEntries(PRODUCTION_RUNS.map((expected) => [expected.name, reportFor(expected)]));

  it('passes when every run matches the table', () => {
    const dir = join(scratch, 'pass');
    writeReports(dir, allPassing());
    const { summaries, problems } = checkReports(dir);
    assert.deepEqual(problems, []);
    assert.equal(summaries.length, PRODUCTION_RUNS.length);
    const result = spawnSync(process.execPath, [script, dir], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^pwa: e2e\/pwa\.spec\.ts on chromium-mobile: 4 of 4/m);
    assert.match(result.stdout, /^kill-switch: e2e\/pwa-kill-switch\.spec\.ts on chromium-mobile/m);
  });

  it('exits 1 and names every problem, across runs, when a report is wrong or missing', () => {
    const dir = join(scratch, 'fail');
    const reports = allPassing();
    reports['pwa'] = reportFor(run('pwa'), {
      statuses: ['skipped'],
    });
    delete reports['kill-switch'];
    writeReports(dir, reports);
    const result = spawnSync(process.execPath, [script, dir], { encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /pwa: e2e\/pwa\.spec\.ts on chromium-mobile: .*skipped/);
    assert.match(result.stderr, /kill-switch: .*no report/);
    assert.match(result.stdout, /^no-service-worker: .*2 of 2 run/m);
  });

  it('reports an unreadable report as missing', () => {
    const dir = join(scratch, 'broken');
    writeReports(dir, allPassing());
    writeFileSync(join(dir, 'pwa-update', 'results.json'), '{ not json');
    const { problems } = checkReports(dir);
    assert.deepEqual(problems.length, 1);
    assert.match(problems[0], /^pwa-update: .*no report/);
  });
});
