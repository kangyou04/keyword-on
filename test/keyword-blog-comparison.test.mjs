import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePostMetrics,compareTopPosts,compareBlogPosts,compareMetrics,fetchPublicPost} from '../src/keyword-blog-comparison.mjs';

const html='<html><head><title>제목 제외</title><script>가짜 키워드</script></head><body><div class="se-main-container"><p>키 워 드 &amp; 키워드 😀</p><img class="se-image-resource" src="x"><div><img class="se-image-resource" src="y"></div><style>.x{color:red}</style></div><p>본문 밖 키워드</p></body></html>';
const cache=()=>{const entries=new Map();return {get:async key=>entries.get(key),set:async(key,value)=>entries.set(key,value)};};
test('public post request is restricted to a fixed Naver host and identifies the service',async()=>{
 let seen;const body=await fetchPublicPost('test/123',{fetchImpl:async(url,options)=>{seen={url:String(url),options};return new Response(html,{status:200});}});
 assert.equal(body,html);assert.equal(new URL(seen.url).origin,'https://m.blog.naver.com');assert.match(seen.options.headers['User-Agent'],/KeywordOn/);assert.equal(seen.options.redirect,'manual');
 await assert.rejects(fetchPublicPost('evil.example/123',{fetchImpl:()=>{throw Error('must not call');}}),/주소/);
});
test('counts only the recognized body, no whitespace, photos and nonoverlapping keyword occurrences',()=>{
 assert.deepEqual(parsePostMetrics(html,'키워드'),{characters:'키워드&키워드😀'.length,photos:2,keywordCount:2});
 assert.deepEqual(parsePostMetrics('<div class="se-main-container">ㅋㅋㅋ<img></div>','ㅋㅋ'),{characters:3,photos:0,keywordCount:1});
 assert.throws(()=>parsePostMetrics('<title>제목만</title>','키워드'),/구조/);
 assert.throws(()=>parsePostMetrics('<div class="se-main-container">비공개','키워드'),/구조/);
});
test('first ten retain actual result order, failures remain unknown and averages use only successes',async()=>{
 const store=cache();let calls=0,admissions=0;const results=Array.from({length:12},(_,i)=>({identity:`test/${i+1}`,url:`https://blog.naver.com/test/${i+1}`,title:`제목 ${i+1}`}));results[3].identity=null;
 const run=()=>compareTopPosts('키워드',{cache:store,now:1000000,admit:async()=>{admissions++;},reserve:async()=>{calls++;},fetchScreen:async()=>results,fetchPost:async id=>{if(id.endsWith('/2'))throw Error('blocked');return html;}});
 const value=await run();assert.equal(value.examined,10);assert.equal(value.analyzed,8);assert.equal(value.rows[1].metrics,null);assert.equal(value.rows[3].state,'unavailable');assert.equal(value.rows[9].position,10);assert.equal(value.average.characters,'키워드&키워드😀'.length);assert.equal(value.average.keywordCount,2);assert.equal(calls,10);assert.equal(admissions,1);
 const repeated=await run();assert.equal(repeated.cached,true);assert.equal(calls,10);
});
test('fresh complete results are reused and stale results survive budget exhaustion',async()=>{
 const store=cache(),screen=async()=>[{identity:'test/1',url:'https://blog.naver.com/test/1',title:'one'}];let calls=0;
 const options={cache:store,admit:async()=>{},reserve:async()=>{calls++;},fetchScreen:screen,fetchPost:async()=>html};
 const first=await compareTopPosts('키워드',{...options,now:1000000});assert.equal(first.analyzed,1);assert.equal(calls,2);
 assert.equal((await compareTopPosts('키워드',{...options,now:1000001})).cached,true);assert.equal(calls,2);
 const stale=await compareTopPosts('키워드',{...options,now:1000000+86400001,reserve:async()=>{throw Object.assign(new Error('limit'),{status:429});}});assert.equal(stale.stale,true);assert.deepEqual(stale.average,first.average);
});
test('budget exhaustion produces missing metrics, never fabricated zeros or an average',async()=>{
 const store=cache();let attempts=0;const value=await compareTopPosts('키워드',{cache:store,admit:async()=>{},reserve:async()=>{if(++attempts>1)throw Object.assign(new Error('limit'),{status:429});},fetchScreen:async()=>[{identity:'test/1',url:'https://blog.naver.com/test/1',title:'one'}],fetchPost:async()=>html});
 assert.equal(value.budgetReached,true);assert.equal(value.analyzed,0);assert.equal(value.average,null);assert.equal(value.rows[0].metrics,null);assert.equal(value.rows[0].state,'unavailable');
});
test('invalid keywords and unrecognized response are rejected',async()=>{
 await assert.rejects(compareTopPosts('',{}),/키워드/);await assert.rejects(compareTopPosts('a'.repeat(101),{}),/키워드/);
 await assert.rejects(compareTopPosts('hello\u0001',{}),/키워드/);
});
test('own post outside top results consumes one additional fetch, preserves average and reuses its cache',async()=>{
 const store=cache();let requests=0,admissions=0;const options={cache:store,now:1000000,postUrl:'https://m.blog.naver.com/PostView.naver?blogId=mine&logNo=2',admit:async()=>{admissions++;},reserve:async()=>{requests++;},fetchScreen:async()=>[{identity:'top/1',url:'https://blog.naver.com/top/1',title:'상위 글'}],fetchPost:async id=>id==='mine/2'?'<div class="se-main-container">키워드키워드키워드<img class="se-image-resource"><img class="se-image-resource"><img class="se-image-resource"></div>':html};
 const first=await compareBlogPosts('키워드',options);assert.equal(requests,3);assert.equal(admissions,1);assert.equal(first.rows.length,1);assert.equal(first.target.url,'https://blog.naver.com/mine/2');assert.equal(first.target.metrics.keywordCount,3);assert.equal(first.difference.keywordCount.delta,1);assert.equal(first.difference.keywordCount.percent,50);assert.equal(first.difference.photos.delta,1);
 const second=await compareBlogPosts('키워드',options);assert.equal(second.target.cached,true);assert.equal(requests,3);assert.equal(admissions,1);
});
test('own post already in the top results uses the measured row without another request',async()=>{
 let requests=0;const result=await compareBlogPosts('키워드',{cache:cache(),postUrl:'https://m.blog.naver.com/top/1?fromRss=true',admit:async()=>{},reserve:async()=>{requests++;},fetchScreen:async()=>[{identity:'top/1',url:'https://blog.naver.com/top/1',title:'상위 글'}],fetchPost:async()=>html});
 assert.equal(requests,2);assert.equal(result.target.fromTopResults,true);assert.equal(result.difference.characters.delta,0);assert.equal(result.difference.keywordCount.delta,0);
});
test('own URL validation prevents arbitrary fetches, credentials and blog home inputs',async()=>{
 for(const postUrl of ['https://example.com/a','http://127.0.0.1/a','https://blog.naver.com/id','https://user:pass@blog.naver.com/id/1','https://blog.naver.com:8080/id/1','https://blog.naver.com/id/../a/1',42,null])await assert.rejects(compareBlogPosts('키워드',{postUrl,admit:()=>{throw Error('should not admit');}}),/글 주소/);
});
test('failure cannot fabricate own values, and an expired own success survives exhausted budget',async()=>{
 const store=cache();let rejectPost=false;const options={cache:store,postUrl:'https://blog.naver.com/mine/2',admit:async()=>{},reserve:async()=>{},fetchScreen:async()=>[{identity:'top/1',url:'https://blog.naver.com/top/1',title:'상위 글'}],fetchPost:async id=>{if(id==='mine/2'&&rejectPost)throw Error('blocked');return html;}};
 const good=await compareBlogPosts('키워드',{...options,now:1000000});rejectPost=true;
 const retained=await compareBlogPosts('키워드',{...options,now:1000000+86400001,reserve:async()=>{throw Object.assign(new Error('budget'),{status:429});}});assert.equal(retained.target.stale,true);assert.deepEqual(retained.target.metrics,good.target.metrics);assert.equal(retained.target.checkedAt,good.target.checkedAt);
 const missing=await compareBlogPosts('키워드',{...options,postUrl:'https://blog.naver.com/mine/2',cache:cache(),fetchPost:async id=>{if(id==='mine/2')throw Error('private');return html;}});assert.equal(missing.target.state,'unavailable');assert.equal(missing.target.metrics,null);assert.equal(missing.difference,null);
});
test('zero baselines do not produce infinite percentages or imply a ranking score',()=>{
 const diff=compareMetrics({characters:10,photos:0,keywordCount:2},{characters:20,photos:0,keywordCount:0});assert.deepEqual(diff.characters,{delta:-10,percent:-50});assert.deepEqual(diff.photos,{delta:0,percent:null});assert.deepEqual(diff.keywordCount,{delta:2,percent:null});assert.equal(compareMetrics(null,{}),null);
});
test('own metrics remain available when no top post could be read, without inventing differences',async()=>{
 const value=await compareBlogPosts('키워드',{cache:cache(),postUrl:'https://blog.naver.com/mine/2',admit:async()=>{},reserve:async()=>{},fetchScreen:async()=>[{identity:'top/1',url:'https://blog.naver.com/top/1',title:'글'}],fetchPost:async id=>id==='mine/2'?html:'<p>본문 미확인</p>'});
 assert.equal(value.average,null);assert.equal(value.target.state,'ok');assert.equal(value.target.metrics.keywordCount,2);assert.equal(value.difference,null);
});
