import { lazy } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router';
import { Layout } from './components/Layout';
import { useStore } from './data/store';

const AssessmentPage = lazy(() => import('./pages/teacher/AssessmentPage').then((module) => ({ default: module.AssessmentPage })));
const AttendancePage = lazy(() => import('./pages/teacher/AttendancePage').then((module) => ({ default: module.AttendancePage })));
const PilotAttendancePage = lazy(() => import('./pages/teacher/PilotAttendancePage').then((module) => ({ default: module.PilotAttendancePage })));
const ClassPage = lazy(() => import('./pages/teacher/ClassPage').then((module) => ({ default: module.ClassPage })));
const ClassPickerPage = lazy(() => import('./pages/teacher/ClassPickerPage').then((module) => ({ default: module.ClassPickerPage })));
const RosterPage = lazy(() => import('./pages/teacher/RosterPage').then((module) => ({ default: module.RosterPage })));
const SchemePage = lazy(() => import('./pages/teacher/SchemePage').then((module) => ({ default: module.SchemePage })));
const StudentProfilePage = lazy(() => import('./pages/teacher/StudentProfilePage').then((module) => ({ default: module.StudentProfilePage })));
const TeacherHome = lazy(() => import('./pages/teacher/TeacherHome').then((module) => ({ default: module.TeacherHome })));
const TeacherBehaviorPage = lazy(() => import('./pages/teacher/BehaviorPage').then((module) => ({ default: module.TeacherBehaviorPage })));
const PrincipalBehaviorPage = lazy(() => import('./pages/principal/BehaviorPage').then((module) => ({ default: module.PrincipalBehaviorPage })));
const PilotBehaviorPage = lazy(() => import('./pages/teacher/PilotBehaviorPage').then((module) => ({ default: module.PilotBehaviorPage })));
const PilotPrincipalPage = lazy(() => import('./pages/principal/PilotPrincipalPage').then((module) => ({ default: module.PilotPrincipalPage })));
const StudentClassPage = lazy(() => import('./pages/student/StudentClassPage').then((module) => ({ default: module.StudentClassPage })));
const StudentAttendancePage = lazy(() => import('./pages/student/StudentAttendancePage').then((module) => ({ default: module.StudentAttendancePage })));
const StudentHome = lazy(() => import('./pages/student/StudentHome').then((module) => ({ default: module.StudentHome })));
const NotFound = lazy(() => import('./pages/NotFound').then((module) => ({ default: module.NotFound })));
const ProductionPage = lazy(() => import('./pages/ProductionPage').then((module) => ({ default: module.ProductionPage })));
const SchoolAdminAttendancePage = lazy(() => import('./pages/admin/AttendancePage').then((module) => ({ default: module.SchoolAdminAttendancePage })));
const SchoolAdminStudentsPage = lazy(() => import('./pages/admin/StudentsPage').then((module) => ({ default: module.SchoolAdminStudentsPage })));
const SchoolAdminStudentProfilePage = lazy(() => import('./pages/admin/StudentProfilePage').then((module) => ({ default: module.SchoolAdminStudentProfilePage })));
const ResetPasswordPage = lazy(() => import('./pages/ResetPasswordPage').then((module) => ({ default: module.ResetPasswordPage })));

function Home() {
  const { productionSession, state } = useStore();
  return <Navigate
    to={productionSession ? (state.role === 'student' ? '/student' : '/teacher') : '/production'}
    replace
  />;
}

function TeacherBehaviorRoute() {
  const { productionMode } = useStore();
  return productionMode ? <PilotBehaviorPage /> : <TeacherBehaviorPage />;
}

function PrincipalRoute() {
  const { productionMode } = useStore();
  return productionMode ? <PilotPrincipalPage /> : <PrincipalBehaviorPage />;
}

function AttendanceRoute() {
  const { productionMode } = useStore();
  return productionMode ? <PilotAttendancePage /> : <AttendancePage />;
}

function StudentAttendanceRoute() {
  const { productionMode } = useStore();
  return productionMode
    ? <Navigate to="/student" replace />
    : <StudentAttendancePage />;
}

export function App() {
  return (
    <HashRouter>
      <AppRoutes />
    </HashRouter>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="production" element={<ProductionPage />} />
        <Route path="reset-password" element={<ResetPasswordPage />} />
        <Route path="admin/attendance" element={<SchoolAdminAttendancePage />} />
        <Route path="admin/students" element={<SchoolAdminStudentsPage />} />
        <Route path="admin/students/:studentId" element={<SchoolAdminStudentProfilePage />} />
        <Route path="teacher" element={<TeacherHome />} />
        <Route path="teacher/attendance" element={<ClassPickerPage destination="attendance" />} />
        <Route path="teacher/roster" element={<ClassPickerPage destination="roster" />} />
        <Route path="teacher/behavior" element={<TeacherBehaviorRoute />} />
        <Route path="teacher/classes/:classId" element={<ClassPage />} />
        <Route
          path="teacher/classes/:classId/attendance"
          element={<AttendanceRoute />}
        />
        <Route path="teacher/classes/:classId/assessments/:assessmentId" element={<AssessmentPage />} />
        <Route path="teacher/classes/:classId/roster" element={<RosterPage />} />
        <Route path="teacher/classes/:classId/students/:studentId" element={<StudentProfilePage />} />
        <Route path="teacher/classes/:classId/scheme" element={<SchemePage />} />
        <Route path="student" element={<StudentHome />} />
        <Route path="student/attendance" element={<StudentAttendanceRoute />} />
        <Route path="student/classes/:classId" element={<StudentClassPage />} />
        <Route path="principal" element={<PrincipalRoute />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
