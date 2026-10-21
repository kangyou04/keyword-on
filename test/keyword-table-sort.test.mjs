import test from 'node:test';
import assert from 'node:assert/strict';
import {compareColumn} from '../src/keyword-web/table-sort.js';
test('column sorting reverses numeric order and always retains unknown values last',()=>{
 const rows=[{pcSearch:null},{pcSearch:10},{pcSearch:'< 10'},{pcSearch:100},{pcSearch:0}];
 assert.deepEqual([...rows].sort((a,b)=>compareColumn(a,b,'pcSearch','asc')).map(r=>r.pcSearch),[0,10,100,null,'< 10']);
 assert.deepEqual([...rows].sort((a,b)=>compareColumn(a,b,'pcSearch','desc')).map(r=>r.pcSearch),[100,10,0,null,'< 10']);
});
test('keyword and advertising competition support both directions',()=>{
 assert.ok(compareColumn({keyword:'가'},{keyword:'나'},'keyword','asc')<0);
 assert.ok(compareColumn({keyword:'가'},{keyword:'나'},'keyword','desc')>0);
 assert.ok(compareColumn({adCompetition:'낮음'},{adCompetition:'높음'},'adCompetition','asc')<0);
});
