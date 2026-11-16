import {cachedEnterTopics} from './keyword-entertain.mjs';
import {relatedKeywords} from './keyword-related.mjs';
import {recordAdvisorEvent,advisorMonitorView} from './keyword-advisor-status.mjs';
import {validateAdvisorSnapshot,advisorPeriod} from './keyword-advisor-cloud.mjs';
import {freshRecommendations,refreshDailyRecommendations} from './keyword-daily-recommendations.mjs';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { createProviders, normalizeRow } from './keyword-providers.mjs';
import { diagnoseBlog } from './keyword-blog.mjs';
import {listBlogPosts} from './keyword-blog-list.mjs';
import {checkBlogExposure,checkPostRank} from './keyword-blog-exposure.mjs';
import {checkScreenRank} from './keyword-screen-rank.mjs';
import {compareBlogPosts} from './keyword-blog-comparison.mjs';
import { getRisingKeywords } from './keyword-trends.mjs';
import { keywordFit, compareKeywordFit } from './keyword-web/content-fit.js';
import { createCloudStore, fingerprint } from './keyword-cloud-store.mjs';

const budgets = { searchad:[200,4000], blog:[2000,40000], trend:[200,4000], screen:[100,2000] };
const fail = (message,status=400) => Object.assign(new Error(message),{status});
export function cloudOptions(body) {
  const incoming=body.trendOptions, trendOptions={};
  if(incoming!==undefined){
    if(!incoming||typeof incoming!=='object'||Array.isArray(incoming))throw fail('추이 조건을 확인해 주세요.');
    for(const name of ['startDate','endDate'])if(incoming[name]){const value=incoming[name];if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value||value<'2016-01-01'||value>new Date().toISOString().slice(0,10))throw fail('추이 날짜를 확인해 주세요.');trendOptions[name]=value;}
    if(trendOptions.startDate&&trendOptions.endDate&&trendOptions.startDate>trendOptions.endDate)throw fail('시작일과 종료일을 확인해 주세요.');
    if(incoming.timeUnit&&!['month','week','date'].includes(incoming.timeUnit)||incoming.device&&!['pc','mo'].includes(incoming.device))throw fail('추이 단위와 기기를 확인해 주세요.');
    trendOptions.timeUnit=incoming.timeUnit||'month';trendOptions.device=incoming.device||'';
    if(incoming.compareKeyword){if(typeof incoming.compareKeyword!=='string'||incoming.compareKeyword.length>100||/[\u0000-\u001f]/.test(incoming.compareKeyword))throw fail('비교 키워드를 확인해 주세요.');trendOptions.compareKeyword=incoming.compareKeyword.trim();}
  }
  return {trendOptions,includeBlog:body.includeBlog!==false,includeTrend:body.includeTrend!==false,includeBids:body.includeBids===true};
}
export function createPublicHandler({ env=process.env, platform='vercel', store, providers=createProviders(), blogDiagnoser=diagnoseBlog, blogLister=blogDiagnoser===diagnoseBlog?listBlogPosts:undefined, blogComparison=compareBlogPosts, risingProvider=getRisingKeywords, seed={}, dailyProviders=createProviders({timeoutMs:6000}) }={}) {
  const publicOrigin=env.KEYWORD_PUBLIC_ORIGIN||env.PUBLIC_ORIGIN;
  const passwordVersion=fingerprint('admin-session:'+String(env.KEYWORD_ADMIN_PASSWORD||''));
  const getStore=()=>store??=createCloudStore({url:env.UPSTASH_REDIS_REST_URL,token:env.UPSTASH_REDIS_REST_TOKEN});
  const config={searchad:{apiKey:env.SEARCHAD_API_KEY,secretKey:env.SEARCHAD_SECRET_KEY,customerId:env.SEARCHAD_CUSTOMER_ID},naver:{clientId:env.NAVER_CLIENT_ID,clientSecret:env.NAVER_CLIENT_SECRET,mode:env.NAVER_API_MODE||'HUB'}};
  const configured=kind=>Object.values(config[kind]).every(Boolean);
  return async(req,res)=>{
    const json=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});res.end(JSON.stringify(value));};
    let db;
    try{
      if(!(platform==='cloudflare'||platform==='vercel'&&env.VERCEL==='1')||!publicOrigin||new URL(publicOrigin).protocol!=='https:')throw fail('공개 서버 설정이 완료되지 않았습니다.',503);
      const origin=new URL(publicOrigin).origin;
      if(req.headers.host!==new URL(origin).host||req.headers.origin&&req.headers.origin!==origin||req.headers['sec-fetch-site']==='cross-site')throw fail('허용되지 않는 사이트 요청입니다.',403);
      const requestPath=new URL(req.url,origin).pathname;
      if(['/api/cron/recommendations','/api/cron/advisor','/api/cron/advisor-status','/api/cron/related-search'].includes(requestPath)){
        const credential=req.headers.authorization?.replace(/^Bearer /,'');
        if(req.method!==(requestPath==='/api/cron/recommendations'?'GET':'POST')||!credential||! /^[A-Za-z0-9_-]{43}$/.test(credential))throw fail('인증이 필요합니다.',401);
        db=getStore();if(!await db.limit('cron-auth:'+fingerprint(String(req.headers['x-vercel-forwarded-for']||'unknown'))+':'+Math.floor(Date.now()/60000),10,120))throw fail('요청이 많습니다.',429);const expected=await db.get('daily-cron-auth');
        const dedicated=env.KEYWORD_BROWSER_UPLOAD_TOKEN;
        const browserUpload=requestPath!=='/api/cron/recommendations'&&dedicated?.length===43&&timingSafeEqual(Buffer.from(fingerprint(credential)),Buffer.from(fingerprint(dedicated)));
        if(!browserUpload&&(!expected||!timingSafeEqual(Buffer.from(fingerprint(credential)),Buffer.from(expected))))throw fail('인증이 필요합니다.',401);
        if(['/api/cron/advisor','/api/cron/advisor-status','/api/cron/related-search'].includes(requestPath)){
          if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))throw fail('JSON 형식이 필요합니다.',415);
          let raw;if(req.body!==undefined)raw=typeof req.body==='string'||Buffer.isBuffer(req.body)?String(req.body):JSON.stringify(req.body);else{const chunks=[];let bytes=0;for await(const chunk of req){bytes+=Buffer.byteLength(chunk);if(bytes>524288)throw fail('자료가 너무 큽니다.',413);chunks.push(Buffer.from(chunk));}raw=Buffer.concat(chunks).toString('utf8');}
          if(Buffer.byteLength(raw)>524288)throw fail('자료가 너무 큽니다.',413);
          if(requestPath==='/api/cron/advisor-status'){let event;try{if(Buffer.byteLength(raw)>2048)throw Error('상태 요청이 너무 큽니다.');event=JSON.parse(raw);if(event.state==='succeeded')throw Error('성공 상태는 자료 저장 시 기록합니다.');await recordAdvisorEvent(db,event);}catch(error){throw fail(error.message,400);}return json(200,{ok:true});}
          if(requestPath==='/api/cron/related-search'){
            if(!browserUpload)throw fail('수집기 인증이 필요합니다.',401);
            let value;try{value=JSON.parse(raw);}catch{throw fail('JSON 형식을 확인해 주세요.',400);}
            const validTerm=term=>typeof term==='string'&&term===term.trim()&&term.length>0&&term.length<=100&&!/[\\x00-\\x1f\\x7f]/.test(term);
            if(!validTerm(value?.keyword)||![value.items,value.relatedItems].every(list=>Array.isArray(list)&&list.length<=120&&list.every(validTerm))||!value.items.length&&!value.relatedItems.length)throw fail('검색어 수집 결과를 확인해 주세요.',400);
            const checkedAt=new Date().toISOString();
            const toItems=list=>[...new Set(list)].map(keyword=>({keyword}));
            await db.set('browser-related:'+fingerprint(value.keyword),{keyword:value.keyword,items:toItems(value.items),relatedItems:toItems(value.relatedItems),checkedAt,source:'browser'},86400);
            return json(200,{ok:true,count:value.relatedItems.length});
          }
          let value;try{value=validateAdvisorSnapshot(JSON.parse(raw));}catch(error){throw fail(error.message,400);}
          const lock=await db.lock();if(!lock)throw fail('다른 수집이 진행 중입니다.',429);
          let result;try{const current=await db.get('advisor');if(current&&(current.period>value.period||current.period===value.period&&Date.parse(current.capturedAt)>=Date.parse(value.capturedAt)))result={ok:true,skipped:true,period:current.period};else{if(!value.main&&current?.main)value.main=current.main;if(!value.demographics&&current?.demographics)value.demographics=current.demographics;await db.set('advisor',value,7776000);await recordAdvisorEvent(db,{state:'succeeded'});result={ok:true,period:value.period,rows:value.rows.length,topics:value.coverage.collected};}}finally{await db.unlock(lock);}return json(200,result);
        }
        if(!configured('searchad')||!configured('naver'))throw fail('자동 추천 API 설정이 필요합니다.',503);
        const state=await refreshDailyRecommendations({db,providers:dailyProviders,config,budgets,risingProvider,seed});
        return json(200,{ok:true,skipped:!!state.skipped,count:state.items?.length||0,lastSuccessAt:state.lastSuccessAt||null,calls:state.calls||{}});
      }
      const address=req.headers['x-vercel-forwarded-for'];
      if(typeof address!=='string'||!isIP(address))throw fail('클라이언트 주소를 확인할 수 없습니다.',403);
      const path=new URL(req.url,origin).pathname;
      // No process execution, browser control, secret management or CSV imports on the public server.
      if(path==='/api/settings'||path.startsWith('/api/connections/')||path.startsWith('/api/import')||path.startsWith('/api/advisor/')&&req.method!=='GET')throw fail('이 관리 기능은 로컬에서만 사용할 수 있습니다.',403);
      db=getStore();
      const ip=fingerprint(address),minute=Math.floor(Date.now()/60000),day=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
      if(!await db.limit(`request:${ip}:${minute}`,90,120))throw fail('요청이 많습니다. 잠시 후 다시 이용해 주세요.',429);
      let visitor=/(?:^|;\s*)keyword_visitor=([A-Za-z0-9_-]{43})(?:;|$)/.exec(req.headers.cookie||'')?.[1];
      if(!visitor){visitor=randomBytes(32).toString('base64url');res.appendHeader('Set-Cookie',`keyword_visitor=${visitor}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=2592000`);}
      const owner=fingerprint(visitor);
      let body={};
      if(['POST','PUT','DELETE'].includes(req.method)){
        if(req.method!=='DELETE'&&!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))throw fail('JSON 형식으로 요청해 주세요.',415);
        if(req.body!==undefined){
          const raw=typeof req.body==='string'||Buffer.isBuffer(req.body)?String(req.body):JSON.stringify(req.body);
          if(Buffer.byteLength(raw)>16384)throw fail('요청이 너무 큽니다.',413);
          try{body=JSON.parse(raw);}catch{throw fail('JSON 형식을 확인해 주세요.');}
        }else{
          const chunks=[];let bytes=0;for await(const chunk of req){bytes+=Buffer.byteLength(chunk);if(bytes>16384)throw fail('요청이 너무 큽니다.',413);chunks.push(Buffer.from(chunk));}
          try{body=chunks.length?JSON.parse(Buffer.concat(chunks).toString('utf8')):{};}catch{throw fail('JSON 형식을 확인해 주세요.');}
        }
        if(!body||typeof body!=='object'||Array.isArray(body))throw fail('JSON 객체로 요청해 주세요.');
      }
      const token=/(?:^|;\s*)keyword_admin=([A-Za-z0-9_-]{43})(?:;|$)/.exec(req.headers.cookie||'')?.[1];
      const admin=async()=>Boolean(env.KEYWORD_ADMIN_PASSWORD?.length>=24&&token&&await db.get('session:'+fingerprint(token))===passwordVersion);
      if(path==='/api/admin/login'&&req.method==='POST'){
        if(!env.KEYWORD_ADMIN_PASSWORD||env.KEYWORD_ADMIN_PASSWORD.length<24)throw fail('운영자가 서버의 KEYWORD_ADMIN_PASSWORD를 24자 이상으로 설정해야 합니다.',503);
        if(!await db.limit(`login:${ip}:${Math.floor(Date.now()/600000)}`,5,660))throw fail('로그인 시도가 많습니다.',429);
        if(typeof body.password!=='string'||!timingSafeEqual(Buffer.from(fingerprint(body.password)),Buffer.from(fingerprint(env.KEYWORD_ADMIN_PASSWORD))))throw fail('관리자 인증에 실패했습니다.',401);
        const value=randomBytes(32).toString('base64url');await db.set('session:'+fingerprint(value),passwordVersion,3600);res.appendHeader('Set-Cookie',`keyword_admin=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=3600`);return json(200,{authenticated:true});
      }
      if(path==='/api/admin/session'&&req.method==='GET')return json(200,{authenticated:await admin(),publicDeployment:true});
      if(path==='/api/admin/logout'&&req.method==='POST'){if(token)await db.delete('session:'+fingerprint(token));res.appendHeader('Set-Cookie','keyword_admin=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0');return json(200,{ok:true});}
      const track=async(kind,value='')=>{try{if(!await admin())await db.analytics(owner,kind,value);}catch{/* Statistics must not break search or diagnosis. */}};
      if(path==='/api/visit'&&req.method==='POST'){if(!await admin()&&await db.limit('analytics-visit:'+owner+':'+Math.floor(Date.now()/1800000),1,3600))await track('visit');return json(200,{ok:true});}
      if(path==='/api/admin/analytics'&&req.method==='GET'){if(!await admin())throw fail('관리자 로그인이 필요합니다.',401);const days=Number(new URL(req.url,origin).searchParams.get('days')||7);if(![7,30].includes(days))throw fail('통계 기간을 확인하세요.');const key='analytics-summary:'+days,cached=await db.get(key);if(cached&&Date.now()-Date.parse(cached.updatedAt)<60000)return json(200,cached);const value=await db.analyticsSummary(days);await db.set(key,value,60);return json(200,value);}
      if(path==='/api/admin/advisor-status'&&req.method==='GET'){if(!await admin())throw fail('관리자 로그인이 필요합니다.',401);return json(200,advisorMonitorView(await db.get('advisor-monitor')||{},await db.get('advisor')||seed.advisor||{}));}
      if(path==='/api/admin/usage'&&req.method==='GET'){if(!await admin())throw fail('관리자 로그인이 필요합니다.',401);return json(200,{budgets,...await db.usage(Object.keys(budgets)),publicDeployment:true});}
      if(path==='/api/feedback'&&req.method==='GET'){if(!await admin())throw fail('관리자만 확인할 수 있습니다.',401);return json(200,{items:await db.feedbackList()});}
      if(path==='/api/feedback'&&req.method==='POST'){
        if(!['개선 제안','오류 신고','기타 문의'].includes(body.category)||typeof body.title!=='string'||!body.title.trim()||body.title.length>100||typeof body.message!=='string'||body.message.trim().length<5||body.message.length>3000)throw fail('제목과 내용, 문의 유형을 확인해 주세요.');
        if(!await db.limit(`feedback:${ip}:${minute}`,1,120)||!await db.limit(`feedback:${ip}:${day}`,10,172800))throw fail('접수는 1분에 1건, 하루 10건까지 가능합니다.',429);
        const item={id:randomBytes(12).toString('hex'),category:body.category,title:body.title.trim(),message:body.message.trim(),createdAt:new Date().toISOString()};
        if(!await db.feedback(item))throw fail('접수함이 가득 찼습니다. 이메일로 문의해 주세요.',503);return json(201,{id:item.id,message:'비공개로 접수했습니다. 관리자만 확인할 수 있습니다.'});
      }
      if(path==='/api/status'&&req.method==='GET')return json(200,{publicDeployment:true,credentials:{searchad:{configured:configured('searchad'),verified:false},naver:{configured:configured('naver'),verified:false,mode:config.naver.mode,capabilities:{blog:configured('naver'),trend:configured('naver')}}}});
      if(path==='/api/history'&&req.method==='GET')return json(200,{items:await db.history(owner)});
      if(path.startsWith('/api/history/')&&req.method==='DELETE'){if(!await db.removeHistory(owner,path.slice(13)))throw fail('본인 기록을 찾을 수 없습니다.',404);return json(200,{ok:true});}
      if(path==='/api/advisor/status'&&req.method==='GET'){const value=await db.get('advisor');const monitor=await db.get('advisor-monitor')||{};return json(200,value?{state:'ready',enabled:true,lastSuccessAt:value.capturedAt,rowCount:value.rows.length,message:value.period<advisorPeriod()?(monitor.errorCode==='LOGIN_REQUIRED'?'네이버 수집 로그인이 필요합니다. 마지막 성공 자료를 표시합니다.':'자동 수집이 지연되어 마지막 성공 자료를 표시합니다.'):'클라우드 전체 주제 일간 자료입니다.'}:{state:'snapshot',enabled:false,message:'클라우드 수집 연결 전 저장 자료입니다.'});}
      if(path==='/api/advisor/data'&&req.method==='GET'){const value=await db.get('advisor')||seed.advisor||{rows:[],message:'연결된 창작 트렌드 자료가 없습니다.'};return json(200,{...value,stale:!value.period||value.period<advisorPeriod()});}
      if(path==='/api/recommendations'&&req.method==='GET')return json(200,freshRecommendations(await db.get('recommendations')||seed.recommendations||{items:[]}));
      const admit=async()=>{if(!await db.limit(`query:${ip}:${minute}`,5,120))throw fail('분당 새 조회 5회 한도에 도달했습니다. 다음 분에 다시 확인해 주세요.',429);};
      const reserve=async(kind,cost=1)=>{if(!await db.reserve(kind,cost,budgets[kind]))throw fail('전체 API 호출 예산에 도달했습니다.',429);};
      if(path==='/api/related-search'&&req.method==='POST'){
        if(typeof body.keyword==='string'&&body.keyword.length<=100){
          const observed=await db.get('browser-related:'+fingerprint(body.keyword.trim().replace(/\\s+/g,' ')));
          if(observed)return json(200,observed);
        }
        const lock=await db.lock();if(!lock)throw fail('다른 조회를 처리 중입니다. 잠시 후 다시 시도해 주세요.',429);
        let value;try{value=await relatedKeywords(body.keyword,{cache:db,admit,reserve:()=>reserve('screen')});}finally{await db.unlock(lock);}return json(200,value);
      }
      if(path==='/api/blog-comparison'&&req.method==='POST'){
        const lock=await db.lock();if(!lock)throw fail('다른 조회를 처리 중입니다. 잠시 후 다시 시도해 주세요.',429);
        let value;try{value=await blogComparison(body.keyword,{postUrl:body.postUrl,cache:db,admit,reserve:()=>reserve('screen')});}finally{await db.unlock(lock);}return json(200,value);
      }
      if(path==='/api/blog-screen-rank'&&req.method==='POST'){
        if(typeof body.url!=='string'||body.url.length>500)throw fail('블로그 글 주소를 확인해 주세요.');
        const lock=await db.lock();if(!lock)throw fail('다른 조회를 처리 중입니다.',429);
        let value;try{value=await checkScreenRank(body.url,body.keyword,{cache:db,admit,reserve:()=>reserve('screen')});}finally{await db.unlock(lock);}return json(200,value);
      }
      if(path==='/api/blog-rank'&&req.method==='POST'){
        if(typeof body.url!=='string'||body.url.length>500)throw fail('블로그 글 주소를 확인해 주세요.');
        const lock=await db.lock();if(!lock)throw fail('다른 조회를 처리 중입니다. 잠시 후 다시 확인해 주세요.',429);
        let value;try{value=await checkPostRank(body.url,body.keyword,{cache:db,admit,search:async query=>{if(!configured('naver'))throw fail('검색 API 연결을 준비 중입니다.',503);await reserve('blog');return dailyProviders.blogResults(config.naver,query);}});}finally{await db.unlock(lock);}return json(200,value);
      }
      if(path==='/api/blog-exposure'&&req.method==='POST'){
        if(typeof body.url!=='string'||body.url.length>500)throw fail('블로그 주소를 확인해 주세요.');
        const lock=await db.lock();if(!lock)throw fail('다른 조회를 처리 중입니다. 잠시 후 다시 확인해 주세요.',429);
        let value;try{value=await checkBlogExposure(body.url,{offset:body.offset??0,cache:db,diagnose:blogDiagnoser,list:blogLister,admit,search:async query=>{if(!configured('naver'))throw fail('검색 API 연결을 준비 중입니다.',503);await reserve('blog');return dailyProviders.blogResults(config.naver,query);}});}finally{await db.unlock(lock);}return json(200,value);
      }
      if(path==='/api/entertain'&&req.method==='GET')return json(200,await cachedEnterTopics(db));
      if(path==='/api/rising'&&req.method==='GET'){
        const cached=await db.get('rising');if(cached&&Date.now()-cached.at<300000)return json(200,cached.value);
        const lock=await db.lock();if(!lock)return json(cached?200:429,cached?{...cached.value,stale:true}:{message:'수집 중입니다. 잠시 후 확인해 주세요.'});
        let result;try{const value=await risingProvider();await db.set('rising',{at:Date.now(),value});result=value;}catch{if(cached)result={...cached.value,stale:true};else throw fail('관심 키워드 수집에 실패했습니다.',502);}finally{await db.unlock(lock);}return json(200,result);
      }
      if(path==='/api/blog-diagnose'&&req.method==='POST'){
        if(typeof body.url!=='string'||body.url.length>500)throw fail('블로그 주소를 확인해 주세요.');const key='blog:'+fingerprint(body.url.trim()),cached=await db.get(key);
        if(cached&&Date.now()-cached.at<600000){if(cached.value.blogUrl)await track('blog',cached.value.blogUrl);return json(200,{...cached.value,cached:true});}
        let lock,result;try{await admit();lock=await db.lock();if(!lock)throw fail('다른 조회를 처리 중입니다.',429);const value=await blogDiagnoser(body.url);await db.set(key,{at:Date.now(),value});if(value.blogUrl)await track('blog',value.blogUrl);result=value;}catch(error){if(cached)result={...cached.value,stale:true};else throw error;}finally{if(lock)await db.unlock(lock);}return json(200,result);
      }
      if(path==='/api/analyze'&&req.method==='POST'){
        const keyword=typeof body.keyword==='string'?body.keyword.trim():'';if(!keyword||keyword.length>100||/[\u0000-\u001f]/.test(keyword))throw fail('키워드를 1~100자로 입력해 주세요.');
        const options=cloudOptions(body),identity=fingerprint(JSON.stringify([keyword,options])),cacheKey='query:'+identity,cached=await db.get(cacheKey);
        const remember=async value=>{await track('search',keyword);await db.remember(owner,{id:randomBytes(12).toString('hex'),keyword,options,result:value,fetchedAt:value.fetchedAt});};
        if(cached&&Date.now()-Date.parse(cached.fetchedAt)<86400000){await remember(cached);return json(200,{...cached,source:'cache'});}
        let lock;
        const result=await (async()=>{try{
          await admit();lock=await db.lock();if(!lock)throw fail('다른 조회를 처리 중입니다.',429);
          const repeated=await db.get(cacheKey);if(repeated&&Date.now()-Date.parse(repeated.fetchedAt)<86400000){await remember(repeated);return {...repeated,source:'cache'};}
          if(!configured('searchad')&&!configured('naver'))throw fail('운영자가 API 연결을 준비 중입니다.',503);
          const started=Date.now(),warnings=[];let rows;
          if(configured('searchad')){await reserve('searchad');rows=await providers.keywords(config.searchad,keyword);}else{rows=[normalizeRow({relKeyword:keyword})];warnings.push('검색광고 API 미연결: 검색량은 미조회입니다.');}
          rows.sort((a,b)=>Number(b.keyword.replace(/\s/g,'')===keyword.replace(/\s/g,''))-Number(a.keyword.replace(/\s/g,'')===keyword.replace(/\s/g,'')));
          let trend=[],trendSeries=[];
          if(options.includeBlog&&configured('naver'))for(const row of rows.slice(0,5)){if(Date.now()-started>20000){warnings.push('응답 시간 보호로 나머지 문서 수는 미조회입니다.');break;}await reserve('blog');row.blogCount=await providers.blog(config.naver,row.keyword);row.demandRatio=typeof row.totalSearch==='number'&&row.blogCount>0?row.totalSearch/row.blogCount:null;}
          if(options.includeTrend&&configured('naver')&&Date.now()-started<25000){await reserve('trend');trend=await providers.trend(config.naver,keyword,options.trendOptions);trendSeries=trend.series??[{keyword,data:trend}];}else if(options.includeTrend)warnings.push('검색 추이는 미조회입니다.');
          if(options.includeBids)warnings.push('공개 서비스에서는 호출량 보호를 위해 예상 입찰가 조회를 제공하지 않습니다.');
          if(rows.length>5&&options.includeBlog)warnings.push('공개 서비스의 문서 수는 상위 5개까지 확인합니다.');
          const value={keyword,rows,trend,trendSeries,warnings,fetchedAt:new Date().toISOString(),source:'live'};await db.set(cacheKey,value);await remember(value);
          const recommendationState=await db.get('recommendations')||seed.recommendations||{items:[]};
          const pool=[...freshRecommendations(recommendationState).items,...rows.filter(row=>keywordFit(row).tone==='good').map(row=>({...row,checkedAt:value.fetchedAt}))];
          const unique=[...new Map(pool.map(row=>[row.keyword,row])).values()].sort(compareKeywordFit).slice(0,30);await db.set('recommendations',{...recommendationState,items:unique});return value;
        }catch(error){if(cached){await remember(cached);return {...cached,source:'cache',stale:true,warnings:[...(cached.warnings||[]),'새 조회가 제한되어 저장된 결과를 표시합니다.']};}throw error;}finally{if(lock)await db.unlock(lock);}})();return json(200,result);
      }
      throw fail('없는 API입니다.',404);
    }catch(error){return json([400,401,403,404,413,415,429,502,503].includes(error.status)?error.status:503,{message:error.status&&(error.status<500||error.status===503)?error.message:'서비스가 잠시 제한되었습니다. 잠시 후 다시 이용해 주세요.'});}
  };
}
