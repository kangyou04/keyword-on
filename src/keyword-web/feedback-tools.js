const header = document.querySelector('.topbar');
const open = document.createElement('button'); open.type = 'button'; open.className = 'secondary feedback-open'; open.textContent = '개선 제안 · 오류 신고'; header.append(open);
const dialog = document.createElement('dialog'); dialog.className = 'feedback-dialog'; dialog.setAttribute('aria-labelledby','feedbackTitle');
dialog.innerHTML = '<form id="feedbackForm"><div class="section-heading"><h2 id="feedbackTitle">개선 제안 · 오류 신고</h2><button type="button" class="secondary" data-close>닫기</button></div><p>작성한 글은 공개되지 않으며 관리자만 확인합니다. 비밀번호·API 키 등 민감한 정보는 적지 마세요.</p><label>유형<select name="category"><option>개선 제안</option><option>오류 신고</option><option>기타 문의</option></select></label><label>제목<input name="title" maxlength="100" required></label><label>내용<textarea name="message" rows="6" minlength="5" maxlength="3000" required placeholder="어떤 화면에서 무엇을 하셨는지 알려주세요."></textarea></label><p role="status" class="feedback-status"></p><button type="submit">비공개로 접수하기</button></form>';
document.body.append(dialog); open.onclick = () => dialog.showModal(); dialog.querySelector('[data-close]').onclick = () => dialog.close();
dialog.querySelector('form').onsubmit = async event => {
  event.preventDefault(); const form = event.target, button = form.querySelector('[type=submit]'), status = form.querySelector('[role=status]'); button.disabled = true;
  try { const response = await fetch('/api/feedback', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(Object.fromEntries(new FormData(form))) }); const data = await response.json(); if (!response.ok) throw new Error(data.message); form.reset(); status.textContent = `${data.message} 접수번호: ${data.id.slice(0,8)}`; }
  catch(error) { status.textContent = error.message || '접수하지 못했습니다. 잠시 후 다시 시도해 주세요.'; }
  finally { button.disabled = false; }
};
const admin = document.createElement('section'); admin.className = 'card'; admin.id = 'feedbackAdmin'; admin.hidden = true;
const heading = document.createElement('h2'); heading.textContent = '비공개 접수함'; admin.append(heading);
const refresh = document.createElement('button'); refresh.type = 'button'; refresh.className = 'secondary'; refresh.textContent = '접수함 새로고침'; admin.append(refresh);
const list = document.createElement('div'); admin.append(list); document.querySelector('#settings').append(admin);
async function load() {
  if (location.hash !== '#settings') { admin.hidden = true; return; }
  try { const response = await fetch('/api/feedback'); if (!response.ok) { admin.hidden = true; list.replaceChildren(); return; } const data = await response.json(); admin.hidden = false; list.replaceChildren();
    for (const item of data.items || []) { const details = document.createElement('details'), summary = document.createElement('summary'), body = document.createElement('p'); summary.textContent = `${item.category} · ${item.title} · ${new Date(item.createdAt).toLocaleString('ko-KR')}`; body.textContent = item.message; body.style.whiteSpace = 'pre-wrap'; details.append(summary,body); list.append(details); }
    if (!data.items?.length) list.textContent = '아직 접수된 글이 없습니다.';
  } catch { admin.hidden = true; list.replaceChildren(); }
}
refresh.onclick = load; window.addEventListener('hashchange',load); window.addEventListener('keyword-admin-change',event=>{if(event.detail)load();else{admin.hidden=true;list.replaceChildren();}}); document.querySelector('#adminLogout')?.addEventListener('click',()=>{admin.hidden=true;list.replaceChildren();}); load();
