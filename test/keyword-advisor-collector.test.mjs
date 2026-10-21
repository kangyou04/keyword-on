import test from 'node:test';
import assert from 'node:assert/strict';
import { createAdvisorCollector, normalizeAdvisorPayload } from '../src/keyword-advisor-collector.mjs';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
test('advisor normalization preserves response ranks and ratio without inventing search volume', () => {
 const rows = normalizeAdvisorPayload({data:[{category:'여행',items:[{query:'제주',rank:2,ratio:0.17,rankChange:3}]}]}, {date:'2026-10-20',service:'naver_blog'});
 assert.equal(rows[0].keyword,'제주');assert.equal(rows[0].rank,2);assert.equal(rows[0].ratio,0.17);assert.equal(rows[0].category,'여행');assert.equal(rows[0].totalSearch,undefined);assert.match(rows[0].metricLabel,/전체 검색량 아님/);
 assert.deepEqual(normalizeAdvisorPayload({status:'fail'},{}),[]);
});
test('collector captures allowed response only, persists no headers and stops on expiry', async () => {
 const dir=await mkdtemp(join(tmpdir(),'advisor-collector-'));let last;const methods=[], scheduled=[], cleared=[];
 const scheduler={setTimeout(callback,delay){const handle={callback,delay,at:Date.now(),unref(){}};scheduled.push(handle);return handle;},clearTimeout(handle){if(handle)cleared.push(handle);}};
 class Socket extends EventTarget {
  readyState=0;
  constructor(){super();last=this;queueMicrotask(()=>{this.readyState=1;this.dispatchEvent(new Event('open'));});}
  emit(method,params){this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify({method,params})}));}
  send(text){const request=JSON.parse(text);methods.push(request.method);queueMicrotask(()=>this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify({id:request.id,result:request.method==='Network.getResponseBody'?{body:JSON.stringify({data:[{category:'f_05',queryList:[{query:'제주',rank:1,ratio:0.12,rankChange:null}]}]}),base64Encoded:false}:{}})})));}
  close(){this.readyState=3;this.dispatchEvent(new Event('close'));}
 }
 const collector=createAdvisorCollector({cdpEndpoint:'http://127.0.0.1:9222',dataDir:dir,captureWindowMs:0,scheduler,WebSocketImpl:Socket,fetchImpl:async()=>new Response(JSON.stringify([{type:'page',url:'https://creator-advisor.naver.com/naver_blog/my-channel/trends',webSocketDebuggerUrl:'ws://127.0.0.1:9222/devtools/page/1'}]))});
 try{
  await collector.start();
  assert.equal(scheduled.length,1);assert.equal(scheduled[0].delay,1800000);assert.ok(Math.abs(Date.parse(collector.getStatus().nextRunAt)-(scheduled[0].at+scheduled[0].delay))<100);
  await collector.collectNow();assert.equal(scheduled.length,2);assert.ok(cleared.includes(scheduled[0]));assert.ok(Math.abs(Date.parse(collector.getStatus().nextRunAt)-(scheduled[1].at+scheduled[1].delay))<100);
  last.emit('Network.responseReceived',{requestId:'private',response:{url:'https://creator-advisor.naver.com/api/v6/home/realtime-summary',status:200,mimeType:'application/json'}});
  last.emit('Network.loadingFinished',{requestId:'private',encodedDataLength:10});
  assert.equal(methods.includes('Network.getResponseBody'),false);
  last.emit('Network.responseReceived',{requestId:'ok',response:{url:'https://creator-advisor.naver.com/api/v6/trend/demo?age=05&gender=f&metric=cv&date=2026-10-20',status:200,mimeType:'application/json',headers:{Cookie:'DO_NOT_STORE'}}});
  last.emit('Network.loadingFinished',{requestId:'ok',encodedDataLength:100});
  for(let i=0;i<40&&!(await collector.getData()).rows.length;i++)await new Promise(r=>setTimeout(r,5));
  const data=await collector.getData();assert.equal(data.version,1);assert.equal(data.rows.length,1);assert.equal(data.rows[0].topic,'');assert.equal(data.rows[0].category,'');assert.equal(data.rows[0].age,'30-34세');assert.equal(data.rows[0].gender,'여자');assert.equal(data.rows[0].ageCode,'05');assert.equal(data.rows[0].metric,'cv');assert.equal(data.rows[0].share,12);assert.equal(data.rows[0].period,'2026-10-20');assert.equal(data.rows[0].changeText,'new');
  await collector.stop();assert.equal(collector.getStatus().nextRunAt,null);assert.ok(cleared.includes(scheduled[1]));const saved=await readFile(join(dir,'advisor-live.json'),'utf8');assert.ok(!saved.includes('DO_NOT_STORE'));assert.ok(!methods.some(method=>/Cookie|Headers|Runtime.evaluate/.test(method)));
  await collector.start();last.emit('Network.responseReceived',{requestId:'expiry',response:{url:'https://creator-advisor.naver.com/api/v6/trend/category',status:403,mimeType:'application/json'}});assert.equal(collector.getStatus().state,'needs_login');assert.equal(collector.getStatus().running,false);assert.equal(collector.getStatus().nextRunAt,null);
 }finally{await collector.stop();await rm(dir,{recursive:true,force:true});}
});
test('collector rejects remote CDP endpoints and pauses for official login', async () => {
 assert.throws(()=>createAdvisorCollector({cdpEndpoint:'http://example.com:9222',dataDir:'unused'}),/로컬 CDP/);
 let requests=0; const collector=createAdvisorCollector({cdpEndpoint:'http://127.0.0.1:9222',dataDir:'unused',fetchImpl:async()=>{requests++;return new Response(JSON.stringify([{type:'page',url:'https://creator-advisor.naver.com/introduction',webSocketDebuggerUrl:'ws://127.0.0.1:9222/devtools/page/1'}]));}});
 assert.equal((await collector.start()).state,'needs_login');assert.equal(requests,1);await collector.collectNow();assert.equal(requests,1);assert.deepEqual((await collector.getData()).rows,[]);await collector.stop();
});
