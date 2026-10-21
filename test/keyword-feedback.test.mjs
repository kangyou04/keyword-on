import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createKeywordServer} from '../src/keyword-server.mjs';
import {adminCookie} from './keyword-auth-helper.mjs';
test('feedback is private, persisted, validated and submission rate limited',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'keyword-feedback-'));let server,base;
 const start=async()=>{server=await createKeywordServer({dataDir:dir,providers:{},recommendationOptions:{enabled:false}});await new Promise(r=>server.listen(0,'127.0.0.1',r));base=`http://127.0.0.1:${server.address().port}`;};
 const stop=async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));};
 const post=body=>fetch(base+'/api/feedback',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 try{await start();assert.equal((await post({title:'bad'})).status,400);
 const content={category:'오류 신고',title:'<script>test</script>',message:'테스트 전용 비공개 오류 접수입니다.'};const submitted=await post(content);assert.equal(submitted.status,201);const receipt=await submitted.json();assert.equal('messageBody' in receipt,false);
 assert.equal((await post(content)).status,429);assert.equal((await fetch(base+'/api/feedback')).status,401);assert.equal((await fetch(base+'/api/feedback/'+receipt.id)).status,404);
 let cookie=await adminCookie(base,dir),items=(await(await fetch(base+'/api/feedback',{headers:{Cookie:cookie}})).json()).items;assert.equal(items.length,1);assert.equal(items[0].message,content.message);assert.equal('client' in items[0],false);
 await stop();await start();cookie=await adminCookie(base,dir);items=(await(await fetch(base+'/api/feedback',{headers:{Cookie:cookie}})).json()).items;assert.equal(items.length,1);
 }finally{if(server?.listening)await stop();await rm(dir,{recursive:true,force:true});}
});
