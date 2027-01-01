import { open, realpath, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, sep } from 'node:path';
import { pipeline, Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';

process.env.NETLIFY_LOCAL = 'true';

const distDir = join(import.meta.dirname, '..', 'dist', 'omni-league');
const browserRoot = await realpath(join(distDir, 'browser'));
const { netlifyAppEngineHandler } = await import(
  pathToFileURL(join(distDir, 'server', 'server.mjs')).href
);

const SECURITY_HEADERS = {
  'Content-Security-Policy': "frame-ancestors 'none'",
  'Cross-Origin-Opener-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
};
const HASHED = /^\/(?:media\/.+|(?:main|chunk|polyfills)-[^/]+\.js|styles-[^/]+\.css)$/;
const MIME = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
};

async function realPathInside(path) {
  const real = await realpath(path).catch(() => undefined);
  return real === browserRoot || real?.startsWith(browserRoot + sep) ? real : undefined;
}

async function staticFile(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return undefined;
  }
  if (decoded.includes('\0')) return undefined;
  let real = await realPathInside(join(browserRoot, decoded));
  let info = real && (await stat(real));
  if (info?.isDirectory()) {
    real = await realPathInside(join(real, 'index.html'));
    info = real && (await stat(real));
  }
  if (!info?.isFile()) return undefined;
  return { file: real, size: info.size, handle: await open(real) };
}

const UNPRINTABLE = '<unprintable thrown value>';
const MAX_CAUSES = 5;

function describeOrFallback(value) {
  try {
    if (value instanceof Error) {
      const stack = value.stack;
      return typeof stack === 'string' ? stack : `${value.name}: ${value.message}`;
    }
    if (typeof value === 'object' && value !== null) {
      return JSON.stringify(value) ?? Object.prototype.toString.call(value);
    }
    return String(value);
  } catch {
    return UNPRINTABLE;
  }
}

function redactQuery(error) {
  let text = describeOrFallback(error);
  try {
    let current = error;
    for (let depth = 0; depth < MAX_CAUSES && current instanceof Error; depth++) {
      const cause = current.cause;
      if (cause === undefined) break;
      text += `\nCaused by: ${describeOrFallback(cause)}`;
      current = cause;
    }
  } catch {}
  return text.replace(/\?\S+/g, '?<redacted>');
}

function logError(req, pathname, error) {
  console.error(`serve-ssr: error handling ${req.method} ${pathname}: ${redactQuery(error)}`);
}

function toWebRequest(req, url, signal) {
  const headers = new Headers();
  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    if (!req.rawHeaders[i].startsWith(':'))
      headers.append(req.rawHeaders[i], req.rawHeaders[i + 1]);
  }
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  return new Request(url, {
    method: req.method,
    headers,
    signal,
    ...(hasBody ? { body: Readable.toWeb(req), duplex: 'half' } : {}),
  });
}

async function writeWebResponse(response, req, res) {
  res.statusCode = response.status;
  response.headers.forEach((value, name) => {
    if (name !== 'set-cookie') res.setHeader(name, value);
  });
  const cookies = response.headers.getSetCookie();
  if (cookies.length > 0) res.setHeader('set-cookie', cookies);
  if (!response.body || req.method === 'HEAD') {
    res.end();
    return;
  }
  for await (const chunk of response.body) res.write(chunk);
  res.end();
}

function plainError(res, status, body) {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' }).end(body);
}

function sendFile(found, req, res, pathname) {
  const close = () => found.handle.close().catch(() => undefined);
  if (res.destroyed || req.method === 'HEAD') {
    close();
    if (!res.destroyed) res.writeHead(200, staticHeaders(found, pathname)).end();
    return;
  }
  res.writeHead(200, staticHeaders(found, pathname));
  pipeline(found.handle.createReadStream({ autoClose: false }), res, (error) => {
    close();
    if (!error || error.code === 'ERR_STREAM_PREMATURE_CLOSE') return;
    logError(req, pathname, error);
  });
}

function staticHeaders(found, pathname) {
  return {
    'Content-Type': MIME[extname(found.file)] ?? 'application/octet-stream',
    'Content-Length': found.size,
    'Cache-Control': HASHED.test(pathname)
      ? 'public, max-age=31536000, immutable'
      : 'public, max-age=0, must-revalidate',
    'X-Content-Type-Options': 'nosniff',
    ...SECURITY_HEADERS,
  };
}

async function handle(req, res) {
  const host = req.headers.host ?? '';
  const target = req.url ?? '/';
  let url;
  try {
    if (!target.startsWith('/') || host === '' || /[\s/?#@\\]/.test(host)) {
      throw new TypeError('bad target');
    }
    url = new URL(`http://${host}${target}`);
  } catch {
    plainError(res, 400, 'Bad Request');
    return;
  }
  try {
    const found =
      (req.method === 'GET' || req.method === 'HEAD') && (await staticFile(url.pathname));
    if (found) {
      sendFile(found, req, res, url.pathname);
      return;
    }
    const controller = new AbortController();
    res.on('close', () => controller.abort());
    let request;
    try {
      request = toWebRequest(req, url, controller.signal);
    } catch {
      plainError(res, 400, 'Bad Request');
      return;
    }
    const response = await netlifyAppEngineHandler(request);
    await writeWebResponse(response, req, res);
  } catch (error) {
    if (res.destroyed) return;
    logError(req, url.pathname, error);
    plainError(res, 500, 'Internal Server Error');
  }
}

function listen(server, port, host) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve(server.address().port);
    });
  });
}

async function listenOnLoopback(requested) {
  for (let attempt = 1; ; attempt++) {
    const ipv4 = createServer(handle);
    const port = await listen(ipv4, requested, '127.0.0.1');
    try {
      await listen(createServer(handle), port, '::1');
      return port;
    } catch (error) {
      if (error.code === 'EADDRNOTAVAIL' || error.code === 'EAFNOSUPPORT') {
        console.log('serve-ssr: no IPv6 loopback; listening on 127.0.0.1 only');
        return port;
      }
      if (error.code !== 'EADDRINUSE' || requested !== 0 || attempt >= 5) throw error;
      await new Promise((resolve) => ipv4.close(resolve));
    }
  }
}

const port = await listenOnLoopback(Number(process.env.PORT ?? 4000));
console.log(`Omni League SSR runner listening on http://localhost:${port}`);
