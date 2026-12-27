import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
    assert.match(job('proof'), /^ {4}if: \$\{\{ !github\.event\.pull_request\.draft \}\}$/m);
  });

  it('tests the head commit with the history the merge base needs', () => {
    assert.match(job('proof'), /fetch-depth: 0/);
    assert.match(job('proof'), /ref: \$\{\{ github\.event\.pull_request\.head\.sha \}\}/);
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
});
