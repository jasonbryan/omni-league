import { spawn } from 'node:child_process';
import { chromium } from '@playwright/test';

export const MISSING_DEPENDENCIES = 'Host system is missing dependencies to run browsers.';
export const PACKAGES_HEADING = 'Alternatively, use apt:';
export const LIBRARIES_HEADING = 'Missing libraries:';
const SHARED_OBJECT = /([^\s:]+): cannot open shared object file/;
const BOX_CHARACTERS = /[║╔╗╚╝═]/g;

export const INSTALL_DEPS_ARGS = ['playwright', 'install-deps', 'chromium-headless-shell'];
const ANNOTATION_TITLE = 'chromium-launch';

const FONT_PAGE =
  '<p id="sans" style="font-family: sans-serif">Sans-serif line</p>' +
  '<p id="mono" style="font-family: monospace">Monospace line</p>';

/** @param {string} message */
export function escapeAnnotation(message) {
  return message.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
}

/** @param {string} text @returns {string[]} the box rows with the box and padding removed */
function unboxedLines(text) {
  return text.split('\n').map((line) => line.replace(BOX_CHARACTERS, '').trim());
}

/** @param {string[]} lines @param {string} heading @returns {string[]} the rows after heading, up to a blank row */
function rowsAfter(lines, heading) {
  const start = lines.indexOf(heading);
  if (start === -1) return [];
  const rows = lines.slice(start + 1);
  const end = rows.indexOf('');
  return end === -1 ? rows : rows.slice(0, end);
}

/**
 * @param {unknown} error
 * @returns {{ kind: 'packages' | 'libraries', names: string[] } | undefined} what a launch error
 *   says is missing, or undefined when the error is not a missing-library error
 */
export function parseLaunchFailure(error) {
  const message = error instanceof Error ? error.message : '';
  if (message.includes(MISSING_DEPENDENCIES)) {
    const lines = unboxedLines(message);
    const apt = rowsAfter(lines, PACKAGES_HEADING)
      .join(' ')
      .replaceAll('\\', ' ')
      .replace(/^sudo\s+/, '');
    const packages = apt.startsWith('apt-get install')
      ? apt.slice('apt-get install'.length).split(/\s+/).filter(Boolean)
      : [];
    if (packages.length > 0) return { kind: 'packages', names: packages };
    const libraries = rowsAfter(lines, LIBRARIES_HEADING).filter(Boolean);
    if (libraries.length > 0) return { kind: 'libraries', names: libraries };
    return undefined;
  }
  const sharedObject = SHARED_OBJECT.exec(message);
  return sharedObject ? { kind: 'libraries', names: [sharedObject[1]] } : undefined;
}

/** @param {{ send: (method: string, params?: object) => Promise<any> }} session @param {string} selector */
async function platformFont(session, rootNodeId, selector, family) {
  const { nodeId } = await session.send('DOM.querySelector', { nodeId: rootNodeId, selector });
  const { fonts } = await session.send('CSS.getPlatformFontsForNode', { nodeId });
  const [font] = [...fonts].sort((a, b) => b.glyphCount - a.glyphCount);
  if (!font) throw new Error(`no platform font renders the ${family} line`);
  return font.familyName;
}

/**
 * Opens a page with a sans-serif and a monospace line and returns the platform font of each, so a
 * missing fontconfig family fails here and not in a test.
 * @param {() => Promise<import('@playwright/test').Browser>} launch
 */
async function checkLaunch(launch) {
  const browser = await launch();
  try {
    const page = await browser.newPage();
    await page.setContent(FONT_PAGE);
    const session = await page.context().newCDPSession(page);
    await session.send('DOM.enable');
    await session.send('CSS.enable');
    const { root } = await session.send('DOM.getDocument');
    return {
      sansSerif: await platformFont(session, root.nodeId, '#sans', 'sans-serif'),
      monospace: await platformFont(session, root.nodeId, '#mono', 'monospace'),
    };
  } finally {
    await browser.close();
  }
}

const okLine = ({ sansSerif, monospace }) =>
  `chromium-launch: ok, sans-serif ${sansSerif}, monospace ${monospace}`;

/** @param {string[]} args */
function installDepsWithNpx(args) {
  return new Promise((resolve, reject) => {
    const child = spawn('npx', args, { stdio: 'inherit' });
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0 ? resolve(undefined) : reject(new Error(`npx ${args.join(' ')} exited ${code}`)),
    );
  });
}

/**
 * @param {object} [options]
 * @param {() => Promise<import('@playwright/test').Browser>} [options.launch]
 * @param {(args: string[]) => Promise<unknown>} [options.installDeps]
 * @param {(line: string) => void} [options.print]
 * @param {(line: string) => void} [options.printError]
 * @returns {Promise<number>} the exit code
 */
export async function run({
  launch = () => chromium.launch(),
  installDeps = installDepsWithNpx,
  print = console.log,
  printError = console.error,
} = {}) {
  try {
    print(okLine(await checkLaunch(launch)));
    return 0;
  } catch (error) {
    const missing = parseLaunchFailure(error);
    if (!missing) {
      printError(`chromium-launch: ${error instanceof Error ? error.message : error}`);
      return 1;
    }
    const names = missing.names.join(', ');
    print(
      `::warning title=${ANNOTATION_TITLE}::${escapeAnnotation(
        `Chromium needed install-deps: missing ${missing.kind} ${names}`,
      )}`,
    );
    print(`chromium-launch: fallback: ${names}`);
  }
  try {
    await installDeps(INSTALL_DEPS_ARGS);
    print(okLine(await checkLaunch(launch)));
    return 0;
  } catch (error) {
    printError(`chromium-launch: ${error instanceof Error ? error.message : error}`);
    return 1;
  }
}

if (import.meta.main) {
  process.exitCode = await run();
}
