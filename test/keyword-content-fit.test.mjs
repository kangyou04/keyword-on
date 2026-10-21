import test from 'node:test';
import assert from 'node:assert/strict';
import { keywordFit, compareKeywordFit, trendFit, fitBadge } from '../src/keyword-web/content-fit.js';
test('editorial triage preserves unknown and range values rather than treating them as zero',()=>{
 for(const totalSearch of [null,undefined,'< 10','100',NaN,Infinity,-1])assert.equal(keywordFit({totalSearch,blogCount:100}).label,'판단 자료 부족');
 assert.equal(keywordFit({totalSearch:0,blogCount:100}).label,'수요 적음');
 assert.equal(keywordFit({totalSearch:1000,blogCount:0}).label,'경쟁 확인 필요');
 assert.equal(keywordFit({totalSearch:1000,blogCount:null}).label,'경쟁 확인 필요');
});
test('local editorial thresholds are explicit at boundaries and ignore advertising competition',()=>{
 assert.equal(keywordFit({totalSearch:99,blogCount:100}).label,'수요 적음');
 assert.equal(keywordFit({totalSearch:100,blogCount:10000}).label,'틈새 주제 검토');
 assert.equal(keywordFit({totalSearch:1000,blogCount:100000,adCompetition:'높음'}).label,'작성 검토 추천');
 assert.equal(keywordFit({totalSearch:1000,blogCount:100001}).label,'경쟁 주의');
});
test('trend status describes signals without pretending to know search volume or SEO competition',()=>{
 assert.equal(trendFit({changeText:'new'}).label,'신규 주제 확인');
 assert.equal(trendFit({changeText:'신규'}).label,'신규 주제 확인');
 assert.equal(trendFit({changeText:'↑3'}).label,'주제 발굴 추천');
 assert.match(trendFit({changeText:'↑3'}).reason,/검색량·문서 경쟁은 미확인/);
 assert.equal(trendFit({changeText:'↓3',rank:1}).label,'추가 확인');
 assert.ok(!fitBadge({tone:'good',label:'<script>',reason:'<img>'}).includes('<script>'));
});

test('recommendation ordering prioritizes qualified candidates before high-volume competitive or missing rows',()=>{
 const rows=[{keyword:'unknown',totalSearch:null,blogCount:1},{keyword:'competitive',totalSearch:100000,blogCount:99999999},{keyword:'good',totalSearch:1000,blogCount:10000},{keyword:'better',totalSearch:2000,blogCount:10000},{keyword:'niche',totalSearch:500,blogCount:1000}];
 assert.deepEqual([...rows].sort(compareKeywordFit).map(r=>r.keyword),['better','good','niche','competitive','unknown']);
 assert.deepEqual(rows.filter(r=>keywordFit(r).label==='작성 검토 추천').sort(compareKeywordFit).map(r=>r.keyword),['better','good']);
});
