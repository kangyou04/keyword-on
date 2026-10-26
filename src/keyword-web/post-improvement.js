// Uses only the metrics already returned by comparison; no requests or storage.
const round=value=>Math.round(value*100)/100;
const number=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
const valid=metrics=>metrics&&number(metrics.characters)&&metrics.characters>0&&number(metrics.photos)&&number(metrics.keywordCount);
const median=values=>{const sorted=[...values].sort((a,b)=>a-b),middle=Math.floor(sorted.length/2);return sorted.length%2?sorted[middle]:(sorted[middle-1]+sorted[middle])/2;};
const fmt=value=>value.toLocaleString('ko-KR',{maximumFractionDigits:2});

export function postImprovement(data){
 const target=data?.target,own=target?.metrics;
 if(target?.state!=='ok'||!valid(own))return {state:'unavailable',items:[],message:'내 글 수치를 확인한 뒤 보완 제안을 볼 수 있습니다.'};
 const peers=(data.rows||[]).filter(row=>row.state==='ok'&&row.url!==target.url&&valid(row.metrics));
 const ownDensity=own.keywordCount/own.characters*1000;
 const peerMedian=peers.length?median(peers.map(row=>row.metrics.keywordCount/row.metrics.characters*1000)):null;
 const enough=peers.length>=5&&own.characters>=300&&peerMedian>0;
 const signal=own.keywordCount===0?'not_used':!enough?'insufficient':own.keywordCount>=5&&ownDensity>peerMedian*2?'review':'no_signal';
 const items=[];
 if(signal==='review')items.push({id:'keyword',tone:'caution',title:'키워드 반복을 먼저 살펴보세요',evidence:`내 글은 1,000자당 ${fmt(ownDensity)}회로, 다른 상위 글 ${peers.length}개의 중앙값 ${fmt(peerMedian)}회보다 2배 넘게 사용했습니다.`,action:'같은 키워드로 문장을 연속해서 시작하거나 같은 말을 되풀이하는지 읽어 보세요. 지워도 뜻이 분명한 반복만 덜고, 고유명사·인용·필요한 설명은 유지하세요.'});
 else if(signal==='not_used')items.push({id:'keyword',tone:'neutral',title:'검색 주제가 분명하게 드러나는지 확인하세요',evidence:'입력한 키워드와 정확히 일치하는 표현은 본문에서 0회 확인됐습니다. 띄어쓰기·대소문자·다른 표현 때문에 다르게 집계될 수 있습니다.',action:'제목과 첫 문단이 독자가 찾는 질문에 답하는지 살펴보세요. 같은 뜻의 표현으로 이미 설명했다면 키워드를 억지로 추가할 필요는 없습니다.'});
 else if(signal==='insufficient')items.push({id:'keyword',tone:'neutral',title:'키워드 반복은 문맥을 직접 확인하세요',evidence:`내 글은 1,000자당 ${fmt(ownDensity)}회입니다. 비교 표본 수·글 길이·중앙값 조건이 부족해 과다 반복 신호를 계산하지 않았습니다.`,action:'문단마다 같은 표현을 되풀이하는지 읽어 보세요. 현재 수치로 적정 사용 횟수나 반복의 필요성을 정할 수는 없습니다.'});
 else items.push({id:'keyword',tone:'neutral',title:'키워드 횟수를 평균에 맞추지 않아도 됩니다',evidence:`내 글은 1,000자당 ${fmt(ownDensity)}회, 다른 상위 글 ${peers.length}개의 중앙값은 ${fmt(peerMedian)}회입니다. 자체 밀도 기준의 반복 검토 신호는 나오지 않았습니다.`,action:'제목·도입에서 검색 주제가 명확한지 확인하고 자연스러운 설명을 유지하세요. 밀도 신호가 없더라도 불필요한 문장 반복이 없는지는 직접 읽어 보세요.'});
 const average=data.average;
 const short=number(average?.characters)&&own.characters<average.characters;
 const long=number(average?.characters)&&average.characters>0&&own.characters>average.characters*1.5;
 items.push({id:'coverage',tone:'neutral',title:long?'핵심 답변의 위치와 중복 설명을 점검하세요':'길이보다 답변의 완결성을 점검하세요',evidence:number(average?.characters)?`내 글 ${fmt(own.characters)}자 / 상위 글 평균 ${fmt(average.characters)}자입니다. 글자 수만으로 설명이 빠졌는지는 알 수 없습니다.`:`내 글은 ${fmt(own.characters)}자이며, 비교할 평균은 미확인입니다.`,action:long?'첫 문단에서 결론을 찾을 수 있는지, 같은 배경 설명이 겹치지 않는지 확인하세요. 필요한 근거와 예외 설명은 남기세요.':short?'독자가 궁금해할 답·조건·예외·출처가 갖춰졌는지 확인하세요. 이미 충분히 답했다면 현재 길이를 유지하고, 실제로 빠진 설명만 보완하세요.':'독자가 찾는 답이 앞부분에 있는지, 근거·조건·예외가 필요한 곳에 설명돼 있는지 확인하세요. 분량을 채우기 위한 문장은 추가하지 마세요.'});
 items.push({id:'visuals',tone:'neutral',title:'사진마다 설명에 필요한 역할이 있는지 확인하세요',evidence:number(average?.photos)?`내 글 사진 ${fmt(own.photos)}장 / 상위 글 평균 ${fmt(average.photos)}장입니다. 사진 수만으로 이해하기 쉬운 글인지는 알 수 없습니다.`:`내 글 사진은 ${fmt(own.photos)}장이며 비교할 평균은 미확인입니다.`,action:'과정·비교·제품 상태처럼 말로만 이해하기 어려운 부분에 시각 자료가 필요한지 확인하세요. 기존 사진의 캡션과 본문 연결을 먼저 다듬고, 장식용·중복 사진을 늘리지는 마세요.'});
 return {state:'ready',signal,ownDensity:round(ownDensity),peerMedian:peerMedian===null?null:round(peerMedian),peerCount:peers.length,stale:!!(data.stale||target.stale),items};
}
