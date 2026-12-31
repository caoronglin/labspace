import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseTable,toNumber,numericColumnsOf} from '../src/components/plot/plotTable.ts';

test('bounded preview counts every record and preserves quoted fields',()=>{
 const result=parseTable('gene,value,group\r\n"A,1",1,WT\n"B\n2",2,MT\nC,3,WT',2);
 assert.equal(result.totalRows,3);
 assert.deepEqual(result.rows,[{gene:'A,1',value:'1',group:'WT'},{gene:'B\n2',value:'2',group:'MT'}]);
 assert.deepEqual(numericColumnsOf(result),['value']);
 assert.ok(Number.isNaN(toNumber('')));
 assert.ok(Number.isNaN(toNumber('x')));
});
test('rejects duplicate columns, uneven row and incomplete quotes',()=>{
 for(const text of ['x,x\n1,2','x,y\n1','x,y\n"foo,2'])assert.ok(parseTable(text).error);
 assert.equal(parseTable('x,y\n1,2',0).headers.join(','),'x,y');
});
