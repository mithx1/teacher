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
  if (productionMode && schoolAdmin) return <Navigate to="/admin/attendance" replace />;
  if (productionMode && principal) return <Navigate to="/principal" replace />;
  return (
    <>
      <div className="class-list-heading">
        <PageHeading sub={productionMode ? 'Your database workspace' : 'School year 2026–2027'}>
          My classes
        </PageHeading>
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
      {status && <Status message={status} />}
      {error && <p className="error-text" role="alert">{error}</p>}
      <ul className="class-list" aria-label="Your classes">
        {classes.map((c) => {
          const drafts = state.assessments.filter((a) => a.classId === c.id && !a.releasedAt).length;
          return (
            <li key={c.id} className="class-list-item">
              <div className="class-list-info">
                <h2 className="class-name">{c.subject} – {c.section}</h2>
                <span className="class-meta">{c.studentIds.length} students</span>
              </div>
              <div className="class-list-actions">
                {drafts > 0 && <Badge tone="warn">{drafts} drafts</Badge>}
                <Link
                  className="class-open"
                  to={`/teacher/classes/${c.id}`}
                  aria-label={`Open gradebook for ${c.subject} – ${c.section}`}
                >
                  Open gradebook
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
      {productionMode && databaseStatus === 'saved' && databaseWorkspaceId && classes.length === 0 && (
        <p className="class-list-empty">Create your first class to begin the test workflow.</p>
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
