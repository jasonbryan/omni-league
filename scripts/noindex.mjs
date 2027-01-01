import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export function noindexForContext(context) {
  return typeof context === 'string' && context !== '' && context !== 'production';
}

export const NOINDEX_HEADERS_FILE =
  '# Written by scripts/ng-convex.mjs for non-production Netlify builds only.\n' +
  '/*\n' +
  '  X-Robots-Tag: noindex\n';

export async function writeNoindexHeaders(publishDir) {
  await writeFile(join(publishDir, '_headers'), NOINDEX_HEADERS_FILE);
}
