import type { BrowserContext } from '@playwright/test';

export async function holdServiceWorkerRegistration(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const container = navigator.serviceWorker as ServiceWorkerContainer | undefined;
    if (!container) return;
    Object.defineProperty(container, 'register', {
      configurable: true,
      value: () => new Promise<ServiceWorkerRegistration>(() => undefined),
    });
  });
}
