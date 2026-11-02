import {analyticsRecordScript,analyticsReadScript,analyticsEvent,analyticsDay} from './keyword-analytics.mjs';
import { createHash, randomBytes } from 'node:crypto';

const counterScript = `local n=tonumber(redis.call('GET',KEYS[1]) or '0'); if n>=tonumber(ARGV[1]) then return 0 end; redis.call('INCR',KEYS[1]); redis.call('EXPIRE',KEYS[1],ARGV[2]); return 1`;
const budgetScript = `for i=1,2 do if tonumber(redis.call('GET',KEYS[i]) or '0')+tonumber(ARGV[1])>tonumber(ARGV[i+1]) then return 0 end end; for i=1,2 do redis.call('INCRBY',KEYS[i],ARGV[1]); redis.call('EXPIRE',KEYS[i],i==1 and 172800 or 3456000) end; return 1`;
const unlockScript = `if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end; return 0`;
export const fingerprint = value => createHash('sha256').update(value).digest('hex');
export function createCloudStore({ url, token, fetchImpl = fetch, prefix = 'keyword:v1:' }) {
  if (!url || !token || !/^https:\/\/[a-z0-9-]+\.upstash\.io\/?$/.test(url)) throw new Error('클라우드 DB 설정을 확인해 주세요.');
  const key = value => prefix + value;
  async function command(...args) {
    let response; try { response = await fetchImpl(url, { method:'POST', headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'}, body:JSON.stringify(args), signal:AbortSignal.timeout(8000), redirect:'manual' }); } catch { throw new Error('클라우드 저장소에 연결할 수 없습니다.'); }
    if (!response.ok) throw new Error('클라우드 저장소 요청이 거절되었습니다.');
    const data = await response.json(); if (data.error) throw new Error('클라우드 저장소 작업이 실패했습니다.'); return data.result;
  }
  return {
    async get(name) { const value = await command('GET',key(name)); return value === null ? null : JSON.parse(value); },
    async getMany(names) { if(!names.length)return [];return (await command('MGET',...names.map(key))).map(value=>value===null?null:JSON.parse(value)); },
    async set(name, value, seconds = 2592000) { return command('SET',key(name),JSON.stringify(value),'EX',seconds); },
    async delete(name) { return command('DEL',key(name)); },
    async limit(name, maximum, seconds) { return Number(await command('EVAL',counterScript,1,key(name),maximum,seconds)) === 1; },
    async reserve(kind, cost, limits, now = Date.now()) {
      const day = new Date(now + 9*3600000).toISOString().slice(0,10), month=day.slice(0,7);
      return Number(await command('EVAL',budgetScript,2,key(`budget:${kind}:${day}`),key(`budget:${kind}:${month}`),cost,...limits)) === 1;
    },
    async usage(kinds) { const day=new Date(Date.now()+9*3600000).toISOString().slice(0,10),month=day.slice(0,7);const daily={},monthly={};for(const kind of kinds){daily[kind]=Number(await command('GET',key(`budget:${kind}:${day}`))||0);monthly[kind]=Number(await command('GET',key(`budget:${kind}:${month}`))||0);}return {daily,monthly}; },
    async lock() { const value=randomBytes(24).toString('hex'); return (await command('SET',key('provider-lock'),value,'NX','EX',120)) === 'OK' ? value : null; },
    async unlock(value) { return command('EVAL',unlockScript,1,key('provider-lock'),value); },
    async analytics(owner,kind,value='',now=Date.now()){const event=analyticsEvent(kind,value);if(!/^[a-f0-9]{64}$/.test(owner))throw Error('통계 방문 식별자가 올바르지 않습니다.');const day=analyticsDay(now);return command('EVAL',analyticsRecordScript,5,...['metrics','visitors','keywords','blogs','recent'].map(part=>key('analytics:'+day+':'+part)),event.kind,owner,event.value,new Date(now).toISOString(),Math.max(1,Math.ceil((Date.parse(day+'T00:00:00+09:00')+30*86400000-now)/1000)));},
    async analyticsSummary(days=7,now=Date.now()){if(![7,30].includes(days))throw Error('통계 기간을 확인하세요.');const dates=Array.from({length:days},(_,i)=>analyticsDay(now-i*86400000));const keys=dates.flatMap(day=>['metrics','visitors','keywords','blogs','recent'].map(part=>key('analytics:'+day+':'+part)));const value=JSON.parse(await command('EVAL',analyticsReadScript,keys.length,...keys,...dates));for(const name of ['daily','recent','keywords','blogUrls'])if(!Array.isArray(value[name]))value[name]=[];return {...value,days,updatedAt:new Date(now).toISOString()};},
    async history(owner) { return (await command('LRANGE',key('history:'+owner),0,99)).map(value=>JSON.parse(value)); },
    async remember(owner, item) { await command('EVAL',`redis.call('LPUSH',KEYS[1],ARGV[1]); redis.call('LTRIM',KEYS[1],0,99); redis.call('EXPIRE',KEYS[1],2592000); return 1`,1,key('history:'+owner),JSON.stringify(item)); },
    async removeHistory(owner, id) { const rows=await this.history(owner), item=rows.find(value=>value.id===id); if (!item) return false; await command('LREM',key('history:'+owner),1,JSON.stringify(item)); return true; },
    async feedback(item) { return Number(await command('EVAL',`if redis.call('LLEN',KEYS[1])>=1000 then return 0 end; redis.call('LPUSH',KEYS[1],ARGV[1]); return 1`,1,key('feedback'),JSON.stringify(item)))===1; },
    async feedbackList() { return (await command('LRANGE',key('feedback'),0,999)).map(value=>JSON.parse(value)); }
  };
}
