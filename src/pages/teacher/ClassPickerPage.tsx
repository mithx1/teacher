import { Link, Navigate } from 'react-router';
import { PageHeading, usePageTitle } from '../../components/common';
import { useStore } from '../../data/store';

export function ClassPickerPage({ destination }: { destination: 'attendance' | 'roster' }) {
  const { state, productionMode, schoolAdmin, principal, databaseStatus } = useStore();
  const title = destination === 'attendance' ? 'Attendance' : 'My Roster';
  usePageTitle(title);

  if (!productionMode) return <Navigate to="/teacher" replace />;
  if (schoolAdmin) return <Navigate to="/admin/attendance" replace />;
  if (principal) return <Navigate to="/principal" replace />;
  if (databaseStatus === 'loading') return <p role="status">Loading classes…</p>;
  if (databaseStatus === 'choose') return <p>Choose a workspace to view your classes.</p>;
  if (databaseStatus === 'error') return <p role="alert">Workspace data could not be loaded.</p>;
  if (databaseStatus !== 'saved') return <p>Sign in to view your classes.</p>;

  const classes = state.classes.filter((item) => item.teacherId === state.activeTeacherId);
  return (
    <>
      <PageHeading sub="Choose a class.">{title}</PageHeading>
      {classes.length === 0 ? <p>You have no classes yet.</p> : (
        <ul className="class-list" aria-label="Your classes">
          {classes.map((item) => (
            <li className="class-list-item" key={item.id}>
              <Link to={`/teacher/classes/${item.id}/${destination}`}>
                {item.subject} – {item.section}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
