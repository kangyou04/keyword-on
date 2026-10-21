// Editorial triage only: these thresholds are local rules, not a validated SEO score.
export function keywordFit(row) {
  const volume=row.totalSearch, documents=row.blogCount;
  const valid=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
  if(!valid(volume))return {tone:'unknown',label:'판단 자료 부족',reason:'정확한 검색량이 없습니다. 미조회·범위 값은 0으로 계산하지 않습니다.'};
  if(volume<100)return {tone:'caution',label:'수요 적음',reason:`검색량 합계 ${volume.toLocaleString('ko-KR')}회로 자체 최소 기준 100회 미만입니다. 전문 주제라면 별도 검토하세요.`};
  if(!valid(documents)||documents===0)return {tone:'unknown',label:'경쟁 확인 필요',reason:'블로그 문서 수가 미조회이거나 0건입니다. 경쟁이 없다고 단정하지 않습니다.'};
  const ratio=volume/documents;
  if(ratio<0.01)return {tone:'caution',label:'경쟁 주의',reason:`검색량 ÷ 문서 수가 ${ratio.toFixed(6)}으로 자체 기준 0.01 미만입니다. 세부 키워드로 좁혀보세요. 문서 수는 실제 SEO 경쟁도의 대용 지표입니다.`};
  if(volume>=1000)return {tone:'good',label:'작성 검토 추천',reason:`검색량 ${volume.toLocaleString('ko-KR')}회 ≥ 1,000회, 검색량 ÷ 문서 수 ${ratio.toFixed(4)} ≥ 0.01입니다. 검색 의도와 상위 글을 확인한 뒤 작성하세요.`};
  return {tone:'neutral',label:'틈새 주제 검토',reason:'검색량이 100~999회이고 문서 대비 수요 비율이 0.01 이상입니다. 독자와 검색 의도에 맞는지 확인하세요.'};
}
export function trendFit(row) {
  const change=String(row.changeText||'').trim();
  if(/^(new|신규)$/i.test(change))return {tone:'neutral',label:'신규 주제 확인',reason:'신규 진입 키워드입니다. 일시적 관심일 수 있으므로 검색 의도·사실관계·검색량을 확인하세요.'};
  if(/^(?:↑|\+)\d+$/.test(change))return {tone:'good',label:'주제 발굴 추천',reason:'검색 유입 순위가 상승했습니다. 검색량·문서 경쟁은 미확인으로, 글쓰기 전 키워드 분석이 필요합니다.'};
  return {tone:'unknown',label:'추가 확인',reason:'순위만으로 글의 수익성이나 상위 노출 가능성을 판단할 수 없습니다. 키워드 분석에서 검색량·문서 수를 확인하세요.'};
}
export function compareKeywordFit(a,b) {
  const order={'작성 검토 추천':5,'틈새 주제 검토':4,'경쟁 주의':3,'수요 적음':2,'경쟁 확인 필요':1,'판단 자료 부족':0};
  const ratio=row=>typeof row.totalSearch==='number'&&Number.isFinite(row.totalSearch)&&typeof row.blogCount==='number'&&Number.isFinite(row.blogCount)&&row.blogCount>0?row.totalSearch/row.blogCount:-1;
  return order[keywordFit(b).label]-order[keywordFit(a).label] || ratio(b)-ratio(a) || (typeof b.totalSearch==='number'?b.totalSearch:-1)-(typeof a.totalSearch==='number'?a.totalSearch:-1) || String(a.keyword||'').localeCompare(String(b.keyword||''),'ko');
}
const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function fitBadge(fit){return `<details class="fit-detail"><summary class="fit-badge fit-${fit.tone}">${escape(fit.label)} ⓘ</summary><p>${escape(fit.reason)}</p></details>`;}
export const fitGuide='<details class="fit-guide"><summary>작성 상태 판단 기준</summary><p>자체 편집 참고 기준입니다. 검색량 100회 미만은 수요 적음, 검색량 ÷ 블로그 문서 수 0.01 미만은 경쟁 주의, 검색량 1,000회 이상·비율 0.01 이상은 작성 검토 추천입니다. 문서 수는 실제 SEO 난이도가 아니며 광고 경쟁도는 판단에 사용하지 않습니다. 검색량의 집계 기간과 문서 누적 기간은 다릅니다. 창작 트렌드는 순위 상승·신규 여부만으로 주제 후보를 표시합니다. 네이버 공식 등급·수익·상위 노출을 보장하지 않습니다.</p></details>';
