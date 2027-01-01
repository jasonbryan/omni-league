import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { constants, homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { behindProxy } from './convex-cli-proxy.mjs';
import { watchSuspension } from './host-suspend.mjs';

export const ROOT = join(import.meta.dirname, '..');
export const PROJECT_DIR = join(ROOT, '.convex-e2e');
export const BACKEND = Object.freeze(
  JSON.parse(readFileSync(join(ROOT, 'e2e', 'support', 'convex-backend.json'), 'utf8')),
);
export const LOCAL_CONVEX_URL = `http://127.0.0.1:${BACKEND.cloudPort}`;
export const TIMEOUTS = Object.freeze(
  JSON.parse(readFileSync(join(ROOT, 'e2e', 'support', 'convex-timeouts.json'), 'utf8')),
);
export const E2E_SITE_URL = 'http://localhost:4000';

export const DEPLOYMENT_NAME = 'anonymous-agent';

const CLI = join(ROOT, 'node_modules', 'convex', 'bin', 'main.js');
const CLI_PROXY_PRELOAD = pathToFileURL(join(ROOT, 'scripts', 'convex-cli-proxy.mjs')).href;
const SELECT_FILE = 'select.env';
export const SETUP_READY_TIMEOUT_MS = 120_000;
const BACKOFF_FIRST_MS = 250;
const BACKOFF_MAX_MS = 5_000;
export const SHARED_STATE_DIRNAME = Object.freeze(['.convex', 'anonymous-convex-backend-state']);
const ADMIN_KEY_PLACEHOLDER = '<admin key>';
const REMOTE_REFUSAL =
  'e2e-convex: refused: E2E_BASE_URL is set, so this run starts no Convex backend and makes no Convex CLI call';
const USAGE =
  'usage: node scripts/e2e-convex.mjs <push|serve|setup|seed-demo|run <function> [json-args]>';

export function seedDemoCalls(previewOriginPattern, demoAccountPassword = '') {
  return [
    ['env', 'set', 'PREVIEW_ORIGIN_PATTERN', previewOriginPattern],
    ...(demoAccountPassword === ''
      ? []
      : [['env', 'set', 'DEMO_ACCOUNT_PASSWORD', demoAccountPassword]]),
    ['run', 'seed:demo'],
  ];
}

export const STRIPE_WEBHOOK_SECRET_VARIABLES = Object.freeze([
  ['E2E_STRIPE_WEBHOOK_SECRET', 'STRIPE_WEBHOOK_SECRET'],
  ['E2E_STRIPE_CONNECT_WEBHOOK_SECRET', 'STRIPE_CONNECT_WEBHOOK_SECRET'],
]);
const HEX_SECRET = /^[0-9a-f]{64}$/;

export function stripeWebhookSecrets(env, random) {
  return STRIPE_WEBHOOK_SECRET_VARIABLES.map(([variable, name]) => {
    const given = env[variable] ?? '';
    if (given !== '' && !HEX_SECRET.test(given)) {
      throw new Error(`e2e-convex: ${variable} must be 64 lowercase hex characters`);
    }
    return { name, value: given === '' ? random(32).toString('hex') : given };
  });
}

export async function previewOriginPattern() {
  const emitWarning = process.emitWarning;
  process.emitWarning = function (warning, ...rest) {
    const [options, code] = rest;
    const warningCode = typeof options === 'object' && options !== null ? options.code : code;
    if (warningCode === 'MODULE_TYPELESS_PACKAGE_JSON') return;
    return emitWarning.call(this, warning, ...rest);
  };
  try {
    return (await import('../convex/lib/previewOrigin.ts')).PREVIEW_ORIGIN_PATTERN;
  } finally {
    process.emitWarning = emitWarning;
  }
}

export function remoteBaseUrl(env) {
  const value = env['E2E_BASE_URL'];
  return value !== undefined && value !== '' ? value : undefined;
}

export function convexCliEnv(env) {
  const out = {};
  for (const [name, value] of Object.entries(env)) {
    if (!name.startsWith('CONVEX_') && value !== undefined) out[name] = value;
  }
  out['CONVEX_AGENT_MODE'] = 'anonymous';
  return out;
}

export function devArgs({ once }) {
  return [
    'dev',
    ...(once ? ['--once'] : []),
    '--env-file',
    SELECT_FILE,
    '--local-backend-version',
    BACKEND.backendVersion,
    '--local-cloud-port',
    String(BACKEND.cloudPort),
    '--local-site-port',
    String(BACKEND.sitePort),
    '--tail-logs',
    'disable',
    '--typecheck',
    'disable',
  ];
}

export function assertNoSharedState({ homeDir = homedir(), projectDir = PROJECT_DIR } = {}) {
  const shared = join(homeDir, ...SHARED_STATE_DIRNAME, DEPLOYMENT_NAME);
  const own = join(projectDir, '.convex', 'local', 'default', 'config.json');
  if (existsSync(shared) && !existsSync(own)) {
    throw new Error(
      `e2e-convex: refused: ${shared} exists (left by an older Convex CLI and shared by every checkout ` +
        `on this machine), so the CLI would select it instead of creating a deployment in ${projectDir}. ` +
        'Move or delete that directory (stop any backend using it first), then run again.',
    );
  }
}

export const BACKEND_DATA_NAMES = Object.freeze([
  'convex_local_backend.sqlite3',
  'convex_local_backend.sqlite3-wal',
  'convex_local_backend.sqlite3-shm',
  'convex_local_storage',
]);

export function deleteBackendData(projectDir = PROJECT_DIR) {
  const dir = join(projectDir, '.convex', 'local', 'default');
  for (const name of BACKEND_DATA_NAMES) {
    const path = join(dir, name);
    try {
      rmSync(path, { recursive: true, force: true });
    } catch (failure) {
      const reason = failure instanceof Error ? failure.message : String(failure);
      throw new Error(`e2e-convex: cannot delete ${path}: ${reason}`, { cause: failure });
    }
  }
}

function permanent(message) {
  return Object.assign(new Error(message), { permanent: true });
}

export async function retryUntilReady(
  attempt,
  {
    label,
    redact = '',
    timeoutMs = SETUP_READY_TIMEOUT_MS,
    sleep = defaultSleep,
    now = () => performance.now(),
    suspendedMs = () => 0,
    retryTimeouts = true,
  },
) {
  const start = now();
  const suspendedAtStart = suspendedMs();
  const suspension = () => {
    const ms = suspendedMs() - suspendedAtStart;
    return ms > 0 ? `; the host was suspended for ${Math.round(ms / 1000)} s during the wait` : '';
  };
  const redacted = (failure) => {
    const text = failure instanceof Error ? failure.message : String(failure);
    return redact ? text.split(redact).join('<secret>') : text;
  };
  let delay = BACKOFF_FIRST_MS;
  for (;;) {
    let failure;
    try {
      return await attempt();
    } catch (caught) {
      failure = caught;
    }
    if (failure?.permanent) throw failure;
    if (failure?.timedOut && !retryTimeouts) {
      throw new Error(
        `${redacted(failure)}; not retried, because the call may still be running in the backend${suspension()}`,
      );
    }
    const remaining = timeoutMs - (now() - start);
    if (remaining <= 0) {
      throw new Error(
        `e2e-convex: ${label} failed after ${Math.round(timeoutMs / 1000)} s: the local backend ` +
          `is not accepting admin requests\nlast error: ${redacted(failure)}${suspension()}`,
      );
    }
    await sleep(Math.min(delay, remaining));
    delay = Math.min(delay * 2, BACKOFF_MAX_MS);
  }
}

function defaultSleep(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

export function prepareProjectDir(dir = PROJECT_DIR) {
  mkdirSync(dir, { recursive: true });
  const files = {
    'package.json': { private: true, dependencies: { convex: '*' } },
    'convex.json': { functions: '../convex/', aiFiles: { enabled: false } },
  };
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, name), `${JSON.stringify(content, null, 2)}\n`);
  }
  writeFileSync(join(dir, SELECT_FILE), `CONVEX_DEPLOYMENT=anonymous:${DEPLOYMENT_NAME}\n`);
}

export function assertLocalTarget({ url, deploymentName, projectDir }, expectedDir = PROJECT_DIR) {
  const problems = [];
  if (url !== LOCAL_CONVEX_URL) problems.push(`URL ${url} is not ${LOCAL_CONVEX_URL}`);
  if (deploymentName !== DEPLOYMENT_NAME) {
    problems.push(`deployment ${deploymentName} is not ${DEPLOYMENT_NAME}`);
  }
  if (resolve(projectDir) !== resolve(expectedDir)) {
    problems.push(`project directory ${projectDir} is not ${expectedDir}`);
  }
  if (problems.length > 0) {
    throw permanent(
      `e2e-convex: refused: ${problems.join('; ')}. The e2e run targets only the anonymous local backend.`,
    );
  }
}

export function readLocalDeployment(projectDir) {
  const file = join(projectDir, '.convex', 'local', 'default', 'config.json');
  if (!existsSync(file)) {
    throw permanent(
      `e2e-convex: no local deployment in ${file}; run \`node scripts/e2e-convex.mjs push\` first`,
    );
  }
  const config = JSON.parse(readFileSync(file, 'utf8'));
  if (typeof config.adminKey !== 'string' || !Number.isInteger(config.ports?.cloud)) {
    throw permanent(`e2e-convex: ${file} has no admin key or cloud port`);
  }
  return {
    url: `http://127.0.0.1:${config.ports.cloud}`,
    deploymentName: config.deploymentName,
    adminKey: config.adminKey,
  };
}

export const INSTANCE_NAME_TIMEOUT_MS = 5_000;

export async function fetchInstanceName(url, { timeoutMs = INSTANCE_NAME_TIMEOUT_MS } = {}) {
  const describeFailure = (error) => instanceNameFailure(error, url, timeoutMs);
  const response = await fetch(`${url}/instance_name`, {
    signal: AbortSignal.timeout(timeoutMs),
  }).catch((error) => {
    throw describeFailure(error);
  });
  if (!response.ok) throw new Error(`e2e-convex: ${url}/instance_name returned ${response.status}`);
  const body = await response.text().catch((error) => {
    throw describeFailure(error);
  });
  return body.trim();
}

function instanceNameFailure(error, url, timeoutMs) {
  if (error?.name === 'TimeoutError') {
    return new Error(
      `e2e-convex: the backend at ${url} timed out after ${timeoutMs / 1000} s on /instance_name ` +
        '(listening but slow, as under host load)',
    );
  }
  const code = error?.cause?.code;
  if (code === 'ECONNREFUSED') {
    return new Error(`e2e-convex: connection refused at ${url}: no backend is listening`);
  }
  return new Error(`e2e-convex: no answer from ${url}/instance_name: ${code ?? error?.message}`);
}

export async function resolveTarget({
  projectDir = PROJECT_DIR,
  expectedProjectDir = PROJECT_DIR,
  instanceName = fetchInstanceName,
} = {}) {
  const deployment = readLocalDeployment(projectDir);
  assertLocalTarget({ ...deployment, projectDir }, expectedProjectDir);
  const running = await instanceName(deployment.url);
  if (running !== deployment.deploymentName) {
    throw permanent(
      `e2e-convex: refused: the backend at ${deployment.url} is ${running}, not ${deployment.deploymentName}`,
    );
  }
  return deployment;
}

export function captureCli(args, { cwd, env, timeoutMs, cli = CLI }) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [cli, ...args], {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let signalled = null;
    const killGroup = () => {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {}
    };
    const onSignal = (signal) => {
      signalled ??= signal;
      killGroup();
    };
    const timer = setTimeout(() => {
      timedOut = true;
      killGroup();
    }, timeoutMs);
    const signals = ['SIGINT', 'SIGTERM'];
    for (const signal of signals) process.on(signal, onSignal);
    const finish = () => {
      clearTimeout(timer);
      for (const signal of signals) process.off(signal, onSignal);
    };
    child.stdout.setEncoding('utf8').on('data', (chunk) => (stdout += chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk) => (stderr += chunk));
    child.on('error', (failure) => {
      finish();
      reject(failure);
    });
    child.on('close', (code) => {
      finish();
      resolvePromise({ code, stdout, stderr, timedOut, signalled });
    });
  });
}

export function cliLaunch(args, env) {
  if (!behindProxy(env)) return { nodeArgs: [CLI, ...args], env };
  return {
    nodeArgs: ['--import', CLI_PROXY_PRELOAD, CLI, ...args],
    env: { ...env, OMNI_CONVEX_BACKEND_VERSION: BACKEND.backendVersion },
  };
}

function startCli(args, { cwd, env }) {
  const launch = cliLaunch(args, env);
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, launch.nodeArgs, {
      cwd,
      env: launch.env,
      stdio: ['ignore', 'inherit', 'inherit'],
    });
    let received = null;
    for (const signal of ['SIGINT', 'SIGTERM']) {
      process.on(signal, () => {
        received ??= signal;
        child.kill(signal);
      });
    }
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      const terminatedBy = received ?? signal;
      resolvePromise(terminatedBy ? 128 + constants.signals[terminatedBy] : (code ?? 0));
    });
  });
}

export async function runConvex(
  args,
  {
    projectDir = PROJECT_DIR,
    expectedProjectDir = PROJECT_DIR,
    instanceName = fetchInstanceName,
    spawnCli = captureCli,
    env = process.env,
    timeoutMs = TIMEOUTS.testCallTimeoutMs,
  } = {},
) {
  if (!((args[0] === 'env' && args[1] === 'set') || args[0] === 'run')) {
    throw permanent('e2e-convex: only `env set` and `run` go through runConvex');
  }
  const target = await resolveTarget({ projectDir, expectedProjectDir, instanceName });
  const targetFile = `target-${randomUUID()}.env`;
  writeFileSync(
    join(projectDir, targetFile),
    `CONVEX_SELF_HOSTED_URL=${target.url}\nCONVEX_SELF_HOSTED_ADMIN_KEY=${target.adminKey}\n`,
    { mode: 0o600, flag: 'wx' },
  );
  let result;
  try {
    result = await spawnCli([...args, '--env-file', targetFile], {
      cwd: projectDir,
      env: convexCliEnv(env),
      timeoutMs,
    });
  } finally {
    rmSync(join(projectDir, targetFile), { force: true });
  }
  const call = args.slice(0, 2).join(' ');
  if (result.timedOut) {
    throw Object.assign(
      new Error(
        `e2e-convex: convex ${call} got no answer within ${Math.round(timeoutMs / 1000)} s: the ` +
          `local backend at ${target.url} (convex-local-backend) may be stalled`,
      ),
      { timedOut: true },
    );
  }
  if (result.signalled) {
    throw Object.assign(permanent(`e2e-convex: convex ${call} stopped by ${result.signalled}`), {
      exitCode: 128 + constants.signals[result.signalled],
    });
  }
  if (result.code !== 0) {
    const detail = result.stderr.split(target.adminKey).join(ADMIN_KEY_PLACEHOLDER).trim();
    throw new Error(`e2e-convex: convex ${call} failed:\n${detail}`);
  }
  return result.stdout;
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export async function runFunction(
  name,
  args,
  {
    projectDir = PROJECT_DIR,
    expectedProjectDir = PROJECT_DIR,
    instanceName = fetchInstanceName,
    fetch: send = globalThis.fetch,
    env = process.env,
    timeoutMs = TIMEOUTS.testCallTimeoutMs,
  } = {},
) {
  if (remoteBaseUrl(env) !== undefined) throw permanent(REMOTE_REFUSAL);
  const target = await resolveTarget({ projectDir, expectedProjectDir, instanceName });
  const hideKey = (text) => text.split(target.adminKey).join(ADMIN_KEY_PLACEHOLDER);
  const fail = (what) => new Error(hideKey(`e2e-convex: run ${name} ${what}`));
  const signal = AbortSignal.timeout(timeoutMs);
  const noAnswer = (failure) => {
    if (failure?.name === 'TimeoutError') {
      return fail(
        `got no answer within ${Math.round(timeoutMs / 1000)} s: the local backend at ` +
          `${target.url} (convex-local-backend) may be stalled`,
      );
    }
    const reason = failure?.cause?.code ?? (failure instanceof Error ? failure.message : failure);
    return fail(`got no answer from ${target.url}/api/function: ${reason}`);
  };
  let response;
  let text;
  try {
    response = await send(`${target.url}/api/function`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Convex ${target.adminKey}` },
      body: JSON.stringify({ path: name, args, format: 'convex_encoded_json' }),
      signal,
    });
    text = await response.text();
  } catch (failure) {
    throw noAnswer(failure);
  }
  const body = parseJson(text);
  if (body?.status === 'error') throw fail(`failed: ${body.errorMessage}`);
  if (!response.ok) throw fail(`failed with HTTP ${response.status}: ${text}`);
  if (body?.status !== 'success') throw fail(`got an answer that is not a result: ${text}`);
  return body.value;
}

export function isListening(port) {
  return new Promise((resolvePromise) => {
    const socket = connect({ port, host: '127.0.0.1' });
    const done = (listening) => {
      socket.destroy();
      resolvePromise(listening);
    };
    socket.setTimeout(2_000, () => done(true));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

export async function assertPortsFree(ports) {
  const busy = [];
  for (const port of ports) if (await isListening(port)) busy.push(port);
  if (busy.length > 0) {
    throw new Error(
      busy
        .map(
          (port) =>
            `e2e-convex: port ${port} is in use by another process (lsof -nP -iTCP:${port} -sTCP:LISTEN). ` +
            'The e2e run starts its own backend and never pushes to or resets one it did not start.',
        )
        .join('\n'),
    );
  }
}

export async function main(
  argv,
  {
    env = process.env,
    spawnCli = captureCli,
    startCli: start = startCli,
    log = (line) => console.log(line),
    error = (line) => console.error(line),
    homeDir = homedir(),
    projectDir = PROJECT_DIR,
    instanceName,
    portsFree = assertPortsFree,
    wait = {},
    hostClocks = {},
    randomBytes: random = randomBytes,
    fetch: send = globalThis.fetch,
  } = {},
) {
  const target = { env, spawnCli, projectDir, expectedProjectDir: projectDir, instanceName };
  const outsideTest = { ...target, timeoutMs: TIMEOUTS.setupCallTimeoutMs };
  const [command, ...rest] = argv;
  if (remoteBaseUrl(env) !== undefined) {
    error(REMOTE_REFUSAL);
    return 1;
  }
  try {
    switch (command) {
      case 'push':
      case 'serve': {
        prepareProjectDir(projectDir);
        assertNoSharedState({ homeDir, projectDir });
        await portsFree([BACKEND.cloudPort, BACKEND.sitePort]);
        if (command === 'push') deleteBackendData(projectDir);
        log(
          `e2e-convex: convex dev${command === 'push' ? ' --once' : ''} on the anonymous local ` +
            `backend ${BACKEND.backendVersion} at ${LOCAL_CONVEX_URL}`,
        );
        return await start(devArgs({ once: command === 'push' }), {
          cwd: projectDir,
          env: convexCliEnv(env),
        });
      }
      case 'setup': {
        const stripeSecrets = stripeWebhookSecrets(env, random);
        const watch = watchSuspension(hostClocks);
        watch.start();
        try {
          const retry = (attempt, options) =>
            retryUntilReady(attempt, {
              now: watch.awakeNow,
              suspendedMs: watch.suspendedMs,
              ...wait,
              ...options,
            });
          const setEnv = (name, value, { redact = '' } = {}) =>
            retry(() => runConvex(['env', 'set', name, value], outsideTest), {
              label: `convex env set ${name}`,
              redact,
            });
          await setEnv('IS_TEST', 'true');
          await setEnv('SITE_URL', E2E_SITE_URL);
          const sendingOff = env['E2E_AUTH_EMAIL_DISABLED'] === 'true';
          if (sendingOff) await setEnv('AUTH_EMAIL_DISABLED', 'true');
          const secret = random(32).toString('hex');
          await setEnv('BETTER_AUTH_SECRET', secret, { redact: secret });
          for (const { name, value } of stripeSecrets) {
            await setEnv(name, value, { redact: value });
          }
          const reset = await retry(() => runConvex(['run', 'testing:reset'], outsideTest), {
            label: 'convex run testing:reset',
            retryTimeouts: false,
          });
          log(
            `e2e-convex: IS_TEST=true, SITE_URL=${E2E_SITE_URL}, ` +
              `${sendingOff ? 'AUTH_EMAIL_DISABLED=true, ' : ''}a new BETTER_AUTH_SECRET, and ` +
              `the two Stripe webhook secrets on ${LOCAL_CONVEX_URL}; testing:reset deleted ${JSON.stringify(JSON.parse(reset))}`,
          );
          return 0;
        } finally {
          watch.stop();
        }
      }
      case 'seed-demo': {
        let inserted = '';
        const password = env['DEMO_ACCOUNT_PASSWORD'] ?? '';
        try {
          for (const args of seedDemoCalls(await previewOriginPattern(), password)) {
            inserted = await runConvex(args, outsideTest);
          }
        } catch (failure) {
          const text = failure instanceof Error ? failure.message : String(failure);
          // eslint-disable-next-line preserve-caught-error
          throw new Error(password === '' ? text : text.split(password).join('<secret>'));
        }
        log(
          `e2e-convex: seed:demo on ${LOCAL_CONVEX_URL} inserted ` +
            JSON.stringify(JSON.parse(inserted)),
        );
        return 0;
      }
      case 'run': {
        const [name, json] = rest;
        if (name === undefined || rest.length > 2) {
          error(USAGE);
          return 2;
        }
        const args = json ? parseJson(json) : {};
        if (args === undefined) {
          error('e2e-convex: the arguments are not JSON');
          return 1;
        }
        log(JSON.stringify(await runFunction(name, args, { ...target, fetch: send })));
        return 0;
      }
      default:
        error(USAGE);
        return 2;
    }
  } catch (failure) {
    error(failure instanceof Error ? failure.message : String(failure));
    return failure?.exitCode ?? 1;
  }
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2));
}
