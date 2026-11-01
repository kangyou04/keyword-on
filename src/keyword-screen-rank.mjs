import {createHash} from 'node:crypto';
import {postIdentity} from './keyword-blog-exposure.mjs';
const fail=message=>Object.assign(new Error(message),{status:502});
const decode=value=>value.replace(/&amp;/g,'&').replace(/&#(?:x([0-9a-f]+)|(\d+));/gi,(_,hex,num)=>{const n=parseInt(hex||num,hex?16:10);return n<=0x10ffff?String.fromCodePoint(n):'';}).replace(/&quot;/g,'"').replace(/&#39;/g,"'");
export function parseBlogScreen(html){
 if(typeof html!=='string'||html.length>2*1024*1024)throw fail('검색 화면 크기를 확인할 수 없습니다.');
 const content=html.replace(/<script\b[\s\S]*?<\/script>/gi,'').replace(/<style\b[\s\S]*?<\/style>/gi,'');
 if(!/<title>[^<]*네이버 블로그검색<\/title>/.test(content)||!/<div\b[^>]*\bid=["']main_pack["']/.test(content)||/자동입력 방지|비정상적인 접근|접근이 제한되었습니다/.test(content))throw fail('네이버 블로그 검색 화면을 정상적으로 확인할 수 없습니다.');
 const main=content.slice(content.search(/<div\b[^>]*\bid=["']main_pack["']/)),items=[],seen=new Set();
 for(const match of main.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)){
  if(!/\bdata-heatmap-target=["']\.nblg["']/.test(match[1]))continue;
  const raw=match[1].match(/\bhref=["']([^"']+)["']/)?.[1];if(!raw)continue;
  let url;try{url=new URL(decode(raw));if(!['https:','http:'].includes(url.protocol)||url.username||url.password)continue;}catch{continue;}
  const identity=postIdentity(url.href),key=identity||url.origin+url.pathname;
  if(seen.has(key))continue;seen.add(key);items.push({identity,url:identity?'https://blog.naver.com/'+identity:url.href,title:decode(match[2].replace(/<[^>]*>/g,' ').replace(/새 창 열림/g,'').replace(/\s+/g,' ').trim()).slice(0,200)});
  if(items.length>=100)break;
 }
 if(!items.length)throw fail('검색 결과의 화면 구조가 달라 순위를 확인할 수 없습니다.');
 return items;
}
export async function fetchBlogScreen(keyword,{fetchImpl=fetch}={}){
 const url='https://search.naver.com/search.naver?ssc=tab.blog.all&query='+encodeURIComponent(keyword);let response;
 try{response=await fetchImpl(url,{redirect:'manual',signal:AbortSignal.timeout(12000),headers:{Accept:'text/html','Accept-Language':'ko-KR'}});}catch{throw fail('네이버 검색 화면 연결에 실패했습니다.');}
 if(!response.ok)throw fail('네이버가 화면 조회를 허용하지 않았습니다. 직접 검색으로 확인해 주세요.');
 const chunks=[];let bytes=0;for await(const chunk of response.body){bytes+=chunk.byteLength;if(bytes>2*1024*1024)throw fail('검색 화면 크기 제한을 초과했습니다.');chunks.push(chunk);}
 return parseBlogScreen(Buffer.concat(chunks).toString('utf8'));
}
export async function checkScreenRank(input,keyword,{cache,admit,reserve,fetchScreen=fetchBlogScreen,now=Date.now()}={}){
 const identity=postIdentity(input),query=typeof keyword==='string'?keyword.trim().replace(/\s+/g,' '):'';
 if(!identity||!query||query.length>100)throw Object.assign(new Error('글 주소와 1~100자 키워드를 확인해 주세요.'),{status:400});
 const key='screen-rank:v1:'+createHash('sha256').update(query).digest('hex'),cached=await cache.get(key);let value=cached,stale=false,message='';
 if(!cached||now-cached.at>=(cached.error?300000:3600000)){
  try{await admit();await reserve();const items=await fetchScreen(query);value={at:now,items};await cache.set(key,value,172800);}
  catch(error){message=error.status===429?'화면 조회 한도에 도달했습니다.':error.message||'검색 화면 확인에 실패했습니다.';
   if(cached&&!cached.error){value=cached;stale=true;}else{value={at:now,error:message};await cache.set(key,value,300);}}
 }
 if(value.error)return {state:'error',keyword:query,message:value.error,source:'naver-blog-screen'};
 const index=value.items.findIndex(item=>item.identity===identity);
 return {state:index>=0?'found':'not_found',position:index>=0?index+1:null,keyword:query,examined:value.items.length,checkedAt:new Date(value.at).toISOString(),cached:value===cached,stale,message,source:'naver-blog-screen',scope:'네이버 블로그 PC 관련도순 · 로그인 쿠키 없이 받은 첫 화면 · 추가 스크롤 결과 제외 · 접속 환경에 따라 달라질 수 있습니다.',searchUrl:'https://search.naver.com/search.naver?ssc=tab.blog.all&query='+encodeURIComponent(query),evidence:value.items.slice(0,5).map((item,i)=>({position:i+1,title:item.title,url:item.url}))};
}
