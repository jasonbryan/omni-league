import type { Page } from '@playwright/test';
import { expect } from './fixtures';

export async function closeNavigationSheet(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Navigation' })).toHaveCount(0);
  await expect(page.locator('html')).not.toHaveClass(/cdk-global-scrollblock/);
  await expect(page.getByRole('button', { name: 'Open navigation' })).toBeFocused();
}
