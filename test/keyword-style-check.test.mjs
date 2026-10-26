import test from 'node:test';
import assert from 'node:assert/strict';
import {checkStyle,MAX_STYLE_LENGTH,STYLE_RULE_COUNT,STYLE_RULE_CATALOG} from '../src/keyword-web/style-check.js';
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
test('every published rule has an independently triggering example',()=>{
 const samples={summary:'결론적으로',significance:'시사하는 바가 크다',emphasis:'주목할 만하다',in:'에 있어서',passive:'되어졌다',need:'확인할 필요가 있다',vague:'다양한 측면에서',also:'또한 추가한다.',therefore:'따라서 진행한다.',about:'정책에 대해 설명한다.',related:'일정과 관련하여 문의한다.',based:'자료에 기반하여 계산한다.',purpose:'자료를 위해 준비한다.',by:'기관에 의해 진행한다.',particles:'현장에서의 경험이다.',intro:'크게 세 가지로 나눌 수 있다',following:'다음과 같은 항목이다.',point:'주목할 점은 이것이다.',core:'핵심은 결과다.',meaning:'그렇다는 것이다.',remaining:'과제도 남아 있다.',eventually:'결국 끝났다.',namely:'즉 같다.',further:'나아가 진행한다.',summarize:'요약하면 끝이다.',contrast:'그것이 아니라 이것이다.',reason:'그렇게 하는 이유다.',comma:'확인했고, 다시 읽었다.',bold:'**강조**',dash:'설명—추가',through:'도구를 통해 확인한다.',aspect:'다르다는 점에서 중요하다.',essence:'본질적으로 다르다.',hype:'획기적인 변화다.',authority:'전문가들은 말한다.',fact:'다르다는 사실을 안다.',nominal:'분석을 수행합니다.',doubleSeen:'보여진다',chatIntro:'요청하신 내용에 대해 설명해 드리겠습니다',chatEnd:'추가 질문이 있으시면 언제든지 말씀해 주세요'};
 assert.equal(STYLE_RULE_COUNT,40);assert.equal(Object.keys(samples).length,STYLE_RULE_COUNT);
 for(const rule of STYLE_RULE_CATALOG){const text=Array(rule.minimum).fill(samples[rule.id]).join(' ');assert.ok(checkStyle(text).some(x=>x.id===rule.id),rule.id);}
});
test('quotes, code and URLs are preserved and never counted as findings',()=>{
 const text='“결론적으로 시사하는 바가 크다”라고 말했다. "에 있어서"라는 인용이다. ‘주목할 만하다’는 표현. `되어진다`\n```text\n결론적으로\n```\nhttps://example.org/결론적으로';
 assert.deepEqual(checkStyle(text),[]);
 const original='“결론적으로”라고 말했다. 😀 에 있어서';const finding=checkStyle(original)[0];assert.equal(original.slice(finding.start,finding.end),'에 있어서');
});
test('ordinary terms and isolated repetitions are not warnings',()=>{
 const text='가방을 가지고 있다. API와 GPU를 사용했다. 결과를 확인할 수 있다. 증상이 생길 수 있다. 약관에 대해 설명했다. 안전을 위해 확인할 필요가 있다. 현장에서의 경험을 썼다. 오늘은 특히 비가 왔다. 또한식당을 갔다. 또한식당은 좋다. 또한식당에 왔다.';
 assert.deepEqual(checkStyle(text),[]);
});
test('paragraph density thresholds do not count occurrences across paragraphs',()=>{
 assert.deepEqual(checkStyle('기능에 대해 썼다.\n\n방법에 대해 썼다.\n\n가격에 대해 썼다.'),[]);
 assert.equal(checkStyle('기능에 대해 썼다. 방법에 대해 썼다. 가격에 대해 썼다.').filter(x=>x.id==='about').length,3);
 assert.deepEqual(checkStyle('그는 또한 왔다. 나는 또한 갔다. 우리는 또한 먹었다.'),[]);
});
test('high-density input stays bounded, ordered and non-overlapping',()=>{
 const text=('에 있어서 **에 있어서**. ').repeat(800).slice(0,MAX_STYLE_LENGTH);
 const findings=checkStyle(text);assert.ok(findings.length>0);
 for(let i=0;i<findings.length;i++){const row=findings[i];assert.equal(text.slice(row.start,row.end),row.phrase);if(i)assert.ok(row.start>=findings[i-1].end);}
});
