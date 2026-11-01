import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

test('saved and batch results offer an explicit related lookup instead of permanent loading',async()=>{
 const source=await readFile(new URL('../src/keyword-web/app.js',import.meta.url),'utf8');
 const render=source.slice(source.indexOf('function renderRelated()'),source.indexOf('async function loadRelated('));
 const button={};const box={innerHTML:'네이버 추천을 확인하고 있습니다.',querySelector:()=>button,querySelectorAll:()=>[]};
 const calls=[];const scope={result:{keyword:'커피'},relatedResult:null,$:()=>box,esc:String,loadRelated:k=>calls.push(k)};
 const context=vm.createContext(scope);vm.runInContext(render,context);vm.runInContext('renderRelated()',context);
 assert.match(box.innerHTML,/추천어 확인/);assert.doesNotMatch(box.innerHTML,/확인하고 있습니다/);
 button.onclick();assert.deepEqual(calls,['커피']);
 scope.relatedResult={keyword:'다른 검색어',items:[{keyword:'잘못된 추천'}]};vm.runInContext('renderRelated()',context);assert.doesNotMatch(box.innerHTML,/잘못된 추천/);
 scope.relatedResult={keyword:'커피',items:[{keyword:'커피 원두'}]};vm.runInContext('renderRelated()',context);assert.match(box.innerHTML,/커피 원두/);assert.equal(calls.length,1);
});
