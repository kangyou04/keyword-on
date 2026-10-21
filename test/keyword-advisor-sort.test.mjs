import test from 'node:test';
import assert from 'node:assert/strict';
import {compareAdvisorColumn,formatAdvisorShare} from '../src/keyword-web/advisor-sort.js';
test('advisor sorting compares numeric shares and rank changes, with unknowns last both ways',()=>{
 const rows=[{share:'미입력'},{share:'9.5%'},{share:'12%'},{share:'0.2%'}];
 assert.deepEqual([...rows].sort((a,b)=>compareAdvisorColumn(a,b,'share')).map(r=>r.share),['0.2%','9.5%','12%','미입력']);
 assert.deepEqual([...rows].sort((a,b)=>compareAdvisorColumn(a,b,'share','desc')).map(r=>r.share),['12%','9.5%','0.2%','미입력']);
 assert.ok(compareAdvisorColumn({changeText:'↑32'},{changeText:'↓4'},'change','desc')<0);
 assert.ok(compareAdvisorColumn({changeText:'신규'},{changeText:'↑2'},'change')>0);
 assert.ok(compareAdvisorColumn({rank:2},{rank:10},'rank')<0);
});

test('advisor shares display at most four decimal places without changing raw sorting',()=>{
 assert.equal(formatAdvisorShare('0.08316691576349977%'),'0.0832%');
 assert.equal(formatAdvisorShare('0.0000001%'),'<0.0001%');
 assert.equal(formatAdvisorShare('0%'),'0%');
 assert.equal(formatAdvisorShare(''),'미입력');
 assert.equal(formatAdvisorShare('미조회'),'미조회');
 assert.ok(compareAdvisorColumn({share:'0.0831669%'},{share:'0.0831668%'},'share')>0);
});
