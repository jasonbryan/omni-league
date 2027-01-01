import { AngularAppEngine, createRequestHandler } from '@angular/ssr';
import {
  getAllowedHosts,
  getContext,
  getTrustProxyHeaders,
} from '@netlify/angular-runtime/app-engine.js';
import {
  badRequestResponse,
  internalServerErrorResponse,
  isMalformedPath,
  notFoundResponse,
  redactedErrorText,
} from './server-error-response';
import { withQueryCacheKey } from './server-cache';
import { leadingSlashesRedirect, withSafeRedirect } from './server-redirect';
import { NOINDEX_BUILD, withNoindex } from './server-robots';
import { withSecurityHeaders } from './server-security-headers';
import { isUnroutablePath } from './server-unroutable';
import { hasUndecodableQuery } from './app/core/url-serializer';

type AppEngine = Pick<AngularAppEngine, 'handle'>;

let appEngine: AppEngine | undefined;
let noindex = NOINDEX_BUILD;

export function setAppEngineForTesting(engine: AppEngine | undefined): void {
  appEngine = engine;
}

export function setNoindexForTesting(value: boolean | undefined): void {
  noindex = value ?? NOINDEX_BUILD;
}

function getAppEngine(): AppEngine {
  appEngine ??= new AngularAppEngine({
    allowedHosts: getAllowedHosts(),
    trustProxyHeaders: getTrustProxyHeaders(),
  });
  return appEngine;
}

export async function netlifyAppEngineHandler(request: Request): Promise<Response> {
  const response = withSecurityHeaders(
    withQueryCacheKey(withSafeRedirect(await render(request), new URL(request.url))),
  );
  return noindex ? withNoindex(response) : response;
}

async function render(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const { pathname, search } = url;
  if (isMalformedPath(pathname)) {
    return badRequestResponse();
  }
  const redirect = leadingSlashesRedirect(url);
  if (redirect) {
    return redirect;
  }
  if (isUnroutablePath(pathname, search)) {
    return notFoundResponse();
  }
  const engineRequest = hasUndecodableQuery(search) ? withoutQuery(request, url) : request;

  try {
    const result = await getAppEngine().handle(engineRequest, getContext());
    return result ?? notFoundResponse();
  } catch (error) {
    console.error(`Error handling ${request.method} ${pathname}:`, redactedErrorText(error));
    return internalServerErrorResponse();
  }
}

function withoutQuery(request: Request, url: URL): Request {
  const bare = new URL(url);
  bare.search = '';
  return new Request(bare, request);
}

export const reqHandler = createRequestHandler(netlifyAppEngineHandler);
