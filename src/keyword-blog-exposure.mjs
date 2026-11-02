import {createHash} from 'node:crypto';
import {naverBlogId} from './keyword-blog.mjs';
export function postIdentity(input){
 try{const url=new URL(input);if(!['http:','https:'].includes(url.protocol)||!['blog.naver.com','m.blog.naver.com'].includes(url.hostname)||url.port||url.username||url.password)return null;
 const id=naverBlogId(input),number=/^\/(PostView)\.naver$/.test(url.pathname)?url.searchParams.get('logNo'):url.pathname.match(/^\/[^/]+\/(\d+)\/?$/)?.[1];
 return /^\d{1,25}$/.test(number||'')?`${id.toLowerCase()}/${number}`:null;}catch{return null;}
}
const keyFor=post=>'exposure:v1:'+createHash('sha256').update(JSON.stringify([postIdentity(post.link),post.title])).digest('hex');
export async function checkPostRank(input,keyword,{cache,search,admit,now=Date.now()}={}){
 const identity=postIdentity(input),query=typeof keyword==='string'?keyword.trim().replace(/\s+/g,' '):'';
 if(!identity||!query||query.length>100||/[\u0000-\u001f\u007f]/.test(query))throw Object.assign(new Error('네이버 글 주소와 1~100자 키워드를 입력해 주세요.'),{status:400});
 const digest=value=>createHash('sha256').update(value).digest('hex'),key='post-rank:v1:'+digest(JSON.stringify([identity,query])),shared='rank-query:v1:'+digest(query),cached=await cache.get(key);
 if(cached&&now-cached.at<(cached.value.state==='error'?300000:3600000))return {...cached.value,cached:true};
 try{
  let results=await cache.get(shared);
  if(!results||now-results.at>=3600000){await admit();const response=await search(query);results={at:now,identities:response.items.map(item=>postIdentity(item.link))};await cache.set(shared,results,172800);}
  const index=results.identities.indexOf(identity),value={state:index>=0?'found':'not_found',keyword:query,postUrl:`https://blog.naver.com/${identity}`,position:index>=0?index+1:null,examined:results.identities.length,checkedAt:new Date(results.at).toISOString(),scope:'네이버 블로그 검색 API · 정확도순 상위 100개 · 실제 블로그·통합검색 화면의 순위와 다를 수 있습니다.'};
  await cache.set(key,{at:results.at,value});return {...value,cached:results.at!==now};
 }catch(error){const message=error.status===429?'호출 한도로 새 순위 조회를 중지했습니다.':error.status===503?'검색 API 연결 상태를 확인해 주세요.':'검색 요청에 실패했습니다. 잠시 후 다시 확인해 주세요.';
  if(cached&&cached.value.state!=='error')return {...cached.value,cached:true,stale:true,message:message+' 이전 결과를 표시합니다.'};
  const value={state:'error',keyword:query,message,attemptedAt:new Date(now).toISOString()};await cache.set(key,{at:now,value});return value;
 }
}
export async function checkBlogExposure(input,{offset=0,cache,diagnose,list,search,admit,now=Date.now()}={}){
 const blogId=naverBlogId(input);if(!Number.isInteger(offset)||offset<0||offset>99995||offset%5)throw Object.assign(new Error('확인할 글 범위가 올바르지 않습니다.'),{status:400});
 let admitted=false;const admission=async()=>{if(!admitted){await admit();admitted=true;}};
 const page=Math.floor(offset/30)+1,rssKey=list?`exposure-list:v2:${blogId.toLowerCase()}:${page}`:'exposure-rss:'+blogId.toLowerCase(),rss=await cache.get(rssKey);let data=rss?.value,rssStale=false,rssAt=rss?.at,rssError=null;
 if(!rss||now-rss.at>=600000){try{await admission();data=list?await list(blogId,{page}):await diagnose(blogId);await cache.set(rssKey,{at:now,value:data});rssAt=now;}catch(error){if(!data&&list){const previous=await cache.get('exposure-rss:'+blogId.toLowerCase());if(previous?.value?.posts?.length){data=previous.value;rssAt=previous.at;}}if(!data)throw error;rssStale=true;rssError=error.status===429?'호출 한도로 목록 갱신을 중지했습니다.':'네이버 공개 글 목록 연결 또는 응답 오류로 갱신하지 못했습니다.';}}
 const paged=Boolean(list&&data.source==='naver-public-post-list'),posts=(data.posts||[]).slice(0,paged?30:100),listOffset=data.listOffset||0,totalCount=data.totalCount??posts.length,selected=new Set(posts.slice(offset-listOffset,offset-listOffset+5));let calls=0;
 if(offset>=totalCount&&offset!==0)throw Object.assign(new Error('글 목록이 변경됐습니다. 처음부터 다시 확인해 주세요.'),{status:400});
 const rows=[],cachedPosts=cache.getMany?await cache.getMany(posts.map(keyFor)):null;
 for(const post of posts){
  const identity=postIdentity(post.link);let exposure={state:'unchecked',message:'아직 확인하지 않은 글입니다.'};
  if(!identity||!post.title?.trim()){rows.push({...post,exposure:{state:'invalid',message:'글 주소 또는 제목을 확인할 수 없습니다.'}});continue;}
  const key=keyFor(post),cached=cachedPosts?cachedPosts[rows.length]:await cache.get(key),fresh=cached&&now-cached.at<(cached.value.state==='error'?300000:86400000);
  if(cached)exposure={...cached.value,cached:true,stale:!fresh};
  if(selected.has(post)&&!fresh){
   try{await admission();const query=post.title.trim().slice(0,200);calls++;const results=await search(query);const found=results.items.findIndex(item=>postIdentity(item.link)===identity);
    exposure={state:found>=0?'found':'not_found',query,checkedAt:new Date(now).toISOString(),examined:results.items.length,position:found>=0?found+1:null,message:found>=0?'제목 검색 결과에서 글 주소를 확인했습니다.':'제목 검색 결과 상위 100개 내에서 글 주소를 찾지 못했습니다.'};
    await cache.set(key,{at:now,value:exposure});
   }catch(error){const message=error.status===429?'호출 한도로 새 확인을 중지했습니다.':error.status===503?'검색 API 연결 또는 서비스 상태를 확인해 주세요.':'검색 요청에 실패했습니다. 잠시 후 다시 확인해 주세요.';
    if(cached&&cached.value.state!=='error')exposure={...cached.value,cached:true,stale:true,message:message+' 이전 결과입니다.'};
    else{exposure={state:'error',message,attemptedAt:new Date(now).toISOString()};await cache.set(key,{at:now,value:exposure});}
   }
  }
  rows.push({...post,exposure});
 }
 return {blogId,blogUrl:data.blogUrl,title:data.title,posts:rows,offset,listOffset,totalCount,source:data.source||'naver-public-rss',previousOffset:offset>0?offset-5:null,nextOffset:offset+5<totalCount?offset+5:null,sampleCount:totalCount,availableCount:totalCount,checkedAt:new Date(now).toISOString(),searchAttempts:calls,rssFetchedAt:data.fetchedAt||(rssAt?new Date(rssAt).toISOString():null),rssStale,rssError,limit:5,notice:`${list?'네이버 공개 글 목록을 30개씩 불러옵니다.':'공개 RSS에 제공된 글만 불러옵니다.'} 검색 검사는 한 번에 5개 · 제목 검색 상위 100개 URL 대조 · 검색 순위·공식 색인 판정이 아닙니다. 글 목록 10분·글별 검색 결과 24시간 재사용.`};
}
