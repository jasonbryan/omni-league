import { vi } from 'vitest';
import type { openAdmin } from './admin-harness';

export async function errorsAfterLeaving(o: Awaited<ReturnType<typeof openAdmin>>) {
  const unhandled = vi.fn();
  process.on('unhandledRejection', unhandled);
  o.harness.fixture.destroy();
  o.convex.calls[0].reject(new Error('Connection lost'));
  await new Promise((resolve) => setTimeout(resolve));
  process.off('unhandledRejection', unhandled);
  return unhandled.mock.calls;
}
