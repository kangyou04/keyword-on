// Keep horizontal navigation available above long keyword tables.
const observers=new Map();
export function attachTableScroll(wrap) {
 if(!wrap)return;
 for(const [old,observer]of observers)if(!old.isConnected){observer.disconnect();observers.delete(old);}
 if(observers.has(wrap))return;
 const controls=document.createElement('div');controls.className='table-scroll-controls';
 controls.innerHTML='<button type="button" class="secondary" data-pan="left" aria-label="표 왼쪽 열 보기">←</button><span>좌우로 이동</span><input type="range" min="0" max="0" value="0" step="1" aria-label="표 가로 위치"><button type="button" class="secondary" data-pan="right" aria-label="표 오른쪽 열 보기">→</button>';
 wrap.before(controls);wrap.tabIndex=0;wrap.setAttribute('role','region');wrap.setAttribute('aria-label','키워드 결과 표 · 좌우로 스크롤 가능');
 const slider=controls.querySelector('input'),left=controls.querySelector('[data-pan="left"]'),right=controls.querySelector('[data-pan="right"]');
 function sync(){const max=Math.max(0,wrap.scrollWidth-wrap.clientWidth);controls.hidden=max<2;slider.max=String(max);slider.value=String(wrap.scrollLeft);left.disabled=wrap.scrollLeft<1;right.disabled=wrap.scrollLeft>=max-1;}
 slider.addEventListener('input',()=>{wrap.scrollLeft=Number(slider.value);sync();});
 left.onclick=()=>{wrap.scrollLeft-=Math.max(150,wrap.clientWidth*.65);sync();};right.onclick=()=>{wrap.scrollLeft+=Math.max(150,wrap.clientWidth*.65);sync();};
 wrap.addEventListener('scroll',sync,{passive:true});
 const observer=new ResizeObserver(sync);observer.observe(wrap);if(wrap.querySelector('table'))observer.observe(wrap.querySelector('table'));observers.set(wrap,observer);sync();
}
