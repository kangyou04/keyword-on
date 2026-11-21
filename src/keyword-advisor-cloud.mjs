import {validateMainInflow} from './keyword-advisor-main.mjs';
import {validateAdvisorDemographics} from './keyword-advisor-demo.mjs';
export const advisorTopics=['맛집','패션·미용','세계여행','국내여행','육아·결혼','상품리뷰','비즈니스·경제','일상·생각','요리·레시피','건강·의학','교육·학문','IT·컴퓨터','인테리어·DIY','스타·연예인','자동차','취미','스포츠','방송','사회·정치','드라마','게임','문학·책','영화','반려동물','공연·전시','음악','어학·외국어','만화·애니','원예·재배','좋은글·이미지','사진','미술·디자인'];
export function advisorPeriod(now=Date.now()){return new Date(now+9*3600000-86400000).toISOString().slice(0,10);}
export function validateAdvisorSnapshot(value,now=Date.now()){
 if(value?.version!==1||!Array.isArray(value.rows)||value.rows.length<32||value.rows.length>640)throw Error('전체 주제 자료 형식을 확인해 주세요.');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value.period)||!Number.isFinite(Date.parse(value.period))||new Date(value.period).toISOString().slice(0,10)!==value.period||value.period>advisorPeriod(now)||value.period<advisorPeriod(now-86400000))throw Error('자료 집계일이 최신 범위를 벗어났습니다.');
 const captured=Date.parse(value.capturedAt);if(!Number.isFinite(captured)||now-captured>86400000||captured-now>300000)throw Error('수집 시각을 확인해 주세요.');
 const rows=[],seen=new Set(),covered=new Set();
 for(const row of value.rows){
  if(!advisorTopics.includes(row.topic)||row.period!==value.period||typeof row.keyword!=='string'||!row.keyword.trim()||row.keyword.length>200||/[\u0000-\u001f]/.test(row.keyword)||!Number.isInteger(row.rank)||row.rank<1||row.rank>20||typeof row.ratio!=='number'||!Number.isFinite(row.ratio)||row.ratio<0||row.ratio>1||row.rankChange!==null&&(!Number.isInteger(row.rankChange)||Math.abs(row.rankChange)>100000))throw Error('주제별 형식 확인 필요: '+JSON.stringify({topic:advisorTopics.includes(row.topic)?row.topic:'unknown',rank:typeof row.rank==='number'?row.rank:typeof row.rank,ratio:typeof row.ratio==='number'?row.ratio:typeof row.ratio,change:typeof row.rankChange==='number'?row.rankChange:row.rankChange===null?'null':typeof row.rankChange,periodMatches:row.period===value.period}));
  const key=row.topic+':'+row.rank;if(seen.has(key))throw Error('중복 순위가 있습니다.');seen.add(key);covered.add(row.topic);
  rows.push({keyword:row.keyword.trim(),topic:row.topic,rank:row.rank,ratio:row.ratio,rankChange:row.rankChange,changeText:row.rankChange===null?'new':row.rankChange===0?'-':(row.rankChange>0?'↑':'↓')+Math.abs(row.rankChange),share:row.ratio*100,shareUnit:'% (원본 ratio × 100)',kind:'category',period:value.period,sourceUrl:'https://creator-advisor.naver.com/'});
 }
 if(covered.size!==advisorTopics.length)throw Error('32개 주제 중 누락된 자료가 있습니다.');
 return {version:1,source:'NAVER Creator Advisor',capturedAt:new Date(captured).toISOString(),period:value.period,rows,topics:[...covered],coverage:{expected:32,collected:covered.size},...(value.main?{main:validateMainInflow(value.main,now)}:{}),...(value.demographics?{demographics:validateAdvisorDemographics(value.demographics,now)}:{}),...(value.demographicsError==='COLLECTION_FAILED'?{demographicsError:value.demographicsError}:{}),...(value.mainError==='COLLECTION_FAILED'?{mainError:value.mainError}:{}),...(value.changeSource==='NAVER official rankChange'?{changeSource:value.changeSource}:{}),stale:false,message:'전체 주제 일간 자료입니다.'};
}
export async function collectAdvisorTopics({cookie,fetchImpl=fetch,now=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms)),previousSnapshot}){
 if(typeof cookie!=='string'||!cookie||/[\r\n]/.test(cookie))throw Error('클라우드 네이버 로그인 세션이 필요합니다.');
 async function fetchPeriod(period){
  const rows=[];
  for(let i=0;i<advisorTopics.length;i+=3){
   const topics=advisorTopics.slice(i,i+3),url=new URL('https://creator-advisor.naver.com/api/v6/trend/category');
   for(const [key,value]of Object.entries({service:'naver_blog',contentType:'text',categories:topics.join(','),interval:'day',date:period,hasRankChange:'true',limit:'20'}))url.searchParams.set(key,value);
   const request=()=>fetchImpl(url,{headers:{Cookie:cookie,Accept:'application/json',Referer:'https://creator-advisor.naver.com/'},redirect:'error',signal:AbortSignal.timeout(15000)});
   let response, retried=false;
   try{response=await request();}catch(error){
    if(error.advisorStep==='auth')throw error;
    await sleep(1200);retried=true;response=await request();
   }
   if(!retried&&[429,500,502,503,504].includes(response.status)){
    await sleep(1200);response=await request();
   }
   if([401,403].includes(response.status))throw Error('네이버 클라우드 로그인 세션이 만료되었거나 이 실행 환경이 거절됐습니다. 재로그인이 필요합니다.');
   if(!response.ok)throw Object.assign(Error('네이버 자료 요청이 실패했습니다. 기존 자료를 유지합니다.'),{advisorStep:'topics',httpStatus:response.status});
   const text=await response.text();if(Buffer.byteLength(text)>2097152)throw Error('네이버 응답이 너무 큽니다.');let payload;try{payload=JSON.parse(text);}catch{throw Error('네이버 응답 형식이 올바르지 않습니다.');}
   if(payload.parameters?.date!==period||!Array.isArray(payload.data))throw Error('네이버 집계일·응답 형식이 일치하지 않습니다.');
   for(const topic of topics){const category=payload.data.find(item=>item.category===topic);if(!category||!Array.isArray(category.queryList)||category.queryList.length!==20||new Set(category.queryList.map(row=>row.rank)).size!==20||category.queryList.some(row=>!Number.isInteger(row.rank)||row.rank<1||row.rank>20))throw Error('일부 주제의 상위 20개 자료가 준비되지 않았습니다.');for(const row of category.queryList)rows.push({keyword:row.query,rank:row.rank,ratio:row.ratio,rankChange:row.rankChange,topic,period});}
   if(i+3<advisorTopics.length)await sleep(1000);
  }
  return rows;
 }
 const period=advisorPeriod(now()),rows=await fetchPeriod(period);
 if(rows.some(row=>row.rankChange===undefined))throw Error('네이버 공식 순위 변화 자료가 누락됐습니다. 기존 자료를 유지합니다.');
 const snapshot=validateAdvisorSnapshot({version:1,period,capturedAt:new Date(now()).toISOString(),rows},now());
 snapshot.changeSource='NAVER official rankChange';return snapshot;
}
