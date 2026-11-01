export const ENTER_URL='https://api-gw.entertain.naver.com/ranking/trend-keyword';
export async function getEnterTopics({fetchImpl=fetch}={}){
  const r=await fetchImpl(ENTER_URL,{redirect:'manual',signal:AbortSignal.timeout(8000)});
  if(!r.ok)throw Error('엔터 주제 응답 오류');
  const text=await r.text();if(Buffer.byteLength(text)>524288)throw Error('응답 크기 초과');
  const data=JSON.parse(text).result;
  if(!data?.status?.basisDate||!Array.isArray(data.keywords)||!data.keywords.length)throw Error('주제 형식 오류');
  const safe=(v)=>{try{const u=new URL(v);return u.protocol==='https:'&&/^(?:m\.search|search|n\.news|m\.entertain)\.naver\.com$/.test(u.hostname)?u.href:null;}catch{return null;}};
  return {basisDate:data.status.basisDate, fetchedAt:new Date().toISOString(),items:data.keywords.slice(0,20).map(v=>({keyword:String(v.keyword||'').slice(0,200),rank:Number(v.rank),isNew:v.isNew===true,searchUrl:safe(v.searchPcUrl||v.searchUrl),articleTitle:String(v.doc?.title||'').slice(0,500),articleUrl:safe(v.doc?.url)})).filter(v=>v.keyword&&v.searchUrl)};
}
export async function cachedEnterTopics(db,{provider=getEnterTopics,now=Date.now()}={}){
  const cached=await db.get('enter-topics');
  if(cached&&Math.floor(now/3600000)===Math.floor(cached.at/3600000))return {...cached.value,cached:true};
  const stale=()=>cached?{...cached.value,stale:true}:null;
  const lock=await db.lock();if(!lock){const old=stale();if(old)return old;throw Error('주제를 수집 중입니다.');}
  try{
    const fresh=await db.get('enter-topics');if(fresh&&Math.floor(now/3600000)===Math.floor(fresh.at/3600000))return {...fresh.value,cached:true};
    // Failed attempts also share a one-hour retry window.
    if(!await db.limit('enter-attempt:'+Math.floor(now/3600000),1,7200))throw Error('갱신 대기');
    if(!await db.reserve('entertain',1,[24,744],now))throw Error('주제 갱신 한도');
    const value=await provider();await db.set('enter-topics',{at:now,value},2592000);return value;
  }catch(e){const old=stale();if(old)return old;throw e;}finally{await db.unlock(lock);}
}
