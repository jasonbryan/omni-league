import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { behindProxy, pinnedFetch, VERSION_URL } from './convex-cli-proxy.mjs';
import { BACKEND, cliLaunch } from './e2e-convex.mjs';

const ASSET = 'https://github.com/convex/convex-backend/releases/download/v/backend.zip';

describe('the Convex CLI behind a proxy', () => {
  const calls = [];
  const send = pinnedFetch({
    version: 'pinned',
    download: async (url) => {
      calls.push(['download', url]);
      return new Uint8Array([1, 2]);
    },
    passThrough: async (input) => {
      calls.push(['network', String(input)]);
      return new Response('ok');
    },
  });

  it('answers the version lookup with the pinned release', async () => {
    assert.deepEqual(await (await send(VERSION_URL)).json(), { version: 'pinned' });
    assert.deepEqual(calls, []);
  });

  it('downloads a release asset itself and passes every other request on', async () => {
    const asset = await send(ASSET);
    assert.deepEqual(new Uint8Array(await asset.arrayBuffer()), new Uint8Array([1, 2]));
    await send('http://127.0.0.1:3210/version');
    await send('https://github.com/other/repo/releases/download/v/a.zip');
    assert.deepEqual(calls, [
      ['download', ASSET],
      ['network', 'http://127.0.0.1:3210/version'],
      ['network', 'https://github.com/other/repo/releases/download/v/a.zip'],
    ]);
  });

  it('preloads only when a proxy is set, so CI and a direct connection are unchanged', () => {
    assert.equal(behindProxy({}), false);
    assert.equal(behindProxy({ HTTPS_PROXY: '' }), false);
    const direct = cliLaunch(['dev'], {});
    assert.equal(direct.nodeArgs.includes('--import'), false);
    assert.deepEqual(direct.env, {});
    const proxied = cliLaunch(['dev'], { HTTPS_PROXY: 'http://127.0.0.1:1' });
    assert.equal(proxied.nodeArgs[0], '--import');
    assert.equal(proxied.env['OMNI_CONVEX_BACKEND_VERSION'], BACKEND.backendVersion);
  });
});
