import { authenticatedFetch, adminCookie } from './keyword-auth-helper.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createKeywordServer } from '../src/keyword-server.mjs';

test('public diagnostics remain keyless, cache reads and isolate failures without changing history', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'keyword-live-http-'));
  let blogCalls = 0, trendCalls = 0;
  const server = await createKeywordServer({ dataDir: dir, providers: {},
    blogDiagnoser: async url => { blogCalls++; if (url === 'invalid') { const error = new Error('주소 오류'); error.status = 400; throw error; } return { total: 42, url }; },
    risingProvider: async () => { trendCalls++; return { items: [{ keyword: '관찰값' }], fetchedAt: '2026-10-21T00:00:00Z' }; },
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const diagnose = url => authenticatedFetch(dir,base + '/api/blog-diagnose', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) });
  try {
    assert.equal((await diagnose('https://blog.naver.com/test')).status, 200);
    assert.equal((await (await diagnose('https://blog.naver.com/test')).json()).cached, true);
    assert.equal(blogCalls, 1);
    assert.equal((await diagnose('invalid')).status, 400);
    assert.equal((await diagnose({})).status, 400);
    await Promise.all([authenticatedFetch(dir,base + '/api/rising'), authenticatedFetch(dir,base + '/api/rising')]);
    assert.equal(trendCalls, 1);
    assert.equal((await (await authenticatedFetch(dir,base + '/api/rising')).json()).cached, true);
    assert.equal((await (await authenticatedFetch(dir,base + '/api/history')).json()).items.length, 0);
    assert.equal((await authenticatedFetch(dir,base + '/api/blog-diagnose', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://foreign.test' }, body: '{}' })).status, 403);
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await rm(dir, { recursive: true, force: true }); }
});

test('advisor HTTP controls operate the collector independently of API credentials and keep stop persistent', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'keyword-advisor-http-'));
  let launches = 0, calls = 0, state = 'stopped';
  const server = await createKeywordServer({ dataDir: dir, providers: {},
    advisorLauncher: async () => { launches++; return 'http://127.0.0.1:9222'; },
    advisorFactory: () => ({
      getStatus: () => ({ state, rowCount: calls, connected: state === 'ready' }),
      getData: async () => ({ version: 1, rows: calls ? [{ keyword: '관찰', rank: 1 }] : [] }),
      start: async () => { state = 'ready'; calls++; },
      collectNow: async () => { calls++; },
      stop: async () => { state = 'stopped'; },
    }),
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const action = name => authenticatedFetch(dir,base + '/api/advisor/' + name, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  try {
    assert.equal((await action('collect')).status, 409);
    assert.equal((await (await action('start')).json()).state, 'ready');
    assert.equal((await (await action('collect')).json()).rowCount, 2);
    assert.equal(launches, 1);
    assert.equal((await (await authenticatedFetch(dir,base + '/api/advisor/data')).json()).rows[0].keyword, '관찰');
    assert.equal((await (await action('stop')).json()).enabled, false);
    assert.equal((await (await authenticatedFetch(dir,base + '/api/advisor/status')).json()).state, 'stopped');
    assert.equal((await (await authenticatedFetch(dir,base + '/api/history')).json()).items.length, 0);
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await rm(dir, { recursive: true, force: true }); }
});

test('connected Naver API can query documents and trends without inventing SearchAd search volume', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'keyword-naver-only-'));
  const server = await createKeywordServer({ dataDir: dir, providers: {
    keywords: () => { throw new Error('unconfigured provider must not be called'); },
    bids: () => { throw new Error('unconfigured provider must not be called'); },
    blog: async () => 123,
    trend: async () => [{ period: '2026-10-01', ratio: 50 }],
  } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await authenticatedFetch(dir,base + '/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ naver: { mode: 'HUB', clientId: 'fixture', clientSecret: 'fixture' } }) });
    const response = await authenticatedFetch(dir,base + '/api/analyze', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ keyword: '키워드', includeBids: true }) });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.rows.length, 1);
    assert.equal(result.rows[0].totalSearch, null);
    assert.equal(result.rows[0].blogCount, 123);
    assert.equal(result.rows[0].bids, undefined);
    assert.equal(result.trend[0].ratio, 50);
    assert.match(result.warnings[0], /검색광고 API 미연결/);
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await rm(dir, { recursive: true, force: true }); }
});
