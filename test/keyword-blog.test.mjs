import test from 'node:test';
import assert from 'node:assert/strict';
import {naverBlogId,parseBlogRss,diagnoseBlog} from '../src/keyword-blog.mjs';
const now=new Date('2026-10-21T00:00:00Z');
const xml=items=>`<?xml version="1.0"?><rss><channel><title><![CDATA[테스트 &amp; 블로그]]></title>${items}</channel></rss>`;
const item=(date='Tue, 20 Oct 2026 00:00:00 GMT',link='https://blog.naver.com/test_id/123')=>`<item><title><![CDATA[서울 카페 여행 추천 기록]]></title><link>${link}</link><description><![CDATA[<p>${'요약정보 '.repeat(40)}</p>]]></description><pubDate>${date}</pubDate></item>`;
test('strict blog ID extraction prevents SSRF and accepts canonical mobile/legacy URLs',()=>{
 assert.equal(naverBlogId('https://m.blog.naver.com/test_id/123?tracking=abc'),'test_id');assert.equal(naverBlogId('https://blog.naver.com/PostView.naver?blogId=test_id&logNo=123'),'test_id');
 for(const url of ['https://127.0.0.1/test','https://blog.naver.com.evil.test/a','https://user@blog.naver.com/a','https://blog.naver.com:4430/a','file:///tmp/a','https://blog.naver.com/a/../../../secret'])assert.throws(()=>naverBlogId(url));
});
test('RSS score uses dated observable sample, decodes CDATA and deduplicates posts',()=>{
 const data=parseBlogRss(xml(item()+item()),'test_id',now);assert.equal(data.sampleCount,1);assert.equal(data.validDateCount,1);assert.equal(data.title,'테스트 & 블로그');assert.equal(data.engagement,null);assert.equal(data.searchExposure,null);assert.ok(data.totalScore>0);assert.equal(data.dimensions[0].observation.recent30Posts,1);assert.ok(data.posts[0].summaryLength>150);
});
test('missing/future dates and empty feeds never manufacture a zero total',()=>{
 for(const content of [item('invalid'),item('Thu, 22 Oct 2026 00:00:00 GMT'),'']){const result=parseBlogRss(xml(content),'test_id',now);assert.equal(result.totalScore,null);assert.equal(result.validDateCount,0);}
 assert.throws(()=>parseBlogRss('<!DOCTYPE rss><rss><channel></channel></rss>','test_id',now));
});
test('RSS fetch only uses fixed provider and blocks redirects, excessive bodies and hostile links',async()=>{
 let target,opts;const data=await diagnoseBlog('https://blog.naver.com/test_id',{now,fetchImpl:async(url,options)=>{target=url;opts=options;return new Response(xml(item(undefined,'https://evil.test/track')));}});
 assert.equal(target,'https://rss.blog.naver.com/test_id.xml');assert.equal(opts.redirect,'manual');assert.equal(data.posts[0].link,'https://blog.naver.com/test_id');
 await assert.rejects(diagnoseBlog('test_id',{fetchImpl:async()=>new Response('x',{headers:{'content-length':String(3*1024*1024)}})}),/2MB/);
 await assert.rejects(diagnoseBlog('test_id',{fetchImpl:async()=>new Response('denied',{status:404})}),error=>error.status===404);
});
