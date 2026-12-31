import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, clearCsrfToken, type CurrentUser, type Role } from '../services/api';

interface AuthState {
  user: CurrentUser | null;
  loading: boolean;
  roles: Role[];
  isAdmin: boolean;
  isTeacher: boolean;
  isReviewer: boolean;
  isStudent: boolean;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [loading, setLoading] = useState(true);
  const queryClient = useQueryClient();
  const identityRef = useRef<string | null>(null);
  const acceptUser = useCallback((next: CurrentUser | null) => {
    const identity = next ? `${next.id}:${[...next.roles].sort().join(',')}` : null;
    if (identityRef.current !== identity) {
      identityRef.current = identity;
      clearCsrfToken();
      queryClient.clear();
    }
    setUser(next);
  }, [queryClient]);

  const refresh = useCallback(async () => {
    try {
      const me = await api.me();
      acceptUser(me);
    } catch {
      acceptUser(null);
    } finally {
      setLoading(false);
    }
  }, [acceptUser]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch (error) {
      // 登出失败不影响本地清理，仍回到登录页。
      console.debug('登出请求失败，已忽略', error);
    }
    clearCsrfToken();
    acceptUser(null);
    queryClient.clear();
    // 整页跳到登录页，带上子路径前缀（与 vite base 一致）。
    // SAFETY: import.meta.env.BASE_URL 是 Vite 构建期注入的常量（来自 vite.config.ts 的 base），
    // 不是用户可控输入，因此不存在开放重定向面；此处只拼接固定字面量 'login'。
    window.location.href = `${import.meta.env.BASE_URL}login`;
  }, [queryClient, acceptUser]);

  const roles = useMemo(() => user?.roles ?? [], [user]);

  const value = useMemo<AuthState>(
    () => ({
      user,
      loading,
      roles,
      isAdmin: roles.includes('administrator'),
      isTeacher: roles.includes('instructor'),
      isReviewer: roles.includes('administrator') || roles.includes('instructor') || roles.includes('teaching_assistant'),
      isStudent: roles.includes('student'),
      refresh,
      logout,
    }),
    [user, loading, roles, refresh, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth 必须在 AuthProvider 内使用');
  return ctx;
}

export const roleLabels: Record<Role, string> = {
  administrator: '管理员',
  instructor: '教师',
  teaching_assistant: '助教',
  student: '学生',
};

export function roleLabel(role?: string | null): string {
  if (!role) return '未知';
  return roleLabels[role as Role] ?? role;
}
