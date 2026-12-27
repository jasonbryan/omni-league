import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { deployStaging } from './deploy-staging.mjs';

const names = [
  ['deploy', /^npx convex deploy .*--preview-name staging$/],
  ['check', /^node scripts\/check-deploy-env\.mjs preview --preview-name staging$/],
  ['reset', /^npx convex run testing:reset --preview-name staging$/],
  ['seed', /^npx convex run seed:demo --preview-name staging$/],
];

/** @param {Record<string, { code: number, output?: string }[]>} failures results by step, in order */
async function steps(failures = {}) {
  const ran = [];
  const error = await deployStaging(async (command) => {
    const name = names.find(([, pattern]) => pattern.test(command))?.[0] ?? command;
    ran.push(name);
    return { output: '', code: 0, ...failures[name]?.shift() };
  }).then(
    () => undefined,
    (reason) => reason,
  );
  return { ran, error };
}

describe('deploy-staging', () => {
  it('checks the environment before it clears and seeds the data', async () => {
    const { ran, error } = await steps();
    assert.deepEqual(ran, ['deploy', 'check', 'reset', 'seed']);
    assert.equal(error, undefined);
  });

  it('clears the data and deploys again when stored rows do not fit the new schema', async () => {
    const { ran, error } = await steps({
      deploy: [{ code: 1, output: 'Schema validation failed' }],
    });
    assert.deepEqual(ran, ['deploy', 'reset', 'deploy', 'check', 'reset', 'seed']);
    assert.equal(error, undefined);
  });

  it('keeps the data when the deploy fails for another reason', async () => {
    const { ran, error } = await steps({ deploy: [{ code: 1, output: 'build failed' }] });
    assert.deepEqual(ran, ['deploy']);
    assert.match(error.message, /npx convex deploy/);
  });

  it('stops at the first failed step', async () => {
    assert.deepEqual((await steps({ check: [{ code: 1 }] })).ran, ['deploy', 'check']);
    const { ran, error } = await steps({ reset: [{ code: 1 }] });
    assert.deepEqual(ran, ['deploy', 'check', 'reset']);
    assert.match(error.message, /testing:reset/);
  });
});
