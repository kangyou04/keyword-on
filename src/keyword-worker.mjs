import {createPublicHandler} from './keyword-cloud-api.mjs';

// Only the platform-supplied CF address is forwarded to the shared limiter.
// Caller-supplied Vercel headers are discarded, never used as a fallback.
export function createWorker(options={}){
 return {async fetch(request,env){
  const url=new URL(request.url);
  if(!url.pathname.startsWith('/api/'))return env.ASSETS.fetch(request);
  const headers=Object.fromEntries(request.headers);
  headers.host=url.host;
  delete headers['x-vercel-forwarded-for'];
  headers['x-vercel-forwarded-for']=request.headers.get('cf-connecting-ip')||'';
  const req={url:url.pathname+url.search,method:request.method,headers,async *[Symbol.asyncIterator](){
   if(!request.body)return;
   const reader=request.body.getReader();
   try{while(true){const {value,done}=await reader.read();if(done)break;yield value;}}
   finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  }};
  let status=200,body='';const responseHeaders=new Headers();
  const res={writeHead(code,values){status=code;for(const [key,value]of Object.entries(values))responseHeaders.set(key,value);},appendHeader(key,value){responseHeaders.append(key,value);},end(value){body=value;}};
  await createPublicHandler({...options,env,platform:'cloudflare'})(req,res);
  return new Response(body,{status,headers:responseHeaders});
 }};
}
