import {listBlogPosts} from './keyword-blog-list.mjs';
import {relatedKeywords} from './keyword-related.mjs';
import http from 'node:http';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { resolve, dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, createHash, createCipheriv, createDecipheriv } from 'node:crypto';
import { createProviders, ProviderError, parseKeywordCsv, normalizeRow } from './keyword-providers.mjs';
import { createRecommendations } from './keyword-recommendations.mjs';
import { createProtection } from './keyword-protection.mjs';
import { createFeedback } from './keyword-feedback.mjs';
import { diagnoseBlog } from './keyword-blog.mjs';
import {checkBlogExposure,checkPostRank} from './keyword-blog-exposure.mjs';
import {checkScreenRank} from './keyword-screen-rank.mjs';
import {compareBlogPosts} from './keyword-blog-comparison.mjs';
import { getRisingKeywords } from './keyword-trends.mjs';
import { launchAdvisorBrowser } from './keyword-advisor-browser.mjs';
import { createAdvisorCollector } from './keyword-advisor-collector.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const emptySettings = () => ({ searchad: {}, naver: {}, verified: {} });
export async function createKeywordServer({ dataDir = resolve(root, '../data/keyword'), webRoot = join(root, 'keyword-web'), providers = createProviders(), blogDiagnoser = diagnoseBlog, risingProvider = getRisingKeywords, advisorFactory = createAdvisorCollector, advisorLauncher = launchAdvisorBrowser, protectionOptions = {}, recommendationOptions = {} } = {}) {
  await mkdir(dataDir, { recursive: true });
  const protection = await createProtection(dataDir, protectionOptions);
  const feedback = await createFeedback(dataDir);
  const rawProviders = providers;
  providers = Object.fromEntries(Object.entries(rawProviders).map(([name, method]) => [name, async (...args) => { await protection.reserve(name==='blogResults'?'blog':['blog','trend'].includes(name) ? name : 'searchad', name === 'bids' ? 2 : 1); return method(...args); }]));
  let key;
  try { key = await readFile(join(dataDir, 'local.key')); } catch (error) { if (error.code !== 'ENOENT') throw error; key = randomBytes(32); await writeFile(join(dataDir, 'local.key'), key, { mode: 0o600, flag: 'wx' }); }
  let settings = emptySettings(), history = [];
  try {
    const saved = JSON.parse(await readFile(join(dataDir, 'settings.enc'), 'utf8'));
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(saved.iv, 'hex')); decipher.setAuthTag(Buffer.from(saved.tag, 'hex'));
    settings = JSON.parse(Buffer.concat([decipher.update(Buffer.from(saved.data, 'hex')), decipher.final()]).toString());
  } catch (error) { if (error.code !== 'ENOENT') throw new Error('키워드 설정 파일을 복호화할 수 없습니다. 기존 파일을 보존하고 실행을 중단합니다.'); }
  settings.naver.clientId ||= process.env.NAVER_CLIENT_ID || '';
  settings.naver.clientSecret ||= process.env.NAVER_CLIENT_SECRET || '';
  settings.naver.mode ||= ['HUB', 'DEVELOPERS'].includes(process.env.NAVER_API_MODE) ? process.env.NAVER_API_MODE : 'DEVELOPERS';
  try { history = JSON.parse(await readFile(join(dataDir, 'history.json'), 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw new Error('키워드 이력 파일을 읽을 수 없습니다. 기존 파일을 보존합니다.'); }
  for (const item of [...history].reverse()) if (item.result?.source === 'live' && !protection.cached(item.keyword,item.options)) await protection.remember(item);
  const configured = provider => (provider === 'searchad' ? ['apiKey', 'secretKey', 'customerId'] : ['clientId', 'clientSecret']).every(field => Boolean(settings[provider]?.[field]));
  const status = () => ({ credentials: Object.fromEntries(['searchad', 'naver'].map(provider => [provider, { configured: configured(provider), verified: Boolean(settings.verified?.[provider]), ...(provider === 'naver' ? { mode: settings.naver.mode } : {}), capabilities: provider === 'naver' ? (settings.capabilities ?? { blog: false, trend: false }) : undefined }])), storage: '로컬 AES-256-GCM 암호화 저장. 복호화 키도 이 컴퓨터에 있으므로 Windows 계정과 디스크 접근 권한으로 보호해야 합니다.' });
  let settingsWrite = Promise.resolve();
  function saveSettings() { const snapshot = JSON.stringify(settings); settingsWrite = settingsWrite.catch(() => {}).then(() => writeSettings(snapshot)); return settingsWrite; }
  async function writeSettings(snapshot) {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv);
    const data = Buffer.concat([cipher.update(snapshot), cipher.final()]);
    await writeFile(join(dataDir, 'settings.enc.tmp'), JSON.stringify({ iv: iv.toString('hex'), tag: cipher.getAuthTag().toString('hex'), data: data.toString('hex') }), { mode: 0o600 });
    await rename(join(dataDir, 'settings.enc.tmp'), join(dataDir, 'settings.enc'));
  }
  let historyWrite=Promise.resolve();
  function saveHistory(){const snapshot=JSON.stringify(history);historyWrite=historyWrite.catch(()=>{}).then(async()=>{await writeFile(join(dataDir,'history.json.tmp'),snapshot,{mode:0o600});await rename(join(dataDir,'history.json.tmp'),join(dataDir,'history.json'));});return historyWrite;}
  async function rememberHistory(keyword,options,result,ownerId){const previous=history.find(item=>item.ownerId===ownerId&&item.keyword===keyword&&JSON.stringify(item.options)===JSON.stringify(options));const item={id:previous?.id||randomBytes(12).toString('hex'),keyword,fetchedAt:result.fetchedAt,options,result,ownerId};let own=0;history=[item,...history.filter(old=>old.id!==item.id)].filter(old=>old.ownerId!==ownerId||++own<=100).slice(0,5000);await saveHistory();}

  let busy = false;
  let risingCache = null, risingPending = null, blogPending = false;
  const blogCache = new Map();
  let exposureEntries={};try{exposureEntries=JSON.parse(await readFile(join(dataDir,'exposure-cache.json'),'utf8'));}catch{}
  const exposureCache={get:async key=>exposureEntries[key]||null,set:async(key,value)=>{exposureEntries[key]=value;exposureEntries=Object.fromEntries(Object.entries(exposureEntries).filter(([,item])=>Date.now()-item.at<30*86400000).slice(-500));await writeFile(join(dataDir,'exposure-cache.json.tmp'),JSON.stringify(exposureEntries));await rename(join(dataDir,'exposure-cache.json.tmp'),join(dataDir,'exposure-cache.json'));}};
  let advisor = null, advisorStarting = null, advisorProblem = '';
  const advisorStatus = () => {
    const value = advisor?.getStatus() ?? { state: 'stopped', message: advisorProblem || '자동 수집 연결 전입니다.', rowCount: 0 };
    return { ...value, state: value.state === 'needsLogin' ? 'needs_login' : value.state, enabled: settings.advisorAuto === true };
  };
  async function connectAdvisor() {
    if (advisorStarting) return advisorStarting;
    advisorStarting = (async () => {
      advisorProblem = '';
      if (!advisor) {
        const cdpEndpoint = await advisorLauncher(join(dataDir, 'naver-browser-profile'));
        advisor = advisorFactory({ cdpEndpoint, dataDir, intervalMs: 1800000 });
      }
      await advisor.start();
    })().catch(error => { advisorProblem = '전용 브라우저 연결에 실패했습니다. Chrome 창과 로그인 상태를 확인해 주세요.'; throw error; }).finally(() => { advisorStarting = null; });
    return advisorStarting;
  }
  const recommendations = await createRecommendations({ dataDir, providers, credentials:()=>({searchad:configured('searchad')?structuredClone(settings.searchad):null,naver:configured('naver')&&settings.capabilities?.blog!==false?structuredClone(settings.naver):null}), entries:()=>protection.entries(), candidates:async()=>{try{const data=JSON.parse(await readFile(join(dataDir,'advisor-live.json'),'utf8'));return (data.rows||[]).filter(row=>row.topic).sort((a,b)=>a.rank-b.rank);}catch{return []; }}, ...recommendationOptions });
  let recommendationTimer, recommendationStartup;
  const updateRecommendations=async()=>{if(busy)return;busy=true;try{await recommendations.tick();}catch{}finally{busy=false;}};
  const server = http.createServer(async (req, res) => {
    const json = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(body)); };
    try {
      const host = req.headers.host ?? '';
      if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) return json(403, { error: 'host', message: '로컬 호스트만 허용합니다.' });
      if (req.headers.origin && ![`http://${host}`].includes(req.headers.origin)) return json(403, { error: 'origin', message: '다른 사이트에서의 요청은 허용하지 않습니다.' });
      if (req.headers['sec-fetch-site'] === 'cross-site') return json(403, { error: 'origin', message: '다른 사이트에서의 요청은 허용하지 않습니다.' });
      const url = new URL(req.url, `http://${host}`);
      let visitor=/(?:^|;\s*)keyword_visitor=([A-Za-z0-9_-]{43})(?:;|$)/.exec(req.headers.cookie||'')?.[1];
      if(!visitor){visitor=randomBytes(32).toString('base64url');res.appendHeader('Set-Cookie',`keyword_visitor=${visitor}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000`);}
      const ownerId=createHash('sha256').update(visitor).digest('hex');
      let body = {};
      if (['POST', 'PUT', 'DELETE'].includes(req.method)) {
        if (req.method !== 'DELETE' && !String(req.headers['content-type'] ?? '').startsWith('application/json')) return json(415, { error: 'content_type', message: 'JSON 형식으로 요청해 주세요.' });
        const chunks = []; let bytes = 0;
        for await (const chunk of req) { bytes += chunk.length; if (bytes > (['/api/import','/api/import/preview'].includes(url.pathname) ? 1100000 : 16384)) return json(413, { error: 'body_limit', message: '요청이 너무 큽니다.' }); chunks.push(chunk); }
        const raw = Buffer.concat(chunks).toString('utf8');
        if (raw) { try { body = JSON.parse(raw); } catch { return json(400, { error: 'json', message: '올바른 JSON이 아닙니다.' }); } }
        if (!body || typeof body !== 'object' || Array.isArray(body)) return json(400, { error: 'json', message: 'JSON 객체 형식으로 요청해 주세요.' });
      }
      if (url.pathname === '/api/admin/session' && req.method === 'GET') return json(200, { authenticated: protection.authorized(req) });
      if (url.pathname === '/api/admin/login' && req.method === 'POST') {
        const token = protection.login(req, body.password);
        if (!token) return json(401, { message: '관리자 인증에 실패했습니다. 반복 실패 시 10분 후 다시 시도하세요.' });
        res.appendHeader('Set-Cookie', `keyword_admin=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=3600`);
        return json(200, { authenticated: true });
      }
      if (url.pathname === '/api/admin/logout' && req.method === 'POST') { protection.logout(req); res.appendHeader('Set-Cookie', 'keyword_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'); return json(200, { ok: true }); }
      const administrative = url.pathname === '/api/settings' || url.pathname.startsWith('/api/connections/') || url.pathname === '/api/admin/usage' || (url.pathname.startsWith('/api/advisor/') && req.method !== 'GET') || url.pathname.startsWith('/api/import');
      if (administrative && !protection.authorized(req)) return json(401, { error: 'admin', message: '관리자 로그인이 필요합니다.' });
      if (url.pathname === '/api/admin/usage' && req.method === 'GET') return json(200, protection.usage());
      if (url.pathname === '/api/feedback' && req.method === 'GET') {
        if (!protection.authorized(req)) return json(401, { message: '관리자만 접수 내용을 볼 수 있습니다.' });
        return json(200, { items: feedback.list() });
      }
      if (url.pathname === '/api/feedback' && req.method === 'POST') {
        try { return json(201, await feedback.submit(body, req.socket.remoteAddress)); }
        catch(error) { if ([400,429,503].includes(error.status)) return json(error.status, { message: error.message }); throw error; }
      }
      if (url.pathname === '/api/recommendations' && req.method === 'GET') return json(200, recommendations.snapshot());
      if (url.pathname === '/api/status' && req.method === 'GET') return json(200, status());
      if (url.pathname === '/api/advisor/status' && req.method === 'GET') return json(200, advisorStarting ? { ...advisorStatus(), state: 'connecting', message: '전용 브라우저와 수집기를 연결하고 있습니다.' } : advisorStatus());
      if (url.pathname === '/api/advisor/data' && req.method === 'GET') {
        let main;try{main=JSON.parse(await readFile(join(dataDir,'advisor-main.json'),'utf8'));}catch{}
        if (advisor) return json(200, {...await advisor.getData(),...(main?{main}:{})});
        try { const value = JSON.parse(await readFile(join(dataDir, 'advisor-live.json'), 'utf8')); return json(200, { ...value, ...(main?{main}:{}), stale: true, message: '마지막 성공 자료입니다. 자동 수집 상태를 확인하세요.' }); }
        catch { return json(200, { rows: [], source: 'NAVER Creator Advisor', message: '아직 실제 통신으로 수집한 자료가 없습니다.' }); }
      }
      if (url.pathname === '/api/advisor/start' && req.method === 'POST') {
        settings.advisorAuto = true; await saveSettings();
        try { await connectAdvisor(); return json(200, advisorStatus()); }
        catch { return json(502, { ...advisorStatus(), message: advisorProblem }); }
      }
      if (url.pathname === '/api/advisor/collect' && req.method === 'POST') {
        if (!advisor || advisorStarting) return json(409, { message: '먼저 자동 수집을 연결해 주세요.' });
        await advisor.collectNow(); return json(200, advisorStatus());
      }
      if (url.pathname === '/api/advisor/stop' && req.method === 'POST') {
        if (advisorStarting) return json(409, { message: '연결이 끝난 뒤 수집을 정지해 주세요.' });
        settings.advisorAuto = false; await saveSettings();
        if (advisor) await advisor.stop();
        return json(200, advisorStatus());
      }
      if (url.pathname === '/api/rising' && req.method === 'GET') {
        if (risingCache && Date.now() - risingCache.at < 300000) return json(200, { ...risingCache.value, cached: true });
        try {
          risingPending ||= risingProvider().then(value => { risingCache = { at: Date.now(), value }; return value; }).finally(() => { risingPending = null; });
          return json(200, await risingPending);
        } catch {
          if (risingCache) return json(200, { ...risingCache.value, stale: true, message: '갱신에 실패했습니다. 마지막 수집 자료입니다.' });
          return json(502, { error: 'rising', message: '인기 검색어를 수집하지 못했습니다. 잠시 후 다시 시도해 주세요.' });
        }
      }
      if(url.pathname==='/api/related-search'&&req.method==='POST'){
        if(blogPending)return json(429,{message:'다른 조회를 처리 중입니다.'});blogPending=true;
        try{return json(200,await relatedKeywords(body.keyword,{cache:exposureCache,admit:()=>protection.admit(req),reserve:()=>protection.reserve('screen')}));}finally{blogPending=false;}
      }
      if(url.pathname==='/api/blog-comparison'&&req.method==='POST'){
        if(blogPending)return json(429,{message:'다른 조회를 처리 중입니다.'});blogPending=true;
        try{return json(200,await compareBlogPosts(body.keyword,{postUrl:body.postUrl,cache:exposureCache,admit:()=>protection.admit(req),reserve:()=>protection.reserve('screen')}));}finally{blogPending=false;}
      }
      if(url.pathname==='/api/blog-screen-rank'&&req.method==='POST'){
        if(typeof body.url!=='string'||body.url.length>500)return json(400,{message:'글 주소를 확인해 주세요.'});
        if(blogPending)return json(429,{message:'다른 조회를 처리 중입니다.'});blogPending=true;
        try{return json(200,await checkScreenRank(body.url,body.keyword,{cache:exposureCache,admit:()=>protection.admit(req),reserve:()=>protection.reserve('screen')}));}finally{blogPending=false;}
      }
      if(url.pathname==='/api/blog-rank'&&req.method==='POST'){
        if(typeof body.url!=='string'||body.url.length>500)return json(400,{message:'블로그 글 주소를 확인해 주세요.'});
        if(blogPending)return json(429,{message:'다른 블로그를 확인 중입니다.'});blogPending=true;
        try{return json(200,await checkPostRank(body.url,body.keyword,{cache:exposureCache,admit:()=>protection.admit(req),search:query=>{if(!configured('naver'))throw Object.assign(new Error('API 미연결'),{status:503});return providers.blogResults(settings.naver,query);}}));}finally{blogPending=false;}
      }
      if(url.pathname==='/api/blog-exposure'&&req.method==='POST'){
        if(typeof body.url!=='string'||body.url.length>500)return json(400,{message:'블로그 주소를 확인해 주세요.'});
        if(blogPending)return json(429,{message:'다른 블로그를 확인 중입니다.'});blogPending=true;
        try{return json(200,await checkBlogExposure(body.url,{offset:body.offset??0,cache:exposureCache,diagnose:blogDiagnoser,list:blogDiagnoser===diagnoseBlog?listBlogPosts:undefined,admit:()=>protection.admit(req),search:query=>{if(!configured('naver'))throw Object.assign(new Error('API 미연결'),{status:503});return providers.blogResults(settings.naver,query);}}));}finally{blogPending=false;}
      }
      if (url.pathname === '/api/blog-diagnose' && req.method === 'POST') {
        if (typeof body.url !== 'string' || body.url.length > 500) return json(400, { error: 'blog_url', message: '네이버 블로그 주소를 입력해 주세요.' });
        const input = body.url.trim();
        const cached = blogCache.get(input);
        if (cached && Date.now() - cached.at < 600000) return json(200, { ...cached.value, cached: true });
        if (blogPending) return json(429, { error: 'busy', message: '다른 블로그를 진단하고 있습니다. 완료 후 다시 시도해 주세요.' });
        try { await protection.admit(req); } catch(error) { return cached ? json(200, {...cached.value, stale:true}) : json(429,{message:error.message}); }
        if (blogPending) return json(429, { error: 'busy', message: '다른 블로그를 진단하고 있습니다. 완료 후 다시 시도해 주세요.' });
        blogPending = true;
        try {
          const value = await blogDiagnoser(input);
          blogCache.set(input, { at: Date.now(), value });
          if (blogCache.size > 20) blogCache.delete(blogCache.keys().next().value);
          return json(200, value);
        } catch (error) {
          return json(error.status === 400 ? 400 : 502, { error: 'blog', message: error.status === 400 ? error.message : '공개 블로그 자료를 수집하지 못했습니다. 주소와 공개 RSS 제공 여부를 확인해 주세요.' });
        } finally { blogPending = false; }
      }
      if (url.pathname === '/api/settings' && req.method === 'PUT') {
        if (busy) return json(409, { error: 'busy', message: '검색이 완료된 후 설정을 변경해 주세요.' });
        if (body.naver?.mode !== undefined && !['HUB', 'DEVELOPERS'].includes(body.naver.mode)) return json(400, { error: 'setting', message: '네이버 API 연결 방식을 확인해 주세요.' });
        if (body.naver?.mode && body.naver.mode !== settings.naver.mode) { settings.naver.mode = body.naver.mode; settings.verified.naver = false; settings.capabilities = { blog: false, trend: false }; }
        for (const provider of ['searchad', 'naver']) {
          const fields = provider === 'searchad' ? ['apiKey', 'secretKey', 'customerId'] : ['clientId', 'clientSecret'];
          for (const field of fields) if (typeof body[provider]?.[field] === 'string' && body[provider][field].trim()) {
            if (body[provider][field].length > 2048) return json(400, { error: 'setting', message: '인증 값이 너무 깁니다.' });
            settings[provider][field] = body[provider][field].trim(); settings.verified[provider] = false; if (provider === 'naver') settings.capabilities = { blog: false, trend: false };
          }
        }
        await saveSettings(); return json(200, status());
      }
      if (url.pathname === '/api/connections/accounts' && req.method === 'POST') {
        if (!settings.searchad.apiKey || !settings.searchad.secretKey) return json(400, { error: 'credentials', message: 'API License와 Secret Key를 먼저 저장해 주세요.' });
        const items = await providers.accounts(settings.searchad);
        return json(200, { items, message: items.length ? '계정을 선택해 Customer ID를 저장해 주세요.' : '직접 소속 계정 조회 결과가 없습니다. 관리계정 권한 또는 기존 CUSTOMER_ID를 확인해 주세요.' });
      }
      if (url.pathname === '/api/connections/test' && req.method === 'POST') {
        const provider = body.provider;
        if (!['searchad', 'naver'].includes(provider)) return json(400, { error: 'provider', message: '제공자를 선택해 주세요.' });
        if (!configured(provider)) return json(400, { error: 'credentials', message: '인증 정보를 먼저 모두 저장해 주세요.' });
        settings.verified[provider] = false;
        try { if (provider === 'searchad') await providers.keywords(settings.searchad, '커피'); else { settings.capabilities = { blog: false, trend: false }; let failed; for (const capability of ['blog', 'trend']) { try { await providers[capability](settings.naver, '커피'); settings.capabilities[capability] = true; } catch (error) { failed ??= error; } } if (failed) throw failed; } }
        catch (error) { await saveSettings(); throw error; }
        settings.verified[provider] = true; await saveSettings(); return json(200, { ...status(), message: '실제 API 연결을 확인했습니다.' });
      }
      if (url.pathname === '/api/history' && req.method === 'GET') return json(200, { items: history.filter(item=>item.ownerId===ownerId||protection.authorized(req)).map(({ownerId,...item})=>item) });
      if (url.pathname.startsWith('/api/history/') && req.method === 'DELETE') { const id=decodeURIComponent(url.pathname.slice(13));const item=history.find(item=>item.id===id);if(!item||!(item.ownerId===ownerId||protection.authorized(req)))return json(404,{message:'삭제할 본인 기록을 찾을 수 없습니다.'});history=history.filter(item=>item.id!==id);await saveHistory();return json(200,{ok:true}); }
      if (['/api/import','/api/import/preview'].includes(url.pathname) && req.method === 'POST') {
        if (busy) return json(409, { error: 'busy', message: '다른 작업이 완료된 후 가져와 주세요.' });
        if (typeof body.csv !== 'string' || Buffer.byteLength(body.csv) > 524288) return json(400, { error: 'csv', message: 'CSV 파일은 UTF-8 기준 512KB 이하여야 합니다.' });
        let parsed; try { parsed = parseKeywordCsv(body.csv); } catch (error) { return json(400, { error: 'csv', message: error.message }); }
        if (url.pathname.endsWith('/preview')) return json(200, { rows: parsed.rows.slice(0, 5), rowCount: parsed.rows.length, warnings: parsed.warnings });
        busy = true;
        try {
          const importedAt = new Date().toISOString();
          const filename = typeof body.filename === 'string' ? body.filename.split(/[\\/]/).pop().slice(0, 200) : '키워드.csv';
          const result = { keyword: parsed.rows[0].keyword, rows: parsed.rows, trend: [], trendSeries: [], warnings: ['사용자가 가져온 CSV 자료입니다. 가져온 시각은 원본 통계 측정 시각이 아니며 API로 수치를 검증하지 않았습니다.', ...parsed.warnings], fetchedAt: importedAt, importedAt, filename, source: 'import' };
          await rememberHistory(result.keyword,undefined,result,ownerId); return json(200, result);
        } finally { busy = false; }
      }
      if (url.pathname === '/api/analyze' && req.method === 'POST') {
        const keyword = typeof body.keyword === 'string' ? body.keyword.trim() : '';
        if (!keyword || keyword.length > 100 || /[\u0000-\u001f]/.test(keyword)) return json(400, { error: 'keyword', message: '키워드를 1~100자로 입력해 주세요.' });
        if (!configured('searchad') && !configured('naver')) return json(400, { error: 'credentials', message: '설정에서 네이버 API 연결 정보를 저장해 주세요.' });
        const trendOptions = {};
        if (body.trendOptions !== undefined) {
          const incoming = body.trendOptions;
          if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) return json(400, { error: 'trend', message: '추이 조건이 올바르지 않습니다.' });
          for (const name of ['startDate', 'endDate']) if (incoming[name]) { const value = incoming[name]; if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0,10) !== value || value < '2016-01-01' || value > new Date().toISOString().slice(0,10)) return json(400, { error: 'trend', message: '추이 날짜는 2016년 이후부터 오늘까지의 유효한 날짜여야 합니다.' }); trendOptions[name] = value; }
          if (trendOptions.startDate && trendOptions.endDate && trendOptions.startDate > trendOptions.endDate) return json(400, { error: 'trend', message: '시작일은 종료일보다 늦을 수 없습니다.' });
          if (incoming.timeUnit && !['month','week','date'].includes(incoming.timeUnit)) return json(400, { error:'trend',message:'추이 단위를 확인해 주세요.' });
          if (incoming.device && !['pc','mo'].includes(incoming.device)) return json(400, { error:'trend',message:'추이 기기를 확인해 주세요.' });
          trendOptions.timeUnit = incoming.timeUnit || 'month'; trendOptions.device = incoming.device || '';
          if (incoming.compareKeyword) { if (typeof incoming.compareKeyword !== 'string' || incoming.compareKeyword.trim().length > 100) return json(400,{error:'trend',message:'비교 키워드는 100자 이하여야 합니다.'}); trendOptions.compareKeyword = incoming.compareKeyword.trim(); }
        }
        const options = { trendOptions, includeBlog: body.includeBlog !== false, includeTrend: body.includeTrend !== false, includeBids: body.includeBids === true };
        const cached = protection.cached(keyword, options);
        const savedResult = message => ({ ...cached.result, source:'cache', stale:Date.now()-Date.parse(cached.fetchedAt)>=86400000, warnings:[...(cached.result.warnings||[]),message] });
        if (cached && Date.now()-Date.parse(cached.fetchedAt)<86400000) {await rememberHistory(keyword,options,cached.result,ownerId);return json(200, {...cached.result,source:'cache'});}
        if (busy) return cached ? (await rememberHistory(keyword,options,cached.result,ownerId),json(200,savedResult('다른 조회를 처리 중이어서 저장된 결과를 표시합니다.'))) : json(429,{message:'다른 검색을 처리 중입니다. 잠시 후 다시 시도하세요.'});
        const exhausted = (configured('searchad') && protection.blocked('searchad')) || (options.includeBlog && configured('naver') && protection.blocked('blog')) || (options.includeTrend && configured('naver') && protection.blocked('trend'));
        try { if(exhausted) throw Object.assign(new Error('호출 예산에 도달했습니다.'),{protection:true,status:429}); await protection.admit(req); }
        catch(error) { return cached ? (await rememberHistory(keyword,options,cached.result,ownerId),json(200,savedResult('새 조회 한도에 도달해 저장된 결과를 표시합니다.'))) : json(429,{error:'limit',message:error.message+' 이 조건의 저장된 결과가 없습니다.'}); }
        if (busy) return cached ? (await rememberHistory(keyword,options,cached.result,ownerId),json(200,savedResult('다른 조회를 처리 중이어서 저장된 결과를 표시합니다.'))) : json(429,{message:'다른 검색을 처리 중입니다. 잠시 후 다시 시도하세요.'});
        busy = true;
        try {
          const credentials = structuredClone(settings);
          const rows = configured('searchad') ? await providers.keywords(credentials.searchad, keyword) : [normalizeRow({ relKeyword: keyword })], warnings = [];
          if (!configured('searchad')) warnings.push('검색광고 API 미연결: PC·모바일 검색량과 연관어는 미조회입니다. 입력한 키워드의 블로그 문서 수·검색 추이만 조회합니다.');
          const deadline = Date.now() + 45000;
          rows.sort((a, b) => Number(b.keyword.replace(/\s/g, '') === keyword.replace(/\s/g, '')) - Number(a.keyword.replace(/\s/g, '') === keyword.replace(/\s/g, '')));
          let trend = [], trendSeries = [];
          if ((options.includeBlog || options.includeTrend) && !configured('naver')) warnings.push('네이버 개발자 API가 연결되지 않아 블로그 문서 수·추이는 미조회입니다.');
          if (options.includeBlog && configured('naver')) {
            for (const row of rows.slice(0, 20)) {
              if (Date.now() > deadline) { warnings.push('문서 수 조회 시간 한도를 넘어 나머지는 미조회로 남겼습니다.'); break; }
              try { row.blogCount = await providers.blog(credentials.naver, row.keyword); row.status = row.blogCount === null ? 'missing' : 'observed'; row.demandRatio = typeof row.totalSearch === 'number' && row.blogCount > 0 ? row.totalSearch / row.blogCount : null; }
              catch (error) { if(error.protection || error.status===429) throw error; row.status = 'failed'; warnings.push(error.message); break; }
            }
            if (rows.length > 20) warnings.push('호출량 보호를 위해 블로그 문서 수는 상위 20개만 조회했습니다.');
          }
          if (options.includeTrend && configured('naver')) { try { trend = await providers.trend(credentials.naver, keyword, trendOptions); trendSeries = trend.series ?? [{ keyword, data: trend }]; } catch (error) { if(error.protection || error.status===429) throw error; warnings.push(error.message); } }
          if (options.includeBids && configured('searchad') && rows[0]) { try { rows[0].bids = await providers.bids(credentials.searchad, keyword); } catch (error) { if(error.protection || error.status===429) throw error; warnings.push(error.message); } }
          const result = { keyword, rows, trend, trendSeries, warnings: [...new Set(warnings)], fetchedAt: new Date().toISOString(), source: 'live' };
          await protection.remember({keyword,fetchedAt:result.fetchedAt,options,result});
          await rememberHistory(keyword,options,result,ownerId); return json(200, result);
        } catch(error) { if(cached && (error.protection || error.status===429)){await rememberHistory(keyword,options,cached.result,ownerId);return json(200,savedResult('조회 한도에 도달해 저장된 결과를 표시합니다.'));} throw error; } finally { busy = false; }
      }
      if (url.pathname.startsWith('/api/')) return json(404, { error: 'not_found', message: '없는 API입니다.' });
      if (req.method !== 'GET') return json(405, { error: 'method', message: '허용되지 않는 요청 방식입니다.' });
      let pathname; try { pathname = decodeURIComponent(url.pathname); } catch { return json(400, { error: 'path', message: '잘못된 경로입니다.' }); }
      if(pathname.includes('\\'))return json(403,{error:'path',message:'허용되지 않는 경로입니다.'});
      const file = resolve(webRoot, `.${pathname === '/' ? '/index.html' : pathname}`);
      if (!file.startsWith(resolve(webRoot) + '/'.replace('/', process.platform === 'win32' ? '\\' : '/'))) return json(403, { error: 'path', message: '허용되지 않는 경로입니다.' });
      const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
      try { const content = await readFile(file); res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-cache', 'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" }); res.end(content); }
      catch { return json(404, { error: 'not_found', message: '파일을 찾을 수 없습니다.' }); }
    } catch (error) { json(error.protection ? 429 : error instanceof ProviderError ? (error.status >= 400 && error.status <= 599 ? error.status : 502) : 500, { error: error instanceof ProviderError ? 'provider' : 'internal', message: error.protection || error instanceof ProviderError ? error.message : '로컬 처리 중 오류가 발생했습니다. 기존 결과는 보존됩니다.' }); }
  });
  server.once('listening',()=>{if(recommendationOptions.enabled===false)return;recommendationStartup=setTimeout(updateRecommendations,5000);recommendationStartup.unref();recommendationTimer=setInterval(updateRecommendations,300000);recommendationTimer.unref();});
  server.on('close', () => { clearTimeout(recommendationStartup);clearInterval(recommendationTimer);advisor?.stop(); });
  if (settings.advisorAuto === true) {
    const resume = setTimeout(() => { connectAdvisor().catch(() => {}); }, 500);
    resume.unref();
  }
  return server;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = await createKeywordServer(); const port = Number(process.env.KEYWORD_PORT || 8793);
  server.listen(port, '127.0.0.1', () => console.log(`키워드 스튜디오 http://127.0.0.1:${port}`));
}
