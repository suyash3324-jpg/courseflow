import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import proxy, { config } from '../netlify/edge-functions/courseflow-proxy.ts';

const origin = 'https://backend.example.test';
const site = 'https://courseflow.example.test';
const fetchOriginal = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = fetchOriginal;
  delete globalThis.Netlify;
});

test('static files bypass the proxy and setup errors are explicit', async () => {
  assert.ok(config.excludedPath.includes('/static/*'));
  globalThis.Netlify = { env: { get: () => undefined } };
  const response = await proxy(new Request(`${site}/healthz`));
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, 'BACKEND_NOT_CONFIGURED');
});

test('form body, cookies, strict Flask referrer and first-party redirects are preserved', async () => {
  globalThis.Netlify = { env: { get: () => origin } };
  globalThis.fetch = async (url, options) => {
    assert.equal(url.href, `${origin}/login?next=%2Fcourses`);
    assert.equal(options.headers.get('cookie'), 'session=mock');
    assert.equal(options.headers.get('referer'), `${origin}/`);
    assert.equal(options.redirect, 'manual');
    assert.equal(await new Response(options.body).text(), 'csrf_token=mock');
    const headers = new Headers({ Location: `${origin}/courses` });
    headers.append('Set-Cookie', 'session=first; Secure; HttpOnly; SameSite=Lax; Path=/');
    headers.append('Set-Cookie', 'remember_token=second; Secure; HttpOnly; SameSite=Lax; Path=/');
    return new Response(null, { status: 302, headers });
  };
  const response = await proxy(new Request(`${site}/login?next=%2Fcourses`, {
    method: 'POST',
    headers: { Origin: site, Referer: `${site}/login`, Cookie: 'session=mock' },
    body: 'csrf_token=mock',
  }));
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), `${site}/courses`);
  assert.equal(response.headers.getSetCookie().length, 2);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
});

test('cross-site writes and browser redirects away from CourseFlow are blocked', async () => {
  globalThis.Netlify = { env: { get: () => origin } };
  globalThis.fetch = async () => assert.fail('Cross-site POST must not reach Flask');
  const request = new Request(`${site}/api/courses`, {
    method: 'POST', headers: { Origin: 'https://unrelated.example.test' }, body: '{}',
  });
  assert.equal((await proxy(request)).status, 403);
  globalThis.fetch = async () => Response.redirect('https://unrelated.example.test/', 302);
  assert.equal((await proxy(new Request(`${site}/courses`))).status, 502);
});

test('health targets the backend and upstream failures are actionable', async () => {
  globalThis.Netlify = { env: { get: () => origin } };
  globalThis.fetch = async (url) => {
    assert.equal(url.href, `${origin}/api/status`);
    return new Response('Gateway unavailable', { status: 502 });
  };
  const response = await proxy(new Request(`${site}/healthz`));
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, 'BACKEND_UNAVAILABLE');
});
