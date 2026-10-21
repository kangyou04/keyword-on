import {readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
const manifest=JSON.parse(await readFile('deploy-manifest.json','utf8'));
for(const {target} of manifest.files.filter(row=>/\.(mjs|js)$/.test(row.target))){const result=spawnSync(process.execPath,['--check',target],{stdio:'inherit'});if(result.status!==0)process.exit(result.status??1);}
console.log('Deployment JavaScript syntax passed.');
