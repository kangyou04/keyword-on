import test from 'node:test';
import assert from 'node:assert/strict';
import {checkBlogExposure,postIdentity} from '../src/keyword-blog-exposure.mjs';
import {createProviders} from '../src/keyword-providers.mjs';
const posts=Array.from({length:25},(_,i)=>({title:'서로 다른 글 '+i,link:`https://blog.naver.com/test_blog/${100+i}?fromRss=true`}));
function fixture(){const map=new Map();let calls=0,admissions=0;return {map,get calls(){return calls;},get admissions(){return admissions;},options:{cache:{get:async k=>map.get(k),set:async(k,v)=>map.set(k,v)},diagnose:async()=>({blogId:'test_blog',blogUrl:'https://blog.naver.com/test_blog',posts}),search:async query=>{calls++;return {items:query.endsWith('0')?[{link:'https://m.blog.naver.com/PostView.naver?blogId=test_blog&logNo=100'}]:[]};},admit:async()=>{admissions++;},now:1792570000000}};}
test('post identities normalize mobile and legacy URLs without matching another blog or post',()=>{
 assert.equal(postIdentity('https://m.blog.naver.com/PostView.naver?blogId=TEST_blog&logNo=100'),'test_blog/100');
 for(const value of ['https://blog.naver.com/test_blog','https://blog.naver.com.evil.test/test_blog/100','https://evil.test/test_blog/100','https://user@blog.naver.com/test_blog/100','file:///test_blog/100'])assert.equal(postIdentity(value),null);
});
test('exposure includes RSS posts beyond 20 and calls at five, shares cache across URL forms and continues explicit batches',async()=>{
 const f=fixture(),a=await checkBlogExposure('test_blog',f.options);assert.equal(f.calls,5);assert.equal(f.admissions,1);assert.equal(a.posts.length,25);assert.equal(a.posts[0].exposure.state,'found');assert.equal(a.posts[1].exposure.state,'not_found');assert.equal(a.posts[5].exposure.state,'unchecked');assert.equal(a.nextOffset,5);
 await checkBlogExposure('https://m.blog.naver.com/test_blog',{...f.options,admit:async()=>assert.fail('fresh cache must not consume new-query allowance')});assert.equal(f.calls,5);
 await checkBlogExposure('test_blog',{...f.options,offset:5});assert.equal(f.calls,10);
 for(const offset of [-1,1,100000,'0'])await assert.rejects(checkBlogExposure('test_blog',{...f.options,offset}),e=>e.status===400);
});
test('budget failure retains old result and new failures never become not-found',async()=>{
 const f=fixture();await checkBlogExposure('test_blog',f.options);
 const stale=await checkBlogExposure('test_blog',{...f.options,now:f.options.now+86400001,search:async()=>{throw Object.assign(new Error('budget'),{status:429});}});assert.equal(stale.posts[0].exposure.state,'found');assert.equal(stale.posts[0].exposure.stale,true);
 const failed=await checkBlogExposure('test_blog',{...f.options,offset:10,search:async()=>{throw Object.assign(new Error('budget'),{status:429});}});assert.equal(failed.posts[10].exposure.state,'error');assert.equal(failed.posts[10].exposure.checkedAt,undefined);
 const cached=await checkBlogExposure('test_blog',{...f.options,offset:10,search:async()=>assert.fail('error cooldown prevents repeated calls')});assert.equal(cached.posts[10].exposure.state,'error');
});
test('provider requests one 100-result page on fixed Naver endpoint and rejects malformed successful payloads',async()=>{
 let target;const provider=createProviders({fetchImpl:async url=>{target=String(url);return Response.json({items:[{link:'https://blog.naver.com/test_blog/100'}]});}});
 assert.equal((await provider.blogResults({mode:'HUB',clientId:'fixture',clientSecret:'fixture'},'한글 제목')).items.length,1);const url=new URL(target);assert.equal(url.hostname,'naverapihub.apigw.ntruss.com');assert.equal(url.searchParams.get('display'),'100');assert.equal(url.searchParams.get('query'),'한글 제목');
 await assert.rejects(createProviders({fetchImpl:async()=>Response.json({total:0})}).blogResults({},'test'),/형식/);
});

 test('post rank preserves exact URL positions, shares keyword cache and distinguishes absence from errors',async()=>{
 const {checkPostRank}=await import('../src/keyword-blog-exposure.mjs');const map=new Map();let calls=0,admissions=0;const now=1792570000000;
 const options={now,cache:{get:async k=>map.get(k),set:async(k,v)=>map.set(k,v)},admit:async()=>admissions++,search:async()=>{calls++;return {items:[{link:'https://other.example/a'},{link:'https://m.blog.naver.com/PostView.naver?blogId=TEST_blog&logNo=100'},{link:'https://blog.naver.com/test_blog/101'}]};}};
 const a=await checkPostRank('https://blog.naver.com/test_blog/100?tracking=x','키워드',options);assert.equal(a.position,2);assert.equal(a.examined,3);assert.equal(a.state,'found');
 const b=await checkPostRank('https://m.blog.naver.com/test_blog/100','키워드',{...options,admit:async()=>assert.fail('cache should avoid admission')});assert.equal(b.position,2);assert.equal(b.cached,true);
 const c=await checkPostRank('https://blog.naver.com/test_blog/101','키워드',options);assert.equal(c.position,3);assert.equal(calls,1);assert.equal(admissions,1);
 const absent=await checkPostRank('https://blog.naver.com/test_blog/102','키워드',options);assert.equal(absent.state,'not_found');assert.equal(absent.position,null);assert.equal(calls,1);
 const stale=await checkPostRank('https://blog.naver.com/test_blog/100','키워드',{...options,now:now+3600001,search:async()=>{throw Object.assign(new Error('limit'),{status:429});}});assert.equal(stale.position,2);assert.equal(stale.stale,true);
 const failure=await checkPostRank('https://blog.naver.com/test_blog/100','다른 검색어',{...options,search:async()=>{throw new Error('provider');}});assert.equal(failure.state,'error');assert.equal(failure.position,undefined);
 await checkPostRank('https://blog.naver.com/test_blog/100','다른 검색어',{...options,search:async()=>assert.fail('failure cooldown')});
 for(const [url,keyword]of [['https://evil.test/a/100','x'],['https://blog.naver.com/test_blog','x'],['https://blog.naver.com/test_blog/100',''],['https://blog.naver.com/test_blog/100','x'.repeat(101)]])await assert.rejects(checkPostRank(url,keyword,options),e=>e.status===400);
 });

 test('RSS refresh failure explicitly marks a saved list and preserves its capture time',async()=>{
 const f=fixture();const first=await checkBlogExposure('test_blog',f.options);assert.equal(first.rssStale,false);
 const older=await checkBlogExposure('test_blog',{...f.options,now:f.options.now+600001,diagnose:async()=>{throw Error('temporary RSS failure');}});
 assert.equal(older.rssStale,true);assert.equal(older.rssFetchedAt,first.rssFetchedAt);assert.equal(older.posts.length,25);assert.equal(older.posts[0].exposure.state,'found');
 const limited=await checkBlogExposure('test_blog',{...f.options,now:f.options.now+600001,admit:async()=>{throw Object.assign(Error('limit'),{status:429});}});assert.equal(limited.rssStale,true);assert.equal(limited.posts.length,25);assert.equal(limited.posts[0].exposure.state,'found');
 const recovered=await checkBlogExposure('test_blog',{...f.options,now:f.options.now+600002});assert.equal(recovered.rssStale,false);
 });
