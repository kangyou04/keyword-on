import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const checker=resolve('scripts/check-keyword-deploy.mjs');
test('deployment check accepts matching files and blocks changed, missing, extra private files and source drift',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'keyword-integrity-'));t.after(()=>rm(dir,{recursive:true,force:true}));const deploy=join(dir,'deploy'),source=join(dir,'source');
 await mkdir(join(deploy,'public'),{recursive:true});await mkdir(join(source,'src'),{recursive:true});
 const content='export const answer = 42;\n';await writeFile(join(deploy,'public/app.js'),content);await writeFile(join(source,'src/app.js'),content);
 const manifest={version:1,files:[{source:'src/app.js',target:'public/app.js',sha256:createHash('sha256').update(content).digest('hex')}]};await writeFile(join(deploy,'deploy-manifest.json'),JSON.stringify(manifest));
 const run=()=>spawnSync(process.execPath,[checker,'--deployment',deploy,'--source-root',source],{encoding:'utf8'});
 assert.equal(run().status,0,'matching export must pass');
 await writeFile(join(deploy,'public/app.js'),'tampered');assert.notEqual(run().status,0,'changed export must fail');
 await rm(join(deploy,'public/app.js'));assert.notEqual(run().status,0,'missing export must fail');await writeFile(join(deploy,'public/app.js'),content);
 await writeFile(join(deploy,'.env'),'fixture-not-a-real-secret');const privateFile=run();assert.notEqual(privateFile.status,0);assert.ok(!privateFile.stdout.includes('fixture-not-a-real-secret'));await rm(join(deploy,'.env'));
 await writeFile(join(source,'src/app.js'),'new source');assert.notEqual(run().status,0,'unexported source change must fail');
});

test('JSON configuration allows formatting changes but rejects changed settings',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'keyword-json-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 await writeFile(join(dir,'vercel.json'),'{ "outputDirectory": "public", "version": 2 }\n');
 await writeFile(join(dir,'deploy-manifest.json'),JSON.stringify({version:1,files:[{target:'vercel.json',source:null,sha256:createHash('sha256').update('{"outputDirectory":"public","version":2}').digest('hex')}]}));
 const run=()=>spawnSync(process.execPath,[checker,'--deployment',dir],{encoding:'utf8'});assert.equal(run().status,0);
 await writeFile(join(dir,'vercel.json'),'{"outputDirectory":"wrong","version":2}');assert.notEqual(run().status,0);
});

test('advisor schedule is verified like application files and tampered cron blocks deployment',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'keyword-schedule-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const name='.github/workflows/naver-advisor.yml',content="on:\n  schedule:\n    - cron: '17 21,23,1,3,5,7,9,11 * * *'\n";
 await mkdir(join(dir,'.github/workflows'),{recursive:true});await writeFile(join(dir,name),content);
 await writeFile(join(dir,'deploy-manifest.json'),JSON.stringify({version:1,files:[{target:name,source:null,sha256:createHash('sha256').update(content).digest('hex')}]}));
 const run=()=>spawnSync(process.execPath,[checker,'--deployment',dir],{encoding:'utf8'});
 assert.equal(run().status,0,'tracked schedule must pass');
 await writeFile(join(dir,name),content.replace('21,23,1,3,5,7,9,11','21'));
 assert.notEqual(run().status,0,'changed schedule must block deployment');
});

test('deployment tests never inherit provider credentials and propagate test failures',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'keyword-env-'));t.after(()=>rm(dir,{recursive:true,force:true}));const file=join(dir,'keyword-env.test.mjs');
 await writeFile(file,'import test from "node:test";import assert from "node:assert/strict";test("no deployment secrets",()=>{assert.equal(process.env.NAVER_CLIENT_ID,undefined);assert.equal(process.env.KEYWORD_ADMIN_PASSWORD,undefined);});');
 const run=()=>spawnSync(process.execPath,[resolve('scripts/run-keyword-tests.mjs'),'--directory',dir],{encoding:'utf8',env:{...process.env,NAVER_CLIENT_ID:'fake-fixture-only',KEYWORD_ADMIN_PASSWORD:'fake-fixture-only'}});assert.equal(run().status,0);
 await writeFile(file,'import test from "node:test";test("failing fixture",()=>{throw Error("intentional failure");});');assert.notEqual(run().status,0);
});
