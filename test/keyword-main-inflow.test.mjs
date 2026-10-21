import test from 'node:test';
import assert from 'node:assert/strict';
import {validateMainInflow} from '../src/keyword-advisor-main.mjs';
import {advisorMonitorView} from '../src/keyword-advisor-status.mjs';
const now=Date.parse('2026-10-22T00:00:00Z');
const value=()=>({period:'2026-10-21',capturedAt:new Date(now).toISOString(),contents:[{title:'실제 콘텐츠 제목',url:'http://blog.naver.com/test/123'}],referrers:[{referrerDomain:'네이버 메인',ratio:0.5}]});
test('main aggregates retain observed order and upgrade allowed blog URLs without inventing counts',()=>{const result=validateMainInflow(value(),now);assert.equal(result.contents[0].rank,1);assert.equal(result.contents[0].url,'https://blog.naver.com/test/123');assert.equal(result.contents[0].searchVolume,undefined);assert.equal(result.referrers[0].ratio,0.5);});
test('main aggregates reject stale, future, invalid and unsafe responses',()=>{for(const change of [{period:'2026-10-12'},{period:'2026-10-30'},{contents:[]},{contents:[{title:'x',url:'https://evil.example/a/1'}]},{contents:[{title:'x',url:'javascript:alert(1)'}]},{referrers:[{referrerDomain:'x',ratio:2}]}])assert.throws(()=>validateMainInflow({...value(),...change},now));});
test('main monitoring keeps source freshness separate and reports partial collection failure',()=>{const snapshot={period:'2026-10-21',coverage:{collected:32},main:validateMainInflow(value(),now)};assert.equal(advisorMonitorView({},snapshot,now).main.fresh,true);assert.equal(advisorMonitorView({},{...snapshot,mainError:'COLLECTION_FAILED'},now).main.fresh,false);assert.match(advisorMonitorView({},{...snapshot,mainError:'COLLECTION_FAILED'},now).main.message,/이전 자료/);});
