import {toNumber,type ParsedTable} from './plotTable.ts';
export type Point={x:string|number;y:number;group:string};
export function aggregateSeries(table:ParsedTable,x:string,y:string,group:string|undefined,method:string,numericX=false):Point[]{
 const bins=new Map<string,{x:string|number;group:string;values:number[]}>();
 for(const row of table.rows){
   const score=toNumber(row[y]),axis=numericX?toNumber(row[x]):row[x];
   if(!Number.isFinite(score)||axis===undefined||axis===''||(typeof axis==='number'&&!Number.isFinite(axis)))continue;
   const label=group?row[group]:'',key=JSON.stringify([axis,label]),bin=bins.get(key)??{x:axis,group:label,values:[]};
   bin.values.push(score);bins.set(key,bin);
 }
 return [...bins.values()].map(b=>{
  const v=b.values,sum=v.reduce((a,c)=>a+c,0);
  let y=sum/v.length;
  if(method==='sum')y=sum;
  else if(method==='max')y=Math.max(...v);
  else if(method==='min')y=Math.min(...v);
  else if(method==='median'){const sorted=v.slice().sort((a,c)=>a-c),k=Math.floor(sorted.length/2);y=sorted.length%2?sorted[k]:(sorted[k-1]+sorted[k])/2}
  return {x:b.x,y,group:b.group};
 }).sort((a,b)=>numericX?Number(a.x)-Number(b.x):0);
}
export function heatmapCells(table:ParsedTable,values:Record<string,unknown>){
 const {headers,rows}=table,bins=new Map<string,{x:string;y:string;sum:number;n:number}>();
 const x=String(values.x??''),y=String(values.y??''),value=String(values.value??'');
 function collect(a:string,b:string,c:number){if(!a||!b||!Number.isFinite(c))return;const key=JSON.stringify([a,b]),bin=bins.get(key)??{x:a,y:b,sum:0,n:0};bin.sum+=c;bin.n+=1;bins.set(key,bin)}
 if(x&&y&&value){for(const r of rows)collect(r[x],r[y],toNumber(r[value]))}
 else {const cols=headers.slice(1);for(const r of rows.slice(0,Math.max(1,Math.floor(5000/Math.max(1,cols.length)))))for(const c of cols)collect(c,r[headers[0]],toNumber(r[c]))}
 const result=[...bins.values()].map(v=>({x:v.x,y:v.y,value:v.sum/v.n}));
 const rowNames=[...new Set(result.map(r=>r.y))].slice(0,Math.max(1,Math.min(5000,Number(values.max_rows)||80)));
 const filtered=result.filter(r=>rowNames.includes(r.y));
 if(values.standardize){const groups=new Map<string,number[]>();for(const r of filtered)groups.set(r.y,[...(groups.get(r.y)??[]),r.value]);
   for(const [name,vals] of groups){const avg=vals.reduce((a,b)=>a+b,0)/vals.length,sd=Math.sqrt(vals.reduce((a,b)=>a+(b-avg)**2,0)/Math.max(1,vals.length-1))||1;for(const r of filtered)if(r.y===name)r.value=(r.value-avg)/sd;}
 }
 return filtered;
}
