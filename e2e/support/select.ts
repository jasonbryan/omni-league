import { expect, type Locator, type Page } from '@playwright/test';

export const selectTrigger = (scope: Page | Locator, name: string): Locator =>
  scope.getByRole('combobox', { name, exact: true });

/** The list sits in the overlay container, outside the form, so its options are found on the page. */
export const selectOption = (page: Page, name: string): Locator =>
  page.getByRole('option', { name, exact: true });

export async function chooseSelectOption(
  page: Page,
  trigger: Locator,
  option: string,
): Promise<void> {
  await trigger.click();
  await selectOption(page, option).click();
  await expect(trigger).toHaveText(option);
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
}

/** The label of the option the trigger names as active, which the list highlights while focus stays on the trigger. */
export function activeOptionLabel(trigger: Locator): Promise<string | null> {
  return trigger.evaluate((element) => {
    const id = element.getAttribute('aria-activedescendant');
    return id ? (document.getElementById(id)?.textContent?.trim() ?? null) : null;
  });
}

export async function expectActiveOption(trigger: Locator, label: string): Promise<void> {
  await expect.poll(() => activeOptionLabel(trigger)).toBe(label);
}
