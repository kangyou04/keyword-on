import {checkStyle,MAX_STYLE_LENGTH,STYLE_RULE_COUNT,applyStyleEdit,createStyleHistory} from './style-check.js';
const panel=document.createElement('section');
panel.className='card style-check';panel.id='styleCheck';
panel.innerHTML=`<h2>글 붙여넣기</h2><p>번역투와 반복 표현을 찾아 글을 다듬어 보세요. AI 작성 여부를 판정하지 않습니다.</p><form id="styleCheckForm"><label for="styleCheckText">점검할 글</label><textarea id="styleCheckText" maxlength="${MAX_STYLE_LENGTH}" rows="8" placeholder="제목이나 본문을 붙여넣으세요. 최대 20,000자 · 따옴표 인용·코드·URL은 검사에서 제외합니다."></textarea><div class="style-check-actions"><span id="styleCheckCount">0 / 20,000자</span><button type="button" class="secondary" id="styleCheckClear">글 지우기</button><button type="submit">문체 점검하기</button></div></form><p class="muted">입력한 글은 이 브라우저에서만 처리하며 서버 전송·저장하지 않습니다. 되돌리기는 직접 편집·글 지우기를 포함한 최근 50번의 변경을 복원합니다. 화면을 새로고침하면 글과 수정 이력이 사라집니다.</p><p id="styleCheckStatus" role="status" aria-live="polite"></p><div id="styleCheckResults"></div><details><summary>점검 기준과 한계</summary><p>상투어·번역투·겹친 피동·반복 구조·강조 서식의 ${STYLE_RULE_COUNT}개 규칙을 검사합니다. 흔한 표현은 반복 기준을 넘었을 때 제안하며, 따옴표로 감싼 인용문·코드·URL은 제외합니다. 사람이 쓴 글에서도 발견될 수 있고, AI가 쓴 글을 놓칠 수도 있습니다. 발견 건수는 AI 작성 확률이나 검색 노출 점수가 아닙니다. 수정 예시는 문맥에 맞게 선택하고 사실·수치·직접 인용은 보존하세요.</p><p>아임낫 AI(epoko77-ai/im-not-ai, MIT License)의 공개 문체 분류를 참고했습니다. 원본 AI 진단·윤문 엔진 전체를 옮긴 것은 아닙니다. 문맥 판단이 필요한 은유·사실 검증·장르 평가는 자동 검사에서 제외했습니다.</p></details>`;
document.querySelector('#styleCheckMount').append(panel);
const input=panel.querySelector('textarea'),status=panel.querySelector('#styleCheckStatus'),results=panel.querySelector('#styleCheckResults');
const history=createStyleHistory(),undo=document.createElement('button');
undo.type='button';undo.className='secondary';undo.textContent='되돌리기';undo.disabled=true;
panel.querySelector('#styleCheckClear').before(undo);
const sync=()=>{panel.querySelector('#styleCheckCount').textContent=`${input.value.length.toLocaleString('ko-KR')} / 20,000자`;undo.disabled=!history.canUndo;};
const clearResults=()=>{results.replaceChildren();status.textContent='';};
input.addEventListener('input',()=>{history.set(input.value);sync();clearResults();});
panel.querySelector('#styleCheckClear').onclick=()=>{input.value='';input.dispatchEvent(new Event('input'));input.focus();};
undo.onclick=()=>{input.value=history.undo();sync();render();status.textContent='이전 글로 되돌렸습니다. '+status.textContent;undo.focus();};
panel.querySelector('form').onsubmit=event=>{event.preventDefault();render();};
function render(){
 clearResults();
 if(!input.value.trim()){status.textContent='점검할 글을 먼저 붙여넣어 주세요.';input.focus();return;}
 const findings=checkStyle(input.value);
 status.textContent=findings.length?`검토할 표현 ${findings.length}곳을 찾았습니다. 문맥을 확인하고 수정하세요.`:'현재 규칙에 해당하는 표현을 찾지 못했습니다. AI 작성 여부나 글의 품질을 보증하는 결과는 아닙니다.';
 if(!findings.length)return;
 const preview=document.createElement('div');preview.className='style-check-preview';preview.setAttribute('aria-label','문제 표현을 강조한 원문');let cursor=0;
 for(const item of findings){preview.append(document.createTextNode(input.value.slice(cursor,item.start)));const mark=document.createElement('mark');mark.textContent=input.value.slice(item.start,item.end);preview.append(mark);cursor=item.end;}
 preview.append(document.createTextNode(input.value.slice(cursor)));results.append(preview);
 const list=document.createElement('ol');list.className='style-check-findings';
 // Each edit targets a single occurrence, including repeated phrases.
 const reviewedText=input.value;
 for(const [index,item] of findings.slice(0,100).entries()){
  const row=document.createElement('li'),title=document.createElement('h3'),reason=document.createElement('p'),example=document.createElement('p');
  title.textContent=`${item.phrase} · ${item.label}`;reason.textContent=item.reason;example.textContent=`수정 예시: ${item.example}`;row.append(title,reason,example);
  const context=document.createElement('p');context.className='muted';context.textContent=`…${reviewedText.slice(Math.max(0,item.start-35),Math.min(reviewedText.length,item.end+35))}…`;row.append(context);
  const controls=document.createElement('div');controls.className='style-edit-controls';
  const label=document.createElement('label'),replacement=document.createElement('input'),apply=document.createElement('button');
  replacement.id=`styleReplacement${index}`;replacement.type='text';replacement.maxLength=MAX_STYLE_LENGTH;replacement.value=item.replacement??'';replacement.placeholder='문맥에 맞는 수정안을 직접 입력하세요';
  label.htmlFor=replacement.id;label.textContent=`${index+1}번 표현의 수정안`;apply.type='button';apply.textContent='이 표현만 적용';apply.disabled=!replacement.value.trim();
  replacement.addEventListener('input',()=>{apply.disabled=!replacement.value.trim()||replacement.value===item.phrase;});
  apply.onclick=()=>{try{if(input.value!==reviewedText)throw new Error('글이 변경됐습니다. 다시 점검해 주세요.');const next=applyStyleEdit(input.value,item,replacement.value);history.set(next);input.value=next;sync();render();status.textContent='선택한 표현 1곳을 수정했습니다. '+status.textContent;undo.focus();}catch(error){status.textContent=error.message;}};
  controls.append(label,replacement,apply);row.append(controls);list.append(row);
 }
 results.append(list);
 if(findings.length>100){const note=document.createElement('p');note.textContent='편집 목록은 앞의 100곳부터 보여줍니다. 수정 후 다시 점검하면 나머지도 확인할 수 있습니다.';results.append(note);}
}
