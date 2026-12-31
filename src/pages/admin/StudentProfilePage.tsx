import { Link, useParams } from 'react-router';
import { PageHeading, usePageTitle } from '../../components/common';
import { PilotStudentDetails } from '../../components/PilotStudentDetails';
import { useStore } from '../../data/store';
import { NotFound } from '../NotFound';

export function SchoolAdminStudentProfilePage() {
  const { studentId = '' } = useParams();
  const { productionMode, productionSession, schoolAdmin } = useStore();
  usePageTitle('Student profile');
  if (!productionMode || !productionSession || !schoolAdmin || !studentId) return <NotFound />;
  return (
    <>
      <p className="breadcrumb"><Link to="/admin/students">← School students</Link></p>
      <PageHeading sub="Synthetic-data pilot">Student profile</PageHeading>
      <PilotStudentDetails key={studentId} session={productionSession} studentId={studentId} editable />
    </>
  );
}
