const settings = document.querySelector('#settings');
const gate = document.createElement('section');
gate.id = 'adminGate'; gate.className = 'card';
gate.innerHTML = '<h1>관리자 로그인</h1><p>관리자 비밀번호는 이 컴퓨터의 <code>data/keyword/admin-password.txt</code> 파일에 있습니다.</p><form id="adminLogin" autocomplete="off"><label>관리자 비밀번호<input id="adminPassword" type="password" autocomplete="off" readonly required></label><button>로그인</button></form><p id="adminMessage" role="status"></p>';
settings.prepend(gate);
const passwordInput = gate.querySelector('#adminPassword');
function clearPassword() { passwordInput.value = ''; passwordInput.readOnly = true; }
passwordInput.addEventListener('focus', () => { passwordInput.readOnly = false; });
passwordInput.addEventListener('blur', () => { if (!passwordInput.value) passwordInput.readOnly = true; });
window.addEventListener('hashchange', clearPassword);
window.addEventListener('pageshow', clearPassword);
window.addEventListener('pagehide', clearPassword);
const controls = document.createElement('div'); controls.id = 'adminControls'; controls.className = 'card';
controls.innerHTML = '<button id="adminLogout" type="button" class="secondary">관리자 로그아웃</button><h2>API 호출 보호</h2><p>새 조회: IP 기준 분당 10건 · 하루 100건. 같은 조건의 캐시 조회는 제외합니다.</p><div id="adminUsage"></div>';
settings.append(controls);
async function call(path, body) { const response = await fetch('/api/admin/' + path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); const data = await response.json(); if (!response.ok) throw new Error(data.message || '관리자 인증을 확인하세요.'); return data; }
async function refresh() { try { const data = await call('session'); document.body.classList.toggle('public-deployment', data.publicDeployment === true); if(data.publicDeployment){ gate.querySelector('p').textContent='운영자 전용 비공개 접수함입니다. Vercel에 저장한 24자 이상 관리자 비밀번호로 로그인하세요.'; gate.querySelector('input').minLength=24; controls.querySelector('p').textContent='새 조회: IP 기준 분당 5건 · 하루 30건. 같은 조건의 캐시는 API를 다시 호출하지 않습니다.'; } window.dispatchEvent(new CustomEvent('keyword-admin-change',{detail:data.authenticated})); document.body.classList.toggle('admin-locked', !data.authenticated); if (data.authenticated) { const usage = await call('usage'); document.querySelector('#adminUsage').textContent = Object.entries(usage.budgets).map(([kind,limits]) => `${{searchad:'검색광고',blog:'블로그 검색',trend:'검색 추이'}[kind]}: 오늘 ${usage.daily[kind]||0}/${limits[0]} · 이번 달 ${usage.monthly[kind]||0}/${limits[1]}`).join(' / ') + ' (이 서버에서 보호 기능 적용 후 예약한 호출 수)'; } } catch { document.body.classList.add('admin-locked'); } }
document.querySelector('#adminLogin').onsubmit = async event => { event.preventDefault(); const input = document.querySelector('#adminPassword'); try { await call('login', { password: input.value }); clearPassword(); document.querySelector('#adminMessage').textContent = ''; await refresh(); } catch(error) { clearPassword(); document.querySelector('#adminMessage').textContent = error.message; } };
document.querySelector('#adminLogout').onclick = async () => { await call('logout', {}); await refresh(); };
window.addEventListener('hashchange', refresh); setInterval(refresh,60000); refresh();
