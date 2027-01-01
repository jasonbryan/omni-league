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
import { dirname, join, relative, resolve } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const DEFAULT_BASE = 'origin/main';
const NODE_REPORTER = join(ROOT, 'scripts', 'proof-node-reporter.mjs');
const ERROR_LENGTH = 160;
const ANSI = new RegExp(String.raw`\u001b\[[0-9;]*m`, 'g');

const SUITES = [
  ['e2e', /^e2e\/.*\.spec\.ts$/],
  ['convex', /^convex\/.*\.test\.ts$/],
  ['browser', /^src\/.*\.browser\.spec\.ts$/],
  ['angular', /^src\/.*\.spec\.ts$/],
  ['scripts', /^scripts\/.*\.test\.mjs$/],
];

const TEST_SUPPORT = /^(?:e2e|scripts\/fixtures)\/|^src\/(?:.*\/)?testing\/|^convex\/testing\.ts$/;
const E2E_HARNESS =
  /^(?:playwright\.config\.ts|scripts\/(?:e2e[\w-]*|convex-cli-proxy|host-suspend|serve-ssr)\.mjs)$/;

export function suiteOf(path) {
  return SUITES.find(([, pattern]) => pattern.test(path))?.[0];
}

export const isTestSide = (path) => suiteOf(path) !== undefined || TEST_SUPPORT.test(path);

export const changesBehaviour = (path) =>
  !isTestSide(path) &&
  !/^(?:docs|design|\.claude)\/|\.md$/.test(path) &&
  !/^convex\/_generated\//.test(path);

export function noProofReason(body) {
  const visible = body.replace(/<!--[\s\S]*?-->/g, '');
  return /^Proof: none, *(\S.*)$/im.exec(visible)?.[1].trim();
}

export function changedLines(diff) {
  const lines = [];
  for (const [, start, count = '1'] of diff.matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm)) {
    for (let i = 0; i < Math.max(1, Number(count)); i++) lines.push(Number(start) + i);
  }
  return lines;
}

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

export function compare(head, base) {
  const before = new Map(base.results.map((result) => [keyOf(result), result]));
  const failures = head.results.filter((result) => !result.passed);
  const rows = head.results.flatMap(({ suite, file, title, passed }) => {
    const row = { suite, file, title };
    const earlier = before.get(keyOf(row));
    if (!passed || earlier?.passed) return [];
    if (earlier) return [{ ...row, ran: true, before: firstLine(earlier.error) }];
    const loadError = base.broken.get(file);
    if (loadError === undefined) return [];
    return [{ ...row, ran: false, before: `cannot run: ${firstLine(loadError)}` }];
  });
  return { failures, rows };
}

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

export function markdown({ headline, rows, failures, note = '' }) {
  const lines = [headline, ...(note ? ['', note] : [])];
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
    encoding: 'utf8',
    maxBuffer: 1024 ** 3,
  });
  if (result.error) throw result.error;
  const output = `${result.stdout}${result.stderr}`;
  process.stderr.write(output);
  return output;
}

const readJson = (path) => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : undefined);

export function vitestOutcome(report, suite, cwd) {
  const broken = new Map();
  const results = report.testResults.flatMap(({ name, status, message, assertionResults }) => {
    const file = relative(cwd, name);
    if (status === 'failed' && assertionResults.length === 0) broken.set(file, message);
    return assertionResults
      .filter((test) => test.status === 'passed' || test.status === 'failed')
      .map(({ fullName, status: outcome, failureMessages }) => ({
        suite,
        file,
        title: fullName,
        passed: outcome === 'passed',
        error: failureMessages?.[0] ?? '',
      }));
  });
  return { results, broken };
}

export function buildError(output) {
  return /\[ERROR\] (.+)/.exec(output.replace(ANSI, ''))?.[1];
}

const merge = (outcomes) => ({
  results: outcomes.flatMap(({ results }) => results),
  broken: new Map(outcomes.flatMap(({ broken }) => [...broken])),
});

function timeoutReason(text) {
  const waited = /waiting for (.+)/.exec(text.replace(ANSI, ''))?.[1];
  return waited && /timeout/i.test(text) ? `timed out waiting for ${waited}` : undefined;
}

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

const ANGULAR_COMMANDS = {
  angular: ['ng', 'test', '--watch=false'],
  browser: ['ng', 'run', 'omni-league:test-browser'],
};

function runAngular(suite, cwd, files, out) {
  const report = join(out, `${suite}.json`);
  rmSync(report, { force: true });
  const includes = files.map((file) => `--include=${file}`);
  const args = [...ANGULAR_COMMANDS[suite], ...includes];
  const output = run('npx', [...args, '--reporters=json', `--output-file=${report}`], { cwd });
  const json = readJson(report);
  if (json !== undefined) return vitestOutcome(json, suite, cwd);
  const error = buildError(output);
  if (error === undefined) throw new Error('proof: the Angular tests ended without a report');
  if (files.length > 1) return merge(files.map((file) => runAngular(suite, cwd, [file], out)));
  return { results: [], broken: new Map([[files[0], error]]) };
}

const RUNNERS = {
  angular: (cwd, files, out) => runAngular('angular', cwd, files, out),
  browser: (cwd, files, out) => runAngular('browser', cwd, files, out),
  convex: (cwd, files, out) => {
    const report = join(out, 'convex.json');
    const args = ['vitest', 'run', '--config', 'vitest.config.mts', ...files];
    run('npx', [...args, '--reporter=json', `--outputFile=${report}`], { cwd });
    const json = readJson(report);
    if (json === undefined) throw new Error('proof: the Convex tests ended without a report');
    return vitestOutcome(json, 'convex', cwd);
  },
  scripts: (cwd, files, out) => {
    const report = join(out, 'scripts.jsonl');
    const args = ['--test', '--test-timeout=60000', `--test-reporter=${NODE_REPORTER}`];
    run(process.execPath, [...args, `--test-reporter-destination=${report}`, ...files], {
      cwd,
      env: { NODE_TEST_CONTEXT: undefined },
    });
    if (!existsSync(report)) throw new Error('proof: the script tests ended without a report');
    return nodeOutcome(readFileSync(report, 'utf8'), cwd);
  },
};

export function nodeOutcome(jsonLines, cwd) {
  const results = [];
  const broken = new Map();
  for (const line of jsonLines.split('\n').filter(Boolean)) {
    const { file: path, title, passed, error } = JSON.parse(line);
    const file = relative(cwd, path);
    if (resolve(cwd, title) === path) {
      if (!passed) broken.set(file, error);
    } else {
      results.push({ suite: 'scripts', file, title, passed, error });
    }
  }
  return { results, broken };
}

function runE2e(cwd, filters, name) {
  const report = join(cwd, 'test-results', name, 'results.json');
  rmSync(report, { force: true });
  run('npm', ['run', 'e2e', '--', ...filters, '--retries=0', '--trace=off'], {
    cwd,
    env: { E2E_RUN_NAME: name, E2E_VIDEO: process.env['GITHUB_ACTIONS'] === 'true' ? '1' : '0' },
  });
  const results = playwrightResults(readJson(report)).filter(({ skipped }) => !skipped);
  return results.length === 0 ? undefined : { results, broken: new Map() };
}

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
    const suites = ['convex', 'angular', 'scripts', 'browser'].filter(
      (suite) => inSuite(suite).length > 0,
    );
    const e2eFiles = inSuite('e2e');
    const e2eTests =
      e2eFiles.length === 0
        ? []
        : changedE2eTests(e2eFiles, (file) =>
            git(ROOT, ['diff', '--unified=0', base, 'HEAD', '--', file]),
          );
    const ran = suites.map((suite) => RUNNERS[suite](ROOT, inSuite(suite), outOf('head')));
    if (e2eTests.length > 0) {
      const outcome = runE2e(ROOT, e2eTests, 'proof');
      if (outcome === undefined) throw new Error('proof: the changed e2e tests did not run');
      ran.push(outcome);
    }
    const head = merge(ran);
    for (const [file, error] of head.broken) {
      const suite = suiteOf(file) ?? 'scripts';
      head.results.push({ suite, file, title: 'loads', passed: false, error });
    }

    const before = [];
    let note = '';
    const behaviour = changed.some(changesBehaviour);
    const headPasses = head.results.every((result) => result.passed);
    if (headPasses && head.results.length > 0 && behaviour) {
      git(ROOT, ['worktree', 'add', '--detach', '--quiet', baseTree, base]);
      symlinkSync(join(ROOT, 'node_modules'), join(baseTree, 'node_modules'), 'dir');
      overlay(baseTree, base, isTestSide);
      for (const suite of suites) {
        if (suite === 'browser') overlay(baseTree, base, (path) => path === 'angular.json');
        before.push(RUNNERS[suite](baseTree, inSuite(suite), outOf('before')));
        if (suite === 'browser') git(baseTree, ['checkout', base, '--', 'angular.json']);
      }
      if (e2eTests.length > 0) {
        overlay(baseTree, base, (path) => E2E_HARNESS.test(path));
        const outcome = runE2e(baseTree, e2eTests, 'proof-before');
        if (outcome) before.push(outcome);
        else note = 'The browser tests could not start without this change, so they do not count.';
      }
    }
    const { failures, rows } = compare(head, merge(before));
    const { ok, headline } = verdict({ changed, failures, rows, reason });
    publish(ok, markdown({ headline, rows, failures, note }));
    return ok ? 0 : 1;
  } finally {
    if (existsSync(baseTree)) git(ROOT, ['worktree', 'remove', '--force', baseTree]);
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  process.exitCode = main();
}
