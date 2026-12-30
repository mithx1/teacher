import { Link, Navigate } from 'react-router';
import { useRef, useState } from 'react';
import {
  Button,
  Dialog,
  DialogTrigger,
  FieldError,
  Form,
  Heading,
  Input,
  Label,
  Modal,
  TextField,
} from 'react-aria-components';
import { createProductionClass } from '../../api/production';
import { Badge, PageHeading, Status, usePageTitle } from '../../components/common';
import { useStore } from '../../data/store';
import { TEMPLATES } from '../../grading/templates';
import { getClassScheme } from '../../data/selectors';
import { errorMessage } from '../../api/http';

export function TeacherHome() {
  usePageTitle('My classes');
  const {
    state,
    productionMode,
    schoolAdmin,
    principal,
    productionSession,
    databaseStatus,
    databaseWorkspaceId,
    reloadProduction,
  } = useStore();
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const classes = state.classes.filter((cls) => cls.teacherId === state.activeTeacherId);
  const classIds = new Set(classes.map((cls) => cls.id));
  const studentSeats = classes.reduce((total, cls) => total + cls.studentIds.length, 0);
  const draftCount = state.assessments.filter((assessment) => (
    classIds.has(assessment.classId) && !assessment.releasedAt
  )).length;
  if (productionMode && schoolAdmin) return <Navigate to="/admin/attendance" replace />;
  if (productionMode && principal) return <Navigate to="/principal" replace />;
  return (
    <>
      <PageHeading sub={productionMode ? 'Your database workspace' : 'School year 2026–2027'}>
        My classes
      </PageHeading>
      <section className="overview-grid" aria-label="Teaching overview">
        <article className="overview-card">
          <span>Classes</span>
          <strong>{classes.length}</strong>
          <span className="muted">Assigned to you</span>
        </article>
        <article className="overview-card">
          <span>Student seats</span>
          <strong>{studentSeats}</strong>
          <span className="muted">Across your classes</span>
        </article>
        <article className="overview-card">
          <span>Draft assignments</span>
          <strong>{draftCount}</strong>
          <span className="muted">Awaiting release</span>
        </article>
      </section>
      <div className="section-head">
        <h2>Classes</h2>
        {productionMode && databaseStatus === 'saved' && productionSession && databaseWorkspaceId && (
          <AddClass
            onAdd={async (values, operationId) => {
              setError('');
              try {
                await createProductionClass(productionSession, {
                  operationId,
                  workspaceId: databaseWorkspaceId,
                  ...values,
                });
                if (!await reloadProduction()) {
                  setStatus(`Added ${values.subject} – ${values.section} in the database. Refresh the page before adding another class.`);
                  return;
                }
                setStatus(`Added ${values.subject} – ${values.section}.`);
              } catch (caught) {
                setError(errorMessage(caught));
                throw caught;
              }
            }}
          />
        )}
      </div>
      <Status message={status} />
      {error && <p className="error-text" role="alert">{error}</p>}
      <section className="referral-shortcut" aria-labelledby="referrals-h">
        <div>
          <h2 id="referrals-h">Behavior and office referrals</h2>
          <p className="muted">
            Submit a report to the principal and follow only the cases you created.
          </p>
        </div>
        <Link to="/teacher/behavior" className="react-aria-Button primary">
          View or add referral
        </Link>
      </section>
      <ul className="cards">
        {classes.map((c) => {
          const drafts = state.assessments.filter((a) => a.classId === c.id && !a.releasedAt).length;
          return (
            <li key={c.id} className="card">
              <h2>
                <Link to={`/teacher/classes/${c.id}`}>
                  {c.subject} – {c.section}
                </Link>
              </h2>
              <p className="muted">
                {c.studentIds.length} students · {getClassScheme(c).name}
              </p>
              <p>
                {c.autoRelease ? 'Scores are released automatically' : 'You release scores per assignment'}
              </p>
              {c.schedules.length > 0 && (
                <p className="muted small-text">
                  {c.schedules.map((schedule) => {
                    const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][schedule.weekday];
                    return `${day} ${schedule.startTime} · ${c.room}`;
                  }).join(', ')}
                </p>
              )}
              <Link to={`/teacher/classes/${c.id}/attendance`} className="react-aria-Button">
                Take attendance
              </Link>
              {drafts > 0 && (
                <p>
                  <Badge tone="warn">
                    {drafts} unreleased {drafts === 1 ? 'assignment' : 'assignments'}
                  </Badge>
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {productionMode && databaseStatus === 'saved' && databaseWorkspaceId && classes.length === 0 && (
        <p>Create your first class to begin the test workflow.</p>
      )}
    </>
  );
}

function AddClass({
  onAdd,
}: {
  onAdd: (input: {
    subject: string;
    section: string;
    schoolYear: string;
    schemeId: string;
    autoRelease: boolean;
  }, operationId: string) => Promise<void>;
}) {
  const [subject, setSubject] = useState('');
  const [section, setSection] = useState('');
  const [schoolYear, setSchoolYear] = useState('2026–2027');
  const [schemeId, setSchemeId] = useState(TEMPLATES[0].id);
  const [autoRelease, setAutoRelease] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const operationId = useRef(crypto.randomUUID());

  return (
    <DialogTrigger>
      <Button className="react-aria-Button primary">Add class</Button>
      <Modal isDismissable>
        <Dialog>
          {({ close }) => (
            <Form
              onSubmit={async (event) => {
                event.preventDefault();
                if (!subject.trim() || !section.trim() || busy) return;
                setBusy(true);
                setError('');
                try {
                  await onAdd({
                    subject: subject.trim(),
                    section: section.trim(),
                    schoolYear: schoolYear.trim(),
                    schemeId,
                    autoRelease,
                  }, operationId.current);
                  operationId.current = crypto.randomUUID();
                  setSubject('');
                  setSection('');
                  close();
                } catch (caught) {
                  setError(errorMessage(caught));
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Heading slot="title">Add class</Heading>
              <TextField isRequired value={subject} onChange={setSubject} autoFocus>
                <Label>Subject</Label>
                <Input />
                <FieldError />
              </TextField>
              <TextField isRequired value={section} onChange={setSection}>
                <Label>Section</Label>
                <Input />
                <FieldError />
              </TextField>
              <TextField isRequired value={schoolYear} onChange={setSchoolYear}>
                <Label>School year</Label>
                <Input />
                <FieldError />
              </TextField>
              <div className="field">
                <label htmlFor="new-class-scheme">Grading scheme</label>
                <select id="new-class-scheme" value={schemeId} onChange={(event) => setSchemeId(event.target.value)}>
                  {TEMPLATES.map((template) => (
                    <option key={template.id} value={template.id}>{template.name}</option>
                  ))}
                </select>
              </div>
              <label className="checkbox-field">
                <input
                  type="checkbox"
                  checked={autoRelease}
                  onChange={(event) => setAutoRelease(event.target.checked)}
                />
                Release scores automatically
              </label>
              {error && <p className="error-text" role="alert">{error}</p>}
              <div className="dialog-actions">
                <Button className="react-aria-Button" onPress={close}>Cancel</Button>
                <Button className="react-aria-Button primary" type="submit" isDisabled={busy}>
                  {busy ? 'Adding…' : 'Add class'}
                </Button>
              </div>
            </Form>
          )}
        </Dialog>
      </Modal>
    </DialogTrigger>
  );
}
