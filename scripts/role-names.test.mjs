import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, it } from 'node:test';

const root = join(import.meta.dirname, '..');

const sourceFiles = (...dir) =>
  readdirSync(join(root, ...dir), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /(?<!\.(?:spec|test))\.(?:ts|html)$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name));

// The space may be a line break, because a template wraps its text.
const EARLIER_NAME = /\b(?:org(?:anization)?s?\s+admins?|league\s+organi[sz]ers?)\b/i;

const namesEarlierRole = (path) => EARLIER_NAME.test(readFileSync(path, 'utf8'));
const shown = (path) => relative(root, path).split(sep).join('/');

describe('the staff roles are called Admin and Manager', () => {
  for (const dir of [
    ['src', 'app'],
    ['convex', 'lib'],
  ]) {
    it(`and no text in ${dir.join('/')} uses an earlier name`, () => {
      const files = sourceFiles(...dir);
      assert.ok(files.length > 50, `found only ${files.length} files`);
      assert.deepEqual(files.filter(namesEarlierRole).map(shown), []);
    });
  }

  it('finds an earlier name that a template wraps over two lines', () => {
    assert.match('Ask an org\n        admin to pay it.', EARLIER_NAME);
    assert.match('League organizers run', EARLIER_NAME);
  });
});
