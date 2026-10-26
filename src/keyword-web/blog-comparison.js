const section=document.createElement('details');section.className='card blog-comparison';
section.innerHTML=`<summary>검색 상위 글 비교 <span>글자 수 · 사진 · 키워드</span></summary><p>네이버 블로그 검색 결과의 상위 글 구성을 살펴보세요. 수치는 검색 노출을 보장하는 기준이 아닙니다.</p><form id="comparePostsForm"><label for="comparePostsKeyword">비교할 키워드</label><div class="search-row"><input id="comparePostsKeyword" maxlength="100" placeholder="키워드를 입력하세요" required><button>상위 글 비교하기</button></div></form><p class="muted">동일 키워드의 결과는 최대 24시간 재사용합니다. 공개 본문만 읽으며, 확인하지 못한 글은 평균에서 제외합니다.</p><p id="comparePostsStatus" role="status" aria-live="polite"></p><div id="comparePostsResult"></div>`;
document.querySelector('#analyzeForm').after(section);
const input=section.querySelector('#comparePostsKeyword'),form=section.querySelector('form'),status=section.querySelector('#comparePostsStatus'),result=section.querySelector('#comparePostsResult'),button=form.querySelector('button');
section.addEventListener('toggle',()=>{if(section.open&&!input.value)input.value=document.querySelector('#keywordInput').value;});
const el=(tag,text,className)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(className)node.className=className;return node;};
const safeLink=value=>{try{const url=new URL(value);return ['https:','http:'].includes(url.protocol)&&!url.username&&!url.password?url.href:'';}catch{return '';}};
function render(data){
 result.replaceChildren();
 const head=el('div',undefined,'compare-summary');head.append(el('h3',`${data.keyword} · 상위 글 비교`));
 head.append(el('p',`${data.analyzed}개 분석 / 검색 결과 ${data.examined}개 · ${new Date(data.checkedAt).toLocaleString('ko-KR')} 기준${data.cached?' · 저장된 결과':''}${data.stale?' · 이전 결과':''}`));
 if(data.message)head.append(el('p',data.message,'warning'));
 if(data.average){const metrics=el('div',undefined,'compare-average');for(const [label,value,unit] of [['평균 글자 수',data.average.characters,'자'],['평균 사진',data.average.photos,'장'],['평균 키워드',data.average.keywordCount,'회']]){const item=el('div');item.append(el('span',label),el('strong',`${Number(value).toLocaleString('ko-KR')} ${unit}`));metrics.append(item);}head.append(metrics);}
 else head.append(el('p','본문을 읽은 글이 없어 평균을 표시할 수 없습니다.'));
 result.append(head);const list=el('ol',undefined,'compare-posts');
 for(const row of data.rows){const item=el('li'),title=el('div',undefined,'compare-post-title');title.append(el('strong',`${row.position}. `));const href=safeLink(row.url);if(href){const link=el('a',row.title||'블로그 글 보기');link.href=href;link.target='_blank';link.rel='noopener noreferrer';title.append(link);}else title.append(el('span',row.title||'글 제목 미확인'));item.append(title);
  if(row.state==='ok'&&row.metrics){const values=el('div',undefined,'compare-post-metrics');for(const [label,value,unit] of [['글자 수',row.metrics.characters,'자'],['사진',row.metrics.photos,'장'],['키워드',row.metrics.keywordCount,'회']])values.append(el('span',`${label} ${Number(value).toLocaleString('ko-KR')}${unit}`));item.append(values);}else item.append(el('p',row.message||'본문을 확인하지 못했습니다.','compare-unavailable'));list.append(item);}
 result.append(list,el('p',data.scope,'muted'),el('p',data.method,'muted'));
}
form.addEventListener('submit',async event=>{event.preventDefault();const keyword=input.value.trim();if(!keyword){status.textContent='비교할 키워드를 입력해 주세요.';input.focus();return;}button.disabled=true;status.textContent='검색 결과와 공개 본문을 확인하고 있습니다. 최대 1분 정도 걸릴 수 있습니다.';try{const response=await fetch('/api/blog-comparison',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({keyword})});const data=await response.json();if(!response.ok)throw new Error(data.message||'조회에 실패했습니다.');render(data);status.textContent=data.analyzed?'상위 글 비교를 마쳤습니다.':'공개 본문을 확인하지 못했습니다. 네이버 연결 상태를 확인해 주세요.';}catch(err){status.textContent=`조회하지 못했습니다: ${err.message}`;}finally{button.disabled=false;}});
