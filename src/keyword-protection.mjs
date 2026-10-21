import { readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';

export const defaultBudgets = { searchad: [2000, 50000], blog: [10000, 600000], trend: [1000, 40000], screen:[100,2000] };
export async function createProtection(dataDir, { budgets = defaultBudgets, now = Date.now, perMinute = 10, perDay = 100 } = {}) {
  const load = async (name, fallback) => { try { return JSON.parse(await readFile(join(dataDir, name), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return fallback; throw e; } };
  let password;
  try { password = (await readFile(join(dataDir, 'admin-password.txt'), 'utf8')).trim(); }
  catch (e) { if (e.code !== 'ENOENT') throw e; password = randomBytes(24).toString('base64url'); await writeFile(join(dataDir, 'admin-password.txt'), password, { flag: 'wx', mode: 0o600 }); }
  const digest = value => createHash('sha256').update(value).digest();
  const passwordHash = digest(password); password = null;
  let state = await load('usage.json', {}), cache = await load('query-cache.json', []), queue = Promise.resolve();
  const sessions = new Map(), attempts = new Map();
  const stamp = () => new Date(now() + 9 * 3600000).toISOString().slice(0, 10);
  const save = async (name, data) => { await writeFile(join(dataDir, name + '.tmp'), JSON.stringify(data), { mode: 0o600 }); await rename(join(dataDir, name + '.tmp'), join(dataDir, name)); };
  function serial(fn) { const task = queue.then(fn); queue = task.catch(() => {}); return task; }
  function rollover() { const day = stamp(), month = day.slice(0, 7); if (state.month !== month) state = { month, monthly: {} }; if (state.day !== day) Object.assign(state, { day, daily: {}, clients: {} }); }
  const limited = message => Object.assign(new Error(message), { status: 429, protection: true });
  return {
    authorized(req) { const token = /(?:^|;\s*)keyword_admin=([A-Za-z0-9_-]+)/.exec(req.headers.cookie || '')?.[1]; const expiry = sessions.get(token); if (expiry && expiry > now()) return true; if (token) sessions.delete(token); return false; },
    login(req, value) { const ip = req.socket.remoteAddress; const recent = (attempts.get(ip) || []).filter(t => t > now() - 600000); if (recent.length >= 5) return null; recent.push(now()); attempts.set(ip, recent); if (typeof value !== 'string' || !timingSafeEqual(passwordHash, digest(value))) return null; attempts.delete(ip); const token = randomBytes(32).toString('base64url'); sessions.set(token, now() + 3600000); return token; },
    logout(req) { const token = /keyword_admin=([A-Za-z0-9_-]+)/.exec(req.headers.cookie || '')?.[1]; sessions.delete(token); },
    async admit(req) { return serial(async () => { rollover(); const id = digest(req.socket.remoteAddress || 'unknown').toString('hex'); const client = state.clients[id] || { count: 0, times: [] }; client.times = client.times.filter(t => t > now() - 60000); if (client.count >= perDay || client.times.length >= perMinute) throw limited('新規 조회 제한에 도달했습니다. 저장된 결과를 확인하거나 잠시 후 다시 이용해 주세요.'.replace('新規','새')); client.count++; client.times.push(now()); state.clients[id] = client; await save('usage.json', state); }); },
    async reserve(kind, cost = 1) { return serial(async () => { rollover(); const [daily, monthly] = budgets[kind]; if ((state.daily[kind] || 0) + cost > daily || (state.monthly[kind] || 0) + cost > monthly) throw limited('호출 예산에 도달해 새 조회를 중지했습니다.'); state.daily[kind] = (state.daily[kind] || 0) + cost; state.monthly[kind] = (state.monthly[kind] || 0) + cost; await save('usage.json', state); }); },
    blocked(kind) { rollover(); return (state.daily[kind] || 0) >= budgets[kind][0] || (state.monthly[kind] || 0) >= budgets[kind][1]; },
    usage() { rollover(); return { ...state, clients: undefined, budgets, perMinute, perDay }; },
    cached(keyword, options) { return cache.find(item => item.keyword === keyword && JSON.stringify(item.options) === JSON.stringify(options)); },
    entries() { return structuredClone(cache); },
    async remember(item) { return serial(async () => { cache = [item, ...cache.filter(old => !(old.keyword === item.keyword && JSON.stringify(old.options) === JSON.stringify(item.options)))].slice(0, 5000); await save('query-cache.json', cache); }); },
  };
}
