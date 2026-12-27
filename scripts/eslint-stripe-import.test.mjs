// The stripe package runs only in Convex functions: in the app it would land in the browser bundle,
// against the 500 kB `initial` budget.

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { ESLint } from 'eslint';

const ROOT = join(import.meta.dirname, '..');
const eslint = new ESLint({ cwd: ROOT });

async function restrictedImports(file, text) {
  const [result] = await eslint.lintText(text, { filePath: join(ROOT, file) });
  return result.messages.filter((message) => message.ruleId === 'no-restricted-imports');
}

// One file from each src/ no-restricted-imports block in eslint.config.mjs.
const APP_FILES = [
  'src/app/find/find-page.ts',
  'src/app/find/find-page.spec.ts',
  'src/app/core/data/convex/saved-copies.ts',
  'src/app/core/data/convex/saved-copies.spec.ts',
  'src/app/app.config.ts',
  'src/app/core/page-title.ts',
  'src/server.ts',
];

const IMPORT = "import Stripe from 'stripe';\nexport { Stripe };\n";

describe('imports of the stripe package', () => {
  for (const file of APP_FILES) {
    it(`are refused in ${file}`, async () => {
      const messages = await restrictedImports(file, IMPORT);
      assert.equal(messages.length, 1);
      assert.match(messages[0].message, /'stripe' import is restricted/);
    });
  }

  it('are refused for a subpath in the app', async () => {
    const text = "import { Stripe } from 'stripe/cjs/stripe.cjs.worker.js';\nexport { Stripe };\n";
    assert.equal((await restrictedImports('src/app/find/find-page.ts', text)).length, 1);
  });

  it('are allowed in convex/stripe/gateway.ts, where the Convex functions call Stripe', async () => {
    assert.deepEqual(await restrictedImports('convex/stripe/gateway.ts', IMPORT), []);
  });
});
