import { mkdir, writeFile, rename, readFile } from 'node:fs/promises';
import { join } from 'node:path';
const HOST = 'creator-advisor.naver.com', MAX = 2097152;
const PATHS = new Set(['/api/v6/trend/category', '/api/v6/trend/demo']);
function loopback(value, protocols) { const url = new URL(value); if (!protocols.includes(url.protocol) || !['127.0.0.1','localhost','[::1]'].includes(url.hostname) || url.username || url.password) throw new Error('전용 브라우저의 로컬 CDP 주소만 허용합니다.'); return url; }
function targetUrl(value) { try { const url = new URL(value); return url.protocol === 'https:' && url.hostname === HOST; } catch { return false; } }
export function normalizeAdvisorPayload(payload, metadata) {
  const rows = [], seen = new Set();
  function visit(value, context = {}, depth = 0) {
    if (!value || typeof value !== 'object' || depth > 12 || rows.length >= 3000) return;
    if (Array.isArray(value)) { for (const item of value.slice(0, 1000)) visit(item, context, depth + 1); return; }
    const next = { ...context };
    for (const key of ['category','categoryName','age','gender']) if (typeof value[key] === 'string') next[key] = value[key].slice(0, 200);
    const keyword = typeof value.query === 'string' ? value.query : typeof value.keyword === 'string' ? value.keyword : null;
    if (keyword && keyword.length <= 200) {
      const row = { keyword, rank: typeof value.rank === 'number' ? value.rank : null, rankChange: value.rankChange ?? null, ratio: typeof value.ratio === 'number' ? value.ratio : null, ...metadata, ...next, source: 'NAVER Creator Advisor', metricLabel: 'Creator Advisor 원본 순위·비율 (전체 검색량 아님)' };
      row.topic = row.kind === 'demo' ? '' : row.categoryName || row.category || '';
      if (row.kind === 'demo') { row.demographicCategory = row.category; row.category = ''; row.genderCode = row.gender; row.ageCode = row.age; row.genderLabel = { f:'여자',m:'남자' }[row.gender] || row.gender || ''; row.ageLabel = { '04':'25-29세','05':'30-34세','06':'35-39세' }[row.age] || row.age || ''; row.gender = row.genderLabel; row.age = row.ageLabel; }
      row.period = row.date ?? ''; row.changeText = row.rankChange === null ? 'new' : row.rankChange === 0 ? '-' : typeof row.rankChange === 'number' ? `${row.rankChange > 0 ? '↑' : '↓'}${Math.abs(row.rankChange)}` : String(row.rankChange);
      row.share = typeof row.ratio === 'number' ? row.ratio * 100 : null; row.shareUnit = '% (원본 ratio × 100)';
      const key = JSON.stringify([row.keyword,row.category,row.categoryName,row.age,row.gender,row.date,row.service,row.kind,row.metric]);
      if (!seen.has(key)) { seen.add(key); rows.push(row); }
    }
    for (const [key, item] of Object.entries(value)) if (item && typeof item === 'object') visit(item, key === 'categories' ? context : next, depth + 1);
  }
  visit(payload);
  return rows;
}
export function createAdvisorCollector({ cdpEndpoint, dataDir, intervalMs = 1800000, captureWindowMs = 8000, fetchImpl = globalThis.fetch, WebSocketImpl = globalThis.WebSocket, scheduler = { setTimeout, clearTimeout } } = {}) {
  const endpoint = loopback(cdpEndpoint, ['http:']);
  if (!dataDir) throw new Error('수집 저장 폴더가 필요합니다.');
  let socket, target, timer, loginTimer, collectPromise, loginProbeBusy = false, generation = 0, sequence = 0, responseCount = 0, pending = new Map(), tracked = new Map(), running = false, writeQueue = Promise.resolve();
  let snapshot = { version: 1, snapshotVersion: 1, sourceMode: 'server', source: 'NAVER Creator Advisor', rows: [], captures: [], coverage: '브라우저가 실제 요청한 주제/성별/연령만 수집하며 전체 주제 수집을 보장하지 않습니다.' };
  let status = { state: 'stopped', message: '자동 수집이 중지되어 있습니다.', lastSuccessAt: null, rowCount: 0 };
  const getStatus = () => ({ ...status, connected: socket?.readyState === 1, running, intervalMs, responseCount, coverage: snapshot.coverage });
  const setState = (state, message) => { status = { ...status, state, message }; };
  function send(method, params = {}) {
    if (!socket || socket.readyState !== 1) return Promise.reject(new Error('전용 브라우저 연결이 없습니다.'));
    const id = ++sequence;
    return new Promise((resolve, reject) => { const timeout = setTimeout(() => { pending.delete(id); reject(new Error('브라우저 응답 시간이 초과됐습니다.')); }, 10000); pending.set(id, { resolve, reject, timeout }); socket.send(JSON.stringify({ id, method, params })); });
  }
  function clearSchedule() { scheduler.clearTimeout(timer); timer = null; status.nextRunAt = null; }
  function scheduleNext() {
    clearSchedule(); if (!running) return;
    const delay = Math.max(60000, intervalMs); status.nextRunAt = new Date(Date.now() + delay).toISOString();
    timer = scheduler.setTimeout(() => { timer = null; void collectNow().catch(() => {}); }, delay); timer.unref?.();
  }
  function needsLogin() { running = false; clearSchedule(); tracked.clear(); setState('needs_login', 'Creator Advisor 공식 화면에서 로그인해 주세요.'); }
  async function saveCapture(url, body) {
    if (body.length > MAX || Buffer.byteLength(body) > MAX) throw new Error('수집 응답이 너무 큽니다.');
    const payload = JSON.parse(body), meta = { kind: url.pathname.endsWith('/demo') ? 'demo' : 'category' };
    if (payload?.status === 'fail' || payload?.status === 'error') throw new Error('공식 응답이 실패 상태입니다.');
    for (const key of ['service','contentType','categories','interval','date','age','gender','metric']) if (url.searchParams.has(key)) meta[key] = url.searchParams.get(key).slice(0, 500);
    const rows = normalizeAdvisorPayload(payload, meta), fetchedAt = new Date().toISOString();
    const captureKey = url.pathname + '?' + new URLSearchParams(meta).toString();
    const capture = { path: url.pathname, parameters: meta, capturedAt: fetchedAt, rowCount: rows.length, payload };
    snapshot.captures = [...snapshot.captures.filter(item => item.key !== captureKey), { key: captureKey, ...capture }].slice(-30);
    const latestDate = snapshot.captures.map(item => item.parameters.date || '').sort().at(-1) || '';
    snapshot.captures = snapshot.captures.filter(item => (item.parameters.date || '') === latestDate);
    const distinct = new Map(); for (const row of snapshot.captures.flatMap(item => normalizeAdvisorPayload(item.payload, item.parameters))) distinct.set(JSON.stringify([row.kind,row.topic,row.age,row.gender,row.keyword,row.period,row.interval,row.service]),row);
    snapshot.rows = [...distinct.values()].slice(-3000);
    snapshot = { ...snapshot, fetchedAt, capturedAt: fetchedAt, period: latestDate, version: 1, snapshotVersion: 1 }; responseCount++;
    status = { ...status, state: collectPromise ? 'collecting' : 'ready', message: rows.length ? '공식 화면의 실제 응답을 저장했습니다.' : '공식 응답을 받았으나 인식 가능한 검색어 행은 없습니다.', lastSuccessAt: fetchedAt, rowCount: snapshot.rows.length };
    const serialized = JSON.stringify(snapshot);
    if (Buffer.byteLength(serialized) > MAX * 4) throw new Error('저장 자료가 너무 큽니다.');
    writeQueue = writeQueue.catch(() => {}).then(async () => { await mkdir(dataDir, { recursive: true }); const temp = join(dataDir, 'advisor-live.json.tmp'); await writeFile(temp, serialized, { mode: 0o600 }); await rename(temp, join(dataDir, 'advisor-live.json')); });
    await writeQueue;
  }
  async function onEvent(message) {
    if (message.id) { const item = pending.get(message.id); if (item) { clearTimeout(item.timeout); pending.delete(message.id); message.error ? item.reject(new Error('브라우저 작업이 거부되었습니다.')) : item.resolve(message.result); } return; }
    if (!running) return;
    const p = message.params ?? {};
    if (message.method === 'Page.frameNavigated' && !p.frame?.parentId) { if (!targetUrl(p.frame?.url) || /\/introduction|\/login/i.test(p.frame.url)) needsLogin(); return; }
    if (message.method === 'Network.responseReceived') {
      let url; try { url = new URL(p.response.url); } catch { return; }
      if (url.hostname !== HOST || url.protocol !== 'https:' || !PATHS.has(url.pathname)) return;
      if ([401,403].includes(p.response.status)) { needsLogin(); return; }
      if (p.response.status !== 200 || !String(p.response.mimeType).includes('json')) return;
      if (tracked.size < 50) tracked.set(p.requestId, url);
    }
    if (message.method === 'Network.loadingFailed') tracked.delete(p.requestId);
    if (message.method === 'Network.loadingFinished' && tracked.has(p.requestId)) {
      const url = tracked.get(p.requestId); tracked.delete(p.requestId);
      if (p.encodedDataLength > MAX) return setState('error', '수집 응답 용량 제한을 초과했습니다.');
      try { const result = await send('Network.getResponseBody', { requestId: p.requestId }); if (!running) return; const text = result.base64Encoded ? Buffer.from(result.body, 'base64').toString('utf8') : result.body; await saveCapture(url, text); }
      catch { setState('error', '공식 응답을 저장하지 못했습니다. 이전 저장 자료는 유지됩니다.'); }
    }
  }
  async function connect() {
    const response = await fetchImpl(new URL('/json/list', endpoint), { redirect: 'error', signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error('전용 브라우저를 찾을 수 없습니다.');
    const text = await response.text(); if (Buffer.byteLength(text) > MAX) throw new Error('브라우저 대상 목록이 너무 큽니다.');
    const list = JSON.parse(text); if (!Array.isArray(list)) throw new Error('브라우저 대상 목록이 올바르지 않습니다.');
    target = list.slice(0, 100).find(item => item.type === 'page' && targetUrl(item.url));
    if (!target) { needsLogin(); return false; }
    if (/\/introduction|\/login/i.test(new URL(target.url).pathname)) { needsLogin(); return false; }
    const ws = loopback(target.webSocketDebuggerUrl, ['ws:']);
    if (ws.port !== endpoint.port) throw new Error('다른 브라우저 연결 주소는 허용하지 않습니다.');
    socket = new WebSocketImpl(ws.href);
    socket.addEventListener('message', event => { if (typeof event.data !== 'string' || Buffer.byteLength(event.data) > MAX * 2) return; try { void onEvent(JSON.parse(event.data)).catch(() => setState('error','브라우저 자료 처리에 실패했습니다.')); } catch {} });
    await new Promise((resolve, reject) => { const t = setTimeout(() => reject(new Error('브라우저 연결 시간이 초과됐습니다.')), 5000); socket.addEventListener('open', () => { clearTimeout(t); resolve(); }, { once: true }); socket.addEventListener('error', () => { clearTimeout(t); reject(new Error('브라우저 연결에 실패했습니다.')); }, { once: true }); });
    socket.addEventListener('close', () => { if (running) { running = false; clearSchedule(); setState('error', '전용 브라우저 연결이 종료되었습니다.'); } });
    await send('Network.enable', { maxTotalBufferSize: MAX * 2, maxResourceBufferSize: MAX }); await send('Page.enable');
    const current = new URL(target.url), channel = current.pathname.match(/^\/(naver_blog|ntv|influencer)\/([^/]+)(?:\/|$)/);
    if (channel && !current.pathname.endsWith('/trends')) await send('Page.navigate', { url: `https://${HOST}/${channel[1]}/${channel[2]}/trends#trend-by-categories` });
    return true;
  }
  async function stop() { generation++; running = false; clearSchedule(); clearInterval(loginTimer); loginTimer = null; tracked.clear(); for (const item of pending.values()) { clearTimeout(item.timeout); item.reject(new Error('수집을 중지했습니다.')); } pending.clear(); socket?.close(); socket = null; await collectPromise?.catch(() => {}); await writeQueue.catch(() => {}); setState('stopped', '자동 수집이 중지되어 있습니다.'); return getStatus(); }
  async function collectNow() {
    if (collectPromise) return collectPromise;
    if (!running || !socket || socket.readyState !== 1) return getStatus();
    collectPromise = (async () => {
      clearSchedule(); const before = responseCount; status = { ...status, lastAttemptAt: new Date().toISOString() }; setState('collecting','공식 화면의 실제 응답을 기다립니다.');
      await send('Page.reload', { ignoreCache: false });
      const until=Date.now()+Math.min(10000,Math.max(0,captureWindowMs)); while(running&&Date.now()<until)await new Promise(resolve=>setTimeout(resolve,50));
      await writeQueue.catch(()=>{});
      if(running){setState('ready',responseCount>before?'공식 응답 수집을 완료했습니다.':'이번 새로고침에서 추가 응답을 받지 못했습니다. 이전 자료는 유지됩니다.');scheduleNext();}
      return getStatus();
    })().catch(error=>{running=false;clearSchedule();setState('error','수집에 실패했습니다. 이전 자료는 유지됩니다.');throw error;}).finally(()=>{collectPromise=null;}); return collectPromise;
  }
  async function start() {
    if (running) return getStatus();
    try { await stop(); try { snapshot = JSON.parse(await readFile(join(dataDir,'advisor-live.json'),'utf8')); status.rowCount = snapshot.rows?.length ?? 0; status.lastSuccessAt = snapshot.fetchedAt ?? null; } catch {}
      const currentGeneration = generation; running = true;
      const begin = async () => { running = true; setState('collecting', '공식 응답을 기다립니다.'); return collectNow(); };
      if (!await connect()) {
        const until = Date.now() + 600000;
        loginTimer = setInterval(() => { if (loginProbeBusy || generation !== currentGeneration) return; if (Date.now() > until) { clearInterval(loginTimer); loginTimer = null; setState('needs_login','로그인 대기 10분이 지났습니다. 로그인한 뒤 다시 시작해 주세요.'); return; } loginProbeBusy = true; void connect().then(async connected => { if (generation !== currentGeneration) { socket?.close(); socket = null; return; } if (connected) { clearInterval(loginTimer); loginTimer = null; await begin(); } }).catch(() => {}).finally(() => { loginProbeBusy = false; }); }, 5000);
        loginTimer.unref?.(); return getStatus();
      }
      return await begin();
    } catch { running = false; clearSchedule(); socket?.close(); socket = null; setState('error', '전용 브라우저 연결을 확인한 뒤 다시 시작해 주세요.'); return getStatus(); }
  }
  async function getData() { await writeQueue.catch(() => {}); return structuredClone(snapshot); }
  return { getStatus, getData, start, collectNow, stop };
}

