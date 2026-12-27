import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const toml = readFileSync(join(import.meta.dirname, '..', 'netlify.toml'), 'utf8');

function command(context) {
  const table = new RegExp(
    `^\\[context\\.${context}\\]\\s*$([\\s\\S]*?)(?=^\\[|(?![\\s\\S]))`,
    'm',
  );
  const body = table.exec(toml)?.[1] ?? '';
  return /^\s*command\s*=\s*"((?:[^"\\]|\\.)*)"\s*$/m.exec(body)?.[1];
}

// The app registers the service worker only when `scripts/ng-convex.mjs` passes
// `__SERVICE_WORKER__=true`; a plain `ng build` keeps angular.json's `false`, so a
// deploy built that way would ship the worker but never register it, and skip sw-config-check.
describe('netlify.toml builds through npm run build', () => {
  const staging = readFileSync(join(import.meta.dirname, 'deploy-staging.mjs'), 'utf8');

  for (const [context, script] of [
    ['staging', staging],
    ['production', command('production') ?? ''],
  ]) {
    it(`${context} builds with npm run build and never with ng build`, () => {
      assert.match(script, /--cmd 'npm run build'/);
      assert.doesNotMatch(script, /\bng build\b/);
    });
  }
});

describe('netlify.toml contexts', () => {
  it('skips the build of a pull request', () => {
    assert.match(toml, /^\[context\.deploy-preview\]\n {2}ignore = "exit 0"$/m);
    assert.equal(command('deploy-preview'), undefined);
  });

  it('deploys staging with its own script', () => {
    assert.equal(command('branch-deploy'), 'npm ci && node scripts/deploy-staging.mjs');
  });

  it('production checks its environment before it deploys', () => {
    const steps = (command('production') ?? '').split(' && ');
    assert.deepEqual(steps.slice(0, 2), ['npm ci', 'node scripts/check-deploy-env.mjs production']);
    assert.match(steps[2] ?? '', /^npx convex deploy /);
  });

  it('production never seeds and never runs a function', () => {
    const cmd = command('production');
    assert.ok(cmd, '[context.production] has a command');
    assert.doesNotMatch(cmd, /seed:/);
    assert.doesNotMatch(cmd, /convex run/);
    assert.doesNotMatch(cmd, /--preview|deploy-staging/);
  });
});

// Only content-hashed build outputs may be cached for a year; the manifest and the icons keep
// Netlify's default `max-age=0, must-revalidate`, so a changed icon or name reaches users on the next
// load.

function headerRules() {
  return [...toml.matchAll(/^\[\[headers\]\]\s*$([\s\S]*?)(?=^\[|(?![\s\S]))/gm)].map(
    ([, body]) => ({
      for: /^\s*for\s*=\s*"([^"]*)"/m.exec(body)?.[1],
      values: Object.fromEntries(
        [...body.matchAll(/^\s+([A-Za-z-]+)\s*=\s*"([^"]*)"\s*$/gm)]
          .filter((m) => m[1] !== 'for')
          .map((m) => [m[1], m[2]]),
      ),
    }),
  );
}

function matches(pattern, path) {
  const source = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*');
  return new RegExp(`^${source}$`).test(path);
}

describe('netlify.toml install files', () => {
  const rules = headerRules();

  it('serves the manifest as application/manifest+json', () => {
    const rule = rules.find((r) => r.for === '/manifest.webmanifest');
    assert.equal(rule?.values['Content-Type'], 'application/manifest+json');
  });

  for (const path of [
    '/manifest.webmanifest',
    '/favicon.ico',
    '/icons/icon-192.png',
    '/icons/icon-512.png',
    '/icons/icon-maskable-512.png',
    '/icons/apple-touch-icon.png',
  ]) {
    it(`${path} is not cached for longer than a revalidation`, () => {
      const cached = rules.filter(
        (r) =>
          r.for &&
          matches(r.for, path) &&
          /immutable|max-age=[1-9]/.test(r.values['Cache-Control'] ?? ''),
      );
      assert.deepEqual(cached, []);
    });
  }
});

// Edge-function responses get the same values from `netlifyAppEngineHandler`
// (`src/server-security-headers.ts`), since Netlify applies no `[[headers]]` rule to them.
describe('netlify.toml security headers', () => {
  const rules = headerRules();

  it('one rule for /* sets exactly the opener and framing headers', () => {
    const all = rules.filter((r) => r.for === '/*');
    assert.deepEqual(all, [
      {
        for: '/*',
        values: {
          'Cross-Origin-Opener-Policy': 'same-origin',
          'Content-Security-Policy': "frame-ancestors 'none'",
          'X-Frame-Options': 'DENY',
        },
      },
    ]);
  });

  it('no other rule sets any of them, so no file gets a header twice', () => {
    const names = ['Cross-Origin-Opener-Policy', 'Content-Security-Policy', 'X-Frame-Options'];
    const others = rules.filter(
      (r) => r.for !== '/*' && names.some((name) => Object.hasOwn(r.values, name)),
    );
    assert.deepEqual(others, []);
  });

  it('keeps the manifest and immutable-cache rules as they are', () => {
    const immutable = { 'Cache-Control': 'public, max-age=31536000, immutable' };
    assert.deepEqual(
      rules.filter((r) => r.for !== '/*'),
      [
        { for: '/manifest.webmanifest', values: { 'Content-Type': 'application/manifest+json' } },
        { for: '/media/*', values: immutable },
        { for: '/main-*.js', values: immutable },
        { for: '/chunk-*.js', values: immutable },
        { for: '/polyfills-*.js', values: immutable },
        { for: '/styles-*.css', values: immutable },
      ],
    );
  });
});
