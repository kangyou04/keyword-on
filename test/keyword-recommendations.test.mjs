import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRecommendations } from '../src/keyword-recommendations.mjs';
test('home recommendation reads are free, cached candidates are reused, hourly and daily checks persist across restart',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'keyword-recommendations-'));let clock=Date.parse('2026-10-21T00:00:00Z'),calls=0;
 const options={dataDir:dir,now:()=>clock,dailyChecks:6,credentials:()=>({searchad:{},naver:{}}),entries:()=>[{fetchedAt:new Date(clock).toISOString(),result:{rows:Array.from({length:12},(_,i)=>({keyword:'candidate'+i,totalSearch:2000+i,blogCount:null}))}}],candidates:async()=>[],providers:{keywords:async()=>{throw new Error('must reuse cache');},blog:async()=>{calls++;return 10000;}}};
 try{const engine=await createRecommendations(options);await Promise.all([engine.tick(),engine.tick()]);assert.equal(calls,5);assert.equal(engine.snapshot().items.length,5);for(let i=0;i<10;i++)engine.snapshot();assert.equal(calls,5);
 const resumed=await createRecommendations(options);await resumed.tick();assert.equal(calls,5);
 clock+=3600001;await resumed.tick();assert.equal(calls,6);assert.equal(resumed.snapshot().items.length,6);
 clock+=3600001;await resumed.tick();assert.equal(calls,6);assert.match(resumed.snapshot().message,/오늘 자동 점검/);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('seed expansion stops at daily cap and quota failure preserves previously verified recommendation',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'keyword-recommendation-seed-'));let clock=Date.parse('2026-10-21T00:00:00Z'),seeds=0;
 const config={dataDir:dir,now:()=>clock,dailySeeds:1,credentials:()=>({searchad:{},naver:{}}),entries:()=>[],candidates:async()=>[{keyword:'seed'}],providers:{keywords:async()=>{seeds++;return [{keyword:'verified',totalSearch:2000}];},blog:async()=>1000}};
 try{const engine=await createRecommendations(config);await engine.tick();assert.equal(seeds,1);assert.equal(engine.snapshot().items.length,1);
 clock+=3600001;await engine.tick();assert.equal(seeds,1);
 clock+=86400001;const resumed=await createRecommendations({...config,providers:{...config.providers,blog:async()=>{throw Object.assign(new Error('budget'),{protection:true});}}});await resumed.tick();assert.equal(resumed.snapshot().items.length,1);assert.equal(resumed.snapshot().items[0].stale,true);assert.match(resumed.snapshot().message,/呼出|호출 한도/);
 }finally{await rm(dir,{recursive:true,force:true});}
});
