import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createKeywordServer } from '../src/keyword-server.mjs';
import { createProtection } from '../src/keyword-protection.mjs';
import { adminCookie } from './keyword-auth-helper.mjs';

test('anonymous management is denied, shared cache bypasses live limits, budgets survive restart and stale fallback preserves conditions',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'keyword-protection-'));let calls=0,server,base;
  const start=async()=>{server=await createKeywordServer({dataDir:dir,providers:{keywords:async(_,keyword)=>{calls++;return [{keyword,rank:1,pcSearch:10,mobileSearch:20,totalSearch:30}];}},protectionOptions:{perDay:1,budgets:{searchad:[1,1],blog:[1,1],trend:[1,1]}}});await new Promise(r=>server.listen(0,'127.0.0.1',r));base=`http://127.0.0.1:${server.address().port}`;};
  const stop=async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));};
  const post=(path,body,headers={})=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
  try{
    await start();
    for(const path of ['/api/settings','/api/connections/test','/api/advisor/stop','/api/import'])assert.equal((await fetch(base+path,{method:path==='/api/settings'?'PUT':'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,401);
    assert.equal((await fetch(base+'/api/admin/usage')).status,401);
    assert.equal((await post('/api/admin/login',{password:'wrong'})).status,401);
    const cookie=await adminCookie(base,dir);assert.match(cookie,/keyword_admin=/);
    await fetch(base+'/api/settings',{method:'PUT',headers:{'Content-Type':'application/json',Cookie:cookie},body:JSON.stringify({searchad:{apiKey:'fixture',secretKey:'fixture',customerId:'1'}})});
    const query=keyword=>post('/api/analyze',{keyword,includeBlog:false,includeTrend:false});
    assert.equal((await query('coffee')).status,200);
    assert.equal((await(await query('coffee')).json()).source,'cache');
    assert.equal((await query('tea')).status,429);assert.equal(calls,1);
    assert.equal((await(await post('/api/analyze',{keyword:'coffee',includeBlog:false,includeTrend:false,refresh:true})).json()).source,'cache');assert.equal(calls,1);
    const usage=await(await fetch(base+'/api/admin/usage',{headers:{Cookie:cookie}})).json();assert.equal(usage.monthly.searchad,1);
    await post('/api/admin/logout',{}, {Cookie:cookie});assert.equal((await fetch(base+'/api/admin/usage',{headers:{Cookie:cookie}})).status,401);
    await stop();
    const cache=JSON.parse(await readFile(join(dir,'query-cache.json'),'utf8'));cache[0].fetchedAt='2020-01-01T00:00:00Z';cache[0].result.fetchedAt=cache[0].fetchedAt;await writeFile(join(dir,'query-cache.json'),JSON.stringify(cache));
    await start();
    const fallback=await(await query('coffee')).json();assert.equal(fallback.source,'cache');assert.equal(fallback.stale,true);assert.equal(fallback.rows[0].totalSearch,30);assert.match(fallback.warnings.join(' '),/저장된 결과/);
    assert.equal((await query('tea')).status,429);assert.equal(calls,1);
    assert.equal((await post('/api/analyze',{keyword:'coffee',includeBlog:true,includeTrend:false})).status,429);
  }finally{if(server.listening)await stop();await rm(dir,{recursive:true,force:true});}
});

test('atomic budget reservations fail closed across concurrent calls and roll over on Korean date boundaries',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'keyword-budget-'));let clock=Date.parse('2026-10-21T14:59:00Z');
 try{const p=await createProtection(dir,{now:()=>clock,budgets:{searchad:[1,2]}});
 const results=await Promise.allSettled([p.reserve('searchad'),p.reserve('searchad')]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 clock=Date.parse('2026-10-21T15:01:00Z');await p.reserve('searchad');assert.equal(p.usage().daily.searchad,1);assert.equal(p.usage().monthly.searchad,2);
 clock=Date.parse('2026-10-22T15:01:00Z');await assert.rejects(p.reserve('searchad'),e=>e.protection);assert.equal(p.usage().monthly.searchad,2);
 const again=await createProtection(dir,{now:()=>clock,budgets:{searchad:[1,2]}});await assert.rejects(again.reserve('searchad'),e=>e.protection);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('IP limit ignores spoofed forwarding headers and remains effective after restart',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'keyword-ip-'));const req={socket:{remoteAddress:'127.0.0.1'},headers:{'x-forwarded-for':'1.2.3.4'}};
 try{const p=await createProtection(dir,{perDay:1});await p.admit(req);req.headers['x-forwarded-for']='9.9.9.9';await assert.rejects(p.admit(req),e=>e.protection);const again=await createProtection(dir,{perDay:1});await assert.rejects(again.admit(req),e=>e.protection);}finally{await rm(dir,{recursive:true,force:true});}
});
