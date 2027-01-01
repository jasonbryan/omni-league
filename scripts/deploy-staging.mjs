import { spawn } from 'node:child_process';

export const STAGING = 'staging';

const SCHEMA_MISMATCH = 'Schema validation failed';
const RESET = `npx convex run testing:reset --preview-name ${STAGING}`;
const DEPLOY =
  `npx convex deploy --cmd 'npm run build' --cmd-url-env-var-name CONVEX_URL ` +
  `--preview-name ${STAGING}`;
const CHECK = `node scripts/check-deploy-env.mjs preview --preview-name ${STAGING}`;
const SEED = `npx convex run seed:demo --preview-name ${STAGING}`;

export async function deployStaging(run) {
  const step = async (command) => {
    const { code } = await run(command);
    if (code !== 0) throw new Error(`failed: ${command}`);
  };
  const { code, output } = await run(DEPLOY);
  if (code !== 0) {
    if (!output.includes(SCHEMA_MISMATCH)) throw new Error(`failed: ${DEPLOY}`);
    await step(RESET);
    await step(DEPLOY);
  }
  await step(CHECK);
  await step(RESET);
  await step(SEED);
}

function runShell(command) {
  console.log(`$ ${command}`);
  return new Promise((resolve, reject) => {
    const child = spawn(command, { shell: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.setEncoding('utf8').on('data', (text) => {
      output += text;
      process.stdout.write(text);
    });
    child.stderr.setEncoding('utf8').on('data', (text) => {
      output += text;
      process.stderr.write(text);
    });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, output }));
  });
}

if (import.meta.main) {
  try {
    await deployStaging(runShell);
  } catch (error) {
    console.error(`deploy-staging: ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  }
}
