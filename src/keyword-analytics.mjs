// Anonymous, bounded first-party usage statistics. No IP or cookie values are stored.
export const analyticsRecordScript=`
if tonumber(redis.call('HGET',KEYS[1],'events') or '0')>=10000 then return 0 end
redis.call('HINCRBY',KEYS[1],'events',1)
redis.call('HINCRBY',KEYS[1],ARGV[1],1)
redis.call('SADD',KEYS[2],ARGV[2])
local target=ARGV[1]=='search' and KEYS[3] or ARGV[1]=='blog' and KEYS[4] or nil
if target and (redis.call('HEXISTS',target,ARGV[3])==1 or redis.call('HLEN',target)<200) then redis.call('HINCRBY',target,ARGV[3],1) end
if ARGV[1]~='visit' then redis.call('LPUSH',KEYS[5],cjson.encode({kind=ARGV[1],value=ARGV[3],at=ARGV[4]})); redis.call('LTRIM',KEYS[5],0,99) end
for i=1,5 do if redis.call('EXISTS',KEYS[i])==1 then redis.call('EXPIRE',KEYS[i],ARGV[5]) end end
return 1`;
export const analyticsReadScript=`
local days,recent,keywords,blogs={},{},{},{}
local visits,searches,diagnoses=0,0,0
local visitorKeys={}
for i=1,#KEYS,5 do
 local m=redis.call('HGETALL',KEYS[i]);local metric={}
 for j=1,#m,2 do metric[m[j]]=tonumber(m[j+1]) end
 local day={date=ARGV[math.floor((i-1)/5)+1],visitors=redis.call('SCARD',KEYS[i+1]),visits=metric.visit or 0,searches=metric.search or 0,blogs=metric.blog or 0}
 table.insert(days,day);visits=visits+day.visits;searches=searches+day.searches;diagnoses=diagnoses+day.blogs;table.insert(visitorKeys,KEYS[i+1])
 local k=redis.call('HGETALL',KEYS[i+2]);for j=1,#k,2 do keywords[k[j]]=(keywords[k[j]] or 0)+tonumber(k[j+1]) end
 local b=redis.call('HGETALL',KEYS[i+3]);for j=1,#b,2 do blogs[b[j]]=(blogs[b[j]] or 0)+tonumber(b[j+1]) end
 local r=redis.call('LRANGE',KEYS[i+4],0,19);for _,v in ipairs(r) do if #recent<100 then table.insert(recent,cjson.decode(v)) end end
end
local unique=#redis.call('SUNION',unpack(visitorKeys))
local function ranked(map) local items={} for value,count in pairs(map) do table.insert(items,{value=value,count=count}) end table.sort(items,function(a,b) return a.count>b.count end);local top={} for i=1,math.min(20,#items) do table.insert(top,items[i]) end return top end
return cjson.encode({visitors=unique,visits=visits,searches=searches,blogs=diagnoses,daily=days,keywords=ranked(keywords),blogUrls=ranked(blogs),recent=recent})`;
export function analyticsEvent(kind,value=''){
 if(kind==='visit')return {kind,value:''};
 if(kind==='search'&&typeof value==='string'&&value.trim()&&value.length<=100&&!/[\u0000-\u001f]/.test(value))return {kind,value:value.trim()};
 if(kind==='blog'&&typeof value==='string'){try{const url=new URL(value);if(url.protocol==='https:'&&url.hostname==='blog.naver.com'&&/^\/[A-Za-z0-9_-]{2,50}$/.test(url.pathname)&&!url.username&&!url.password&&!url.search&&!url.hash)return {kind,value:url.origin+url.pathname};}catch{}}
 throw Error('통계 항목이 올바르지 않습니다.');
}
export const analyticsDay=now=>new Date(now+9*3600000).toISOString().slice(0,10);
