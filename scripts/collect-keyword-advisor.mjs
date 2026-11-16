import {launchAdvisorBrowser} from '../src/keyword-advisor-browser.mjs';
import {join} from 'node:path';
import {classifyAdvisorFailure} from '../src/keyword-advisor-status.mjs';
import {openAdvisorCloudBrowser} from './keyword-advisor-cloud-browser.mjs';
import {collectAdvisorTopics,advisorPeriod} from '../src/keyword-advisor-cloud.mjs';
import {collectAdvisorDemographics,demoIsCurrent} from '../src/keyword-advisor-demo.mjs';
const local=process.argv.includes('--local');
const profile=local&&join(process.env.LOCALAPPDATA,'KeywordOn','NaverProfile');
const origin=new URL(process.env.KEYWORD_PUBLIC_ORIGIN||'https://keyword-on.vercel.app').origin;
if(!origin.startsWith('https://'))throw Error('Public collector origin must use HTTPS.');
const token=process.env.KEYWORD_CRON_TOKEN,runId=process.env.GITHUB_RUN_ID;let stage='collect';
async function report(state,code){if(!token)throw Error('Cloud upload credential is not configured.');const response=await fetch(origin+'/api/cron/advisor-status',{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({state,...(code?{code}:{}),...(runId?{runId}:{})}),signal:AbortSignal.timeout(10000)});if(!response.ok)throw Error('Collection status could not be saved.');}
try{
 if(local&&process.argv.includes('--login')){await launchAdvisorBrowser(profile);console.log('전용 Chrome에서 네이버 로그인을 완료하세요.');process.exit(0);}
 if(local&&!token)throw Error('Cloud upload credential is not configured.');
 const related=process.argv.indexOf('--related');
 if(related>=0){
   const keyword=process.argv[related+1]?.trim().replace(/\\s+/g,' ');
   if(!keyword||keyword.length>100)throw Error('Search keyword required.');
   const browser=await openAdvisorCloudBrowser({cdpEndpoint:local?await launchAdvisorBrowser(profile):undefined,searchOnly:true});
   try{
     const sections=await browser.collectSearch(keyword);
     if(process.argv.includes('--check-only')){
       const count=Object.values(sections).reduce((sum,terms)=>sum+terms.length,0);
       console.log(JSON.stringify(sections));
       if(!count)throw Error('No related search sections were observed.');
       await browser.close();
       process.exit(0);
     }
     const response=await fetch(origin+'/api/cron/related-search',{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({keyword,items:sections['함께 많이 찾는']||[],relatedItems:sections['관련 검색어']||[]}),signal:AbortSignal.timeout(15000)});
     if(!response.ok)throw Error('Related search upload HTTP '+response.status);
     console.log(await response.text());
   }finally{await browser.close();}
   process.exit(0);
 }
 const current=await(await fetch(origin+'/api/advisor/data',{signal:AbortSignal.timeout(15000)})).json();
 if(process.env.ADVISOR_VERIFY_MAIN!=='1'&&current.period>=advisorPeriod()&&current.coverage?.collected===32&&current.rows?.length===640&&current.changeSource==='NAVER official rankChange'&&current.main?.period>=advisorPeriod()&&!current.mainError&&demoIsCurrent(current.demographics,advisorPeriod())&&!current.demographicsError){await report('skipped');console.log('All 32 topics and 22 demographic groups already collected for the latest daily period.');process.exit(0);}
 await report('started');
 const cookie=local?'':['NID_AUT','NID_SES'].map(name=>{const value=process.env[name];if(!value||/[;\r\n]/.test(value))throw Error('Naver cloud session is not configured.');return name+'='+value;}).join('; ');

 let snapshot;if(local||process.env.NAVER_BROWSER==='1'){const browser=await openAdvisorCloudBrowser(local?{cdpEndpoint:await launchAdvisorBrowser(profile)}:{});try{snapshot=current.period>=advisorPeriod()&&current.coverage?.collected===32&&current.rows?.length===640&&current.changeSource==='NAVER official rankChange'?{...current,capturedAt:new Date().toISOString()}:await collectAdvisorTopics({cookie,fetchImpl:browser.fetchImpl,previousSnapshot:current});if(!demoIsCurrent(current.demographics,advisorPeriod())||current.demographicsError){try{snapshot.demographics=await collectAdvisorDemographics({fetchImpl:browser.fetchImpl,period:advisorPeriod()});delete snapshot.demographicsError;}catch{delete snapshot.demographics;snapshot.demographicsError='COLLECTION_FAILED';}}try{snapshot.main=await browser.collectMain();delete snapshot.mainError;}catch{delete snapshot.main;snapshot.mainError='COLLECTION_FAILED';}}finally{await browser.close();}}else snapshot=await collectAdvisorTopics({cookie,previousSnapshot:current});
 stage='upload';
 const response=await fetch(origin+'/api/cron/advisor',{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(snapshot),signal:AbortSignal.timeout(30000)});
 if(!response.ok){console.error('Advisor upload HTTP '+response.status);throw Error('Validated advisor snapshot could not be uploaded.');}
 const receipt=await response.json();console.log(JSON.stringify({ok:receipt.ok,period:receipt.period,topics:receipt.topics,rows:receipt.rows,skipped:receipt.skipped||false}));
}catch(error){const code=classifyAdvisorFailure(error,stage);try{if(!process.argv.includes('--related'))await report('failed',code);}catch{console.error('Collection status could not be reported.');}console.error('Naver collection failed ('+code+'). See administrator collection status.');process.exitCode=1;}
