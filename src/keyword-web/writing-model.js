import {keywordFit,compareKeywordFit} from './content-fit.js';
export const writingTopics=['맛집','패션·미용','세계여행','국내여행','육아·결혼','상품리뷰','비즈니스·경제','일상·생각','요리·레시피','건강·의학','교육·학문','IT·컴퓨터','인테리어·DIY','스타·연예인','자동차','취미','스포츠','방송','사회·정치','드라마','게임','문학·책','영화','반려동물','공연·전시','음악','어학·외국어','만화·애니','원예·재배','좋은글·이미지','사진','미술·디자인'];
export const directions={info:'정보 정리',compare:'비교',criteria:'선택 기준',experience:'경험 기록'};
const key=value=>String(value||'').normalize('NFKC').replace(/\s+/g,'').toLowerCase();
export function normalizeInterests(value){return Array.isArray(value)?[...new Set(value.filter(topic=>writingTopics.includes(topic)))]:[];}
const validKeyword=value=>typeof value==='string'&&value.trim().length>0&&value.length<=100&&!/[\u0000-\u001f\u007f]/.test(value);
const numeric=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
export function topicMap(advisor){const map=new Map();for(const row of advisor?.rows||[]){if(!writingTopics.includes(row.topic)||!validKeyword(row.keyword))continue;const id=key(row.keyword);if(!map.has(id))map.set(id,[]);if(!map.get(id).includes(row.topic))map.get(id).push(row.topic);}return map;}
export function trendKind(row,advisor={},now=Date.now()){
 const day=new Date(now+9*3600000).toISOString().slice(0,10),period=advisor.period;
 const current=typeof period==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(period)&&period<=day&&now-Date.parse(period+'T00:00:00+09:00')<3*86400000;
 const signal=current&&(advisor.rows||[]).find(item=>key(item.keyword)===key(row.keyword)&&/^(new|신규|[↑+]\d+)$/i.test(String(item.changeText||'')));
 if(signal)return {label:'시기성 주제',reason:'최근 집계의 유입 순위 상승·신규 진입 신호입니다. 장기 지속 여부와 검색량 증가는 별도 확인이 필요합니다.'};
 const series=(Array.isArray(row.trend)?row.trend:[]).filter(item=>numeric(item.ratio)&&Number.isFinite(Date.parse(item.period))&&Date.parse(item.period)<=now).sort((a,b)=>Date.parse(a.period)-Date.parse(b.period));
 const months=new Set(series.map(item=>item.period.slice(0,7)));
 if(months.size>=6&&Date.parse(series.at(-1).period)-Date.parse(series[0].period)>=150*86400000&&now-Date.parse(series.at(-1).period)<45*86400000){const mean=series.reduce((sum,item)=>sum+item.ratio,0)/series.length;const variation=Math.sqrt(series.reduce((sum,item)=>sum+(item.ratio-mean)**2,0)/series.length)/(mean||1);if(mean>0&&variation<=0.35)return {label:'꾸준한 주제',reason:'6개월 이상 상대 추세의 변동이 작은 표본에 따른 자체 분류입니다. 앞으로의 수요를 보장하지 않습니다.'};}
 return {label:'추세 미확인',reason:'꾸준함·시기성을 구분할 추세 자료가 부족하거나 오래됐습니다.'};
}
export const experienceKind=keyword=>/후기|사용기|체험|방문기|내돈내산|방문후기/.test(keyword)?'경험 필요':'정보 정리형';
export function recommendationPool(items,advisor={},interests=[],now=Date.now()){
 const topics=topicMap(advisor),selected=normalizeInterests(interests),seen=new Set();
 return (Array.isArray(items)?items:[]).filter(row=>{if(!row||!validKeyword(row.keyword)||seen.has(key(row.keyword)))return false;seen.add(key(row.keyword));const age=now-Date.parse(row.checkedAt);return age>=0&&age<48*3600000&&['good','neutral'].includes(keywordFit(row).tone);}).map(row=>({...row,topics:writingTopics.includes(row.topic)?[row.topic]:topics.get(key(row.keyword))||[],trendInfo:trendKind(row,advisor,now),experienceLabel:experienceKind(row.keyword),specific:/\s|사용법|고르는|추천|비교|방법|후기|가격|할인|기본정보/.test(row.keyword)})).filter(row=>!selected.length||row.topics.some(topic=>selected.includes(topic))).sort((a,b)=>Number(b.specific)-Number(a.specific)||compareKeywordFit(a,b));
}
export function pageRecommendations(rows,page=0){const pages=Math.max(1,Math.ceil(rows.length/6));return rows.slice((page%pages)*6,(page%pages)*6+6);}
export function buildWritingPlan(row,direction='info',experience=false){
 if(!row||!validKeyword(row.keyword)||!Object.hasOwn(directions,direction))throw Error('키워드와 글 방향을 확인하세요.');
 if(direction==='experience'&&experience!==true)throw Error('직접 경험한 경우에만 경험 기록을 선택하세요.');
 const keyword=row.keyword.trim(),templates={
 info:{intent:'핵심 정보를 빠르게 이해하려는 독자',titles:[`${keyword}: 알아둘 정보와 확인할 사항`,`${keyword} 궁금할 때 먼저 살펴볼 내용`,`${keyword} 정보 정리와 자주 묻는 질문`],outline:['독자가 궁금해하는 핵심 질문','공식 자료에서 확인한 정보와 기준일','조건에 따라 달라지는 점·주의할 사항','출처와 남은 궁금증 정리']},
 compare:{intent:'대안의 차이를 비교하려는 독자',titles:[`${keyword} 비교: 어떤 기준으로 살펴볼까`,`${keyword} 차이점과 비교 전 확인할 조건`,`${keyword} 비교표에 넣을 항목 정리`],outline:['비교 대상과 동일하게 맞출 조건','가격·기능 등 확인 가능한 항목 비교표','독자의 상황별 장단점과 제약','정보 확인일·공식 출처·판단이 어려운 부분']},
 criteria:{intent:'자신에게 맞는 선택 기준을 찾는 독자',titles:[`${keyword} 선택 전 확인할 기준`,`${keyword} 고를 때 체크할 항목 정리`,`${keyword}: 내 상황에 맞게 판단하는 방법`],outline:['선택하려는 목적과 독자의 조건','공식 자료로 확인할 핵심 기준','조건별 체크리스트와 제외할 경우','최종 확인 사항과 참고 출처']},
 experience:{intent:'실제 경험의 조건과 과정을 알고 싶은 독자',titles:[`${keyword} 경험 기록: 과정과 느낀 점`,`${keyword} 직접 경험하며 확인한 것들`,`${keyword} 경험을 정리하기 전후 달라진 생각`],outline:['직접 경험한 날짜·상황·선택한 이유','실제로 한 행동과 관찰한 과정','좋았던 점·아쉬운 점과 개인차','경험의 한계·광고 여부·추가 확인 자료']}
 };
 return {keyword,direction,experience:direction==='experience',...templates[direction],label:'자동 구성 예시',guidance:'규칙 기반 초안입니다. 실제 검색 결과를 분석한 검색 의도 판정이 아니며, 사실·출처를 확인하고 표현을 다듬어 주세요.'};
}
export function normalizeWritingPlans(value){
 if(!Array.isArray(value))return [];
 const seen=new Set();return value.slice(0,50).filter(plan=>{if(!plan||typeof plan.id!=='string'||!/^[\w-]{1,80}$/.test(plan.id)||seen.has(plan.id)||!validKeyword(plan.keyword)||!Object.hasOwn(directions,plan.direction)||!Number.isFinite(Date.parse(plan.savedAt))||plan.direction==='experience'&&plan.experience!==true)return false;for(const [field,length]of [['titles',3],['outline',4]])if(!Array.isArray(plan[field])||plan[field].length!==length||plan[field].some(text=>typeof text!=='string'||text.length>250))return false;seen.add(plan.id);return true;}).map(plan=>({id:plan.id,keyword:plan.keyword,direction:plan.direction,experience:plan.experience===true,titles:plan.titles,outline:plan.outline,intent:typeof plan.intent==='string'?plan.intent.slice(0,250):'',savedAt:plan.savedAt,checkedAt:typeof plan.checkedAt==='string'?plan.checkedAt:'',totalSearch:numeric(plan.totalSearch)?plan.totalSearch:null,blogCount:numeric(plan.blogCount)?plan.blogCount:null,sourceKind:plan.sourceKind==='main'?'main':null}));
}
export function writingPlanText(plan){return `${plan.keyword} · ${directions[plan.direction]}\n자동 구성 예시 (규칙 기반)\n\n예상 독자 의도: ${plan.intent}\n\n제목 후보\n${plan.titles.map((text,index)=>`${index+1}. ${text}`).join('\n')}\n\n목차\n${plan.outline.map((text,index)=>`${index+1}. ${text}`).join('\n')}\n\n사실·출처를 확인하고 작성하세요. 경험을 확인하지 않은 내용은 경험담으로 쓰지 마세요.`;}
