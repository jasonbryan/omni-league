import { describe, expect, test } from 'vitest';
import { checkUserName, MAX_USER_NAME_LENGTH, nameForNewAccount } from './userName';

describe('checkUserName', () => {
  test('returns the trimmed name', () => {
    expect(checkUserName('  Maya Okafor ')).toEqual({ ok: true, name: 'Maya Okafor' });
  });

  test.each([
    ['empty', ''],
    ['only spaces', '   '],
  ])('refuses a name that is %s as empty', (_, name) => {
    expect(checkUserName(name)).toEqual({ ok: false, code: 'empty' });
  });

  test('counts after trimming: 100 characters with spaces around pass, 101 are too long', () => {
    expect(MAX_USER_NAME_LENGTH).toBe(100);
    expect(checkUserName(`  ${'x'.repeat(100)}  `)).toEqual({ ok: true, name: 'x'.repeat(100) });
    expect(checkUserName('x'.repeat(101))).toEqual({ ok: false, code: 'tooLong' });
  });

  test('counts UTF-16 units, as String.length does', () => {
    expect(checkUserName('😀'.repeat(50))).toEqual({ ok: true, name: '😀'.repeat(50) });
    expect(checkUserName(`${'😀'.repeat(50)}x`)).toEqual({ ok: false, code: 'tooLong' });
  });
});

describe('nameForNewAccount', () => {
  test('keeps a name that passes the rule, trimmed', () => {
    expect(nameForNewAccount('  Maya Okafor ', 'maya@example.com')).toBe('Maya Okafor');
  });

  test.each(['', '   '])('uses the part of the address before @ for the name %j', (name) => {
    expect(nameForNewAccount(name, 'maya.o@example.com')).toBe('maya.o');
  });

  test('cuts a long name to 100 units and drops the spaces the cut leaves at the end', () => {
    expect(nameForNewAccount(`${'A'.repeat(99)} Okafor`, 'maya@example.com')).toBe('A'.repeat(99));
    expect(nameForNewAccount('x'.repeat(150), 'maya@example.com')).toBe('x'.repeat(100));
  });

  test('never keeps half of a character the cut would split', () => {
    expect(nameForNewAccount(`${'A'.repeat(99)}😀`, 'maya@example.com')).toBe('A'.repeat(99));
  });

  test('cuts a long address part the same way', () => {
    expect(nameForNewAccount('', `${'m'.repeat(120)}@example.com`)).toBe('m'.repeat(100));
  });
});
