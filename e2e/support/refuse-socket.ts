import type { Page } from '@playwright/test';

const CONVEX_SOCKET = /\/api\/[^/]+\/sync$/;

export interface RefusedSocket {
  refuse: boolean;
}

/** Playwright has no unroute for WebSocket routes, so the handler switches to passing sockets through. */
export async function refuseSocket(page: Page): Promise<RefusedSocket> {
  const socket: RefusedSocket = { refuse: true };
  await page.routeWebSocket(CONVEX_SOCKET, (ws) => {
    if (socket.refuse) void ws.close();
    else ws.connectToServer();
  });
  await page.clock.install();
  return socket;
}
