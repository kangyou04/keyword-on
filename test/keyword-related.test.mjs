import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchRelated,relatedKeywords} from '../src/keyword-related.mjs';
test('실제 응답 구조의 추천어만 추출하고 주소와 호출 횟수를 제한한다',async()=>{
 let calls=0,reservations=0;const result=await fetchRelated('커피',{reserve:async()=>reservations++,read:async(url)=>{calls++;return calls===1?'"apiURL":"https://s.search.naver.com/p/qra/1/search.naver?api_type=nd&query=%EC%BB%A4%ED%94%BC","title":"함께 많이 찾는"':JSON.stringify({result:{contents:[{query:'커피 원두',badge:{text:'요즘 인기'}}]}});}});assert.deepEqual(result.items,[{keyword:'커피 원두',popular:true}]);assert.equal(reservations,2);
 await assert.rejects(fetchRelated('커피',{read:async()=> '"apiURL":"https://evil.example/p/qra/1/search.naver?api_type=nd&query=%EC%BB%A4%ED%94%BC","title":"함께 많이 찾는"'}));
});
test('캐시와 한도 실패 시 이전 결과를 보존한다',async()=>{
 const data=new Map(),cache={get:async k=>data.get(k),set:async(k,v)=>data.set(k,v)};let calls=0,limits=0;const fetcher=async()=>{calls++;return {items:[{keyword:'커피 원두'}],available:true}};const opts={cache,admit:async()=>limits++,reserve:async()=>{},fetcher,now:100000000};await relatedKeywords('커피',opts);const second=await relatedKeywords('커피',opts);assert.equal(second.cached,true);assert.equal(calls,1);assert.equal(limits,1);const stale=await relatedKeywords('커피',{...opts,now:200000000,admit:async()=>{throw new Error('한도');}});assert.equal(stale.stale,true);assert.equal(calls,1);
});

test('reads related-search terms independently of the AI recommendation block', async () => {
 const terms = Array.from({length:18}, (_,i) => '고경표 '+(i+1));
 const html = terms.map(term => '<a href="?where=nexearch&amp;sm=tab_clk.ndT&amp;query='+encodeURIComponent(term)+'">keyword</a>').join('');
 const result = await fetchRelated('고경표', {read:async () => html});
 assert.equal(result.available,false);
 assert.deepEqual(result.relatedItems.map(item=>item.keyword),terms);
});
