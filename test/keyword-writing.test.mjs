import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeInterests,recommendationPool,pageRecommendations,trendKind,buildWritingPlan,normalizeWritingPlans,writingPlanText} from '../src/keyword-web/writing-model.js';
const now=Date.parse('2026-10-22T10:00:00+09:00');
const row=(keyword,extra={})=>({keyword,totalSearch:2000,blogCount:4000,checkedAt:new Date(now).toISOString(),...extra});
test('interests use exact observed topic connections and never fill an empty subject with other fields',()=>{
 const items=[row('커피머신 사용법'),row('운동화'),row('자료 없는 키워드')],advisor={rows:[{keyword:'커피머신사용법',topic:'상품리뷰'},{keyword:'커피머신 사용법',topic:'IT·컴퓨터'},{keyword:'운동화',topic:'패션·미용'}]};
 assert.deepEqual(normalizeInterests(['상품리뷰','상품리뷰','bad']),['상품리뷰']);
 assert.deepEqual(recommendationPool(items,advisor,['상품리뷰'],now).map(item=>item.keyword),['커피머신 사용법']);
 assert.deepEqual(recommendationPool(items,advisor,['스포츠'],now),[]);
 assert.equal(recommendationPool(items,advisor,[],now).length,3);
});
test('home pages contain at most six distinct current candidates and exclude uncertain metrics and expired evidence',()=>{
 const items=Array.from({length:13},(_,i)=>row('주제 '+i));items.push(row('주제 0'),row('만료',{checkedAt:new Date(now-48*3600000).toISOString()}),row('미조회',{blogCount:null}),row('범위',{totalSearch:'<10'}),row('미래',{checkedAt:new Date(now+1).toISOString()}));
 const pool=recommendationPool(items,{},[],now);assert.equal(pool.length,13);
 assert.deepEqual([0,1,2,3].map(page=>pageRecommendations(pool,page).length),[6,6,1,6]);
 assert.equal(new Set([...pageRecommendations(pool,0),...pageRecommendations(pool,1)].map(item=>item.keyword)).size,12);
 assert.equal(recommendationPool([row('일반'),row('구체적 사용법')],{},[],now)[0].keyword,'구체적 사용법');
});
test('trend labels require actual timely signals or six months of stable measurements, never a name heuristic',()=>{
 assert.equal(trendKind(row('크리스마스'),{},now).label,'추세 미확인');
 assert.equal(trendKind(row('커피'),{period:'2026-10-21',rows:[{keyword:'커피',changeText:'new'}]},now).label,'시기성 주제');
 assert.equal(trendKind(row('커피'),{period:'2026-09-01',rows:[{keyword:'커피',changeText:'new'}]},now).label,'추세 미확인');
 const trend=Array.from({length:6},(_,i)=>({period:`2026-${String(i+5).padStart(2,'0')}-01`,ratio:50}));
 assert.equal(trendKind(row('커피',{trend}),{},now).label,'꾸준한 주제');
 assert.equal(trendKind(row('커피',{trend:trend.slice(0,2)}),{},now).label,'추세 미확인');
});
test('writing directions change titles and outline while experience requires explicit consent',()=>{
 const item=row('커피머신 사용법'),info=buildWritingPlan(item),compare=buildWritingPlan(item,'compare'),criteria=buildWritingPlan(item,'criteria');
 assert.notDeepEqual(info.titles,compare.titles);assert.notDeepEqual(compare.outline,criteria.outline);
 assert.throws(()=>buildWritingPlan(item,'experience'),/직접 경험/);assert.throws(()=>buildWritingPlan(item,'toString'));
 const experience=buildWritingPlan(item,'experience',true);assert.equal(experience.experience,true);assert.equal(info.titles.length,3);assert.equal(info.outline.length,4);
 assert.ok(writingPlanText(info).includes('규칙 기반'));assert.ok(!writingPlanText(info).includes('내돈내산'));
});
test('stored writing examples survive a JSON round-trip and reject malformed or unconfirmed experience records',()=>{
 const plan={...buildWritingPlan(row('커피머신'),'criteria'),id:'fixture-1',savedAt:new Date(now).toISOString(),checkedAt:new Date(now).toISOString(),totalSearch:2000,blogCount:4000};
 const restored=normalizeWritingPlans(JSON.parse(JSON.stringify([plan,plan,{...plan,id:'fixture-2',direction:'experience',experience:false}])));
 assert.equal(restored.length,1);assert.deepEqual(restored[0].titles,plan.titles);assert.deepEqual(restored[0].outline,plan.outline);
 assert.deepEqual(normalizeWritingPlans({}),[]);assert.deepEqual(normalizeWritingPlans([{...plan,id:'bad',titles:['broken']}]),[]);
});
