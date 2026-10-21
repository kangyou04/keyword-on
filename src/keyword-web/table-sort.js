import { keywordFit } from './content-fit.js';

// Unknown and bounded values are never treated as zero.
export function compareColumn(a,b,key,direction='asc') {
  const value=row=>key==='fit'?keywordFit(row).label:key==='adCompetition'?({'낮음':1,'중간':2,'높음':3}[row[key]]??null):row[key];
  const x=value(a),y=value(b),text=key==='keyword'||key==='fit';
  const missing=v=>text?typeof v!=='string'||!v:typeof v!=='number'||!Number.isFinite(v);
  if(missing(x)||missing(y))return Number(missing(x))-Number(missing(y));
  return (text?x.localeCompare(y,'ko'):x-y)*(direction==='desc'?-1:1);
}
