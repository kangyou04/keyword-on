// Only public aggregate fields may leave the local collector for deployment.
export function publicAdvisorSnapshot(advisor) {
  const fields=['keyword','rank','topic','gender','genderLabel','age','ageLabel','period','changeText','rankChange','share','ratio','shareUnit','kind','metricLabel','sourceUrl'];
  return {version:1,source:'NAVER Creator Advisor',capturedAt:advisor.capturedAt||null,period:advisor.period||'',rows:(advisor.rows||[]).slice(0,1000).map(row=>Object.fromEntries(fields.filter(name=>row[name]!==undefined).map(name=>[name,row[name]]))),stale:true,message:'공개 준비 시 저장한 자료입니다. 자동 갱신 연결 전입니다.'};
}
