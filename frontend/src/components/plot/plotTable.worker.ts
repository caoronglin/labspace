import {parseTable} from './plotTable';
self.addEventListener('message',(event:MessageEvent<string>)=>{
  self.postMessage(parseTable(event.data));
});
