import type { Page } from '@playwright/test';
import { expect } from './fixtures';

/** Chromium's full-page capture can zoom a phone page when it overlaps the sheet's close. */
export async function closeNavigationSheet(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Navigation' })).toHaveCount(0);
  await expect(page.locator('html')).not.toHaveClass(/cdk-global-scrollblock/);
  await expect(page.getByRole('button', { name: 'Open navigation' })).toBeFocused();
}
