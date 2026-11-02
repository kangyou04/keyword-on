import test from 'node:test';
import assert from 'node:assert/strict';
import {listBlogPosts} from '../src/keyword-blog-list.mjs';
import {checkBlogExposure} from '../src/keyword-blog-exposure.mjs';

test('public post list validates identity, decodes Korean and tolerates Naver paging HTML escapes without evaluating code',async()=>{
 let target;
 const value={resultCode:'S',totalCount:'63',postList:[{logNo:'123',title:'%EC%83%88+%EA%B8%80',openType:'2'}],pagingHtml:"<div class='paging'>"};
 const data=await listBlogPosts('test_blog',{page:2,fetchImpl:async url=>{target=new URL(url);return new Response(JSON.stringify(value).replace("class='paging'","class=\\'paging\\'"));}});
 assert.equal(target.hostname,'blog.naver.com');assert.equal(target.searchParams.get('currentPage'),'2');assert.equal(target.searchParams.get('countPerPage'),'30');
 assert.equal(data.totalCount,63);assert.equal(data.listOffset,30);assert.equal(data.posts[0].title,'새 글');assert.equal(data.posts[0].link,'https://blog.naver.com/test_blog/123');
 await assert.rejects(listBlogPosts('https://evil.test/blog'),e=>e.status===400);
 await assert.rejects(listBlogPosts('test_blog',{fetchImpl:async()=>new Response('blocked',{status:403})}),/HTTP 403/);
 await assert.rejects(listBlogPosts('test_blog',{fetchImpl:async()=>Response.json({...value,postList:[{logNo:'123',title:'x',openType:'0'}]})}),/불완전/);
});

test('paged exposure crosses 20 and 30 posts, caches each list page and preserves five-search budget',async()=>{
 const map=new Map();let lists=0,calls=0;
 const options={now:1793604000000,cache:{get:async k=>map.get(k),set:async(k,v)=>map.set(k,v)},admit:async()=>{},list:async(_, {page})=>{lists++;return {totalCount:63,listOffset:(page-1)*30,posts:Array.from({length:page===3?3:30},(_,i)=>({title:`글 ${(page-1)*30+i}`,link:`https://blog.naver.com/test_blog/${100+(page-1)*30+i}`}))};},search:async()=>{calls++;return {items:[]};}};
 const first=await checkBlogExposure('test_blog',options);assert.equal(first.sampleCount,63);assert.equal(calls,5);
 const older=await checkBlogExposure('test_blog',{...options,offset:20});assert.equal(older.posts[20].exposure.state,'not_found');assert.equal(older.nextOffset,25);assert.equal(lists,1);assert.equal(calls,10);
 const page2=await checkBlogExposure('test_blog',{...options,offset:30});assert.equal(page2.listOffset,30);assert.equal(page2.previousOffset,25);assert.equal(calls,15);assert.equal(lists,2);
 await checkBlogExposure('test_blog',{...options,offset:30});assert.equal(calls,15);assert.equal(lists,2);
 const last=await checkBlogExposure('test_blog',{...options,offset:60});assert.equal(last.nextOffset,null);assert.equal(calls,18);
 const stale=await checkBlogExposure('test_blog',{...options,now:options.now+600001,list:async()=>{throw Error('upstream');}});assert.equal(stale.rssStale,true);assert.match(stale.rssError,/연결 또는 응답 오류/);
});

