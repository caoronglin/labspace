import { lazy, Suspense, useState } from 'react';
import { Flex, Skeleton, Tabs } from 'antd';
import { useSearchParams } from 'react-router-dom';
import PageShell from '../components/PageShell';
const Analysis = lazy(() => import('./GenomeBrowser'));
const Reference = lazy(() => import('./Genomes'));
export default function GenomeWorkspace() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'analysis' ? 'analysis' : params.get('tab') === 'reference' || params.has('gid') || params.has('genome') ? 'reference' : 'analysis';
  const [seen, setSeen] = useState({analysis:tab==='analysis',reference:tab==='reference'});
  function change(key: string) {
    setSeen(prev => ({ ...prev,[tab]:true,[key]:true }));
    const next = new URLSearchParams(params);
    next.set('tab',key);
    setParams(next);
  }
  return <PageShell title="基因组工作台" description="浏览参考序列、叠加注释与开展 SNP-index 滑窗分析；切换视图时保留当前工作。">
    <Tabs activeKey={tab} onChange={change} items={[
      {key:'analysis',label:'SNP-index 与注释分析'},
      {key:'reference',label:'公共基因组 · 参考序列'},
    ]}/>
    <Flex vertical>
      {(seen.analysis||tab==='analysis') && <div hidden={tab!=='analysis'}><Suspense fallback={<Skeleton active />}><Analysis embedded active={tab==='analysis'} onOpenReference={()=>change('reference')}/></Suspense></div>}
      {(seen.reference||tab==='reference') && <div hidden={tab!=='reference'}><Suspense fallback={<Skeleton active />}><Reference /></Suspense></div>}
    </Flex>
  </PageShell>;
}
