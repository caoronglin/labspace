import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type Me } from '../services/api';

interface AuthCtx {
  me: Me | undefined;
  labOperationsEnabled: boolean;
  featureLoading: boolean;
  featureError: boolean;
  isAdmin: boolean;
  isTeacher: boolean;
  /** 系统管理员：可执行重启/触发运维任务、查看平台诊断。 */
  isSuperAdmin: boolean;
  /** 细粒度权限集合（由 /api/me 下发） */
  permissions: string[];
  hasPermission: (perm: string) => boolean;
  /** 初始口令还没改：全站弹不可关闭的改密框。 */
  mustChangePassword: boolean;
  /** 端到端测试账号（跳过新手引导） */
  e2e?: boolean;
  loading: boolean;
  refetch: () => void;
}

const Ctx = createContext<AuthCtx>({
  me: undefined,
  labOperationsEnabled: false, featureLoading:true, featureError:false,
  isAdmin: false,
  isTeacher: false,
  isSuperAdmin: false,
  permissions: [],
  hasPermission: () => false,
  mustChangePassword: false,
  loading: true,
  refetch: () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const { data, isLoading, refetch } = useQuery({
    queryKey: ['me'],
    queryFn: api.me,
    retry: false,
    staleTime: 60_000,
  });

  const features=useQuery({queryKey:['platform-features',data?.id],queryFn:api.features,enabled:!!data?.authenticated,retry:false,staleTime:30_000,refetchInterval:30_000});
  const value=useMemo<AuthCtx>(()=>({
    labOperationsEnabled: features.data?.labOperations===true && !features.isError,
    featureLoading: features.isLoading, featureError: features.isError,
    me: data,
    isAdmin: !!data?.isAdmin,
    isTeacher: !!data?.isTeacher,
    isSuperAdmin: !!data?.isSuperAdmin,
    permissions: data?.permissions ?? [],
    hasPermission: (perm: string) => (data?.permissions ?? []).includes(perm),
    mustChangePassword: !!data?.mustChangePassword,
    e2e: !!data?.e2e,
    loading: isLoading,
    refetch: () => void refetch(),
  }),[data,isLoading,refetch,features.data?.labOperations,features.isError,features.isLoading]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
