/**
 * Authenticated, native React lecture player. Slidev-style progressive reveals,
 * contextual widgets, keyboard navigation and recorded CLI demonstrations,
 * without a second standalone SPA, route, enrollment or grading state.
 */
import {lazy,Suspense,useEffect,useLayoutEffect,useMemo,useRef,useState,type KeyboardEvent,type ReactNode} from 'react';
import {Alert,Button,Flex,Progress,Radio,Select,Skeleton,Tag,Typography} from 'antd';
import {createPortal} from 'react-dom';
import {ArrowLeftOutlined,ArrowRightOutlined,ExpandOutlined,CompressOutlined} from '@ant-design/icons';
import type {CourseModule} from '../../services/api';
import type {CourseChapter,QuizQuestion} from '../../data/bioinformaticsCourse';
import recordings from '../../data/lectureDemoMeta.json';
const TerminalReplay=lazy(()=>import('./LectureTerminalReplay'));
import KnowledgeAnimation,{type AnimatedTopic} from './KnowledgeAnimation';

type DemoKey=keyof typeof recordings;
type Question=Pick<QuizQuestion,'id'|'question'|'options'|'answerIndex'|'explanation'>;
type Slide={id:string;tag:string;title:string;lead?:string;points?:string[];type?:'method'|'terminal'|'quiz'|'end';sourceId?:string};
const labels:Record<string,DemoKey[]>={
 '3123214':['fasta','alignment','blast','profile','tree','assembly','ld','tpm'],
 'BIOINFO-LAB':['fasta','alignment','blast','profile','hmm'],
 'BIO-RNASEQ-101':['fastq','fai','design'],
 'BIO-RNASEQ-201':['splice','de','ora'],
 'SC-BEST-PRACTICES':['sc_data','sc_qc','sc_cluster','sc_velocity','sc_de','sc_grn','sc_atac','sc_spatial','sc_cite','sc_tcr'],
};
const animations:Partial<Record<DemoKey,AnimatedTopic>>={alignment:'dp',blast:'blast',profile:'hmm',hmm:'hmm',fastq:'phred',assembly:'coverage',splice:'splice',sc_data:'sc_data',sc_qc:'sc_qc',sc_cluster:'sc_cluster',sc_velocity:'sc_velocity',sc_de:'sc_de',sc_grn:'sc_grn',sc_atac:'sc_atac',sc_spatial:'sc_spatial',sc_cite:'sc_cite',sc_tcr:'sc_tcr'};
export function lectureDemo(code:string,position:number):DemoKey|undefined{return labels[code]?.[position-1]}
export function LectureMechanism({code,position}:{code:string;position:number}){
 const key=lectureDemo(code,position);
 if(!key)return <Alert type="info" title="本课时暂未配置专属机制动画" description="请使用课件原理、课程原文与已有实验练习。"/>;
 const anim=animations[key];
 return anim?<KnowledgeAnimation topic={anim}/>:<Suspense fallback={<Skeleton active paragraph={{rows:4}}/>}><TerminalReplay demo={key}/></Suspense>;
}

function clean(text:string){return text.replace(/^\s*#{1,6}\s+|^\s*[-*]\s+|^\s*\d+[.)、]\s+/g,'').replace(/\*\*([^*]+)\*\*/g,'$1').trim()}
/** Select complete source sentences. Never replace, hallucinate, or silently discard the original lesson.
 * The source remains available from every summary page. */
function excerpt(source:string,max=3):string[]{
 const lines=source.replace(/```[\s\S]*?```/g,'').split(/\n{2,}|(?<=[。！？])\s*|(?<=[.!?])\s+/).map(s=>clean(s.replace(/\s+/g,' '))).filter(s=>s.length>=8&&s.length<=260&&!/^【随堂自测|https?:\/\/|\s*\$/.test(s));
 return [...new Set(lines)].slice(0,max);
}
const stages=[['起点','问题与目标'],['讲解','关键方法'],['演示','动手验证'],['回顾','检查理解']];
function group(tag:string){return tag==='问题'?'起点':tag==='方法'||tag==='课时'?'讲解':tag==='验证'?'演示':'回顾'}
function makeSlides(module:CourseModule,chapter:CourseChapter|undefined,demo:DemoKey|undefined,hasLab:boolean,quizzes:Question[]):Slide[]{
 const intro=chapter?excerpt(chapter.overview,1):excerpt(module.description||module.content||module.lessons[0]?.content||'',1);
 const slides:Slide[]=[{id:'intro',tag:'问题',title:chapter?.titleZh||module.title,lead:intro[0],points:chapter?chapter.tags.slice(0,4):module.lessons.slice(0,4).map(l=>l.title)}];
 if(chapter){
  chapter.sections.forEach((s,i)=>slides.push({id:'section-'+i,tag:'方法',title:s.title,lead:excerpt(s.summary,1)[0]||s.summary,points:s.keyPoints,sourceId:module.lessons[0]?.id}));
  if(chapter.formulas.length)slides.push({id:'formula',tag:'方法',title:'读懂核心公式',points:chapter.formulas.map(f=>f.expression+' — '+f.meaning),sourceId:module.lessons[0]?.id});
  chapter.caseStudies.forEach((s,i)=>slides.push({id:'case-'+i,tag:'验证',title:s.title,lead:s.detail,sourceId:module.lessons[0]?.id}));
 }else module.lessons.forEach(l=>{const points=excerpt(l.content);slides.push({id:l.id,tag:'课时',title:l.title,lead:points[0],points:points.slice(1),sourceId:l.id})});
 if(hasLab||demo&&animations[demo])slides.push({id:'method',tag:'验证',title:demo?recordings[demo].title+' · 交互观察':'动手验证',type:'method'});
 if(demo)slides.push({id:'terminal',tag:'验证',title:'终端演示 · '+recordings[demo].title,type:'terminal'});
 if(quizzes.length)slides.push({id:'quiz',tag:'回顾',title:'现在能解释结果了吗？',type:'quiz'});
 slides.push({id:'end',tag:'回顾',title:'总结与适用边界',type:'end',lead:demo?recordings[demo].boundary:undefined,points:chapter?.reviewQuestions.slice(0,4)??module.lessons.slice(-3).map(l=>'复述：'+l.title)});
 return slides;
}
function LectureQuickCheck({questions}:{questions:Question[]}){
 const [answers,setAnswers]=useState<Record<string,number>>({});
 return <Flex vertical gap={16}><Typography.Text type="secondary">课堂即时反馈，不计分、不改变随堂自测、作业或课时进度。</Typography.Text>{questions.slice(0,2).map(q=><section key={q.id}>
  <Typography.Paragraph strong>{q.question}</Typography.Paragraph>
  <Radio.Group value={answers[q.id]} onChange={e=>setAnswers(v=>({...v,[q.id]:e.target.value}))} className="bio-lecture-options">{q.options.map((option,i)=><Radio key={i} value={i}>{option}</Radio>)}</Radio.Group>
  {answers[q.id]!==undefined&&<Alert style={{marginTop:8}} type={answers[q.id]===q.answerIndex?'success':'warning'} title={answers[q.id]===q.answerIndex?'理解正确':'再想一想，可重新选择'} description={q.explanation} showIcon/>}
 </section>)}</Flex>
}
export default function CourseLecture({code,module,chapter,questions,lab,onSource,onQuiz}:{code:string;module:CourseModule;chapter?:CourseChapter;questions:Question[];lab?:ReactNode;onSource:(lessonId?:string)=>void;onQuiz?:()=>void}){
 const demo=lectureDemo(code,module.position);
 const slides=useMemo(()=>makeSlides(module,chapter,demo,!!lab,questions),[module,chapter,demo,!!lab,questions]);
 const [index,setIndex]=useState(0),[reveal,setReveal]=useState(0),[present,setPresent]=useState(false);
 const region=useRef<HTMLElement>(null),toggle=useRef<HTMLButtonElement>(null),anchor=useRef<HTMLDivElement>(null);
 // A stable portal host moves to the body for focus mode. The same subtree and
 // current terminal/quiz state survive; ancestor transforms/overflow cannot clip it.
 const [host]=useState(()=>document.createElement('div'));
 useLayoutEffect(()=>{
  if(present&&anchor.current){
   anchor.current.style.minHeight=host.getBoundingClientRect().height+'px';
   host.className='bio-lecture-host is-presenting';document.body.appendChild(host);
  }else if(anchor.current){
   host.className='bio-lecture-host';anchor.current.appendChild(host);anchor.current.style.minHeight='';
  }
 },[present,host]);
 useLayoutEffect(()=>()=>{host.remove()},[host]);

 useEffect(()=>{
  if(!present)return;
  const previous=document.body.style.overflow;document.body.style.overflow='hidden';
  const root=region.current;root?.focus();
  const keys=(e:globalThis.KeyboardEvent)=>{
   if(e.defaultPrevented||document.querySelector('.ant-modal-wrap:not([style*="display: none"]),.ant-select-dropdown:not(.ant-select-dropdown-hidden)'))return;
   if(e.key==='Escape'){e.preventDefault();setPresent(false)}
   if(e.key==='Tab'&&root){
    const nodes=[...root.querySelectorAll<HTMLElement>('button:not(:disabled),[href],input:not(:disabled),[tabindex="0"]')].filter(el=>el.getClientRects().length>0&&el.getAttribute('aria-hidden')!=='true');
    if(nodes.length&&((e.shiftKey&&document.activeElement===nodes[0])||(!e.shiftKey&&document.activeElement===nodes.at(-1)))){e.preventDefault();(e.shiftKey?nodes.at(-1):nodes[0])?.focus()}
   }
  };
  window.addEventListener('keydown',keys);
  return()=>{document.body.style.overflow=previous;window.removeEventListener('keydown',keys);toggle.current?.focus()};
 },[present]);
 const openSource=(id?:string)=>{setPresent(false);onSource(id)};
 const openQuiz=()=>{setPresent(false);onQuiz?.()};

 const slide=slides[Math.min(index,slides.length-1)],points=slide.points||[];
 const go=(i:number)=>{setIndex(Math.min(slides.length-1,Math.max(0,i)));setReveal(0);if(present)host.scrollTo({top:0,behavior:'instant'})};
 const next=()=>{if(reveal<points.length)setReveal(v=>v+1);else go(index+1)};
 const prev=()=>{if(reveal>0)setReveal(v=>v-1);else go(index-1)};
 const keydown=(e:KeyboardEvent<HTMLElement>)=>{
  if(e.target!==e.currentTarget||e.altKey||e.ctrlKey||e.metaKey)return;
  if(e.key==='ArrowRight'||e.key===' '){e.preventDefault();next()}
  else if(e.key==='ArrowLeft'){e.preventDefault();prev()}
  else if(e.key==='Home'){e.preventDefault();go(0)}
  else if(e.key==='End'){e.preventDefault();go(slides.length-1)}
 };
 return <div ref={anchor} className="bio-lecture-anchor">{createPortal(<section ref={region} tabIndex={present?-1:undefined} className={"bio-lecture"+(present?" is-presenting":"")} role={present?"dialog":undefined} aria-modal={present||undefined} aria-label="互动课件">
  <header className="bio-lecture-toolbar">
   <div><Typography.Text strong>互动课件</Typography.Text> <Tag>{index+1}/{slides.length}</Tag><Typography.Text type="secondary">{chapter?.estimatedMinutes?'原章预计 '+chapter.estimatedMinutes+' 分钟 · ':''}自定进度</Typography.Text></div>
   <Flex wrap gap={8} align="center"><Button ref={toggle} icon={present?<CompressOutlined/>:<ExpandOutlined/>} onClick={()=>setPresent(p=>!p)}>{present?'退出专注':'全屏讲解'}</Button><Select aria-label="跳转课件页" value={index} onChange={go} options={slides.map((s,i)=>({label:(i+1)+'. '+s.title,value:i}))} popupMatchSelectWidth={false} style={{width:'clamp(180px,30vw,320px)',maxWidth:'100%'}}/></Flex>
  </header>
  <Progress percent={Math.round((index+1)/slides.length*100)} showInfo={false} size="small"/>
  <nav aria-label="课件路线" className="bio-lecture-path">{stages.map(([stage,label])=><span key={stage} className={group(slide.tag)===stage?'active':''}><span className="bio-lecture-node"/>{label}</span>)}</nav>
  <div className="bio-lecture-slide" key={slide.id} tabIndex={0} onKeyDown={keydown} aria-label="课件幻灯片，方向键逐步播放">
   <Tag color="processing">{slide.tag}</Tag>
   <h2>{slide.title}</h2>
   {slide.lead&&<Typography.Paragraph className="bio-lecture-lead">{slide.lead}</Typography.Paragraph>}
   {points.length>0&&<div className="bio-lecture-points" aria-label="逐步展开的要点">{points.map((p,i)=>i<reveal?<div key={i} className="bio-lecture-point"><span>{String(i+1).padStart(2,'0')}</span><div>{p}</div></div>:null)}{reveal<points.length&&<Button type="dashed" block onClick={()=>setReveal(v=>v+1)}>展开要点 {reveal+1} / {points.length}</Button>}</div>}
   {slide.type==='method'&&<Flex vertical gap={12}>{demo&&animations[demo]&&<KnowledgeAnimation key={demo} topic={animations[demo]!}/>} {lab}</Flex>}
   {slide.type==='terminal'&&demo&&<Suspense fallback={<Skeleton active paragraph={{rows:4}}/>}><TerminalReplay demo={demo}/></Suspense>}
   {slide.type==='quiz'&&<LectureQuickCheck questions={questions}/>}
   {slide.type==='end'&&<Flex gap={8} wrap><Button onClick={()=>go(0)}>重新学习</Button>{onQuiz&&<Button type="primary" onClick={openQuiz}>进入完整随堂自测</Button>}<Button onClick={()=>openSource()}>查看原始课程资料</Button></Flex>}
   {slide.sourceId&&<Button type="link" onClick={()=>openSource(slide.sourceId)} style={{paddingInline:0}}>查看原课时的完整内容</Button>}
  </div>
  <footer className="bio-lecture-navigation">
   <Button icon={<ArrowLeftOutlined/>} onClick={prev} disabled={index===0&&reveal===0}>上一步</Button>
   <Typography.Text type="secondary" aria-live="polite">第 {index+1} 页{points.length>0?' · '+reveal+'/'+points.length+' 要点':''}</Typography.Text>
   <Button type="primary" icon={<ArrowRightOutlined/>} iconPlacement="end" onClick={next} disabled={index===slides.length-1&&reveal===points.length}>{reveal<points.length?'展开下一点':'下一页'}</Button>
  </footer>
  <Typography.Text className="bio-lecture-footnote" type="secondary">课件为学习导览。原课时、PDF、正式自测、作业评分、账号进度仍在原入口，未被替换。聚焦课件时可用左右方向键浏览。</Typography.Text>
 </section>,host)}</div>;
}
