import { readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { keywordFit, compareKeywordFit } from './keyword-web/content-fit.js';

export async function createRecommendations({ dataDir, providers, credentials, entries, candidates, canRun=()=>true, now=Date.now, intervalMs=3600000, dailyChecks=60, dailySeeds=4 }) {
  const path=join(dataDir,'recommendations.json');
  let state;
  try { state=JSON.parse(await readFile(path,'utf8')); } catch(error) { if(error.code!=='ENOENT')throw error; state={records:{}}; }
  let running=false;
  const day=()=>new Date(now()+9*3600000).toISOString().slice(0,10);
  const save=async()=>{await writeFile(path+'.tmp',JSON.stringify(state),{mode:0o600});await rename(path+'.tmp',path);};
  function pool(){const rows=new Map();for(const item of entries().sort((a,b)=>Date.parse(a.fetchedAt)-Date.parse(b.fetchedAt))){if(now()-Date.parse(item.fetchedAt)>7*86400000)continue;for(const row of item.result?.rows||[]){const previous=rows.get(row.keyword);if(!previous||typeof row.blogCount==='number'||typeof previous.blogCount!=='number')rows.set(row.keyword,{...row,checkedAt:item.fetchedAt,volumeAt:item.fetchedAt});}}for(const row of Object.values(state.records||{})){const previous=rows.get(row.keyword);if(!previous||typeof previous.blogCount!=='number'||Date.parse(row.checkedAt)>=Date.parse(previous.checkedAt))rows.set(row.keyword,row);}return [...rows.values()].filter(row=>now()-Date.parse(row.volumeAt||row.checkedAt)<=7*86400000);}
  function snapshot(){const rows=pool().filter(row=>keywordFit(row).label==='작성 검토 추천');rows.sort(compareKeywordFit);return {items:rows.slice(0,30).map(row=>({...row,fit:keywordFit(row),stale:now()-Date.parse(row.checkedAt)>=86400000})),lastAttemptAt:state.lastAttemptAt||null,lastSuccessAt:state.lastSuccessAt||null,message:state.message||'',running,limits:{perRun:5,dailyChecks,dailySeeds,intervalMs},checkedToday:state.day===day()?state.checks||0:0};}
  async function tick(){
    if(running||!canRun()||(state.lastAttemptAt&&now()-Date.parse(state.lastAttemptAt)<intervalMs))return snapshot();
    const config=credentials();if(!config.searchad||!config.naver)return snapshot();
    running=true;
    try{
      if(state.day!==day())Object.assign(state,{day:day(),checks:0,seeds:0});
      state.lastAttemptAt=new Date(now()).toISOString();state.message='';await save();
      let rows=pool();
      if(!rows.some(row=>typeof row.totalSearch==='number'&&row.totalSearch>=1000&&(typeof row.blogCount!=='number'||now()-Date.parse(row.checkedAt)>=86400000))&&state.seeds<dailySeeds){
        const seeds=await candidates();
        const seed=seeds.find(row=>row.keyword&&!rows.some(known=>known.keyword===row.keyword));
        if(seed){state.seeds++;await save();const found=await providers.keywords(config.searchad,seed.keyword);for(const row of found)state.records[row.keyword]={...row,checkedAt:new Date(now()).toISOString(),volumeAt:new Date(now()).toISOString()};await save();rows=pool();}
      }
      const pending=rows.filter(row=>typeof row.totalSearch==='number'&&Number.isFinite(row.totalSearch)&&row.totalSearch>=1000&&(typeof row.blogCount!=='number'||now()-Date.parse(row.checkedAt)>=86400000)).sort((a,b)=>b.totalSearch-a.totalSearch).slice(0,Math.min(5,Math.max(0,dailyChecks-state.checks)));
      for(const row of pending){
        state.checks++;await save();
        const count=await providers.blog(config.naver,row.keyword);
        state.records[row.keyword]={...row,blogCount:count,demandRatio:typeof count==='number'&&count>0?row.totalSearch/count:null,checkedAt:new Date(now()).toISOString()};
        state.lastSuccessAt=new Date(now()).toISOString();await save();
      }
      if(state.checks>=dailyChecks)state.message='오늘 자동 점검을 마쳤습니다. 저장된 추천을 표시합니다.';
      const ordered=Object.entries(state.records).sort((a,b)=>Date.parse(b[1].checkedAt)-Date.parse(a[1].checkedAt));state.records=Object.fromEntries(ordered.slice(0,3000));await save();
    }catch(error){state.message=error.protection||error.status===429?'호출 한도로 자동 점검을 쉬고 있습니다. 저장된 추천을 표시합니다.':'갱신을 마치지 못해 저장된 추천을 표시합니다.';await save();}
    finally{running=false;}
    return snapshot();
  }
  return {snapshot,tick};
}
