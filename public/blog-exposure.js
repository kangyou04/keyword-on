const form=document.querySelector('#blogForm'),input=document.querySelector('#blogUrl');
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const button=document.createElement('button');button.type='button';button.className='secondary';button.id='checkBlogExposure';button.textContent='글별 검색 노출 확인';form.querySelector('.search-row').append(button);
// Both diagnosis and exposure accept a blog ID or validated Naver URL on the server.
input.type='text';
const panel=document.createElement('section');panel.id='blogExposure';panel.className='card';panel.style.marginTop='20px';panel.hidden=true;document.querySelector('#blogResult').before(panel);
let currentUrl='',busy=false;
const labels={found:'노출 확인',not_found:'검색 범위 내 미발견',error:'확인 실패',unchecked:'미확인',invalid:'주소 확인 필요'};
async function check(offset=0){
 if(busy)return;const url=offset?currentUrl:input.value.trim();if(!url){input.focus();return;}busy=true;button.disabled=true;button.textContent='확인 중…';panel.hidden=false;panel.setAttribute('aria-busy','true');
 const status=document.createElement('p');status.role='status';status.textContent='글별 검색 노출 확인 중…';panel.prepend(status);panel.querySelectorAll('button').forEach(b=>b.disabled=true);
 try{const response=await fetch('/api/blog-exposure',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url,offset})}),data=await response.json();if(!response.ok)throw new Error(data.message||'검색 확인에 실패했습니다.');currentUrl=url;
 panel.innerHTML=`<h2>글별 검색 노출 확인</h2><p class="muted">녹색 표시는 제목 검색 API에서 글 URL을 찾았다는 뜻입니다. 키워드 순위는 아래에서 별도로 확인하며, API 순서는 실제 블로그·통합검색 화면과 다를 수 있습니다.</p><p><strong>${escape(data.title||data.blogId)}</strong> · 최근 공개 글 ${data.sampleCount}개</p><p class="muted">${escape(data.notice)}</p><p role="status">${offset+1}~${Math.min(offset+5,data.sampleCount)}번째 글 확인 결과 · 아래 상태와 확인 시각을 확인하세요.</p><div class="exposure-posts">${data.posts.map((post,index)=>{const e=post.exposure;return `<article class="blog-post" data-post-url="${escape(post.link)}"><div class="section-heading"><strong>${index+1}. ${escape(post.title)}</strong><span class="badge exposure-${escape(e.state)}">${escape(labels[e.state]||'미확인')}${e.stale?' · 이전 결과':''}</span></div><p>${escape(e.message)}${e.checkedAt?' · '+escape(new Date(e.checkedAt).toLocaleString('ko-KR')):''}${e.cached?' · 저장 결과':''}</p>${e.examined!==undefined?`<p class="muted">제목 검색 결과 ${e.examined}개 대조${e.position?' · API 결과 내 '+e.position+'번째에서 발견':''}</p>`:''}${e.state==='found'?`<details class="exposure-proof"><summary>노출 확인 근거</summary><p>제목 검색어: ${escape(e.query||post.title)}</p><p>대조한 글 주소: ${escape(post.link)}</p><p>검색 API 결과에서 블로그 ID와 글 번호가 같은 URL을 확인했습니다. 일반 키워드 순위나 공식 색인 판정은 아닙니다.</p></details>`:''}<form class="post-rank-form"><label>이 글의 키워드 순위<input name="keyword" aria-label="${index+1}번 글 순위 검색 키워드" placeholder="검색할 키워드 입력" maxlength="100" required></label><button type="submit" class="secondary">순위 확인</button><div class="post-rank-result" role="status"></div></form><div class="exposure-links"><a href="${escape(post.link)}" target="_blank" rel="noopener noreferrer">원문 보기 ↗</a><a href="https://search.naver.com/search.naver?ssc=tab.blog.all&amp;query=${encodeURIComponent(post.title)}" target="_blank" rel="noopener noreferrer">제목으로 직접 검색 ↗</a></div></article>`;}).join('')||'<p>공개 RSS에서 확인할 글이 없습니다.</p>'}</div><div class="exposure-actions">${data.nextOffset!==null?`<button type="button" id="nextExposure">다음 ${Math.min(5,data.sampleCount-data.nextOffset)}개 확인</button>`:''}<button type="button" id="repeatExposure" class="secondary">현재 5개 다시 확인</button></div>`;
 if(data.nextOffset!==null)panel.querySelector('#nextExposure').onclick=()=>check(data.nextOffset);panel.querySelector('#repeatExposure').onclick=()=>check(data.offset);
 }catch(error){status.textContent='확인 실패: '+error.message+' · 기존 결과는 유지됩니다.';}
 finally{busy=false;button.disabled=false;button.textContent='글별 검색 노출 확인';panel.removeAttribute('aria-busy');panel.querySelectorAll('button').forEach(b=>b.disabled=false);}
}
button.onclick=()=>check();

panel.addEventListener('submit',async event=>{
 const rankForm=event.target.closest('.post-rank-form');if(!rankForm)return;event.preventDefault();if(busy||rankForm.dataset.busy)return;
 const keyword=rankForm.elements.keyword.value.trim(),postUrl=rankForm.closest('[data-post-url]').dataset.postUrl,target=rankForm.querySelector('.post-rank-result'),submit=rankForm.querySelector('button');
 rankForm.dataset.busy='true';submit.disabled=true;submit.textContent='확인 중…';
 try{const response=await fetch('/api/blog-rank',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:postUrl,keyword})}),data=await response.json();if(!response.ok)throw new Error(data.message||'순위 조회에 실패했습니다.');
 if(data.state==='error'){target.textContent='확인 실패: '+data.message;return;}
 const description=data.state==='found'?data.position+'위 · API 결과 기준':'상위 100개 내 미발견 · 누락 확정 아님';
 target.innerHTML=`<strong>${escape(data.keyword)}: ${escape(description)}${data.stale?' · 이전 결과':''}</strong><p>${escape(data.scope)} · 실제 대조 ${data.examined}개</p><p>${escape(new Date(data.checkedAt).toLocaleString('ko-KR'))}${data.cached?' · 저장 결과':''}${data.message?' · '+escape(data.message):''}</p><a href="https://search.naver.com/search.naver?ssc=tab.blog.all&amp;query=${encodeURIComponent(data.keyword)}" target="_blank" rel="noopener noreferrer">이 키워드로 직접 검색 ↗</a>`;
 }catch(error){target.textContent='확인 실패: '+error.message;}finally{delete rankForm.dataset.busy;submit.disabled=false;submit.textContent='순위 확인';}
});
