export interface VerificationClaims {
  email: string;
  /** Seconds since the epoch, as the JWT's `exp`. */
  exp: number;
}

function decodeBase64Url(part: string): string | null {
  try {
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')), (c) =>
      c.charCodeAt(0),
    );
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

/** Read for display only: the signature is not checked here, and the server decides whether the token is valid. */
export function readVerificationClaims(token: string): VerificationClaims | null {
  const payload = token.split('.')[1];
  if (payload === undefined) return null;
  const text = decodeBase64Url(payload);
  if (text === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const { email, exp } = parsed as { email?: unknown; exp?: unknown };
  if (typeof email !== 'string' || email === '' || typeof exp !== 'number') return null;
  return { email, exp };
}

export function isPastExpiry(claims: VerificationClaims, now: number): boolean {
  return now >= claims.exp * 1000;
}
