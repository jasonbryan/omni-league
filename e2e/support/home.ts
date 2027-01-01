import type { Page } from '@playwright/test';

const HOME_HEADING = /^Hi\b/;

export const homeHeading = (page: Page) =>
  page.getByRole('heading', { level: 1, name: HOME_HEADING });
