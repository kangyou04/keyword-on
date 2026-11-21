import test from 'node:test';
import assert from 'node:assert/strict';
import {advisorTopics,advisorPeriod,validateAdvisorSnapshot,collectAdvisorTopics} from '../src/keyword-advisor-cloud.mjs';
const now=Date.parse('2026-10-22T21:17:00Z');
const topTwenty=(query,rankChange=null)=>Array.from({length:20},(_,i)=>({query:query+' '+(i+1),rank:i+1,ratio:.01,rankChange}));
const snapshot=()=>({version:1,period:advisorPeriod(now),capturedAt:new Date(now).toISOString(),rows:advisorTopics.map(topic=>({topic,keyword:'example',rank:1,ratio:.01,rankChange:2,period:advisorPeriod(now)}))});
test('advisor accepts all 32 topics and strips cookies/private fields',()=>{const value=snapshot();value.cookie='private';value.rows[0].token='private';const clean=validateAdvisorSnapshot(value,now);assert.equal(clean.coverage.collected,32);assert.ok(!JSON.stringify(clean).includes('private'));assert.equal(clean.rows[0].changeText,'↑2');});
test('advisor rejects incomplete, duplicate, expired, zero-row and invalid ratio snapshots',()=>{const value=snapshot();assert.throws(()=>validateAdvisorSnapshot({...value,rows:value.rows.slice(1)},now));assert.throws(()=>validateAdvisorSnapshot({...value,rows:[...value.rows,value.rows[0]]},now));assert.throws(()=>validateAdvisorSnapshot({...value,period:'2020-01-01'},now));assert.throws(()=>validateAdvisorSnapshot({...value,rows:[]},now));value.rows[0].ratio=NaN;assert.throws(()=>validateAdvisorSnapshot(value,now));});
test('collector makes 11 bounded requests and returns complete same-period snapshot',async()=>{let calls=0,delays=0;const value=await collectAdvisorTopics({cookie:'fixture',now:()=>now,sleep:async()=>{delays++;},fetchImpl:async url=>{calls++;const topics=url.searchParams.get('categories').split(',');return {ok:true,status:200,text:async()=>JSON.stringify({parameters:{date:advisorPeriod(now)},data:topics.map(category=>({category,queryList:topTwenty(category+' keyword')}))})};}});assert.equal(calls,11);assert.equal(delays,10);assert.equal(value.rows.length,640);});
test('collector stops immediately on denied login and missing topic without retry or partial result',async()=>{let calls=0;await assert.rejects(collectAdvisorTopics({cookie:'fixture',now:()=>now,fetchImpl:async()=>{calls++;return {status:403,ok:false};}}),/로그인/);assert.equal(calls,1);await assert.rejects(collectAdvisorTopics({cookie:'fixture',now:()=>now,fetchImpl:async()=>({status:200,ok:true,text:async()=>JSON.stringify({parameters:{date:advisorPeriod(now)},data:[]})})}),/일부 주제/);});
test('official rank changes preserve rises from outside the old top twenty',async()=>{
 const value=await collectAdvisorTopics({cookie:'fixture',now:()=>now,sleep:async()=>{},fetchImpl:async url=>{assert.equal(url.searchParams.get('hasRankChange'),'true');assert.equal(url.searchParams.get('limit'),'20');return {ok:true,status:200,text:async()=>JSON.stringify({parameters:{date:advisorPeriod(now)},data:url.searchParams.get('categories').split(',').map(category=>({category,queryList:topTwenty('outside previous top 20',68)}))})};}});
 assert.ok(value.rows.every(row=>row.changeText==='↑68'));assert.equal(value.changeSource,'NAVER official rankChange');assert.equal(validateAdvisorSnapshot(value,now).changeSource,value.changeSource);
});
test('missing official rank changes fail closed rather than inventing new entries',async()=>{
 await assert.rejects(collectAdvisorTopics({cookie:'fixture',now:()=>now,sleep:async()=>{},fetchImpl:async url=>({ok:true,status:200,text:async()=>JSON.stringify({parameters:{date:advisorPeriod(now)},data:url.searchParams.get('categories').split(',').map(category=>({category,queryList:topTwenty('unknown change').map(({rankChange,...row})=>row)}))})})}),/순위 변화/);
});

test('collector refuses a topic with only 19 results or duplicate ranks instead of replacing good data',async()=>{
 for(const truncate of [rows=>rows.slice(0,19),rows=>rows.map(row=>({...row,rank:1}))]){
  let calls=0;
  await assert.rejects(collectAdvisorTopics({cookie:'fixture',now:()=>now,sleep:async()=>{},fetchImpl:async url=>{calls++;return {ok:true,status:200,text:async()=>JSON.stringify({parameters:{date:advisorPeriod(now)},data:url.searchParams.get('categories').split(',').map(category=>({category,queryList:truncate(topTwenty(category))}))})};}}),/상위 20개/);
  assert.equal(calls,1);
 }
});

test('collector retries one temporary source failure without weakening complete snapshot validation',async()=>{
 let calls=0;
 const snapshot=await collectAdvisorTopics({cookie:'fixture',now:()=>now,sleep:async()=>{},fetchImpl:async url=>{
  if(++calls===1)return {status:503,ok:false};
  return {status:200,ok:true,text:async()=>JSON.stringify({parameters:{date:advisorPeriod(now)},data:url.searchParams.get('categories').split(',').map(category=>({category,queryList:topTwenty(category)}))})};
 }});
 assert.equal(calls,12);
 assert.equal(snapshot.rows.length,640);
});
