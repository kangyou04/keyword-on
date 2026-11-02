import {exposureContext,rankDescription} from './exposure-copy.js';
const form=document.querySelector('#blogForm'),input=document.querySelector('#blogUrl');
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const button=document.createElement('button');button.type='button';button.className='secondary';button.id='checkBlogExposure';button.textContent='글별 검색 노출 확인';form.querySelector('.search-row').append(button);
// Both diagnosis and exposure accept a blog ID or validated Naver URL on the server.
input.type='text';
const panel=document.createElement('section');panel.id='blogExposure';panel.className='card';panel.style.marginTop='20px';panel.hidden=true;document.querySelector('#blogResult').before(panel);
let currentUrl='',busy=false;
const requestStatus=document.createElement('p');requestStatus.role='status';
function renderPostGroups(posts,offset,base=0){
 offset-=base;
 const current=posts.slice(offset,offset+5),others=posts.map((post,index)=>({post,index})).filter(({index})=>index<offset||index>=offset+5);
 return current.map((post,index)=>renderExposurePost(post,index+offset+base)).join('')+(others.length?`<details class="exposure-remaining"><summary>다른 ${others.length}개 글 보기</summary>${others.map(({post,index})=>renderExposurePost(post,index+base)).join('')}</details>`:'');
}
async function check(offset=0){
 if(busy)return;const url=offset?currentUrl:input.value.trim();if(!url){input.focus();return;}busy=true;button.disabled=true;button.textContent='확인 중…';panel.hidden=false;panel.setAttribute('aria-busy','true');
 const status=requestStatus;status.remove();status.textContent='글별 검색 노출 확인 중…';panel.prepend(status);panel.querySelectorAll('button').forEach(b=>b.disabled=true);
 try{const response=await fetch('/api/blog-exposure',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url,offset})}),data=await response.json();if(!response.ok)throw new Error(data.message||'검색 확인에 실패했습니다.');currentUrl=url;
 panel.innerHTML=`<div class="exposure-panel-heading"><div><h2>글별 검색 노출 확인</h2><p>${escape(data.title||data.blogId)} · ${data.source==='naver-public-post-list'?'공개 글 총':'RSS 제공 글'} ${data.sampleCount}개</p></div></div><p class="exposure-guide">제목으로 조회한 검색 API 결과와 글 주소를 대조합니다. 다른 검색어로 유입되는 글도 이 조건에서는 확인되지 않을 수 있습니다.</p><details class="exposure-scope"><summary>확인 범위와 기준</summary><p>${escape(data.notice)}</p><p>제목 검사와 실제 유입 검색어 검사는 별개입니다. 네이버 블로그 통계의 검색 유입어를 복사해 각 글의 ‘유입 검색어로 확인’에 입력하세요. 통계 계정을 자동으로 읽는 기능은 아닙니다.</p></details>${data.rssStale?`<p role="status">${escape(data.rssError||'글 목록 갱신 실패')} · ${escape(data.rssFetchedAt?new Date(data.rssFetchedAt).toLocaleString('ko-KR'):'이전')} 저장 목록을 표시합니다. 새 글이 빠져 있을 수 있습니다.</p>`:''}<p role="status">${offset+1}~${Math.min(offset+5,data.sampleCount)}번째 글 확인 결과 · 아래 상태와 확인 시각을 확인하세요.</p><div class="exposure-posts">${renderPostGroups(data.posts,offset,data.listOffset||0)||'<p>공개 RSS에서 확인할 글이 없습니다.</p>'}</div><p class="hint">목록 확인 시각: ${escape(data.rssFetchedAt?new Date(data.rssFetchedAt).toLocaleString('ko-KR'):'미확인')} · 현재 불러온 목록 ${data.listOffset+1||1}~${(data.listOffset||0)+data.posts.length}번째 · 검색 확인은 5개씩 진행됩니다.</p><div class="exposure-actions">${data.previousOffset!==null&&data.previousOffset!==undefined?'<button type="button" id="previousExposure" class="secondary">이전 5개 확인</button>':''}${data.nextOffset!==null?`<button type="button" id="nextExposure">다음 ${Math.min(5,data.sampleCount-data.nextOffset)}개 확인</button>`:''}<button type="button" id="repeatExposure" class="secondary">현재 5개 다시 확인</button></div>`;
 if(data.previousOffset!==null&&data.previousOffset!==undefined)panel.querySelector('#previousExposure').onclick=()=>check(data.previousOffset);
 if(data.nextOffset!==null)panel.querySelector('#nextExposure').onclick=()=>check(data.nextOffset);panel.querySelector('#repeatExposure').onclick=()=>check(data.offset);
 }catch(error){status.textContent='확인 실패: '+error.message+(panel.querySelector('.exposure-posts')?' · 아래 기존 결과를 유지합니다.':' · 현재 표시할 저장 결과가 없습니다.');}
 finally{busy=false;button.disabled=false;button.textContent='글별 검색 노출 확인';panel.removeAttribute('aria-busy');panel.querySelectorAll('button').forEach(b=>b.disabled=false);}
}
button.onclick=()=>check();

function renderExposurePost(post,index){
 const e=post.exposure,context=exposureContext(post);
 const checked=e.checkedAt?new Date(e.checkedAt).toLocaleString('ko-KR'):'아직 확인하지 않음';
 return `<article class="blog-post" data-post-url="${escape(post.link)}">
 <div class="section-heading exposure-heading"><strong>${index+1}. ${escape(post.title)}</strong><div class="exposure-links"><a href="https://search.naver.com/search.naver?ssc=tab.blog.all&amp;query=${encodeURIComponent(e.query||post.title)}" target="_blank" rel="noopener noreferrer" aria-label="${index+1}번 글 검색 결과 바로가기">검색 결과 ↗</a><a href="${escape(post.link)}" target="_blank" rel="noopener noreferrer" aria-label="${index+1}번 블로그 글 바로가기">블로그 글 ↗</a></div></div>
 <div class="exposure-meta"><span class="badge exposure-${escape(e.state)}">${escape(context.label)}${e.stale?' · 이전 결과':''}</span></div>
 <div class="exposure-check-context"><p><strong>검사한 검색어</strong> ${escape(context.query||'아직 검사하지 않음')}</p><p><strong>확인 시각</strong> ${escape(checked)}${e.cached?' · 저장 결과':''}</p><p><strong>검사 범위</strong> ${escape(context.scope)}</p>${context.note?`<p>${escape(context.note)}</p>`:''}</div>
 <div class="exposure-tools"><details class="exposure-proof"><summary>${e.state==='found'?'노출 확인 근거':'확인 상세'}</summary><p>${escape(e.state==='not_found'?context.note:e.message)}</p>${e.examined!==undefined?`<p>제목 검색 결과 ${e.examined}개 대조${e.position?' · API 결과 내 '+e.position+'번째에서 발견':''}</p>`:''}<p>제목 검색어: ${escape(e.query||post.title)}</p><p>대조한 글 주소: ${escape(post.link)}</p><p>일반 키워드 순위나 공식 색인 판정이 아닙니다.</p></details>
 <details class="exposure-rank"><summary>유입 검색어로 확인</summary><p class="exposure-query-guide">네이버 블로그 통계에서 확인한 실제 검색 유입어를 입력하세요. 제목 검사 상태와 별도로 이 검색어의 결과를 확인합니다.</p><form class="post-rank-form"><label>실제 유입 검색어 또는 확인할 검색어<input name="keyword" aria-label="${index+1}번 글 순위 검색 키워드" placeholder="예: 통계에 나온 실제 유입 검색어" maxlength="100" required></label><button type="submit" class="secondary">검색 API로 확인</button><button type="submit" name="screen" class="secondary">네이버 검색 화면 확인</button><div class="post-rank-result" role="status"></div><div class="post-screen-result" role="status"></div></form></details></div></article>`;
}


panel.addEventListener('submit',async event=>{
 const rankForm=event.target.closest('.post-rank-form');if(!rankForm)return;event.preventDefault();if(busy||rankForm.dataset.busy)return;
 const screen=event.submitter?.name==='screen';const keyword=rankForm.elements.keyword.value.trim(),postUrl=rankForm.closest('[data-post-url]').dataset.postUrl,target=rankForm.querySelector(screen?'.post-screen-result':'.post-rank-result'),submit=event.submitter||rankForm.querySelector('button');
 rankForm.dataset.busy='true';submit.disabled=true;submit.textContent='확인 중…';
 try{const response=await fetch(screen?'/api/blog-screen-rank':'/api/blog-rank',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:postUrl,keyword})}),data=await response.json();if(!response.ok)throw new Error(data.message||'순위 조회에 실패했습니다.');
 if(data.state==='error'){target.textContent='확인 실패: '+data.message;return;}
 const description=rankDescription(data,screen);
 target.innerHTML=`<strong>${escape(data.keyword)}: ${escape(description)}${data.stale?' · 이전 결과':''}</strong><p>검사 범위: ${escape(data.scope)} · 실제 대조 ${data.examined}개</p><p>확인 시각: ${escape(new Date(data.checkedAt).toLocaleString('ko-KR'))}${data.cached?' · 저장 결과':''}${data.message?' · '+escape(data.message):''}</p><a href="https://search.naver.com/search.naver?ssc=tab.blog.all&amp;query=${encodeURIComponent(data.keyword)}" target="_blank" rel="noopener noreferrer">이 키워드로 직접 검색 ↗</a>${screen?`<details><summary>수집한 첫 화면 상위 결과 보기</summary>${data.evidence.map(item=>`<p>${item.position}. <a href="${escape(item.url)}" target="_blank" rel="noopener noreferrer">${escape(item.title)}</a></p>`).join('')}</details>`:''}`;
 }catch(error){target.textContent='확인 실패: '+error.message;}finally{delete rankForm.dataset.busy;submit.disabled=false;submit.textContent=screen?'네이버 검색 화면 확인':'검색 API로 확인';}
});
