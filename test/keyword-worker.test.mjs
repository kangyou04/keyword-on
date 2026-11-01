import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorker} from '../src/keyword-worker.mjs';
import {createCloudStore} from '../src/keyword-cloud-store.mjs';

test('Redis requests support Workers redirect modes without forwarding credentials to redirects',async()=>{
 const seen=[];
 const store=createCloudStore({url:'https://fixture.upstash.io',token:'fixture',fetchImpl:async(url,options)=>{seen.push(options);if(options.redirect==='error')throw TypeError('Unsupported redirect mode');return Response.json({result:1});}});
 assert.equal(await store.limit('fixture',1,60),true);assert.equal(seen[0].redirect,'manual');
 const redirected=createCloudStore({url:'https://fixture.upstash.io',token:'fixture',fetchImpl:async()=>new Response('',{status:302,headers:{location:'https://foreign.example'}})});
 await assert.rejects(redirected.get('fixture'),/거절/);
});

test('Worker leaves static files to assets and preserves the API host and trusted client boundary',async()=>{
 const values=new Map();let assets=0;
 const store={get:async key=>values.get(key),limit:async()=>true};
 const worker=createWorker({store});
 const env={KEYWORD_PUBLIC_ORIGIN:'https://keyword.example',ASSETS:{fetch:async()=>{assets++;return new Response('static');}}};
 assert.equal(await(await worker.fetch(new Request('https://keyword.example/'),env)).text(),'static');
 assert.equal(assets,1);
 const request=(url,headers={})=>worker.fetch(new Request(url,{headers}),env);
 assert.equal((await request('https://keyword.example/api/status',{'x-vercel-forwarded-for':'203.0.113.1'})).status,403);
 assert.equal((await request('https://wrong.example/api/status',{'cf-connecting-ip':'203.0.113.1'})).status,403);
 assert.equal((await request('https://keyword.example/api/status',{'cf-connecting-ip':'203.0.113.1',origin:'https://wrong.example'})).status,403);
 const response=await request('https://keyword.example/api/status',{'cf-connecting-ip':'203.0.113.1'});
 assert.equal(response.status,200);assert.match(response.headers.get('set-cookie'),/HttpOnly; Secure/);
 assert.equal((await response.json()).publicDeployment,true);
});

test('Worker streams bounded bodies and keeps existing JSON validation',async()=>{
 const worker=createWorker({store:{get:async()=>null,limit:async()=>true}});
 const env={KEYWORD_PUBLIC_ORIGIN:'https://keyword.example'};
 const send=body=>worker.fetch(new Request('https://keyword.example/api/admin/login',{method:'POST',headers:{'cf-connecting-ip':'203.0.113.1','content-type':'application/json'},body}),env);
 assert.equal((await send('{')).status,400);
 assert.equal((await send('x'.repeat(16385))).status,413);
});
