import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const workflow = readFileSync(
  join(import.meta.dirname, '..', '.github', 'workflows', 'proof.yml'),
  'utf8',
);
const job = (name) =>
  new RegExp(`^ {2}${name}:\\n([\\s\\S]*?)(?=^ {2}[\\w-]+:\\n|(?![\\s\\S]))`, 'm').exec(
    workflow,
  )?.[1] ?? '';

describe('the Proof workflow', () => {
  it('runs on every push to a PR into main that is ready for review', () => {
    assert.match(
      workflow,
      /^ {2}pull_request:\n {4}types: \[opened, reopened, synchronize, ready_for_review\]\n {4}branches: \[main\]$/m,
    );
    assert.doesNotMatch(workflow, /pull_request_target/);
    for (const name of ['proof', 'select']) {
      assert.match(job(name), /^ {4}if: \$\{\{ !github\.event\.pull_request\.draft \}\}$/m, name);
    }
  });

  it('tests the head commit with the history the merge base needs', () => {
    for (const name of ['proof', 'select', 'own-specs-shard']) {
      assert.match(job(name), /fetch-depth: 0/, name);
      assert.match(job(name), /ref: \$\{\{ github\.event\.pull_request\.head\.sha \}\}/, name);
    }
  });

  it('can write nothing, holds no secret, and puts no PR text into a script', () => {
    assert.doesNotMatch(workflow, /: write|secrets\./);
    for (const [, script] of workflow.matchAll(/run: (?:\|\n((?: {10}.*\n)+)|.*\n)/g)) {
      assert.doesNotMatch(script ?? '', /\$\{\{/);
    }
  });

  it('pins every action to a full commit', () => {
    const uses = [...workflow.matchAll(/uses: (\S+)/g)].map(([, action]) => action);
    assert.ok(uses.length > 0);
    for (const action of uses) assert.match(action, /@[0-9a-f]{40}$/);
  });

  it('ends own-specs green only when every shard passed, or none was needed', () => {
    const script = /run: \|\n((?: {10}.*\n)+)/.exec(job('own-specs'))?.[1] ?? '';
    const status = (SELECT, TOTAL, SHARDS) =>
      spawnSync('bash', ['-e', '-c', script], { env: { ...process.env, SELECT, TOTAL, SHARDS } })
        .status;
    assert.equal(status('success', '2', 'success'), 0);
    assert.equal(status('success', '0', 'skipped'), 0);
    for (const result of ['failure', 'cancelled', 'skipped']) {
      assert.equal(status('success', '2', result), 1, result);
    }
    assert.equal(status('failure', '', 'skipped'), 1);
  });

  it('sizes the shards from the selected specs, up to 16', () => {
    const script = (/run: \|\n((?: {10}.*\n)+)/.exec(job('select'))?.[1] ?? '').replace(
      /"\$\(npm run [^)]*\)"/,
      '"$SPECS"',
    );
    const shards = (count) => {
      const dir = mkdtempSync(join(tmpdir(), 'proof-select-'));
      try {
        const output = join(dir, 'output');
        const SPECS = Array.from({ length: count }, (_, i) => `e2e/${i}.spec.ts`).join('\n');
        const { status } = spawnSync('bash', ['-e', '-c', script], {
          env: { ...process.env, SPECS, GITHUB_OUTPUT: output },
        });
        assert.equal(status, 0);
        return readFileSync(output, 'utf8');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };
    assert.equal(shards(0), 'total=0\nshards=[]\n');
    assert.equal(shards(4), 'total=2\nshards=[1,2]\n');
    assert.match(shards(100), /^total=16\n/);
  });
});
