import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import {
  INSTALL_DEPS_ARGS,
  LIBRARIES_HEADING,
  MISSING_DEPENDENCIES,
  PACKAGES_HEADING,
  escapeAnnotation,
  parseLaunchFailure,
  run,
} from './chromium-launch.mjs';

// Copied from the output of Playwright 1.65 `validateDependenciesLinux` (packages form).
const BOXED_PACKAGES = [
  '',
  '╔══════════════════════════════════════════════════════╗',
  '║ Host system is missing dependencies to run browsers. ║',
  '║ Please install them with the following command:      ║',
  '║                                                      ║',
  '║     sudo npx playwright install-deps                 ║',
  '║                                                      ║',
  '║ Alternatively, use apt:                              ║',
  '║     sudo apt-get install libnss3\\                    ║',
  '║         libnspr4                                     ║',
  '║                                                      ║',
  '║ <3 Playwright Team                                   ║',
  '╚══════════════════════════════════════════════════════╝',
].join('\n');

// Copied from the output of Playwright 1.65 `validateDependenciesLinux` (libraries form).
const BOXED_LIBRARIES = [
  '',
  '╔══════════════════════════════════════════════════════╗',
  '║ Host system is missing dependencies to run browsers. ║',
  '║ Missing libraries:                                   ║',
  '║     libfoo.so.1                                      ║',
  '║     libbar.so.2                                      ║',
  '╚══════════════════════════════════════════════════════╝',
].join('\n');

const SHARED_OBJECT =
  'browserType.launch: Target page, context or browser has been closed\n' +
  'chrome-headless-shell: error while loading shared libraries: libgbm.so.1: ' +
  'cannot open shared object file: No such file or directory';

/** A browser whose CDP session answers the way Chromium does; `fonts` maps a line to its platform fonts. */
function fakeBrowser({ fonts = { sans: ['DejaVu Sans'], mono: ['Liberation Mono'] } } = {}) {
  const calls = { closed: 0, html: undefined };
  const nodeIds = { '#sans': 2, '#mono': 3 };
  const send = async (method, params = {}) => {
    switch (method) {
      case 'DOM.getDocument':
        return { root: { nodeId: 1 } };
      case 'DOM.querySelector':
        return { nodeId: nodeIds[params.selector] };
      case 'CSS.getPlatformFontsForNode': {
        const line = params.nodeId === nodeIds['#sans'] ? 'sans' : 'mono';
        return { fonts: fonts[line].map((familyName) => ({ familyName, glyphCount: 10 })) };
      }
      default:
        return {};
    }
  };
  const browser = {
    async newPage() {
      const page = {
        async setContent(html) {
          calls.html = html;
        },
        context: () => ({ newCDPSession: async () => ({ send }) }),
      };
      return page;
    },
    async close() {
      calls.closed += 1;
    },
  };
  return { browser, calls };
}

/** Runs the script with one launch outcome per attempt: a Browser, or an Error to throw. */
async function runWith(outcomes, { installDepsError } = {}) {
  const out = [];
  const errors = [];
  const installs = [];
  const queue = [...outcomes];
  const code = await run({
    launch: async () => {
      const next = queue.shift();
      if (next instanceof Error) throw next;
      return next;
    },
    installDeps: async (args) => {
      installs.push(args);
      if (installDepsError) throw installDepsError;
    },
    print: (line) => out.push(line),
    printError: (line) => errors.push(line),
  });
  return { code, out, errors, installs };
}

const warnings = (out) => out.filter((line) => line.startsWith('::warning'));

describe('parseLaunchFailure', () => {
  it('lists the packages of the boxed message, without the box, the padding, or the line continuation', () => {
    assert.deepEqual(parseLaunchFailure(new Error(BOXED_PACKAGES)), {
      kind: 'packages',
      names: ['libnss3', 'libnspr4'],
    });
  });

  it('lists the libraries of the boxed message, without the box or the padding', () => {
    assert.deepEqual(parseLaunchFailure(new Error(BOXED_LIBRARIES)), {
      kind: 'libraries',
      names: ['libfoo.so.1', 'libbar.so.2'],
    });
  });

  it('names the library of a shared object error, the text before the colon', () => {
    assert.deepEqual(parseLaunchFailure(new Error(SHARED_OBJECT)), {
      kind: 'libraries',
      names: ['libgbm.so.1'],
    });
  });

  it('returns nothing for any other error', () => {
    assert.equal(
      parseLaunchFailure(new Error('browserType.launch: Timeout 30000ms exceeded')),
      undefined,
    );
    assert.equal(parseLaunchFailure('not an error'), undefined);
  });

  it('returns nothing for the missing dependencies message with no list it can read', () => {
    const bare = new Error('Host system is missing dependencies to run browsers.');
    assert.equal(parseLaunchFailure(bare), undefined);
  });
});

describe('escapeAnnotation', () => {
  it('encodes percent, carriage return, and newline', () => {
    assert.equal(escapeAnnotation('a%b\r\nc\nd'), 'a%25b%0D%0Ac%0Ad');
  });
});

describe('chromium-launch run', () => {
  it('prints the fonts that render a sans-serif and a monospace line, closes the browser, and runs no apt', async () => {
    const { browser, calls } = fakeBrowser();
    const { code, out, errors, installs } = await runWith([browser]);
    assert.equal(code, 0);
    assert.deepEqual(out, [
      'chromium-launch: ok, sans-serif DejaVu Sans, monospace Liberation Mono',
    ]);
    assert.deepEqual(errors, []);
    assert.deepEqual(installs, []);
    assert.equal(calls.closed, 1);
    assert.match(calls.html, /font-family: ?sans-serif/);
    assert.match(calls.html, /font-family: ?monospace/);
  });

  it('exits 1 with no apt when a line has no platform font, and still closes the browser', async () => {
    const { browser, calls } = fakeBrowser({ fonts: { sans: ['DejaVu Sans'], mono: [] } });
    const { code, out, errors, installs } = await runWith([browser]);
    assert.equal(code, 1);
    assert.deepEqual(out, []);
    assert.match(errors.join('\n'), /monospace/);
    assert.deepEqual(installs, []);
    assert.equal(calls.closed, 1);
  });

  it('exits 1 with no apt for any other launch error', async () => {
    const { code, errors, installs, out } = await runWith([new Error('Timeout 30000ms exceeded')]);
    assert.equal(code, 1);
    assert.match(errors.join('\n'), /Timeout 30000ms exceeded/);
    assert.deepEqual(installs, []);
    assert.deepEqual(warnings(out), []);
  });

  for (const [label, error, kind, names] of [
    ['the packages', new Error(BOXED_PACKAGES), 'packages', ['libnss3', 'libnspr4']],
    ['the libraries', new Error(BOXED_LIBRARIES), 'libraries', ['libfoo.so.1', 'libbar.so.2']],
    ['a shared object', new Error(SHARED_OBJECT), 'libraries', ['libgbm.so.1']],
  ]) {
    it(`falls back to install-deps once on ${label}, warns in one annotation, and repeats the check`, async () => {
      const { browser, calls } = fakeBrowser();
      const { code, out, errors, installs } = await runWith([error, browser]);
      assert.equal(code, 0);
      assert.deepEqual(errors, []);
      assert.deepEqual(installs, [INSTALL_DEPS_ARGS]);
      assert.deepEqual(INSTALL_DEPS_ARGS, [
        'playwright',
        'install-deps',
        'chromium-headless-shell',
      ]);
      const [warning] = warnings(out);
      assert.equal(warnings(out).length, 1);
      assert.match(warning, /^::warning title=chromium-launch::/);
      assert.doesNotMatch(warning, /[\r\n]/);
      for (const name of names) assert.ok(warning.includes(name), name);
      assert.ok(warning.includes(kind), kind);
      assert.ok(out.includes(`chromium-launch: fallback: ${names.join(', ')}`), out.join('\n'));
      assert.equal(
        out.at(-1),
        'chromium-launch: ok, sans-serif DejaVu Sans, monospace Liberation Mono',
      );
      assert.equal(calls.closed, 1);
    });
  }

  it('encodes percent in a name, so the annotation stays one line', async () => {
    const odd = new Error(SHARED_OBJECT.replace('libgbm.so.1', 'lib%x.so'));
    const { browser } = fakeBrowser();
    const { out } = await runWith([odd, browser]);
    assert.equal(warnings(out).length, 1);
    assert.match(warnings(out)[0], /lib%25x\.so/);
  });

  it('exits 1 with the error when the check fails after install-deps, and runs install-deps only once', async () => {
    const { browser } = fakeBrowser({ fonts: { sans: [], mono: ['Liberation Mono'] } });
    const { code, out, errors, installs } = await runWith([new Error(BOXED_PACKAGES), browser]);
    assert.equal(code, 1);
    assert.equal(installs.length, 1);
    assert.equal(warnings(out).length, 1);
    assert.match(errors.join('\n'), /sans-serif/);
  });

  it('exits 1 when the second launch fails again, with no second install-deps', async () => {
    const { code, errors, installs } = await runWith([
      new Error(BOXED_LIBRARIES),
      new Error(BOXED_LIBRARIES),
    ]);
    assert.equal(code, 1);
    assert.equal(installs.length, 1);
    assert.match(errors.join('\n'), /Missing libraries/);
  });

  it('exits 1 with the installer error when install-deps fails', async () => {
    const { code, errors } = await runWith([new Error(BOXED_PACKAGES)], {
      installDepsError: new Error('apt exited 100'),
    });
    assert.equal(code, 1);
    assert.match(errors.join('\n'), /apt exited 100/);
  });
});

describe('the Playwright text the fallback reads', () => {
  const require = createRequire(import.meta.url);
  const lib = join(dirname(require.resolve('playwright-core')), 'lib');

  const files = (directory) =>
    readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? files(join(directory, entry.name)) : [join(directory, entry.name)],
    );
  const source = files(lib)
    .map((file) => readFileSync(file, 'utf8'))
    .join('\n');

  it('is still in playwright-core, so a release that rewords or moves it fails here', () => {
    assert.ok(source.includes('Host system is missing dependencies to run browsers.'));
    assert.ok(source.includes('Missing libraries:'));
    assert.ok(source.includes('Alternatively, use apt:'));
  });

  it('is the text the script matches', () => {
    assert.equal(MISSING_DEPENDENCIES, 'Host system is missing dependencies to run browsers.');
    assert.equal(LIBRARIES_HEADING, 'Missing libraries:');
    assert.equal(PACKAGES_HEADING, 'Alternatively, use apt:');
  });
});
