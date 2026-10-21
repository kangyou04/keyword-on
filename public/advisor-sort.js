import {trendFit} from './content-fit.js';
export function compareAdvisorColumn(a,b,key,direction='asc'){
 const value=row=>{if(key==='change'){const text=String(row.changeText||'').replace(/\s/g,'');return /^(?:↑|\+)\d+$/.test(text)?Number(text.slice(1)):/^(?:↓|-)\d+$/.test(text)?-Number(text.slice(1)):null;}if(key==='share'){const text=String(row.share??'').replace(/[% ,]/g,'');return text!==''&&Number.isFinite(Number(text))?Number(text):null;}return key==='fit'?trendFit(row).label:row[key];};
 const x=value(a),y=value(b),numeric=['rank','change','share'].includes(key),missing=v=>v===null||v===undefined||v===''||(numeric&&(typeof v!=='number'||!Number.isFinite(v)));
 if(missing(x)||missing(y))return Number(missing(x))-Number(missing(y));
 return (numeric?x-y:String(x).localeCompare(String(y),'ko'))*(direction==='desc'?-1:1);
}

export function formatAdvisorShare(value){
 const text=String(value??'').trim();
 if(!text)return '미입력';
 if(!/^(?:\d+(?:\.\d+)?|\.\d+)%?$/.test(text))return text;
 const numeric=Number(text.replace(/%$/,''));
 if(!Number.isFinite(numeric))return text;
 return (numeric>0&&numeric<0.0001?'<0.0001':String(Number(numeric.toFixed(4))))+(text.endsWith('%')?'%':'');
}
