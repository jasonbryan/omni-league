import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  buildError,
  changedLines,
  changesBehaviour,
  compare,
  isTestSide,
  markdown,
  nodeOutcome,
  noProofReason,
  playwrightResults,
  suiteOf,
  touchedTests,
  verdict,
  vitestOutcome,
} from './proof.mjs';

const result = (title, passed, error = '') => ({
  suite: /** @type {const} */ ('convex'),
  file: 'convex/leagues.test.ts',
  title,
  passed,
  error,
});
const FILE = 'convex/leagues.test.ts';
const ran = (...results) => ({ results, broken: new Map() });
const neverLoaded = { results: [], broken: new Map([[FILE, 'Cannot find module ./new']]) };
const APP_CHANGE = ['convex/leagues.ts', 'convex/leagues.test.ts'];

describe('which files count', () => {
  it('names the suite of a test file', () => {
    assert.equal(suiteOf('convex/leagues.test.ts'), 'convex');
    assert.equal(suiteOf('src/app/a.spec.ts'), 'angular');
    assert.equal(suiteOf('src/app/a.browser.spec.ts'), 'browser');
    assert.equal(suiteOf('scripts/proof.test.mjs'), 'scripts');
    assert.equal(suiteOf('e2e/harness/a.spec.ts'), 'e2e');
    assert.equal(suiteOf('convex/leagues.ts'), undefined);
  });

  it('takes test support from the branch and leaves app code on the base', () => {
    for (const path of [
      'e2e/support/users.ts',
      'src/app/testing/fake.ts',
      'convex/testing.ts',
      'scripts/fixtures/a.json',
    ]) {
      assert.equal(isTestSide(path), true, path);
    }
    for (const path of ['src/app/a.ts', 'convex/seed.ts', 'scripts/e2e.mjs']) {
      assert.equal(isTestSide(path), false, path);
    }
  });

  it('counts code, config, and styles as behaviour, not docs, tests, or generated files', () => {
    for (const path of ['src/app/a.ts', 'src/styles/tokens.css', 'package.json']) {
      assert.equal(changesBehaviour(path), true, path);
    }
    for (const path of ['docs/glossary.md', 'README.md', 'convex/_generated/api.d.ts']) {
      assert.equal(changesBehaviour(path), false, path);
    }
  });
});

describe('selecting changed e2e tests', () => {
  it('reads the branch-side lines of each hunk', () => {
    assert.deepEqual(changedLines('@@ -3 +4,2 @@ x\n+a\n+b\n@@ -9,2 +11,0 @@\n-c\n'), [4, 5, 11]);
  });

  it('picks the test whose text holds the changed line', () => {
    assert.deepEqual(touchedTests([10, 30, 50], [31, 45]), [30]);
  });

  it('picks every test when only shared code above them changed', () => {
    assert.deepEqual(touchedTests([10, 30], [2]), [10, 30]);
  });
});

describe('comparing the two runs', () => {
  it('keeps a test that fails without the change, with its first error line', () => {
    const { rows, failures } = compare(
      ran(result('refuses a stale save', true), result('still lists', true)),
      ran(
        result('refuses a stale save', false, '\n\u001b[31mexpected 1 to be 2\u001b[39m\nat x'),
        result('still lists', true),
      ),
    );
    assert.deepEqual(failures, []);
    assert.deepEqual(
      rows.map(({ title, before, ran }) => ({ title, before, ran })),
      [{ title: 'refuses a stale save', before: 'expected 1 to be 2', ran: true }],
    );
  });

  it('marks a test whose file cannot load without the change, with the load error', () => {
    const [row] = compare(ran(result('new mutation', true)), neverLoaded).rows;
    assert.equal(row.ran, false);
    assert.equal(row.before, 'cannot run: Cannot find module ./new');
  });

  it('does not count a test that the run without the change says nothing about', () => {
    assert.deepEqual(compare(ran(result('a', true)), ran()).rows, []);
  });
});

describe('the verdict', () => {
  const none = { failures: [], rows: [], reason: undefined };

  it('fails when a changed test fails, whatever the reason says', () => {
    const failures = [result('a', false)];
    assert.equal(verdict({ ...none, changed: APP_CHANGE, failures, reason: 'x' }).ok, false);
  });

  it('passes when a test tells the two versions apart, and counts the ones that ran before', () => {
    const { rows } = compare(ran(result('a', true)), ran(result('a', false)));
    const { ok, headline } = verdict({ ...none, changed: APP_CHANGE, rows });
    assert.equal(ok, true);
    assert.match(headline, /PASS, 1 .*\(1 ran and failed without it\)/);
  });

  it('fails a behaviour change whose tests all pass without it', () => {
    const { ok, headline } = verdict({ ...none, changed: APP_CHANGE });
    assert.equal(ok, false);
    assert.match(headline, /MISSING/);
  });

  it('accepts a stated reason for a behaviour change with nothing to show', () => {
    const { ok, headline } = verdict({ ...none, changed: APP_CHANGE, reason: 'version bump' });
    assert.equal(ok, true);
    assert.equal(headline, 'Proof: none, version bump');
  });

  it('needs no proof for docs and tests alone', () => {
    assert.equal(verdict({ ...none, changed: ['docs/a.md', 'e2e/a.spec.ts'] }).ok, true);
  });
});

describe('the reason in the PR body', () => {
  it('reads the line and ignores the template comment and an empty reason', () => {
    assert.equal(noProofReason('x\nProof: none, a rename\r\ny'), 'a rename');
    assert.equal(noProofReason('<!-- Proof: none, <reason> -->'), undefined);
    assert.equal(noProofReason('Proof: none,\n\nnext'), undefined);
  });
});

describe('reading the reports', () => {
  it('reads Vitest results and leaves skipped tests out', () => {
    const report = {
      testResults: [
        {
          name: '/repo/convex/a.test.ts',
          assertionResults: [
            { fullName: 'a b', status: 'passed', failureMessages: [] },
            { fullName: 'a c', status: 'skipped', failureMessages: [] },
          ],
        },
      ],
    };
    assert.deepEqual(vitestOutcome(report, 'convex', '/repo').results, [
      { suite: 'convex', file: 'convex/a.test.ts', title: 'a b', passed: true, error: '' },
    ]);
  });

  it('keeps the load error of a Vitest file that never started', () => {
    const report = {
      testResults: [
        { name: '/repo/convex/a.test.ts', status: 'failed', message: 'no', assertionResults: [] },
      ],
    };
    const { broken } = vitestOutcome(report, 'convex', '/repo');
    assert.deepEqual([...broken], [['convex/a.test.ts', 'no']]);
  });

  it('finds the error of an Angular build, and none in a run that ended another way', () => {
    assert.equal(
      buildError('x\n\u001b[31m✘ [ERROR] TS2307: Cannot find a\u001b[0m\n'),
      'TS2307: Cannot find a',
    );
    assert.equal(buildError('Killed'), undefined);
  });

  it('separates a script test file that cannot load from its tests', () => {
    const line = (title, passed) =>
      JSON.stringify({ file: '/repo/scripts/a.test.mjs', title, passed, error: 'no' });
    const { results, broken } = nodeOutcome(
      [line('group a', true), line('scripts/a.test.mjs', false)].join('\n'),
      '/repo',
    );
    assert.deepEqual(
      results.map(({ title }) => title),
      ['group a'],
    );
    assert.deepEqual([...broken], [['scripts/a.test.mjs', 'no']]);
  });

  it('names a node test after its groups, so equal titles stay apart', () => {
    const dir = mkdtempSync(join(tmpdir(), 'proof-reporter-'));
    try {
      const file = join(dir, 'a.test.mjs');
      writeFileSync(
        file,
        `import { describe, it } from 'node:test';
         describe('one', () => { it('same', () => {}); });
         describe('two', () => { it('same', () => { throw new Error('boom'); }); });`,
      );
      const reporter = join(import.meta.dirname, 'proof-node-reporter.mjs');
      const { stdout } = spawnSync(
        process.execPath,
        ['--test', `--test-reporter=${reporter}`, file],
        { cwd: dir, encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined } },
      );
      assert.deepEqual(
        nodeOutcome(stdout, dir).results.map(({ title, passed }) => [title, passed]),
        [
          ['one same', true],
          ['two same', false],
        ],
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reads nested Playwright results per project', () => {
    const test = (projectName, status) => ({
      projectName,
      status,
      results: [
        {
          status: 'timedOut',
          errors: [
            { message: 'Test timeout of 30000ms exceeded.' },
            { message: "locator.click: Test timeout\n  - waiting for getByRole('button')" },
          ],
        },
      ],
    });
    const spec = {
      title: 'saves',
      line: 7,
      file: 'a.spec.ts',
      tests: [test('mobile', 'expected'), test('desktop', 'unexpected')],
    };
    const report = { suites: [{ title: 'a.spec.ts', suites: [{ title: 'form', specs: [spec] }] }] };
    assert.deepEqual(
      playwrightResults(report).map(({ file, title, line, passed }) => [file, title, line, passed]),
      [
        ['e2e/a.spec.ts', 'form saves [mobile]', 7, true],
        ['e2e/a.spec.ts', 'form saves [desktop]', 7, false],
      ],
    );
    assert.equal(playwrightResults(report)[0].error, "timed out waiting for getByRole('button')");
  });
});

describe('the table', () => {
  it('counts the tests that cannot run without the change in one row per file', () => {
    const { rows } = compare(ran(result('a', true), result('b', true)), neverLoaded);
    const text = markdown({ headline: 'Proof: PASS', rows, failures: [] });
    assert.ok(text.includes('`convex/leagues.test.ts`: 2 test(s) | cannot run'));
    assert.equal(text.split('\n').filter((line) => line.startsWith('| `')).length, 1);
  });

  it('escapes pipes so a title cannot break it', () => {
    const { rows } = compare(ran(result('a | b', true)), ran(result('a | b', false, 'x | y')));
    const text = markdown({ headline: 'Proof: PASS', rows, failures: [] });
    assert.ok(text.includes('a \\| b | x \\| y |'));
  });
});
