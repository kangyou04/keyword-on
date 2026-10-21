export function normalizeTopicPresets(value,allowed){
 if(!Array.isArray(value))return [];
 const names=new Set();return value.slice(0,20).flatMap(item=>{if(!item||typeof item.name!=='string'||!Array.isArray(item.topics))return [];const name=item.name.trim(),key=name.toLocaleLowerCase('ko');const topics=[...new Set(item.topics.filter(topic=>allowed.includes(topic)))];if(!name||name.length>30||/[\u0000-\u001f]/.test(name)||!topics.length||names.has(key))return [];names.add(key);return [{name,topics}];});
}
export function addTopicPreset(presets,name,topics,allowed){
 if(typeof name!=='string'||!name.trim()||name.trim().length>30||/[\u0000-\u001f]/.test(name))throw Error('묶음 이름을 1~30자로 입력하세요.');
 const clean=normalizeTopicPresets([{name,topics}],allowed)[0];if(!clean)throw Error('저장할 주제를 한 개 이상 선택하세요.');
 if(presets.some(item=>item.name.toLocaleLowerCase('ko')===clean.name.toLocaleLowerCase('ko')))throw Error('같은 이름의 묶음이 있습니다. 다른 이름을 입력하세요.');
 if(presets.length>=20)throw Error('주제 묶음은 최대 20개까지 저장할 수 있습니다.');
 return [...presets,clean];
}
