import { authenticatedFetch, adminCookie } from './keyword-auth-helper.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { signature, metric, normalizeRow, createProviders } from '../src/keyword-providers.mjs';
import { createKeywordServer } from '../src/keyword-server.mjs';

test('signature signs only the exact API path, preserves low search ranges', () => {
  assert.equal(signature('123', 'GET', '/keywordstool', 'secret'), createHmac('sha256','secret').update('123.GET./keywordstool').digest('base64'));
  assert.equal(metric('< 10'), '< 10'); assert.equal(metric(undefined), null);
  const row = normalizeRow({relKeyword:'커피',monthlyPcQcCnt:'< 10',monthlyMobileQcCnt:12});
  assert.equal(row.totalSearch, '< 10 + 12'); assert.equal(row.blogCount,null);
});
test('provider failure never reflects remote secrets or payload', async () => {
  const provider = createProviders({fetchImpl: async () => ({ok:false,status:401,text:async()=> 'SECRET'})});
  await assert.rejects(provider.keywords({apiKey:'SECRET',secretKey:'SECRET',customerId:'1'},'커피'), error => error.status === 401 && !error.message.includes('SECRET'));
});
test('server protects credentials, cross-site mutations, partial data and history', async () => {
  const dir = await mkdtemp(join(tmpdir(),'keyword-test-'));
  let calls = 0;
  const providers = { keywords: async () => {calls++; return [normalizeRow({relKeyword:'커피',monthlyPcQcCnt:10,monthlyMobileQcCnt:20})];}, blog:async()=>42, trend:async()=>[{period:'2026-01-01',ratio:100}], bids:async()=>({}) };
  const server = await createKeywordServer({dataDir:dir,providers});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const send = (path,body,extra={})=>authenticatedFetch(dir,base+path,{method:'POST',headers:{'Content-Type':'application/json',...extra},body:JSON.stringify(body)});
  try {
    assert.equal((await send('/api/analyze',{keyword:'커피'},{Origin:'https://evil.test'})).status,403);
    const response = await authenticatedFetch(dir,base+'/api/settings',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({searchad:{apiKey:'PRIVATE',secretKey:'SECRET',customerId:'1'}})});
    const status = await response.text(); assert.ok(!status.includes('PRIVATE')); assert.ok(!status.includes('SECRET'));
    const encrypted = await readFile(join(dir,'settings.enc'),'utf8'); assert.ok(!encrypted.includes('PRIVATE'));
    const result = await (await send('/api/analyze',{keyword:'커피'})).json(); assert.equal(result.rows[0].totalSearch,30); assert.equal(result.rows[0].blogCount,null); assert.equal(result.source,'live');
    const cached = await (await send('/api/analyze',{keyword:'커피'})).json(); assert.equal(cached.source,'cache'); assert.equal(calls,1);
    const history = await (await authenticatedFetch(dir,base+'/api/history')).json(); assert.equal(history.items.length,1);
    assert.equal((await authenticatedFetch(dir,base+'/api/history/'+history.items[0].id,{method:'DELETE'})).status,200);
    assert.equal((await (await authenticatedFetch(dir,base+'/api/history')).json()).items.length,0);
  } finally { await new Promise(resolve=>server.close(resolve)); await rm(dir,{recursive:true,force:true}); }
});

test('partial developer connection exposes capability without claiming full verification', async () => {
  const dir = await mkdtemp(join(tmpdir(),'keyword-partial-'));
  const providers = {blog:async()=>10,trend:async()=>{ const {ProviderError}=await import('../src/keyword-providers.mjs'); throw new ProviderError('naver',403,'naver HTTP 403: 권한을 확인해 주세요.'); }};
  const server = await createKeywordServer({dataDir:dir,providers});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  try {
    await authenticatedFetch(dir,base+'/api/settings',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({naver:{clientId:'A',clientSecret:'B'}})});
    const result=await authenticatedFetch(dir,base+'/api/connections/test',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({provider:'naver'})});
    assert.equal(result.status,403);
    const status=await(await authenticatedFetch(dir,base+'/api/status')).json();
    assert.equal(status.credentials.naver.verified,false); assert.deepEqual(status.credentials.naver.capabilities,{blog:true,trend:false});
  } finally {await new Promise(resolve=>server.close(resolve));await rm(dir,{recursive:true,force:true});}
});


test('developer capabilities are tested independently in both failure directions', async () => {
 const dir=await mkdtemp(join(tmpdir(),'keyword-reverse-'));
 const {ProviderError}=await import('../src/keyword-providers.mjs');
 const server=await createKeywordServer({dataDir:dir,providers:{blog:async()=>{throw new ProviderError('naver',403,'권한 오류');},trend:async()=>[]}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r)); const base=`http://127.0.0.1:${server.address().port}`;
 try {
 await authenticatedFetch(dir,base+'/api/settings',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({naver:{clientId:'A',clientSecret:'B'}})});
 assert.equal((await authenticatedFetch(dir,base+'/api/connections/test',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({provider:'naver'})})).status,403);
 const status=await(await authenticatedFetch(dir,base+'/api/status')).json(); assert.deepEqual(status.credentials.naver.capabilities,{blog:false,trend:true}); assert.equal(status.credentials.naver.verified,false);
 } finally {await new Promise(r=>server.close(r));await rm(dir,{recursive:true,force:true});}
});

test('trend comparison uses common request groups, device and explicit period', async () => {
  let submitted;
  const provider=createProviders({fetchImpl:async(url,options)=>{submitted=JSON.parse(options.body);return {ok:true,json:async()=>({results:[{title:'커피',data:[{period:'2026-01-01',ratio:100}]},{title:'차',data:[{period:'2026-01-01',ratio:25}]}]})};}});
  const result=await provider.trend({clientId:'A',clientSecret:'B'},'커피',{startDate:'2026-01-01',endDate:'2026-02-01',device:'mo',timeUnit:'week',compareKeyword:'차'});
  assert.equal(submitted.device,'mo');assert.equal(submitted.keywordGroups.length,2);assert.equal(submitted.timeUnit,'week');assert.equal(result.series[1].data[0].ratio,25);assert.equal(result[0].ratio,100);
});

test('CSV import preserves quotes, newline, zero, missing and range values', async () => {
  const {parseKeywordCsv}=await import('../src/keyword-providers.mjs');
  const parsed=parseKeywordCsv('\uFEFF키워드,PC 검색량,모바일 검색량,블로그 문서 수\r\n"커피, 원두",0,< 10,\r\n"차\n녹차",100,200,0');
  assert.equal(parsed.rows.length,2); assert.equal(parsed.rows[0].keyword,'커피, 원두'); assert.equal(parsed.rows[0].pcSearch,0); assert.equal(parsed.rows[0].mobileSearch,'< 10');assert.equal(parsed.rows[0].blogCount,null);
  assert.equal(parsed.rows[1].keyword,'차\n녹차');assert.equal(parsed.rows[1].blogCount,0);assert.equal(parsed.rows[1].demandRatio,null);
  assert.throws(()=>parseKeywordCsv('키워드,PC 검색량\n'),/0행/);assert.throws(()=>parseKeywordCsv('숫자\n100'),/헤더/);assert.throws(()=>parseKeywordCsv('키워드\n"닫힘없음'),/따옴표/);
});
test('CSV endpoint saves real imported values without provider calls', async () => {
  const dir=await mkdtemp(join(tmpdir(),'keyword-import-'));let calls=0;
  const server=await createKeywordServer({dataDir:dir,providers:{keywords:async()=>{calls++;throw new Error('must not call');}}});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}`;
  const upload=csv=>authenticatedFetch(dir,base+'/api/import',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({csv,filename:'my.csv'})});
  try {
    assert.equal((await upload('키워드,PC 검색량\n')).status,400);
    assert.equal((await upload('keyword\n' + 'x'.repeat(524289))).status,400);
    const response=await upload('keyword,pcSearch,mobileSearch,blogCount\ncoffee,10,20,100');assert.equal(response.status,200);
    const result=await response.json();assert.equal(result.source,'import');assert.equal(result.rows[0].totalSearch,30);assert.equal(result.rows[0].demandRatio,.3);assert.equal(result.filename,'my.csv');assert.equal(calls,0);
    const history=await(await authenticatedFetch(dir,base+'/api/history')).json();assert.equal(history.items.length,1);assert.equal(history.items[0].result.source,'import');
  } finally {await new Promise(r=>server.close(r));await rm(dir,{recursive:true,force:true});}
});

test('CSV row limit permits 1000 and rejects 1001 rows', async()=>{
 const {parseKeywordCsv}=await import('../src/keyword-providers.mjs');
 assert.throws(()=>parseKeywordCsv('keyword\n'+Array.from({length:1001},(_,i)=>'word'+i).join('\n')),/1000행/);
 assert.equal(parseKeywordCsv('keyword\n'+Array.from({length:1000},(_,i)=>'word'+i).join('\n')).rows.length,1000);
});


test('CSV count metrics reject negative and fractional counts but preserve fractional average clicks',async()=>{
 const {parseKeywordCsv}=await import('../src/keyword-providers.mjs');
 const parsed=parseKeywordCsv('keyword,pcSearch,mobileSearch,blogCount,pcClicks,totalSearch\ncoffee,-10,12.5,-1,1.25,100\ntea,10,20,100,2.2,99');
 assert.equal(parsed.rows[0].pcSearch,null);assert.equal(parsed.rows[0].mobileSearch,null);assert.equal(parsed.rows[0].blogCount,null);assert.equal(parsed.rows[0].pcClicks,1.25);assert.equal(parsed.rows[1].totalSearch,99);assert.ok(parsed.warnings.length>=2);
});

test('API HUB mode selects official fixed endpoints and gateway headers, Content-Type only for POST',async()=>{
 const calls=[];const provider=createProviders({fetchImpl:async(url,options)=>{calls.push({url:String(url),options});return {ok:true,json:async()=>options.method==='POST'?{results:[{title:'커피',data:[]}]}:{total:42}};}});
 const credentials={mode:'HUB',clientId:'hub-id',clientSecret:'hub-secret'};
 assert.equal(await provider.blog(credentials,'커피'),42);await provider.trend(credentials,'커피');
 const blogUrl=new URL(calls[0].url);assert.equal(blogUrl.origin+blogUrl.pathname,'https://naverapihub.apigw.ntruss.com/search/v1/blog');assert.equal(blogUrl.searchParams.get('query'),'커피');assert.equal(blogUrl.searchParams.get('display'),'1');
 assert.deepEqual(calls[0].options.headers,{'X-NCP-APIGW-API-KEY-ID':'hub-id','X-NCP-APIGW-API-KEY':'hub-secret'});
 assert.equal(calls[1].url,'https://naverapihub.apigw.ntruss.com/search-trend/v1/search');assert.equal(calls[1].options.method,'POST');assert.deepEqual(calls[1].options.headers,{'X-NCP-APIGW-API-KEY-ID':'hub-id','X-NCP-APIGW-API-KEY':'hub-secret','Content-Type':'application/json'});
});
test('legacy Developers mode remains explicit and preserves missing-mode compatibility',async()=>{
 const calls=[];const provider=createProviders({fetchImpl:async(url,options)=>{calls.push({url:String(url),options});return {ok:true,json:async()=>options.method==='POST'?{results:[]}:{total:7}};}});
 await provider.blog({clientId:'old-id',clientSecret:'old-secret'},'커피');await provider.trend({mode:'DEVELOPERS',clientId:'old-id',clientSecret:'old-secret'},'커피');
 assert.equal(new URL(calls[0].url).origin+new URL(calls[0].url).pathname,'https://openapi.naver.com/v1/search/blog.json');assert.deepEqual(calls[0].options.headers,{'X-Naver-Client-Id':'old-id','X-Naver-Client-Secret':'old-secret'});
 assert.equal(calls[1].url,'https://openapi.naver.com/v1/datalab/search');assert.equal(calls[1].options.headers['Content-Type'],'application/json');assert.equal(calls[1].options.headers['X-NCP-APIGW-API-KEY'],undefined);
});
