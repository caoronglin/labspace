import assert from 'node:assert/strict';
import test from 'node:test';
import {EMPTY_DIAGRAM,addNode,connect,remove,updateNode,toDiagramSvg,toDiagramXml,template,edgePath} from '../src/components/diagrams/model.ts';
test('native diagram graph preserves stable identity, limits duplicate edges and cascades removed connections',()=>{
 let graph=addNode(EMPTY_DIAGRAM,'process','a');graph=addNode(graph,'decision','b');graph=connect(graph,'a','b','edge');
 assert.equal(EMPTY_DIAGRAM.nodes.length,0);assert.equal(graph.edges.length,1);
 assert.equal(connect(graph,'a','a','self'),graph);assert.equal(connect(graph,'a','b','duplicate'),graph);
 const edited=updateNode(graph,'a',{id:'forged',label:'新实验',x:-20,width:9999});
 assert.equal(edited.nodes[0].id,'a');assert.equal(edited.nodes[0].x,0);assert.equal(edited.nodes[0].width,500);
 assert.equal(remove(edited,'a').edges.length,0);assert.equal(graph.nodes.length,2);
});
test('native export has safe XML and vector text, no embedded HTML or active scripts',()=>{
 const graph=updateNode(addNode(EMPTY_DIAGRAM,'process','a'),'a',{label:'<实验 & "示例">'});
 const xml=toDiagramXml(graph,'题目 & 研究');const svg=toDiagramSvg(graph);
 assert.match(xml,/host="labspace-native"/);assert.match(xml,/&lt;实验 &amp; &quot;示例&quot;&gt;/);
 assert.ok(!svg.includes('<实验'));assert.match(svg,/&lt;实验/);
 assert.ok(!svg.includes('foreignObject'));assert.ok(!svg.includes('<script'));
});
test('scientific workflow template preserves all steps and sequential directional edges',()=>{
 const graph=template(['样本','测序','质控','比对','分析']);
 assert.equal(graph.nodes.length,5);assert.equal(graph.edges.length,4);
 assert.equal(graph.nodes[0].shape,'terminal');assert.equal(graph.nodes.at(-1)?.shape,'terminal');
 assert.ok(edgePath(graph.nodes[0],graph.nodes[1]).startsWith('M '));
});
