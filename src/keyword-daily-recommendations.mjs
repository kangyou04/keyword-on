import {keywordFit,compareKeywordFit} from './keyword-web/content-fit.js';
export const recommendationDay=now=>new Date(now+9*3600000).toISOString().slice(0,10);
export function freshRecommendations(snapshot={},now=Date.now()) {
 return {...snapshot,items:(snapshot.items||[]).filter(row=>now-Date.parse(row.checkedAt)>=0&&now-Date.parse(row.checkedAt)<48*3600000&&keywordFit(row).tone==='good').sort(compareKeywordFit).slice(0,30)};
}
export async function refreshDailyRecommendations({db,providers,config,budgets,risingProvider,seed={},now=Date.now}) {
 const started=now(),day=recommendationDay(started);
 const canAttempt=state=>state.attemptDay!==day||(state.retryable===true&&(state.attemptCount||1)<2&&started-Date.parse(state.lastAttemptAt)>=3600000);
 const existing=await db.get('recommendations')||seed.recommendations||{items:[]};
 if(!canAttempt(existing))return {skipped:true,...freshRecommendations(existing,started)};
 const lock=await db.lock();if(!lock)return {skipped:true,message:'다른 조회가 진행 중입니다.'};
 try{
  const latest=await db.get('recommendations')||existing;if(!canAttempt(latest))return {skipped:true,...freshRecommendations(latest,started)};
  let state={...latest,attemptDay:day,attemptCount:latest.attemptDay===day?(latest.attemptCount||1)+1:1,retryable:false,lastAttemptAt:new Date(started).toISOString(),message:''};
  // Persist before providers: only a reported failure can retry once, after an hour.
  await db.set('recommendations',state);
  const calls={searchad:0,blog:0};let discovered=[],checked=[],limited=false,failed=false;
  const reserve=async kind=>{if(!await db.reserve(kind,1,budgets[kind])){limited=true;return false;}calls[kind]++;return true;};
  try{
   let rising=await db.get('rising');
   try{if(!rising||started-rising.at>=300000){const value=await risingProvider();rising={at:now(),value};await db.set('rising',rising);}}catch{}
   const topics=['여행','인테리어','건강식단','캠핑','반려동물','운동','육아','생활용품','뷰티','자동차','요리','재테크'];
   const index=Math.floor(started/86400000)%topics.length;
   const trend=(rising?.value?.items||[]).filter(r=>r.keyword&&r.keyword.length<=50);
   const seeds=[trend.length?trend[index%trend.length].keyword:topics[index],topics[(index+5)%topics.length]];
   for(const keyword of new Set(seeds)){
    if(now()-started>22000||!await reserve('searchad'))break;
    discovered.push(...(await providers.keywords(config.searchad,keyword)).slice(0,1000).map(row=>({...row,volumeAt:new Date(now()).toISOString()}))); 
   }
   const previous=await db.get('recommendation-candidates')||[];
   const candidates=[...new Map([...previous,...discovered].map(r=>[r.keyword,r])).values()].filter(r=>typeof r.totalSearch==='number'&&r.totalSearch>=1000&&started-Date.parse(r.volumeAt||r.checkedAt)<7*86400000);
   // Rotate through untested candidates, plus recheck existing recommendations each day.
   const old=new Set((latest.items||[]).map(r=>r.keyword));
   const fresh=candidates.filter(r=>!old.has(r.keyword)).sort((a,b)=>b.totalSearch-a.totalSearch);
   const offset=fresh.length?(Math.floor(started/86400000)*6)%fresh.length:0;
   const rotated=[...fresh.slice(offset),...fresh.slice(0,offset)];
   const pending=[...new Map([...rotated.slice(0,8),...(latest.items||[]).map(row=>candidates.find(r=>r.keyword===row.keyword)).filter(Boolean).slice(0,4),...rotated.slice(8)].map(r=>[r.keyword,r])).values()].slice(0,12);
   for(const row of pending){
    if(now()-started>43000||!await reserve('blog'))break;
    const blogCount=await providers.blog(config.naver,row.keyword);
    checked.push({...row,blogCount,demandRatio:blogCount>0?row.totalSearch/blogCount:null,checkedAt:new Date(now()).toISOString()});
   }
   const tested=new Set(checked.map(r=>r.keyword));
   await db.set('recommendation-candidates',[...candidates.filter(r=>!tested.has(r.keyword)),...checked].slice(-3000));
  }catch{failed=true;}
  const revised=new Set(checked.map(r=>r.keyword));
  state=freshRecommendations({...state,items:[...(latest.items||[]).filter(r=>!revised.has(r.keyword)),...checked],lastCompletedAt:new Date(now()).toISOString(),calls,message:limited?'오늘 호출 예산에 도달해 확인된 추천을 표시합니다.':failed?'일부 갱신에 실패해 유효한 저장 추천을 표시합니다.':'매일 오전 6시경 자동 점검 · 48시간 내 확인한 추천입니다.'},now());
  state.retryable=failed&&!limited&&state.attemptCount<2;
  if(checked.length)state.lastSuccessAt=new Date(now()).toISOString();
  await db.set('recommendations',state);return state;
 }finally{await db.unlock(lock);}
}
