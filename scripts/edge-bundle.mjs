import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

const FS_MODULES = String.raw`(?:node:)?(?:fs|path|module)(?:/[^"']*)?`;

const ALLOWED_BARE_IMPORTS = ['xhr2'];
const BACKTICK = String.raw`\x60`;
const QUOTE = `["'${BACKTICK}]`;
const BARE_SPECIFIER = String.raw`${QUOTE}(?!node:|\.|/|${FS_MODULES}${QUOTE}|(?:${ALLOWED_BARE_IMPORTS.join('|')})${QUOTE})[^"'${BACKTICK}]`;
const BARE_IMPORT = new RegExp(
  String.raw`(?:(?:^|[;}])\s*import\s*(?:[^;"'${BACKTICK}]*?\bfrom\s*)?|\bimport\s*\(\s*)${BARE_SPECIFIER}`,
  'm',
);

const RULES = [
  { name: 'createRequire (Node CommonJS require shim)', pattern: /\bcreateRequire\b/ },
  {
    name: 'process.cwd (filesystem access)',
    pattern: /\bprocess\s*(?:\.\s*cwd\b|\[\s*["'\x60]cwd["'\x60]\s*\])/,
  },
  { name: 'Deno.cwd (filesystem access)', pattern: /\bDeno\s*\.\s*cwd\b/ },
  {
    name: 'import of a Node filesystem module (fs, path, or module)',
    pattern: new RegExp(String.raw`(?:\bfrom|\bimport)\s*\(?\s*${QUOTE}${FS_MODULES}${QUOTE}`),
  },
  { name: 'import of a package outside the allow-list', pattern: BARE_IMPORT },
  {
    name: 'require of a Node filesystem module (fs, path, or module)',
    pattern: new RegExp(String.raw`require\s*\(\s*["']${FS_MODULES}["']`),
  },
];

export function findEdgeUnsafeCode(source) {
  return RULES.filter((rule) => rule.pattern.test(source)).map((rule) => rule.name);
}

export async function checkServerBundle(serverDir) {
  const entries = await readdir(serverDir, { recursive: true, withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.mjs'))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
  if (files.length === 0) throw new Error(`no .mjs files in ${serverDir}`);

  const problems = [];
  for (const file of files) {
    for (const problem of findEdgeUnsafeCode(await readFile(file, 'utf8'))) {
      problems.push({ file: relative(serverDir, file), problem });
    }
  }
  return problems;
}
