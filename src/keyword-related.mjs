import {createHash} from 'node:crypto';
const failure=(message,status=502)=>Object.assign(new Error(message),{status});
async function readBounded(url,max){
 let response;try{response=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(8000),headers:{'Accept-Language':'ko-KR','User-Agent':'Mozilla/5.0 (compatible; KeywordOn/1.0; +https://keyword-on.vercel.app/)'}});}catch{throw failure('네이버 연결이 지연되거나 차단됐습니다.');}
 if(!response.ok||!response.body)throw failure('네이버 응답을 확인할 수 없습니다.');
 const chunks=[];let bytes=0;for await(const chunk of response.body){bytes+=chunk.byteLength;if(bytes>max)throw failure('네이버 응답 크기 제한을 초과했습니다.');chunks.push(chunk);}return Buffer.concat(chunks).toString('utf8');
}
export async function fetchRelated(query,{reserve=async()=>{},read=readBounded}={}){
 await reserve();const url=new URL('https://search.naver.com/search.naver');url.searchParams.set('sm','tab_hty.top');url.searchParams.set('where','nexearch');url.searchParams.set('ssc','tab.nx.all');url.searchParams.set('query',query);
 const html=await read(url,3*1024*1024),marker=html.indexOf('"title":"함께 많이 찾는"');
 const related = new Set();
 for (const match of html.matchAll(/<a\b[^>]*\bhref\s*=\s*(["'])([^"']+)\1/gi)) {
   let link;
   try { link = new URL(match[2].replace(/&amp;|&#38;/gi, '&'), url); } catch { continue; }
   const term = link.searchParams.get('query')?.trim();
   if (link.origin === url.origin && link.pathname === url.pathname &&
       link.searchParams.get('sm') === 'tab_clk.ndT' && term &&
       term.length <= 100 && !/[\x00-\x1f\x7f]/.test(term)) related.add(term);
 }
 const relatedItems = [...related].map(keyword => ({keyword}));
 if(marker<0)return {items:[],available:false,relatedItems};
 const block=html.slice(Math.max(0,marker-12000),marker);const matches=[...block.matchAll(/"apiURL":"([^"\\]+)"/g)];if(!matches.length)throw failure('추천 응답 주소를 확인하지 못했습니다.');
 let endpoint;try{endpoint=new URL(matches.at(-1)[1]);}catch{throw failure('추천 응답 주소가 올바르지 않습니다.');}
 if(endpoint.origin!=='https://s.search.naver.com'||endpoint.pathname!=='/p/qra/1/search.naver'||endpoint.searchParams.get('api_type')!=='nd'||endpoint.searchParams.get('query')!==query)throw failure('추천 응답 주소를 확인하지 못했습니다.');
 await reserve();let parsed;try{parsed=JSON.parse(await read(endpoint,256*1024));}catch{throw failure('추천 응답을 해석하지 못했습니다.');}
 if(!Array.isArray(parsed?.result?.contents))throw failure('추천 응답 형식이 변경됐습니다.');
 const items=parsed.result.contents.slice(0,30).filter(x=>typeof x.query==='string'&&x.query.trim()&&x.query.length<=100&&!/[\u0000-\u001f\u007f]/.test(x.query)).map(x=>({keyword:x.query.trim(),popular:x.badge?.text==='요즘 인기'}));
 return {items,available:true,relatedItems};
}
export async function relatedKeywords(keyword,{cache,admit,reserve,fetcher=fetchRelated,now=Date.now()}={}){
 const query=typeof keyword==='string'?keyword.trim().replace(/\s+/g,' '):'';if(!query||query.length>100||/[\u0000-\u001f\u007f]/.test(query))throw failure('키워드를 1~100자로 입력해 주세요.',400);
 const key='related-search:v2:'+createHash('sha256').update(query).digest('hex'),cached=await cache.get(key);
 if(cached&&now-cached.at<86400000)return {...cached.value,cached:true};
 try{await admit();const data=await fetcher(query,{reserve});const value={keyword:query,...data,checkedAt:new Date(now).toISOString(),cached:false};await cache.set(key,{at:now,value},2592000);return value;}
 catch(err){if(cached)return {...cached.value,cached:true,stale:true};throw err;}
}
