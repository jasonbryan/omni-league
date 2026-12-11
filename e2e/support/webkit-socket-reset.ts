export interface SocketResetCase {
  failure: string;
  browserName: string;
  type: string;
  text: string;
}

// WebKit (GLib) logs a backend TCP reset of the Convex socket as a console error.
const SOCKET_RESET =
  /^WebSocket connection to 'wss?:\/\/[^/'\s]+\/api\/[^/'\s]+\/sync' failed: Error receiving data: Connection reset by peer$/;

export function isWebKitSocketReset(text: string): boolean {
  return SOCKET_RESET.test(text);
}

export function allowsSocketReset({ failure, browserName, type, text }: SocketResetCase): boolean {
  return (
    failure === 'forged-token' &&
    browserName === 'webkit' &&
    type === 'error' &&
    isWebKitSocketReset(text)
  );
}
