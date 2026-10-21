import { mkdir, readFile, unlink, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

let browserProcess;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
export async function launchAdvisorBrowser(profileDir) {
  await mkdir(profileDir, { recursive: true });
  const activePortFile = join(profileDir, 'DevToolsActivePort');
  async function currentEndpoint() {
    const text = await readFile(activePortFile, 'utf8');
    const port = Number(text.split(/\r?\n/)[0]);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('invalid_port');
    const endpoint = `http://127.0.0.1:${port}`;
    const result = await fetch(endpoint + '/json/version', { signal: AbortSignal.timeout(1000), redirect: 'error' });
    if (!result.ok) throw new Error('browser_not_ready');
    const version = await result.json();
    const websocket = new URL(version.webSocketDebuggerUrl);
    if (!['127.0.0.1', 'localhost'].includes(websocket.hostname) || Number(websocket.port) !== port) throw new Error('invalid_browser_endpoint');
    return endpoint;
  }
  // This directory belongs only to this connector; no existing browser profile is read.
  if (browserProcess && browserProcess.exitCode === null) {
    try { return await currentEndpoint(); } catch {}
  }
  // Reconnect after restarting the local server while the dedicated browser remains open.
  try { return await currentEndpoint(); } catch {}
  const executables = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
    .filter(Boolean).map(directory => join(directory, 'Google/Chrome/Application/chrome.exe'));
  let executable;
  for (const candidate of executables) { try { if ((await stat(candidate)).isFile()) { executable = candidate; break; } } catch {} }
  if (!executable) throw new Error('설치된 Chrome을 찾지 못했습니다. 새 프로그램을 자동 설치하지 않았습니다.');
  try { await unlink(activePortFile); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  browserProcess = spawn(executable, [
    '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0',
    `--user-data-dir=${profileDir}`, '--no-first-run', '--no-default-browser-check',
    'https://creator-advisor.naver.com/',
  ], { stdio: 'ignore', windowsHide: false });
  let spawnError; browserProcess.on('error', error => { spawnError = error; });
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (spawnError) throw new Error('전용 Chrome 창을 열지 못했습니다.');
    try { return await currentEndpoint(); } catch {}
    await wait(200);
  }
  throw new Error('전용 Chrome 연결을 확인하지 못했습니다. 이미 열린 전용 창이 있으면 닫은 뒤 다시 연결해 주세요.');
}
