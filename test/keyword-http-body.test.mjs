import { authenticatedFetch, adminCookie } from './keyword-auth-helper.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createKeywordServer } from '../src/keyword-server.mjs';
import { parseKeywordCsv } from '../src/keyword-providers.mjs';

test('imports observed keyword-site column names without silently dropping metrics', () => {
  const { rows } = parseKeywordCsv('키워드,조회(PC),조회(MO),조회합계,블로그글수,클릭(PC),클릭(MO)\n커피,100,900,1000,250,1.5,3.2');
  assert.equal(rows[0].totalSearch, 1000);
  assert.equal(rows[0].blogCount, 250);
  assert.equal(rows[0].pcClicks, 1.5);
  assert.equal(rows[0].mobileClicks, 3.2);
});

test('Excel TSV and quoted BOM CSV preserve missing values and preview never saves history', async () => {
  const rows = parseKeywordCsv('키워드\t조회(PC)\t조회(MO)\t블로그글수\r\n"쉼표, 단어"\t0\t< 10\t').rows;
  assert.equal(rows[0].keyword, '쉼표, 단어');
  assert.equal(rows[0].pcSearch, 0);
  assert.equal(rows[0].mobileSearch, '< 10');
  assert.equal(rows[0].blogCount, null);
  assert.equal(parseKeywordCsv('\uFEFF"키워드","PC 검색량"\n"커피",12').rows[0].keyword, '커피');
  const dir = await mkdtemp(join(tmpdir(), 'keyword-preview-'));
  const server = await createKeywordServer({ dataDir: dir, providers: {} });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const response = await authenticatedFetch(dir,base + '/api/import/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ csv: '키워드\t조회(PC)\n커피\t0' }) });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).rowCount, 1);
    assert.equal((await (await authenticatedFetch(dir,base + '/api/history')).json()).items.length, 0);
    const invalid = await authenticatedFetch(dir,base + '/api/import/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ csv: '메모\n커피' }) });
    assert.equal(invalid.status, 400);
    assert.equal((await (await authenticatedFetch(dir,base + '/api/history')).json()).items.length, 0);
  } finally { await new Promise(resolve => server.close(resolve)); await rm(dir, { recursive: true, force: true }); }
});

test('CSV upload preserves Korean when a multibyte character spans HTTP chunks', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'keyword-utf8-'));
  const server = await createKeywordServer({ dataDir: dir, providers: {} });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const cookie = await adminCookie(`http://127.0.0.1:${server.address().port}`,dir);
    const body = Buffer.from(JSON.stringify({ csv: 'keyword,pcSearch,mobileSearch\n커피,0,12', filename: '한글.csv' }));
    const split = body.indexOf(Buffer.from('커')) + 1;
    const response = await new Promise((resolve, reject) => {
      const req = http.request({ hostname: '127.0.0.1', port: server.address().port, path: '/api/import', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie:cookie } }, res => {
        const chunks = []; res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) }));
      });
      req.on('error', reject); req.write(body.subarray(0, split));
      setTimeout(() => req.end(body.subarray(split)), 15);
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.rows[0].keyword, '커피');
    assert.equal(response.body.rows[0].pcSearch, 0);
    assert.equal(response.body.filename, '한글.csv');
  } finally {
    await new Promise(resolve => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});
