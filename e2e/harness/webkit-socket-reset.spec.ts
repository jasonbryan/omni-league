import { expect, test } from '@playwright/test';
import { allowsSocketReset, isWebKitSocketReset } from '../support/webkit-socket-reset';
import { VIEWPORT_AGNOSTIC } from '../support/viewport-agnostic';

const RESET_LINE =
  "WebSocket connection to 'ws://127.0.0.1:3210/api/1.51.0/sync' failed: Error receiving data: Connection reset by peer";
const DEPLOYED_RESET_LINE =
  "WebSocket connection to 'wss://happy-animal-123.convex.cloud/api/1.51.2/sync' failed: Error receiving data: Connection reset by peer";

test.describe('WebKit socket reset predicate', VIEWPORT_AGNOSTIC, () => {
  test('accepts the line WebKit logged on Linux, as the Convex client opens a local socket', () => {
    expect(isWebKitSocketReset(RESET_LINE)).toBe(true);
  });

  test('accepts the same line for a deployed Convex over wss', () => {
    expect(isWebKitSocketReset(DEPLOYED_RESET_LINE)).toBe(true);
  });

  for (const [name, text] of [
    ['a different socket path', RESET_LINE.replace('/sync', '/other')],
    ['a refused connection', RESET_LINE.replace('Connection reset by peer', 'Connection refused')],
    [
      'an unexpected response code',
      RESET_LINE.replace('Connection reset by peer', 'Unexpected response code: 500'),
    ],
    ['a missing suffix', RESET_LINE.replace(' by peer', '')],
    ['an extra suffix', `${RESET_LINE} (code 1006)`],
    ['an extra prefix', `error: ${RESET_LINE}`],
    ['a trailing newline', `${RESET_LINE}\n`],
    [
      'a non-sync URL on port 4000',
      RESET_LINE.replace('127.0.0.1:3210/api/1.51.0/sync', '127.0.0.1:4000/'),
    ],
    ['a path past sync', RESET_LINE.replace("/sync'", "/sync/extra'")],
    ['a host with a slash', RESET_LINE.replace('127.0.0.1:3210', '127.0.0.1/3210')],
    ['a version with whitespace', RESET_LINE.replace('1.51.0', '1. 51.0')],
    ['an http scheme', RESET_LINE.replace('ws://', 'http://')],
    ['an empty host', RESET_LINE.replace('127.0.0.1:3210', '')],
    ['an authentication failure', 'Failed to authenticate: "Could not parse as JWT"'],
    ['an empty string', ''],
  ] as const) {
    test(`rejects ${name}`, () => {
      expect(isWebKitSocketReset(text)).toBe(false);
    });
  }
});

test.describe('WebKit socket reset decision', VIEWPORT_AGNOSTIC, () => {
  const allowed = {
    failure: 'forged-token',
    browserName: 'webkit',
    type: 'error',
    text: RESET_LINE,
  } as const;

  test('allows the line for the forged-token case on WebKit as an error', () => {
    expect(allowsSocketReset(allowed)).toBe(true);
  });

  test('allows the deployed wss line in the same case', () => {
    expect(allowsSocketReset({ ...allowed, text: DEPLOYED_RESET_LINE })).toBe(true);
  });

  for (const failure of ['http-500', 'network']) {
    test(`rejects the line for the ${failure} case`, () => {
      expect(allowsSocketReset({ ...allowed, failure })).toBe(false);
    });
  }

  test('rejects a refused connection in the forged-token case', () => {
    const text = RESET_LINE.replace('Connection reset by peer', 'Connection refused');
    expect(allowsSocketReset({ ...allowed, text })).toBe(false);
  });

  test('rejects the line when it is logged as a warning', () => {
    expect(allowsSocketReset({ ...allowed, type: 'warning' })).toBe(false);
  });

  for (const browserName of ['chromium', 'firefox']) {
    test(`rejects the line on ${browserName}`, () => {
      expect(allowsSocketReset({ ...allowed, browserName })).toBe(false);
    });
  }
});
