import {useState} from 'react';
import {Drawer,Flex,Segmented,Typography} from 'antd';
import CourseLecture from '../../bioinfo-training/frontend/src/components/course/CourseLecture';
import chapters from 'virtual:pages-chapters';
import PageShell from '../src/components/PageShell';
import './lecture.css';
export default function Training(){const [n,setN]=useState(2),[source,setSource]=useState(false);
const ch=chapters[n-2];
const module={id:'demo-'+n,position:n,title:ch.titleZh,description:ch.overview,content:ch.overview,lessons:ch.sections.map((s,i)=>({id:'chapter-'+i,title:s.title,position:i+1,content:s.summary,completed:false,progress:0}))};
return <PageShell title="生物信息学互动实训" description="节选自真实课程：用小型合成数据观察算法，课堂反馈不记分。"><Flex vertical gap={12}><Segmented aria-label="示范章节" value={n} onChange={setN} options={[{value:2,label:'序列比对'},{value:3,label:'相似性检索'}]}/><CourseLecture key={n} code="3123214" module={module} chapter={ch} questions={ch.quizzes} onSource={()=>setSource(true)}/><Drawer open={source} onClose={()=>setSource(false)} title={ch.titleZh+' · 课时原文'} width="min(560px, 100vw)"><Typography.Paragraph>{ch.overview}</Typography.Paragraph>{ch.sections.map(s=><section key={s.title}><Typography.Title level={5}>{s.title}</Typography.Title><Typography.Paragraph>{s.summary}</Typography.Paragraph></section>)}</Drawer></Flex></PageShell>}
