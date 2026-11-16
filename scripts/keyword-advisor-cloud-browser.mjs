import {validateMainInflow} from '../src/keyword-advisor-main.mjs';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export async function openAdvisorCloudBrowser({cdpEndpoint, searchOnly=false}={}){
 if(cdpEndpoint&&(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(cdpEndpoint)))throw Error("Loopback browser required.");
 const profile=cdpEndpoint?null:await mkdtemp(join(tmpdir(),'keyword-advisor-'));
 const child=cdpEndpoint?null:spawn('/usr/bin/google-chrome',['--headless=new','--no-first-run','--no-default-browser-check','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});let launchError=false;child?.on('error',()=>{launchError=true;});
 let socket;const mainRequests=new Map(),mainBodies=new Map();const pending=new Map();let sequence=0;
 const close=async()=>{socket?.close();if(!child)return;child.kill('SIGTERM');await pause(300);if(child.exitCode===null)child.kill('SIGKILL');await rm(profile,{recursive:true,force:true}).catch(()=>{});};
 try{
  let port=cdpEndpoint?Number(new URL(cdpEndpoint).port):null;for(let i=0;!port&&i<100;i++){if(launchError||child.exitCode!==null)throw Error('Cloud Chrome could not start.');try{port=Number((await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]);if(port)break;}catch{}await pause(100);}
  if(!Number.isInteger(port))throw Error('Cloud Chrome did not become ready.');
  const list=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();const target=list.find(row=>row.type==='page');if(!target)throw Error('Cloud Chrome page unavailable.');
  const ws=new URL(target.webSocketDebuggerUrl);if(ws.hostname!=='127.0.0.1'||Number(ws.port)!==port)throw Error('Unexpected Chrome endpoint.');
  socket=new WebSocket(ws);socket.addEventListener('message',event=>{const data=JSON.parse(event.data);if(data.method==='Network.responseReceived'&&/\/trend\/main-inflow-(content-ranks|referrer-domain)\?/.test(data.params.response.url)&&data.params.response.status===200)mainRequests.set(data.params.requestId,data.params.response.url);if(data.method==='Network.loadingFinished'&&mainRequests.has(data.params.requestId)){const url=mainRequests.get(data.params.requestId);send('Network.getResponseBody',{requestId:data.params.requestId}).then(value=>{try{const text=value.base64Encoded?Buffer.from(value.body,'base64').toString():value.body;if(Buffer.byteLength(text)<=262144)mainBodies.set(new URL(url).pathname,JSON.parse(text));}catch{}}).catch(()=>{});}const item=pending.get(data.id);if(item){pending.delete(data.id);clearTimeout(item.timer);data.error?item.reject(Error('Cloud browser command failed.')):item.resolve(data.result);}});
  await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',()=>reject(Error('Cloud Chrome connection failed.')),{once:true});});
  const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++sequence;const timer=setTimeout(()=>{pending.delete(id);reject(Error('Cloud browser command timed out.'));},25000);pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}));});
  await send('Network.enable');
  await send('Emulation.setTimezoneOverride',{timezoneId:'Asia/Seoul'});
  if(!cdpEndpoint&&!searchOnly)await send('Network.setCookies',{cookies:['NID_AUT','NID_SES'].map(name=>{const value=process.env[name];if(!value||/[;\r\n]/.test(value))throw Error('Naver session is not configured.');return {name,value,domain:'.naver.com',path:'/',secure:true,httpOnly:true};})});
  if(searchOnly){
   return {close,collectSearch:async query=>{
    const url=new URL('https://search.naver.com/search.naver');
    url.search=new URLSearchParams({sm:'tab_hty.top',where:'nexearch',ssc:'tab.nx.all',query});
    await send('Page.navigate',{url:String(url)});
    const evaluate=async expression=>{
     const reply=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
     if(reply.exceptionDetails)throw Error(reply.exceptionDetails.exception?.description?.split('\n')[0]||'Naver search page could not be read.');
     return reply.result?.value;
    };
    for(let i=0;i<16;i++){
     const loaded=await evaluate("location.origin==='https://search.naver.com'&&document.readyState==='complete'");
     if(loaded)break;
     await pause(250);
    }
    return evaluate('('+readSearchSections.toString()+')()');
   }};
  }
  await send('Page.navigate',{url:'https://creator-advisor.naver.com/'});
  for(let i=0;i<50;i++){await pause(200);const state=await send('Runtime.evaluate',{expression:'({host:location.hostname,ready:document.readyState})',returnByValue:true});const value=state.result?.value;if(value?.host==='nid.naver.com')throw Error('Cloud Naver browser requires interactive login or verification. Collection stopped.');if(value?.host==='creator-advisor.naver.com'&&value.ready==='complete')break;}
  const page=await send('Runtime.evaluate',{expression:'({host:location.hostname,login:location.pathname.startsWith("/introduction")})',returnByValue:true});
  if(page.result?.value?.host!=='creator-advisor.naver.com'||page.result.value.login)throw Error('Naver browser requires interactive login.');
  return {close,collectMain:async()=>{
   mainBodies.clear();
   let target;for(let i=0;i<50;i++){const result=await send('Runtime.evaluate',{expression:'document.querySelector(\'a[href$="/trends"]\')?.href',returnByValue:true});target=result.result?.value;if(target)break;await pause(200);}
   if(!target||new URL(target).origin!=='https://creator-advisor.naver.com')throw Error('Main trend navigation unavailable.');
   await send('Page.navigate',{url:target+'?collection=main#main-inflow-trend'});
   for(let i=0;i<100;i++){if(mainBodies.size===2)break;await pause(200);}
   const contents=mainBodies.get('/api/v6/trend/main-inflow-content-ranks'),referrers=mainBodies.get('/api/v6/trend/main-inflow-referrer-domain');
   if(!contents||!referrers||contents.parameters?.date!==referrers.parameters?.date||contents.parameters?.service!=='naver_blog'||referrers.parameters?.service!=='naver_blog'||contents.parameters?.interval!=='day')throw Error('Main trend response unavailable.');
   return validateMainInflow({period:contents.parameters.date,capturedAt:new Date().toISOString(),contents:contents.data,referrers:referrers.data});
  },fetchImpl:async url=>{
   if(new URL(url).origin!=='https://creator-advisor.naver.com')throw Error('Unexpected collection origin.');
   const expression='(async()=>{const r=await fetch('+JSON.stringify(String(url))+',{credentials:"include",redirect:"error",signal:AbortSignal.timeout(15000)});return {status:r.status,text:await r.text()};})()';
   const result=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails||!result.result?.value)throw Error('Cloud browser request failed.');const value=result.result.value;return {status:value.status,ok:value.status>=200&&value.status<300,text:async()=>value.text};
  }};
 }catch(error){await close();throw error;}
}


async function readSearchSections(){
 const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const visible=element=>element.checkVisibility()&&element.getAttribute('aria-hidden')!=='true';
 const labels=['함께 많이 찾는','관련 검색어'];
 const find=label=>Array.from(document.querySelectorAll('h2,h3,strong,span,div')).find(
  element=>element.childElementCount===0&&element.textContent.trim()===label&&visible(element));
 const searchTerm=anchor=>{
  const url=new URL(anchor.href);
  if(url.origin!==location.origin||url.pathname!=='/search.naver')return null;
  return url.searchParams.get('query');
 };
 if(location.origin!=='https://search.naver.com')throw Error('Naver search did not open.');
 const result={};
 for(let i=0;i<12;i++){
  window.scrollBy(0,Math.max(500,innerHeight-100));
  await wait(250);
  if(labels.every(find)||scrollY+innerHeight>=document.documentElement.scrollHeight-10)break;
 }
 for(const label of labels){
  let section=find(label);
  while(section&&!Array.from(section.querySelectorAll('a[href]')).some(searchTerm))section=section.parentElement;
  if(!section||section===document.body||section===document.documentElement)continue;
  const next=()=>section.querySelector('button[aria-label="다음 페이지로 가기"],button[aria-label="다음 페이지"]');
  const all=new Set();
  const pageNumbers=new Set();
  for(let page=1;page<=20;page++){
   const anchors=Array.from(section.querySelectorAll('a[href]'));
   const terms=anchors.filter(visible).map(searchTerm).filter(Boolean);
   const pageKey=section.querySelector('nav')?.innerText;
   if(!terms.length||pageKey&&pageNumbers.has(pageKey))throw Error('Naver related search page did not advance.');
   if(pageKey)pageNumbers.add(pageKey);
   for(const term of terms)all.add(term);
   const button=next();
   if(!button||button.disabled||button.getAttribute('aria-disabled')==='true'){
    result[label]=[...all];
    break;
   }
   button.click();
   await wait(350);
  }
 }
 return result;
}
