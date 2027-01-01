const TEXT_PLAIN = { 'Content-Type': 'text/plain; charset=utf-8' };

function textResponse(status: number, body: string): Response {
  return new Response(body, { status, headers: TEXT_PLAIN });
}

export function badRequestResponse(): Response {
  return textResponse(400, 'Bad Request');
}

export function notFoundResponse(): Response {
  return textResponse(404, 'Not found');
}

export function internalServerErrorResponse(): Response {
  return textResponse(500, 'Internal Server Error');
}

export function isMalformedPath(pathname: string): boolean {
  try {
    decodeURIComponent(pathname);
    return false;
  } catch {
    return true;
  }
}

const UNPRINTABLE = '<unprintable thrown value>';

const MAX_CAUSES = 5;

function describeThrown(value: unknown): string {
  if (value instanceof Error) {
    const stack: unknown = value.stack;
    return typeof stack === 'string' ? stack : `${value.name}: ${value.message}`;
  }
  if (typeof value === 'object' && value !== null) {
    return JSON.stringify(value) ?? Object.prototype.toString.call(value);
  }
  return String(value);
}

function describeOrFallback(value: unknown): string {
  try {
    return describeThrown(value);
  } catch {
    return UNPRINTABLE;
  }
}

export function redactedErrorText(error: unknown): string {
  let text = describeOrFallback(error);
  try {
    let current = error;
    for (let depth = 0; depth < MAX_CAUSES && current instanceof Error; depth++) {
      const cause: unknown = current.cause;
      if (cause === undefined) break;
      text += `\nCaused by: ${describeOrFallback(cause)}`;
      current = cause;
    }
  } catch {}
  return text.replace(/\?\S+/g, '?<redacted>');
}
