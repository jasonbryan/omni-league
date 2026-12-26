import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  changedLines,
  changesBehaviour,
  compare,
  isTestSide,
  markdown,
  noProofReason,
  playwrightResults,
  suiteOf,
  touchedTests,
  verdict,
  vitestResults,
} from './proof.mjs';

const result = (title, passed, error = '') => ({
  suite: /** @type {const} */ ('convex'),
  file: 'convex/leagues.test.ts',
  title,
  passed,
  error,
});
const APP_CHANGE = ['convex/leagues.ts', 'convex/leagues.test.ts'];

describe('which files count', () => {
  it('names the suite of a test file', () => {
    assert.equal(suiteOf('convex/leagues.test.ts'), 'convex');
    assert.equal(suiteOf('src/app/a.spec.ts'), 'angular');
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
      [result('refuses a stale save', true), result('still lists', true)],
      [
        result('refuses a stale save', false, '\n\u001b[31mexpected 1 to be 2\u001b[39m\nat x'),
        result('still lists', true),
      ],
    );
    assert.deepEqual(failures, []);
    assert.deepEqual(
      rows.map(({ title, before, ran }) => ({ title, before, ran })),
      [{ title: 'refuses a stale save', before: 'expected 1 to be 2', ran: true }],
    );
  });

  it('marks a test that could not run without the change', () => {
    const [row] = compare([result('new mutation', true)], []).rows;
    assert.equal(row.ran, false);
    assert.match(row.before, /cannot run/);
  });
});

describe('the verdict', () => {
  const none = { failures: [], rows: [], reason: undefined };

  it('fails when a changed test fails, whatever the reason says', () => {
    const failures = [result('a', false)];
    assert.equal(verdict({ ...none, changed: APP_CHANGE, failures, reason: 'x' }).ok, false);
  });

  it('passes when a test tells the two versions apart, and counts the ones that ran before', () => {
    const { rows } = compare([result('a', true), result('b', true)], [result('a', false)]);
    const { ok, headline } = verdict({ ...none, changed: APP_CHANGE, rows });
    assert.equal(ok, true);
    assert.match(headline, /PASS, 2 .*\(1 ran and failed without it\)/);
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
    assert.deepEqual(vitestResults(report, 'convex', '/repo'), [
      { suite: 'convex', file: 'convex/a.test.ts', title: 'a b', passed: true, error: '' },
    ]);
    assert.deepEqual(vitestResults(undefined, 'convex', '/repo'), []);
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
    const { rows } = compare([result('a', true), result('b', true)], []);
    const text = markdown({ headline: 'Proof: PASS', rows, failures: [] });
    assert.ok(text.includes('`convex/leagues.test.ts`: 2 test(s) | cannot run'));
    assert.equal(text.split('\n').filter((line) => line.startsWith('| `')).length, 1);
  });

  it('escapes pipes so a title cannot break it', () => {
    const { rows } = compare([result('a | b', true)], [result('a | b', false, 'x | y')]);
    const text = markdown({ headline: 'Proof: PASS', rows, failures: [] });
    assert.ok(text.includes('a \\| b | x \\| y |'));
  });
});
