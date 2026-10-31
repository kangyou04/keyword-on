const target=document.querySelector('#enterTopics');let busy=false,data=null,page=0,lastFetched=0;
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
function render(){
 target.replaceChildren();target.className='enter-topics';
 const head=el('div',null,'enter-heading');head.append(el('h2','네이버 엔터 관심 주제'));head.append(el('span',data.basisDate.slice(5,16).replace('T',' ')+' 기준','enter-time'));target.append(head);
 target.append(el('p',data.stale?'새 자료를 기다리는 중입니다. 마지막 저장 자료를 표시합니다.':'네이버가 AI로 정리한 화제입니다. 검색량 순위는 아닙니다.','enter-note'));
 const list=el('ul',null,'enter-list');
 for(const item of data.items.slice(page*4,page*4+4)){
 const row=el('li',null,'enter-row'),a=el('a',item.keyword,'enter-keyword');a.href=item.searchUrl;a.target='_blank';a.rel='noopener noreferrer';row.append(a);
 if(item.isNew)row.append(el('span','신규','enter-new'));
 if(item.articleUrl){const link=el('a',item.articleTitle,'enter-article');link.href=item.articleUrl;link.target='_blank';link.rel='noopener noreferrer';row.append(link);}list.append(row);
 }target.append(list);
 const nav=el('nav',null,'enter-pages');nav.setAttribute('aria-label','엔터 관심 주제 페이지');
 for(let i=0;i<Math.ceil(data.items.length/4);i++){const b=el('button',String(i+1));b.type='button';b.setAttribute('aria-label','엔터 '+(i+1)+'페이지');if(page===i)b.setAttribute('aria-current','page');b.addEventListener('click',()=>{page=i;render();target.querySelector('[aria-current="page"]').focus();});nav.append(b);}target.append(nav);
 target.append(el('p','AI 결과는 부정확할 수 있습니다. 검색 결과와 원문을 확인하세요.','enter-disclaimer'));
}
async function load(){if(!target||busy||document.hidden||location.hash&&location.hash!=='#home'||Date.now()-lastFetched<300000)return;busy=true;
try{const r=await fetch('/api/entertain');if(!r.ok)throw Error();const d=await r.json();if(!Array.isArray(d.items)||!d.items.length)throw Error();lastFetched=Date.now();if(data?.basisDate===d.basisDate&&data?.stale===d.stale)return;data=d;page=Math.min(page,Math.ceil(d.items.length/4)-1);render();}
catch{if(!data)target.textContent='엔터 관심 주제를 갱신하지 못했습니다. 잠시 후 확인해 주세요.';}finally{busy=false;}}
window.addEventListener('hashchange',load);document.addEventListener('visibilitychange',load);setInterval(load,300000);load();
