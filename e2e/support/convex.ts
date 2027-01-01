import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from '@playwright/test';

export const E2E_CONVEX_SCRIPT = join(process.cwd(), 'scripts', 'e2e-convex.mjs');

type RunFunction = (name: string, args: Record<string, unknown>) => Promise<unknown>;

let runFunction: Promise<RunFunction> | undefined;

function loadRunFunction(): Promise<RunFunction> {
  runFunction ??= import(pathToFileURL(E2E_CONVEX_SCRIPT).href).then(
    (script: { runFunction: RunFunction }) => script.runFunction,
  );
  return runFunction;
}

export async function convexRun(
  name: string,
  args: Record<string, unknown> = {},
): Promise<unknown> {
  return inATest()
    ? test.step(`convexRun ${name}`, () => runOnce(name, args))
    : runOnce(name, args);
}

function inATest(): boolean {
  try {
    test.info();
    return true;
  } catch {
    return false;
  }
}

async function runOnce(name: string, args: Record<string, unknown>): Promise<unknown> {
  return (await loadRunFunction())(name, args);
}
