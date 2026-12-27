import assert from 'node:assert/strict';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes as secureRandomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, it, mock } from 'node:test';
import {
  assertLocalTarget,
  assertNoSharedState,
  assertPortsFree,
  BACKEND,
  BACKEND_DATA_NAMES,
  captureCli,
  convexCliEnv,
  DEPLOYMENT_NAME,
  devArgs,
  E2E_SITE_URL,
  fetchInstanceName,
  INSTANCE_NAME_TIMEOUT_MS,
  isListening,
  LOCAL_CONVEX_URL,
  main,
  previewOriginPattern,
  PROJECT_DIR,
  readLocalDeployment,
  resolveTarget,
  retryUntilReady,
  ROOT,
  runConvex,
  runFunction,
  seedDemoCalls,
  SHARED_STATE_DIRNAME,
  TIMEOUTS,
} from './e2e-convex.mjs';
import { e2ePlan } from './e2e.mjs';
import { fakeHost } from './host-suspend-fake.mjs';

const ADMIN_KEY = 'anonymous-agent|sentinel-admin-key-0c5d';
const CLOUD_ENV_LOCAL =
  'CONVEX_DEPLOYMENT=dev:fake-cloud-123 # team: x, project: y\n' +
  'CONVEX_URL=https://fake-cloud-123.convex.cloud\n';

const temps = [];
after(() => {
  for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

function projectDir({ config, envLocal } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'e2e-convex-test-'));
  temps.push(dir);
  if (config !== undefined) {
    mkdirSync(join(dir, '.convex', 'local', 'default'), { recursive: true });
    writeFileSync(join(dir, '.convex', 'local', 'default', 'config.json'), JSON.stringify(config));
  }
  if (envLocal !== undefined) writeFileSync(join(dir, '.env.local'), envLocal);
  return dir;
}

const LOCAL_CONFIG = {
  ports: { cloud: 3210, site: 3211 },
  backendVersion: BACKEND.backendVersion,
  adminKey: ADMIN_KEY,
  instanceSecret: 'sentinel-instance-secret',
  deploymentName: 'anonymous-agent',
};

describe('pinned backend (one place: e2e/support/convex-backend.json)', () => {
  it('pins a backend release and the local ports', () => {
    const json = JSON.parse(readFileSync(join(ROOT, 'e2e', 'support', 'convex-backend.json')));
    assert.deepEqual(BACKEND, json);
    assert.match(BACKEND.backendVersion, /^precompiled-\d{4}-\d{2}-\d{2}-[0-9a-f]{7}$/);
    assert.equal(BACKEND.cloudPort, 3210);
    assert.equal(BACKEND.sitePort, 3211);
    assert.equal(LOCAL_CONVEX_URL, 'http://127.0.0.1:3210');
  });

  it('runs the CLI from its own project dir, never the repository root', () => {
    assert.equal(PROJECT_DIR, join(ROOT, '.convex-e2e'));
  });

  it('passes the pinned version, ports, and the anonymous selection to convex dev', () => {
    const args = devArgs({ once: true });
    assert.equal(args[0], 'dev');
    assert.ok(args.includes('--once'));
    const flag = (name) => args[args.indexOf(name) + 1];
    assert.equal(flag('--local-backend-version'), BACKEND.backendVersion);
    assert.equal(flag('--local-cloud-port'), '3210');
    assert.equal(flag('--local-site-port'), '3211');
    assert.equal(flag('--env-file'), 'select.env');
    assert.equal(devArgs({ once: false }).includes('--once'), false);
  });
});

describe('convexCliEnv', () => {
  it('drops every CONVEX_ variable from the caller and selects anonymous mode', () => {
    const env = convexCliEnv({
      PATH: '/bin',
      CONVEX_DEPLOYMENT: 'dev:fake-cloud-123',
      CONVEX_DEPLOY_KEY: 'prod:sentinel',
      CONVEX_SELF_HOSTED_URL: 'https://fake.example',
      CONVEX_SELF_HOSTED_ADMIN_KEY: 'sentinel',
      CONVEX_OVERRIDE_ACCESS_TOKEN: 'sentinel',
      CONVEX_URL: 'https://fake-cloud-123.convex.cloud',
      CONVEX_AGENT_MODE: 'something-else',
    });
    assert.deepEqual(env, { PATH: '/bin', CONVEX_AGENT_MODE: 'anonymous' });
  });
});

describe('assertLocalTarget (the target check)', () => {
  const good = { url: LOCAL_CONVEX_URL, deploymentName: DEPLOYMENT_NAME, projectDir: PROJECT_DIR };

  it('accepts the anonymous local backend in the e2e project dir', () => {
    assert.doesNotThrow(() => assertLocalTarget(good));
  });

  for (const [why, change] of [
    ['a cloud URL', { url: 'https://fake-cloud-123.convex.cloud' }],
    ['another local port', { url: 'http://127.0.0.1:3220' }],
    ['localhost instead of 127.0.0.1', { url: 'http://localhost:3210' }],
    ['a cloud deployment name', { deploymentName: 'fake-cloud-123' }],
    ['a dev: deployment', { deploymentName: 'dev:fake-cloud-123' }],
    ['another anonymous deployment', { deploymentName: 'anonymous-omni-league' }],
    ['the repository root (where .env.local lives)', { projectDir: ROOT }],
  ]) {
    it(`refuses ${why}`, () => {
      assert.throws(() => assertLocalTarget({ ...good, ...change }), /refused/);
    });
  }
});

describe('readLocalDeployment', () => {
  it('reads the CLI config of the e2e project dir and never .env.local', () => {
    const dir = projectDir({ config: LOCAL_CONFIG, envLocal: CLOUD_ENV_LOCAL });
    assert.deepEqual(readLocalDeployment(dir), {
      url: LOCAL_CONVEX_URL,
      deploymentName: 'anonymous-agent',
      adminKey: ADMIN_KEY,
    });
  });

  it('fails when only a .env.local (naming a cloud deployment) exists', () => {
    const dir = projectDir({ envLocal: CLOUD_ENV_LOCAL });
    assert.throws(() => readLocalDeployment(dir), /no local deployment/);
  });
});

describe('resolveTarget', () => {
  const answering = (name) => async () => name;

  it('resolves the local backend when the running backend has the expected name', async () => {
    const dir = projectDir({ config: LOCAL_CONFIG });
    const target = await resolveTarget({
      projectDir: dir,
      expectedProjectDir: dir,
      instanceName: answering('anonymous-agent'),
    });
    assert.equal(target.url, LOCAL_CONVEX_URL);
  });

  it('refuses when the CLI config names another port', async () => {
    const dir = projectDir({ config: { ...LOCAL_CONFIG, ports: { cloud: 3220, site: 3221 } } });
    await assert.rejects(
      resolveTarget({
        projectDir: dir,
        expectedProjectDir: dir,
        instanceName: answering('anonymous-agent'),
      }),
      /refused/,
    );
  });

  it('refuses when the backend on the port is another deployment', async () => {
    const dir = projectDir({ config: LOCAL_CONFIG });
    await assert.rejects(
      resolveTarget({
        projectDir: dir,
        expectedProjectDir: dir,
        instanceName: answering('anonymous-omni-league'),
      }),
      /refused.*anonymous-omni-league/,
    );
  });
});

describe('fetchInstanceName', () => {
  const servers = [];
  after(() => {
    for (const server of servers) server.close();
  });

  async function listen(onConnection) {
    const server = createServer(onConnection);
    servers.push(server);
    server.unref();
    await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
    return { server, url: `http://127.0.0.1:${server.address().port}` };
  }

  const silentServer = () => listen((socket) => socket.resume());

  it('names the limit when the backend accepts the connection and never answers', async () => {
    const { url } = await silentServer();
    await assert.rejects(
      fetchInstanceName(url, { timeoutMs: 200 }),
      new Error(
        `e2e-convex: the backend at ${url} timed out after 0.2 s on /instance_name (listening but slow, as under host load)`,
      ),
    );
  });

  it('names the 5 s limit when called with no timeoutMs', async () => {
    assert.equal(INSTANCE_NAME_TIMEOUT_MS, 5_000);
    const { url } = await silentServer();
    await assert.rejects(fetchInstanceName(url), /timed out after 5 s on \/instance_name/);
  });

  it('says the connection was refused when nothing listens on the port', async () => {
    const { server, url } = await silentServer();
    await new Promise((resolvePromise) => server.close(resolvePromise));
    await assert.rejects(
      fetchInstanceName(url),
      new Error(`e2e-convex: connection refused at ${url}: no backend is listening`),
    );
  });

  it('names the error code when the connection is reset', async () => {
    const { url } = await listen((socket) => {
      socket.once('data', () => socket.resetAndDestroy());
      socket.on('error', () => {});
    });
    await assert.rejects(
      fetchInstanceName(url),
      new Error(`e2e-convex: no answer from ${url}/instance_name: ECONNRESET`),
    );
  });

  it('names the error message when the failure carries no cause code', async () => {
    // A scheme fetch does not serve rejects without a network code on the cause.
    await assert.rejects(
      fetchInstanceName('ftp://127.0.0.1:1'),
      new Error('e2e-convex: no answer from ftp://127.0.0.1:1/instance_name: fetch failed'),
    );
  });

  it('reports the timeout, not the raw abort text, when the body stalls', async () => {
    const { url } = await listen((socket) => {
      socket.once('data', () =>
        socket.write('HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: 100\r\n\r\n'),
      );
      socket.on('error', () => {});
    });
    await assert.rejects(
      fetchInstanceName(url, { timeoutMs: 200 }),
      new Error(
        `e2e-convex: the backend at ${url} timed out after 0.2 s on /instance_name (listening but slow, as under host load)`,
      ),
    );
  });

  it('is retried by retryUntilReady, so a backend that is not up yet is waited for', async () => {
    const { server, url } = await silentServer();
    await new Promise((resolvePromise) => server.close(resolvePromise));
    let attempts = 0;
    const result = await retryUntilReady(
      async () => {
        attempts += 1;
        if (attempts === 1) return fetchInstanceName(url);
        return 'anonymous-agent';
      },
      { label: 'instance name', sleep: async () => {} },
    );
    assert.equal(result, 'anonymous-agent');
    assert.equal(attempts, 2);
  });

  it('keeps the status message for a response that is not OK', async () => {
    const { url } = await listen((socket) => {
      socket.once('data', () =>
        socket.end('HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\n\r\n'),
      );
      socket.on('error', () => {});
    });
    await assert.rejects(
      fetchInstanceName(url),
      new Error(`e2e-convex: ${url}/instance_name returned 503`),
    );
  });
});

describe('runConvex', () => {
  function stubSpawn(stdout = '"ok"\n') {
    const calls = [];
    const spawnCli = async (args, options) => {
      calls.push({ args, options });
      return { code: 0, stdout, stderr: '' };
    };
    return { calls, spawnCli };
  }

  it('runs env set and run with the explicit local target file, from the e2e project dir', async () => {
    const dir = projectDir({ config: LOCAL_CONFIG, envLocal: CLOUD_ENV_LOCAL });
    const { calls, spawnCli } = stubSpawn();
    const out = await runConvex(['run', 'testing:ping'], {
      projectDir: dir,
      expectedProjectDir: dir,
      instanceName: async () => 'anonymous-agent',
      spawnCli,
      env: { PATH: '/bin', CONVEX_DEPLOYMENT: 'dev:fake-cloud-123' },
    });
    assert.equal(out, '"ok"\n');
    assert.equal(calls.length, 1);
    const [{ args, options }] = calls;
    assert.deepEqual(args.slice(0, 3), ['run', 'testing:ping', '--env-file']);
    assert.equal(args.length, 4);
    assert.match(args[3], /^target-[0-9a-f-]+\.env$/);
    assert.equal(options.cwd, dir);
    assert.deepEqual(options.env, { PATH: '/bin', CONVEX_AGENT_MODE: 'anonymous' });
    // The call's own target file existed while the CLI ran (see the parallel test), and is gone.
    assert.equal(existsSync(join(dir, args[3])), false);
    // .env.local (a cloud deployment) is untouched.
    assert.equal(readFileSync(join(dir, '.env.local'), 'utf8'), CLOUD_ENV_LOCAL);
  });

  it('gives each call its own private target file, so parallel calls never race', async () => {
    const dir = projectDir({ config: LOCAL_CONFIG });
    const expected = `CONVEX_SELF_HOSTED_URL=${LOCAL_CONVEX_URL}\nCONVEX_SELF_HOSTED_ADMIN_KEY=${ADMIN_KEY}\n`;
    const seen = [];
    let running = 0;
    let peak = 0;
    const spawnCli = async (args) => {
      const file = join(dir, args[args.indexOf('--env-file') + 1]);
      running += 1;
      peak = Math.max(peak, running);
      const before = readFileSync(file, 'utf8');
      // Yield so every other call starts (and, with a shared file, rewrites or removes it).
      await new Promise((resolve) => setTimeout(resolve, 20));
      const after = readFileSync(file, 'utf8');
      seen.push({ file, before, after, mode: statSync(file).mode & 0o777 });
      running -= 1;
      return { code: 0, stdout: '"ok"\n', stderr: '' };
    };
    const calls = Array.from({ length: 8 }, (_, index) =>
      runConvex(['run', 'testing:ping', JSON.stringify({ index })], {
        projectDir: dir,
        expectedProjectDir: dir,
        instanceName: async () => 'anonymous-agent',
        spawnCli,
        env: {},
      }),
    );
    assert.deepEqual(await Promise.all(calls), Array(8).fill('"ok"\n'));
    assert.equal(peak, 8, 'the calls overlapped');
    assert.equal(new Set(seen.map((entry) => entry.file)).size, 8, 'one target file per call');
    for (const entry of seen) {
      assert.equal(entry.before, expected);
      assert.equal(entry.after, expected);
      assert.equal(entry.mode, 0o600);
    }
    assert.deepEqual(
      readdirSync(dir).filter((name) => name.endsWith('.env')),
      [],
      'no target file is left behind',
    );
  });

  it('removes the target file when the CLI fails, and does not leak the admin key', async () => {
    const dir = projectDir({ config: LOCAL_CONFIG });
    const spawnCli = async () => ({ code: 1, stdout: '', stderr: `bad key ${ADMIN_KEY}\n` });
    await assert.rejects(
      runConvex(['run', 'testing:ping'], {
        projectDir: dir,
        expectedProjectDir: dir,
        instanceName: async () => 'anonymous-agent',
        spawnCli,
        env: {},
      }),
      (failure) => !failure.message.includes(ADMIN_KEY) && /<admin key>/.test(failure.message),
    );
    assert.deepEqual(
      readdirSync(dir).filter((name) => name.endsWith('.env')),
      [],
    );
  });

  it('never spawns the CLI when the target check refuses', async () => {
    const dir = projectDir({ config: { ...LOCAL_CONFIG, deploymentName: 'fake-cloud-123' } });
    const { calls, spawnCli } = stubSpawn();
    await assert.rejects(
      runConvex(['env', 'set', 'IS_TEST', 'true'], {
        projectDir: dir,
        expectedProjectDir: dir,
        instanceName: async () => 'fake-cloud-123',
        spawnCli,
        env: {},
      }),
      /refused/,
    );
    assert.equal(calls.length, 0);
  });

  it('accepts only env set and run', async () => {
    const dir = projectDir({ config: LOCAL_CONFIG });
    const { calls, spawnCli } = stubSpawn();
    await assert.rejects(
      runConvex(['deploy'], {
        projectDir: dir,
        expectedProjectDir: dir,
        instanceName: async () => 'anonymous-agent',
        spawnCli,
        env: {},
      }),
      /only `env set` and `run`/,
    );
    assert.equal(calls.length, 0);
  });
});

describe('runFunction (a call from a test, over HTTP)', () => {
  const dirWithConfig = (config = LOCAL_CONFIG) =>
    projectDir({ config, envLocal: CLOUD_ENV_LOCAL });

  function backend(respond) {
    const requests = [];
    const fetch = async (url, init) => {
      requests.push({ url, init, body: JSON.parse(init.body) });
      return respond({ url, init });
    };
    return { requests, fetch };
  }

  const answer = (status, body) =>
    new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
  const success = (value) => answer(200, { status: 'success', value, logLines: [] });

  function call(dir, fetch, name = 'testing:ping', args = {}, extra = {}) {
    return runFunction(name, args, {
      projectDir: dir,
      expectedProjectDir: dir,
      instanceName: async () => 'anonymous-agent',
      fetch,
      env: {},
      ...extra,
    });
  }

  const targetFiles = (dir) => readdirSync(dir).filter((name) => name.startsWith('target-'));

  it('makes one POST to /api/function with the admin key, and the exact body', async () => {
    const dir = dirWithConfig();
    const { requests, fetch } = backend(() => success('ok'));
    const args = { teamId: 'a1', nested: { count: 2 } };
    assert.equal(await call(dir, fetch, 'testing:seedLeague', args), 'ok');
    assert.equal(requests.length, 1);
    const [{ url, init, body }] = requests;
    assert.equal(url, `${LOCAL_CONVEX_URL}/api/function`);
    assert.equal(init.method, 'POST');
    assert.equal(init.headers['Authorization'], `Convex ${ADMIN_KEY}`);
    assert.equal(init.headers['Content-Type'], 'application/json');
    assert.deepEqual(body, { path: 'testing:seedLeague', args, format: 'convex_encoded_json' });
    assert.deepEqual(Object.keys(body), ['path', 'args', 'format']);
  });

  it('writes no target file and leaves .env.local alone', async () => {
    const dir = dirWithConfig();
    const { fetch } = backend(() => success(1));
    await call(dir, fetch);
    assert.deepEqual(targetFiles(dir), []);
    assert.equal(readFileSync(join(dir, '.env.local'), 'utf8'), CLOUD_ENV_LOCAL);
  });

  it('returns the response value as it is, with no decoding', async () => {
    const dir = dirWithConfig();
    for (const value of [
      null,
      'ok',
      0,
      false,
      { id: 'k1', created: { $integer: 'AQAAAAAAAAA=' } },
      [],
    ]) {
      const { fetch } = backend(() => success(value));
      assert.deepEqual(await call(dir, fetch), value);
    }
  });

  it('sends the name as given: the CLI name forms are not rewritten', async () => {
    const dir = dirWithConfig();
    const { requests, fetch } = backend(() => success(null));
    for (const name of ['api.testing.ping', 'internal.testing.ping', 'testing.ts:ping']) {
      await call(dir, fetch, name);
    }
    assert.deepEqual(
      requests.map(({ body }) => body.path),
      ['api.testing.ping', 'internal.testing.ping', 'testing.ts:ping'],
    );
  });

  it('lets parallel calls each make their own request', async () => {
    const dir = dirWithConfig();
    const { requests, fetch } = backend(({ init }) => success(JSON.parse(init.body).args.index));
    const values = await Promise.all(
      Array.from({ length: 8 }, (_, index) => call(dir, fetch, 'testing:ping', { index })),
    );
    assert.deepEqual(values, [0, 1, 2, 3, 4, 5, 6, 7]);
    assert.equal(requests.length, 8);
  });

  describe('the target check', () => {
    async function refused(dir, options, expected) {
      const { requests, fetch } = backend(() => success('sent'));
      await assert.rejects(call(dir, fetch, 'testing:ping', {}, options), expected);
      assert.equal(requests.length, 0, 'nothing is sent to /api/function');
    }

    it('refuses another port', async () => {
      const dir = dirWithConfig({ ...LOCAL_CONFIG, ports: { cloud: 3999, site: 3998 } });
      await refused(dir, {}, /^Error: e2e-convex: refused: URL http:\/\/127\.0\.0\.1:3999 is not /);
    });

    it('refuses another deployment name in the config', async () => {
      const dir = dirWithConfig({ ...LOCAL_CONFIG, deploymentName: 'fake-cloud-123' });
      await refused(
        dir,
        { instanceName: async () => 'fake-cloud-123' },
        /refused: deployment fake-cloud-123/,
      );
    });

    it('refuses another project directory', async () => {
      const dir = dirWithConfig();
      await refused(
        dir,
        { expectedProjectDir: join(dir, 'elsewhere') },
        /refused: project directory/,
      );
    });

    it('refuses a backend that is another deployment than the config names', async () => {
      const dir = dirWithConfig();
      await refused(
        dir,
        { instanceName: async () => 'someone-elses-deployment' },
        /refused: the backend at http:\/\/127\.0\.0\.1:3210 is someone-elses-deployment/,
      );
    });

    it('refuses with E2E_BASE_URL set', async () => {
      const dir = dirWithConfig();
      await refused(
        dir,
        { env: { E2E_BASE_URL: 'https://example.netlify.app' } },
        /e2e-convex: refused: E2E_BASE_URL is set/,
      );
    });

    it('refuses when there is no local deployment', async () => {
      await refused(projectDir(), {}, /no local deployment/);
    });
  });

  describe('failures', () => {
    const rejection = (dir, fetch, ...patterns) =>
      assert.rejects(call(dir, fetch, 'testing:seedCamp'), (failure) => {
        assert.ok(failure instanceof Error);
        for (const pattern of patterns) assert.match(failure.message, pattern);
        assert.equal(failure.message.includes(ADMIN_KEY), false);
        assert.equal(failure.cause, undefined);
        return true;
      });

    it('a function that threw (HTTP 560, status error) names the function and the errorMessage', async () => {
      const { fetch } = backend(() =>
        answer(560, {
          status: 'error',
          errorMessage: 'Uncaught Error: league is full',
          errorData: null,
        }),
      );
      await rejection(dirWithConfig(), fetch, /testing:seedCamp/, /league is full/);
    });

    it('a 200 with status error names the function and the errorMessage', async () => {
      const { fetch } = backend(() => answer(200, { status: 'error', errorMessage: 'boom' }));
      await rejection(dirWithConfig(), fetch, /testing:seedCamp/, /boom/);
    });

    for (const [status, body] of [
      [401, 'BadAdminKey: the admin key is not valid for this deployment'],
      [400, '{"code":"BadJsonBody","message":"args must be an object"}'],
      [500, 'Internal Server Error'],
    ]) {
      it(`HTTP ${status} names the function, the status, and the body`, async () => {
        const { fetch } = backend(() => answer(status, body));
        await rejection(
          dirWithConfig(),
          fetch,
          /testing:seedCamp/,
          new RegExp(`\\b${status}\\b`),
          new RegExp(body.slice(0, 20).replace(/[{}"]/g, '.')),
        );
      });
    }

    it('a 560 with a body that is not a function error names the status and the body', async () => {
      const { fetch } = backend(() => answer(560, 'gateway says no'));
      await rejection(dirWithConfig(), fetch, /testing:seedCamp/, /560/, /gateway says no/);
    });

    it('a 200 with an unknown status names the function and the body', async () => {
      const { fetch } = backend(() => answer(200, { status: 'pending', value: 5 }));
      await rejection(dirWithConfig(), fetch, /testing:seedCamp/, /"status":"pending"/);
    });

    it('a 200 with a body that is not JSON names the function and the body', async () => {
      const { fetch } = backend(() => answer(200, '<html>login</html>'));
      await rejection(dirWithConfig(), fetch, /testing:seedCamp/, /<html>login<\/html>/);
    });

    it('a refused connection names the function and the URL, with no cause', async () => {
      const refusal = Object.assign(new TypeError('fetch failed'), {
        cause: { code: 'ECONNREFUSED' },
      });
      await rejection(
        dirWithConfig(),
        async () => {
          throw refusal;
        },
        /testing:seedCamp/,
        /ECONNREFUSED/,
        /http:\/\/127\.0\.0\.1:3210/,
      );
    });
  });

  describe('the admin key stays out of every error', () => {
    const echoes = [
      [
        'errorMessage of a thrown function',
        () => answer(560, { status: 'error', errorMessage: `bad ${ADMIN_KEY} here` }),
      ],
      [
        'errorMessage of a 200',
        () => answer(200, { status: 'error', errorMessage: `bad ${ADMIN_KEY} here` }),
      ],
      ['the body of a 401', () => answer(401, `BadAdminKey ${ADMIN_KEY} ${ADMIN_KEY}`)],
      ['the body of a 200 with an unknown status', () => answer(200, { status: ADMIN_KEY })],
      ['the body of a 200 that is not JSON', () => answer(200, `not json ${ADMIN_KEY}`)],
    ];
    for (const [where, respond] of echoes) {
      it(`replaces the key echoed in ${where}`, async () => {
        const { fetch } = backend(respond);
        await assert.rejects(call(dirWithConfig(), fetch), (failure) => {
          assert.equal(failure.message.includes(ADMIN_KEY), false);
          assert.match(failure.message, /<admin key>/);
          assert.equal(failure.cause, undefined);
          return true;
        });
      });
    }

    it('replaces the key in a fetch failure and attaches no cause', async () => {
      const failure = Object.assign(new TypeError(`fetch failed for ${ADMIN_KEY}`), {
        cause: { code: 'ECONNRESET', request: { headers: { Authorization: ADMIN_KEY } } },
      });
      await assert.rejects(
        call(dirWithConfig(), async () => {
          throw failure;
        }),
        (rejected) => {
          assert.equal(rejected.message.includes(ADMIN_KEY), false);
          assert.equal(rejected.cause, undefined);
          return true;
        },
      );
    });

    it('prints the key nowhere when the value comes back', async () => {
      const { fetch } = backend(() => success('ok'));
      const printed = [];
      const log = mock.method(console, 'log', (...line) => printed.push(line));
      const warn = mock.method(console, 'error', (...line) => printed.push(line));
      try {
        await call(dirWithConfig(), fetch);
      } finally {
        log.mock.restore();
        warn.mock.restore();
      }
      assert.deepEqual(printed, []);
    });
  });

  describe('the timeout', () => {
    const neverAnswers = (_url, { signal }) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });

    it('aborts a request nobody answers, naming the URL and convex-local-backend', async () => {
      const started = Date.now();
      await assert.rejects(
        call(dirWithConfig(), neverAnswers, 'testing:seedLeague', {}, { timeoutMs: 150 }),
        (failure) => {
          assert.match(failure.message, /testing:seedLeague/);
          assert.ok(failure.message.includes(LOCAL_CONVEX_URL));
          assert.ok(failure.message.includes('convex-local-backend'));
          assert.equal(failure.message.includes(ADMIN_KEY), false);
          assert.equal(failure.cause, undefined);
          return true;
        },
      );
      assert.ok(Date.now() - started < 5_000);
    });

    it('also aborts when the answer starts and its body stalls', async () => {
      const stalls = (_url, { signal }) => {
        const body = new ReadableStream({
          start(controller) {
            signal.addEventListener('abort', () => controller.error(signal.reason), { once: true });
          },
        });
        return Promise.resolve(new Response(body, { status: 200 }));
      };
      await assert.rejects(
        call(dirWithConfig(), stalls, 'testing:seedLeague', {}, { timeoutMs: 150 }),
        (failure) =>
          /testing:seedLeague/.test(failure.message) &&
          failure.message.includes('convex-local-backend'),
      );
    });

    it('uses the call timeout from convex-timeouts.json by default', async () => {
      const abort = mock.method(AbortSignal, 'timeout');
      try {
        await call(dirWithConfig(), async () => success(null));
      } finally {
        abort.mock.restore();
      }
      assert.deepEqual(
        abort.mock.calls.map((recorded) => recorded.arguments),
        [[TIMEOUTS.testCallTimeoutMs]],
      );
    });
  });
});

describe('main run (a call from a test, over HTTP)', () => {
  function runMain(extra = {}) {
    const dir = projectDir({ config: LOCAL_CONFIG });
    const lines = [];
    const requests = [];
    const spawned = [];
    const options = {
      env: {},
      projectDir: dir,
      instanceName: async () => 'anonymous-agent',
      fetch: async (url, init) => {
        requests.push({ url, body: JSON.parse(init.body) });
        return new Response(JSON.stringify({ status: 'success', value: { n: 1 } }), {
          status: 200,
        });
      },
      spawnCli: async (args) => {
        spawned.push(args);
        return { code: 0, stdout: '', stderr: '' };
      },
      log: (line) => lines.push(line),
      error: (line) => lines.push(line),
      ...extra,
    };
    return { dir, lines, requests, spawned, options };
  }

  it('prints the value as JSON and starts no CLI', async () => {
    const { dir, lines, requests, spawned, options } = runMain();
    assert.equal(await main(['run', 'testing:ping', '{"a":1}'], options), 0);
    assert.deepEqual(lines, ['{"n":1}']);
    assert.deepEqual(requests, [
      {
        url: `${LOCAL_CONVEX_URL}/api/function`,
        body: { path: 'testing:ping', args: { a: 1 }, format: 'convex_encoded_json' },
      },
    ]);
    assert.deepEqual(spawned, []);
    assert.deepEqual(
      readdirSync(dir).filter((name) => name.startsWith('target-')),
      [],
    );
  });

  it('sends empty args when none are given', async () => {
    const { requests, options } = runMain();
    assert.equal(await main(['run', 'testing:ping'], options), 0);
    assert.deepEqual(requests[0].body.args, {});
  });

  it('exits 1 with the redacted message when the call fails', async () => {
    const { lines, options } = runMain({
      fetch: async () => new Response(`BadAdminKey ${ADMIN_KEY}`, { status: 401 }),
    });
    assert.equal(await main(['run', 'testing:ping'], options), 1);
    assert.match(lines.join('\n'), /401/);
    assert.equal(lines.join('\n').includes(ADMIN_KEY), false);
  });

  it('exits 1 on arguments that are not JSON, sending nothing', async () => {
    const { lines, requests, options } = runMain();
    assert.equal(await main(['run', 'testing:ping', '{not json'], options), 1);
    assert.equal(requests.length, 0);
    assert.match(lines.join('\n'), /JSON/);
  });
});

describe('assertNoSharedState (the CLI would select the shared anonymous-agent state)', () => {
  function home({ shared }) {
    const dir = mkdtempSync(join(tmpdir(), 'e2e-convex-home-'));
    temps.push(dir);
    if (shared) mkdirSync(join(dir, ...SHARED_STATE_DIRNAME, DEPLOYMENT_NAME), { recursive: true });
    return dir;
  }

  it('names the legacy state under ~/.convex/anonymous-convex-backend-state', () => {
    assert.deepEqual(SHARED_STATE_DIRNAME, ['.convex', 'anonymous-convex-backend-state']);
  });

  it('refuses when the shared directory exists and the e2e dir has no local deployment', () => {
    const homeDir = home({ shared: true });
    const dir = projectDir();
    assert.throws(
      () => assertNoSharedState({ homeDir, projectDir: dir }),
      (failure) =>
        /refused/.test(failure.message) &&
        failure.message.includes(
          join(homeDir, '.convex', 'anonymous-convex-backend-state', 'anonymous-agent'),
        ),
    );
  });

  it('accepts when the shared directory is absent', () => {
    assert.doesNotThrow(() =>
      assertNoSharedState({ homeDir: home({ shared: false }), projectDir: projectDir() }),
    );
  });

  it('accepts when the e2e dir already has its own local deployment', () => {
    const dir = projectDir({ config: LOCAL_CONFIG });
    assert.doesNotThrow(() =>
      assertNoSharedState({ homeDir: home({ shared: true }), projectDir: dir }),
    );
  });
});

describe('ports', () => {
  async function listener() {
    const server = createServer();
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    return { port, close: () => new Promise((resolve) => server.close(resolve)) };
  }

  it('isListening is true while a process listens and false after it stops', async () => {
    const { port, close } = await listener();
    assert.equal(await isListening(port), true);
    await close();
    assert.equal(await isListening(port), false);
  });

  it('assertPortsFree names a port another process holds', async () => {
    const { port, close } = await listener();
    try {
      await assert.rejects(assertPortsFree([port]), new RegExp(`port ${port} is in use`));
    } finally {
      await close();
    }
  });
});

describe('seedDemoCalls (seed-demo)', () => {
  it('sets PREVIEW_ORIGIN_PATTERN to the given pattern, then runs seed:demo, both through runConvex', () => {
    const pattern = String.raw`^https://(main)--site\.netlify\.app$`;
    const calls = seedDemoCalls(pattern);
    assert.deepEqual(calls, [
      ['env', 'set', 'PREVIEW_ORIGIN_PATTERN', pattern],
      ['run', 'seed:demo'],
    ]);
    for (const args of calls) {
      assert.ok((args[0] === 'env' && args[1] === 'set') || args[0] === 'run', args.join(' '));
    }
  });
});

describe('previewOriginPattern (seed-demo)', () => {
  it('reads the constant from convex/lib/previewOrigin.ts with no module-type warning', () => {
    // A fresh process: Node warns once per file, and this test process may have loaded it.
    const script =
      `const { previewOriginPattern } = await import(${JSON.stringify(
        new URL('./e2e-convex.mjs', import.meta.url).href,
      )});\n` + 'process.stdout.write(await previewOriginPattern());';
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      encoding: 'utf8',
    });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /^\^https:\/\/.*netlify\\\.app\$$/);
    assert.equal(run.stderr, '');
  });

  it('restores process.emitWarning afterwards', async () => {
    const before = process.emitWarning;
    assert.equal(typeof (await previewOriginPattern()), 'string');
    assert.equal(process.emitWarning, before);
  });
});

describe('main', () => {
  for (const command of ['push', 'serve', 'setup', 'seed-demo', 'run']) {
    it(`${command} refuses with E2E_BASE_URL set and spawns nothing`, async () => {
      const spawned = [];
      const errors = [];
      const code = await main([command, 'testing:ping'], {
        env: { E2E_BASE_URL: 'https://example.netlify.app' },
        spawnCli: async (...args) => {
          spawned.push(args);
          return { code: 0, stdout: '', stderr: '' };
        },
        startCli: (...args) => {
          spawned.push(args);
          throw new Error('must not start');
        },
        log: () => {},
        error: (line) => errors.push(line),
      });
      assert.equal(code, 1);
      assert.equal(spawned.length, 0);
      assert.match(errors.join('\n'), /E2E_BASE_URL/);
    });
  }
});

describe('main setup (globalSetup)', () => {
  function fakeClock() {
    let time = 0;
    const sleeps = [];
    return {
      sleeps,
      now: () => time,
      sleep: async (ms) => {
        sleeps.push(ms);
        time += ms;
      },
    };
  }

  const withoutTargetFile = (args) => args.slice(0, -2);
  async function setup({
    fail,
    failures = {},
    stderr,
    clock = fakeClock(),
    randomBytes,
    env = {},
  } = {}) {
    const dir = projectDir({ config: LOCAL_CONFIG });
    const calls = [];
    const lines = [];
    const remaining = new Map(Object.entries(fail ? { ...failures, [fail]: Infinity } : failures));
    const code = await main(['setup'], {
      env,
      projectDir: dir,
      instanceName: async () => 'anonymous-agent',
      ...(randomBytes && { randomBytes }),
      spawnCli: async (args) => {
        calls.push(withoutTargetFile(args));
        // Like the real CLI: a value that starts with `-` is parsed as an option.
        if (args[0] === 'env' && args[3]?.startsWith('-')) {
          return { code: 1, stdout: '', stderr: "error: unknown option '<redacted>'" };
        }
        const left = remaining.get(args[2]) ?? 0;
        if (left > 0) {
          remaining.set(args[2], left - 1);
          return {
            code: 1,
            stdout: '',
            // The default prints the `NAME=value` pair twice, to prove every occurrence is redacted.
            stderr:
              stderr ??
              `cannot set ${args.slice(2, 4).join('=')}\nretry: ${args.slice(2, 4).join('=')}`,
          };
        }
        const reset = { documents: 0, authDocuments: 3, scheduledFunctions: 0, files: 0 };
        return { code: 0, stdout: args[0] === 'run' ? JSON.stringify(reset) : '', stderr: '' };
      },
      log: (line) => lines.push(line),
      error: (line) => lines.push(line),
      wait: { ...clock },
    });
    return { code, calls, output: lines.join('\n'), clock };
  }

  it('sets IS_TEST, SITE_URL, a new random BETTER_AUTH_SECRET, and the Stripe webhook secrets, then resets', async () => {
    const first = await setup();
    assert.equal(first.code, 0);
    assert.deepEqual(
      first.calls.map((args) => args.slice(0, 3)),
      [
        ['env', 'set', 'IS_TEST'],
        ['env', 'set', 'SITE_URL'],
        ['env', 'set', 'BETTER_AUTH_SECRET'],
        ['env', 'set', 'STRIPE_WEBHOOK_SECRET'],
        ['env', 'set', 'STRIPE_CONNECT_WEBHOOK_SECRET'],
        ['run', 'testing:reset'],
      ],
    );
    assert.deepEqual(first.calls[0], ['env', 'set', 'IS_TEST', 'true']);
    assert.deepEqual(first.calls[1], ['env', 'set', 'SITE_URL', E2E_SITE_URL]);
    assert.equal(E2E_SITE_URL, 'http://localhost:4000');

    const secret = first.calls[2][3];
    assert.match(secret, /^[0-9a-f]{64}$/);
    assert.ok(!first.output.includes(secret), 'the secret is printed');
    const second = await setup();
    assert.notEqual(second.calls[2][3], secret);
    assert.deepEqual(first.clock.sleeps, [], 'a backend that is ready costs no wait');
  });

  it('turns sending off with E2E_AUTH_EMAIL_DISABLED=true, and says so', async () => {
    const { code, calls, output } = await setup({ env: { E2E_AUTH_EMAIL_DISABLED: 'true' } });
    assert.equal(code, 0, output);
    assert.deepEqual(
      calls.map((args) => args.slice(0, 3).join(' ')),
      [
        'env set IS_TEST',
        'env set SITE_URL',
        'env set AUTH_EMAIL_DISABLED',
        'env set BETTER_AUTH_SECRET',
        'env set STRIPE_WEBHOOK_SECRET',
        'env set STRIPE_CONNECT_WEBHOOK_SECRET',
        'run testing:reset',
      ],
    );
    assert.deepEqual(calls[2], ['env', 'set', 'AUTH_EMAIL_DISABLED', 'true']);
    assert.match(output, /AUTH_EMAIL_DISABLED=true/);
  });

  it('leaves sending on for any other E2E_AUTH_EMAIL_DISABLED value', async () => {
    for (const value of ['false', '1', '']) {
      const { calls, output } = await setup({ env: { E2E_AUTH_EMAIL_DISABLED: value } });
      assert.ok(!calls.some((args) => args[2] === 'AUTH_EMAIL_DISABLED'), value);
      assert.doesNotMatch(output, /AUTH_EMAIL_DISABLED/);
    }
  });

  it('sets the secret when the random bytes would give a leading "-" in base64url', async () => {
    // 0xfb encodes to "-" as the first base64url character; the CLI reads such a value as an option.
    const bytes = Buffer.alloc(32, 0xfb);
    assert.ok(bytes.toString('base64url').startsWith('-'), 'the fixture forces a leading -');
    const { code, calls, output } = await setup({ randomBytes: () => bytes });
    assert.equal(code, 0, output);
    assert.deepEqual(
      calls.map((args) => args.slice(0, 3).join(' ')),
      [
        'env set IS_TEST',
        'env set SITE_URL',
        'env set BETTER_AUTH_SECRET',
        'env set STRIPE_WEBHOOK_SECRET',
        'env set STRIPE_CONNECT_WEBHOOK_SECRET',
        'run testing:reset',
      ],
    );
    const secret = calls[2][3];
    assert.ok(!secret.startsWith('-'), 'the secret can be read as an option');
    assert.ok(!output.includes(secret), 'the secret is printed');
  });

  it('never generates a secret that starts with "-", whatever the random bytes', async () => {
    for (const byte of [0x00, 0x7f, 0xfb, 0xff]) {
      const { code, calls } = await setup({ randomBytes: () => Buffer.alloc(32, byte) });
      assert.equal(code, 0);
      assert.match(calls[2][3], /^[0-9a-f]{64}$/);
    }
  });

  it('fails without printing the secret when setting it fails', async () => {
    const { code, calls, output } = await setup({ fail: 'BETTER_AUTH_SECRET' });
    assert.equal(code, 1);
    const secret = calls.find((args) => args[2] === 'BETTER_AUTH_SECRET')[3];
    assert.ok(!output.includes(secret), 'the secret is printed');
    assert.match(output, /BETTER_AUTH_SECRET/);
    // The reset never runs with the old secret's signing key left in place.
    assert.ok(calls.every((args) => args[0] !== 'run'));
  });

  const STRIPE_SECRETS = [
    ['E2E_STRIPE_WEBHOOK_SECRET', 'STRIPE_WEBHOOK_SECRET'],
    ['E2E_STRIPE_CONNECT_WEBHOOK_SECRET', 'STRIPE_CONNECT_WEBHOOK_SECRET'],
  ];
  const hexSecret = () => secureRandomBytes(32).toString('hex');
  const valueSet = (calls, name) => calls.find((args) => args[2] === name)?.[3];

  it('sets the Stripe webhook secrets from the E2E_ variables, never printing them', async () => {
    const env = {
      E2E_STRIPE_WEBHOOK_SECRET: hexSecret(),
      E2E_STRIPE_CONNECT_WEBHOOK_SECRET: hexSecret(),
    };
    const { code, calls, output } = await setup({ env });
    assert.equal(code, 0, output);
    for (const [variable, name] of STRIPE_SECRETS) {
      assert.ok(valueSet(calls, name) === env[variable], `${name} is not ${variable}`);
      assert.ok(!output.includes(env[variable]), `${variable} is printed`);
    }
  });

  it('sets a fresh 64-hex Stripe webhook secret for an absent variable, never printing it', async () => {
    for (const env of [
      {},
      { E2E_STRIPE_WEBHOOK_SECRET: '', E2E_STRIPE_CONNECT_WEBHOOK_SECRET: '' },
    ]) {
      const { code, calls, output } = await setup({ env });
      assert.equal(code, 0, output);
      const values = STRIPE_SECRETS.map(([, name]) => valueSet(calls, name));
      for (const value of values) {
        assert.ok(/^[0-9a-f]{64}$/.test(value), 'the secret is not 64 hex characters');
        assert.ok(!output.includes(value), 'the secret is printed');
      }
      assert.ok(values[0] !== values[1], 'both routes get the same secret');
    }
  });

  it('exits 1 naming only the variable when a Stripe webhook secret is not 64 lowercase hex', async () => {
    const valid = hexSecret();
    const invalid = [
      'not-a-secret',
      valid.slice(1),
      `${valid}0`,
      valid.toUpperCase(),
      `-${valid.slice(1)}`,
      `whsec_${valid.slice(6)}`,
    ];
    for (const [variable] of STRIPE_SECRETS) {
      for (const value of invalid) {
        const env = {
          E2E_STRIPE_WEBHOOK_SECRET: hexSecret(),
          E2E_STRIPE_CONNECT_WEBHOOK_SECRET: hexSecret(),
          [variable]: value,
        };
        const { code, calls, output } = await setup({ env });
        assert.equal(code, 1);
        assert.match(output, new RegExp(`\\b${variable}\\b`));
        assert.ok(!output.includes(value), `the value of ${variable} is printed`);
        assert.deepEqual(calls, [], 'a CLI call ran before the check');
      }
    }
  });

  for (const [variable, name] of STRIPE_SECRETS) {
    it(`fails without printing the secret when setting ${name} fails`, async () => {
      const env = {
        E2E_STRIPE_WEBHOOK_SECRET: hexSecret(),
        E2E_STRIPE_CONNECT_WEBHOOK_SECRET: hexSecret(),
      };
      const { code, calls, output } = await setup({ env, fail: name });
      assert.equal(code, 1);
      assert.match(output, new RegExp(`convex env set ${name} failed`));
      assert.match(output, new RegExp(`cannot set ${name}=<secret>$`, 'm'));
      assert.ok(!output.includes(env[variable]), `${variable} is printed`);
      assert.ok(calls.every((args) => args[0] !== 'run'));
    });
  }

  it('retries `env set` while the backend is not ready: fails twice, then succeeds', async () => {
    const { code, calls, output, clock } = await setup({
      failures: { IS_TEST: 2, BETTER_AUTH_SECRET: 2 },
    });
    assert.equal(code, 0, output);
    assert.deepEqual(
      calls.map((args) => args.slice(0, 3).join(' ')),
      [
        ...Array(3).fill('env set IS_TEST'),
        'env set SITE_URL',
        ...Array(3).fill('env set BETTER_AUTH_SECRET'),
        'env set STRIPE_WEBHOOK_SECRET',
        'env set STRIPE_CONNECT_WEBHOOK_SECRET',
        'run testing:reset',
      ],
    );
    const secrets = calls.filter((args) => args[2] === 'BETTER_AUTH_SECRET').map((args) => args[3]);
    assert.equal(new Set(secrets).size, 1);
    assert.ok(!output.includes(secrets[0]), 'the secret is printed');
    assert.equal(clock.sleeps.length, 4);
    assert.ok(clock.sleeps.every((ms) => ms > 0));
    assert.ok(clock.sleeps[1] > clock.sleeps[0]);
  });

  it('times out with a clear message, naming the call and the wait, never the secret', async () => {
    const clock = fakeClock();
    const { code, calls, output } = await setup({ fail: 'BETTER_AUTH_SECRET', clock });
    assert.equal(code, 1);
    assert.match(output, /convex env set BETTER_AUTH_SECRET failed/);
    assert.match(output, /after 120 s/);
    assert.match(output, /not accepting admin requests/);
    const attempts = calls.filter((args) => args[2] === 'BETTER_AUTH_SECRET');
    assert.ok(attempts.length > 2, 'it retried');
    assert.equal(
      clock.sleeps.reduce((sum, ms) => sum + ms, 0),
      120_000,
      'it waits the full 120 s',
    );
    assert.ok(Math.max(...clock.sleeps) <= 5_000, 'no single wait is longer than 5 s');
    assert.ok(!output.includes(attempts[0][3]), 'the secret is printed');
    assert.ok(calls.every((args) => args[0] !== 'run'));
  });

  it('shows the last CLI error of the secret call on timeout, with the secret redacted', async () => {
    const clock = fakeClock();
    const { calls, output } = await setup({ fail: 'BETTER_AUTH_SECRET', clock });
    const secret = calls.find((args) => args[2] === 'BETTER_AUTH_SECRET')[3];
    // The stub's stderr prints `BETTER_AUTH_SECRET=<value>` twice; each one must end at the label.
    assert.match(output, /last error:[\s\S]*cannot set BETTER_AUTH_SECRET=<secret>$/m);
    assert.equal(output.match(/BETTER_AUTH_SECRET=<secret>$/gm)?.length, 2, 'both are redacted');
    assert.ok(!output.includes(secret), 'the secret is printed');
    for (let i = 0; i + 8 <= secret.length; i++) {
      assert.ok(!output.includes(secret.slice(i, i + 8)), `part of the secret is printed at ${i}`);
    }
  });

  it('shows the last CLI error of a non-secret call on timeout', async () => {
    const { code, output } = await setup({ fail: 'IS_TEST', stderr: 'backend is starting' });
    assert.equal(code, 1);
    assert.match(output, /convex env set IS_TEST failed/);
    assert.match(output, /backend is starting/);
  });

  it('does not retry a refused target (another deployment): it fails at once', async () => {
    const dir = projectDir({ config: LOCAL_CONFIG });
    const clock = fakeClock();
    const lines = [];
    const code = await main(['setup'], {
      env: {},
      projectDir: dir,
      instanceName: async () => 'some-other-deployment',
      spawnCli: async () => assert.fail('the CLI must not run against another backend'),
      log: (line) => lines.push(line),
      error: (line) => lines.push(line),
      wait: { timeoutMs: 60_000, ...clock },
    });
    assert.equal(code, 1);
    assert.match(lines.join('\n'), /refused/);
    assert.deepEqual(clock.sleeps, []);
  });

  it('retries while no backend answers yet', async () => {
    const dir = projectDir({ config: LOCAL_CONFIG });
    const clock = fakeClock();
    let probes = 0;
    const lines = [];
    const code = await main(['setup'], {
      env: {},
      projectDir: dir,
      instanceName: async () => {
        if (++probes <= 3)
          throw new Error('e2e-convex: no backend answers at http://127.0.0.1:3210');
        return 'anonymous-agent';
      },
      spawnCli: async (args) => ({
        code: 0,
        stdout: args[0] === 'run' ? '{"documents":0}' : '',
        stderr: '',
      }),
      log: (line) => lines.push(line),
      error: (line) => lines.push(line),
      wait: { timeoutMs: 60_000, ...clock },
    });
    assert.equal(code, 0, lines.join('\n'));
    assert.equal(clock.sleeps.length, 3);
  });
});

describe('main setup (the wait for each admin call, in awake time)', () => {
  const SUSPENDED_MS = 901_000;
  const TICK = 1_000;
  const ok = (args) => ({
    code: 0,
    stdout: args[0] === 'run' ? '{"documents":0}' : '',
    stderr: '',
  });
  const refusal = { code: 1, stdout: '', stderr: 'backend is starting', timedOut: false };
  const timeout = { code: null, stdout: '', stderr: '', timedOut: true };
  const callName = (args) => args.slice(0, args[0] === 'env' ? 3 : 2).join(' ');

  async function setup(reply, host = fakeHost()) {
    const attempts = new Map();
    const calls = [];
    const sleeps = [];
    const lines = [];
    const code = await main(['setup'], {
      env: {},
      projectDir: projectDir({ config: LOCAL_CONFIG }),
      instanceName: async () => 'anonymous-agent',
      spawnCli: async (args) => {
        const call = callName(args);
        const attempt = (attempts.get(call) ?? 0) + 1;
        attempts.set(call, attempt);
        calls.push(call);
        return reply(call, attempt, host, args) ?? ok(args);
      },
      hostClocks: host.clocks,
      wait: {
        sleep: async (ms) => {
          sleeps.push(ms);
          host.elapse(ms);
        },
      },
      log: (line) => lines.push(line),
      error: (line) => lines.push(line),
    });
    return { code, calls, sleeps, output: lines.join('\n'), host };
  }

  it('retries `env set` after a timeout: times out once, then answers', async () => {
    const { code, calls, output } = await setup((call, attempt) =>
      call === 'env set IS_TEST' && attempt === 1 ? timeout : undefined,
    );
    assert.equal(code, 0, output);
    assert.equal(calls.filter((call) => call === 'env set IS_TEST').length, 2);
  });

  it('passes when `env set` is refused until 119 s of awake time', async () => {
    const { code, output } = await setup((call, _attempt, host) =>
      call === 'env set SITE_URL' && host.elapsedMs < 119_000 ? refusal : undefined,
    );
    assert.equal(code, 0, output);
  });

  it('fails past 120 s of awake time and names the call', async () => {
    const { code, calls, sleeps, output } = await setup((call) =>
      call === 'env set SITE_URL' ? refusal : undefined,
    );
    assert.equal(code, 1);
    assert.match(output, /convex env set SITE_URL failed after 120 s/);
    assert.match(output, /last error:[\s\S]*backend is starting/);
    assert.equal(
      sleeps.reduce((sum, ms) => sum + ms, 0),
      120_000,
    );
    assert.equal(calls.at(-1), 'env set SITE_URL', 'the reset never runs');
  });

  it('gives each call its own 120 s, counted from its first attempt', async () => {
    const started = new Map();
    const { code, output, host } = await setup((call, _attempt, host) => {
      if (call === 'run testing:reset') return undefined;
      started.set(call, started.get(call) ?? host.elapsedMs);
      return host.elapsedMs - started.get(call) < 100_000 ? refusal : undefined;
    });
    assert.equal(code, 0, output);
    assert.ok(host.elapsedMs > 300_000, 'three calls waited 100 s each, more than one deadline');
  });

  it('retries `testing:reset` after a refusal: refused once, then answers', async () => {
    const { code, calls, output } = await setup((call, attempt) =>
      call === 'run testing:reset' && attempt === 1 ? refusal : undefined,
    );
    assert.equal(code, 0, output);
    assert.equal(calls.filter((call) => call === 'run testing:reset').length, 2);
  });

  it('fails `testing:reset` past 120 s of refusals', async () => {
    const { code, output } = await setup((call) =>
      call === 'run testing:reset' ? refusal : undefined,
    );
    assert.equal(code, 1);
    assert.match(output, /convex run testing:reset failed after 120 s/);
  });

  it('does not retry `testing:reset` after a timeout: one attempt, then it names the call', async () => {
    const { code, calls, sleeps, output } = await setup((call) =>
      call === 'run testing:reset' ? timeout : undefined,
    );
    assert.equal(code, 1);
    assert.equal(calls.filter((call) => call === 'run testing:reset').length, 1);
    assert.match(output, /convex run testing:reset got no answer within 60 s/);
    assert.match(output, /not retried/);
    assert.deepEqual(sleeps, []);
    assert.doesNotMatch(output, /host was suspended/);
  });

  describe('when the host is suspended during the wait', () => {
    const suspend = (host) => host.elapse(TICK + SUSPENDED_MS);

    it('keeps the deadline at 120 s of awake time and ends the message with the suspension', async () => {
      const { code, sleeps, output } = await setup((call, attempt, host) => {
        if (call !== 'env set IS_TEST') return undefined;
        if (attempt === 3) suspend(host);
        return refusal;
      });
      assert.equal(code, 1);
      assert.match(output, /convex env set IS_TEST failed after 120 s/);
      assert.match(output, /; the host was suspended for 901 s during the wait$/);
      const awakeWaited = sleeps.reduce((sum, ms) => sum + ms, 0);
      assert.ok(
        Math.abs(awakeWaited - (120_000 - TICK)) <= TICK,
        `waited ${awakeWaited} ms awake, not ${120_000 - TICK} ms (120 s less the tick that saw the gap)`,
      );
    });

    it('passes when a call times out across the suspension and then answers', async () => {
      const { code, output } = await setup((call, attempt, host) => {
        if (call !== 'env set BETTER_AUTH_SECRET' || attempt > 1) return undefined;
        suspend(host);
        return timeout;
      });
      assert.equal(code, 0, output);
    });

    it('fails a reset that timed out in the suspension at once, with the suspension in the message', async () => {
      const { code, calls, sleeps, output } = await setup((call, _attempt, host) => {
        if (call !== 'run testing:reset') return undefined;
        suspend(host);
        return timeout;
      });
      assert.equal(code, 1);
      assert.equal(calls.filter((call) => call === 'run testing:reset').length, 1);
      assert.deepEqual(sleeps, []);
      assert.match(output, /convex run testing:reset got no answer/);
      assert.match(output, /; the host was suspended for 901 s during the wait$/);
    });

    it('counts only the suspension inside the failing call', async () => {
      const { code, output } = await setup((call, attempt, host) => {
        if (call === 'env set IS_TEST' && attempt === 1) {
          suspend(host);
          return undefined;
        }
        return call === 'env set SITE_URL' ? refusal : undefined;
      });
      assert.equal(code, 1);
      assert.match(output, /convex env set SITE_URL failed after 120 s/);
      assert.doesNotMatch(output, /host was suspended/);
    });
  });
});

describe('retryUntilReady redacts a secret from every failure it throws', () => {
  const SECRET = 'sentinel-secret-9f3a';
  const failing = (extra) => async () => {
    throw Object.assign(new Error(`convex call failed: ${SECRET}`), extra);
  };
  const options = { label: 'convex call', redact: SECRET, sleep: async () => {} };

  it('after the deadline', async () => {
    let time = 0;
    await assert.rejects(
      retryUntilReady(failing({}), {
        ...options,
        now: () => (time += 60_000),
      }),
      (failure) => !failure.message.includes(SECRET) && failure.message.includes('<secret>'),
    );
  });

  it('for a timeout that is not retried', async () => {
    await assert.rejects(
      retryUntilReady(failing({ timedOut: true }), { ...options, retryTimeouts: false }),
      (failure) =>
        !failure.message.includes(SECRET) &&
        failure.message.includes('<secret>') &&
        failure.message.includes('not retried'),
    );
  });
});

describe('seed-demo with a demo account password', () => {
  const THROWAWAY = 'throwaway local passphrase 2026';

  it('seedDemoCalls sets DEMO_ACCOUNT_PASSWORD between the pattern and the seed, only when given', () => {
    const pattern = '^x$';
    assert.deepEqual(seedDemoCalls(pattern, ''), seedDemoCalls(pattern));
    assert.deepEqual(seedDemoCalls(pattern, THROWAWAY), [
      ['env', 'set', 'PREVIEW_ORIGIN_PATTERN', pattern],
      ['env', 'set', 'DEMO_ACCOUNT_PASSWORD', THROWAWAY],
      ['run', 'seed:demo'],
    ]);
  });

  it('main passes the shell variable to the local backend only, and prints no value', async () => {
    const dir = projectDir({ config: LOCAL_CONFIG });
    const calls = [];
    const lines = [];
    const code = await main(['seed-demo'], {
      env: { DEMO_ACCOUNT_PASSWORD: THROWAWAY },
      projectDir: dir,
      instanceName: async () => 'anonymous-agent',
      spawnCli: async (args) => {
        calls.push(args.slice(0, 3));
        return { code: 0, stdout: args[0] === 'run' ? '{"accounts":{}}' : '', stderr: '' };
      },
      log: (line) => lines.push(line),
      error: (line) => lines.push(line),
    });
    assert.equal(code, 0, lines.join('\n'));
    assert.deepEqual(
      calls.map((args) => args.slice(0, 3)),
      [
        ['env', 'set', 'PREVIEW_ORIGIN_PATTERN'],
        ['env', 'set', 'DEMO_ACCOUNT_PASSWORD'],
        ['run', 'seed:demo', '--env-file'],
      ],
    );
    assert.ok(!lines.join('\n').includes(THROWAWAY));
  });

  it('main redacts the value from a failure the CLI echoes', async () => {
    const dir = projectDir({ config: LOCAL_CONFIG });
    const lines = [];
    const code = await main(['seed-demo'], {
      env: { DEMO_ACCOUNT_PASSWORD: THROWAWAY },
      projectDir: dir,
      instanceName: async () => 'anonymous-agent',
      spawnCli: async (args) =>
        args[2] === 'DEMO_ACCOUNT_PASSWORD'
          ? { code: 1, stdout: '', stderr: `bad value ${THROWAWAY}` }
          : { code: 0, stdout: '{}', stderr: '' },
      log: (line) => lines.push(line),
      error: (line) => lines.push(line),
    });
    assert.equal(code, 1);
    assert.ok(!lines.join('\n').includes(THROWAWAY));
  });
});

describe('main seed-demo', () => {
  it('checks the target like setup and run: the given project dir and instance name', async () => {
    const dir = projectDir({ config: LOCAL_CONFIG });
    const calls = [];
    const checked = [];
    const lines = [];
    const code = await main(['seed-demo'], {
      env: {},
      projectDir: dir,
      instanceName: async (url) => {
        checked.push(url);
        return 'anonymous-agent';
      },
      spawnCli: async (args, options) => {
        calls.push({ args: args.slice(0, -2), cwd: options.cwd });
        return { code: 0, stdout: args[0] === 'run' ? '{"organizations":4}' : '', stderr: '' };
      },
      log: (line) => lines.push(line),
      error: (line) => lines.push(line),
    });
    assert.equal(code, 0, lines.join('\n'));
    assert.deepEqual(
      calls.map(({ args }) => args.slice(0, 2)),
      [
        ['env', 'set'],
        ['run', 'seed:demo'],
      ],
    );
    assert.deepEqual(
      calls.map(({ cwd }) => cwd),
      [dir, dir],
    );
    assert.deepEqual(checked, [LOCAL_CONVEX_URL, LOCAL_CONVEX_URL]);
  });

  it('refuses without spawning the CLI when the backend is another deployment', async () => {
    const dir = projectDir({ config: LOCAL_CONFIG });
    const spawned = [];
    const lines = [];
    const code = await main(['seed-demo'], {
      env: {},
      projectDir: dir,
      instanceName: async () => 'someone-elses-deployment',
      spawnCli: async (args) => {
        spawned.push(args);
        return { code: 0, stdout: '', stderr: '' };
      },
      log: (line) => lines.push(line),
      error: (line) => lines.push(line),
    });
    assert.equal(code, 1);
    assert.equal(spawned.length, 0);
    assert.match(lines.join('\n'), /refused/);
  });
});

describe('main with the backend port held by another process', () => {
  async function hold(port) {
    const server = createServer();
    const held = await new Promise((resolve, reject) => {
      server.once('error', (failure) =>
        failure.code === 'EADDRINUSE' ? resolve(false) : reject(failure),
      );
      server.listen(port, '127.0.0.1', () => resolve(true));
    });
    // `close` waits for open connections, so any client that connects while the port is held would
    // hang the release; destroy them.
    server.on('connection', (socket) => socket.destroy());
    return () => (held ? new Promise((resolve) => server.close(resolve)) : Promise.resolve());
  }

  for (const command of ['push', 'serve']) {
    it(`${command} fails before starting the CLI, so nothing is pushed`, async () => {
      const release = await hold(BACKEND.cloudPort);
      try {
        const started = [];
        const errors = [];
        const code = await main([command], {
          env: {},
          homeDir: mkdtempSync(join(tmpdir(), 'e2e-convex-home-')),
          projectDir: projectDir(),
          startCli: async (...args) => {
            started.push(args);
            return 0;
          },
          log: () => {},
          error: (line) => errors.push(line),
        });
        assert.equal(code, 1);
        assert.equal(started.length, 0);
        assert.match(errors.join('\n'), new RegExp(`port ${BACKEND.cloudPort} is in use`));
      } finally {
        await release();
      }
    });
  }
});

describe('main with shared anonymous-agent state in the home directory', () => {
  for (const command of ['push', 'serve']) {
    it(`${command} refuses, names the directory, and never starts the CLI`, async () => {
      const homeDir = mkdtempSync(join(tmpdir(), 'e2e-convex-home-'));
      temps.push(homeDir);
      const shared = join(homeDir, '.convex', 'anonymous-convex-backend-state', 'anonymous-agent');
      mkdirSync(shared, { recursive: true });
      const started = [];
      const errors = [];
      const code = await main([command], {
        env: {},
        homeDir,
        projectDir: projectDir(),
        startCli: async (...args) => {
          started.push(args);
          return 0;
        },
        log: () => {},
        error: (line) => errors.push(line),
      });
      assert.equal(code, 1);
      assert.equal(started.length, 0);
      assert.ok(errors.join('\n').includes(shared), errors.join('\n'));
    });
  }

  it('push proceeds when the e2e dir already has its own local deployment', async () => {
    const homeDir = mkdtempSync(join(tmpdir(), 'e2e-convex-home-'));
    temps.push(homeDir);
    mkdirSync(join(homeDir, '.convex', 'anonymous-convex-backend-state', 'anonymous-agent'), {
      recursive: true,
    });
    const dir = projectDir({ config: LOCAL_CONFIG });
    const started = [];
    const code = await main(['push'], {
      env: {},
      homeDir,
      projectDir: dir,
      startCli: async (args, options) => {
        started.push({ args, options });
        return 0;
      },
      log: () => {},
      error: () => {},
      portsFree: async () => {},
    });
    assert.equal(code, 0);
    assert.equal(started.length, 1);
    assert.equal(started[0].options.cwd, dir);
  });
});

describe('main push deletes the earlier backend data', () => {
  const KEPT = ['config.json', 'dashboard.json'];

  function projectWithData() {
    const dir = projectDir({ config: LOCAL_CONFIG });
    const local = join(dir, '.convex', 'local', 'default');
    writeFileSync(join(local, 'dashboard.json'), '{}');
    for (const name of BACKEND_DATA_NAMES) {
      if (name === 'convex_local_storage') {
        mkdirSync(join(local, name, 'files'), { recursive: true });
        writeFileSync(join(local, name, 'files', 'blob'), 'x');
      } else {
        writeFileSync(join(local, name), 'x');
      }
    }
    return { dir, local };
  }

  function homeWithLegacyState() {
    const homeDir = mkdtempSync(join(tmpdir(), 'e2e-convex-home-'));
    temps.push(homeDir);
    mkdirSync(join(homeDir, ...SHARED_STATE_DIRNAME, DEPLOYMENT_NAME), { recursive: true });
    return homeDir;
  }

  function present(local) {
    return readdirSync(local).sort();
  }

  const noPortsHeld = async () => {};

  it('removes the data files and keeps the config before the CLI starts', async () => {
    const { dir, local } = projectWithData();
    const seenAtStart = [];
    const code = await main(['push'], {
      env: {},
      homeDir: mkdtempSync(join(tmpdir(), 'e2e-convex-home-')),
      projectDir: dir,
      portsFree: noPortsHeld,
      startCli: async () => {
        seenAtStart.push(present(local));
        return 0;
      },
      log: () => {},
      error: () => {},
    });
    assert.equal(code, 0);
    assert.deepEqual(seenAtStart, [KEPT]);
  });

  it('deletes nothing and starts nothing when a port is busy', async () => {
    const { dir, local } = projectWithData();
    const before = present(local);
    const started = [];
    const code = await main(['push'], {
      env: {},
      homeDir: mkdtempSync(join(tmpdir(), 'e2e-convex-home-')),
      projectDir: dir,
      portsFree: async () => {
        throw new Error('port 3210 is in use');
      },
      startCli: async (...args) => {
        started.push(args);
        return 0;
      },
      log: () => {},
      error: () => {},
    });
    assert.equal(code, 1);
    assert.equal(started.length, 0);
    assert.deepEqual(present(local), before);
  });

  it('with the legacy directory and its own config, deletes the data and later runs still pass the check', async () => {
    const { dir, local } = projectWithData();
    const homeDir = homeWithLegacyState();
    const options = {
      env: {},
      homeDir,
      projectDir: dir,
      portsFree: noPortsHeld,
      startCli: async () => 0,
      log: () => {},
      error: () => {},
    };
    assert.equal(await main(['push'], options), 0);
    assert.deepEqual(present(local), KEPT);
    assert.equal(await main(['push'], options), 0);
    assert.equal(await main(['serve'], options), 0);
  });

  it('with the legacy directory and no config, refuses, deletes nothing, and starts nothing', async () => {
    const dir = projectDir();
    const local = join(dir, '.convex', 'local', 'default');
    mkdirSync(local, { recursive: true });
    writeFileSync(join(local, 'convex_local_backend.sqlite3'), 'x');
    const started = [];
    const code = await main(['push'], {
      env: {},
      homeDir: homeWithLegacyState(),
      projectDir: dir,
      portsFree: noPortsHeld,
      startCli: async (...args) => {
        started.push(args);
        return 0;
      },
      log: () => {},
      error: () => {},
    });
    assert.equal(code, 1);
    assert.equal(started.length, 0);
    assert.deepEqual(present(local), ['convex_local_backend.sqlite3']);
  });

  it('serve deletes nothing', async () => {
    const { dir, local } = projectWithData();
    const before = present(local);
    const code = await main(['serve'], {
      env: {},
      homeDir: mkdtempSync(join(tmpdir(), 'e2e-convex-home-')),
      projectDir: dir,
      portsFree: noPortsHeld,
      startCli: async () => 0,
      log: () => {},
      error: () => {},
    });
    assert.equal(code, 0);
    assert.deepEqual(present(local), before);
  });

  it(
    'fails naming the path and starts nothing when a file cannot be deleted',
    { skip: process.getuid?.() === 0 && 'root ignores directory permissions' },
    async (t) => {
      const { dir, local } = projectWithData();
      chmodSync(local, 0o500);
      t.after(() => chmodSync(local, 0o700));
      const started = [];
      const errors = [];
      const code = await main(['push'], {
        env: {},
        homeDir: mkdtempSync(join(tmpdir(), 'e2e-convex-home-')),
        projectDir: dir,
        portsFree: noPortsHeld,
        startCli: async (...args) => {
          started.push(args);
          return 0;
        },
        log: () => {},
        error: (line) => errors.push(line),
      });
      assert.equal(code, 1);
      assert.equal(started.length, 0);
      assert.ok(
        errors.join('\n').includes(join(local, 'convex_local_backend.sqlite3')),
        errors.join('\n'),
      );
    },
  );
});

describe('e2ePlan (npm run e2e)', () => {
  const step = (plan, name) => plan.find((s) => s.name === name);

  it('locally: pushes to the local backend, builds with its URL, then runs Playwright', () => {
    const plan = e2ePlan({ env: { PATH: '/bin', CONVEX_URL: 'https://fake.convex.cloud' } }, [
      'e2e/smoke.spec.ts',
    ]);
    assert.deepEqual(
      plan.map((s) => s.name),
      ['convex push', 'build', 'playwright'],
    );
    assert.deepEqual(step(plan, 'convex push').args.slice(-1), ['push']);
    assert.equal(step(plan, 'build').env.CONVEX_URL, LOCAL_CONVEX_URL);
    assert.deepEqual(step(plan, 'build').args.slice(-3), [
      'build',
      '--configuration',
      'development',
    ]);
    assert.deepEqual(step(plan, 'playwright').args.slice(-2), ['test', 'e2e/smoke.spec.ts']);
  });

  it('with E2E_BASE_URL: no Convex step, and the build environment is the caller’s', () => {
    const env = { PATH: '/bin', E2E_BASE_URL: 'https://example.netlify.app' };
    const plan = e2ePlan({ env }, []);
    assert.deepEqual(
      plan.map((s) => s.name),
      ['build', 'playwright'],
    );
    for (const s of plan) assert.ok(!s.args.some((arg) => arg.includes('e2e-convex')));
    assert.deepEqual(step(plan, 'build').env, env);
  });
});

describe('timeouts on Convex CLI calls', () => {
  const STALLED_CLI_WITH_CHILD = `
    import { spawn } from 'node:child_process';
    import { writeFileSync } from 'node:fs';
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
    writeFileSync(process.env.FAKE_PID_FILE, JSON.stringify({ cli: process.pid, child: child.pid }));
    setInterval(() => {}, 1000);
  `;

  function fakeCli() {
    const dir = mkdtempSync(join(tmpdir(), 'e2e-convex-fake-cli-'));
    temps.push(dir);
    const cli = join(dir, 'cli.mjs');
    writeFileSync(cli, STALLED_CLI_WITH_CHILD);
    return { cli, pidFile: join(dir, 'pids.json') };
  }

  const alive = (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };

  async function until(condition, what) {
    const deadline = Date.now() + 10_000;
    while (!condition()) {
      assert.ok(Date.now() < deadline, `timed out waiting for ${what}`);
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }

  const targetFiles = (dir) => readdirSync(dir).filter((name) => name.startsWith('target-'));

  it('stops a CLI call that never answers, with its child, and removes the target file', async () => {
    const dir = projectDir({ config: LOCAL_CONFIG });
    const { cli, pidFile } = fakeCli();
    const started = Date.now();
    await assert.rejects(
      runConvex(['run', 'testing:seedLeague'], {
        projectDir: dir,
        expectedProjectDir: dir,
        instanceName: async () => 'anonymous-agent',
        spawnCli: (args, options) => captureCli(args, { ...options, cli }),
        env: { FAKE_PID_FILE: pidFile },
        timeoutMs: 1_500,
      }),
      (failure) =>
        failure.message.includes(LOCAL_CONVEX_URL) &&
        failure.message.includes('convex-local-backend') &&
        failure.message.includes('run testing:seedLeague') &&
        !failure.message.includes(ADMIN_KEY),
    );
    assert.ok(Date.now() - started < 8_000, 'the call ended soon after its timeout');
    const pids = JSON.parse(readFileSync(pidFile, 'utf8'));
    await until(() => !alive(pids.cli) && !alive(pids.child), 'the CLI and its child to exit');
    assert.deepEqual(targetFiles(dir), []);
  });

  it('leaves no target file and no process when the script is sent SIGTERM mid-call', async () => {
    const dir = projectDir({ config: LOCAL_CONFIG });
    const { cli, pidFile } = fakeCli();
    const harness = join(dirname(cli), 'harness.mjs');
    writeFileSync(
      harness,
      `
      import { captureCli, runConvex } from ${JSON.stringify(new URL('./e2e-convex.mjs', import.meta.url).href)};
      try {
        await runConvex(['run', 'testing:ping'], {
          projectDir: ${JSON.stringify(dir)},
          expectedProjectDir: ${JSON.stringify(dir)},
          instanceName: async () => 'anonymous-agent',
          spawnCli: (args, options) => captureCli(args, { ...options, cli: ${JSON.stringify(cli)} }),
          env: { FAKE_PID_FILE: ${JSON.stringify(pidFile)} },
          timeoutMs: 600_000,
        });
      } catch (failure) {
        console.error(failure.message);
        process.exitCode = failure.exitCode ?? 1;
      }
      `,
    );
    const script = spawn(process.execPath, [harness], { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    script.stderr.setEncoding('utf8').on('data', (chunk) => (stderr += chunk));
    const exited = new Promise((resolve) => script.on('close', (code) => resolve(code)));
    try {
      await until(() => existsSync(pidFile), 'the fake CLI to start');
      assert.equal(targetFiles(dir).length, 1, 'the target file exists while the CLI runs');
      script.kill('SIGTERM');
      assert.equal(await exited, 143);
      assert.match(stderr, /stopped by SIGTERM/);
      const pids = JSON.parse(readFileSync(pidFile, 'utf8'));
      await until(() => !alive(pids.cli) && !alive(pids.child), 'the CLI and its child to exit');
      assert.deepEqual(targetFiles(dir), []);
    } finally {
      script.kill('SIGKILL');
      if (existsSync(pidFile)) {
        const pids = JSON.parse(readFileSync(pidFile, 'utf8'));
        for (const pid of [pids.cli, pids.child]) {
          try {
            process.kill(pid, 'SIGKILL');
          } catch {
            // Already gone.
          }
        }
      }
    }
  });

  it('stops setup at once when a signal ends a CLI call, with the signal exit code', async () => {
    const dir = projectDir({ config: LOCAL_CONFIG });
    const calls = [];
    const errors = [];
    const code = await main(['setup'], {
      projectDir: dir,
      instanceName: async () => 'anonymous-agent',
      spawnCli: async (args) => {
        calls.push(args.slice(0, 2).join(' '));
        return { code: null, stdout: '', stderr: '', timedOut: false, signalled: 'SIGINT' };
      },
      env: {},
      log: () => {},
      error: (line) => errors.push(line),
      wait: { sleep: async () => {} },
    });
    assert.equal(code, 130);
    assert.deepEqual(calls, ['env set']);
    assert.match(errors.join('\n'), /stopped by SIGINT/);
  });

  it('keeps convexRun free of any backstop timeout, and a test call below a setup call', () => {
    const source = readFileSync(join(ROOT, 'e2e', 'support', 'convex.ts'), 'utf8');
    assert.doesNotMatch(source, /backstop|CONVEX_RUN_TIMEOUT_MS|execFile/);
    assert.equal('backstopGraceMs' in TIMEOUTS, false);
    assert.ok(TIMEOUTS.testCallTimeoutMs < TIMEOUTS.setupCallTimeoutMs);
  });

  it('gives setup and seed-demo the setup timeout on the CLI', async () => {
    const dir = projectDir({ config: LOCAL_CONFIG });
    const timeouts = [];
    const spawnCli = async (args, options) => {
      timeouts.push({ call: args.slice(0, 2).join(' '), timeoutMs: options.timeoutMs });
      return { code: 0, stdout: '{"documents":0}\n', stderr: '' };
    };
    const options = {
      projectDir: dir,
      instanceName: async () => 'anonymous-agent',
      spawnCli,
      env: { DEMO_ACCOUNT_PASSWORD: '' },
      log: () => {},
      error: () => {},
      wait: {},
    };
    assert.equal(await main(['setup'], options), 0);
    assert.equal(await main(['seed-demo'], options), 0);
    const byCall = new Set(timeouts.map((t) => `${t.call}=${t.timeoutMs}`));
    assert.ok(byCall.has(`run testing:reset=${TIMEOUTS.setupCallTimeoutMs}`));
    assert.ok(byCall.has(`env set=${TIMEOUTS.setupCallTimeoutMs}`));
    assert.ok(byCall.has(`run seed:demo=${TIMEOUTS.setupCallTimeoutMs}`));
    assert.equal(timeouts.filter((t) => t.timeoutMs !== TIMEOUTS.setupCallTimeoutMs).length, 0);
  });
});

describe('e2e/support/convex.ts (the call from a test)', () => {
  const source = readFileSync(join(ROOT, 'e2e', 'support', 'convex.ts'), 'utf8');

  it('loads the script with a dynamic import(), never a static import', () => {
    assert.match(source, /\bimport\(/);
    assert.doesNotMatch(source, /^import[^;]*e2e-convex\.mjs/m);
    assert.doesNotMatch(source, /^import[^;]*from\s+['"][^'"]*scripts\//m);
    assert.doesNotMatch(source, /\brequire\(/);
  });

  it('loads the script once per worker, in a module-level promise', () => {
    assert.match(source, /^let \w+: Promise<[^>]*> \| undefined/m);
    assert.equal(source.match(/\bimport\(/g).length, 1);
  });

  it('never uses Playwright request fixtures, whose traces record headers', () => {
    assert.doesNotMatch(source, /\brequest\./);
    assert.doesNotMatch(source, /APIRequestContext/);
    assert.doesNotMatch(source, /\brequest\b.*from '@playwright\/test'/);
  });

  it('keeps the convexRun step title in the report', () => {
    assert.match(source, /test\.step\(`convexRun \$\{name\}`/);
  });

  it('puts no key in a step title or a log line', () => {
    assert.doesNotMatch(source, /adminKey|admin key|console\./i);
  });
});
