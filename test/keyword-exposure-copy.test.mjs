import test from 'node:test';
import assert from 'node:assert/strict';
import {exposureContext,rankDescription} from '../src/keyword-web/exposure-copy.js';
test('stored title absence is scoped and preserves exact checked query and time',()=>{
 const post={title:'원 제목',exposure:{state:'not_found',query:'검사한 제목',examined:17,checkedAt:'2026-10-26T01:02:03Z',cached:true,stale:true,message:'검색 범위 내 미발견'}};
 const before=JSON.stringify(post),v=exposureContext(post);assert.match(v.label,/이 검색어의 조회 범위/);assert.equal(v.query,'검사한 제목');assert.equal(v.checkedAt,'2026-10-26T01:02:03Z');assert.match(v.scope,/최대 100개 중 17개/);assert.match(v.note,/검색 제외 판정이 아닙니다/);assert.equal(JSON.stringify(post),before);
});
test('unchecked, unknown count and errors never invent checked time or search coverage',()=>{
 const pending=exposureContext({title:'새 글',exposure:{state:'unchecked'}});assert.equal(pending.query,'');assert.equal(pending.checkedAt,null);assert.equal(pending.scope,'검사 완료 자료 없음');
 const failed=exposureContext({title:'새 글',exposure:{state:'error',attemptedAt:'2026-10-27T01:00:00Z'}});assert.equal(failed.checkedAt,null);assert.match(failed.label,/실패/);
 assert.match(exposureContext({title:'제목',exposure:{state:'found',checkedAt:'2026-10-26T01:02:03Z'}}).scope,/대조 수 미기록/);
});
test('API and screen rank remain distinct and absence never claims exclusion',()=>{
 assert.match(rankDescription({state:'found',position:3},false),/3위.*API/);assert.match(rankDescription({state:'found',position:2},true),/2위.*화면/);
 for(const screen of [true,false])assert.match(rankDescription({state:'not_found'},screen),/검색 제외 판정 아님/);
});
test('presentation is offline and source text is preserved for escaping at the view',()=>{
 const prev=globalThis.fetch;globalThis.fetch=()=>assert.fail('must not call API');
 try{const v=exposureContext({title:'<img onerror=x>',exposure:{state:'found',checkedAt:'2026-10-26T01:02:03Z',examined:0}});assert.equal(v.query,'<img onerror=x>');assert.match(v.scope,/0개 대조/);}finally{globalThis.fetch=prev;}
});
