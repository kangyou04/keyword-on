import test from 'node:test';
import assert from 'node:assert/strict';
import {advisorCohorts,validateAdvisorDemographics,collectAdvisorDemographics,demoIsCurrent} from '../src/keyword-advisor-demo.mjs';
import {validateAdvisorSnapshot,advisorTopics} from '../src/keyword-advisor-cloud.mjs';
const now=Date.parse('2026-10-23T00:00:00Z'),period='2026-10-22';
const queryList=()=>Array.from({length:20},(_,i)=>({query:'키워드 '+i,rank:i+1,ratio:.01,rankChange:i===0?null:i===1?68:-1}));
const fixture=()=>({period,capturedAt:new Date(now).toISOString(),rows:advisorCohorts.flatMap(c=>queryList().map(r=>({...c,period,keyword:r.query,rank:r.rank,ratio:r.ratio,rankChange:r.rankChange})))});
test('all 22 cohorts validate into 440 public rows with correct labels and official rank changes',()=>{
 const raw=fixture();raw.cookie='private';raw.rows[0].token='private';const clean=validateAdvisorDemographics(raw,now);
 assert.equal(clean.coverage.collected,22);assert.equal(clean.rows.length,440);assert.equal(clean.rows[0].ageLabel,'0-12세');assert.equal(clean.rows.at(-1).ageLabel,'60세 이상');assert.equal(clean.rows.at(-1).genderLabel,'남자');assert.equal(clean.rows[1].changeText,'↑68');assert.equal(clean.rows[0].changeText,'new');assert.ok(!JSON.stringify(clean).includes('private'));assert.equal(demoIsCurrent(clean,period),true);assert.equal(demoIsCurrent(clean,'2026-10-23'),false);
 const parent=validateAdvisorSnapshot({version:1,period,capturedAt:new Date(now).toISOString(),rows:advisorTopics.map(topic=>({topic,keyword:'sample',period,rank:1,ratio:.01,rankChange:0})),demographics:raw},now);
 assert.equal(parent.demographics.rows.length,440);
});
test('invalid or missing cohorts never become a successful demographic snapshot',()=>{
 for(const mutate of [v=>v.rows.pop(),v=>v.rows[0].age='00',v=>v.rows[0].gender='unknown',v=>v.rows[0].rankChange=undefined,v=>v.rows[0].ratio=NaN,v=>v.rows[0].rank=2,v=>v.rows[0].period='2020-01-01']){const v=fixture();mutate(v);assert.throws(()=>validateAdvisorDemographics(v,now));}
});
test('daily demographic collection is bounded to 22 exact cohort requests and 21 pauses',async()=>{
 let calls=0,pauses=0;const value=await collectAdvisorDemographics({period,now:()=>now,sleep:async()=>{pauses++;},fetchImpl:async url=>{calls++;const p=Object.fromEntries(url.searchParams);assert.equal(url.pathname,'/api/v6/trend/demo');assert.equal(p.hasRankChange,'true');assert.equal(p.limit,'20');return {ok:true,status:200,text:async()=>JSON.stringify({parameters:p,data:[{category:p.gender+'_'+p.age,queryList:queryList()}]})};}});
 assert.equal(calls,22);assert.equal(pauses,21);assert.equal(value.rows.length,440);
});
test('denied login, mismatched cohort, missing rows and missing rank change stop collection',async()=>{
 let calls=0;await assert.rejects(collectAdvisorDemographics({period,now:()=>now,fetchImpl:async()=>{calls++;return {ok:false,status:403};}}),/로그인/);assert.equal(calls,1);
 for(const mutate of [p=>p.parameters.age='99',p=>p.data[0].queryList.pop(),p=>delete p.data[0].queryList[0].rankChange])await assert.rejects(collectAdvisorDemographics({period,now:()=>now,sleep:async()=>{},fetchImpl:async url=>{const p={parameters:Object.fromEntries(url.searchParams),data:[{category:url.searchParams.get('gender')+'_'+url.searchParams.get('age'),queryList:queryList()}]};mutate(p);return {ok:true,status:200,text:async()=>JSON.stringify(p)};}}));
});
