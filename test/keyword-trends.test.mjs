import test from 'node:test';
import assert from 'node:assert/strict';
import { getRisingKeywords, parseTrendsRss, TRENDS_RSS_URL } from '../src/keyword-trends.mjs';
const xml = '<rss><channel><item><title><![CDATA[커피 & 차]]></title><pubDate>Wed, 21 Oct 2026 09:00:00 +0900</pubDate><ht:approx_traffic>1000+</ht:approx_traffic><ht:news_item><ht:news_item_title>기사 &amp; 설명</ht:news_item_title><ht:news_item_url>https://example.com/news?a=1&amp;b=2</ht:news_item_url><ht:news_item_source>매체</ht:news_item_source></ht:news_item></item></channel></rss>';
test('official RSS keeps approximate traffic/date/source and decodes news safely', async () => {
  let called;
  const result = await getRisingKeywords({ fetchImpl: async (url, options) => { called = { url, options }; return new Response(xml); } });
  assert.equal(called.url, TRENDS_RSS_URL); assert.equal(called.options.redirect, 'manual');
  assert.equal(result.region, 'KR'); assert.match(result.description, /네이버 전체 인기 순위가 아니/);
  assert.equal(result.items[0].keyword, '커피 & 차'); assert.equal(result.items[0].trafficText, '1000+');
  assert.equal(result.items[0].publishedAt, '2026-10-21T00:00:00.000Z');
  assert.equal(result.items[0].news[0].url, 'https://example.com/news?a=1&b=2');
});
test('empty feed stays empty, malformed/DTD feed and unsafe news links do not become data', () => {
  assert.deepEqual(parseTrendsRss('<rss><channel/></rss>'), []);
  assert.throws(() => parseTrendsRss('<html>blocked</html>'));
  assert.throws(() => parseTrendsRss('<!DOCTYPE rss><rss/>'));
  const bad = xml.replace('https://example.com/news?a=1&amp;b=2', 'javascript:alert(1)');
  assert.deepEqual(parseTrendsRss(bad)[0].news, []);
});
test('network and oversize failures never manufacture trend entries', async () => {
  await assert.rejects(getRisingKeywords({ fetchImpl: async () => new Response('unavailable', { status: 503 }) }), /503/);
  await assert.rejects(getRisingKeywords({ fetchImpl: async () => { throw new Error('private details'); } }), error => !error.message.includes('private details'));
  await assert.rejects(getRisingKeywords({ fetchImpl: async () => new Response('x'.repeat(524289)) }), /너무 큽니다/);
});
