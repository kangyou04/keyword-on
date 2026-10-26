import {postImprovement} from './post-improvement.js';
const section=document.createElement('details');section.className='card blog-comparison';
section.innerHTML=`<summary>검색 상위 글 비교 <span>글자 수 · 사진 · 키워드</span></summary><p>네이버 블로그 검색 결과의 상위 글 구성을 살펴보세요. 내 글 주소를 넣으면 평균과의 차이도 보여드립니다. 수치는 검색 노출을 보장하는 기준이 아닙니다.</p><form id="comparePostsForm"><label for="comparePostsKeyword">비교할 키워드</label><div class="search-row"><input id="comparePostsKeyword" maxlength="100" placeholder="키워드를 입력하세요" required><button>상위 글 비교하기</button></div><label class="compare-own-label" for="compareOwnUrl">내 글 주소 <span>(선택)</span></label><input id="compareOwnUrl" type="url" maxlength="500" placeholder="https://blog.naver.com/아이디/글번호" aria-describedby="compareOwnHelp"><p id="compareOwnHelp" class="muted">네이버 블로그의 공개 글 주소를 입력하세요. 블로그 홈 주소는 지원하지 않습니다.</p></form><p class="muted">동일 키워드와 내 글의 수치는 최대 24시간 재사용합니다. 공개 본문만 읽으며, 확인하지 못한 글은 평균에서 제외합니다.</p><p id="comparePostsStatus" role="status" aria-live="polite"></p><div id="comparePostsResult"></div>`;
document.querySelector('#analyzeForm').after(section);
const input=section.querySelector('#comparePostsKeyword'),form=section.querySelector('form'),status=section.querySelector('#comparePostsStatus'),result=section.querySelector('#comparePostsResult'),button=form.querySelector('button');
section.addEventListener('toggle',()=>{if(section.open&&!input.value)input.value=document.querySelector('#keywordInput').value;});
const el=(tag,text,className)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(className)node.className=className;return node;};
const safeLink=value=>{try{const url=new URL(value);return ['https:','http:'].includes(url.protocol)&&!url.username&&!url.password?url.href:'';}catch{return '';}};
function renderImprovement(data,box){
 const advice=postImprovement(data);if(advice.state!=='ready')return;
 const panel=el('section',undefined,'post-improvement');panel.setAttribute('aria-label','내 글 보완 제안');panel.append(el('h4','내 글 보완 제안'),el('p','이미 조회한 수치로 고른 점검 항목입니다. 문맥과 사실관계까지 확인한 진단은 아닙니다.','muted'));
 if(advice.stale)panel.append(el('p','이전 저장 수치를 바탕으로 한 제안입니다. 글을 수정했다면 현재 내용과 다를 수 있습니다.','warning'));
 const list=el('ol');for(const item of advice.items){const row=el('li');row.dataset.advice=item.id;row.className=item.tone==='caution'?'advice-caution':'';row.append(el('h5',item.title),el('p',item.evidence),el('p',item.action));list.append(row);}panel.append(list);
 const details=el('details');details.append(el('summary','제안 근거와 한계'));details.append(el('p',`키워드 밀도 = 정확히 일치한 횟수 ÷ 공백 제외 글자 수 × 1,000. 내 글을 뺀 비교 가능한 상위 글 ${advice.peerCount}개의 중앙값을 사용합니다. 표본 5개 이상·내 글 300자 이상·양수 중앙값일 때, 키워드 5회 이상이면서 밀도가 중앙값의 2배를 넘으면 반복 검토를 제안합니다. 이 임계값은 자체 점검 기준이며 네이버 공식 기준이나 검색 불이익 판정이 아닙니다.`),el('p','문장별 사용 위치, 검색 의도 충족, 사진 내용과 출처는 수치만으로 확인할 수 없습니다. 글자 수·사진 수를 맞추거나 특정 키워드 횟수를 달성하는 목표로 사용하지 마세요. 보완 제안에는 추가 API 조회가 없습니다.'));panel.append(details);box.append(panel);
}
function renderOwn(data){
 const target=data.target;if(!target)return;
 const box=el('section',undefined,'compare-own');box.setAttribute('aria-label','내 글과 상위 글 평균 비교');box.append(el('h3','내 글과 평균 비교'));
 const href=safeLink(target.url);if(href){const link=el('a','입력한 글 보기 ↗');link.href=href;link.target='_blank';link.rel='noopener noreferrer';box.append(link);}
 if(target.message)box.append(el('p',target.message));
 if(target.state!=='ok'||!target.metrics){box.append(el('p','내 글 수치를 확인하지 못해 차이를 계산할 수 없습니다.'));result.append(box);return;}
 box.append(el('p',`${new Date(target.checkedAt).toLocaleString('ko-KR')} 확인${target.stale?' · 이전 수치':target.cached?' · 저장된 수치':''}${target.fromTopResults?' · 상위 목록에 포함된 글':''}`,'muted'));
 const metrics=el('div',undefined,'compare-own-grid');
 for(const [name,label,unit] of [['characters','글자 수','자'],['photos','사진 수','장'],['keywordCount','키워드 사용','회']]){
  const item=el('div');item.append(el('h4',label),el('p',`내 글 ${Number(target.metrics[name]).toLocaleString('ko-KR')}${unit}`));
  const diff=data.difference?.[name];
  if(diff){item.append(el('p',`상위 글 평균 ${Number(data.average[name]).toLocaleString('ko-KR')}${unit}`));const direction=diff.delta>0?'많음':'적음';const text=diff.delta===0?'표시된 평균과 같음':`평균보다 ${Math.abs(diff.delta).toLocaleString('ko-KR')}${unit} ${direction}`;item.append(el('strong',text));if(diff.percent!==null&&diff.delta!==0)item.append(el('span',`${Math.abs(diff.percent).toLocaleString('ko-KR')}% ${direction}`));}
  else item.append(el('p','상위 글 평균을 확인하지 못해 차이는 미확인입니다.'));
  metrics.append(item);
 }
 box.append(metrics,el('p','수치가 많거나 적다는 이유만으로 글의 품질이나 검색 순위를 판단할 수 없습니다.','muted'));renderImprovement(data,box);result.append(box);
}
function render(data){
 result.replaceChildren();
 const head=el('div',undefined,'compare-summary');head.append(el('h3',`${data.keyword} · 상위 글 비교`));
 head.append(el('p',`${data.analyzed}개 분석 / 검색 결과 ${data.examined}개 · ${new Date(data.checkedAt).toLocaleString('ko-KR')} 기준${data.cached?' · 저장된 결과':''}${data.stale?' · 이전 결과':''}`));
 if(data.message)head.append(el('p',data.message,'warning'));
 if(data.average){const metrics=el('div',undefined,'compare-average');for(const [label,value,unit] of [['평균 글자 수',data.average.characters,'자'],['평균 사진',data.average.photos,'장'],['평균 키워드',data.average.keywordCount,'회']]){const item=el('div');item.append(el('span',label),el('strong',`${Number(value).toLocaleString('ko-KR')} ${unit}`));metrics.append(item);}head.append(metrics);}
 else head.append(el('p','본문을 읽은 글이 없어 평균을 표시할 수 없습니다.'));
 result.append(head);renderOwn(data);const list=el('ol',undefined,'compare-posts');
 for(const row of data.rows){const item=el('li'),title=el('div',undefined,'compare-post-title');title.append(el('strong',`${row.position}. `));const href=safeLink(row.url);if(href){const link=el('a',row.title||'블로그 글 보기');link.href=href;link.target='_blank';link.rel='noopener noreferrer';title.append(link);}else title.append(el('span',row.title||'글 제목 미확인'));item.append(title);
  if(row.state==='ok'&&row.metrics){const values=el('div',undefined,'compare-post-metrics');for(const [label,value,unit] of [['글자 수',row.metrics.characters,'자'],['사진',row.metrics.photos,'장'],['키워드',row.metrics.keywordCount,'회']])values.append(el('span',`${label} ${Number(value).toLocaleString('ko-KR')}${unit}`));item.append(values);}else item.append(el('p',row.message||'본문을 확인하지 못했습니다.','compare-unavailable'));list.append(item);}
 result.append(list,el('p',data.scope,'muted'),el('p',data.method,'muted'));
}
form.addEventListener('submit',async event=>{event.preventDefault();const keyword=input.value.trim();if(!keyword){status.textContent='비교할 키워드를 입력해 주세요.';input.focus();return;}const postUrl=section.querySelector('#compareOwnUrl').value.trim();button.disabled=true;status.textContent='검색 결과와 공개 본문을 확인하고 있습니다. 최대 1분 정도 걸릴 수 있습니다.';try{const response=await fetch('/api/blog-comparison',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({keyword,postUrl})});const data=await response.json();if(!response.ok)throw new Error(data.message||'조회에 실패했습니다.');render(data);status.textContent=data.analyzed?(data.target?.state==='unavailable'?'상위 글 비교를 마쳤지만 내 글 본문은 확인하지 못했습니다.':'상위 글 비교를 마쳤습니다.'):data.target?.state==='ok'?'상위 글 평균은 확인하지 못해 내 글 수치만 표시합니다.':'공개 본문을 확인하지 못했습니다. 네이버 연결 상태를 확인해 주세요.';}catch(err){status.textContent=`조회하지 못했습니다: ${err.message}`;}finally{button.disabled=false;}});
