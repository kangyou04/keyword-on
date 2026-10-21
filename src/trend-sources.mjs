import { createHash, randomUUID } from 'node:crypto';
import { calendarDate, validateSnapshot } from './contracts.mjs';

// A query catalog, not claimed discoveries or manually assigned trend values.
export const trendTopics = [
  ...['가디건', '트렌치코트', '니트', '자켓'].map(keyword => ({ keyword, kind: 'PRODUCT' })),
  ...['데이트룩', '출근룩', '하객룩', '여행룩', '커플룩', '일교차 코디'].map(keyword => ({ keyword, kind: 'CONTEXT' })),
];
export const segmentFilters = {
  MEN_30S: { gender: 'm', searchAges: ['5', '6'], shoppingAges: ['30'] },
  MEN_40S: { gender: 'm', searchAges: ['7', '8'], shoppingAges: ['40'] },
  WOMEN_30S: { gender: 'f', searchAges: ['5', '6'], shoppingAges: ['30'] },
  WOMEN_40S: { gender: 'f', searchAges: ['7', '8'], shoppingAges: ['40'] },
};
export const shiftDate = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
export function yearDate(date, years) {
  const year = Number(date.slice(0, 4)) + years;
  const candidate = `${year}${date.slice(4)}`;
  return new Date(`${candidate}T00:00:00Z`).toISOString().slice(0, 10) === candidate ? candidate : `${year}-02-28`;
}
export function sourceDate(now = new Date()) {
  return shiftDate(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now), -1);
}
export class SourceError extends Error {
  constructor(code) { super(code); this.code = code; }
}
export function sourceConfiguration(env = process.env) {
  const hub = (env.NAVER_API_MODE || 'HUB') === 'HUB';
  const validMode = ['HUB', 'DEVELOPERS'].includes(env.NAVER_API_MODE || 'HUB');
  const credentials = Boolean(env.NAVER_CLIENT_ID && env.NAVER_CLIENT_SECRET);
  const shoppingEnabled = env.NAVER_SHOPPING_ENABLED !== 'false';
  return [
    { provider: 'NAVER_SEARCH', mode: hub ? 'HUB' : 'DEVELOPERS', configured: validMode && credentials, status: !validMode ? 'INVALID_MODE' : credentials ? 'READY' : 'CREDENTIALS_REQUIRED', documentation: hub ? 'https://api.ncloud-docs.com/docs/naver-api-hub-search-trend' : 'https://developers.naver.com/docs/serviceapi/datalab/search/search.md' },
    { provider: 'NAVER_SHOPPING', mode: hub ? 'HUB' : 'DEVELOPERS', configured: shoppingEnabled && validMode && credentials && /^\d{8}$/.test(env.NAVER_SHOPPING_CATEGORY_ID || ''), status: !shoppingEnabled ? 'DISABLED_OPTIONAL' : !validMode ? 'INVALID_MODE' : !credentials ? 'CREDENTIALS_REQUIRED' : !/^\d{8}$/.test(env.NAVER_SHOPPING_CATEGORY_ID || '') ? 'CATEGORY_REQUIRED' : 'READY', limitation: !shoppingEnabled ? '선택 소스 비활성. 네이버 데이터랩 검색 트렌드로 분석·추천을 계속합니다.' : '선택 보조 소스: 상대 쇼핑 클릭 지수. 상품 검색 API가 아닙니다.', documentation: hub ? 'https://api.ncloud-docs.com/docs/naver-api-hub-shopping-insight-keywords' : 'https://developers.naver.com/docs/serviceapi/datalab/shopping/shopping.md' },
    { provider: 'GOOGLE_TRENDS_RSS', configured: true, status: 'READY', documentation: 'https://support.google.com/trends/answer/3076011?hl=en', limitation: '한국 전체 급상승 RSS. 연령·성별·과거 일별 시계열 없음.' },
    { provider: 'GOOGLE_TRENDS_API', configured: false, status: 'ALPHA_ACCESS_REQUIRED', documentation: 'https://developers.google.com/search/apis/trends', limitation: '승인 사용자용 API 명세와 인증 방식이 필요합니다. 공개되지 않은 endpoint를 추측하지 않습니다.' },
  ];
}
export async function requestText(fetcher, url, options = {}) {
  let response;
  try { response = await fetcher(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(20000) }); }
  catch { throw new SourceError('NETWORK_FAILED'); }
  if (!response.ok) throw new SourceError(`HTTP_${response.status}`);
  if (!response.body) throw new SourceError('INVALID_RESPONSE');
  const chunks = []; let size = 0;
  try {
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > 4 * 1024 * 1024) throw new SourceError('RESPONSE_TOO_LARGE');
      chunks.push(Buffer.from(chunk));
    }
  } catch (error) { throw error instanceof SourceError ? error : new SourceError('NETWORK_FAILED'); }
  return Buffer.concat(chunks).toString('utf8');
}
export function naverRequest(provider, segment, topics, asOf, env = process.env) {
  const filter = segmentFilters[segment];
  if (!filter || !topics.length || topics.length > 5) throw new SourceError('INVALID_REQUEST');
  calendarDate(asOf, 'asOf');
  const hub = (env.NAVER_API_MODE || 'HUB') === 'HUB';
  const shopping = provider === 'NAVER_SHOPPING';
  const body = { startDate: `${Number(asOf.slice(0, 4)) - 3}-01-01`, endDate: asOf, timeUnit: 'date', gender: filter.gender, ages: shopping ? filter.shoppingAges : filter.searchAges };
  if (shopping) { body.category = env.NAVER_SHOPPING_CATEGORY_ID; body.keyword = topics.map(t => ({ name: t.keyword, param: [t.keyword] })); }
  else body.keywordGroups = topics.map(t => ({ groupName: t.keyword, keywords: [t.keyword] }));
  return { url: hub ? `https://naverapihub.apigw.ntruss.com/${shopping ? 'shopping/v1/category/keywords' : 'search-trend/v1/search'}` : `https://openapi.naver.com/v1/datalab/${shopping ? 'shopping/category/keywords' : 'search'}`,
    headers: { 'Content-Type': 'application/json', ...(hub ? { 'X-NCP-APIGW-API-KEY-ID': env.NAVER_CLIENT_ID, 'X-NCP-APIGW-API-KEY': env.NAVER_CLIENT_SECRET } : { 'X-Naver-Client-Id': env.NAVER_CLIENT_ID, 'X-Naver-Client-Secret': env.NAVER_CLIENT_SECRET }) }, body };
}
export function naverSnapshots(response, request, { provider, segment, retrievedAt, rawId, windowDays = 21 }) {
  if (response.startDate !== request.body.startDate || response.endDate !== request.body.endDate || response.timeUnit !== 'date' || !Array.isArray(response.results)) throw new SourceError('INVALID_RESPONSE');
  const groups = request.body.keywordGroups || request.body.keyword;
  if (response.results.length !== groups.length || new Set(response.results.map(r => r.title)).size !== groups.length) throw new SourceError('INVALID_RESPONSE');
  const scope = createHash('sha256').update(JSON.stringify({ url: request.url, body: request.body, rawId })).digest('hex');
  const asOf = request.body.endDate;
  const views = [{ role: 'BASELINE', start: request.body.startDate, end: asOf, years: 0 }, { role: 'CURRENT', start: shiftDate(asOf, -89), end: asOf, years: 0 },
    ...[1, 2, 3].map(years => ({ role: years === 1 ? 'YOY' : 'MULTI_YEAR', start: shiftDate(yearDate(shiftDate(asOf, -29), -years), -windowDays), end: shiftDate(yearDate(asOf, -years), windowDays), years }))];
  return groups.map(group => {
    const keyword = group.groupName || group.name;
    const row = response.results.find(result => result.title === keyword);
    if (!row || !Array.isArray(row.data)) throw new SourceError('INVALID_RESPONSE');
    if (JSON.stringify(row.keywords || row.keyword) !== JSON.stringify(group.keywords || group.param)) throw new SourceError('INVALID_RESPONSE');
    const points = row.data.map(p => {
      if (!(typeof p.ratio === 'number' || (typeof p.ratio === 'string' && /^\d+(\.\d+)?$/.test(p.ratio)))) throw new SourceError('INVALID_RESPONSE');
      return { date: p.period, value: Number(p.ratio) };
    });
    const seen = new Set();
    for (const point of points) {
      try { calendarDate(point.date, 'source point'); } catch { throw new SourceError('INVALID_RESPONSE'); }
      if (point.date < request.body.startDate || point.date > asOf || !Number.isFinite(point.value) || point.value < 0 || point.value > 100 || seen.has(point.date)) throw new SourceError('INVALID_RESPONSE');
      seen.add(point.date);
    }
    // Empty results are absent evidence; never replace them with daily zeros.
    const snapshots = points.length ? views.flatMap(view => {
      const selected = points.filter(p => p.date >= view.start && p.date <= view.end);
      if (!selected.length) return [];
      return [validateSnapshot({ signal: provider === 'NAVER_SEARCH' ? 'SEARCH_SIGNAL' : 'SHOPPING_SIGNAL', metric: provider === 'NAVER_SEARCH' ? 'RELATIVE_SEARCH_INTEREST' : 'RELATIVE_SHOPPING_CLICKS', unit: 'INDEX_0_100', provider,
        api_version: request.url.includes('ntruss') ? 'HUB-v1' : 'DataLab-v1', retrieved_at: retrievedAt,
        source_period: { start: view.start, end: view.end }, source_identifier: request.url,
        raw_snapshot_reference: rawId, normalization_scope: scope, region: 'KR', points: selected,
        collection: { mode: 'OFFICIAL_API', segment, role: view.role, years_ago: view.years, as_of: asOf } })];
    }) : [];
    return { keyword, segment, snapshots, status: snapshots.length ? 'OBSERVED' : 'INSUFFICIENT_DATA' };
  });
}
const xmlText = value => value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&(?:amp|lt|gt|quot|apos);/g, entity => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" })[entity]).replace(/&#(x[0-9a-f]+|\d+);/gi, (_, number) => { const value = number[0].toLowerCase() === 'x' ? parseInt(number.slice(1), 16) : Number(number); return value <= 0x10ffff ? String.fromCodePoint(value) : ''; }).trim();
export function xmlTag(xml, name) { return xmlText(xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`))?.[1] || ''); }
export function parseGoogleRss(xml) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml) || !/<rss\b/.test(xml) || !/<channel>/.test(xml)) throw new SourceError('INVALID_RSS');
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, item]) => {
    const title = xmlTag(item, 'title'); const publication = xmlTag(item, 'pubDate');
    if (!title || title.length > 300 || !Number.isFinite(Date.parse(publication))) throw new SourceError('INVALID_RSS');
    return { title, published_at: new Date(publication).toISOString(), approximate_traffic_label: xmlTag(item, 'ht:approx_traffic'),
      source_url: 'https://trends.google.com/trending/rss?geo=KR', region: 'KR', audience: 'ALL', unit: 'PROVIDER_APPROXIMATE_TRAFFIC_LABEL',
      fashion_match: trendTopics.some(t => title.replace(/\s/g, '').includes(t.keyword.replace(/\s/g, ''))),
      limitation: '근사 트래픽 표기를 원문으로 보관. 정확한 검색량이나 Segment별 지수로 변환하지 않습니다.' };
  });
}
export function createTrendSources({ env = process.env, fetcher = fetch } = {}) {
  return {
    configuration: () => sourceConfiguration(env),
    async collectGoogle() {
      const url = 'https://trends.google.com/trending/rss?geo=KR';
      const payload = await requestText(fetcher, url); const retrievedAt = new Date().toISOString();
      return { raw: { id: randomUUID(), provider: 'GOOGLE_TRENDS_RSS', retrieved_at: retrievedAt, request: { url }, payload }, observations: parseGoogleRss(payload) };
    },
    async collectNaver(provider, segment, topics, asOf, windowDays) {
      if (!sourceConfiguration(env).find(s => s.provider === provider)?.configured) throw new SourceError('NOT_CONFIGURED');
      const request = naverRequest(provider, segment, topics, asOf, env);
      const payload = await requestText(fetcher, request.url, { method: 'POST', headers: request.headers, body: JSON.stringify(request.body) });
      let response; try { response = JSON.parse(payload); } catch { throw new SourceError('INVALID_RESPONSE'); }
      const raw = { id: randomUUID(), provider, retrieved_at: new Date().toISOString(), request: { url: request.url, body: request.body, segment }, payload };
      return { raw, records: naverSnapshots(response, request, { provider, segment, retrievedAt: raw.retrieved_at, rawId: raw.id, windowDays }) };
    },
  };
}
