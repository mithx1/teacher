import { Component, Suspense, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Button, Label, Radio, RadioGroup } from 'react-aria-components';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useStore } from '../data/store';
import { fullName } from '../data/selectors';
import type { Role } from '../data/types';

export function Layout() {
  const {
    state,
    dispatch,
    productionMode,
    storageError,
    databaseStatus,
    databaseError,
    databaseWorkspaces,
    databaseWorkspaceId,
    schoolAdmin,
    chooseDatabaseWorkspace,
  } = useStore();
  const navigate = useNavigate();
  const location = useLocation();
  const authPage =
    location.pathname === '/reset-password' ||
    (location.pathname === '/production' && !productionMode);
  const role: Role = location.pathname.startsWith('/student')
    ? 'student'
    : location.pathname.startsWith('/principal')
      ? 'principal'
      : 'teacher';
  const mainRef = useRef<HTMLElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const teacherClasses = state.classes.filter((cls) => cls.teacherId === state.activeTeacherId);
  const studentClasses = state.classes.filter((cls) => cls.studentIds.includes(state.viewAsStudentId));

  const switchRole = (value: string) => {
    const next = value as Role;
    dispatch({ type: 'setRole', role: next });
    setMenuOpen(false);
    navigate(next === 'principal' ? '/principal' : next === 'teacher' ? '/teacher' : '/student');
  };

  const reset = () => {
    if (window.confirm('Reset the demo? All changes you made will be lost.')) {
      dispatch({ type: 'reset' });
      navigate('/teacher');
    }
  };

  return (
    <>
      <a
        className="skip-link"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          mainRef.current?.focus();
        }}
      >
        Skip to content
      </a>
      {!authPage && <div className="demo-banner" role="note">
        <span>
          <strong>{productionMode
            ? role === 'student' ? 'Student pilot.' : role === 'principal' ? 'Principal pilot.' : 'Teacher pilot.'
            : 'Demo with fake data.'}</strong>{' '}
          {productionMode
            ? 'Use synthetic student names and addresses only during this pilot.'
            : 'Sign in on the production connection page to use your own development workspace.'}{' '}
          {databaseStatus === 'saved'
            ? 'Workspace data is loaded from the database.'
            : databaseStatus === 'admin'
              ? 'School admin access is ready.'
              : databaseStatus === 'principal'
                ? 'Principal access is ready.'
              : databaseStatus === 'loading'
                ? 'Loading workspace data…'
                : databaseStatus === 'choose'
                  ? 'Choose the development workspace to open.'
                  : databaseStatus === 'error'
                    ? 'Workspace data could not be loaded.'
                    : ''}
        </span>
        {storageError && (
          <span className="warning">
            <strong>Changes are not saved.</strong> Browser storage is blocked or full; reload will lose changes.
          </span>
        )}
        {databaseError && <span className="error-text">{databaseError}</span>}
        {databaseStatus === 'choose' && (
          <label className="field-inline">
            <span>Development workspace</span>
            <select
              value={databaseWorkspaceId}
              onChange={(event) => chooseDatabaseWorkspace(event.target.value)}
            >
              <option value="">Choose a workspace</option>
              {databaseWorkspaces.map((workspace) => (
                <option key={workspace.id} value={workspace.id}>{workspace.name}</option>
              ))}
            </select>
          </label>
        )}
        <div className="demo-actions">
          {!productionMode && (
            <Button className="react-aria-Button small" onPress={reset}>
              Reset demo
            </Button>
          )}
          <Link className="small-text" to="/production">
            {productionMode ? 'Account' : 'Sign in for teacher pilot'}
          </Link>
        </div>
      </div>}
      <header className={`app-header${authPage ? ' auth-header' : ''}`}>
        <p className="brand">
          Gradebook {!authPage && <span className="brand-tag">prototype</span>}
        </p>
        {!authPage && (
          <>
            <Button
              className="menu-toggle"
              aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={menuOpen}
              aria-controls="app-navigation"
              onPress={() => setMenuOpen((open) => !open)}
            >
              <span className="menu-icon" aria-hidden="true"><span /></span>
              <span>Menu</span>
            </Button>
            <div id="app-navigation" className="app-menu" hidden={!menuOpen}>
              <nav aria-label="Main navigation" className="app-nav">
                {schoolAdmin ? (
                  <NavLink className="app-nav-link" to="/admin/attendance" onClick={() => setMenuOpen(false)}>
                    School admin attendance
                  </NavLink>
                ) : role === 'principal' ? (
                  <NavLink className="app-nav-link" to="/principal" end onClick={() => setMenuOpen(false)}>
                    Behavior referrals
                  </NavLink>
                ) : role === 'student' ? (
                  <>
                    <NavLink className="app-nav-link" to="/student" end onClick={() => setMenuOpen(false)}>
                      My grades
                    </NavLink>
                    {!productionMode && (
                      <NavLink className="app-nav-link" to="/student/attendance" onClick={() => setMenuOpen(false)}>
                        My attendance
                      </NavLink>
                    )}
                    {studentClasses.map((cls) => (
                      <NavLink
                        key={cls.id}
                        className="app-nav-link app-nav-link-nested"
                        to={`/student/classes/${cls.id}`}
                        onClick={() => setMenuOpen(false)}
                      >
                        {cls.subject} – {cls.section}
                      </NavLink>
                    ))}
                  </>
                ) : (
                  <>
                    <NavLink className="app-nav-link" to="/teacher" end onClick={() => setMenuOpen(false)}>
                      My classes
                    </NavLink>
                    <NavLink className="app-nav-link" to="/teacher/behavior" onClick={() => setMenuOpen(false)}>
                      Behavior referrals
                    </NavLink>
                    {teacherClasses.map((cls) => (
                      <NavLink
                        key={cls.id}
                        className="app-nav-link app-nav-link-nested"
                        to={`/teacher/classes/${cls.id}`}
                        onClick={() => setMenuOpen(false)}
                      >
                        {cls.subject} – {cls.section}
                      </NavLink>
                    ))}
                  </>
                )}
              </nav>
              {!productionMode && (
                <div className="view-controls">
                  <RadioGroup value={role} onChange={switchRole} orientation="horizontal" className="role-switch">
                    <Label>View as</Label>
                    <div className="segmented">
                      <Radio value="teacher">Teacher</Radio>
                      <Radio value="principal">Principal</Radio>
                      <Radio value="student">Student</Radio>
                    </div>
                  </RadioGroup>
                  {role === 'teacher' && (
                    <label className="student-picker">
                      <span>Teacher</span>
                      <select
                        value={state.activeTeacherId}
                        onChange={(e) => dispatch({ type: 'setActiveTeacher', teacherId: e.target.value })}
                      >
                        {state.teachers.map((teacher) => (
                          <option key={teacher.id} value={teacher.id}>
                            {teacher.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {role === 'student' && (
                    <label className="student-picker">
                      <span>Student</span>
                      <select
                        value={state.viewAsStudentId}
                        onChange={(e) => dispatch({ type: 'viewAsStudent', studentId: e.target.value })}
                      >
                        {state.students.map((s) => (
                          <option key={s.id} value={s.id}>
                            {fullName(s)}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </header>
      <main id="main" ref={mainRef} tabIndex={-1}>
        <RouteErrorBoundary key={location.pathname}>
          <Suspense fallback={<p role="status">Loading page…</p>}>
            <RouteOutlet mainRef={mainRef} />
          </Suspense>
        </RouteErrorBoundary>
      </main>
    </>
  );
}

function RouteOutlet({ mainRef }: { mainRef: RefObject<HTMLElement | null> }) {
  const location = useLocation();
  useEffect(() => {
    mainRef.current?.querySelector<HTMLElement>('h1')?.focus();
  }, [location.pathname, mainRef]);
  return <Outlet />;
}

export class RouteErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <section role="alert">
        <h1 tabIndex={-1}>This page could not be loaded</h1>
        <p>Check your connection, then reload the app.</p>
        <button className="react-aria-Button primary" onClick={() => window.location.reload()}>
          Reload page
        </button>
      </section>
    );
  }
}
