import {BIOINFORMATICS_3123214} from '../../bioinfo-training/frontend/src/data/bioinformaticsCourse.ts';
// Build-time only. Never send instructor, contact, room, course links or PDFs to Pages.
export function sampleChapters(){const pick=(obj,keys)=>Object.fromEntries(keys.map(k=>[k,obj[k]]));return BIOINFORMATICS_3123214.chapters.slice(1,3).map(ch=>{
const out=pick(ch,['number','titleZh','overview','tags','reviewQuestions']);
for(const [field,keys] of Object.entries({sections:['title','summary','keyPoints'],formulas:['expression','meaning'],caseStudies:['title','detail'],quizzes:['id','question','options','answerIndex','explanation']}))out[field]=ch[field].map(o=>pick(o,keys));
return out;});}
