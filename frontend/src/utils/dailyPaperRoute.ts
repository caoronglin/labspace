/** All dates compare in the laboratory's timezone (not the browser's local date). */
export const labToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export function readDailyRoute(params:URLSearchParams,today=labToday()){
  const date=params.get('day')??'';
  const valid=/^\d{4}-\d{2}-\d{2}$/.test(date)&&date<=today&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date;
  const page=Number(params.get('paperPage')),size=Number(params.get('paperSize'));
  return {day:valid?date:today,topic:(params.get('topic')??'').trim().slice(0,120),
    page:Number.isInteger(page)&&page>0?Math.min(page,1000):1,pageSize:[10,20,50,100].includes(size)?size:20};
}
export function updateDailyRoute(current:URLSearchParams,patch:{day?:string;topic?:string;page?:number;pageSize?:number}){
  const next=new URLSearchParams(current);
  for(const [field,key] of [['day','day'],['topic','topic'],['page','paperPage'],['pageSize','paperSize']] as const){
    const value=patch[field];if(value===undefined)continue;
    if(value==='' || field==='page'&&value===1 || field==='pageSize'&&value===20)next.delete(key);else next.set(key,String(value));
  }
  return next;
}
