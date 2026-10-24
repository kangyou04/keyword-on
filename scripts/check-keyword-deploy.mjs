import {readFile,readdir} from 'node:fs/promises';
import {resolve,join,relative,isAbsolute} from 'node:path';
import {createHash} from 'node:crypto';

const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
const hash=(bytes,path='')=>{if(/\.(png|ico)$/.test(path))return createHash('sha256').update(bytes).digest('hex');let text=bytes.toString('utf8').replace(/\r\n/g,'\n');if(path.endsWith('.json'))text=JSON.stringify(canonical(JSON.parse(text)));return createHash('sha256').update(text).digest('hex');};
const safe=(root,path)=>{if(typeof path!=='string'||isAbsolute(path)||path.includes('\\')||path.split('/').some(x=>x==='..'||!x))throw Error('Invalid manifest path');const full=resolve(root,path);if(relative(root,full).startsWith('..'))throw Error('Path outside export');return full;};
const args=process.argv.slice(2),deployment=resolve(args.includes('--deployment')?args[args.indexOf('--deployment')+1]:'.'),sourceRoot=args.includes('--source-root')?resolve(args[args.indexOf('--source-root')+1]):null;
try{
 const manifest=JSON.parse(await readFile(join(deployment,'deploy-manifest.json'),'utf8'));
 if(manifest.version!==1||!Array.isArray(manifest.files)||!manifest.files.length)throw Error('Missing export inventory');
 const allowed=new Set(['deploy-manifest.json','seed.json','.github/workflows/daily-recommendations.yml']);
 for(const entry of manifest.files){if(allowed.has(entry.target)||!/^([a-f0-9]{64})$/.test(entry.sha256))throw Error('Invalid export inventory');allowed.add(entry.target);const path=safe(deployment,entry.target);if(hash(await readFile(path),entry.target)!==entry.sha256)throw Error('Export mismatch: '+entry.target);if(sourceRoot&&entry.source&&hash(await readFile(safe(sourceRoot,entry.source)),entry.source)!==entry.sha256)throw Error('Source changed; export again: '+entry.source);}
 async function scan(folder,prefix=''){for(const entry of await readdir(folder,{withFileTypes:true})){if(!prefix&&['.git','.vercel','node_modules'].includes(entry.name))continue;const name=prefix+entry.name;if(entry.isSymbolicLink())throw Error('Symlink not allowed: '+name);if(entry.isDirectory())await scan(join(folder,entry.name),name+'/');else if(!allowed.has(name))throw Error('Unexpected export file: '+name);}}
 await scan(deployment);console.log('Deployment integrity passed: '+manifest.files.length+' files'+(sourceRoot?' and original sources':'')+' (SHA-256, LF normalized).');
}catch(error){console.error('Deployment integrity FAILED: '+(error.code==='ENOENT'?'Required file missing':error.message));process.exitCode=1;}
