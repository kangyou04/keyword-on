const ages=['0-12세','13-18세','19-24세','25-29세','30-34세','35-39세','40-44세','45-49세','50-54세','55-59세','60세 이상'];
export const advisorCohorts=['f','m'].flatMap(gender=>ages.map((age,index)=>({gender,age:String(index+1).padStart(2,'0'),genderLabel:gender==='f'?'여자':'남자',ageLabel:age})));
const periodAt=now=>new Date(now+9*3600000-86400000).toISOString().slice(0,10);
export function demoIsCurrent(value,period){return value?.period===period&&value.coverage?.collected===22&&value.rows?.length===440;}
export function validateAdvisorDemographics(value,now=Date.now()){
 if(!value||!/^\d{4}-\d{2}-\d{2}$/.test(value.period)||!Number.isFinite(Date.parse(value.period))||new Date(value.period).toISOString().slice(0,10)!==value.period||value.period>periodAt(now)||value.period<periodAt(now-2*86400000)||!Number.isFinite(Date.parse(value.capturedAt))||Date.parse(value.capturedAt)>now+300000||now-Date.parse(value.capturedAt)>3*86400000||!Array.isArray(value.rows)||value.rows.length!==440)throw Error('성별·연령별 집계일·수집 범위를 확인하세요.');
 const seen=new Set(),groups=new Set();
 const rows=value.rows.map(row=>{const cohort=advisorCohorts.find(c=>c.gender===row.gender&&c.age===row.age);const key=row.gender+':'+row.age+':'+row.rank;
  if(!cohort||row.period!==value.period||typeof row.keyword!=='string'||!row.keyword.trim()||row.keyword.length>200||/[\u0000-\u001f]/.test(row.keyword)||!Number.isInteger(row.rank)||row.rank<1||row.rank>20||seen.has(key)||typeof row.ratio!=='number'||!Number.isFinite(row.ratio)||row.ratio<0||row.ratio>1||row.rankChange!==null&&(!Number.isInteger(row.rankChange)||Math.abs(row.rankChange)>100000))throw Error('성별·연령별 키워드·순위·비율 형식이 올바르지 않습니다.');
  seen.add(key);groups.add(row.gender+':'+row.age);
  return {...cohort,keyword:row.keyword.trim(),rank:row.rank,ratio:row.ratio,rankChange:row.rankChange,changeText:row.rankChange===null?'new':row.rankChange===0?'-':(row.rankChange>0?'↑':'↓')+Math.abs(row.rankChange),share:row.ratio*100,kind:'demo',period:value.period};
 });
 if(groups.size!==22)throw Error('성별·연령별 그룹이 누락됐습니다.');
 return {period:value.period,capturedAt:new Date(value.capturedAt).toISOString(),source:'NAVER Creator Advisor',metric:'검색 유입 순위·비율',coverage:{expected:22,collected:groups.size},rows};
}
export async function collectAdvisorDemographics({fetchImpl=fetch,period=periodAt(Date.now()),now=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms))}){
 const rows=[];
 for(const [index,cohort] of advisorCohorts.entries()){
  const url=new URL('https://creator-advisor.naver.com/api/v6/trend/demo');
  for(const [key,value] of Object.entries({service:'naver_blog',interval:'day',metric:'cv',date:period,age:cohort.age,gender:cohort.gender,hasRankChange:'true',limit:'20'}))url.searchParams.set(key,value);
  const response=await fetchImpl(url,{redirect:'error',signal:AbortSignal.timeout(15000)});
  if([401,403].includes(response.status))throw Error('성별·연령별 네이버 로그인 재확인이 필요합니다.');
  if(!response.ok)throw Error('성별·연령별 자료 요청에 실패했습니다.');
  const text=await response.text();if(Buffer.byteLength(text)>262144)throw Error('성별·연령별 응답이 너무 큽니다.');
  const payload=JSON.parse(text),p=payload.parameters;
  if(p?.date!==period||p?.gender!==cohort.gender||p?.age!==cohort.age||p?.service!=='naver_blog'||p?.metric!=='cv'||p?.interval!=='day'||!Array.isArray(payload.data)||payload.data.length!==1||payload.data[0].category!==cohort.gender+'_'+cohort.age||payload.data[0].queryList?.length!==20)throw Error('성별·연령별 집계일·그룹·상위 20개 형식 불일치');
  for(const row of payload.data[0].queryList)rows.push({...cohort,period,keyword:row.query,rank:row.rank,ratio:row.ratio,rankChange:row.rankChange});
  if(index+1<advisorCohorts.length)await sleep(300);
 }
 return validateAdvisorDemographics({period,capturedAt:new Date(now()).toISOString(),rows},now());
}
