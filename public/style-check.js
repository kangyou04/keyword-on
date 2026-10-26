// Independent, conservative Korean style checks. No model, requests or storage.
export const MAX_STYLE_LENGTH = 20000;
const rules = [
 ['결론적으로', '상투적인 정리 표현', '앞에서 한 말을 반복하는지 확인하세요.', '접속어를 빼고 결론을 바로 쓰세요.'],
 ['시사하는 바가 크다', '추상적인 평가', '무엇을 의미하는지 구체적으로 드러나지 않습니다.', '어떤 변화가 생기는지 구체적으로 적으세요.'],
 ['주목할 만하다', '막연한 강조', '중요한 이유가 빠져 있을 수 있습니다.', '눈에 띄는 수치나 차이를 바로 적으세요.'],
 ['에 있어서', '번역투', '조사를 간단히 하면 읽기 편해집니다.', '“이 과정에 있어서” → “이 과정에서”'],
 ['되어진다', '겹친 피동 표현', '피동 표현이 겹쳐 문장이 무거워집니다.', '“결정되어진다” → “결정된다”'],
 ['할 필요가 있다', '돌려 쓴 권고', '문맥에 따라 짧게 표현할 수 있습니다.', '“확인할 필요가 있다” → “확인해야 한다”'],
 ['다양한 측면에서', '범위가 모호한 표현', '어떤 측면인지 밝혀 주세요.', '“가격과 사용 시간에서”처럼 비교 항목을 적으세요.'],
 ['또한', '접속어 반복', '같은 접속어가 세 번 이상 나옵니다. 문장 간 연결에 꼭 필요한지 확인하세요.', '불필요한 접속어를 덜고 문장을 직접 이어 보세요.', 3],
 ['따라서', '접속어 반복', '같은 접속어가 세 번 이상 나옵니다. 인과관계가 분명한 곳에만 남겨 보세요.', '원인과 결과를 구체적으로 연결하세요.', 3],
];
export function checkStyle(text) {
 if (typeof text !== 'string' || text.length > MAX_STYLE_LENGTH) throw new Error('글은 20,000자 이내로 입력해 주세요.');
 const findings=[];
 for (const [phrase,label,reason,example,minimum=1] of rules) {
  const matches=[...text.matchAll(new RegExp(phrase,'g'))];
  if(matches.length<minimum)continue;
  for(const match of matches)findings.push({start:match.index,end:match.index+phrase.length,phrase,label,reason,example});
 }
 return findings.sort((a,b)=>a.start-b.start);
}
