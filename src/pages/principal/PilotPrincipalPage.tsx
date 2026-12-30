import { Navigate } from 'react-router';
import { PageHeading, usePageTitle } from '../../components/common';
import { PilotReferralCase, ReferralFeedback } from '../../components/PilotReferralCase';
import { usePilotReferrals } from '../../components/usePilotReferrals';
import { isStudentOut } from '../../api/referrals';
import { useStore } from '../../data/store';

export function PilotPrincipalPage() {
  usePageTitle('Behavior referrals');
  const { productionSession, principal, databaseStatus } = useStore();
  const data = usePilotReferrals(principal ? productionSession : null, 'principal');
  if (!principal) {
    return databaseStatus === 'loading'
      ? <p role="status">Loading your account…</p>
      : <Navigate to="/teacher" replace />;
  }

  const referrals = data.referrals ?? [];
  const out = referrals.filter(isStudentOut);
  const open = referrals.filter((item) => item.stage !== 'closed' && !isStudentOut(item));
  const sections = [
    { title: 'On the way or in the office', items: out, empty: 'No students are on the way or in the office.' },
    { title: 'New reports', items: open.filter((item) => item.stage === 'submitted'), empty: 'No new reports.' },
    { title: 'Other open cases', items: open.filter((item) => item.stage !== 'submitted'), empty: 'No other open cases.' },
  ];
  const closed = referrals.filter((item) => item.stage === 'closed');
  const list = (items: typeof referrals) => (
    <div className="referral-list">
      {items.map((referral) => (
        <PilotReferralCase
          key={referral.id}
          referral={referral}
          viewer="principal"
          data={data}
        />
      ))}
    </div>
  );

  return (
    <>
      <PageHeading sub="Synthetic data only · cases reported at your school">Behavior referrals</PageHeading>
      <p className="note">
        This page refreshes every 30 seconds while it is open. It does not send alerts, so urgent
        cases still need a phone call or an escort.
      </p>
      <ReferralFeedback data={data} />
      {!data.referrals && !data.loadError && <p role="status">Loading cases…</p>}
      {data.referrals && (
        <>
          {sections.map((section) => (
            <section key={section.title}>
              <h2>{section.title} ({section.items.length})</h2>
              {section.items.length === 0 ? <p className="muted">{section.empty}</p> : list(section.items)}
            </section>
          ))}
          <details>
            <summary>Closed cases ({closed.length})</summary>
            <p className="muted small-text">Shows up to 50 of the most recently closed cases.</p>
            {list(closed)}
          </details>
        </>
      )}
    </>
  );
}
