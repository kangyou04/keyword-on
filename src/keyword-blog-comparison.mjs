import {createHash} from 'node:crypto';
import {fetchBlogScreen} from './keyword-screen-rank.mjs';
import {postIdentity} from './keyword-blog-exposure.mjs';

const error=(message,status=502)=>Object.assign(new Error(message),{status});
const digest=value=>createHash('sha256').update(value).digest('hex');
const entityMap={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:'\u00a0',ensp:'\u2002',emsp:'\u2003',thinsp:'\u2009',ndash:'–',mdash:'—',hellip:'…',middot:'·',lsquo:'‘',rsquo:'’',ldquo:'“',rdquo:'”'};
function decodeEntities(value){return value.replace(/&(?:#(x[\da-f]+|\d+)|([a-z][a-z\d]+));/gi,(original,num,name)=>{if(num){const value=Number.parseInt(num.replace(/^x/i,''),/^x/i.test(num)?16:10);return Number.isInteger(value)&&value>0&&value<=0x10ffff&&!(value>=0xd800&&value<=0xdfff)?String.fromCodePoint(value):'\ufffd';}return entityMap[name]??original;});}
const classAttribute=tag=>tag.match(/\sclass\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i)?.slice(1).find(Boolean)?.split(/\s+/)||[];
const idAttribute=tag=>tag.match(/\sid\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i)?.slice(1).find(Boolean)||'';
const voidElements=new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);

// Only a recognized public post body is counted; unsupported markup is unknown.
export function parsePostMetrics(html,keyword){
 if(typeof html!=='string'||html.length>2*1024*1024)throw error('본문 크기를 확인할 수 없습니다.');
 const body=html.replace(/<!--(?:[\s\S]*?)-->/g,'').replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'');
 const tokens=body.match(/<(?:[^>"']|"[^"]*"|'[^']*')*>|[^<]+|</g)||[];
 const preferred=tokens.some(token=>token[0]==='<'&&classAttribute(token).includes('se-main-container'));
 const stack=[];let capture=false,finished=false,text='',photos=0,depth=0,modern=false;
 for(const token of tokens){
  if(token[0]!=='<'||token==='<'){if(capture)text+=token;continue;}
  const closing=/^<\s*\//.test(token),tag=token.match(/^<\s*\/?\s*([\w:-]+)/)?.[1]?.toLowerCase();if(!tag)continue;
  if(!capture&&!finished&&!closing){const classes=classAttribute(token),id=idAttribute(token);if(preferred?classes.includes('se-main-container'):id==='viewTypeSelector'||classes.includes('post_ct')||id==='postViewArea'){capture=true;modern=preferred;depth=1;stack.push(tag);continue;}}
  if(!capture)continue;
  if(closing){const position=stack.lastIndexOf(tag);if(position>=0){stack.length=position;depth=stack.length;if(!depth){capture=false;finished=true;break;}}continue;}
  if(modern?classAttribute(token).includes('se-image-resource'):tag==='img')photos++;
  if(!voidElements.has(tag)&&! /\/\s*>$/.test(token)){stack.push(tag);depth=stack.length;}
 }
 if(!finished)throw error('공개 본문의 구조를 확인하지 못했습니다.');
 const plain=decodeEntities(text).replace(/\s|\u200b/g,''),query=keyword.replace(/\s|\u200b/g,'');
 if(!plain.length)throw error('본문 내용을 확인하지 못했습니다.');
 let keywordCount=0;for(let at=0;query&&(at=plain.indexOf(query,at))!==-1;at+=query.length)keywordCount++;
 return {characters:plain.length,photos,keywordCount};
}

export async function fetchPublicPost(identity,{fetchImpl=fetch}={}){
 if(!/^[a-z0-9_-]{1,50}\/\d{1,25}$/.test(identity||''))throw error('지원하지 않는 글 주소입니다.');
 const [id,number]=identity.split('/'),url=new URL('https://m.blog.naver.com/PostView.naver');url.searchParams.set('blogId',id);url.searchParams.set('logNo',number);
 let response;try{response=await fetchImpl(url,{redirect:'manual',signal:AbortSignal.timeout(8000),headers:{Accept:'text/html','Accept-Language':'ko-KR','User-Agent':'Mozilla/5.0 (compatible; KeywordOn/1.0; +https://keyword-on.vercel.app/)'}});}catch{throw error('본문 연결이 지연되거나 차단됐습니다.');}
 if(!response.ok||!response.body)throw error('공개 본문을 읽을 수 없습니다.');
 const chunks=[];let bytes=0;for await(const chunk of response.body){bytes+=chunk.byteLength;if(bytes>2*1024*1024)throw error('본문 크기 제한을 초과했습니다.');chunks.push(chunk);}
 return Buffer.concat(chunks).toString('utf8');
}

export async function compareTopPosts(keyword,{cache,admit,reserve,fetchScreen=fetchBlogScreen,fetchPost=fetchPublicPost,now=Date.now()}={}){
 const query=typeof keyword==='string'?keyword.trim().replace(/\s+/g,' '):'';
 if(!query||query.length>100||/[\u0000-\u001f\u007f]/.test(query))throw error('키워드를 1~100자로 입력해 주세요.',400);
 const key='blog-comparison:v2:'+digest(query),cached=await cache.get(key);
 if(cached&&now-cached.at<86400000&&!cached.partial)return {...cached.value,cached:true};
 if(cached&&now-cached.at<300000&&cached.partial)return {...cached.value,cached:true};
 try{
  await admit();await reserve();const screen=await fetchScreen(query);const posts=screen.slice(0,10);
  if(!posts.length)throw error('검색 결과가 없습니다.');
  const rows=new Array(posts.length);let budgetReached=false,next=0;
  async function worker(){while(next<posts.length){
   const index=next++,post=posts[index];
   const row={position:index+1,title:post.title,url:post.url,state:'unavailable',metrics:null};
   if(!post.identity){row.message='네이버 블로그 본문 주소를 확인할 수 없습니다.';rows[index]=row;continue;}
   try{if(budgetReached)throw error('화면 조회 한도에 도달했습니다.',429);await reserve();const html=await fetchPost(post.identity);row.metrics=parsePostMetrics(html,query);row.state='ok';}
   catch(err){if(err.status===429)budgetReached=true;row.message=err.status===429?'화면 조회 한도에 도달했습니다.':'공개 본문을 확인하지 못했습니다.';}
   rows[index]=row;
  }}
  await Promise.all(Array.from({length:Math.min(3,posts.length)},()=>worker()));
  const ok=rows.filter(row=>row.state==='ok');
  if(ok.length<rows.length&&cached?.value?.analyzed>ok.length)return {...cached.value,cached:true,stale:true,message:'새 본문 일부를 조회하지 못해 이전 결과를 표시합니다.'};
  const average=ok.length?Object.fromEntries(['characters','photos','keywordCount'].map(name=>[name,Math.round(ok.reduce((sum,row)=>sum+row.metrics[name],0)/ok.length*10)/10])):null;
  const value={keyword:query,rows,average,analyzed:ok.length,examined:rows.length,checkedAt:new Date(now).toISOString(),cached:false,stale:false,budgetReached,scope:'네이버 블로그 검색 PC 관련도순 첫 화면 상위 10개 · 로그인 없는 조회 · 환경과 시점에 따라 순서가 다를 수 있습니다.',method:'공개 본문 기준 · 글자 수는 공백 제외 UTF-16 단위 · 키워드 횟수는 공백을 제외한 정확한 문자열의 중복 없는 일치 · 평균은 읽기에 성공한 글만 포함합니다.'};
  await cache.set(key,{at:now,value,partial:ok.length<rows.length},172800);return value;
 }catch(err){if(cached)return {...cached.value,cached:true,stale:true,message:'새 조회에 실패하거나 제한되어 이전 결과를 표시합니다.'};throw err;}
}

export function compareMetrics(metrics,average){
 if(!metrics||!average)return null;
 return Object.fromEntries(['characters','photos','keywordCount'].map(name=>{
  const delta=Math.round((metrics[name]-average[name])*10)/10;
  return [name,{delta,percent:average[name]>0?Math.round(delta/average[name]*1000)/10:null}];
 }));
}

export async function compareBlogPosts(keyword,{postUrl,cache,admit,reserve,fetchPost=fetchPublicPost,now=Date.now(),...options}={}){
 let identity;
 if(postUrl!==undefined&&postUrl!==''){
  if(typeof postUrl!=='string'||postUrl.length>500||/[\u0000-\u001f\u007f]/.test(postUrl)||!(identity=postIdentity(postUrl.trim())))throw error('네이버 블로그 글 주소를 입력해 주세요. 블로그 홈 주소는 비교할 수 없습니다.',400);
 }
 let admitted=false;
 const admitOnce=async()=>{if(!admitted){await admit();admitted=true;}};
 const base=await compareTopPosts(keyword,{...options,cache,admit:admitOnce,reserve,fetchPost,now});
 if(!identity)return base;
 const url='https://blog.naver.com/'+identity;
 const same=base.rows.find(row=>postIdentity(row.url)===identity&&row.state==='ok');
 let target;
 if(same)target={url,state:'ok',metrics:same.metrics,checkedAt:base.checkedAt,cached:!!base.cached,stale:!!base.stale,fromTopResults:true};
 else{
  const key='blog-post-metrics:v1:'+digest(JSON.stringify([identity,base.keyword])),cached=await cache.get(key);
  if(cached&&now-cached.at<(cached.value.state==='ok'?86400000:300000))target={...cached.value,cached:true};
  else{
   try{
    await admitOnce();await reserve();
    const metrics=parsePostMetrics(await fetchPost(identity),base.keyword);
    target={url,state:'ok',metrics,checkedAt:new Date(now).toISOString(),cached:false,stale:false};
    await cache.set(key,{at:now,value:target},172800);
   }catch(err){
    const message=err.status===429?'조회 한도로 내 글을 새로 확인하지 못했습니다.':'내 글의 공개 본문을 확인하지 못했습니다.';
    if(cached?.value.state==='ok')target={...cached.value,cached:true,stale:true,message:message+' 이전 수치입니다.'};
    else{target={url,state:'unavailable',metrics:null,message,attemptedAt:new Date(now).toISOString()};await cache.set(key,{at:now,value:target},300);}
   }
  }
 }
 return {...base,target,difference:target.state==='ok'?compareMetrics(target.metrics,base.average):null};
}
