// Present stored observations without turning absence into an indexing verdict.
export function exposureContext(post){
 const e=post.exposure||{},checked=!!e.checkedAt;
 const labels={found:'제목 검색 결과에서 확인',not_found:'이 검색어의 조회 범위에서 미확인',error:'확인 실패',unchecked:'아직 검사하지 않음',invalid:'주소 확인 필요'};
 return {label:labels[e.state]||'미확인',query:e.query||(checked?String(post.title||'').trim().slice(0,200):''),
  checkedAt:e.checkedAt||null,attemptedAt:e.attemptedAt||null,
  scope:checked?`네이버 블로그 검색 API 정확도순 · 최대 100개 중 ${Number.isInteger(e.examined)?e.examined+'개 대조':'대조 수 미기록'}`:'검사 완료 자료 없음',
  note:e.state==='not_found'?'검색 제외 판정이 아닙니다. 다른 검색어·검색 영역·시점에서는 유입될 수 있습니다.':e.state==='found'?'이 제목 검색의 API 결과에서 글 주소를 찾았습니다. 실제 검색 화면 순위와 다를 수 있습니다.':''};
}
export function rankDescription(data,screen){
 if(data.state==='found')return `${data.position}위 · ${screen?'조회한 네이버 블로그 화면':'검색 API 결과'} 기준`;
 return '이 검색어의 조회 범위에서 미확인 · 검색 제외 판정 아님';
}
