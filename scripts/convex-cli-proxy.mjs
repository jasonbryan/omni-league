import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

export const VERSION_URL = 'https://version.convex.dev/v1/local_backend_version';
export const RELEASE_URL_PREFIX = 'https://github.com/';
const RELEASE_PATH = '/convex-backend/releases/download/';

const run = promisify(execFile);

async function downloadWithCurl(url) {
  const dir = await mkdtemp(join(tmpdir(), 'convex-release-'));
  try {
    const file = join(dir, 'asset');
    await run('curl', ['-fsSL', '--retry', '3', '-o', file, url]);
    return new Uint8Array(await readFile(file));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export function pinnedFetch({ version, passThrough, download = downloadWithCurl }) {
  return async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === VERSION_URL) return Response.json({ version });
    if (url.startsWith(RELEASE_URL_PREFIX) && url.includes(RELEASE_PATH)) {
      return new Response(await download(url));
    }
    return passThrough(input, init);
  };
}

export function behindProxy(env) {
  return Boolean(env['HTTPS_PROXY'] || env['https_proxy']);
}

const pinnedVersion = process.env['OMNI_CONVEX_BACKEND_VERSION'];
if (pinnedVersion !== undefined) {
  globalThis.fetch = pinnedFetch({ version: pinnedVersion, passThrough: globalThis.fetch });
}
