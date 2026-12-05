import type { BrowserContext, WebSocketRoute } from '@playwright/test';

const CONVEX_SOCKET = /\/api\/[^/]+\/sync$/;

/**
 * WebKit's offline emulation leaves an open WebSocket delivering the server's messages, so the tab's
 * queries would still be answered. The route closes the open Convex sockets and refuses new ones, as
 * a lost connection does. Set it before the page opens, because a route sees only later sockets.
 */
export async function routeConvexConnection(
  context: BrowserContext,
): Promise<(connected: boolean) => Promise<void>> {
  const open = new Set<WebSocketRoute>();
  let lost = false;
  await context.routeWebSocket(CONVEX_SOCKET, (ws) => {
    if (lost) {
      void ws.close();
      return;
    }
    open.add(ws);
    const server = ws.connectToServer();
    ws.onClose(() => {
      open.delete(ws);
      void server.close();
    });
  });
  return async (connected) => {
    lost = !connected;
    if (lost) await Promise.all([...open].map((ws) => ws.close()));
    await context.setOffline(lost);
  };
}
