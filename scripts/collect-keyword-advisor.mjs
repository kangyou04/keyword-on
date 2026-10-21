import {openAdvisorCloudBrowser} from './keyword-advisor-cloud-browser.mjs';
import {collectAdvisorTopics,advisorPeriod} from '../src/keyword-advisor-cloud.mjs';
const origin='https://keyword-on-kangyou04.vercel.app';
try{
 const current=await(await fetch(origin+'/api/advisor/data',{signal:AbortSignal.timeout(15000)})).json();
 if(current.period>=advisorPeriod()&&current.coverage?.collected===32){console.log('All 32 topics already collected for the latest daily period.');process.exit(0);}
 const cookie=['NID_AUT','NID_SES'].map(name=>{const value=process.env[name];if(!value||/[;\r\n]/.test(value))throw Error('Naver cloud session is not configured.');return name+'='+value;}).join('; ');
 const token=process.env.KEYWORD_CRON_TOKEN;if(!token)throw Error('Cloud upload credential is not configured.');
 let snapshot;if(process.env.NAVER_BROWSER==='1'){const browser=await openAdvisorCloudBrowser();try{snapshot=await collectAdvisorTopics({cookie,fetchImpl:browser.fetchImpl,previousSnapshot:current});}finally{await browser.close();}}else snapshot=await collectAdvisorTopics({cookie,previousSnapshot:current});
 const response=await fetch(origin+'/api/cron/advisor',{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(snapshot),signal:AbortSignal.timeout(30000)});
 if(!response.ok)throw Error('Validated advisor snapshot could not be uploaded.');
 const receipt=await response.json();console.log(JSON.stringify({ok:receipt.ok,period:receipt.period,topics:receipt.topics,rows:receipt.rows,skipped:receipt.skipped||false}));
}catch(error){console.error(error.message);process.exitCode=1;}
