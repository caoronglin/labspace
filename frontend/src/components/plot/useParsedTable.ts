import {useEffect,useMemo,useState} from 'react';
import {parseTable,type ParsedTable} from './plotTable';
const EMPTY:ParsedTable={headers:[],rows:[],totalRows:0};
export function useParsedTable(text:string){
  const large=text.length>131072&&typeof Worker!=='undefined';
  const immediate=useMemo(()=>large?null:parseTable(text),[large,text]);
  const [completed,setCompleted]=useState<{source:string;table:ParsedTable}|null>(null);
  useEffect(()=>{
    if(!large)return;
    const worker=new Worker(new URL('./plotTable.worker.ts',import.meta.url),{type:'module'});
    let active=true;
    worker.onmessage=(e:MessageEvent<ParsedTable>)=>{if(active)setCompleted({source:text,table:e.data});worker.terminate()};
    worker.onerror=()=>{if(active)setCompleted({source:text,table:{...EMPTY,error:'大表格解析失败，请检查 CSV/TSV 格式'}});worker.terminate()};
    worker.postMessage(text);
    return()=>{active=false;worker.terminate()};
  },[large,text]);
  return {table:immediate??(completed?.source===text?completed.table:EMPTY),parsing:large&&completed?.source!==text};
}
