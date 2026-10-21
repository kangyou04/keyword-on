import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCombinations,normalizeDraft,combinationCsv,validatePresets} from '../src/keyword-web/workbench.js';

test('workbench creates selected permutations with deduplication and reports missing groups',()=>{
 const result=buildCombinations({A:'서울\n서울\n부산',B:'카페',C:''},['AB','BA','ABC']);
 assert.deepEqual(result.items,['서울 카페','부산 카페','카페 서울','카페 부산']);assert.deepEqual(result.missing,['ABC']);
 const triple=buildCombinations({A:'A',B:'B',C:'C'},['ACB','CBA'],{space:false,prefix:'앞',suffix:'뒤'});
 assert.deepEqual(triple.items,['앞ACB뒤','앞CBA뒤']);
});
test('workbench 1000 limit is explicit and exact size does not falsely report truncation',()=>{
 const groups={A:Array.from({length:1000},(_,i)=>'A'+i).join('\n'),B:'B'};
 assert.equal(buildCombinations(groups,['AB']).truncated,false);
 groups.B='B\nC';const result=buildCombinations(groups,['AB']);assert.equal(result.items.length,1000);assert.equal(result.truncated,true);
});
test('draft restore whitelists content, rejects excessive data, validates backup presets',()=>{
 const data=normalizeDraft({A:'서울',apiKey:'SECRET',orders:['AB','BAD','AB']});assert.equal(data.apiKey,undefined);assert.deepEqual(data.orders,['AB']);
 assert.throws(()=>normalizeDraft({A:'x'.repeat(30001)}));assert.throws(()=>validatePresets(Array(31).fill({})));
 const sets=validatePresets([{name:'세트',draft:{A:'가',B:'나'},secret:'SECRET'}]);assert.equal(sets[0].secret,undefined);assert.equal(sets[0].draft.A,'가');
});
test('combination CSV quotes commas and neutralizes spreadsheet formulas',()=>{
 const csv=combinationCsv(['서울,카페','=HYPERLINK("bad")']);assert.ok(csv.includes('"서울,카페"'));assert.ok(csv.includes('"\'=HYPERLINK(""bad"")"'));
});
