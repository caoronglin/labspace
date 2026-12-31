import { useEffect } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Skeleton } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { api } from '../services/api';

/** 通过课程编号打开课程：向下查询课程列表并跳到标准课程详情页。 */
export default function CourseByCode() {
  const { code = '' } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const query = useQuery({
    queryKey: ['courses', 'by-code', code],
    queryFn: () => api.courses({ keyword: code }),
    enabled: Boolean(code),
  });

  useEffect(() => {
    if (!query.data) return;
    const hit = query.data.items.find((c) => c.code.toLowerCase() === code.toLowerCase());
    if (hit) {
      navigate(`/courses/${hit.id}${location.search}`, { replace: true });
    } else {
      navigate('/courses', { replace: true });
    }
  }, [query.data, code, navigate, location.search]);

  if (!code) return <Navigate to="/courses" replace />;
  return (
    <div className="bio-page">
      <Skeleton active paragraph={{ rows: 6 }} />
    </div>
  );
}
