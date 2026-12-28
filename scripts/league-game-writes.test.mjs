// The date that ends place reuse is only as good as its writer: `convex/lib/leagueGameWrites.ts` alone
// writes a season's games, their score reports, and the season's earliest published game date. The rule
// that only active players have stat lines is only as good as theirs: `convex/lib/statLineWrites.ts`.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, it } from 'node:test';
import ts from 'typescript';

const ROOT = join(import.meta.dirname, '..');
const CONVEX = join(ROOT, 'convex');
const WRITER = 'convex/lib/leagueGameWrites.ts';

const STAT_LINE_WRITER = 'convex/lib/statLineWrites.ts';

/** The one file that writes each table. */
const WRITER_OF = new Map([
  ['leagueGames', WRITER],
  ['leagueScoreReports', WRITER],
  ['statLines', STAT_LINE_WRITER],
]);
const WRITES = new Set(['insert', 'patch', 'replace', 'delete']);
const FIELD = 'earliestPublishedGameDate';

function sourceFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '_generated' ? [] : sourceFiles(path);
    return entry.name.endsWith('.ts') && !/\.(test|setup)\.ts$/.test(entry.name) ? [path] : [];
  });
}

/** `db.patch('table', …)`, as `ctx.db` or a `db` of its own, and nothing else that has a method of that name. */
const isDatabaseWrite = (node) => {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return false;
  const { name, expression: target } = node.expression;
  const database = ts.isPropertyAccessExpression(target) ? target.name : target;
  return WRITES.has(name.text) && ts.isIdentifier(database) && database.text === 'db';
};

const namesField = (node) =>
  (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) &&
  (ts.isIdentifier(node.name) || ts.isStringLiteralLike(node.name)) &&
  node.name.text === FIELD;

const contains = (node, test) =>
  test(node) || ts.forEachChild(node, (child) => contains(child, test)) === true;

/** The names of the file's variables that hold an object with the field. */
function carriersIn(tree) {
  const names = new Set();
  const visit = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      contains(node.initializer, namesField)
    ) {
      names.add(node.name.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return names;
}

/** A write to a table of another file's, or one that carries the field to any table outside its writer. A query that returns the field writes nothing. */
const isStray = (file, node, carriers) =>
  isDatabaseWrite(node) &&
  node.arguments.some(
    (argument, index) =>
      (index === 0 &&
        ts.isStringLiteralLike(argument) &&
        (WRITER_OF.get(argument.text) ?? file) !== file) ||
      (file !== WRITER &&
        contains(
          argument,
          (part) => namesField(part) || (ts.isIdentifier(part) && carriers.has(part.text)),
        )),
  );

/** What only another file may write, as `path:line`. */
function strayWrites(file, source) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const carriers = carriersIn(tree);
  const found = [];
  const visit = (node) => {
    if (isStray(file, node, carriers)) {
      found.push(`${file}:${tree.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

describe('league game writes', () => {
  it('come from one file for each table', () => {
    const files = sourceFiles(CONVEX).map((path) => [
      relative(ROOT, path),
      readFileSync(path, 'utf8'),
    ]);
    for (const writer of WRITER_OF.values()) {
      assert.ok(
        files.some(([file]) => file === writer),
        writer,
      );
    }
    assert.deepEqual(
      files.flatMap(([file, source]) => strayWrites(file, source)),
      [],
    );
  });

  it('are found in each writer itself, so the check sees the calls it looks for', () => {
    for (const writer of WRITER_OF.values()) {
      const source = readFileSync(join(ROOT, writer), 'utf8');
      assert.ok(strayWrites('convex/seed.ts', source).length > 1, writer);
    }
  });

  it('are refused anywhere else, in each form', () => {
    for (const [table, writer] of WRITER_OF) {
      const others = [...WRITER_OF.values(), 'convex/seasons.ts'].filter((file) => file !== writer);
      for (const line of [
        `await ctx.db.insert('${table}', row);`,
        `await ctx.db.patch('${table}', row._id, { status: 'published' });`,
        `await ctx.db.replace('${table}', row._id, row);`,
        `await ctx.db.delete('${table}', row._id);`,
        `await db.patch("${table}", row._id, fields);`,
      ]) {
        for (const file of others) assert.deepEqual(strayWrites(file, line), [`${file}:1`], line);
        assert.deepEqual(strayWrites(writer, line), [], line);
      }
    }
    const stray = [
      `await ctx.db.patch('seasons', id, { earliestPublishedGameDate: '2027-02-20' });`,
      `await ctx.db.patch('seasons', id, { 'earliestPublishedGameDate': undefined });`,
      `await ctx.db.insert('seasons', { ...season, earliestPublishedGameDate });`,
      `await ctx.db.patch('seasons', id, { ...(date && { earliestPublishedGameDate: date }) });`,
      `const fields = { earliestPublishedGameDate: date }; await ctx.db.patch('seasons', id, fields);`,
      `const fields = { earliestPublishedGameDate: date }; await ctx.db.patch('seasons', id, { ...fields });`,
    ];
    for (const line of stray) {
      for (const file of ['convex/seasons.ts', STAT_LINE_WRITER]) {
        assert.deepEqual(strayWrites(file, line), [`${file}:1`], line);
      }
      assert.deepEqual(strayWrites(WRITER, line), [], line);
    }
  });

  it('leave reads, other tables, and the table reset alone', () => {
    const allowed = [
      `ctx.db.query('leagueGames').collect();`,
      `ctx.db.query('statLines').collect();`,
      `const { earliestPublishedGameDate } = season;`,
      `return { season: { earliestPublishedGameDate: season.earliestPublishedGameDate } };`,
      `const found = { earliestPublishedGameDate };`,
      `await db.delete(table, row._id);`,
      `await ctx.db.patch('tournamentGames', game._id, { score });`,
      `names.delete('leagueGames');`,
    ];
    for (const line of allowed) assert.deepEqual(strayWrites('convex/teams.ts', line), [], line);
  });
});
