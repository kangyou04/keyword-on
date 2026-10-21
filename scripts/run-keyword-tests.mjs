import {readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
const args=process.argv.slice(2),directory=args.includes('--directory')?args[args.indexOf('--directory')+1]:'test';
const files=(await readdir(directory)).filter(file=>/^keyword.*\.test\.mjs$/.test(file)).sort().map(file=>join(directory,file));
if(!files.length)throw Error('No keyword tests found');
// Test fixtures must never see production API keys, session secrets or DB tokens.
const environment=Object.fromEntries(Object.entries(process.env).filter(([key])=>/^(PATH|PATHEXT|SYSTEMROOT|WINDIR|TEMP|TMP|TMPDIR|HOME|USERPROFILE|LOCALAPPDATA|APPDATA|LANG|LC_ALL)$/i.test(key)));
const result=spawnSync(process.execPath,['--test',...files],{env:environment,stdio:'inherit'});
process.exitCode=result.status??1;
