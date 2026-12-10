import type { Config, Context } from '@netlify/edge-functions';

function sameOrigin(value: string | null, origin: string) {
  if (!value) return false;
  try {
    return new URL(value).origin === origin;
  } catch {
    return false;
  }
}

function failure(path: string, status: number, message: string, code: string) {
  const headers = { 'Cache-Control': 'no-store' };
  if (path.startsWith('/api/') || path === '/healthz') {
    return Response.json({ error: message, code }, { status, headers });
  }
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>CourseFlow · ${status}</title><main><h1>CourseFlow</h1><p>${message}</p>
<p><a href="/">Return to CourseFlow</a></p></main></html>`, {
    status,
    headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' },
  });
}

export default async function proxy(request: Request, _context: Context) {
  const incoming = new URL(request.url);
  const path = incoming.pathname;
  if (incoming.protocol === 'http:' && incoming.hostname.endsWith('.netlify.app')) {
    incoming.protocol = 'https:';
    return Response.redirect(incoming, 308);
  }
  let origin: URL;
  try {
    origin = new URL(Netlify.env.get('BACKEND_URL') || '');
    if (origin.protocol !== 'https:' || origin.username || origin.password ||
        origin.pathname !== '/' || origin.search || origin.hash || origin.origin === incoming.origin) {
      throw new Error('Invalid backend origin');
    }
  } catch {
    return failure(path, 503, 'The CourseFlow backend is not connected yet.', 'BACKEND_NOT_CONFIGURED');
  }

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  const browserOrigin = request.headers.get('Origin');
  const browserReferer = request.headers.get('Referer');
  if (hasBody && ((browserOrigin && !sameOrigin(browserOrigin, incoming.origin)) ||
      (browserReferer && !sameOrigin(browserReferer, incoming.origin)) ||
      (!browserOrigin && !browserReferer))) {
    return failure(path, 403, 'Open CourseFlow and submit the form from this site.', 'ORIGIN_MISMATCH');
  }

  const upstreamUrl = new URL(origin);
  upstreamUrl.pathname = path === '/healthz' ? '/api/status' : path;
  upstreamUrl.search = incoming.search;
  const headers = new Headers();
  for (const key of ['accept', 'content-type', 'cookie', 'user-agent', 'x-csrftoken', 'x-csrf-token']) {
    const value = request.headers.get(key);
    if (value) headers.set(key, value);
  }
  if (path === '/healthz') headers.delete('cookie');
  if (hasBody) {
    headers.set('Origin', origin.origin);
    headers.set('Referer', `${origin.origin}/`);
  }

  try {
    const upstream = await fetch(upstreamUrl, {
      method: request.method,
      headers,
      body: hasBody ? request.body : undefined,
      redirect: 'manual',
      signal: AbortSignal.timeout(24_000),
    });
    if ([502, 503, 504].includes(upstream.status) &&
        !upstream.headers.get('Content-Type')?.includes('application/json')) {
      await upstream.body?.cancel();
      return failure(path, 503, 'CourseFlow is starting up or temporarily unavailable. Try again shortly.', 'BACKEND_UNAVAILABLE');
    }

    const responseHeaders = new Headers(upstream.headers);
    for (const key of ['content-encoding', 'content-length', 'transfer-encoding', 'connection', 'etag', 'cache-control', 'cdn-cache-control', 'netlify-cdn-cache-control']) {
      responseHeaders.delete(key);
    }
    responseHeaders.set('Cache-Control', 'private, no-store');
    const location = responseHeaders.get('Location');
    if (location && upstream.status >= 300 && upstream.status < 400) {
      const destination = new URL(location, upstreamUrl);
      if (destination.origin === origin.origin) {
        destination.protocol = incoming.protocol;
        destination.host = incoming.host;
      }
      if (destination.origin !== incoming.origin) {
        await upstream.body?.cancel();
        return failure(path, 502, 'CourseFlow returned an unexpected redirect.', 'UNEXPECTED_REDIRECT');
      }
      responseHeaders.set('Location', destination.href);
    }
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
  } catch {
    return failure(path, 503, 'CourseFlow is taking too long to respond. Check your connection and try again shortly.', 'BACKEND_UNAVAILABLE');
  }
}

export const config: Config = {
  path: '/*',
  excludedPath: ['/static', '/static/*', '/.netlify/*', '/.well-known/*'],
};
