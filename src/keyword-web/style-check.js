// Deterministic Korean style review; no model, network or storage.
// Classification adapted from epoko77-ai/im-not-ai.
// MIT License
//
// Copyright (c) 2026 epoko77-ai
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.
export const MAX_STYLE_LENGTH = 20000;
// Counted rules, not a count of synonym variants. Thresholds are deliberately
// conservative; the upstream's context-dependent judgements are not emulated.
const rules = [
 {id:'summary',pattern:/결론적으로/gu,label:'상투적인 정리 표현',example:'접속어를 빼고 결론을 바로 써 보세요.'},
 {id:'significance',pattern:/시사하는 바가 크다/gu,label:'추상적인 평가',example:'어떤 변화가 생기는지 구체적으로 적어 보세요.'},
 {id:'emphasis',pattern:/주목할 만하다/gu,label:'막연한 강조',example:'눈에 띄는 수치나 차이를 바로 적어 보세요.'},
 {id:'in',pattern:/에 있어서/gu,label:'번역투',example:'“이 과정에 있어서” → “이 과정에서”'},
 {id:'passive',pattern:/되어(?:진다|졌다|지는|져|질)/gu,label:'겹친 피동 표현',example:'“결정되어진다” → “결정된다”'},
 {id:'need',pattern:/할 필요가 있(?:다|습니다|어요)/gu,min:3,scope:'paragraph',label:'권고 표현 반복',example:'권고의 강도를 유지하면서 문장 구조를 바꿔 보세요.'},
 {id:'vague',pattern:/다양한 측면에서/gu,label:'범위가 모호한 표현',example:'“가격과 사용 시간에서”처럼 비교 항목을 적어 보세요.'},
 {id:'also',pattern:/또한(?=[\s,])/gu,min:3,start:true,label:'접속어 반복',example:'꼭 필요한 연결어만 남겨 보세요.'},
 {id:'therefore',pattern:/따라서(?=[\s,])/gu,min:3,start:true,label:'접속어 반복',example:'인과관계가 분명한 곳에만 남겨 보세요.'},
 {id:'about',pattern:/에 대해(?:서)?/gu,min:3,scope:'paragraph',label:'같은 문단의 표현 밀집',example:'“기능에 대해 설명” → “기능을 설명”. 의미가 달라지면 유지하세요.'},
 {id:'related',pattern:/와 관련하여|과 관련하여/gu,min:3,scope:'paragraph',label:'관련 표현 반복',example:'“일정과 관련하여 문의” → “일정을 문의”'},
 {id:'based',pattern:/에 기반하여/gu,min:3,scope:'paragraph',label:'근거 표현 반복',example:'“자료에 기반하여 계산” → “자료로 계산”. 근거 자체는 남기세요.'},
 {id:'purpose',pattern:/(?:을|를) 위해/gu,min:4,scope:'paragraph',label:'목적 표현 밀집',example:'“결과를 확인하기 위해” → “결과를 확인하려고”. 목적을 바꾸지 마세요.'},
 {id:'by',pattern:/에 의해/gu,min:3,scope:'paragraph',label:'피동 표현 반복',example:'“위원회에 의해 결정됐다” → “위원회가 결정했다”'},
 {id:'particles',pattern:/에서의|으로부터의|으로의|에로의/gu,min:3,scope:'paragraph',label:'이중 조사 밀집',example:'“현장에서의 경험” → “현장 경험”. 단순한 “의”는 검사하지 않습니다.'},
 {id:'intro',pattern:/크게 (?:세|네|다섯|3|4|5) 가지로 나눌 수 있(?:다|습니다|어요)/gu,label:'길게 돌려 쓴 도입',example:'분류가 필요하면 “세 가지가 있습니다”처럼 바로 소개해 보세요.'},
 {id:'following',pattern:/다음과 같은/gu,min:3,label:'열거 도입 반복',example:'안내에 꼭 필요한 곳에만 남기고 나머지는 내용을 바로 적어 보세요.'},
 {id:'point',pattern:/주목할 점은/gu,min:2,label:'강조 도입 반복',example:'무엇이 다른지 주어와 서술어로 바로 설명해 보세요.'},
 {id:'core',pattern:/중요한 것은|핵심은|관건은/gu,min:3,label:'강조 구조 반복',example:'“중요한 것은 방향이다” → “방향이 중요하다”'},
 {id:'meaning',pattern:/다는 것이다|다는 뜻이다/gu,min:3,label:'정리 종결 반복',example:'설명이 필요한 경우는 유지하고 이미 한 말을 되풀이하는지 확인하세요.'},
 {id:'remaining',pattern:/과제도 남아 있다|한계도 분명하다|아쉬운 점도 있다/gu,min:2,label:'추상적인 결산 반복',example:'남은 과제나 한계가 무엇인지 구체적인 내용으로 시작해 보세요.'},
 {id:'eventually',pattern:/결국(?=[\s,])/gu,min:3,start:true,label:'결산 접속어 반복',example:'결과가 이미 드러나는 문장에서는 접속어를 덜어 보세요.'},
 {id:'namely',pattern:/즉(?=[ ,])/gu,min:3,start:true,label:'풀이 접속어 반복',example:'앞 문장을 다시 설명해야 하는 곳에만 남겨 보세요.'},
 {id:'further',pattern:/나아가(?=[\s,])/gu,min:3,start:true,label:'확장 접속어 반복',example:'앞 문장과의 관계가 분명하면 내용을 바로 이어 보세요.'},
 {id:'summarize',pattern:/요약하면|정리하자면/gu,min:2,start:true,label:'요약 도입 반복',example:'요약이 꼭 필요한 부분에만 남겨 보세요.'},
 {id:'contrast',pattern:/것이 아니라|것은 아니다/gu,min:3,label:'대조 구조 반복',example:'중요한 대조는 남기고 나머지는 직접 설명해 보세요. 부정의 뜻은 유지하세요.'},
 {id:'reason',pattern:/하는 이유다|하는 이유입니다/gu,min:3,label:'이유로 끝맺는 문장 반복',example:'원인과 결과를 순서대로 설명해 보세요.'},
 {id:'comma',pattern:/[가-힣]+(?:고|며|지만|면서|아서|어서),/gu,min:6,label:'연결어미 뒤 쉼표 밀집',example:'“확인했고, 다시 읽었다” → “확인했고 다시 읽었다”. 호흡상 필요하면 유지하세요.'},
 {id:'bold',pattern:/\*\*[^*\n]{1,100}\*\*/gu,min:6,label:'굵은 강조 밀집',example:'독자가 꼭 찾아야 할 핵심만 굵게 남겨 보세요.'},
 {id:'dash',pattern:/—/gu,min:4,label:'긴 대시 반복',example:'부가 설명을 괄호나 별도 문장으로 나눌지 확인하세요. 필요한 대시는 유지하세요.'},
];
export const STYLE_RULE_COUNT=rules.length;
export const STYLE_RULE_CATALOG=rules.map(({id,label,min=1,scope='document'})=>({id,label,minimum:min,scope}));
function maskProtected(text){
 // Keep every UTF-16 position (including newlines) stable for original spans.
 return text.replace(/```[\s\S]*?(?:```|$)|`[^`\n]+`|https?:\/\/[^\s<>]+|“[^”]*”|「[^」]*」|『[^』]*』|‘[^’]*’|"[^"\n]*"|'[^'\n]*'/gu,value=>value.replace(/[^\r\n]/g,' '));
}
export function checkStyle(text) {
 if(typeof text!=='string'||text.length>MAX_STYLE_LENGTH)throw new Error('글은 20,000자 이내로 입력해 주세요.');
 const masked=maskProtected(text),paragraphs=[0];
 for(const match of masked.matchAll(/\n[ \t\u200b]*\n+/gu))paragraphs.push(match.index+match[0].length);
 const paragraphAt=index=>{let n=0;while(n+1<paragraphs.length&&paragraphs[n+1]<=index)n++;return n;};
 const findings=[];
 for(const rule of rules){
  const matches=[...masked.matchAll(rule.pattern)].filter(match=>!rule.start||/(?:^|[.!?。！？]\s*|\n\s*)$/u.test(masked.slice(0,match.index)));
  const groups=new Map();
  for(const match of matches){const key=rule.scope==='paragraph'?paragraphAt(match.index):0;const group=groups.get(key)||[];group.push(match);groups.set(key,group);}
  for(const group of groups.values()){
   if(group.length<(rule.min||1))continue;
   for(const match of group)findings.push({id:rule.id,start:match.index,end:match.index+match[0].length,phrase:text.slice(match.index,match.index+match[0].length),label:rule.label,reason:rule.min?`${rule.scope==='paragraph'?'같은 문단':'글'}에서 ${group.length}회 발견됐습니다. 반복이 필요한지 문맥을 확인하세요.`:'더 직접적인 표현으로 바꿀 수 있는지 확인하세요. 잘못된 표현이라는 뜻은 아닙니다.',example:rule.example});
  }
 }
 // Overlapping matches must not duplicate any portion of the source preview.
 const ordered=findings.sort((a,b)=>a.start-b.start||b.end-a.end),result=[];
 for(const item of ordered)if(!result.length||item.start>=result.at(-1).end)result.push(item);
 return result;
}
