import {fingerprint} from '../src/keyword-cloud-store.mjs';
import {advisorTopics,advisorPeriod} from '../src/keyword-advisor-cloud.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {createPublicHandler,cloudOptions} from '../src/keyword-cloud-api.mjs';
import {compareBlogPosts} from '../src/keyword-blog-comparison.mjs';
function memoryStore(){const values=new Map(),histories=new Map(),counts=new Map(),items=[],stats=[];let locked=false;return {analytics:async(owner,kind,value)=>stats.push({owner,kind,value}),analyticsSummary:async()=>({visitors:new Set(stats.map(row=>row.owner)).size,searches:stats.filter(row=>row.kind==='search').length,blogs:stats.filter(row=>row.kind==='blog').length,visits:stats.filter(row=>row.kind==='visit').length,updatedAt:new Date().toISOString(),daily:[],keywords:stats.filter(row=>row.kind==='search'),blogUrls:stats.filter(row=>row.kind==='blog'),recent:[]}),get:async key=>values.get(key)||null,set:async(key,value)=>values.set(key,value),delete:async key=>values.delete(key),limit:async(key,max)=>{const n=counts.get(key)||0;if(n>=max)return false;counts.set(key,n+1);return true;},reserve:async(kind,cost,limits)=>{const n=counts.get(kind)||0;if(n+cost>limits[0])return false;counts.set(kind,n+cost);return true;},lock:async()=>{if(locked)return null;locked=true;return 'lock';},unlock:async()=>{locked=false;},history:async owner=>histories.get(owner)||[],remember:async(owner,item)=>histories.set(owner,[item,...histories.get(owner)||[]]),removeHistory:async(owner,id)=>{const rows=histories.get(owner)||[];if(!rows.some(row=>row.id===id))return false;histories.set(owner,rows.filter(row=>row.id!==id));return true;},feedback:async item=>{items.push(item);return true;},feedbackList:async()=>items};}
test('public blog comparison shares request limits and cached results without leaking fetched HTML',async()=>{
 const store=memoryStore();let network=0,released=false;const oldUnlock=store.unlock;store.unlock=async key=>{await new Promise(resolve=>setTimeout(resolve,20));await oldUnlock(key);released=true;};const comparison=(query,options)=>compareBlogPosts(query,{...options,fetchScreen:async()=>{network++;return [{identity:'test/1',url:'https://blog.naver.com/test/1',title:'제목'}];},fetchPost:async id=>{network++;return '<div class="se-main-container">'+(id==='test/2'?'커피커피':'커피')+'<img class="se-image-resource"></div>';}});
 const handler=createPublicHandler({env:{VERCEL:'1',KEYWORD_PUBLIC_ORIGIN:'https://keyword.example'},store,blogComparison:comparison});const server=http.createServer((req,res)=>handler(req,res));await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const send=origin=>new Promise((resolve,reject)=>{const request=http.request({host:'127.0.0.1',port:server.address().port,path:'/api/blog-comparison',method:'POST',headers:{Host:'keyword.example','x-vercel-forwarded-for':'203.0.113.8','Content-Type':'application/json',...(origin?{Origin:origin}:{})}},res=>{let text='';res.on('data',part=>text+=part);res.on('end',()=>resolve({status:res.statusCode,text,data:JSON.parse(text)}));});request.on('error',reject);request.end(JSON.stringify({keyword:'커피',postUrl:'https://blog.naver.com/test/2'}));});
 try{assert.equal((await send('https://foreign.example')).status,403);const first=await send();assert.equal(first.status,200);assert.equal(released,true,'response must wait for the lock to be released');assert.equal(first.data.rows[0].metrics.keywordCount,1);assert.equal(first.text.includes('se-main-container'),false);assert.equal(first.data.target.metrics.keywordCount,2);assert.equal(first.data.difference.keywordCount.delta,1);assert.equal(network,3);const second=await send();assert.equal(second.data.cached,true);assert.equal(second.data.target.cached,true);assert.equal(network,3);}finally{await new Promise(resolve=>server.close(resolve));}
});
test('public cloud API enforces trusted host/IP, private feedback and persisted shared cache without extra provider calls',async()=>{
 const store=memoryStore();let calls=0;const env={VERCEL:'1',PUBLIC_ORIGIN:'https://old.example',KEYWORD_PUBLIC_ORIGIN:'https://keyword.example',SEARCHAD_API_KEY:'fixture',SEARCHAD_SECRET_KEY:'fixture',SEARCHAD_CUSTOMER_ID:'1',KEYWORD_ADMIN_PASSWORD:'test-only-password-at-least-24-characters'};
 let handler=createPublicHandler({env,store,blogDiagnoser:async()=>({blogUrl:'https://blog.naver.com/fixture_blog',blogId:'fixture_blog'}),providers:{keywords:async(_,keyword)=>{calls++;return [{keyword,totalSearch:1000}];}}});
 const server=http.createServer((req,res)=>handler(req,res));await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;
 const call=(path,body,headers={})=>new Promise((resolve,reject)=>{const request=http.request({host:'127.0.0.1',port,path,method:body?'POST':'GET',headers:{Host:'keyword.example','x-vercel-forwarded-for':'203.0.113.1',...(body?{'Content-Type':'application/json'}:{}),...headers}},response=>{const chunks=[];response.on('data',c=>chunks.push(c));response.on('end',()=>resolve({status:response.statusCode,headers:response.headers,data:JSON.parse(Buffer.concat(chunks))}));});request.on('error',reject);request.end(body?JSON.stringify(body):undefined);});
 try{
 assert.equal((await call('/api/cron/recommendations')).status,401);assert.equal((await call('/api/cron/recommendations',null,{Authorization:'Bearer '+ 'x'.repeat(43)})).status,401);assert.equal((await call('/api/status',null,{Host:'bad.example'})).status,403);assert.equal((await call('/api/status',null,{'x-vercel-forwarded-for':'a, b'})).status,403);assert.equal((await call('/api/status',null,{Origin:'https://evil.example'})).status,403);assert.equal((await call('/api/settings')).status,403);
 const cronToken='x'.repeat(43);await store.set('daily-cron-auth',fingerprint(cronToken));
 const snapshot={version:1,period:advisorPeriod(),capturedAt:new Date().toISOString(),rows:advisorTopics.map(topic=>({topic,keyword:'fixture',rank:1,ratio:.01,rankChange:null,period:advisorPeriod()}))};
 assert.equal((await call('/api/cron/advisor',snapshot,{Authorization:'Bearer '+cronToken})).status,200);
 assert.equal((await call('/api/advisor/data')).data.coverage.collected,32);
 const main={period:advisorPeriod(),capturedAt:new Date().toISOString(),contents:[{title:'메인 시험 제목',url:'https://blog.naver.com/fixture/123'}],referrers:[{referrerDomain:'네이버 메인',ratio:0.8}]};
 assert.equal((await call('/api/cron/advisor',{...snapshot,capturedAt:new Date(Date.now()+1000).toISOString(),main},{Authorization:'Bearer '+cronToken})).status,200);
 assert.equal((await call('/api/advisor/data')).data.main.contents.length,1);
 assert.equal((await call('/api/cron/advisor',{...snapshot,capturedAt:new Date(Date.now()+2000).toISOString(),mainError:'COLLECTION_FAILED'},{Authorization:'Bearer '+cronToken})).status,200);
 const keptMain=(await call('/api/advisor/data')).data;assert.equal(keptMain.main.contents.length,1);assert.equal(keptMain.mainError,'COLLECTION_FAILED');
 assert.equal((await call('/api/cron/advisor',{...snapshot,main:{...main,contents:[{title:'bad',url:'https://evil.example'}]}},{Authorization:'Bearer '+cronToken})).status,400);

 assert.equal((await call('/api/cron/advisor',{...snapshot,rows:[]},{Authorization:'Bearer '+cronToken})).status,400);
 assert.equal((await call('/api/advisor/data')).data.rows.length,32);
 assert.equal((await call('/api/admin/analytics')).status,401);assert.equal((await call('/api/admin/advisor-status')).status,401);
 assert.equal((await call('/api/cron/advisor-status',{state:'started',runId:'456'},{Authorization:'Bearer '+cronToken})).status,200);
 assert.equal((await call('/api/cron/advisor-status',{state:'failed',code:'LOGIN_REQUIRED',runId:'456'},{Authorization:'Bearer '+cronToken})).status,200);
 assert.equal((await call('/api/cron/advisor-status',{state:'failed',code:'cookie-secret'},{Authorization:'Bearer '+cronToken})).status,400);
 assert.equal((await call('/api/advisor/data')).data.rows.length,32);
 const query={keyword:'coffee',includeBlog:false,includeTrend:false};const a=await call('/api/analyze',query);assert.equal(a.status,200);assert.match(a.headers['set-cookie'][0],/Secure/);const cookie=a.headers['set-cookie'][0].split(';')[0];await call('/api/visit',{}, {Cookie:cookie});await call('/api/visit',{}, {Cookie:cookie});assert.equal((await call('/api/blog-diagnose',{url:'https://blog.naver.com/fixture_blog'},{Cookie:cookie})).status,200);
 handler=createPublicHandler({env,store,providers:{keywords:async()=>{throw Error('cache should avoid provider');}}});const b=await call('/api/analyze',query,{'x-vercel-forwarded-for':'203.0.113.2'});assert.equal(b.data.source,'cache');assert.equal(calls,1);
 assert.equal((await call('/api/history')).data.items.length,0);assert.equal((await call('/api/history',null,{Cookie:cookie})).data.items.length,1);
 assert.equal((await call('/api/feedback',{category:'오류 신고',title:'fixture',message:'비공개 테스트입니다.'})).status,201);assert.equal((await call('/api/feedback')).status,401);
 const login=await call('/api/admin/login',{password:env.KEYWORD_ADMIN_PASSWORD});const auth=login.headers['set-cookie'].find(value=>value.startsWith('keyword_admin=')).split(';')[0];assert.equal((await call('/api/feedback',null,{Cookie:auth})).data.items.length,1);assert.equal((await call('/api/admin/advisor-status',null,{Cookie:auth})).data.errorCode,'LOGIN_REQUIRED');const analytics=await call('/api/admin/analytics',null,{Cookie:auth});assert.equal(analytics.status,200);assert.equal(analytics.data.visits,1);assert.equal(analytics.data.searches,2);assert.equal(analytics.data.blogs,1);assert.equal(analytics.data.blogUrls[0].value,'https://blog.naver.com/fixture_blog');assert.match(analytics.data.keywords[0].owner,/^[a-f0-9]{64}$/);await store.delete('analytics-summary:7');await call('/api/analyze',query,{Cookie:auth});assert.equal((await call('/api/admin/analytics',null,{Cookie:auth})).data.searches,2);
 handler=createPublicHandler({env:{...env,KEYWORD_ADMIN_PASSWORD:'rotated-test-only-password-long-enough'},store});
 assert.equal((await call('/api/admin/session',null,{Cookie:auth})).data.authenticated,false);
 assert.equal((await call('/api/feedback',null,{Cookie:auth})).status,401);
 assert.equal((await call('/api/admin/login',{password:env.KEYWORD_ADMIN_PASSWORD})).status,401);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
test('cloud input options reject malformed dates and non-object options',()=>{assert.throws(()=>cloudOptions({trendOptions:{startDate:'2026-02-30'}}));assert.throws(()=>cloudOptions({trendOptions:[]}));});

 test('cloud blog exposure reserves shared blog budget before calls, caches exact posts and preserves results at budget exhaustion',async()=>{
 const store=memoryStore(),baseReserve=store.reserve;let allowed=true,calls=0;
 store.reserve=async(...args)=>allowed&&baseReserve(...args);
 const handler=createPublicHandler({env:{VERCEL:'1',KEYWORD_PUBLIC_ORIGIN:'https://keyword.example',NAVER_CLIENT_ID:'fixture',NAVER_CLIENT_SECRET:'fixture'},store,blogDiagnoser:async()=>({blogUrl:'https://blog.naver.com/fixture_blog',posts:Array.from({length:6},(_,i)=>({title:'fixture title '+i,link:'https://blog.naver.com/fixture_blog/'+(100+i)}))}),dailyProviders:{blogResults:async()=>{calls++;return {items:[{link:'https://m.blog.naver.com/fixture_blog/100'}]};}}});
 const server=http.createServer(handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const call=(body,path='/api/blog-exposure')=>new Promise((resolve,reject)=>{const request=http.request({host:'127.0.0.1',port:server.address().port,path,method:'POST',headers:{Host:'keyword.example','x-vercel-forwarded-for':'203.0.113.88','Content-Type':'application/json'}},res=>{const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve({status:res.statusCode,data:JSON.parse(Buffer.concat(chunks))}));});request.on('error',reject);request.end(JSON.stringify(body));});
 try{const a=await call({url:'fixture_blog'});assert.equal(a.status,200);assert.equal(calls,5);assert.equal(a.data.posts[0].exposure.state,'found');allowed=false;const b=await call({url:'https://blog.naver.com/fixture_blog'});assert.equal(b.status,200);assert.equal(calls,5);assert.equal(b.data.posts[0].exposure.cached,true);const c=await call({url:'fixture_blog',offset:5});assert.equal(c.data.posts[5].exposure.state,'error');assert.equal(calls,5);assert.equal(c.data.posts[0].exposure.state,'found');assert.equal((await call({url:'https://127.0.0.1/foo'})).status,400);allowed=true;let released=false;const previousUnlock=store.unlock;store.unlock=async()=>{await new Promise(r=>setTimeout(r,30));await previousUnlock();released=true;};const rank=await call({url:'https://blog.naver.com/fixture_blog/100',keyword:'실제 키워드'},'/api/blog-rank');assert.equal(rank.data.position,1);assert.equal(released,true,'lock must be released before HTTP response');assert.equal(calls,6);allowed=false;const repeat=await call({url:'https://m.blog.naver.com/fixture_blog/100',keyword:'실제 키워드'},'/api/blog-rank');assert.equal(repeat.data.cached,true);assert.equal(calls,6);const limited=await call({url:'https://blog.naver.com/fixture_blog/100',keyword:'다른 키워드'},'/api/blog-rank');assert.equal(limited.data.state,'error');assert.equal(calls,6);}finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
 });


test('all shared provider routes release delayed locks before successful and stale HTTP responses',async()=>{
 const env={VERCEL:'1',KEYWORD_PUBLIC_ORIGIN:'https://keyword.example',SEARCHAD_API_KEY:'fixture',SEARCHAD_SECRET_KEY:'fixture',SEARCHAD_CUSTOMER_ID:'1'};
 const scenarios=[
  {path:'/api/rising',body:null},
  {path:'/api/blog-diagnose',body:{url:'fixture_blog'}},
  {path:'/api/analyze',body:{keyword:'fixture',includeBlog:false,includeTrend:false}},
  {path:'/api/cron/advisor',body:{version:1,period:advisorPeriod(),capturedAt:new Date().toISOString(),rows:advisorTopics.map(topic=>({topic,keyword:'fixture',rank:1,ratio:.01,rankChange:null,period:advisorPeriod()}))}}
 ];
 for(const scenario of scenarios)for(const stale of [false,true]){
  const store=memoryStore();let released=false;const unlock=store.unlock;store.unlock=async value=>{await new Promise(r=>setTimeout(r,10));await unlock(value);released=true;};
  if(stale&&scenario.path==='/api/rising')await store.set('rising',{at:0,value:{items:['saved']}});
  if(stale&&scenario.path==='/api/blog-diagnose')await store.set('blog:'+fingerprint('fixture_blog'),{at:0,value:{blogUrl:'https://blog.naver.com/fixture_blog'}});
  if(stale&&scenario.path==='/api/analyze')await store.set('query:'+fingerprint(JSON.stringify(['fixture',cloudOptions(scenario.body)])),{keyword:'fixture',fetchedAt:'2020-01-01T00:00:00Z',rows:[]});
  if(stale&&scenario.path==='/api/cron/advisor')await store.set('advisor',scenario.body);
  const provider=async()=>{if(stale)throw Error('fixture provider failure');return {items:[]};};
  const handler=createPublicHandler({env,store,risingProvider:provider,blogDiagnoser:async()=>{await provider();return {blogUrl:'https://blog.naver.com/fixture_blog'};},providers:{keywords:async()=>{await provider();return [];}}});
  const headers={host:'keyword.example','x-vercel-forwarded-for':'203.0.113.1','content-type':'application/json'};
  if(scenario.path==='/api/cron/advisor'){const token='x'.repeat(43);headers.authorization='Bearer '+token;await store.set('daily-cron-auth',fingerprint(token));}
  let status,data,releasedAtResponse;
  await handler({url:scenario.path,method:scenario.body?'POST':'GET',headers,body:scenario.body??undefined},{appendHeader(){},writeHead(value){status=value;},end(value){releasedAtResponse=released;data=JSON.parse(value);}});
  assert.equal(status,200,scenario.path);assert.equal(releasedAtResponse,true,scenario.path+' response waits for unlock');
  if(stale&&scenario.path!=='/api/cron/advisor')assert.equal(data.stale,true,scenario.path+' retains saved result');
  if(stale&&scenario.path==='/api/cron/advisor')assert.equal(data.skipped,true);
 }
});
