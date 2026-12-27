import type { Page } from '@playwright/test';
import { expectAccessible } from './support/a11y';
import { seedCamp } from './support/camp';
import { convexRun } from './support/convex';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { screenshot } from './support/screenshot';
import { signUp } from './support/session';
import { seedTenant } from './support/tenant';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const CONVEX_SOCKET = /\/api\/[^/]+\/sync$/;
const PELICAN = 'Pelican Shoals Sand Courts';

interface Modification {
  type: string;
  queryId: number;
  udfPath?: string;
  value?: unknown;
}

// Local e2e runs under IS_TEST, which opens every type, so the socket gets production's answer instead.
async function answerAsProduction(page: Page): Promise<void> {
  await page.routeWebSocket(CONVEX_SOCKET, (ws) => {
    const server = ws.connectToServer();
    const publishableQueries = new Set<number>();
    ws.onMessage((message) => {
      const sent = JSON.parse(String(message)) as { modifications?: Modification[] };
      for (const change of sent.modifications ?? []) {
        if (change.type === 'Add' && change.udfPath === 'programs:publishableTypes') {
          publishableQueries.add(change.queryId);
        }
      }
      server.send(message);
    });
    server.onMessage((message) => {
      const received = JSON.parse(String(message)) as { modifications?: Modification[] };
      if (!received.modifications) {
        ws.send(message);
        return;
      }
      received.modifications = received.modifications.map((change) =>
        change.type === 'QueryUpdated' && publishableQueries.has(change.queryId)
          ? { ...change, value: ['league'] }
          : change,
      );
      ws.send(JSON.stringify(received));
    });
  });
}

async function orgAdmin(page: Page) {
  const user = newUser('Admin');
  await signUp(page, user);
  const tenant = await seedTenant({
    name: 'E2E Closed Types',
    locations: [{ name: PELICAN, address: '2150 Pelican Shoals Dr, Corpus Christi, TX 78418' }],
  });
  await convexRun('testing:addMembership', {
    organizationSlug: tenant.slug,
    email: user.email,
    role: 'orgAdmin',
  });
  await answerAsProduction(page);
  return { tenant, base: `/app/organizations/${tenant.slug}` };
}

test.describe('production keeps tournaments, camps, and training programs closed', () => {
  test('the Tournaments page says tournaments cannot be published yet, above the empty list', async ({
    page,
  }, testInfo) => {
    const { base } = await orgAdmin(page);
    await page.goto(`${base}/tournaments`);
    const list = page.getByRole('region', { name: 'Tournaments', exact: true });
    const note = list.locator('[data-slot="alert"]');
    await expect(note).toContainText("Tournaments can't be published yet.");
    await expect(note).toContainText(
      'Registration for tournaments opens once online payments for them are ready. You can create and edit drafts now.',
    );
    await expect(list.getByText('No tournaments yet')).toBeVisible();
    await screenshot(page, testInfo, 'program-types-closed-tournaments');
    await expectAccessible(page);
  });

  test('a draft camp’s page shows the note in its draft alert and offers no Publish', async ({
    page,
  }, testInfo) => {
    const { tenant, base } = await orgAdmin(page);
    const slug = await seedCamp(tenant, {
      name: 'Junior Beach Volleyball Camp',
      slug: 'junior-beach-volleyball-camp',
      locations: [PELICAN],
      minimumAge: 9,
      maximumAge: 14,
    });
    await page.goto(`${base}/camps/${slug}`);
    const main = page.getByRole('main');
    const draft = main.locator('[data-slot="alert"]').filter({ hasText: 'This camp is a draft' });
    await expect(draft).toContainText(
      "Camps can't be published yet. Registration for camps opens once online payments for them are ready. You can create and edit drafts now.",
    );
    await expect(main.getByRole('button', { name: 'Publish' })).toHaveCount(0);
    await expect(main.getByText('Add a session first.')).toHaveCount(0);
    await screenshot(page, testInfo, 'program-types-closed-camp');
    await expectAccessible(page);
  });
});
