import test from 'node:test';
import assert from 'node:assert/strict';
import {checkStyle,applyStyleEdit,createStyleHistory} from '../src/keyword-web/style-check.js';
test('single occurrence changes, exact protected facts remain and undo restores',()=>{
 const text='“결정되어졌다” 2026년 10월 27일 3.5% API. 결정되어졌다. 결정되어졌다.';
 const finding=checkStyle(text)[0];const history=createStyleHistory(text);
 const edited=applyStyleEdit(text,finding,finding.replacement);history.set(edited);
 assert.equal(edited,'“결정되어졌다” 2026년 10월 27일 3.5% API. 결정됐다. 결정되어졌다.');
 assert.equal(history.undo(),text);assert.equal(history.canUndo,false);
});
test('stale or fabricated offsets and protected spans are rejected',()=>{
 const text='에 있어서';const finding=checkStyle(text)[0];
 assert.throws(()=>applyStyleEdit('가'+text,finding,'에서'),/변경/);
 assert.throws(()=>applyStyleEdit(text,{...finding,end:100},'에서'));
 assert.throws(()=>applyStyleEdit('“에 있어서”',{...finding,start:1,end:6},'에서'));
 assert.throws(()=>applyStyleEdit(text,finding,'가'.repeat(20001)),/20,000/);
});
test('prefilled inflections preserve endings, contextual findings never invent replacements',()=>{
 for(const [original,expected] of [['되어진다','된다'],['되어졌다','됐다'],['되어지는','되는'],['되어져','돼'],['되어질','될'],['보여집니다','보입니다'],['보여졌습니다','보였습니다'],['보여지는','보이는']]){
 const row=checkStyle(original)[0];assert.equal(applyStyleEdit(original,row,row.replacement),expected);
 }
 assert.equal(checkStyle('시사하는 바가 크다')[0].replacement,null);
});
test('history preserves manual changes and clear, bounded to 50 steps',()=>{
 const h=createStyleHistory('원문');h.set('수정');h.set('수정');h.set('');assert.equal(h.undo(),'수정');assert.equal(h.undo(),'원문');
 for(let n=0;n<60;n++)h.set(String(n));for(let n=0;n<50;n++)h.undo();assert.equal(h.canUndo,false);assert.equal(h.value,'9');
});
test('offline edit and review never call network',()=>{
 const previous=globalThis.fetch;let calls=0;globalThis.fetch=()=>{calls++;throw Error('network');};
 try{const text='에 있어서';const row=checkStyle(text)[0];applyStyleEdit(text,row,'에서');assert.equal(calls,0);}finally{globalThis.fetch=previous;}
});
test('ordinary news, personal, technical and formal samples avoid new-rule false positives',()=>{
 const samples=[
 '오늘은 닥터X 5화를 다시 봤다. 장면 두 개가 기억에 남았다. 사진 6장을 골랐다.',
 '분석을 수행합니다. 검토 결과에 따라 시행할 필요가 있습니다. 전문가들은 의견을 제시했습니다.',
 'API를 통해 결과를 받는다. GPU는 메모리 8GB를 사용한다. 오류가 발생할 수 있다.',
 '본질적으로 다른 문제다. 진정한 친구를 만났다. 그 사실을 기억한다.',
 '집에 있어서 쉬었다. 가방은 방에 있어서 가져왔다. 책상 위에 있어서 찾았다.',
 '“요청하신 내용에 대해 설명해 드리겠습니다”라는 답변을 받았다. `보여진다` https://example.com/되어진다'
 ];for(const text of samples)assert.deepEqual(checkStyle(text),[],text);
});
