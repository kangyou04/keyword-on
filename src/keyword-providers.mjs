import { createHmac } from 'node:crypto';

export class ProviderError extends Error {
  constructor(provider, status, message) { super(message); this.provider = provider; this.status = status; }
}
export function signature(timestamp, method, path, secret) {
  return createHmac('sha256', secret).update(`${timestamp}.${method}.${path}`).digest('base64');
}
export function metric(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string' && value.trim().startsWith('<')) return value.trim();
  const number = Number(value); return Number.isFinite(number) ? number : null;
}
export function normalizeRow(item) {
  const pcSearch = metric(item.monthlyPcQcCnt), mobileSearch = metric(item.monthlyMobileQcCnt);
  return { keyword: item.relKeyword, pcSearch, mobileSearch,
    totalSearch: typeof pcSearch === 'number' && typeof mobileSearch === 'number' ? pcSearch + mobileSearch : pcSearch !== null && mobileSearch !== null ? `${pcSearch} + ${mobileSearch}` : null,
    pcClicks: metric(item.monthlyAvePcClkCnt), mobileClicks: metric(item.monthlyAveMobileClkCnt),
    adCompetition: item.compIdx ?? null, adDepth: metric(item.plAvgDepth), blogCount: null, demandRatio: null, status: 'not_queried' };
}
export function createProviders({ fetchImpl = globalThis.fetch, timeoutMs = 25000 } = {}) {
  async function request(provider, url, options) {
    let response;
    try { response = await fetchImpl(url, { ...options, signal: AbortSignal.timeout(timeoutMs) }); }
    catch { throw new ProviderError(provider, 502, `${provider}: 연결이 지연되거나 네트워크 요청이 실패했습니다.`); }
    if (!response.ok) {
      const detail = { 400: '요청 조건 또는 API 사용 권한을 확인해 주세요.', 401: '인증 정보가 올바르지 않습니다.', 403: '계정 권한·API 활성화·IP 제한을 확인해 주세요.', 429: '호출 한도에 도달했습니다. 잠시 후 다시 시도해 주세요.' };
      throw new ProviderError(provider, response.status, `${provider} HTTP ${response.status}: ${detail[response.status] ?? '제공자가 요청을 처리하지 못했습니다.'}`);
    }
    try { return await response.json(); } catch { throw new ProviderError(provider, 502, `${provider}: JSON 응답을 읽을 수 없습니다.`); }
  }
  function searchad(credentials, method, path, body, params) {
    const timestamp = String(Date.now());
    const url = new URL(path, 'https://api.searchad.naver.com');
    for (const [key, value] of Object.entries(params ?? {})) url.searchParams.set(key, value);
    return request('searchad', url, { method, headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Timestamp': timestamp, 'X-API-KEY': credentials.apiKey, ...(credentials.customerId ? { 'X-Customer': credentials.customerId } : {}), 'X-Signature': signature(timestamp, method, path, credentials.secretKey) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  }
  const naverHeaders = (credentials, post = false) => ({ ...(credentials.mode === 'HUB' ? { 'X-NCP-APIGW-API-KEY-ID': credentials.clientId, 'X-NCP-APIGW-API-KEY': credentials.clientSecret } : { 'X-Naver-Client-Id': credentials.clientId, 'X-Naver-Client-Secret': credentials.clientSecret }), ...(post ? { 'Content-Type': 'application/json' } : {}) });
  return {
    async accounts(credentials) {
      const data = await searchad(credentials, 'GET', '/ad-accounts', null, { size: '1000' });
      const content = Array.isArray(data.content) ? data.content : [];
      return content.filter(item => item.adAccount?.masterCustomerId).map(item => ({ customerId: String(item.adAccount.masterCustomerId), name: String(item.adAccount.name ?? item.adAccount.adAccountName ?? item.adAccountNo ?? '검색광고 계정') }));
    },
    async keywords(credentials, keyword) {
      const data = await searchad(credentials, 'GET', '/keywordstool', null, { hintKeywords: keyword.replace(/\s+/g, ''), showDetail: '1' });
      if (!Array.isArray(data.keywordList)) throw new ProviderError('searchad', 502, 'searchad: 키워드 목록이 없는 응답입니다.');
      return data.keywordList.slice(0, 1000).map(normalizeRow);
    },
    async blog(credentials, keyword) {
      const url = new URL(credentials.mode === 'HUB' ? 'https://naverapihub.apigw.ntruss.com/search/v1/blog' : 'https://openapi.naver.com/v1/search/blog.json'); url.searchParams.set('query', keyword); url.searchParams.set('display', '1');
      const data = await request('naver', url, { headers: naverHeaders(credentials) });
      return metric(data.total);
    },
    async blogResults(credentials, keyword) {
      const url=new URL(credentials.mode==='HUB'?'https://naverapihub.apigw.ntruss.com/search/v1/blog':'https://openapi.naver.com/v1/search/blog.json');
      url.searchParams.set('query',keyword);url.searchParams.set('display','100');url.searchParams.set('start','1');url.searchParams.set('sort','sim');
      const data=await request('naver',url,{headers:naverHeaders(credentials)});
      if(!Array.isArray(data.items)||data.items.length>100||data.items.some(item=>typeof item?.link!=='string'))throw new ProviderError('naver',502,'블로그 검색 결과 형식이 올바르지 않습니다.');
      return {items:data.items.map(item=>({link:item.link}))};
    },
    async trend(credentials, keyword, options = {}) {
      const end = new Date(), start = new Date(end); start.setUTCFullYear(start.getUTCFullYear() - 1);
      const date = value => value.toISOString().slice(0, 10);
      const data = await request('naver', credentials.mode === 'HUB' ? 'https://naverapihub.apigw.ntruss.com/search-trend/v1/search' : 'https://openapi.naver.com/v1/datalab/search', { method: 'POST', headers: naverHeaders(credentials, true), body: JSON.stringify({ startDate: options.startDate || date(start), endDate: options.endDate || date(end), timeUnit: options.timeUnit || 'month', ...(options.device ? { device: options.device } : {}), keywordGroups: [keyword, options.compareKeyword].filter(Boolean).map(value => ({ groupName: value, keywords: [value] })) }) });
      if (!Array.isArray(data.results) || (data.results[0] && !Array.isArray(data.results[0].data))) throw new ProviderError('naver', 502, 'naver: 추이 응답 구조를 확인할 수 없습니다.');
      const series = data.results.map(item => ({ keyword: item.title, data: (item.data ?? []).map(value => ({ period: value.period, ratio: metric(value.ratio) })) }));
      const trend = series[0]?.data ?? []; trend.series = series; return trend;
    },
    async bids(credentials, keyword) {
      const result = {};
      for (const device of ['PC', 'MOBILE']) {
        const data = await searchad(credentials, 'POST', '/estimate/average-position-bid/keyword', { device, items: Array.from({ length: 5 }, (_, index) => ({ key: keyword, position: index + 1 })) });
        result[device.toLowerCase()] = (data.estimate ?? []).map(item => ({ position: item.position, bid: metric(item.bid) }));
      }
      return result;
    }
  };
}

export function parseKeywordCsv(csv) {
  if (typeof csv !== 'string') throw new Error('CSV 텍스트가 필요합니다.');
  csv = csv.replace(/^\uFEFF/, '');
  let headerQuoted = false, tabs = 0, commas = 0;
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i];
    if (c === '"') { if (headerQuoted && csv[i + 1] === '"') i++; else headerQuoted = !headerQuoted; }
    else if (!headerQuoted) { if (c === '\n' || c === '\r') break; if (c === '\t') tabs++; if (c === ',') commas++; }
  }
  const delimiter = tabs > commas ? '\t' : ',';
  const table = []; let row = [], cell = '', quoted = false;
  for (let index = 0; index < csv.length; index++) {
    const char = csv[index];
    if (quoted) {
      if (char === '"' && csv[index + 1] === '"') { cell += '"'; index++; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell === '') quoted = true;
    else if (char === delimiter) { row.push(cell); cell = ''; }
    else if (char === '\n' || char === '\r') { row.push(cell); table.push(row); row = []; cell = ''; if (char === '\r' && csv[index + 1] === '\n') index++; }
    else cell += char;
  }
  if (quoted) throw new Error('닫히지 않은 따옴표가 있습니다. CSV 형식을 확인해 주세요.');
  if (cell || row.length) { row.push(cell); table.push(row); }
  const nonempty = table.filter(item => item.some(value => value.trim()));
  if (!nonempty.length) throw new Error('CSV가 비어 있습니다.');
  const normalize = value => value.replace(/^\uFEFF/, '').trim().toLowerCase().replace(/[\s_()/·]/g, '');
  const aliases = {
    keyword: ['키워드','keyword','검색어','relKeyword','연관키워드'],
    pcSearch: ['PC 검색량','pcSearch','monthlyPcQcCnt','PC검색수','조회(PC)','PC조회','월간PC검색량'],
    mobileSearch: ['모바일 검색량','mobileSearch','moSearch','monthlyMobileQcCnt','모바일검색수','조회(MO)','MO조회','월간모바일검색량'],
    totalSearch: ['합계','검색량 합계','totalSearch','총검색량','월간검색량','조회합계'],
    blogCount: ['블로그 문서 수','블로그 검색 결과 수','blogCount','blogPosts','문서수','블로그글수'],
    adCompetition: ['광고 경쟁','adCompetition','compIdx','경쟁정도'],
    pcClicks: ['PC 광고 평균 클릭','pcClicks','pcClick','monthlyAvePcClkCnt','클릭(PC)'],
    mobileClicks: ['모바일 광고 평균 클릭','mobileClicks','moClick','monthlyAveMobileClkCnt','클릭(MO)']
  };
  const headers = nonempty.shift().map(normalize), columns = {};
  for (const [field, names] of Object.entries(aliases)) columns[field] = headers.findIndex(header => names.map(normalize).includes(header));
  if (columns.keyword < 0) throw new Error('필수 키워드 헤더가 없습니다. 첫 행에 키워드 또는 keyword 열을 넣어 주세요.');
  if (!nonempty.length) throw new Error('가져올 데이터가 0행입니다.');
  if (nonempty.length > 1000) throw new Error('CSV는 한 번에 1000행까지 가져올 수 있습니다.');
  const warnings = [], rows = nonempty.map((values, index) => {
    const get = field => columns[field] < 0 ? null : values[columns[field]]?.trim() ?? null;
    const keyword = get('keyword');
    if (!keyword || keyword.length > 100) throw new Error(`${index + 2}행 키워드는 1~100자여야 합니다.`);
    const numeric = field => {
      const raw = get(field); if (!raw || ['미조회','null','N/A','-'].includes(raw)) return null;
      const cleaned = raw.replace(/,/g, '');
      const isCount = ['pcSearch','mobileSearch','totalSearch','blogCount'].includes(field);
      const invalidRange = cleaned.startsWith('<') && !/^<\s*\d+(?:\s*\+\s*(?:<\s*)?\d+)?$/.test(cleaned);
      const value = invalidRange ? null : metric(cleaned);
      if (value === null || (typeof value === 'number' && (value < 0 || (isCount && !Number.isInteger(value))))) { warnings.push('일부 숫자 열이 유효하지 않거나 음수여서 미조회로 남겼습니다.'); return null; }
      return value;
    };
    const pcSearch = numeric('pcSearch'), mobileSearch = numeric('mobileSearch');
    let totalSearch = numeric('totalSearch');
    if (totalSearch === null && pcSearch !== null && mobileSearch !== null) totalSearch = typeof pcSearch === 'number' && typeof mobileSearch === 'number' ? pcSearch + mobileSearch : `${pcSearch} + ${mobileSearch}`;
    if (typeof totalSearch === 'number' && typeof pcSearch === 'number' && typeof mobileSearch === 'number' && totalSearch !== pcSearch + mobileSearch) warnings.push('일부 행의 합계가 PC+모바일과 다릅니다. CSV 원본 합계를 보존했습니다.');
    const blogCount = numeric('blogCount');
    return { keyword, pcSearch, mobileSearch, totalSearch, blogCount, pcClicks: numeric('pcClicks'), mobileClicks: numeric('mobileClicks'), adCompetition: get('adCompetition'), demandRatio: typeof totalSearch === 'number' && typeof blogCount === 'number' && blogCount > 0 ? totalSearch / blogCount : null, status: blogCount === null ? 'not_queried' : 'imported' };
  });
  return { rows, warnings: [...new Set(warnings)] };
}
