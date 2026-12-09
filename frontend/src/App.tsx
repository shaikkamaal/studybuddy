import { lazy, Suspense, type ReactNode } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider, FullPageSpinner } from './components/ui';
import Layout from './components/Layout';

const Login = lazy(() => import('./pages/Login'));
const Register = lazy(() => import('./pages/Register'));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'));
const ResetPassword = lazy(() => import('./pages/ResetPassword'));
const Onboarding = lazy(() => import('./pages/Onboarding'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Timetable = lazy(() => import('./pages/Timetable'));
const Planner = lazy(() => import('./pages/Planner'));
const Progress = lazy(() => import('./pages/Progress'));
const Subjects = lazy(() => import('./pages/Subjects'));
const Tasks = lazy(() => import('./pages/Tasks'));
const Chat = lazy(() => import('./pages/Chat'));
const Focus = lazy(() => import('./pages/Focus'));
const Notifications = lazy(() => import('./pages/Notifications'));
const Profile = lazy(() => import('./pages/Profile'));
const NotFound = lazy(() => import('./pages/NotFound'));

const page = (el: ReactNode) => <Layout>{el}</Layout>;

export default function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <BrowserRouter>
          <Suspense fallback={<FullPageSpinner />}>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route path="/register" element={<Register />} />
              <Route path="/forgot-password" element={<ForgotPassword />} />
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="/onboarding" element={<Onboarding />} />
              <Route path="/" element={page(<Dashboard />)} />
              <Route path="/timetable" element={page(<Timetable />)} />
              <Route path="/planner" element={page(<Planner />)} />
              <Route path="/progress" element={page(<Progress />)} />
              <Route path="/subjects" element={page(<Subjects />)} />
              <Route path="/tasks" element={page(<Tasks />)} />
              <Route path="/chat" element={page(<Chat />)} />
              <Route path="/focus" element={page(<Focus />)} />
              <Route path="/notifications" element={page(<Notifications />)} />
              <Route path="/profile" element={page(<Profile />)} />
              <Route path="*" element={page(<NotFound />)} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </ToastProvider>
    </AuthProvider>
  );
}
