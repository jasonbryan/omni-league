import { spawn } from 'node:child_process';

export const STAGING = 'staging';

const SCHEMA_MISMATCH = 'Schema validation failed';
const RESET = `npx convex run testing:reset --preview-name ${STAGING}`;
const DEPLOY =
  `npx convex deploy --cmd 'npm run build' --cmd-url-env-var-name CONVEX_URL ` +
  `--preview-name ${STAGING}`;
const CHECK = `node scripts/check-deploy-env.mjs preview --preview-name ${STAGING}`;
const SEED = `npx convex run seed:demo --preview-name ${STAGING}`;

/**
 * @param {(command: string) => Promise<{ code: number | null, output: string }>} run
 * @returns {Promise<void>}
 */
export async function deployStaging(run) {
  /** @param {string} command */
  const step = async (command) => {
    const { code } = await run(command);
    if (code !== 0) throw new Error(`failed: ${command}`);
  };
  const { code, output } = await run(DEPLOY);
  if (code !== 0) {
    // Staging holds demo data only, so rows the new schema refuses are deleted, not migrated.
    if (!output.includes(SCHEMA_MISMATCH)) throw new Error(`failed: ${DEPLOY}`);
    await step(RESET);
    await step(DEPLOY);
  }
  await step(CHECK);
  await step(RESET);
  await step(SEED);
}

/** @param {string} command @returns {Promise<{ code: number | null, output: string }>} */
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
