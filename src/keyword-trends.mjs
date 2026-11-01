export const TRENDS_RSS_URL = 'https://trends.google.com/trending/rss?geo=KR';
const MAX_BYTES = 524288;
const DESCRIPTION = 'Google Trends 한국 인기 급상승 검색어입니다. 네이버 전체 인기 순위가 아니며 검색량 표시는 원본의 대략적 범위입니다.';
export class TrendsError extends Error {
  constructor(message) { super(message); this.name = 'TrendsError'; }
}
function decodeXml(text) {
  return text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (raw, entity) => {
    const known = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
    if (entity[0] !== '#') return known[entity.toLowerCase()] ?? raw;
    const number = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    return number > 0 && number <= 0x10ffff && !(number >= 0xd800 && number <= 0xdfff) ? String.fromCodePoint(number) : '';
  }).trim();
}
const field = (xml, tag) => decodeXml(xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i'))?.[1] ?? '');
function safeUrl(value) { try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : null; } catch { return null; } }
export function parseTrendsRss(xml) {
  if (typeof xml !== 'string' || Buffer.byteLength(xml) > MAX_BYTES || !/<rss[\s>]/i.test(xml) || /<!DOCTYPE|<!ENTITY/i.test(xml)) throw new TrendsError('인기 검색어 원본 형식을 확인할 수 없습니다.');
  const items = [], seen = new Set();
  for (const match of xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)) {
    const value = match[1], keyword = field(value, 'title');
    if (!keyword || keyword.length > 200 || seen.has(keyword)) continue;
    seen.add(keyword);
    const date = Date.parse(field(value, 'pubDate'));
    const news = [...value.matchAll(/<ht:news_item>([\s\S]*?)<\/ht:news_item>/gi)].slice(0, 3).map(entry => ({ title: field(entry[1], 'ht:news_item_title').slice(0, 500), url: safeUrl(field(entry[1], 'ht:news_item_url')), source: field(entry[1], 'ht:news_item_source').slice(0, 100) })).filter(entry => entry.url && entry.title);
    items.push({ keyword, publishedAt: Number.isFinite(date) ? new Date(date).toISOString() : null, trafficText: field(value, 'ht:approx_traffic').slice(0, 50) || null, sourceUrl: 'https://trends.google.com/trending?geo=KR', news });
    if (items.length >= 50) break;
  }
  return items;
}
export async function getRisingKeywords({ fetchImpl = globalThis.fetch } = {}) {
  let response;
  try { response = await fetchImpl(TRENDS_RSS_URL, { redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { Accept: 'application/rss+xml, application/xml, text/xml' } }); }
  catch { throw new TrendsError('Google 인기 검색어에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.'); }
  if (!response.ok) throw new TrendsError(`Google 인기 검색어 응답 오류 (${response.status}).`);
  if (response.redirected || Number(response.headers.get('content-length') || 0) > MAX_BYTES) throw new TrendsError('인기 검색어 응답이 허용 범위를 벗어났습니다.');
  if (!response.body) throw new TrendsError('인기 검색어 응답 본문이 없습니다.');
  const reader = response.body.getReader(), chunks = []; let total = 0;
  try {
    while (true) { const { value, done } = await reader.read(); if (done) break; total += value.byteLength; if (total > MAX_BYTES) { await reader.cancel(); throw new TrendsError('인기 검색어 응답이 너무 큽니다.'); } chunks.push(Buffer.from(value)); }
  } catch (error) { if (error instanceof TrendsError) throw error; throw new TrendsError('인기 검색어 응답을 끝까지 읽지 못했습니다.'); }
  finally { reader.releaseLock(); }
  const items = parseTrendsRss(Buffer.concat(chunks).toString('utf8'));
  return { items, source: 'Google Trends RSS', region: 'KR', sourceUrl: TRENDS_RSS_URL, fetchedAt: new Date().toISOString(), description: DESCRIPTION };
}
