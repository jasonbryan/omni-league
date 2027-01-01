import type { api as generatedApi } from '../../../../../convex/_generated/api';
import { FUNCTION_NAME } from './function-name';

export { getFunctionName } from './function-name';

function functionName(path: readonly string[]): string {
  if (path.length < 2) {
    throw new Error(`Expected a reference like api.module.function, got api.${path.join('.')}`);
  }
  const modulePath = path.slice(0, -1).join('/');
  const exportName = path[path.length - 1];
  return exportName === 'default' ? modulePath : `${modulePath}:${exportName}`;
}

function referenceAt(path: readonly string[]): object {
  return new Proxy(
    {},
    {
      get(_target, property) {
        if (typeof property === 'string') return referenceAt([...path, property]);
        if (property === FUNCTION_NAME) return functionName(path);
        if (property === Symbol.toStringTag) return 'FunctionReference';
        return undefined;
      },
    },
  );
}

export const api = referenceAt([]) as typeof generatedApi;
