import type { Locator } from '@playwright/test';

// A date field takes one Tab per part.

export async function footerHeight(form: Locator): Promise<number> {
  return (await form.locator('[data-slot="form-footer"]').boundingBox())!.height;
}
