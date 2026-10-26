import test from 'node:test';
import assert from 'node:assert/strict';
import {postImprovement} from '../src/keyword-web/post-improvement.js';
const metrics=(characters=1000,photos=4,keywordCount=4)=>({characters,photos,keywordCount});
const data=(own,peers=Array(6).fill(null).map(()=>metrics()))=>({target:{url:'https://blog.naver.com/mine/1',state:'ok',metrics:own},rows:peers.map((metrics,i)=>({url:`https://blog.naver.com/other/${i}`,state:'ok',metrics})),average:metrics(1000,4,4)});
test('high per-character repetition prompts review with observed evidence, not an SEO penalty verdict',()=>{
 const advice=postImprovement(data(metrics(1000,2,30)));assert.equal(advice.signal,'review');assert.equal(advice.ownDensity,30);assert.equal(advice.peerMedian,4);assert.equal(advice.items[0].tone,'caution');assert.match(advice.items[0].action,/필요한 설명은 유지/);
});
test('a longer post with more occurrences is not flagged when density is comparable',()=>{
 const advice=postImprovement(data(metrics(10000,20,30)));assert.equal(advice.signal,'no_signal');assert.equal(advice.ownDensity,3);assert.equal(advice.items[0].tone,'neutral');assert.match(advice.items[1].title,/핵심 답변/);
});
test('shorter and less illustrated posts receive completeness and visual-purpose checks, not numerical targets',()=>{
 const advice=postImprovement(data(metrics(600,1,2)));assert.match(advice.items[1].action,/이미 충분히 답했다면 현재 길이를 유지/);assert.match(advice.items[2].action,/장식용·중복 사진을 늘리지는/);assert.equal(advice.items.length,3);
});
test('insufficient samples, short texts and zero median do not manufacture an overuse signal',()=>{
 assert.equal(postImprovement(data(metrics(1000,1,20),Array(4).fill(metrics()))).signal,'insufficient');
 assert.equal(postImprovement(data(metrics(100,1,20))).signal,'insufficient');
 const value=postImprovement(data(metrics(1000,1,20),Array(6).fill(metrics(1000,1,0))));assert.equal(value.signal,'insufficient');assert.equal(value.peerMedian,0);
});
test('own post is excluded from the median and missing peer metrics stay unknown',()=>{
 const value=data(metrics(1000,1,30));value.rows.push({url:value.target.url,state:'ok',metrics:metrics(1,1,1000)},{url:'missing',state:'unavailable',metrics:null});const result=postImprovement(value);assert.equal(result.peerCount,6);assert.equal(result.peerMedian,4);assert.equal(result.signal,'review');
});
test('median limits outlier influence and preserves the supplied data',()=>{
 const value=data(metrics(1000,1,10),[metrics(1000,1,2),metrics(1000,1,2),metrics(1000,1,2),metrics(1000,1,2),metrics(1000,1,200)]);const before=JSON.stringify(value);assert.equal(postImprovement(value).peerMedian,2);assert.equal(JSON.stringify(value),before);
});
test('recommendations use the supplied comparison without making another API request',()=>{
 const previous=globalThis.fetch;let calls=0;globalThis.fetch=()=>{calls++;throw Error('unexpected request');};
 try{assert.equal(postImprovement(data(metrics(1000,1,30))).signal,'review');assert.equal(calls,0);}finally{globalThis.fetch=previous;}
});
test('zero occurrences describe exact matching only, while missing own metrics cannot generate advice',()=>{
 const zero=postImprovement(data(metrics(1000,1,0)));assert.equal(zero.signal,'not_used');assert.match(zero.items[0].action,/억지로 추가할 필요는 없습니다/);assert.equal(postImprovement({target:{state:'unavailable',metrics:null}}).state,'unavailable');assert.equal(postImprovement(data(metrics(0,1,5))).state,'unavailable');
});
test('cached prior data and missing averages remain explicit',()=>{
 const value=data(metrics());value.target.stale=true;value.average=null;const advice=postImprovement(value);assert.equal(advice.stale,true);assert.match(advice.items[1].evidence,/평균은 미확인/);assert.match(advice.items[2].evidence,/평균은 미확인/);
});
