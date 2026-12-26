// Runs the branch's changed tests twice: on the branch, where they must pass, and on the merge base
// with only the test files taken from the branch, where at least one must fail.
import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const DEFAULT_BASE = 'origin/main';
const ERROR_LENGTH = 160;
const ANSI = new RegExp(String.raw`\u001b\[[0-9;]*m`, 'g');

/** @typedef {'convex' | 'angular' | 'scripts' | 'e2e'} Suite */
/** @typedef {{ suite: Suite, file: string, title: string, passed: boolean, error: string }} Result */
/** @typedef {{ suite: Suite, file: string, title: string, before: string, ran: boolean }} ProofRow */

/** @type {[Suite, RegExp][]} */
const SUITES = [
  ['e2e', /^e2e\/.*\.spec\.ts$/],
  ['convex', /^convex\/.*\.test\.ts$/],
  ['angular', /^src\/.*\.spec\.ts$/],
  ['scripts', /^scripts\/.*\.test\.mjs$/],
];

const TEST_SUPPORT = /^(?:e2e|scripts\/fixtures)\/|^src\/(?:.*\/)?testing\/|^convex\/testing\.ts$/;
const E2E_HARNESS =
  /^(?:playwright\.config\.ts|scripts\/(?:e2e[\w-]*|convex-cli-proxy|host-suspend|own-specs|serve-ssr)\.mjs)$/;

/** @param {string} path @returns {Suite | undefined} */
export function suiteOf(path) {
  return SUITES.find(([, pattern]) => pattern.test(path))?.[0];
}

/** @param {string} path */
export const isTestSide = (path) => suiteOf(path) !== undefined || TEST_SUPPORT.test(path);

/** @param {string} path */
export const changesBehaviour = (path) =>
  !isTestSide(path) &&
  !/^(?:docs|design|\.claude)\/|\.md$/.test(path) &&
  !/^convex\/_generated\//.test(path);

/** @param {string} body @returns {string | undefined} */
export function noProofReason(body) {
  const visible = body.replace(/<!--[\s\S]*?-->/g, '');
  return /^Proof: none, *(\S.*)$/im.exec(visible)?.[1].trim();
}

/**
 * @param {string} diff `git diff --unified=0` of one file
 * @returns {number[]} changed line numbers on the branch side
 */
export function changedLines(diff) {
  const lines = [];
  for (const [, start, count = '1'] of diff.matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm)) {
    for (let i = 0; i < Math.max(1, Number(count)); i++) lines.push(Number(start) + i);
  }
  return lines;
}

/**
 * @param {number[]} testLines first line of each test in the file
 * @param {number[]} changed
 * @returns {number[]} the tests whose text holds a changed line; every test when a line is above them
 */
export function touchedTests(testLines, changed) {
  const sorted = [...new Set(testLines)].sort((a, b) => a - b);
  const touched = new Set();
  for (const line of changed) {
    const owner = sorted.findLast((start) => start <= line);
    if (owner === undefined) continue;
    touched.add(owner);
  }
  return touched.size > 0 ? [...touched] : sorted;
}

const keyOf = ({ suite, file, title }) => `${suite}\0${file}\0${title}`;
const firstLine = (text) =>
  text
    .replace(ANSI, '')
    .split('\n')
    .map((line) => line.trim())
    .find(Boolean)
    ?.slice(0, ERROR_LENGTH) ?? 'failed';

/**
 * @param {Result[]} head
 * @param {Result[]} base
 * @returns {{ failures: Result[], rows: ProofRow[] }}
 */
export function compare(head, base) {
  const before = new Map(base.map((result) => [keyOf(result), result]));
  const failures = head.filter((result) => !result.passed);
  const rows = head
    .filter((result) => result.passed && before.get(keyOf(result))?.passed !== true)
    .map(({ suite, file, title }) => {
      const earlier = before.get(keyOf({ suite, file, title }));
      return {
        suite,
        file,
        title,
        ran: earlier !== undefined,
        before: earlier ? firstLine(earlier.error) : 'cannot run: the code it uses does not exist',
      };
    });
  return { failures, rows };
}

/**
 * @param {{ changed: string[], failures: Result[], rows: ProofRow[], reason: string | undefined }} input
 * @returns {{ ok: boolean, headline: string }}
 */
export function verdict({ changed, failures, rows, reason }) {
  if (failures.length > 0) {
    return { ok: false, headline: `Proof: FAIL, ${failures.length} changed test(s) fail` };
  }
  if (rows.length > 0) {
    const ran = rows.filter((row) => row.ran).length;
    return {
      ok: true,
      headline: `Proof: PASS, ${rows.length} test(s) pass with this change and not without it (${ran} ran and failed without it)`,
    };
  }
  if (!changed.some(changesBehaviour)) {
    return { ok: true, headline: 'Proof: not needed, no behaviour changed' };
  }
  if (reason !== undefined) return { ok: true, headline: `Proof: none, ${reason}` };
  return {
    ok: false,
    headline:
      'Proof: MISSING, no changed test fails without this change. Add one, or write `Proof: none, <reason>` in the PR body',
  };
}

const cell = (text) => text.replaceAll('|', '\\|').replaceAll('\n', ' ');

/** @param {{ headline: string, rows: ProofRow[], failures: Result[] }} input */
export function markdown({ headline, rows, failures }) {
  const lines = [headline];
  if (failures.length > 0) {
    lines.push('', '| Failing test | Error |', '| --- | --- |');
    for (const { file, title, error } of failures) {
      lines.push(`| \`${file}\`: ${cell(title)} | ${cell(firstLine(error))} |`);
    }
  }
  if (rows.length > 0) {
    lines.push('', '| Passes with this change | Without it |', '| --- | --- |');
    for (const { file, title, before } of rows.filter((row) => row.ran)) {
      lines.push(`| \`${file}\`: ${cell(title)} | ${cell(before)} |`);
    }
    const newOnly = Map.groupBy(
      rows.filter((row) => !row.ran),
      (row) => row.file,
    );
    for (const [file, tests] of newOnly) {
      lines.push(`| \`${file}\`: ${tests.length} test(s) | ${tests[0].before} |`);
    }
  }
  return `${lines.join('\n')}\n`;
}

function git(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1024 ** 3 });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout;
}

function run(command, args, { cwd, env = {} }) {
  const result = spawnSync(command, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: ['ignore', process.stderr, process.stderr],
  });
  if (result.error) throw result.error;
}

const readJson = (path) => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : undefined);

/** @param {any} report @param {Suite} suite @param {string} cwd @returns {Result[]} */
export function vitestResults(report, suite, cwd) {
  return (report?.testResults ?? []).flatMap(({ name, assertionResults }) =>
    assertionResults
      .filter(({ status }) => status === 'passed' || status === 'failed')
      .map(({ fullName, status, failureMessages }) => ({
        suite,
        file: relative(cwd, name),
        title: fullName,
        passed: status === 'passed',
        error: failureMessages?.[0] ?? '',
      })),
  );
}

/** @param {string} text @returns {string | undefined} what a timed-out Playwright step waited for */
function timeoutReason(text) {
  const waited = /waiting for (.+)/.exec(text.replace(ANSI, ''))?.[1];
  return waited && /timeout/i.test(text) ? `timed out waiting for ${waited}` : undefined;
}

/** @param {any} report @returns {(Result & { line: number, skipped: boolean })[]} */
export function playwrightResults(report) {
  const results = [];
  const visit = (suite, titles) => {
    for (const { title, line, file, tests } of suite.specs ?? []) {
      for (const test of tests) {
        const last = test.results.at(-1);
        const text = (last?.errors ?? []).map((error) => error.message ?? '').join('\n');
        results.push({
          suite: 'e2e',
          file: `e2e/${file}`,
          title: [...titles, title, `[${test.projectName}]`].join(' '),
          line,
          skipped: test.status === 'skipped',
          passed: test.status === 'expected' || test.status === 'flaky',
          error: timeoutReason(text) ?? (text || last?.status || ''),
        });
      }
    }
    for (const child of suite.suites ?? []) visit(child, [...titles, child.title]);
  };
  for (const file of report?.suites ?? []) visit(file, []);
  return results;
}

/** @type {Record<Exclude<Suite, 'e2e'>, (cwd: string, files: string[], out: string) => Result[]>} */
const RUNNERS = {
  convex: (cwd, files, out) => {
    const report = join(out, 'convex.json');
    const args = ['vitest', 'run', '--config', 'vitest.config.mts', ...files];
    run('npx', [...args, '--reporter=json', `--outputFile=${report}`], { cwd });
    return vitestResults(readJson(report), 'convex', cwd);
  },
  angular: (cwd, files, out) => {
    const report = join(out, 'angular.json');
    const includes = files.map((file) => `--include=${file}`);
    const args = ['ng', 'test', '--watch=false', ...includes];
    run('npx', [...args, '--reporters=json', `--output-file=${report}`], { cwd });
    return vitestResults(readJson(report), 'angular', cwd);
  },
  scripts: (cwd, files, out) => {
    const report = join(out, 'scripts.jsonl');
    const reporter = join(ROOT, 'scripts', 'proof-node-reporter.mjs');
    run(
      process.execPath,
      [
        '--test',
        '--test-timeout=60000',
        `--test-reporter=${reporter}`,
        `--test-reporter-destination=${report}`,
        ...files,
      ],
      { cwd, env: { NODE_TEST_CONTEXT: undefined } },
    );
    if (!existsSync(report)) return [];
    return readFileSync(report, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line))
      .filter(({ file, title }) => title !== file)
      .map(({ file, title, passed, error }) => ({
        suite: 'scripts',
        file: relative(cwd, file),
        title,
        passed,
        error,
      }));
  },
};

/** @param {string} cwd @param {string[]} filters @param {string} name @returns {Result[]} */
function runE2e(cwd, filters, name) {
  const report = join(cwd, 'test-results', name, 'results.json');
  rmSync(report, { force: true });
  run('npm', ['run', 'e2e', '--', ...filters, '--retries=0', '--trace=off'], {
    cwd,
    // Playwright's recorder is missing from cloud sessions, so only CI records.
    env: { E2E_RUN_NAME: name, E2E_VIDEO: process.env['GITHUB_ACTIONS'] === 'true' ? '1' : '0' },
  });
  return playwrightResults(readJson(report)).filter(({ skipped }) => !skipped);
}

/** @param {string[]} files @param {(file: string) => string} diffOf @returns {string[]} */
function changedE2eTests(files, diffOf) {
  const listed = spawnSync('npx', ['playwright', 'test', '--list', '--reporter=json', ...files], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 1024 ** 3,
    env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_NAME: undefined },
  });
  const tests = playwrightResults(JSON.parse(listed.stdout));
  return files.flatMap((file) => {
    const lines = tests.filter((test) => test.file === file).map((test) => test.line);
    return touchedTests(lines, changedLines(diffOf(file))).map((line) => `${file}:${line}`);
  });
}

/** @param {string} dir @param {string} base @param {(path: string) => boolean} take */
function overlay(dir, base, take) {
  for (const path of git(ROOT, ['diff', '--no-renames', '--name-only', base, 'HEAD'])
    .split('\n')
    .filter(Boolean)) {
    if (!take(path)) continue;
    const target = join(dir, path);
    rmSync(target, { force: true });
    if (!existsSync(join(ROOT, path))) continue;
    mkdirSync(dirname(target), { recursive: true });
    cpSync(join(ROOT, path), target);
  }
}

/** @param {boolean} ok @param {string} text */
function publish(ok, text) {
  console.log(text);
  if (process.env['GITHUB_STEP_SUMMARY']) appendFileSync(process.env['GITHUB_STEP_SUMMARY'], text);
  if (process.env['GITHUB_ACTIONS'] === 'true') {
    const escaped = text.replaceAll('%', '%25').replaceAll('\r', '').replaceAll('\n', '%0A');
    console.log(`::${ok ? 'notice' : 'error'} title=proof::${escaped}`);
  }
}

export function main({ env = process.env } = {}) {
  const dirty = git(ROOT, ['status', '--porcelain', '--untracked-files=no']);
  if (dirty !== '') {
    console.error('proof: commit your changes first; the proof belongs to a commit');
    return 2;
  }
  const base = git(ROOT, ['merge-base', env['PROOF_BASE'] || DEFAULT_BASE, 'HEAD']).trim();
  const changed = git(ROOT, ['diff', '--no-renames', '--name-only', base, 'HEAD'])
    .split('\n')
    .filter(Boolean);
  const files = changed.filter((path) => existsSync(join(ROOT, path)));
  const inSuite = (suite) => files.filter((path) => suiteOf(path) === suite);
  const reason = noProofReason(env['PR_BODY'] ?? '');

  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'proof-')));
  const baseTree = join(scratch, 'base');
  const outOf = (side) => {
    const dir = join(scratch, side);
    mkdirSync(dir, { recursive: true });
    return dir;
  };
  try {
    const suites = /** @type {const} */ (['convex', 'angular', 'scripts']).filter(
      (suite) => inSuite(suite).length > 0,
    );
    const e2eFiles = inSuite('e2e');
    const e2eTests =
      e2eFiles.length === 0
        ? []
        : changedE2eTests(e2eFiles, (file) =>
            git(ROOT, ['diff', '--unified=0', base, 'HEAD', '--', file]),
          );
    const head = suites.flatMap((suite) => RUNNERS[suite](ROOT, inSuite(suite), outOf('head')));
    if (e2eTests.length > 0) {
      const results = runE2e(ROOT, e2eTests, 'proof');
      if (results.length === 0) throw new Error('proof: the changed e2e tests did not run');
      head.push(...results);
    }

    const before = [];
    const headPasses = head.every((result) => result.passed);
    if (headPasses && head.length > 0 && changed.some(changesBehaviour)) {
      git(ROOT, ['worktree', 'add', '--detach', '--quiet', baseTree, base]);
      symlinkSync(join(ROOT, 'node_modules'), join(baseTree, 'node_modules'), 'dir');
      overlay(baseTree, base, isTestSide);
      for (const suite of suites) {
        before.push(...RUNNERS[suite](baseTree, inSuite(suite), outOf('before')));
      }
      if (e2eTests.length > 0) {
        overlay(baseTree, base, (path) => E2E_HARNESS.test(path));
        before.push(...runE2e(baseTree, e2eTests, 'proof-before'));
      }
    }
    const { failures, rows } = headPasses ? compare(head, before) : compare(head, head);
    const shown = changed.some(changesBehaviour) ? rows : [];
    const { ok, headline } = verdict({ changed, failures, rows: shown, reason });
    publish(ok, markdown({ headline, rows: shown, failures }));
    return ok ? 0 : 1;
  } finally {
    if (existsSync(baseTree)) git(ROOT, ['worktree', 'remove', '--force', baseTree]);
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  process.exitCode = main();
}
