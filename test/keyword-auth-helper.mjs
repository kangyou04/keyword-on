import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
const sessions = new Map();
export async function adminCookie(base, dir) {
  const key = base + dir;
  if (!sessions.has(key)) {
    const response = await fetch(base + '/api/admin/login', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ password:(await readFile(join(dir,'admin-password.txt'),'utf8')).trim() }) });
    if (!response.ok) throw new Error('Fixture admin login failed');
    sessions.set(key,response.headers.getSetCookie().map(value=>value.split(';')[0]).join('; '));
  }
  return sessions.get(key);
}
export async function authenticatedFetch(dir, url, options = {}) {
  const cookie = await adminCookie(new URL(url).origin,dir);
  return fetch(url,{...options,headers:{...options.headers,Cookie:cookie}});
}
