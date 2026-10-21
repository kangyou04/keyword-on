// Local clipboard table import; preview never stores history or calls an external API.
function initPasteTools() {
  for (const page of ['home', 'saved']) {
    const card = document.createElement('details');
    card.className = 'card batch';
    card.innerHTML = '<summary>엑셀·사이트 표 붙여넣기</summary><p class="muted">첫 줄의 키워드·검색량 열 이름까지 복사해 붙여넣으세요. 쉼표 CSV와 엑셀 탭 구분 표를 지원합니다. 미리보기는 저장하지 않습니다.</p><textarea aria-label="붙여넣을 키워드 표" placeholder="키워드&#9;PC 검색량&#9;모바일 검색량"></textarea><div class="actions"><button type="button" class="secondary preview-table">미리보기</button><button type="button" class="save-table" disabled>이 표 저장</button></div><div class="paste-status muted" role="status"></div><div class="table-wrap paste-preview"></div>';
    const anchor = document.querySelector(`#${page} .import-panel`);
    if (!anchor) continue;
    anchor.after(card);
    const input = card.querySelector('textarea'), preview = card.querySelector('.preview-table'), save = card.querySelector('.save-table');
    const message = card.querySelector('.paste-status'), table = card.querySelector('.paste-preview');
    let approvedText = '', revision = 0;
    input.addEventListener('input', () => { revision++; approvedText = ''; save.disabled = true; table.replaceChildren(); message.textContent = ''; });
    async function send(path, text) {
      const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ csv: text, filename: text.split(/\r?\n/)[0].includes('\t') ? '붙여넣은 표.tsv' : '붙여넣은 표.csv' }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || '표를 읽지 못했습니다.');
      return data;
    }
    preview.onclick = async () => {
      const text = input.value, currentRevision = revision;
      approvedText = ''; save.disabled = true;
      if (!text.trim()) { message.textContent = '먼저 열 이름과 데이터를 붙여넣으세요.'; return; }
      if (new TextEncoder().encode(text).length > 524288) { message.textContent = '표는 512KB 이하여야 합니다.'; return; }
      preview.disabled = true; message.textContent = '표를 확인하고 있습니다…';
      try {
        const data = await send('/api/import/preview', text);
        if (revision !== currentRevision) return;
        const element = document.createElement('table'), head = document.createElement('thead'), header = document.createElement('tr');
        ['키워드','PC 검색량','모바일 검색량','합계','문서 수'].forEach(label => { const th = document.createElement('th'); th.textContent = label; header.append(th); });
        head.append(header); element.append(head);
        const body = document.createElement('tbody');
        for (const row of data.rows) {
          const tr = document.createElement('tr');
          [row.keyword,row.pcSearch,row.mobileSearch,row.totalSearch,row.blogCount].forEach(value => { const td = document.createElement('td'); td.textContent = value === null || value === undefined ? '미조회' : String(value); tr.append(td); });
          body.append(tr);
        }
        element.append(body); table.replaceChildren(element);
        message.textContent = `총 ${data.rowCount}행 · 처음 ${data.rows.length}행 미리보기 · 아직 저장하지 않았습니다.${data.warnings.length ? ' '+data.warnings.join(' ') : ''}`;
        approvedText = text; save.disabled = false;
      } catch (error) { if (revision === currentRevision) message.textContent = error.message; }
      finally { preview.disabled = false; }
    };
    save.onclick = async () => {
      if (!approvedText || input.value !== approvedText) return;
      save.disabled = true; preview.disabled = true; input.disabled = true;
      try {
        const data = await send('/api/import', approvedText);
        message.textContent = `${data.rows.length}행을 저장했습니다. 외부 API를 호출하지 않았습니다.`;
        window.dispatchEvent(new CustomEvent('keyword-import', { detail: data }));
        approvedText = '';
      } catch (error) { message.textContent = error.message; save.disabled = false; }
      finally { preview.disabled = false; input.disabled = false; }
    };
  }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initPasteTools, { once: true });
else initPasteTools();
