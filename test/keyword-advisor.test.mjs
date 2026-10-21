import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { publicAdvisorSnapshot } from '../src/keyword-public-snapshot.mjs';

// Browser UI module keeps its CSV/JSON parser side-effect free. Exercise the parser
// block alone so no DOM, local storage or external requests enter data validation.
const source=readFileSync(new URL('../src/keyword-web/advisor-tools.js',import.meta.url),'utf8');
const start=source.indexOf('function parseCsv('),end=source.indexOf("$('#advisorCsv').addEventListener",start);
const functions=new Function(source.slice(start,end)+';return {readInput,normalizeServerSnapshot};')();
const parse=functions.readInput;
const documentOf=rows=>JSON.stringify({version:1,source:'NAVER Creator Advisor',period:'2026-10-20',capturedAt:'2026-10-21T04:00:00Z',rows});

test('advisor captured JSON preserves cohort, period and rank change without search-volume conversion',()=>{
  const result=parse(documentOf([{keyword:'맛집',rank:1,topic:'맛집',gender:'여성',age:'30-34',changeText:'NEW'}]));
  assert.deepEqual(result.rows[0],{keyword:'맛집',rank:1,topic:'맛집',gender:'여성',age:'30-34',changeText:'NEW',period:'2026-10-20',source:'NAVER Creator Advisor',share:''});
  assert.equal(result.capturedAt,'2026-10-21T04:00:00Z');
  assert.equal('totalSearch' in result.rows[0],false);
});
test('advisor CSV and pasted TSV retain quoted commas and blank unknown metadata',()=>{
  assert.equal(parse('순위,키워드,출처\n1,"커피, 디저트",네이버').rows[0].keyword,'커피, 디저트');
  const row=parse('순위\t키워드\t주제\n2\t카페\t맛집').rows[0];
  assert.equal(row.topic,'맛집');assert.equal(row.period,'');assert.equal(row.share,'');
});
test('advisor rejects invalid ranks, malformed tables, oversized metadata and payloads',()=>{
  for(const rank of [0,-1,1.5,true])assert.throws(()=>parse(documentOf([{keyword:'오류',rank}])));
  assert.throws(()=>parse('순위,키워드\n1,"닫히지 않음'));
  assert.throws(()=>parse(documentOf([{keyword:'오류',rank:1,topic:'x'.repeat(201)}])));
  assert.throws(()=>parse('x'.repeat(512*1024+1)),/512KB/);
  assert.throws(()=>parse(documentOf(Array.from({length:1001},(_,i)=>({keyword:'키워드'+i,rank:i+1})))),/1,000/);
});

test('live collector snapshot numeric share and demographic codes normalize for UI without losing ratio',()=>{
  // Representative shape from data/keyword/advisor-live.json; no authentication data.
  const raw={version:1,sourceMode:'server',source:'NAVER Creator Advisor',capturedAt:'2026-10-21T06:31:38.045Z',period:'2026-10-20',rows:[{keyword:'한정선',rank:1,rankChange:3,ratio:0.0008316691576349978,kind:'category',topic:'맛집',period:'2026-10-20',share:0.08316691576349977,shareUnit:'% (원본 ratio × 100)',changeText:'↑3'},{keyword:'관심어',rank:2,rankChange:null,ratio:0.0005,kind:'demo',age:'05',ageLabel:'30-34세',gender:'f',genderLabel:'여자',share:0.05}]};
  const mapped=functions.normalizeServerSnapshot(raw);
  assert.equal(mapped.rows[0].share,'0.08316691576349977%');
  assert.equal(mapped.rows[0].ratio,raw.rows[0].ratio);
  const parsed=parse(JSON.stringify(mapped));
  assert.equal(parsed.rows[1].gender,'여자');assert.equal(parsed.rows[1].age,'30-34세');assert.equal(parsed.rows[1].changeText,'신규');assert.equal(parsed.rows[1].share,'0.05%');
});

const groupingStart=source.indexOf('const advisorTopics='),groupingEnd=source.indexOf('function populateFilters()',groupingStart);
const grouping=new Function("const trendMode='all';"+source.slice(groupingStart,groupingEnd)+';return {advisorTopics,groupAdvisorRows};')();
test('advisor groups keep cohort ranks separate and cap each group at 30 in rank order',()=>{
  const rows=Array.from({length:35},(_,i)=>({keyword:'topic'+i,topic:'맛집',rank:35-i,period:'2026-10-20'}));
  rows.push({keyword:'reader',gender:'여자',age:'30-34세',rank:1,period:'2026-10-20'});
  const groups=grouping.groupAdvisorRows(rows);
  assert.equal(groups.length,2);assert.equal(groups[0].topic,'맛집');assert.equal(groups[0].rows.length,30);
  assert.deepEqual(groups[0].rows.map(row=>row.rank),Array.from({length:30},(_,i)=>i+1));
  assert.equal(groups[1].rows.length,1);assert.equal(groups[1].age,'30-34세');
  assert.equal(grouping.advisorTopics.length,32);assert.ok(grouping.advisorTopics.includes('스포츠'));
});

const modeStart=source.indexOf('function advisorChange('),modeEnd=source.indexOf('function overviewAdvisorRows(',modeStart);
const modes=new Function(source.slice(modeStart,modeEnd)+';return {filterAdvisorMode};')();
test('advisor rising and new filters exclude unknown values and rank rising by gain',()=>{
  const rows=[{rank:1,changeText:'new'},{rank:2,changeText:'↑3'},{rank:3,changeText:'↑46'},{rank:4,changeText:'↓2'},{rank:5,changeText:'-'},{rank:6,changeText:''},{rank:7,changeText:'신규'}];
  assert.deepEqual(modes.filterAdvisorMode(rows,'rising').map(row=>row.rank),[3,2]);
  assert.deepEqual(modes.filterAdvisorMode(rows,'new').map(row=>row.rank),[1,7]);
  assert.equal(modes.filterAdvisorMode(rows,'all').length,7);
});

test('public deployment preserves the UI snapshot contract and rising/new classifications without private fields',()=>{
  const raw={version:1,capturedAt:'2026-10-21T09:12:28.165Z',period:'2026-10-20',cookie:'private',rows:[{keyword:'상승',rank:1,rankChange:12,topic:'맛집',share:0.3,cookie:'private'},{keyword:'신규',rank:2,rankChange:null,topic:'맛집',share:0.2,token:'private'}]};
  const snapshot=publicAdvisorSnapshot(raw),parsed=parse(JSON.stringify(functions.normalizeServerSnapshot(snapshot)));
  assert.equal(snapshot.version,1);assert.equal(parsed.capturedAt,raw.capturedAt);assert.equal(parsed.period,raw.period);
  assert.equal(modes.filterAdvisorMode(parsed.rows,'rising')[0].keyword,'상승');assert.equal(modes.filterAdvisorMode(parsed.rows,'new')[0].keyword,'신규');assert.equal(modes.filterAdvisorMode(parsed.rows,'recommended').length,1);
  assert.equal(parsed.rows[0].share,'0.3%');assert.equal(JSON.stringify(snapshot).includes('private'),false);
});
