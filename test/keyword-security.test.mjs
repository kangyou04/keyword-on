import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';
import { createKeywordServer } from '../src/keyword-server.mjs';
import { adminCookie } from './keyword-auth-helper.mjs';

test('security boundary rejects invalid JSON shapes, foreign origins, management access and traversal', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'keyword-security-'));
  const server = await createKeywordServer({ dataDir: dir, providers: {}, recommendationOptions: { enabled: false } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const body of ['null', '[]', '"text"', '1', 'true']) {
      const response = await fetch(base + '/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
      assert.equal(response.status, 400, `JSON shape ${body}`);
    }
    for (const path of ['/api/settings', '/api/admin/usage']) assert.equal((await fetch(base + path)).status, 401);
    assert.equal((await fetch(base + '/api/status', { headers: { Origin: 'https://untrusted.invalid' } })).status, 403);
    assert.equal((await fetch(base + '/api/status', { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
    const foreignHostStatus = await new Promise((resolve, reject) => { const request = http.get(base + '/api/status', { headers: { Host: 'untrusted.invalid' } }, response => { response.resume(); response.on('end', () => resolve(response.statusCode)); }); request.on('error', reject); });
    assert.equal(foreignHostStatus, 403);
    assert.equal((await fetch(base + '/%2e%2e%5cpackage.json')).status, 403);
    const home = await fetch(base + '/');
    assert.equal(home.status, 200);
    assert.match(home.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.equal((await fetch(base + '/api/admin/session')).status, 200);
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await rm(dir, { recursive: true, force: true }); }
});

test('simultaneous blog diagnoses cannot bypass the pending guard', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'keyword-blog-race-'));
  let calls = 0, release, entered;
  const blocked = new Promise(resolve => { release=resolve; }), started = new Promise(resolve => { entered=resolve; });
  const server = await createKeywordServer({ dataDir: dir, providers: {}, recommendationOptions: { enabled: false }, blogDiagnoser: async () => {
    calls++; entered(); await blocked; return { posts: [] };
  } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const send = i => fetch(base + '/api/blog-diagnose', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: `blog${i}` }) });
    const first=send(0); await started;
    const rejected=await Promise.all(Array.from({length:4},(_,i)=>send(i+1)));
    assert.equal(calls,1); release();
    const responses=[await first,...rejected];
    assert.equal(calls, 1);
    assert.equal(responses.filter(r => r.status === 200).length, 1);
    assert.equal(responses.filter(r => r.status === 429).length, 4);
  } finally { release(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await rm(dir, { recursive: true, force: true }); }
});

test('simultaneous uncached searches do not bypass the single provider operation guard', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'keyword-race-'));
  let active = 0, peak = 0, calls = 0;
  const server = await createKeywordServer({ dataDir: dir, recommendationOptions: { enabled: false }, providers: { keywords: async (_, keyword) => {
    calls++; peak = Math.max(peak, ++active);
    await new Promise(resolve => setTimeout(resolve, 150));
    active--; return [{ keyword, totalSearch: 100 }];
  } } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const cookie = await adminCookie(base, dir);
    await fetch(base + '/api/settings', { method: 'PUT', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ searchad: { apiKey: 'fixture', secretKey: 'fixture', customerId: '1' } }) });
    const responses = await Promise.all(Array.from({ length: 5 }, (_, i) => fetch(base + '/api/analyze', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ keyword: `test${i}`, includeBlog: false, includeTrend: false }) })));
    assert.equal(peak, 1);
    assert.equal(calls, 1);
    assert.equal(responses.filter(r => r.status === 200).length, 1);
    assert.equal(responses.filter(r => r.status === 429).length, 4);
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await rm(dir, { recursive: true, force: true }); }
});
