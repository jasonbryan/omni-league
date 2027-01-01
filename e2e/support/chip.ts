import type { Locator, Page } from '@playwright/test';
import { expect } from './fixtures';

export function chipLabel(scope: Page | Locator, radioName: string): Locator {
  const page = 'goto' in scope ? scope : scope.page();
  return scope
    .locator('label')
    .filter({ has: page.getByRole('radio', { name: radioName, exact: true }) });
}

export async function chooseChip(label: Locator): Promise<void> {
  await label.click();
  await expect(label.getByRole('radio')).toBeChecked();
}
