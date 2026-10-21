import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createKeywordServer} from '../src/keyword-server.mjs';
import {adminCookie} from './keyword-auth-helper.mjs';
test('visitors can delete their own cache-backed history without admin and cannot see or delete another browser history',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'keyword-owner-'));let calls=0;
 const server=await createKeywordServer({dataDir:dir,recommendationOptions:{enabled:false},providers:{keywords:async(_,keyword)=>{calls++;return [{keyword,totalSearch:1000}];}}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}`;
 const client=()=>{let cookie='';return async(path,method='GET',body)=>{const response=await fetch(base+path,{method,headers:{Cookie:cookie,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});const value=response.headers.getSetCookie().find(v=>v.startsWith('keyword_visitor='));if(value)cookie=value.split(';')[0];return response;};};
 try{const admin=await adminCookie(base,dir);await fetch(base+'/api/settings',{method:'PUT',headers:{Cookie:admin,'Content-Type':'application/json'},body:JSON.stringify({searchad:{apiKey:'fixture',secretKey:'fixture',customerId:'1'}})});
 const a=client(),b=client(),query={keyword:'coffee',includeBlog:false,includeTrend:false};
 assert.equal((await a('/api/analyze','POST',query)).status,200);assert.equal((await(await b('/api/history')).json()).items.length,0);
 const firstA=(await(await a('/api/history')).json()).items[0];assert.equal('ownerId' in firstA,false);
 assert.equal((await(await b('/api/analyze','POST',query)).json()).source,'cache');assert.equal(calls,1);
 const firstB=(await(await b('/api/history')).json()).items[0];assert.notEqual(firstA.id,firstB.id);
 assert.equal((await a('/api/history/'+firstB.id,'DELETE')).status,404);
 assert.equal((await a('/api/history/'+firstA.id,'DELETE')).status,200);
 assert.equal((await(await a('/api/history')).json()).items.length,0);assert.equal((await(await b('/api/history')).json()).items.length,1);
 assert.equal((await(await a('/api/analyze','POST',query)).json()).source,'cache');assert.equal(calls,1);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(dir,{recursive:true,force:true});}
});
