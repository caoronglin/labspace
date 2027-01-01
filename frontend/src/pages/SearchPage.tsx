import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Alert, AutoComplete, Button, Card, Empty, Flex, Input, Segmented, Skeleton, Space, Tag, Typography } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { SearchOutlined } from '@ant-design/icons';
import { api } from '../services/api';
import SearchResults from '../components/SearchResults';
import {useAuth} from '../app/AuthContext';
import { useDebounced } from '../hooks/useDebounced';
import { readSearchRoute } from '../utils/searchRoute';

const SCOPES = [
  { value: 'all', label: '全部' },
  { value: 'web', label: '网页' },
  { value: 'local', label: '本地资源' },
];

const CATEGORY_OPTIONS = [
  { label: '网页', value: 'general' },
  { label: '学术', value: 'science' },
  { label: '论文', value: 'scientific publications' },
  { label: '视频', value: 'videos' },
  { label: '图片', value: 'images' },
  { label: 'IT', value: 'it' },
  { label: '新闻', value: 'news' },
  { label: '图书', value: 'books' },
];

export default function SearchPage() {
  const {labOperationsEnabled}=useAuth();
  const [params, setParams] = useSearchParams();
  const { keyword, category, scope, page, pageSize } = readSearchRoute(params);
  const [input, setInput] = useState(keyword);
  const selectedWithEnter=useRef(false);
  const suggestKey = useDebounced(input.trim(), 250);

  useEffect(() => {
    setInput(keyword);
  }, [keyword]);

  const { data: catData } = useQuery({
    queryKey: ['search-categories'],
    queryFn: () => api.searchCategories(),
    staleTime: 600_000,
    retry: false,
  });

  const categoryOptions = useMemo(() => {
    const remote = catData?.categories ?? [];
    if (!remote.length) return CATEGORY_OPTIONS;
    return remote.map((c) => ({ label: c.label, value: c.value }));
  }, [catData]);

  const { data: suggestData } = useQuery({
    queryKey: ['suggest', suggestKey, 12,labOperationsEnabled],
    queryFn: ({signal}) => api.suggest(suggestKey, 12, signal),
    enabled: suggestKey.length <= 100,
    staleTime: 60_000,
    retry: false,
  });

  const { data, isFetching, error, refetch } = useQuery({
    queryKey: ['search', keyword, category, scope, page, pageSize,labOperationsEnabled],
    queryFn: ({signal}) => api.search(keyword, category, scope, page, pageSize, signal),
    enabled: keyword.trim().length > 0,
    staleTime: 30_000,
  });

  const options = useMemo(() => {
    if (suggestKey !== input.trim()) return [];
    const list = (suggestData?.suggestions ?? []).filter(x=>labOperationsEnabled||x!=="实验室运营");
    const hot = suggestData?.hot ?? [];
    return list.length ? list.map((s) => ({ value: s })) : hot.map((s) => ({ value: s }));
  }, [suggestData, suggestKey, input,labOperationsEnabled]);

  const update = (
    next: Record<string, string | number | undefined>,
    options: { replace?: boolean } = {},
  ) => {
    const search = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) {
      if (v === undefined || v === '') search.delete(k);
      else search.set(k, String(v));
    }
    // 切范围/分类/翻页用 replace，避免每点一次就多一条历史；
    // 提交新检索词则入栈，浏览器后退能回到上一组结果。
    setParams(search, { replace: options.replace ?? true });
  };

  const submit = (v: string) => {
    const q = v.trim();
    setInput(q);
    update({ q, categories: category, scope, page: 1 }, { replace: false });
  };

  const hasResults = Boolean(data?.results.length || data?.databases?.length);

  return (
    <Flex vertical gap={16} className="d509-enter">
      <Card size="small" styles={{ body: { padding: 16 } }}>
        <h1 className="d509-page-title" style={{ marginBottom: 12 }}>全站搜索</h1>
        <form role="search" onSubmit={e=>{e.preventDefault();submit(input);}}
          onKeyDownCapture={e=>{if(e.key==='Enter')selectedWithEnter.current=false;}}
          onKeyDown={e=>{
            if(e.key!=='Enter' || e.nativeEvent.isComposing || e.nativeEvent.keyCode===229 || !(e.target instanceof HTMLInputElement))return;
            e.preventDefault();
            if(!selectedWithEnter.current)submit(e.target.value);
          }}>
          <Space.Compact block>
            <AutoComplete
              size="large" options={options} value={input} onChange={setInput}
              defaultActiveFirstOption={false} allowClear popupMatchSelectWidth
              onSelect={v=>{selectedWithEnter.current=true;submit(v);}}
              style={{flex:1,minWidth:0}}
            >
              <Input maxLength={200} aria-label="检索关键词"
                placeholder="搜索网页、论文、视频，或本地的服务 / 文件 / 命令 / 植物库" />
            </AutoComplete>
            <Button size="large" type="primary" htmlType="submit" aria-label="搜索" icon={<SearchOutlined/>}>搜索</Button>
          </Space.Compact>
        </form>

        <Flex gap={12} wrap style={{ marginTop: 14 }} align="center">
          <Segmented
            value={scope}
            onChange={(v) => update({ scope: String(v), page: 1 })}
            options={SCOPES}
          />
          {scope !== 'local' && (
            <div className="d509-filter-scroll">
              <Segmented
                value={category}
                onChange={(v) => update({ categories: String(v), page: 1 })}
                options={categoryOptions}
                size="small"
              />
            </div>
          )}
        </Flex>

        {(suggestData?.hot?.length ?? 0) > 0 && !keyword && (
          <Flex gap={6} wrap style={{ marginTop: 12 }} align="center">
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              热门：
            </Typography.Text>
            {(suggestData?.hot ?? []).slice(0, 10).map((h) => (
              <Tag
                key={h}
                variant="filled"
                style={{ cursor: 'pointer', padding: '2px 9px', borderRadius: 7, fontSize: 12 }}
                onClick={() => submit(h)}
              >
                {h}
              </Tag>
            ))}
          </Flex>
        )}
      </Card>

      {!keyword && (
        <Card size="small">
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="输入关键词，统一检索本地资源与联网结果" />
        </Card>
      )}

      {isFetching && !hasResults && (
        <Card size="small">
          <Skeleton active title={{ width: '40%' }} paragraph={{ rows: 6 }} />
        </Card>
      )}

      {error && !isFetching && !hasResults && (
        <Card size="small">
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="搜索暂时不可用，你的检索条件已保留。"
          ><Button onClick={() => void refetch()}>重新搜索</Button></Empty>
        </Card>
      )}

      {!isFetching && keyword && !hasResults && !error && !data?.error && !data?.degraded?.length && !data?.databaseWarnings?.length && (
        <Card size="small">
          <Empty description={`没有找到与「${keyword}」相关的结果`} />
        </Card>
      )}

      {data?.degraded?.length ? (
        <Alert
          type="warning"
          showIcon
          title="部分检索类别暂不可用"
          description={`文献源（${data.degraded.join('、')}）本轮没有响应，已跳过该类别；其余结果不受影响。`}
          style={{ marginBottom: 8 }}
        />
      ) : null}

      {data?.error && <Alert type="warning" showIcon title="联网检索暂不可用" description={String(data.error)} />}
      {Boolean(data?.databaseWarnings?.length) && <Alert type="warning" showIcon title="部分数据库未响应" description={data!.databaseWarnings!.join('；')} />}
      {hasResults && (
        <Space size={6} wrap>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            「{keyword}」的搜索结果
          </Typography.Text>
        </Space>
      )}

      {keyword && !error && data && (hasResults || page > 1 || data.hasMore) && (
        <SearchResults
          data={data}
          keyword={keyword}
          page={page}
          pageSize={pageSize}
          onPageChange={(p, ps) => {
            update({ page: p, pageSize: ps });
            document.getElementById('d509-main')?.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      )}
    </Flex>
  );
}
