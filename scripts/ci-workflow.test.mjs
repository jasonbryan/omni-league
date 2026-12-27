import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const workflow = readFileSync(
  join(import.meta.dirname, '..', '.github', 'workflows', 'ci.yml'),
  'utf8',
);

const job = (name) =>
  new RegExp(`^ {2}${name}:\\n([\\s\\S]*?)(?=^ {2}\\S|(?![\\s\\S]))`, 'm').exec(workflow)?.[1] ??
  '';

function stepsOf(name) {
  const steps = [];
  for (const [, block] of job(name).matchAll(/^ {6}- ([\s\S]*?)(?=^ {6}- |(?![\s\S]))/gm)) {
    const step = /^\s*name: (.+)$/m.exec(block)?.[1];
    if (step) steps.push({ name: step, condition: /^ {8}if: (.+)$/m.exec(block)?.[1] ?? '' });
  }
  return steps;
}

/** @param {string} jobName @param {string} step @param {NodeJS.ProcessEnv} env */
function runStep(jobName, step, env) {
  const block = new RegExp(
    `^ {6}- name: ${step}\\n(?: {8}.*\\n)*? {8}run: \\|\\n((?: {10}.*\\n)+)`,
    'm',
  );
  const script = block.exec(job(jobName))?.[1];
  assert.ok(script, `${jobName}: step ${step} not found`);
  return spawnSync('bash', ['-e', '-c', script], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
}

describe('ci workflow', () => {
  it('runs the whole e2e suite for an app change, through e2e.yml', () => {
    assert.match(job('e2e'), /^ {4}if: \$\{\{ needs\.scope\.outputs\.app == 'true' \}\}$/m);
    assert.match(job('e2e'), /^ {4}uses: \.\/\.github\/workflows\/e2e\.yml$/m);
  });

  it('runs the app-only static checks only for app scope', () => {
    const conditions = new Map(stepsOf('static').map(({ name, condition }) => [name, condition]));
    for (const name of ['audit signatures', 'build']) {
      assert.match(conditions.get(name) ?? '', /needs\.scope\.outputs\.app == 'true'/, name);
    }
    assert.match(conditions.get('typecheck') ?? '', /outputs\.typecheck == 'true'/);
    assert.match(conditions.get('actionlint') ?? '', /outputs\.checks == 'true'/);
    assert.doesNotMatch(conditions.get('format:check') ?? '', /outputs/);
  });

  it('reports every static check, also after one failed', () => {
    for (const { name, condition } of stepsOf('static')) {
      if (name !== 'release age') assert.match(condition, /!cancelled\(\)/, name);
    }
  });

  it('picks the suites from the scope', () => {
    const suites = (APP, CHECKS) => {
      const dir = mkdtempSync(join(tmpdir(), 'ci-suites-'));
      try {
        const output = join(dir, 'output');
        assert.equal(runStep('scope', 'suites', { APP, CHECKS, GITHUB_OUTPUT: output }).status, 0);
        return JSON.parse(readFileSync(output, 'utf8').replace('suites=', ''));
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };
    assert.deepEqual(suites('false', 'false'), []);
    assert.deepEqual(suites('false', 'true'), ['lint', 'test:scripts']);
    assert.deepEqual(suites('true', 'true'), [
      'lint',
      'test:scripts',
      'test',
      'test:browser',
      'test:convex',
    ]);
  });

  it('ends ci green only when every job it needed passed', () => {
    const status = (SCOPE, STATIC, SUITES, SUITE, APP = 'false', E2E = 'skipped') =>
      runStep('ci', 'result', { SCOPE, STATIC, SUITES, SUITE, APP, E2E }).status;
    assert.equal(status('success', 'success', '["lint"]', 'success', 'true', 'success'), 0);
    assert.equal(status('success', 'success', '["lint"]', 'success'), 0);
    assert.equal(status('success', 'success', '[]', 'skipped'), 0);
    for (const result of ['failure', 'cancelled', 'skipped']) {
      assert.equal(status('success', 'success', '["lint"]', result), 1, `suite ${result}`);
      assert.equal(status('success', result, '[]', 'skipped'), 1, `static ${result}`);
      assert.equal(
        status('success', 'success', '["lint"]', 'success', 'true', result),
        1,
        `e2e ${result}`,
      );
      assert.equal(status(result, 'skipped', '', 'skipped'), 1, `scope ${result}`);
    }
  });

  it('runs the ci check on a draft and after a cancelled or failed job, because a skipped check passes', () => {
    assert.match(job('ci'), /^ {4}needs: \[scope, static, suite, e2e\]$/m);
    assert.match(job('ci'), /^ {4}if: \$\{\{ always\(\) && github\.event_name != 'push' \}\}$/m);
  });

  it('feeds scope from scripts/ci-scope.mjs and falls back to every check', () => {
    assert.match(workflow, /node scripts\/ci-scope\.mjs/);
    assert.match(workflow, /scope=app\\napp=true\\nchecks=true\\ntypecheck=true\\n/);
  });

  it('installs Chromium right before the script and browser tests of an app change', () => {
    const steps = stepsOf('suite');
    const index = steps.findIndex(({ name }) => name === 'chromium');
    assert.equal(steps[index + 1]?.name, 'suite');
    assert.equal(
      steps[index]?.condition,
      `\${{ contains(fromJSON('["test:scripts", "test:browser"]'), matrix.suite) && needs.scope.outputs.app == 'true' }}`,
    );
  });

  it('installs the Chromium headless shell without apt, then checks that it launches', () => {
    const chromium = /^ {6}- name: chromium\n(?: {8}.*\n)*? {8}run: \|\n((?: {10}.*\n)+)/m.exec(
      workflow,
    )?.[1];
    assert.equal(
      chromium,
      '          npx playwright install --only-shell chromium\n          node scripts/chromium-launch.mjs\n',
    );
    assert.doesNotMatch(workflow, /playwright install[^\n]*--with-deps/);
  });

  it('gives the chromium step no limit of its own, so the job limit bounds a fallback', () => {
    const block = /^ {6}- name: chromium\n((?: {8}.*\n)+)/m.exec(workflow)?.[1] ?? '';
    assert.doesNotMatch(block, /timeout-minutes/);
  });

  it('starts no check for a push and a draft PR', () => {
    assert.match(
      job('scope'),
      /^ {4}if: \$\{\{ github\.event_name != 'push' && !github\.event\.pull_request\.draft \}\}$/m,
    );
    for (const name of ['static', 'suite', 'e2e'])
      assert.match(job(name), /^ {4}needs: scope$/m, name);
  });

  it('keeps warm-cache to pushes to main', () => {
    const job = /^ {2}warm-cache:\n([\s\S]*)/m.exec(workflow)?.[1] ?? '';
    assert.match(job, /^ {4}if: \$\{\{ github\.event_name == 'push' \}\}$/m);
  });
});

function scopeScript() {
  const block = /^ {6}- name: scope\n(?: {8}.*\n)*? {8}run: \|\n((?: {10}.*\n|\n)+)/m.exec(
    workflow,
  );
  assert.ok(block, 'scope step run script not found');
  return block[1].replace(/^ {10}/gm, '');
}

// A symlink to `scripts/` would not do for the classifier copy: it runs only when its path is its
// real path.
/** @param {(repo: string) => void} prepare */
function runScopeStep(prepare) {
  const repo = mkdtempSync(join(tmpdir(), 'ci-scope-step-'));
  try {
    const git = (...args) => {
      const result = spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
      assert.equal(result.status, 0, result.stderr);
    };
    git('init', '-q');
    git('config', 'user.email', 'test@example.com');
    git('config', 'user.name', 'test');
    git('config', 'commit.gpgsign', 'false');
    mkdirSync(join(repo, 'scripts'));
    mkdirSync(join(repo, 'e2e'));
    mkdirSync(join(repo, '.github', 'workflows'), { recursive: true });
    copyFileSync(join(import.meta.dirname, 'ci-scope.mjs'), join(repo, 'scripts', 'ci-scope.mjs'));
    writeFileSync(join(repo, 'package.json'), '{"scripts":{"build":"node scripts/build.mjs"}}');
    for (const name of ['netlify.toml', 'angular.json', 'playwright.config.ts']) {
      writeFileSync(join(repo, name), '');
    }
    prepare(repo);
    const output = join(repo, 'github-output');
    writeFileSync(output, '');
    const result = spawnSync('bash', ['-e', '-c', scopeScript()], {
      cwd: repo,
      encoding: 'utf8',
      env: {
        ...process.env,
        GITHUB_OUTPUT: output,
        GITHUB_EVENT_NAME: 'pull_request',
        GITHUB_BASE_REF: 'main',
      },
    });
    return { status: result.status, stdout: result.stdout, outputs: readFileSync(output, 'utf8') };
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
}

describe('the scope step', () => {
  const commit = (repo, message) => {
    for (const args of [
      ['add', 'docs'],
      ['commit', '-q', '-m', message],
    ]) {
      const result = spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
      assert.equal(result.status, 0, result.stderr);
    }
  };
  const writeDoc = (repo, text) => {
    mkdirSync(join(repo, 'docs'), { recursive: true });
    writeFileSync(join(repo, 'docs', 'note.md'), text);
  };

  it('writes the classifier outputs without a warning when git diff succeeds', () => {
    const run = runScopeStep((repo) => {
      writeDoc(repo, 'one\n');
      commit(repo, 'base');
      writeDoc(repo, 'two\n');
      commit(repo, 'change');
    });
    assert.equal(run.status, 0);
    assert.equal(run.outputs, 'scope=docs\napp=false\nchecks=false\ntypecheck=false\n');
    assert.doesNotMatch(run.stdout, /::warning::/);
  });

  it('warns and runs every check when git diff fails (no parent commit)', () => {
    const run = runScopeStep((repo) => {
      writeDoc(repo, 'one\n');
      commit(repo, 'only');
    });
    assert.equal(run.status, 0);
    assert.match(run.stdout, /::warning::scope detection failed; running every check/);
    assert.equal(run.outputs, 'scope=app\napp=true\nchecks=true\ntypecheck=true\n');
  });
});
