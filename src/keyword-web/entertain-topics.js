const target=document.querySelector('#enterTopics');let busy=false;
async function load(){if(!target||busy||document.hidden||location.hash&&location.hash!=='#home')return;busy=true;
try{const r=await fetch('/api/entertain');if(!r.ok)throw Error();const d=await r.json();target.replaceChildren();
const h=document.createElement('h2');h.textContent='네이버 엔터 관심 주제';target.append(h);
const note=document.createElement('p');note.className='muted';note.textContent=`${d.basisDate.replace('T',' ')} 기준${d.stale?' · 이전 저장 자료':''} · AI 주제이며 검색량 순위가 아닙니다`;target.append(note);
const list=document.createElement('div');list.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:12px';
for(const item of d.items){const card=document.createElement('div');card.className='panel';const a=document.createElement('a');a.textContent=`${item.rank}. ${item.keyword}${item.isNew?' · 신규':''}`;a.href=item.searchUrl;a.target='_blank';a.rel='noopener noreferrer';card.append(a);if(item.articleUrl){const p=document.createElement('p'),link=document.createElement('a');link.textContent=item.articleTitle;link.href=item.articleUrl;link.target='_blank';link.rel='noopener noreferrer';p.append(link);card.append(p);}list.append(card);}target.append(list);
}catch{if(!target.childNodes.length)target.textContent='엔터 관심 주제를 갱신하지 못했습니다. 잠시 후 확인해 주세요.';}finally{busy=false;}}
window.addEventListener('hashchange',load);document.addEventListener('visibilitychange',load);setInterval(load,300000);load();
