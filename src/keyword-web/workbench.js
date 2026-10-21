const ORDERS = ['AB','BA','ABC','ACB','BAC','BCA','CAB','CBA'];
export function buildCombinations(groups, orders, { space = true, prefix = '', suffix = '', limit = 1000 } = {}) {
  const values = Object.fromEntries(['A','B','C'].map(key => [key, [...new Set(String(groups[key] ?? '').split(/\r?\n/).map(value => value.trim()).filter(Boolean))]]));
  const selected = [...new Set(orders)].filter(order => ORDERS.includes(order));
  const missing = selected.filter(order => [...order].some(key => !values[key].length));
  const output = new Set(); let truncated = false;
  for (const order of selected.filter(value => !missing.includes(value))) {
    const visit = (index, pieces) => {
      if (truncated) return;
      if (index === order.length) {
        const text = [prefix.trim(), ...pieces, suffix.trim()].filter(Boolean).join(space ? ' ' : '');
        if (!output.has(text) && output.size >= limit) { truncated = true; return; }
        output.add(text); return;
      }
      for (const value of values[order[index]]) { visit(index + 1, [...pieces, value]); if (truncated) break; }
    }; visit(0, []); if (truncated) break;
  }
  return { items: [...output], missing, truncated, selected };
}
export function normalizeDraft(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('조합 설정 형식이 올바르지 않습니다.');
  const result = {};
  for (const key of ['A','B','C','prefix','suffix']) { const value = input[key] ?? ''; if (typeof value !== 'string' || value.length > 30000) throw new Error('단어 그룹은 각각 30,000자 이하여야 합니다.'); if (['prefix','suffix'].includes(key) && value.length > 100) throw new Error('접두어와 접미어는 100자 이하여야 합니다.'); if (['A','B','C'].includes(key) && value.split(/\r?\n/).some(line => line.trim().length > 100)) throw new Error('한 단어는 100자 이하여야 합니다.'); result[key] = value; }
  result.space = input.space !== false;
  result.orders = Array.isArray(input.orders) ? [...new Set(input.orders.filter(order => ORDERS.includes(order)))] : ['AB'];
  return result;
}
export function combinationCsv(items) {
  const quote = value => { let text = String(value); if (/^[\s]*[=+\-@]/.test(text)) text = "'" + text; return '"' + text.replace(/"/g, '""') + '"'; };
  return '\uFEFF키워드\r\n' + items.map(quote).join('\r\n');
}

if (typeof document !== 'undefined') initializeWorkbench();
function initializeWorkbench() {
  const $ = selector => document.querySelector(selector);
  const section = $('#combine'); if (!section || !$('#batchKeywords')) return;
  const storageKey = 'keyword-on-combination-workbench-v1';
  const notice = document.createElement('p'); notice.className = 'muted'; notice.id = 'workbenchNotice'; notice.setAttribute('role','status');
  const settings = document.createElement('div'); settings.className = 'card'; settings.style.marginTop = '20px';
  settings.innerHTML = '<h2>조합 순서와 공통 단어</h2><div class="actions" id="combinationOrders" style="justify-content:flex-start;gap:16px;flex-wrap:wrap"></div><div class="combine-grid" style="margin-top:16px"><label>공통 접두어 · 선택<input id="combinationPrefix" maxlength="100" placeholder="예: 추천"></label><label>공통 접미어 · 선택<input id="combinationSuffix" maxlength="100" placeholder="예: 후기"></label></div><p class="muted">A=첫 번째, B=두 번째, C=세 번째 그룹. 필요한 그룹이 비어 있는 순서는 생성하지 않고 안내합니다.</p>';
  section.querySelector('.card').after(settings);
  for (const order of ORDERS) { const label = document.createElement('label'), box = document.createElement('input'); box.type='checkbox'; box.value=order; box.checked=order==='AB'; label.append(box, document.createTextNode(' '+order.split('').join(' → '))); $('#combinationOrders').append(label); }
  const presetsPanel = document.createElement('div'); presetsPanel.className='card'; presetsPanel.style.marginTop='20px';
  presetsPanel.innerHTML='<h2>내 조합 세트</h2><p class="muted">단어와 순서를 이 브라우저에 저장합니다. API 키는 포함하지 않습니다.</p><div class="actions" style="flex-wrap:wrap;justify-content:flex-start;gap:8px"><input id="combinationPresetName" maxlength="60" placeholder="세트 이름" aria-label="조합 세트 이름"><button id="saveCombinationPreset" class="secondary">현재 세트 저장</button><select id="combinationPresetList" aria-label="저장한 조합 세트"></select><button id="loadCombinationPreset" class="secondary">불러오기</button><button id="deleteCombinationPreset" class="secondary">삭제</button><button id="backupCombinationPresets" class="secondary">세트 JSON 백업</button><label class="file-button">JSON 복원<input id="restoreCombinationPresets" type="file" accept=".json,application/json"></label></div>';
  settings.after(presetsPanel); presetsPanel.after(notice);
  const controls = document.createElement('div'); controls.className='actions'; controls.style.cssText='justify-content:flex-start;gap:8px;flex-wrap:wrap;margin-top:12px';
  controls.innerHTML='<button id="copyCombinationComma" class="secondary">쉼표로 복사</button><button id="downloadCombinationTxt" class="secondary">TXT 저장</button><button id="downloadCombinationCsv" class="secondary">CSV 저장</button><button id="sendCombinationBatch" class="secondary">대량 분석 칸으로 보내기</button><button id="sendCombinationFirst20" class="secondary" hidden>처음 20개만 선택해 보내기</button>';
  $('#combineResult').after(controls);
  let presets = [];
  const say = message => { notice.textContent=message; };
  const draft = () => normalizeDraft({ A:$('#combineA').value,B:$('#combineB').value,C:$('#combineC').value,space:$('#combineSpace').checked,prefix:$('#combinationPrefix').value,suffix:$('#combinationSuffix').value,orders:[...$('#combinationOrders').querySelectorAll('input:checked')].map(box=>box.value) });
  function apply(value) { const data=normalizeDraft(value); for(const key of ['A','B','C']) $('#combine'+key).value=data[key]; $('#combineSpace').checked=data.space;$('#combinationPrefix').value=data.prefix;$('#combinationSuffix').value=data.suffix;$('#combinationOrders').querySelectorAll('input').forEach(box=>box.checked=data.orders.includes(box.value)); }
  function persist() { try { localStorage.setItem(storageKey,JSON.stringify({draft:draft(),presets})); } catch { say('브라우저 저장 공간이 부족하거나 차단되어 저장하지 못했습니다. JSON 백업을 이용해 주세요.'); } }
  function renderPresets() { const select=$('#combinationPresetList'); select.replaceChildren(); const empty=document.createElement('option');empty.value='';empty.textContent='저장한 세트 선택';select.append(empty);for(const item of presets){const option=document.createElement('option');option.value=item.id;option.textContent=item.name;select.append(option);} }
  try { const saved=JSON.parse(localStorage.getItem(storageKey)||'null');if(saved){apply(saved.draft);presets=validatePresets(saved.presets??[]);} } catch { say('저장된 조합 설정을 읽지 못했습니다. 원본 저장값은 보존하고 기본 화면으로 시작했습니다.'); }
  renderPresets();
  for (const element of [$('#combineA'),$('#combineB'),$('#combineC'),$('#combineSpace'),$('#combinationPrefix'),$('#combinationSuffix'),...$('#combinationOrders').querySelectorAll('input')]) element.addEventListener('input',persist);
  $('#generateCombinations').onclick=()=>{let data;try{data=draft();}catch(error){return say(error.message);}const result=buildCombinations(data,data.orders,data);$('#combineResult').value=result.items.join('\n');$('#combineCount').textContent=result.items.length;$('#sendCombinationFirst20').hidden=true;persist();say([`${result.items.length}개 조합을 만들었습니다.`,!result.selected.length?'조합 순서를 하나 이상 선택하세요.':'',result.missing.length?`필수 그룹이 비어 있어 제외한 순서: ${result.missing.join(', ')}.`:'',result.truncated?'전체 후보가 1,000개를 넘어 처음 1,000개만 생성했습니다. 그룹이나 순서를 줄여 주세요.':''].filter(Boolean).join(' '));};
  const items = () => $('#combineResult').value.split('\n').filter(Boolean);
  async function copy(separator) { const values=items();if(!values.length)return say('먼저 조합을 만들어 주세요.');try{await navigator.clipboard.writeText(values.join(separator));say(`${values.length}개 조합을 복사했습니다.`);}catch{$('#combineResult').focus();$('#combineResult').select();say('자동 복사가 제한되었습니다. 선택된 줄바꿈 결과를 Ctrl+C로 복사해 주세요.');} }
  $('#copyCombinations').onclick=()=>copy('\n');$('#copyCombinationComma').onclick=()=>copy(', ');
  $('#downloadCombinationTxt').onclick=()=>{if(!items().length)return say('먼저 조합을 만들어 주세요.');download(items().join('\r\n'),'키워드_조합.txt','text/plain;charset=utf-8');};
  $('#downloadCombinationCsv').onclick=()=>{if(!items().length)return say('먼저 조합을 만들어 주세요.');download(combinationCsv(items()),'키워드_조합.csv','text/csv;charset=utf-8');};
  function sendBatch(values){$('#batchKeywords').value=values.join('\n');$('#batchKeywords').closest('details').open=true;location.hash='analysis';$('#batchKeywords').focus();say(`${values.length}개를 대량 분석 칸으로 보냈습니다. API 조회는 시작하지 않았습니다.`);}
  $('#sendCombinationBatch').onclick=()=>{const values=items();if(!values.length)return say('먼저 조합을 만들어 주세요.');if(values.length>20){$('#sendCombinationFirst20').hidden=false;return say(`현재 ${values.length}개입니다. 대량 분석 한도는 20개입니다. 결과를 줄이거나 '처음 20개만 선택해 보내기'를 눌러 명시적으로 선택하세요.`);}sendBatch(values);};
  $('#sendCombinationFirst20').onclick=()=>sendBatch(items().slice(0,20));
  $('#saveCombinationPreset').onclick=()=>{const name=$('#combinationPresetName').value.trim();if(!name)return say('세트 이름을 입력하세요.');if(presets.some(item=>item.name===name))return say('같은 이름의 세트가 있습니다. 다른 이름으로 저장하거나 기존 세트를 삭제해 주세요.');if(presets.length>=30)return say('세트는 최대 30개입니다. 필요 없는 세트를 삭제해 주세요.');let current;try{current=draft();}catch(error){return say(error.message);}presets.push({id:crypto.randomUUID(),name,draft:current});persist();renderPresets();say(`세트 '${name}'을 저장했습니다.`);};
  $('#loadCombinationPreset').onclick=()=>{const item=presets.find(value=>value.id===$('#combinationPresetList').value);if(!item)return say('불러올 세트를 선택하세요.');apply(item.draft);persist();say(`세트 '${item.name}'을 불러왔습니다. 조합 만들기를 누르면 결과가 갱신됩니다.`);};
  $('#deleteCombinationPreset').onclick=()=>{const id=$('#combinationPresetList').value;if(!id)return say('삭제할 세트를 선택하세요.');presets=presets.filter(item=>item.id!==id);persist();renderPresets();say('선택한 세트를 삭제했습니다.');};
  $('#backupCombinationPresets').onclick=()=>{try{download(JSON.stringify({version:1,presets,draft:draft()},null,2),'키워드_조합세트.json','application/json;charset=utf-8');}catch(error){say(error.message);}};
  $('#restoreCombinationPresets').onchange=async event=>{const file=event.target.files?.[0];if(!file)return;try{if(file.size>524288)throw new Error('복원 파일은 512KB 이하여야 합니다.');const data=JSON.parse(await file.text());if(data.version!==1)throw new Error('지원하지 않는 조합 백업 형식입니다.');const incoming=validatePresets(data.presets);const restored=normalizeDraft(data.draft);if(!confirm('현재 세트와 단어 입력값을 복원 파일 내용으로 교체할까요? 먼저 JSON 백업으로 보관할 수 있습니다.'))return;presets=incoming;apply(restored);persist();renderPresets();say(`${presets.length}개 세트와 단어 입력값을 복원했습니다.`);}catch(error){say('복원 실패: '+error.message);}finally{event.target.value='';}};
}
export function validatePresets(items) {
  if(!Array.isArray(items)||items.length>30)throw new Error('조합 세트는 최대 30개여야 합니다.');
  const ids = new Set(), names = new Set();
  return items.map((item,index)=>{if(!item||typeof item.name!=='string'||!item.name.trim()||item.name.length>60)throw new Error('세트 이름을 확인해 주세요.');const id=String(item.id??index).slice(0,100),name=item.name.trim();if(ids.has(id)||names.has(name))throw new Error('중복된 조합 세트가 있습니다.');ids.add(id);names.add(name);return {id,name,draft:normalizeDraft(item.draft)};});
}
function download(content,name,type) {const blob=new Blob([content],{type}),link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);}
