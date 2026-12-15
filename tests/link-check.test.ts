import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {
  checkTarget,
  classify,
  probe,
  planChecks,
  runChecks,
  writeChecks,
  loadChecks,
  clearChecks,
  WEEK,
} from '../src/lib/link-check';
import { webext } from '../src/lib/extension';
import { getCloudSetup } from '../src/lib/cloud-auth';

const page = { id: 'web-a', url: 'https://example.org/book#intro' };
const signal = () => new AbortController().signal;
const down = { verdict: 'broken' as const, at: 3 * WEEK, code: 410 };
test('only public card targets, no credentials, manual-only domains, IP literals or local names', () => {
  for (const url of [
    'file:///a',
    'https://localhost/a',
    'http://intranet',
    'https://name:p@example.org',
    'https://127.1/',
    'http://2130706433',
    'https://[::1]/',
    'https://a.local/',
    'https://a.home.arpa',
    'https://a.org:123',
    'https://facebook.com/a',
    'https://reddit.com/r/a',
    'https://www.instagram.com/p/b',
    'https://threads.net/a',
  ]) {
    assert.equal(checkTarget(url), undefined, url);
  }
  assert.equal(checkTarget(page.url)?.href, 'https://example.org/book');
  assert.equal(checkTarget(page.url.replace('#intro', '?page=1'))?.search, '?page=1');
});
test('weekly is site-specific, query-free, HTTPS only, skips trash and deduplicates fragments', () => {
  const a = [
    page,
    { ...page, id: 'b', url: page.url + '2' },
    { ...page, id: 'c', trashedAt: 'now' },
    { ...page, id: 'd', deletedAt: 'now' },
    { id: 'e', url: 'https://example.org/view?id=4' },
    { id: 'f', url: 'http://example.org/path' },
    { id: 'g', url: 'https://other.org' },
  ];
  const plan = planChecks(a);
  assert.equal(plan.size, 4);
  assert.deepEqual([...plan.values()][0], ['web-a', 'b']);
  const due = {
    origins: new Set(['https://example.org', 'http://example.org']),
    now: 4 * WEEK - 1,
    results: new Map([[page.id, down]]),
  };
  assert.deepEqual([...planChecks(a, due).values()], [['b']]);
  assert.deepEqual([...planChecks(a, { ...due, now: 4 * WEEK }).values()], [['web-a', 'b']]);
  assert.equal(planChecks(a, { ...due, origins: new Set() }).size, 0);
});
test('only HTTP 404 and 410 are candidates, redirects and access blocks stay inconclusive', () => {
  for (const code of [0, 300, 301, 302, 304, 400, 401, 403, 405, 429, 451, 500, 503])
    assert.equal(classify(code), 'unknown');
  for (const code of [200, 204, 206]) assert.equal(classify(code), 'ok');
  for (const code of [404, 410]) assert.equal(classify(code), 'broken');
});
test('only HEAD sent, without cookies, referrer, fragment or following redirects', async (t) => {
  const calls: unknown[][] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push([url, init]);
    return new Response(null, { status: 404 });
  });
  assert.equal((await probe(page.url, signal()))?.verdict, 'broken');
  assert.equal(await probe('http://127.0.0.1/a', signal()), undefined);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'https://example.org/book');
  const init = calls[0][1] as RequestInit;
  assert.equal(init.method, 'HEAD');
  assert.equal(init.credentials, 'omit');
  assert.equal(init.redirect, 'manual');
  assert.equal(init.referrerPolicy, 'no-referrer');
  assert.equal(init.cache, 'no-store');
});
test('timeouts are inconclusive, cancellation never overwrites a previous result', async (t) => {
  t.mock.method(
    globalThis,
    'fetch',
    (_: string, { signal }: { signal: AbortSignal }) =>
      new Promise((_, reject) => signal.addEventListener('abort', () => reject(Error()))),
  );
  assert.equal((await probe(page.url, signal(), 5))?.verdict, 'unknown');
  const stop = new AbortController();
  const pending = probe(page.url, stop.signal);
  stop.abort();
  assert.equal(await pending, undefined);
  assert.equal(await probe(page.url, stop.signal), undefined);
});
test('rate limiting stops a host, keeps others, skips removed cards', async (t) => {
  const sites: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    sites.push(url);
    return new Response(null, { status: 429 });
  });
  const plan = planChecks([
    page,
    { id: 'b', url: 'https://example.org/other' },
    { id: 'c', url: 'https://other.org/' },
    { id: 'd', url: 'https://deleted.org/' },
  ]);
  const kept: string[] = [];
  await runChecks(
    plan,
    signal(),
    async (ids) => {
      kept.push(...ids);
    },
    (id) => id !== 'd',
    1,
  );
  assert.deepEqual(kept, ['web-a', 'c']);
  assert.deepEqual(sites, ['https://example.org/book', 'https://other.org/']);
});
test('local results can be pruned, restored, overwritten and cleared independently', async () => {
  await writeChecks([page.id, 'gone'], down);
  const ids = new Set([page.id]);
  assert.deepEqual([...(await loadChecks(ids))], [[page.id, down]]);
  assert.equal((await loadChecks(new Set([page.id, 'gone']))).size, 1);
  await writeChecks([page.id], { ...down, code: 200, verdict: 'ok' });
  assert.equal((await loadChecks(ids)).get(page.id)?.verdict, 'ok');
  await clearChecks();
  assert.equal((await loadChecks(ids)).size, 0);
});
test('Firefox prefers native browser promises and does not offer Chrome-only Google login', () => {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'browser');
  const native = { runtime: { id: 'truefav@truefav.github.io', getManifest: () => ({}) } };
  Object.defineProperty(globalThis, 'browser', { value: native, configurable: true });
  try {
    assert.equal(webext(), native);
    assert.equal(getCloudSetup().googleConfigured, false);
  } finally {
    if (old) Object.defineProperty(globalThis, 'browser', old);
    else Reflect.deleteProperty(globalThis, 'browser');
  }
});
