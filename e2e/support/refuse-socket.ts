import type { Page } from '@playwright/test';

const CONVEX_SOCKET = /\/api\/[^/]+\/sync$/;

interface RefusedSocket {
  refuse: boolean;
}

export async function refuseSocket(page: Page): Promise<RefusedSocket> {
  const socket: RefusedSocket = { refuse: true };
  await page.routeWebSocket(CONVEX_SOCKET, (ws) => {
    if (socket.refuse) void ws.close();
    else ws.connectToServer();
  });
  await page.clock.install();
  return socket;
}
