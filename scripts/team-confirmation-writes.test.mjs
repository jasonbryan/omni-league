// A team's confirmation is only as good as its writers: each table and field has one file that writes
// it, so no other write can leave a team confirmed, or paid, by mistake.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, it } from 'node:test';
import ts from 'typescript';

const ROOT = join(import.meta.dirname, '..');
const CONVEX = join(ROOT, 'convex');
const ASSESSMENTS = 'convex/lib/feeAssessmentWrites.ts';
const CONFIRMATION = 'convex/lib/teamConfirmation.ts';
const SCHEMA = 'convex/schema.ts';

const FEE_TABLES = new Set(['feeAssessments', 'billedFees', 'billedFeeGroups']);
const WRITES = new Set(['insert', 'patch', 'replace', 'delete']);
const CONFIRMATION_FIELDS = new Set(['confirmedAt', 'unpaidEntryCount']);

function sourceFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '_generated' ? [] : sourceFiles(path);
    return entry.name.endsWith('.ts') && !/\.(test|setup)\.ts$/.test(entry.name) ? [path] : [];
  });
}

const isFeeWrite = (node) =>
  ts.isCallExpression(node) &&
  ts.isPropertyAccessExpression(node.expression) &&
  WRITES.has(node.expression.name.text) &&
  node.arguments[0] !== undefined &&
  ts.isStringLiteralLike(node.arguments[0]) &&
  FEE_TABLES.has(node.arguments[0].text);

/** An object that carries the field, whether it is written here or passed to something that writes it. */
const setsConfirmationField = (node) => {
  if (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) {
    return (
      (ts.isIdentifier(node.name) || ts.isStringLiteralLike(node.name)) &&
      CONFIRMATION_FIELDS.has(node.name.text)
    );
  }
  return (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    ts.isPropertyAccessExpression(node.left) &&
    CONFIRMATION_FIELDS.has(node.left.name.text)
  );
};

/** What `file` may not write, as `path:line`. */
function strayWrites(file, source) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const found = [];
  const visit = (node) => {
    const stray =
      (file !== ASSESSMENTS && isFeeWrite(node)) ||
      (file !== CONFIRMATION && file !== SCHEMA && setsConfirmationField(node));
    if (stray) {
      found.push(`${file}:${tree.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

describe('team confirmation writes', () => {
  it('come from one file for the assessments and billed fees, and one for the two team fields', () => {
    const files = sourceFiles(CONVEX).map((path) => [
      relative(ROOT, path),
      readFileSync(path, 'utf8'),
    ]);
    for (const writer of [ASSESSMENTS, CONFIRMATION]) {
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

  it('are found in the two writers themselves, so the check sees the calls it looks for', () => {
    const elsewhere = (path) =>
      strayWrites('convex/seed.ts', readFileSync(join(ROOT, path), 'utf8')).length;
    assert.ok(elsewhere(ASSESSMENTS) > 0);
    assert.ok(elsewhere(CONFIRMATION) > 0);
  });

  it('are refused anywhere else, in each form', () => {
    const stray = [
      `await ctx.db.insert('feeAssessments', row);`,
      `await ctx.db.patch('feeAssessments', row._id, { status: 'carried' });`,
      `await ctx.db.replace('feeAssessments', row._id, row);`,
      `await ctx.db.delete('feeAssessments', row._id);`,
      ...['billedFees', 'billedFeeGroups'].flatMap((table) => [
        `await ctx.db.insert('${table}', row);`,
        `await ctx.db.patch('${table}', row._id, { amountCents: 0 });`,
        `await ctx.db.replace('${table}', row._id, row);`,
        `await ctx.db.delete('${table}', row._id);`,
      ]),
      `await ctx.db.patch('teams', id, { confirmedAt: Date.now() });`,
      `await ctx.db.patch('teams', id, { 'unpaidEntryCount': 0 });`,
      `const fields = { confirmedAt };`,
      `team.unpaidEntryCount = 0;`,
    ];
    for (const line of stray) {
      assert.deepEqual(strayWrites('convex/teams.ts', line), ['convex/teams.ts:1'], line);
    }
  });

  it('leave reads, other tables, and the table reset alone', () => {
    const allowed = [
      `ctx.db.query('feeAssessments').collect();`,
      `ctx.db.query('billedFeeGroups').collect();`,
      `const { confirmedAt } = team;`,
      `if (team.confirmedAt === undefined) return;`,
      `await db.delete(table, row._id);`,
      `await ctx.db.insert('campRegistrations', { ageConfirmedAt: now });`,
    ];
    for (const line of allowed) assert.deepEqual(strayWrites('convex/teams.ts', line), [], line);
  });
});
