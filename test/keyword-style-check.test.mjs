import test from 'node:test';
import assert from 'node:assert/strict';
import {checkStyle,MAX_STYLE_LENGTH} from '../src/keyword-web/style-check.js';
test('style findings point at the exact original text without changing it',()=>{
 const text='안녕하세요. 결론적으로 이것은 시사하는 바가 크다.';
 const findings=checkStyle(text);assert.equal(findings.length,2);
 for(const finding of findings){assert.equal(text.slice(finding.start,finding.end),finding.phrase);assert.ok(finding.example);}
});
test('ordinary text, blank text and isolated connectors do not trigger',()=>{
 assert.deepEqual(checkStyle('오늘 커피를 마셨다. 또한 빵도 먹었다.'),[]);assert.deepEqual(checkStyle(''),[]);
 assert.equal(checkStyle('또한 하나. 또한 둘. 또한 셋.').length,3);
});
test('untrusted markup remains text and input work is bounded',()=>{
 const text='<img src=x onerror=alert(1)> 결론적으로';assert.equal(checkStyle(text)[0].start,text.indexOf('결론적으로'));
 assert.throws(()=>checkStyle('가'.repeat(MAX_STYLE_LENGTH+1)),/20,000/);
});
