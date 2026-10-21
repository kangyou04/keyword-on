import test from 'node:test';
import assert from 'node:assert/strict';
import {freshRecommendations,refreshDailyRecommendations} from '../src/keyword-daily-recommendations.mjs';
const timestamp=Date.parse('2026-10-21T21:00:00Z');
const good=(keyword='good',checkedAt=new Date(timestamp).toISOString())=>({keyword,totalSearch:2000,blogCount:1000,checkedAt,volumeAt:checkedAt});
function setup({denied=false,failure=false}={}){const map=new Map([['recommendations',{items:[good('expired',new Date(timestamp-3*86400000).toISOString())]}]]);let locked=false;const calls={keywords:0,blog:0};return {map,calls,args:{now:()=>timestamp,db:{get:async k=>map.get(k),set:async(k,v)=>map.set(k,v),reserve:async()=>!denied,lock:async()=>locked?null:(locked=true,'lock'),unlock:async()=>{locked=false;}},providers:{keywords:async()=>{calls.keywords++;if(failure)throw Error('private provider error');return Array.from({length:30},(_,i)=>({...good('candidate'+i),blogCount:null,totalSearch:2000+i}));},blog:async()=>{calls.blog++;return 1000;}},config:{searchad:{},naver:{}},budgets:{searchad:[2,60],blog:[12,360]},risingProvider:async()=>({items:[{keyword:'fresh trend'}]})}};}
test('daily recommendations cap calls, drop expired rows and persist once per KST day',async()=>{const f=setup();const state=await refreshDailyRecommendations(f.args);assert.equal(f.calls.keywords,2);assert.equal(f.calls.blog,12);assert.ok(state.items.length>0);assert.ok(!state.items.some(r=>r.keyword==='expired'));const repeat=await refreshDailyRecommendations(f.args);assert.equal(repeat.skipped,true);assert.equal(f.calls.blog,12);});
test('exhausted shared budget makes no provider calls',async()=>{const f=setup({denied:true});const state=await refreshDailyRecommendations(f.args);assert.deepEqual(f.calls,{keywords:0,blog:0});assert.equal(state.items.length,0);assert.match(state.message,/예산/);});
test('provider failure preserves recent recommendations and removes stale ones',async()=>{const f=setup({failure:true});f.map.get('recommendations').items.push(good());const state=await refreshDailyRecommendations(f.args);assert.deepEqual(state.items.map(r=>r.keyword),['good']);assert.doesNotMatch(state.message,/private/);});
test('public recommendation view expires rows after 48 hours and excludes failed criteria',()=>{assert.equal(freshRecommendations({items:[good(),good('old',new Date(timestamp-48*3600000).toISOString()),{...good('bad'),blogCount:99999999}]},timestamp).items.length,1);});

test('temporary failure retries once after an hour and successful recovery stops further attempts',async()=>{
 const f=setup({failure:true});let clock=timestamp;f.args.now=()=>clock;
 await refreshDailyRecommendations(f.args);assert.equal(f.calls.keywords,1);
 clock+=3599999;assert.equal((await refreshDailyRecommendations(f.args)).skipped,true);assert.equal(f.calls.keywords,1);
 clock++;f.args.providers.keywords=async()=>{f.calls.keywords++;return [{...good('recovered'),blogCount:null}];};
 const recovered=await refreshDailyRecommendations(f.args);assert.equal(recovered.attemptCount,2);assert.equal(recovered.retryable,false);assert.ok(recovered.items.some(r=>r.keyword==='recovered'));
 clock+=3600000;assert.equal((await refreshDailyRecommendations(f.args)).skipped,true);assert.equal(f.calls.keywords,3);
});

test('repeated failure is capped at two daily attempts and budget exhaustion cannot retry',async()=>{
 const f=setup({failure:true});let clock=timestamp;f.args.now=()=>clock;
 await refreshDailyRecommendations(f.args);clock+=3600000;await refreshDailyRecommendations(f.args);clock+=3600000;
 assert.equal((await refreshDailyRecommendations(f.args)).skipped,true);assert.equal(f.calls.keywords,2);
 const denied=setup({denied:true});denied.args.now=()=>clock;await refreshDailyRecommendations(denied.args);clock+=3600000;
 assert.equal((await refreshDailyRecommendations(denied.args)).skipped,true);assert.deepEqual(denied.calls,{keywords:0,blog:0});
});
