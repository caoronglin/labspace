import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Result, Skeleton, Button } from 'antd';
import { Link } from 'react-router-dom';
import AppLayout from '../app/AppLayout';
import { useAuth } from '../app/AuthContext';

const Login = lazy(() => import('../pages/Login'));
const Dashboard = lazy(() => import('../pages/Dashboard'));
const Courses = lazy(() => import('../pages/Courses'));
const CourseDetail = lazy(() => import('../pages/CourseDetail'));
const CourseByCode = lazy(() => import('../pages/CourseByCode'));
const Labs = lazy(() => import('../pages/Labs'));
const LabDetail = lazy(() => import('../pages/LabDetail'));
const Datasets = lazy(() => import('../pages/Datasets'));
const Workspace = lazy(() => import('../pages/Workspace'));
const Submissions = lazy(() => import('../pages/Submissions'));
const Records = lazy(() => import('../pages/Records'));
const Profile = lazy(() => import('../pages/Profile'));

const TeachingOverview = lazy(() => import('../pages/teaching/TeachingOverview'));
const TeachingCourses = lazy(() => import('../pages/teaching/TeachingCourses'));
const TeachingAssignments = lazy(() => import('../pages/teaching/TeachingAssignments'));
const TeachingStudents = lazy(() => import('../pages/teaching/TeachingStudents'));
const TeachingReviews = lazy(() => import('../pages/teaching/TeachingReviews'));
const TeachingDatasets = lazy(() => import('../pages/teaching/TeachingDatasets'));

const AdminOverview = lazy(() => import('../pages/admin/AdminOverview'));
const AdminUsers = lazy(() => import('../pages/admin/AdminUsers'));
const AdminEnvironments = lazy(() => import('../pages/admin/AdminEnvironments'));
const AdminTerminals = lazy(() => import('../pages/admin/AdminTerminals'));
const AdminAudit = lazy(() => import('../pages/admin/AdminAudit'));
const AdminSettings = lazy(() => import('../pages/admin/AdminSettings'));

function PageFallback() {
  return (
    <div style={{ padding: 24 }}>
      <Skeleton active paragraph={{ rows: 8 }} />
    </div>
  );
}

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <PageFallback />;
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function RequireRole({ roles, children }: { roles: string[]; children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <PageFallback />;
  if (!user) return <Navigate to="/login" replace />;
  if (!user.roles.some((r) => roles.includes(r))) {
    return (
      <Result
        status="403"
        title="无权访问"
        subTitle="当前角色没有访问该页面的权限。"
        extra={
          <Link to="/dashboard">
            <Button type="primary">返回工作台</Button>
          </Link>
        }
      />
    );
  }
  return <>{children}</>;
}

export default function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route
        element={
          <RequireAuth>
            <AppLayout />
          </RequireAuth>
        }
      >
        <Route
          path="/*"
          element={
            <Suspense fallback={<PageFallback />}>
              <Routes>
                <Route path="/" element={<Navigate to="/dashboard" replace />} />
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/courses" element={<Courses />} />
                <Route path="/courses/code/:code" element={<CourseByCode />} />
                <Route path="/courses/:courseId" element={<CourseDetail />} />
                <Route path="/labs" element={<Labs />} />
                <Route path="/labs/:labId" element={<LabDetail />} />
                <Route path="/datasets" element={<Datasets />} />
                <Route path="/workspace" element={<Workspace />} />
                <Route path="/submissions" element={<Submissions />} />
                <Route path="/records" element={<Records />} />
                <Route path="/profile" element={<Profile />} />

                <Route
                  path="/teaching/overview"
                  element={
                    <RequireRole roles={['administrator', 'instructor', 'teaching_assistant']}>
                      <TeachingOverview />
                    </RequireRole>
                  }
                />
                <Route
                  path="/teaching/courses"
                  element={
                    <RequireRole roles={['administrator', 'instructor']}>
                      <TeachingCourses />
                    </RequireRole>
                  }
                />
                <Route
                  path="/teaching/assignments"
                  element={
                    <RequireRole roles={['administrator', 'instructor']}>
                      <TeachingAssignments />
                    </RequireRole>
                  }
                />
                <Route
                  path="/teaching/students"
                  element={
                    <RequireRole roles={['administrator', 'instructor', 'teaching_assistant']}>
                      <TeachingStudents />
                    </RequireRole>
                  }
                />
                <Route
                  path="/teaching/reviews"
                  element={
                    <RequireRole roles={['administrator', 'instructor', 'teaching_assistant']}>
                      <TeachingReviews />
                    </RequireRole>
                  }
                />
                <Route
                  path="/teaching/datasets"
                  element={
                    <RequireRole roles={['administrator', 'instructor']}>
                      <TeachingDatasets />
                    </RequireRole>
                  }
                />

                <Route
                  path="/admin/overview"
                  element={
                    <RequireRole roles={['administrator']}>
                      <AdminOverview />
                    </RequireRole>
                  }
                />
                <Route
                  path="/admin/users"
                  element={
                    <RequireRole roles={['administrator']}>
                      <AdminUsers />
                    </RequireRole>
                  }
                />
                {/* 历史入口：课程/数据集统一在教学管理中维护 */}
                <Route
                  path="/admin/courses"
                  element={
                    <RequireRole roles={['administrator']}>
                      <Navigate to="/teaching/courses" replace />
                    </RequireRole>
                  }
                />
                <Route
                  path="/admin/datasets"
                  element={
                    <RequireRole roles={['administrator']}>
                      <Navigate to="/teaching/datasets" replace />
                    </RequireRole>
                  }
                />
                <Route
                  path="/admin/environments"
                  element={
                    <RequireRole roles={['administrator']}>
                      <AdminEnvironments />
                    </RequireRole>
                  }
                />
                <Route
                  path="/admin/terminals"
                  element={
                    <RequireRole roles={['administrator']}>
                      <AdminTerminals />
                    </RequireRole>
                  }
                />
                <Route
                  path="/admin/resources"
                  element={
                    <RequireRole roles={['administrator']}>
                      <Navigate to="/admin/overview" replace />
                    </RequireRole>
                  }
                />
                <Route
                  path="/admin/audit"
                  element={
                    <RequireRole roles={['administrator']}>
                      <AdminAudit />
                    </RequireRole>
                  }
                />
                <Route
                  path="/admin/settings"
                  element={
                    <RequireRole roles={['administrator']}>
                      <AdminSettings />
                    </RequireRole>
                  }
                />

                <Route
                  path="*"
                  element={
                    <Result
                      status="404"
                      title="页面不存在"
                      extra={
                        <Link to="/dashboard">
                          <Button type="primary">返回工作台</Button>
                        </Link>
                      }
                    />
                  }
                />
              </Routes>
            </Suspense>
          }
        />
      </Route>
    </Routes>
  );
}
