// Node built-ins only: the `scope` step runs before setup-node, on the Node the runner image ships.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const DOC_DIRS = ['docs/', 'design/', '.claude/'];
const TOOLING_DIRS = ['.github/', 'scripts/'];
const CODE_FILE = /\.[cm]?[jt]s$/;
const TYPESCRIPT_FILE = /\.[cm]?ts$/;
const ROOT_MARKDOWN = /^[^/]+\.md$/;
const MOCKUP_DIR = 'design/mockups/';
const HTML_TOKEN = /[\w.-]+\.html/g;

// A PR's own copy of the classifier decides its scope, so a change to one of these runs every check.
const CI_FILES = ['.github/workflows/ci.yml', 'scripts/ci-scope.mjs', 'scripts/e2e-affected.mjs'];

// Docs that Convex and Angular tests read: a change to one must run those tests.
export const APP_TEST_INPUTS = ['docs/glossary.md', 'docs/process/hosting.md'];

// Docs and design files that script tests read: a change to one must run `test:scripts`.
export const TOOLING_TEST_INPUTS = [
  'docs/conventions/angular.md',
  'design/icons/',
  'design/mockup-kit/',
  'design/mockups/80-app-icon.html',
];

// git quotes non-ASCII names, so a quoted path is not plain.
function isPlainPath(path) {
  return (
    path !== '' &&
    !/["\\\0]/.test(path) &&
    !path.startsWith('/') &&
    !path.split('/').some((segment) => segment === '' || segment === '.' || segment === '..')
  );
}

const REFERENCE_FILES = ['package.json', 'netlify.toml', 'angular.json', 'playwright.config.ts'];
const REFERENCE_DIRS = ['e2e', '.github/workflows'];
const SCRIPT_EXTENSIONS = 'mjs|cjs|js|mts|cts|ts|sh';
const WORKSPACE_PREFIX = String.raw`(?<=\$GITHUB_WORKSPACE/|\$\{GITHUB_WORKSPACE\}/|\$\{\{\s*github\.workspace\s*\}\}/)`;
const SCRIPT_PATH = new RegExp(
  `(?:(?<![\\w/-])|${WORKSPACE_PREFIX})(?:\\.{1,2}/)*scripts/([\\w.-]+\\.(?:${SCRIPT_EXTENSIONS}))`,
  'g',
);
const SCRIPT_JOIN = new RegExp(
  `['"]scripts['"],\\s*['"]([\\w.-]+\\.(?:${SCRIPT_EXTENSIONS}))['"]`,
  'g',
);
const RELATIVE_IMPORT = /(?:from\s*|import\s*\(\s*|require\s*\(\s*)['"](\.{1,2}\/[^'"]+)['"]/g;

/** @param {string} dir @returns {string[]} */
function filesBelow(dir, prefix = dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? filesBelow(join(dir, entry.name), posix.join(prefix, entry.name))
      : [posix.join(prefix, entry.name)],
  );
}

/**
 * @param {string} root
 * @returns {Set<string>}
 */
export function deriveAppScripts(root) {
  const read = (path) => readFileSync(join(root, path), 'utf8');
  const sources = [
    ...REFERENCE_FILES,
    ...REFERENCE_DIRS.flatMap((dir) => filesBelow(join(root, dir), dir)),
  ];
  const found = new Set();
  const queue = [];
  // A referenced path counts even when missing: deleting a script the build still names is an app change.
  const add = (path) => {
    if (found.has(path) || /\.test\.[cm]?[jt]s$/.test(path)) return;
    found.add(path);
    if (existsSync(join(root, path))) queue.push(path);
  };
  for (const source of sources) {
    const text = readFileSync(join(root, source), 'utf8');
    for (const match of text.matchAll(SCRIPT_PATH)) add(`scripts/${match[1]}`);
    for (const match of text.matchAll(SCRIPT_JOIN)) add(`scripts/${match[1]}`);
  }
  if (found.size === 0)
    throw new Error('no script is referenced; the reference files are unreadable');
  for (const file of CI_FILES) if (file.startsWith('scripts/')) add(file);
  while (queue.length > 0) {
    const path = /** @type {string} */ (queue.pop());
    const text = read(path);
    for (const match of text.matchAll(SCRIPT_PATH)) add(`scripts/${match[1]}`);
    for (const match of text.matchAll(SCRIPT_JOIN)) add(`scripts/${match[1]}`);
    for (const match of text.matchAll(RELATIVE_IMPORT)) {
      const target = relative(root, resolve(root, dirname(path), match[1]));
      if (target.startsWith('..')) continue;
      const repoPath = target.split(sep).join('/');
      if (repoPath.startsWith('scripts/')) add(repoPath);
    }
  }
  return found;
}

/**
 * Every `*.html` token in a file under `e2e/`, so a mockup a spec names counts whether or not it still exists.
 * @param {string} root
 * @returns {Set<string>}
 */
export function deriveReadMockups(root) {
  const tokens = new Set();
  for (const file of filesBelow(join(root, 'e2e'), 'e2e')) {
    for (const match of readFileSync(join(root, file), 'utf8').matchAll(HTML_TOKEN))
      tokens.add(match[0]);
  }
  return tokens;
}

/**
 * @param {string[] | undefined} files
 * @param {{ event?: string, base?: string, appScripts?: Iterable<string>, readMockups?: Iterable<string> }} [context]
 * @returns {{ scope: 'docs' | 'tooling' | 'app', typecheck: boolean }}
 */
export function classify(files, { event, base, appScripts = [], readMockups = [] } = {}) {
  const appOnly = new Set(appScripts);
  const readTokens = [...readMockups];
  const everything = { scope: 'app', typecheck: true };
  if (event !== 'pull_request' || base === 'production') return everything;
  if (!Array.isArray(files) || files.length === 0) return everything;

  let docsOnly = true;
  let typecheck = false;
  for (const file of files) {
    if (!isPlainPath(file)) return everything;
    const inDocDir = DOC_DIRS.some((dir) => file.startsWith(dir));
    const inToolingDir = TOOLING_DIRS.some((dir) => file.startsWith(dir));
    const rootMarkdown = ROOT_MARKDOWN.test(file);
    if (!inDocDir && !inToolingDir && !rootMarkdown) return everything;
    if (appOnly.has(file) || CI_FILES.includes(file) || APP_TEST_INPUTS.includes(file))
      return everything;
    const toolingInput =
      TOOLING_TEST_INPUTS.some((input) =>
        input.endsWith('/') ? file.startsWith(input) : file === input,
      ) ||
      (file.startsWith(MOCKUP_DIR) &&
        readTokens.some((token) => token.includes(file.slice(MOCKUP_DIR.length))));
    if (inToolingDir || toolingInput || CODE_FILE.test(file)) docsOnly = false;
    if (TYPESCRIPT_FILE.test(file)) typecheck = true;
  }
  return { scope: docsOnly ? 'docs' : 'tooling', typecheck };
}

export function formatOutputs({ scope, typecheck }) {
  return (
    `scope=${scope}\n` +
    `app=${scope === 'app'}\n` +
    `checks=${scope !== 'docs'}\n` +
    `typecheck=${typecheck}\n`
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = readFileSync(0, 'utf8').split('\n').filter(Boolean);
  const context = { event: process.env.GITHUB_EVENT_NAME, base: process.env.GITHUB_BASE_REF };
  /** @type {Iterable<string> | undefined} */
  let appScripts;
  /** @type {Iterable<string> | undefined} */
  let readMockups;
  try {
    const root = join(import.meta.dirname, '..');
    appScripts = deriveAppScripts(root);
    readMockups = deriveReadMockups(root);
  } catch (error) {
    process.stderr.write(`ci-scope: ${error instanceof Error ? error.message : error}\n`);
  }
  const result =
    appScripts && readMockups
      ? classify(files, { ...context, appScripts, readMockups })
      : classify(undefined, context);
  process.stdout.write(formatOutputs(result));
}
