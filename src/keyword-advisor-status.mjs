import {advisorPeriod} from './keyword-advisor-cloud.mjs';
import {demoIsCurrent} from './keyword-advisor-demo.mjs';
export const advisorFailureCodes=['LOGIN_REQUIRED','SOURCE_UNAVAILABLE','INVALID_DATA','UPLOAD_FAILED','CONFIGURATION_ERROR','RUNNER_FAILED'];
export function classifyAdvisorFailure(error,stage='collect'){
 const message=String(error?.message||'');
 return /configured|credential/i.test(message)?'CONFIGURATION_ERROR':/session|로그인|interactive login|verification|세션/i.test(message)?'LOGIN_REQUIRED':stage==='upload'?'UPLOAD_FAILED':/형식|주제|집계일|순위|비율|중복|자료가 준비/i.test(message)?'INVALID_DATA':'SOURCE_UNAVAILABLE';
}
export async function recordAdvisorEvent(db,event,now=Date.now()){
 if(!['started','skipped','failed','succeeded'].includes(event?.state)||event.runId!==undefined&&!/^\d{1,20}$/.test(event.runId)||event.state==='failed'&&!advisorFailureCodes.includes(event.code))throw Error('수집 상태 형식을 확인해 주세요.');
 const current=await db.get('advisor-monitor')||{},time=new Date(now).toISOString();
 if(event.code==='RUNNER_FAILED'&&current.state==='failed'&&current.runId===event.runId)return current;
 const value={...current,state:event.state,lastCheckedAt:time,runId:event.runId||current.runId||null};
 if(event.state==='started'){value.lastAttemptAt=time;value.errorCode=null;}
 if(event.state==='failed'){value.lastFailureAt=time;value.errorCode=event.code;}
 if(event.state==='skipped')value.errorCode=null;
 if(event.state==='succeeded'){value.lastSuccessAt=time;value.errorCode=null;}
 await db.set('advisor-monitor',value,7776000);return value;
}
export function advisorMonitorView(monitor={},snapshot={},now=Date.now()){
 const expectedPeriod=advisorPeriod(now),fresh=snapshot.period===expectedPeriod&&snapshot.coverage?.collected===32;
 let state=monitor.state||'unknown';if(state==='started'&&now-Date.parse(monitor.lastAttemptAt)>10*60000)state='interrupted';
 const messages={LOGIN_REQUIRED:'네이버 세션 만료·추가 인증 또는 접속 차단입니다. 전용 Chrome 로그인 후 연결을 갱신해 주세요.',SOURCE_UNAVAILABLE:'네이버 요청에 실패했습니다. 이전 정상 자료를 유지합니다.',INVALID_DATA:'주제 누락·집계일 또는 응답 형식 문제로 갱신을 중단했습니다.',UPLOAD_FAILED:'수집 자료를 저장하지 못했습니다. 이전 정상 자료를 유지합니다.',CONFIGURATION_ERROR:'클라우드 수집 인증 설정을 확인해 주세요.',RUNNER_FAILED:'클라우드 실행이 중단됐습니다. 실행 기록을 확인해 주세요.'};
 let label=state==='failed'?(monitor.errorCode==='LOGIN_REQUIRED'?'로그인 재확인 필요':'수집 실패'):state==='started'?'수집 중':state==='interrupted'?'실행 중단·시간 초과':fresh?(state==='skipped'?'정상 · 최신 자료 확인':'정상 갱신'):'갱신 지연·확인 필요';
 return {demographics:{period:snapshot.demographics?.period||null,lastSuccessAt:snapshot.demographics?.capturedAt||null,groups:snapshot.demographics?.coverage?.collected||0,rows:snapshot.demographics?.rows?.length||0,fresh:demoIsCurrent(snapshot.demographics,expectedPeriod)&&!snapshot.demographicsError,message:snapshot.demographicsError?'성별·연령별 수집 실패 · 이전 자료 유지':demoIsCurrent(snapshot.demographics,expectedPeriod)?'성별·연령별 정상 갱신':'성별·연령별 갱신 대기'},main:{period:snapshot.main?.period||null,lastSuccessAt:snapshot.main?.capturedAt||null,rows:snapshot.main?.contents?.length||0,fresh:snapshot.main?.period===expectedPeriod&&!snapshot.mainError,message:snapshot.mainError?'메인 유입 수집 실패 · 이전 자료 유지':snapshot.main?.period===expectedPeriod?'메인 유입 정상 갱신':'메인 유입 갱신 대기'},state,label,fresh,message:state==='failed'?messages[monitor.errorCode]:state==='interrupted'?'10분 이상 완료 보고가 없습니다. 기존 자료를 보존하고 있습니다.':state==='skipped'&&fresh?'최신 전체 자료가 있어 추가 수집을 생략했습니다. 로그인 유효성을 새로 검사한 것은 아닙니다.':fresh?'최신 대상 집계일의 32개 주제가 반영됐습니다.':'최신 대상 집계일의 전체 자료가 아직 반영되지 않았습니다.',lastAttemptAt:monitor.lastAttemptAt||null,lastCheckedAt:monitor.lastCheckedAt||null,lastSuccessAt:monitor.lastSuccessAt||snapshot.capturedAt||null,lastFailureAt:monitor.lastFailureAt||null,errorCode:monitor.errorCode||null,period:snapshot.period||null,expectedPeriod,topics:snapshot.coverage?.collected||0,rows:snapshot.rows?.length||0,runId:monitor.runId||null,schedule:'매일 06:17~20:17, 2시간 간격 확인 (한국 시간 · 예약 실행 지연 가능 · 최신 자료는 수집 생략)'};
}
