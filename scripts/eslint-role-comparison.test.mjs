// What a role may do is decided in convex/lib/permissions.ts only, so no other file compares a role
// with a literal.

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { ESLint } from 'eslint';

const ROOT = join(import.meta.dirname, '..');
const eslint = new ESLint({ cwd: ROOT });

const RULE = 'no-restricted-syntax';

const COMPARED = `export const f = (m: { role: string }) => m.role === 'admin';\n`;
const NOT_EQUAL = `export const f = (role: string) => 'assigned' !== role;\n`;
const SWITCHED = `export function f(role: string) {
  switch (role) {
    case 'owner':
      return 1;
    default:
      return 0;
  }
}
`;
const OTHER_ROLE = `export const f = (team: { role: string }) => team.role === 'captain';\n`;

const component = (template) => `import { ChangeDetectionStrategy, Component } from '@angular/core';
@Component({
  selector: 'app-x',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: \`${template}\`,
})
export class X {
  protected readonly role: string = 'admin';
}
`;
const TEMPLATE_IF = component(`@if (role === 'admin') {<p>Yes</p>}`);
const TEMPLATE_BINDING = component(`<p [hidden]="role !== 'assigned'">Yes</p>`);
const TEMPLATE_SWITCH = component(`@switch (role) { @case ('admin') {<p>Yes</p>} }`);

async function refusals(file, text) {
  const [result] = await eslint.lintText(text, { filePath: join(ROOT, file) });
  assert.deepEqual(
    result.messages.filter(({ fatal }) => fatal),
    [],
  );
  return result.messages.filter(
    ({ ruleId, message }) => ruleId === RULE && message.includes('permissions.ts'),
  ).length;
}

describe('the lint rule on comparing a role with a literal', () => {
  for (const file of [
    'convex/invites.ts',
    'convex/lib/access.ts',
    'src/app/shell/home-sidebar.ts',
    'src/app/core/url-serializer.ts',
  ]) {
    it(`refuses it in ${file}`, async () => {
      assert.equal(await refusals(file, COMPARED), 1);
      assert.equal(await refusals(file, NOT_EQUAL), 1);
      assert.equal(await refusals(file, SWITCHED), 1);
    });
  }

  it('refuses it in an inline template', async () => {
    const file = 'src/app/organizations/admin/camp-page.ts';
    assert.equal(await refusals(file, TEMPLATE_IF), 1);
    assert.equal(await refusals(file, TEMPLATE_BINDING), 1);
    assert.equal(await refusals(file, TEMPLATE_SWITCH), 1);
  });

  for (const file of ['convex/lib/permissions.ts', 'convex/lib/memberships.ts']) {
    it(`allows it in ${file}`, async () => {
      assert.equal(await refusals(file, COMPARED), 0);
    });
  }

  for (const file of [
    'src/app/invites/accept-invite-page.ts',
    'src/app/organizations/admin/invite-form.ts',
    'src/app/organizations/admin/staff-invite-panel.ts',
    'src/app/organizations/admin/staff-members.ts',
    'src/app/organizations/admin/staff-organizer-form.ts',
  ]) {
    it(`allows it in ${file} and its template`, async () => {
      assert.equal(await refusals(file, COMPARED), 0);
      assert.equal(await refusals(file, TEMPLATE_IF), 0);
    });
  }

  it("leaves a player's role on a team alone", async () => {
    assert.equal(await refusals('src/app/account/next-step.ts', OTHER_ROLE), 0);
  });

  it('keeps the server-entry restrictions of src/app/core/url-serializer.ts', async () => {
    const [result] = await eslint.lintText("export const x = import('node:fs');\n", {
      filePath: join(ROOT, 'src/app/core/url-serializer.ts'),
    });
    assert.ok(
      result.messages.some(
        ({ ruleId, message }) => ruleId === RULE && message.includes('Web-API-only'),
      ),
    );
  });
});
