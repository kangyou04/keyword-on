import {createWritingHome} from './writing-tools.js';
const target=document.querySelector('#homeRecommendations');
const writing=createWritingHome(target);
let busy=false;
async function load(){if(busy)return;busy=true;try{const [recommendations,advisor]=await Promise.allSettled([fetch('/api/recommendations').then(async response=>{if(!response.ok)throw Error();return response.json();}),fetch('/api/advisor/data').then(async response=>{if(!response.ok)throw Error();return response.json();})]);if(recommendations.status!=='fulfilled')throw Error();const data=recommendations.value;writing.render(data.items||[],advisor.status==='fulfilled'?advisor.value:null,advisor.status==='fulfilled'?(data.message||''):'주제 자료를 갱신하지 못했습니다. 확인된 기존 연결만 사용합니다.');}catch{writing.failure();}finally{busy=false;}}

const visible=()=>!document.hidden&&(!location.hash||location.hash==='#home');
window.addEventListener('hashchange',()=>{if(visible())load();});setInterval(()=>{if(visible())load();},60000);if(visible())load();
