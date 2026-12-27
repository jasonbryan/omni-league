function base64Url(text: string): string {
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** A token shaped like Better Auth's verification JWT. Its signature is not real: only the server checks it. */
export function verificationToken(email: string, exp: number): string {
  const header = base64Url(JSON.stringify({ alg: 'HS256' }));
  const payload = base64Url(JSON.stringify({ email, exp, userId: 'u1' }));
  return `${header}.${payload}.c2lnbmF0dXJl`;
}
