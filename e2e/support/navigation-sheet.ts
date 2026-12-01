import type { Page } from '@playwright/test';
import { expect } from './fixtures';

/**
 * Chromium's full-page capture can leave an emulated phone page zoomed when it overlaps the sheet's
 * close, so a screenshot or a press after this waits for the sheet to be gone.
 */
export async function closeNavigationSheet(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Navigation' })).toHaveCount(0);
  await expect(page.locator('html')).not.toHaveClass(/cdk-global-scrollblock/);
  await expect(page.getByRole('button', { name: 'Open navigation' })).toBeFocused();
}
