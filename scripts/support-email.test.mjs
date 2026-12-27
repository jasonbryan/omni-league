import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isSingleEmailAddress, supportEmailForContext } from './support-email.mjs';

const VALID = 'support@omni-league.example';

describe('supportEmailForContext, production', () => {
  it('returns a single address unchanged', () => {
    assert.deepEqual(supportEmailForContext('production', VALID), { value: VALID });
  });

  for (const [label, value] of [
    ['unset', undefined],
    ['empty', ''],
  ]) {
    it(`fails when SUPPORT_EMAIL is ${label}`, () => {
      const result = supportEmailForContext('production', value);
      assert.ok('error' in result);
      assert.match(result.error, /^SUPPORT_EMAIL /);
    });
  }

  for (const value of [
    'support',
    '@omni-league.example',
    'support@',
    'support@localhost',
    'support@@omni-league.example',
    'a@b@omni-league.example',
    'support@omni-league.example,other@omni-league.example',
    'support@omni-league.example;other@omni-league.example',
    'Support <support@omni-league.example>',
    'support(comment)@omni-league.example',
    '[support]@omni-league.example',
    'support:x@omni-league.example',
    'support@.example',
    'support@omni-league.',
  ]) {
    it(`fails for ${JSON.stringify(value)} without echoing it`, () => {
      const result = supportEmailForContext('production', value);
      assert.ok('error' in result, value);
      assert.match(result.error, /^SUPPORT_EMAIL /);
      assert.ok(!result.error.includes(value), result.error);
    });
  }

  for (const [label, value] of [
    ['a single quote', "o'brien@omni-league.example"],
    ['a double quote', 'support"@omni-league.example'],
    ['a backtick', 'sup`port@omni-league.example'],
    ['a backslash', 'support\\@omni-league.example'],
    ['a space', 'support @omni-league.example'],
    ['a tab', 'support\t@omni-league.example'],
    ['a newline', 'support@omni-league.example\n'],
  ]) {
    it(`fails before --define for ${label}, with the CONVEX_URL guard's message`, () => {
      const result = supportEmailForContext('production', value);
      assert.deepEqual(result, {
        error: 'SUPPORT_EMAIL must not contain quotes, backslashes, or whitespace',
      });
    });
  }
});

describe('supportEmailForContext, every other context', () => {
  for (const context of [undefined, '', 'dev', 'deploy-preview', 'branch-deploy']) {
    for (const value of [undefined, '', VALID, 'not an address', "o'brien\\"]) {
      it(`is '' for CONTEXT ${JSON.stringify(context)} with SUPPORT_EMAIL ${JSON.stringify(value)}`, () => {
        assert.deepEqual(supportEmailForContext(context, value), { value: '' });
      });
    }
  }
});

describe('isSingleEmailAddress', () => {
  it('accepts a plain address with a dotted domain', () => {
    assert.equal(isSingleEmailAddress('support@mail.omni-league.example'), true);
    assert.equal(isSingleEmailAddress('first.last+tag@omni-league.example'), true);
  });

  it('refuses an address with no dot in the domain', () => {
    assert.equal(isSingleEmailAddress('support@example'), false);
  });
});
