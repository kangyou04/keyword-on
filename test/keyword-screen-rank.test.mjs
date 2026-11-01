import test from 'node:test';
import assert from 'node:assert/strict';
import {parseBlogScreen,checkScreenRank,fetchBlogScreen} from '../src/keyword-screen-rank.mjs';
const link=(url,text='글 제목')=>`<a data-heatmap-target=".nblg" href="${url}">${text}</a>`;
const page=body=>`<title>키워드 : 네이버 블로그검색</title><div id="main_pack">${body}</div>`;
test('screen parser counts distinct visible blog result URLs including other platforms, excludes scripts and unrelated ads',()=>{
 const rows=parseBlogScreen(page(`<script>${link('https://blog.naver.com/hidden/1')}</script><a href="https://ad.example/">광고</a>${link('https://other.tistory.com/25','다른 플랫폼')}${link('https://blog.naver.com/test/100','제목')}${link('https://m.blog.naver.com/test/100?tracking=1','요약 중복')}${link('https://blog.naver.com/test/101','다음 제목')}`));
 assert.equal(rows.length,3);assert.equal(rows[0].identity,null);assert.equal(rows[1].identity,'test/100');assert.equal(rows[1].title,'제목');
 for(const html of [page(''),'<title>보안 확인</title>',page('자동입력 방지'+link('https://blog.naver.com/test/1'))])assert.throws(()=>parseBlogScreen(html));
});
test('screen rank shares one-hour query cache, never converts blocked pages into ranks, preserves old results at limits',async()=>{
 const map=new Map();let requests=0,reservations=0;const options={now:10000000,cache:{get:async k=>map.get(k),set:async(k,v)=>map.set(k,v)},admit:async()=>{},reserve:async()=>reservations++,fetchScreen:async()=>{requests++;return parseBlogScreen(page(link('https://other.tistory.com/25')+link('https://blog.naver.com/test/100')));}};
 const a=await checkScreenRank('https://blog.naver.com/test/100','키워드',options);assert.equal(a.position,2);assert.equal(a.source,'naver-blog-screen');assert.equal(a.examined,2);
 const b=await checkScreenRank('https://blog.naver.com/test/101','키워드',options);assert.equal(b.state,'not_found');assert.equal(b.position,null);assert.equal(b.cached,true);assert.equal(requests,1);assert.equal(reservations,1);
 const stale=await checkScreenRank('https://blog.naver.com/test/100','키워드',{...options,now:13600001,reserve:async()=>{throw Object.assign(new Error('budget'),{status:429});}});assert.equal(stale.position,2);assert.equal(stale.stale,true);
 const blocked=await checkScreenRank('https://blog.naver.com/test/100','다른 키워드',{...options,fetchScreen:async()=>{throw new Error('화면 차단');}});assert.equal(blocked.state,'error');assert.equal(blocked.position,undefined);
 await assert.rejects(checkScreenRank('https://evil.test/a/1','test',options),e=>e.status===400);
});
test('screen fetch uses fixed host and no cookies, blocks redirects, oversized responses and access errors',async()=>{
 let target,settings;await fetchBlogScreen('키워드',{fetchImpl:async(url,options)=>{target=url;settings=options;return new Response(page(link('https://blog.naver.com/test/1')));}});assert.equal(new URL(target).hostname,'search.naver.com');assert.equal(new URL(target).searchParams.get('ssc'),'tab.blog.all');assert.equal(settings.redirect,'manual');assert.equal(settings.headers.Cookie,undefined);
 await assert.rejects(fetchBlogScreen('test',{fetchImpl:async()=>new Response('blocked',{status:403})}),/허용/);
 await assert.rejects(fetchBlogScreen('test',{fetchImpl:async()=>new Response('x'.repeat(2097153))}),/크기/);
});
