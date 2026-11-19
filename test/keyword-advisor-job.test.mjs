import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';

test('cloud job skips source requests only for a complete latest snapshot',()=>{
 for(const [count,demoCount,shouldSkip,forceTopics] of [[640,440,true],[639,440,false],[640,439,false],[640,0,false],[640,440,false,true]]){
  const preload=`const period=new Date(Date.now()+9*3600000-86400000).toISOString().slice(0,10);
  globalThis.fetch=async(url,options)=>{
   if(String(url).endsWith('/api/advisor/data'))return {json:async()=>({period,coverage:{collected:32},rows:Array(${count}).fill({}),changeSource:'NAVER official rankChange',main:{period},demographics:{period,coverage:{collected:22},rows:Array(${demoCount}).fill({})}})};
   if(String(url).endsWith('/api/cron/advisor-status')){console.log('state:'+JSON.parse(options.body).state);return {ok:true};}
   throw Error('Unexpected network request');
  };`;
  const run=spawnSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(preload),resolve('scripts/collect-keyword-advisor.mjs')],{encoding:'utf8',env:{SystemRoot:process.env.SystemRoot,PATH:process.env.PATH,KEYWORD_CRON_TOKEN:'fixture',NAVER_BROWSER:'1',ADVISOR_FORCE_TOPICS:forceTopics?'1':'0'}});
  if(shouldSkip){assert.equal(run.status,0);assert.match(run.stdout,/state:skipped/);assert.doesNotMatch(run.stdout,/state:started/);}
  else {assert.notEqual(run.status,0);assert.match(run.stdout,/state:started/);assert.doesNotMatch(run.stdout,/state:skipped/);}
 }
});
