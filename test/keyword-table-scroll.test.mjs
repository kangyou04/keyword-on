import test from 'node:test';
import assert from 'node:assert/strict';
import {attachTableScroll} from '../src/keyword-web/table-scroll.js';
test('multiple tables retain independent scrolling and obsolete observers are released',()=>{
 const oldDocument=globalThis.document,oldObserver=globalThis.ResizeObserver,created=[];
 globalThis.document={createElement(){const slider={value:'0',addEventListener(){}},left={},right={};return {hidden:false,querySelector(query){return query==='input'?slider:query.includes('left')?left:right;}};}};
 globalThis.ResizeObserver=class{constructor(fn){this.fn=fn;created.push(this);}observe(){}disconnect(){this.disconnected=true;}};
 function wrap(){return {isConnected:true,scrollWidth:900,clientWidth:300,scrollLeft:0,before(control){this.control=control;},setAttribute(){},querySelector(){return {};},addEventListener(){}};}
 try{const first=wrap(),second=wrap();attachTableScroll(first);attachTableScroll(second);assert.equal(created.length,2);assert.ok(!created[0].disconnected);assert.ok(!second.control.hidden);second.control.querySelector('[data-pan="right"]').onclick();assert.equal(second.scrollLeft,195);assert.equal(first.scrollLeft,0);attachTableScroll(second);assert.equal(created.length,2);first.isConnected=false;attachTableScroll(wrap());assert.equal(created[0].disconnected,true);assert.ok(!created[1].disconnected);}finally{globalThis.document=oldDocument;globalThis.ResizeObserver=oldObserver;}
});
