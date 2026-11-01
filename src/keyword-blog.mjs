import { xmlTag } from './trend-sources.mjs';

export class BlogDiagnosisError extends Error { constructor(message, status = 400) { super(message); this.status = status; } }
export function naverBlogId(input) {
  if (typeof input !== 'string' || input.length > 1000) throw new BlogDiagnosisError('네이버 블로그 ID 또는 주소를 입력해 주세요.');
  const value=input.trim();
  if (/\.\.|%2e|%2f|%5c/i.test(value)) throw new BlogDiagnosisError('주소의 경로를 확인해 주세요.');
  if (/^[a-zA-Z0-9_-]{1,50}$/.test(value)) return value;
  let url;try{url=new URL(value);}catch{throw new BlogDiagnosisError('네이버 블로그 주소 또는 ID만 입력할 수 있습니다.');}
  if (!['https:','http:'].includes(url.protocol)||!['blog.naver.com','m.blog.naver.com'].includes(url.hostname)||url.port||url.username||url.password) throw new BlogDiagnosisError('blog.naver.com 또는 m.blog.naver.com 주소만 지원합니다.');
  let id;
  if (/^\/(PostView|PostList)\.naver$/.test(url.pathname)) id=url.searchParams.get('blogId');
  else {const match=url.pathname.match(/^\/([a-zA-Z0-9_-]{1,50})(?:\/\d+)?\/?$/);id=match?.[1];}
  if (!id||!/^[a-zA-Z0-9_-]{1,50}$/.test(id)) throw new BlogDiagnosisError('블로그 ID를 찾지 못했습니다. 블로그 홈 주소를 입력해 주세요.');
  return id;
}
const cleanText = text => text.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();
export function parseBlogRss(xml, blogId, now = new Date()) {
  if (typeof xml !== 'string'||/<!DOCTYPE|<!ENTITY/i.test(xml)||!/<rss\b/i.test(xml)||!/<channel\b/i.test(xml)) throw new BlogDiagnosisError('공개 RSS 형식을 확인할 수 없습니다.',502);
  const channel=xml.match(/<channel(?:\s[^>]*)?>([\s\S]*?)<\/channel>/i)?.[1];
  if(!channel)throw new BlogDiagnosisError('공개 RSS 채널을 읽을 수 없습니다.',502);
  const seen=new Set();
  const entries=[...channel.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)].slice(0,100).map(([,item])=>{
    const title=cleanText(xmlTag(item,'title')),description=cleanText(xmlTag(item,'description')),rawDate=xmlTag(item,'pubDate'),stamp=Date.parse(rawDate);
    let link=`https://blog.naver.com/${blogId}`;try{const source=new URL(xmlTag(item,'link'));if(['blog.naver.com','m.blog.naver.com'].includes(source.hostname)&&['http:','https:'].includes(source.protocol)&&!source.username&&!source.password&&!source.port)link=source.href;}catch{}
    return {title,link,publishedAt:Number.isFinite(stamp)&&stamp<=now.getTime()?new Date(stamp).toISOString():null,titleLength:[...title].length,summaryLength:[...description].length};
  }).filter(item=>{const key=item.link===`https://blog.naver.com/${blogId}`?JSON.stringify([item.title,item.publishedAt]):item.link;if(seen.has(key))return false;seen.add(key);return true;});
  const beforeItems=channel.split(/<item\b/i)[0],validDates=entries.filter(item=>item.publishedAt),ages=validDates.map(item=>Math.max(0,(now-Date.parse(item.publishedAt))/86400000));
  const round=value=>Math.round(value*10)/10;
  const recent30=ages.filter(age=>age<=30).length,latestAge=ages.length?Math.min(...ages):null;
  const structuredTitles=entries.filter(item=>item.titleLength>=10&&item.titleLength<=60).length;
  const averageSummary=entries.length?entries.reduce((sum,item)=>sum+item.summaryLength,0)/entries.length:null;
  const dimensions=[
    {id:'activity',label:'최근 발행 활동',value:validDates.length?round(Math.min(25,recent30/8*25)):null,max:25,formula:'관찰된 최근 30일 발행 글 수 ÷ 8 × 25, 최대 25점',observation:{recent30Posts:recent30,validDatePosts:validDates.length}},
    {id:'recency',label:'최근 발행 시점',value:latestAge===null?null:round(Math.max(0,25-latestAge/30*25)),max:25,formula:'25 − 최근 글 경과일 ÷ 30 × 25, 최소 0점',observation:{latestAgeDays:latestAge===null?null:round(latestAge)}},
    {id:'title',label:'제목 길이 구성',value:entries.length?round(structuredTitles/entries.length*25):null,max:25,formula:'10~60자인 제목 수 ÷ 관찰 글 수 × 25',observation:{titlesInRange:structuredTitles,sampleCount:entries.length}},
    {id:'summary',label:'RSS 요약 정보량',value:averageSummary===null?null:round(Math.min(25,averageSummary/200*25)),max:25,formula:'RSS 요약 평균 글자 수 ÷ 200 × 25, 최대 25점',observation:{averageSummaryCharacters:averageSummary===null?null:round(averageSummary)}}
  ];
  return {blogId,blogUrl:`https://blog.naver.com/${blogId}`,title:cleanText(xmlTag(beforeItems,'title'))||blogId,sampleCount:entries.length,validDateCount:validDates.length,latestPublishedAt:validDates.length?validDates.reduce((latest,item)=>item.publishedAt>latest?item.publishedAt:latest,''):null,dimensions,totalScore:dimensions.every(item=>item.value!==null)?round(dimensions.reduce((sum,item)=>sum+item.value,0)):null,scoreName:'공개 RSS 표본 활동 점수 · 자체 산식',engagement:null,searchExposure:null,naverOfficialIndex:null,posts:entries,limitations:['네이버 공식 블로그 지수·검색 순위·저품질 판정이 아닙니다.','공개 RSS에 포함된 최근 글 표본만 관찰합니다. 전체 발행량·전체 본문을 조사한 결과가 아닙니다.','조회수·방문자·공감·댓글·검색 노출은 RSS로 확인하지 않아 미조회입니다.','제목 길이와 요약 길이는 형식 관찰값이며 글의 품질이나 검색 성과를 보장하지 않습니다.','RSS 발행일이 없으면 활동·최근성 및 총점을 미조회로 표시합니다.']};
}
export async function diagnoseBlog(input,{fetchImpl=globalThis.fetch,now=new Date()}={}) {
  const blogId=naverBlogId(input),sourceUrl=`https://rss.blog.naver.com/${blogId}.xml`;
  let response;
  try{response=await fetchImpl(sourceUrl,{redirect:'manual',signal:AbortSignal.timeout(15000),headers:{Accept:'application/rss+xml, application/xml, text/xml'}});}catch{throw new BlogDiagnosisError('공개 RSS 연결이 실패했습니다. 주소·공개 설정을 확인하거나 잠시 후 다시 시도해 주세요.',502);}
  if(!response.ok)throw new BlogDiagnosisError(`공개 RSS가 HTTP ${response.status}를 반환했습니다. 비공개·미발행 블로그는 진단할 수 없습니다.`,response.status===404?404:502);
  const limit=2*1024*1024;
  if(Number(response.headers?.get('content-length'))>limit)throw new BlogDiagnosisError('RSS 응답이 2MB 제한을 초과했습니다.',502);
  const chunks=[];let size=0;
  if(!response.body)throw new BlogDiagnosisError('RSS 응답 본문이 없습니다.',502);
  try {for await(const chunk of response.body){size+=chunk.byteLength;if(size>limit){throw new BlogDiagnosisError('RSS 응답이 2MB 제한을 초과했습니다.',502);}chunks.push(chunk);}}
  catch(error){if(error instanceof BlogDiagnosisError)throw error;throw new BlogDiagnosisError('RSS를 읽는 동안 연결이 중단되었습니다.',502);}
  const xml=Buffer.concat(chunks).toString('utf8');
  return {...parseBlogRss(xml,blogId,new Date(now)),source:'naver-public-rss',sourceUrl,fetchedAt:new Date(now).toISOString()};
}
