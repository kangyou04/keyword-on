import {createDemographicView} from './demographic-inflow.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const time=value=>Number.isFinite(Date.parse(value))?new Date(value).toLocaleString('ko-KR'):'미확인';
const naver=document.querySelector('#naver'),search=document.createElement('div');search.id='advisorSearchPanel';
for(const child of [...naver.children])if(!child.matches('h1,.eyebrow'))search.append(child);
naver.append(search);
const tabs=document.createElement('div');tabs.className='writing-actions naver-inflow-tabs';tabs.setAttribute('role','group');tabs.setAttribute('aria-label','네이버 유입 유형');tabs.innerHTML='<button type="button" id="searchInflowTab" aria-pressed="true">검색 유입 트렌드</button><button type="button" id="demoInflowTab" aria-pressed="false">성별·연령별</button><button type="button" id="mainInflowTab" aria-pressed="false">메인 유입 트렌드</button>';search.before(tabs);
const panel=document.createElement('div');panel.id='advisorMainPanel';panel.hidden=true;search.after(panel);
const demoPanel=document.createElement('div');demoPanel.id='advisorDemoPanel';demoPanel.hidden=true;panel.after(demoPanel);const demoView=createDemographicView(demoPanel);
const home=document.createElement('section');home.className='card home-main-inflow';home.setAttribute('aria-label','메인 인기 콘텐츠 주제');document.querySelector('#homeRecommendations').closest('section').after(home);
let snapshot=null,busy=false,page=0,lastAt=0;
function validRows(value){return (value?.contents||[]).filter(row=>{try{const url=new URL(row.url);return url.protocol==='https:'&&url.hostname==='blog.naver.com'&&!url.username&&!url.password&&/^\/[\w-]+\/\d+\/?$/.test(url.pathname)&&typeof row.title==='string'&&row.title.length<=500&&Number.isInteger(row.rank);}catch{return false;}});}
function render(){demoView.update(snapshot);const main=snapshot?.main,rows=validRows(main),stale=!main||snapshot.mainError||main.period!==new Date(Date.now()+9*3600000-86400000).toISOString().slice(0,10);
 const note=main?`${esc(main.period)} 집계 · ${esc(time(main.capturedAt))} 수집${stale?' · 최신 갱신 대기, 마지막 정상 자료입니다.':''}`:'메인 유입 자료가 아직 수집되지 않았습니다.';
 const explain='<p>네이버 메인에서 많이 유입된 게시글의 원본 순서입니다. 검색어 순위·검색량·작성 경쟁도와 다릅니다. 원문 제목의 주장은 사실 검증하지 않았습니다.</p>';
 const markup=rows.length?`<ol class="main-content-list">${rows.map(row=>`<li><span class="badge">${row.rank}</span> <a href="${esc(row.url)}" target="_blank" rel="noopener noreferrer">${esc(row.title)} ↗</a></li>`).join('')}</ol>`:'<p>확인된 인기 콘텐츠가 없습니다. 다음 정상 수집을 기다려 주세요.</p>';
 panel.innerHTML=`<section class="card"><h2>메인 유입 트렌드</h2>${explain}<p role="status">${note}</p>${markup}</section>`;
 const selected=(()=>{try{return JSON.parse(localStorage.getItem('keyword-on-writing-topics:v1')||'[]');}catch{return [];}})();
 const shown=rows.slice(page*6,page*6+6);home.innerHTML=`<h2>메인 인기 콘텐츠에서 찾는 글감</h2>${explain}<p>${note}</p><p>공식 자료에 주제가 없어 관심 주제 필터는 적용하지 않습니다. 검색 추천과 별도로 살펴보세요. 제목 전체를 참고 주제로 사용하며 직접 사실을 확인하고 새로운 관점으로 작성하세요.</p>${selected.length?'<p>관심 주제 추천은 위의 검색 추천 영역에 표시됩니다.</p>':''}<div class="recommendation-grid">${shown.map((row,index)=>`<article class="recommendation-item"><span class="badge">메인 콘텐츠 ${row.rank}위</span><h3>${esc(row.title)}</h3><p>검색량·경쟁도 미평가</p><div class="writing-actions"><a href="${esc(row.url)}" target="_blank" rel="noopener noreferrer">원문 보기 ↗</a>${row.title.length<=100?`<button type="button" data-main-plan="${index}">제목·목차 예시</button>`:''}</div></article>`).join('')}</div>${rows.length>6?'<button type="button" id="nextMainIdeas" class="secondary">다른 메인 글감 보기</button>':''}`;
 home.querySelectorAll('[data-main-plan]').forEach(button=>button.onclick=()=>window.dispatchEvent(new CustomEvent('keyword-main-writing',{detail:{keyword:shown[Number(button.dataset.mainPlan)].title,checkedAt:main.capturedAt}})));
 const next=home.querySelector('#nextMainIdeas');if(next)next.onclick=()=>{page=(page+1)%Math.ceil(rows.length/6);render();};
}
async function load(){if(busy||Date.now()-lastAt<60000)return;busy=true;try{const response=await fetch('/api/advisor/data');if(!response.ok)throw Error();snapshot=await response.json();lastAt=Date.now();render();}catch{if(snapshot)render();else{panel.innerHTML='<p role="status">메인 자료를 불러오지 못했습니다. 잠시 후 다시 확인하세요.</p>';home.innerHTML='<h2>메인 인기 콘텐츠 글감</h2><p>저장 자료를 불러오지 못했습니다.</p>';}}finally{busy=false;}}
for(const [id,type]of [['searchInflowTab','search'],['demoInflowTab','demo'],['mainInflowTab','main']])document.getElementById(id).onclick=()=>{search.hidden=type!=='search';panel.hidden=type!=='main';demoPanel.hidden=type!=='demo';for(const name of ['searchInflowTab','demoInflowTab','mainInflowTab'])document.getElementById(name).setAttribute('aria-pressed',String(name===id));load();};
window.addEventListener('hashchange',()=>{if(['#home','#naver'].includes(location.hash))load();});setInterval(()=>{if(!document.hidden&&['#home','#naver'].includes(location.hash))load();},60000);load();
